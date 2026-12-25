from app.logger import get_logger
logger = get_logger(__name__)


"""
Outlook OAuth flow endpoints — kết nối thật với Microsoft Graph API.

Endpoints:
  GET  /outlook/connect/initiate        → trả về Authorization URL (+ PKCE S256)
  GET  /outlook/connect/callback        → nhận OAuth code, exchange token (atomic state consume)
  POST /outlook/connect/disconnect      → ngắt kết nối, xóa token
  GET  /outlook/status                  → trạng thái kết nối thật từ DB
  GET  /outlook/calendars               → danh sách calendar từ Graph API
  POST /outlook/calendar/select         → chọn calendar để sync
  POST /outlook/sync                    → sync thủ công toàn bộ lesson range (commit từng buổi)
  POST /outlook/retry-failed            → retry các lesson có status='failed' (gồm cả cancelled & deleted)

Bảo mật:
- Token không bao giờ lộ ra response.
- state parameter chống CSRF + tiêu thụ nguyên tử (atomic UPDATE ... WHERE consumed_at IS NULL).
- PKCE (S256) bảo vệ authorization code exchange.
- Token mã hoá bằng Fernet trước khi lưu DB.
"""

import asyncio
import base64
import hashlib
from html import escape
import os
import secrets
import threading
import urllib.parse
from datetime import datetime, timedelta, date
from typing import Optional

import httpx
import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import func
from sqlalchemy.orm import Session, aliased

from ..database import get_db
from ..models.lesson import Lesson
from ..models.class_ import Class_
from ..models.teacher import Teacher
from ..models.subject import Subject
from ..models.outlook_oauth_state import OutlookOAuthState
from ..services.outlook_token import OutlookTokenService, TokenNotConnectedError, TokenRefreshError
from ..services.outlook_graph import OutlookGraphService, format_cancel_subject
from ..config import settings
from ..middleware.auth import get_current_user, role_checker
from ..models.user import User
from ..services.permissions import permission_checker
from ..utils.time import utc_now, vn_today

router = APIRouter(prefix="/outlook", tags=["outlook"])
public_router = APIRouter(prefix="/outlook", tags=["outlook_public"])

MICROSOFT_AUTH_URL = "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize"
MICROSOFT_TOKEN_URL = "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
GRAPH_SCOPES = "offline_access Calendars.ReadWrite User.Read"

STATE_TTL_MINUTES = 10
MAX_SYNC_RANGE_DAYS = 366

# Ephemeral PKCE verifier & client_mode store keyed by OAuth state (bounded & TTL-pruned)
_oauth_meta_lock = threading.Lock()
_oauth_meta_store: dict[str, tuple[str, str, datetime]] = {}


def _is_outlook_configured() -> bool:
    return settings.outlook_configured


def _build_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def _store_oauth_meta(state: str, code_verifier: str, client_mode: str, expires_at: datetime) -> None:
    now = utc_now()
    with _oauth_meta_lock:
        expired_keys = [k for k, (_, _, exp) in _oauth_meta_store.items() if exp < now]
        for k in expired_keys:
            _oauth_meta_store.pop(k, None)
        _oauth_meta_store[state] = (code_verifier, client_mode, expires_at)


def _pop_oauth_meta(state: str) -> tuple[str | None, str]:
    with _oauth_meta_lock:
        entry = _oauth_meta_store.pop(state, None)
    if not entry:
        return None, "web"
    return entry[0], entry[1]


def _render_desktop_callback_html(success: bool, message: str) -> HTMLResponse:
    title = "Kết nối Outlook thành công" if success else "Kết nối Outlook thất bại"
    accent = "#10b981" if success else "#ef4444"
    safe_msg = escape(message, quote=True)
    html = f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title} — EduManager</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }}
    .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 16px; max-width: 440px; width: 100%; padding: 28px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.35); }}
    .badge {{ display: inline-block; padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 13px; background: {accent}22; color: {accent}; margin-bottom: 14px; }}
    h1 {{ font-size: 20px; margin: 0 0 10px; }}
    p {{ font-size: 14px; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px; }}
    .hint {{ font-size: 12px; color: #94a3b8; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">{'HOÀN TẤT' if success else 'LỖI XÁC THỰC'}</div>
    <h1>{title}</h1>
    <p>{safe_msg}</p>
    <p class="hint">Bạn có thể đóng tab trình duyệt này và quay lại ứng dụng EduManager Desktop.</p>
  </div>
</body>
</html>"""
    return HTMLResponse(content=html, status_code=200)


# ── GET /outlook/status ────────────────────────────────────────────────────────
@router.get("/status", dependencies=[Depends(permission_checker("VIEW_OUTLOOK"))])
@router.get("/status/", dependencies=[Depends(permission_checker("VIEW_OUTLOOK"))])
def get_outlook_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Trả về trạng thái kết nối Outlook thật từ DB."""
    _, info = OutlookTokenService.get_shared_connection_info(current_user.id, db)

    if not _is_outlook_configured():
        return {
            "connected": False,
            "configured": False,
            "message": "Microsoft OAuth chưa được cấu hình. Thêm MICROSOFT_CLIENT_ID và MICROSOFT_CLIENT_SECRET vào .env",
            "account_email": None,
            "calendar_name": None,
            "sync_direction": "EduManager → Microsoft Outlook (1 chiều)",
            "timezone": "Asia/Ho_Chi_Minh (UTC+07:00)",
            "last_synced_at": None,
            "total_lessons": 0,
            "synced_lessons": 0,
            "failed_lessons": 0,
        }

    total_lessons = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
    ).count()
    synced_lessons = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Lesson.outlook_event_id.isnot(None),
        Lesson.outlook_sync_status == "synced",
    ).count()
    failed_lessons = db.query(Lesson).filter(
        Lesson.outlook_sync_status == "failed",
        sa.or_(
            Lesson.deleted_at.is_(None),
            Lesson.outlook_event_id.isnot(None),
        ),
    ).count()
    last_sync_dt = db.query(func.max(Lesson.outlook_last_sync)).filter(
        Lesson.outlook_sync_status.in_(["synced", "cancelled", "deleted"]),
    ).scalar()
    last_synced_at = last_sync_dt.isoformat() if last_sync_dt else None

    if not info:
        return {
            "connected": False,
            "configured": True,
            "message": "Chưa kết nối tài khoản Microsoft Outlook. Nhấn 'Kết nối' để bắt đầu.",
            "account_email": None,
            "calendar_name": None,
            "sync_direction": "EduManager → Microsoft Outlook (1 chiều)",
            "timezone": "Asia/Ho_Chi_Minh (UTC+07:00)",
            "last_synced_at": last_synced_at,
            "total_lessons": total_lessons,
            "synced_lessons": synced_lessons,
            "failed_lessons": failed_lessons,
        }

    return {
        "connected": True,
        "configured": True,
        "account_email": info["microsoft_email"],
        "microsoft_account_id": info["microsoft_account_id"],
        "calendar_name": info["calendar_name"],
        "outlook_calendar_id": info["outlook_calendar_id"],
        "sync_direction": "EduManager → Microsoft Outlook (1 chiều)",
        "timezone": "Asia/Ho_Chi_Minh (UTC+07:00)",
        "last_synced_at": last_synced_at,
        "total_lessons": total_lessons,
        "synced_lessons": synced_lessons,
        "failed_lessons": failed_lessons,
        "sync_enabled": info["sync_enabled"],
        "token_expires_at": info["token_expires_at"],
    }


# ── GET /outlook/connect/initiate ─────────────────────────────────────────────
@router.get(
    "/connect/initiate",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
def initiate_oauth(
    client_mode: str = Query(default="web"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Tạo Authorization URL (+ PKCE S256), trả về để frontend mở trang xác thực."""
    if not _is_outlook_configured():
        raise HTTPException(
            status_code=503,
            detail="Microsoft OAuth chưa được cấu hình. Thêm MICROSOFT_CLIENT_ID và MICROSOFT_CLIENT_SECRET vào .env"
        )

    normalized_mode = "desktop" if client_mode.strip().lower() == "desktop" else "web"

    # Remove expired states from DB
    now = utc_now()
    db.query(OutlookOAuthState).filter(OutlookOAuthState.expires_at < now).delete(synchronize_session=False)

    user_id = current_user.id
    state = secrets.token_urlsafe(32)
    expires_at = now + timedelta(minutes=STATE_TTL_MINUTES)
    code_verifier, code_challenge = _build_pkce_pair()

    new_state = OutlookOAuthState(
        state=state,
        user_id=user_id,
        expires_at=expires_at,
    )
    db.add(new_state)
    db.commit()

    _store_oauth_meta(state, code_verifier, normalized_mode, expires_at)

    tenant = settings.MICROSOFT_TENANT_ID or "common"
    auth_url = MICROSOFT_AUTH_URL.format(tenant=tenant)

    params = {
        "client_id": settings.MICROSOFT_CLIENT_ID,
        "response_type": "code",
        "redirect_uri": settings.MICROSOFT_REDIRECT_URI,
        "scope": GRAPH_SCOPES,
        "state": state,
        "response_mode": "query",
        "prompt": "select_account",
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }

    full_url = f"{auth_url}?{urllib.parse.urlencode(params)}"
    return {"authorization_url": full_url, "state": state}


def _outlook_frontend_redirect(query: str) -> str:
    """Build the post-OAuth redirect URL for web BrowserRouter or desktop HashRouter."""
    base = settings.FRONTEND_URL.rstrip("/")
    is_desktop = (
        os.getenv("EDUMANAGER_DESKTOP_FIRST_RUN", "").strip().lower() == "true"
        or bool(os.getenv("EDUMANAGER_STATIC_DIR", "").strip())
    )
    if is_desktop:
        return f"{base}/#/outlook?{query}"
    return f"{base}/outlook?{query}"


# ── GET /outlook/connect/callback ─────────────────────────────────────────────
@public_router.get("/connect/callback")
def oauth_callback(
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
    error_description: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """
    Microsoft redirect về đây sau khi user đăng nhập.
    Tiêu thụ state nguyên tử (chống CSRF & replay), exchange code + PKCE → token, lưu DB.
    """
    code_verifier, client_mode = _pop_oauth_meta(state) if state else (None, "web")

    # Xử lý lỗi từ Microsoft
    if error:
        err_text = error_description or error
        if client_mode == "desktop":
            return _render_desktop_callback_html(False, f"Microsoft trả về lỗi: {err_text}")
        frontend_url = _outlook_frontend_redirect(f"error={urllib.parse.quote(err_text)}")
        return RedirectResponse(url=frontend_url)

    if not code or not state:
        raise HTTPException(status_code=400, detail="Thiếu code hoặc state parameter")

    # Atomic state verification & consumption (prevents TOCTOU replay race)
    now = utc_now()
    consume_stmt = (
        sa.update(OutlookOAuthState)
        .where(
            OutlookOAuthState.state == state,
            OutlookOAuthState.consumed_at.is_(None),
            OutlookOAuthState.expires_at >= now,
        )
        .values(consumed_at=now)
    )
    consume_result = db.execute(consume_stmt)
    if (consume_result.rowcount or 0) != 1:
        db.rollback()
        raise HTTPException(status_code=400, detail="State không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.")

    db_state = db.query(OutlookOAuthState).filter(OutlookOAuthState.state == state).first()
    if not db_state:
        db.rollback()
        raise HTTPException(status_code=400, detail="State không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.")
    user_id = db_state.user_id
    db.commit()

    # Exchange code → token
    tenant = settings.MICROSOFT_TENANT_ID or "common"
    token_url = MICROSOFT_TOKEN_URL.format(tenant=tenant)

    token_payload = {
        "client_id": settings.MICROSOFT_CLIENT_ID,
        "client_secret": settings.MICROSOFT_CLIENT_SECRET,
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": settings.MICROSOFT_REDIRECT_URI,
        "scope": GRAPH_SCOPES,
    }
    if code_verifier:
        token_payload["code_verifier"] = code_verifier

    try:
        response = httpx.post(token_url, data=token_payload, timeout=15)
        response.raise_for_status()
        token_data = response.json()
    except httpx.HTTPStatusError as e:
        err_body = {}
        try:
            err_body = e.response.json()
        except Exception:
            pass
        logger.warning("Microsoft token exchange failed: %s", err_body.get("error_description", str(e)))
        if client_mode == "desktop":
            return _render_desktop_callback_html(False, "Không thể xác thực với Microsoft. Vui lòng thử kết nối lại.")
        raise HTTPException(status_code=502, detail="Không thể xác thực với Microsoft. Vui lòng thử kết nối lại.")
    except Exception as e:
        logger.error(f"Lỗi trong outlook.py: {e}", exc_info=True)
        if client_mode == "desktop":
            return _render_desktop_callback_html(False, "Không thể kết nối Microsoft. Vui lòng thử lại sau.")
        raise HTTPException(status_code=502, detail="Không thể kết nối Microsoft. Vui lòng thử lại sau.")

    # Lấy thông tin user Microsoft
    access_token = token_data.get("access_token", "")
    microsoft_email = None
    microsoft_account_id = None

    try:
        user_resp = httpx.get(
            "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        if user_resp.status_code == 200:
            user_data = user_resp.json()
            microsoft_email = user_data.get("mail") or user_data.get("userPrincipalName")
            microsoft_account_id = user_data.get("id")
    except Exception:
        pass  # Không block nếu lỗi lấy thông tin user

    OutlookTokenService.save_token(
        user_id=user_id,
        token_response=token_data,
        microsoft_email=microsoft_email,
        microsoft_account_id=microsoft_account_id,
        db=db,
    )

    if client_mode == "desktop":
        email_label = f" ({microsoft_email})" if microsoft_email else ""
        return _render_desktop_callback_html(
            True,
            f"Đã kết nối tài khoản Microsoft Outlook{email_label} thành công.",
        )

    frontend_url = _outlook_frontend_redirect("connected=true")
    return RedirectResponse(url=frontend_url)


# ── POST /outlook/connect/disconnect ──────────────────────────────────────────
@router.post(
    "/connect/disconnect",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
def disconnect_outlook(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ngắt kết nối Outlook — xóa token khỏi DB."""
    user_id = current_user.id
    success = OutlookTokenService.revoke(user_id, db)
    return {"ok": True, "message": "Đã ngắt kết nối Microsoft Outlook" if success else "Tài khoản chưa kết nối"}


# ── GET /outlook/calendars ─────────────────────────────────────────────────────
@router.get("/calendars", dependencies=[Depends(permission_checker("VIEW_OUTLOOK"))])
async def list_outlook_calendars(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Lấy danh sách calendar từ Graph API."""
    owner_id, _ = OutlookTokenService.get_shared_connection_info(current_user.id, db)
    target_user_id = owner_id or current_user.id
    try:
        token = await OutlookTokenService.get_access_token_async(target_user_id, db)
    except TokenNotConnectedError:
        raise HTTPException(status_code=401, detail="Chưa kết nối Microsoft Outlook")
    except TokenRefreshError as e:
        raise HTTPException(status_code=401, detail=str(e))

    try:
        try:
            calendars = await OutlookGraphService.list_calendars(token)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 401:
                raise
            refreshed = await OutlookTokenService.get_access_token_async(target_user_id, db, force_refresh=True)
            calendars = await OutlookGraphService.list_calendars(refreshed)
        return {"calendars": calendars}
    except TokenRefreshError as e:
        raise HTTPException(status_code=401, detail=str(e))
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Lỗi Graph API: {e.response.status_code}")
    except Exception as e:
        logger.error(f"Lỗi trong outlook.py: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Không thể tải lịch Outlook. Vui lòng thử lại sau.")


# ── POST /outlook/calendar/select ─────────────────────────────────────────────
@router.post(
    "/calendar/select",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
def select_calendar(
    calendar_id: str = Query(...),
    calendar_name: str = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Lưu calendar được chọn để sync."""
    clean_id = calendar_id.strip()
    clean_name = calendar_name.strip()
    if not clean_id or not clean_name:
        raise HTTPException(status_code=400, detail="calendar_id và calendar_name không được để trống.")
    if len(clean_id) > 512 or len(clean_name) > 255:
        raise HTTPException(status_code=400, detail="Giá trị calendar_id hoặc calendar_name quá dài.")

    user_id = current_user.id
    success = OutlookTokenService.update_calendar(user_id, clean_id, clean_name, db)
    if not success:
        raise HTTPException(status_code=404, detail="Chưa kết nối Microsoft Outlook")
    return {"ok": True, "calendar_id": clean_id, "calendar_name": clean_name}


# ── POST /outlook/sync ─────────────────────────────────────────────────────────
@router.post(
    "/sync",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
@router.post(
    "/sync/",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
async def sync_outlook_calendar(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Sync thủ công toàn bộ lesson trong khoảng ngày lên Outlook.
    Commit theo từng buổi học để bảo toàn tiến độ nếu có lỗi giữa chừng.
    """
    user_id = current_user.id

    if not _is_outlook_configured():
        raise HTTPException(status_code=503, detail="Microsoft OAuth chưa được cấu hình trong .env")

    if not OutlookTokenService.is_connected(user_id, db):
        raise HTTPException(status_code=401, detail="Chưa kết nối tài khoản Microsoft Outlook. Vui lòng kết nối trước.")

    calendar_id = OutlookTokenService.get_calendar_id(user_id, db)
    if not calendar_id:
        raise HTTPException(status_code=400, detail="Chưa chọn Calendar để đồng bộ. Vui lòng chọn Calendar.")

    if not start_date:
        start_date = vn_today().replace(day=1)
    if not end_date:
        end_date = start_date + timedelta(days=60)
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="Ngày kết thúc không được nhỏ hơn ngày bắt đầu.")
    if (end_date - start_date).days > MAX_SYNC_RANGE_DAYS:
        raise HTTPException(
            status_code=400,
            detail=f"Khoảng thời gian đồng bộ tối đa là {MAX_SYNC_RANGE_DAYS} ngày mỗi lần.",
        )

    try:
        token = await OutlookTokenService.get_access_token_async(user_id, db)
    except (TokenNotConnectedError, TokenRefreshError) as e:
        raise HTTPException(status_code=401, detail=str(e))

    # Exclude deleted lessons, soft-deleted classes, and orphan makeups whose original lesson was deleted
    OrigLesson = aliased(Lesson)
    all_lessons = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.date >= start_date,
        Lesson.date <= end_date,
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        sa.or_(
            Lesson.makeup_for_lesson_id.is_(None),
            Lesson.makeup_for_lesson_id.in_(
                db.query(OrigLesson.id).filter(OrigLesson.deleted_at.is_(None))
            ),
        ),
    ).order_by(Lesson.date, Lesson.start_time, Lesson.id.asc()).all()

    classes_map = {c.id: c for c in db.query(Class_).filter(Class_.deleted_at.is_(None)).all()}
    teachers_map = {t.id: t.full_name for t in db.query(Teacher).all()}
    subjects_map = {s.id: s.name for s in db.query(Subject).all()}

    scanned = len(all_lessons)
    created = updated = skipped = failed = 0
    details = []
    now = utc_now()

    async def _call_graph_with_refresh(op):
        nonlocal token
        try:
            return await op(token)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 401:
                raise
            token = await OutlookTokenService.get_access_token_async(user_id, db, force_refresh=True)
            return await op(token)

    for lesson in all_lessons:
        cls = classes_map.get(lesson.class_id)
        class_name = cls.name if cls else f"Lớp #{lesson.class_id}"
        class_code = cls.code if cls else None
        teacher_name = teachers_map.get(lesson.teacher_id, "Chưa phân công")
        subject_name = subjects_map.get(lesson.subject_id)
        time_str = (
            f"{lesson.start_time.strftime('%H:%M')} - {lesson.end_time.strftime('%H:%M')}"
            if lesson.start_time and lesson.end_time else "--:--"
        )

        if not lesson.date or not lesson.start_time or not lesson.end_time:
            failed += 1
            lesson.outlook_sync_status = "failed"
            lesson.outlook_sync_error = "Thiếu thông tin ngày hoặc giờ học"
            lesson.outlook_last_sync = utc_now()
            db.commit()
            details.append({
                "direction": "EduManager → Outlook",
                "lesson_id": lesson.id,
                "class_name": class_name,
                "teacher_name": teacher_name,
                "subject_name": subject_name,
                "date": str(lesson.date),
                "time": time_str,
                "action": "failed",
                "outlook_event_id": None,
                "status": "error",
                "message": "Thiếu thông tin ngày hoặc giờ học",
            })
            continue

        try:
            # Cancelled lesson: cancel existing Outlook event or skip (never create a live event)
            if lesson.status == "cancelled":
                if not lesson.outlook_event_id:
                    lesson.outlook_sync_status = "skipped"
                    lesson.outlook_last_sync = utc_now()
                    lesson.outlook_sync_error = None
                    skipped += 1
                    action_label = "skipped"
                    msg = "Bỏ qua buổi học đã hủy chưa đồng bộ"
                    status_label = "skipped"
                else:
                    orig_subject = format_cancel_subject(
                        class_code=class_code,
                        class_name=class_name,
                        subject_name=subject_name,
                        teacher_name=teacher_name,
                    )
                    try:
                        ok_cancel = await _call_graph_with_refresh(
                            lambda tk: OutlookGraphService.cancel_event(
                                access_token=tk,
                                event_id=lesson.outlook_event_id,
                                lesson_id=lesson.id,
                                original_subject=orig_subject,
                            )
                        )
                    except httpx.HTTPStatusError as cancel_err:
                        if cancel_err.response.status_code == 404:
                            ok_cancel = True
                            lesson.outlook_event_id = None
                        else:
                            raise
                    if ok_cancel:
                        lesson.outlook_sync_status = "cancelled"
                        lesson.outlook_last_sync = utc_now()
                        lesson.outlook_sync_error = None
                        updated += 1
                        action_label = "updated"
                        msg = "Đã đánh dấu hủy sự kiện trên Outlook"
                        status_label = "success"
                    else:
                        lesson.outlook_sync_status = "failed"
                        lesson.outlook_sync_error = "Không thể đánh dấu hủy sự kiện"
                        failed += 1
                        action_label = "failed"
                        msg = "Không thể đánh dấu hủy sự kiện"
                        status_label = "error"

                db.commit()
                details.append({
                    "direction": "EduManager → Outlook",
                    "lesson_id": lesson.id,
                    "class_name": class_name,
                    "teacher_name": teacher_name,
                    "subject_name": subject_name,
                    "date": str(lesson.date),
                    "time": time_str,
                    "action": action_label,
                    "outlook_event_id": lesson.outlook_event_id,
                    "status": status_label,
                    "message": msg,
                })
                continue

            if not lesson.outlook_event_id:
                event_id = await _call_graph_with_refresh(
                    lambda tk: OutlookGraphService.create_event(
                        access_token=tk,
                        calendar_id=calendar_id,
                        lesson_id=lesson.id,
                        lesson_date=lesson.date,
                        start_time=lesson.start_time,
                        end_time=lesson.end_time,
                        class_name=class_name,
                        class_code=class_code,
                        teacher_name=teacher_name,
                        subject_name=subject_name,
                        location=lesson.location,
                        mode=lesson.mode,
                        online_link=lesson.online_link,
                        notes=lesson.notes,
                    )
                )
                if event_id:
                    lesson.outlook_event_id = event_id
                    lesson.outlook_sync_status = "synced"
                    lesson.outlook_last_sync = utc_now()
                    lesson.outlook_sync_error = None
                    created += 1
                    action_label = "created"
                    msg = "Tạo mới sự kiện trên Outlook Calendar thành công"
                else:
                    lesson.outlook_sync_status = "failed"
                    lesson.outlook_sync_error = "Graph API không trả về event_id"
                    failed += 1
                    action_label = "failed"
                    msg = "Tạo mới thất bại: không nhận được event_id từ Graph API"
            else:
                try:
                    success = await _call_graph_with_refresh(
                        lambda tk: OutlookGraphService.update_event(
                            access_token=tk,
                            event_id=lesson.outlook_event_id,
                            lesson_id=lesson.id,
                            lesson_date=lesson.date,
                            start_time=lesson.start_time,
                            end_time=lesson.end_time,
                            class_name=class_name,
                            class_code=class_code,
                            teacher_name=teacher_name,
                            subject_name=subject_name,
                            location=lesson.location,
                            mode=lesson.mode,
                            online_link=lesson.online_link,
                            notes=lesson.notes,
                        )
                    )
                    if success:
                        lesson.outlook_sync_status = "synced"
                        lesson.outlook_last_sync = utc_now()
                        lesson.outlook_sync_error = None
                        updated += 1
                        action_label = "updated"
                        msg = "Cập nhật sự kiện Outlook thành công"
                    else:
                        lesson.outlook_sync_status = "failed"
                        failed += 1
                        action_label = "failed"
                        msg = "Cập nhật thất bại"
                except httpx.HTTPStatusError as upd_err:
                    if upd_err.response.status_code != 404:
                        raise
                    # Event was deleted externally on Outlook -> recreate once inline
                    lesson.outlook_event_id = None
                    recreated_id = await _call_graph_with_refresh(
                        lambda tk: OutlookGraphService.create_event(
                            access_token=tk,
                            calendar_id=calendar_id,
                            lesson_id=lesson.id,
                            lesson_date=lesson.date,
                            start_time=lesson.start_time,
                            end_time=lesson.end_time,
                            class_name=class_name,
                            class_code=class_code,
                            teacher_name=teacher_name,
                            subject_name=subject_name,
                            location=lesson.location,
                            mode=lesson.mode,
                            online_link=lesson.online_link,
                            notes=lesson.notes,
                        )
                    )
                    if recreated_id:
                        lesson.outlook_event_id = recreated_id
                        lesson.outlook_sync_status = "synced"
                        lesson.outlook_last_sync = utc_now()
                        lesson.outlook_sync_error = None
                        created += 1
                        action_label = "created"
                        msg = "Sự kiện cũ không còn trên Outlook — đã tạo lại thành công"
                    else:
                        lesson.outlook_sync_status = "failed"
                        lesson.outlook_sync_error = "Không thể tạo lại sự kiện sau 404"
                        failed += 1
                        action_label = "failed"
                        msg = "Không thể tạo lại sự kiện trên Outlook"

            db.commit()
            details.append({
                "direction": "EduManager → Outlook",
                "lesson_id": lesson.id,
                "class_name": class_name,
                "teacher_name": teacher_name,
                "subject_name": subject_name,
                "date": str(lesson.date),
                "time": time_str,
                "action": action_label,
                "outlook_event_id": lesson.outlook_event_id,
                "status": "success" if action_label in ("created", "updated") else "error",
                "message": msg,
            })

        except httpx.HTTPStatusError as e:
            err = f"HTTP {e.response.status_code}"
            try:
                err_body = e.response.json()
                err = err_body.get("error", {}).get("message", err)
            except Exception:
                pass
            lesson.outlook_sync_status = "failed"
            lesson.outlook_sync_error = err[:500]
            lesson.outlook_last_sync = utc_now()
            db.commit()
            failed += 1
            details.append({
                "direction": "EduManager → Outlook",
                "lesson_id": lesson.id,
                "class_name": class_name,
                "teacher_name": teacher_name,
                "subject_name": subject_name,
                "date": str(lesson.date),
                "time": time_str,
                "action": "failed",
                "outlook_event_id": lesson.outlook_event_id,
                "status": "error",
                "message": f"Lỗi Graph API: {err}",
            })
        except Exception as e:
            logger.error(f"Lỗi trong outlook.py: {e}", exc_info=True)
            lesson.outlook_sync_status = "failed"
            lesson.outlook_sync_error = str(e)[:500]
            lesson.outlook_last_sync = utc_now()
            db.commit()
            failed += 1
            details.append({
                "direction": "EduManager → Outlook",
                "lesson_id": lesson.id,
                "class_name": class_name,
                "teacher_name": teacher_name,
                "subject_name": subject_name,
                "date": str(lesson.date),
                "time": time_str,
                "action": "failed",
                "outlook_event_id": lesson.outlook_event_id,
                "status": "error",
                "message": str(e)[:200],
            })

    info = OutlookTokenService.get_connection_info(user_id, db)
    return {
        "connected": True,
        "account_email": info["microsoft_email"] if info else None,
        "sync_direction": "EduManager → Microsoft Outlook (1 chiều)",
        "timezone": "Asia/Ho_Chi_Minh (UTC+07:00)",
        "last_synced_at": utc_now().isoformat(),
        "total_processed": scanned,
        "scanned_count": scanned,
        "created_count": created,
        "updated_count": updated,
        "deleted_count": 0,
        "skipped_count": skipped,
        "conflicts_count": 0,
        "failed_count": failed,
        "date_range": f"{start_date.strftime('%d/%m/%Y')} đến {end_date.strftime('%d/%m/%Y')}",
        "details": details,
    }


# ── POST /outlook/retry-failed ────────────────────────────────────────────────
@router.post(
    "/retry-failed",
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))],
)
async def retry_failed_lessons(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retry tất cả lesson có outlook_sync_status='failed' (kể cả cancel & soft-deleted delete)."""
    user_id = current_user.id

    if not OutlookTokenService.is_connected(user_id, db):
        raise HTTPException(status_code=401, detail="Chưa kết nối Microsoft Outlook")

    failed_lessons = db.query(Lesson).filter(
        Lesson.outlook_sync_status == "failed",
        sa.or_(
            Lesson.deleted_at.is_(None),
            Lesson.outlook_event_id.isnot(None),
        ),
    ).all()

    count = len(failed_lessons)
    if count == 0:
        return {"ok": True, "message": "Không có lesson nào cần retry", "retried": 0}

    sem = asyncio.Semaphore(5)

    async def _bounded_sync(lesson_id: int, action: str):
        async with sem:
            return await sync_lesson_to_outlook_wrapper(lesson_id, action, user_id)

    def _resolve_retry_action(lesson_obj: Lesson) -> str:
        if lesson_obj.deleted_at is not None:
            return "delete"
        if lesson_obj.status == "cancelled":
            return "cancel"
        return "create" if not lesson_obj.outlook_event_id else "update"

    tasks = [_bounded_sync(l.id, _resolve_retry_action(l)) for l in failed_lessons]
    await asyncio.gather(*tasks, return_exceptions=True)

    return {"ok": True, "message": f"Đã kích hoạt retry cho {count} lesson", "retried": count}


async def sync_lesson_to_outlook_wrapper(lesson_id: int, action: str, user_id: int):
    """Wrapper không raise exception để dùng trong gather."""
    try:
        from ..tasks.outlook_sync import sync_lesson_to_outlook
        await sync_lesson_to_outlook(lesson_id, action, user_id)
    except Exception as e:
        logger.error(f"Lỗi trong outlook.py: {e}", exc_info=True)
