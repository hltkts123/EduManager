"""
Outlook sync background tasks.
Chạy async sau khi lesson được CREATE / UPDATE / DELETE.
Không block response API chính.
EduManager luôn là nguồn dữ liệu gốc — sync lỗi không rollback lesson.
"""
import asyncio
from datetime import timedelta
from typing import Any, Awaitable, Callable, TypeVar

import httpx
import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..models.lesson import Lesson
from ..models.class_ import Class_
from ..models.teacher import Teacher
from ..models.subject import Subject
from ..services.outlook_token import OutlookTokenService, TokenNotConnectedError, TokenRefreshError
from ..services.outlook_graph import OutlookGraphService, format_cancel_subject
from ..utils.time import utc_now
from app.logger import get_logger

logger = get_logger("app.tasks.outlook_sync")

_UNSET: Any = object()
SYNC_STALE_MINUTES = 5
T = TypeVar("T")


def _get_lesson_context(lesson: Lesson, db: Session) -> dict:
    """Lấy thông tin context của lesson để build event."""
    class_obj = db.query(Class_).filter(Class_.id == lesson.class_id).first()
    teacher_obj = db.query(Teacher).filter(Teacher.id == lesson.teacher_id).first() if lesson.teacher_id else None
    subject_obj = db.query(Subject).filter(Subject.id == lesson.subject_id).first() if lesson.subject_id else None

    return {
        "class_name": class_obj.name if class_obj else f"Lớp #{lesson.class_id}",
        "class_code": class_obj.code if class_obj else None,
        "teacher_name": teacher_obj.full_name if teacher_obj else "Chưa phân công",
        "subject_name": subject_obj.name if subject_obj else None,
        "class_deleted": bool(not class_obj or class_obj.deleted_at is not None),
    }


def _update_lesson_sync_status(
    lesson_id: int,
    db: Session,
    status: str | None,
    event_id: Any = _UNSET,
    error: str | None = None,
):
    """Cập nhật trạng thái sync của lesson trong DB.

    Dùng sentinel `_UNSET` cho `event_id` để phân biệt "không đổi" với
    "xóa event_id về None" (khi event bị xóa trên Outlook hoặc đã delete).
    """
    lesson = db.query(Lesson).filter(Lesson.id == lesson_id).first()
    if not lesson:
        return
    lesson.outlook_sync_status = status
    lesson.outlook_last_sync = utc_now()
    if event_id is not _UNSET:
        lesson.outlook_event_id = event_id
    if error is not None:
        lesson.outlook_sync_error = error[:500]
    else:
        lesson.outlook_sync_error = None
    db.commit()


def _claim_lesson_sync(lesson_id: int, db: Session) -> bool:
    """Atomically claim a lesson for syncing to avoid concurrent duplicate Graph writes."""
    now = utc_now()
    stale_cutoff = now - timedelta(minutes=SYNC_STALE_MINUTES)
    stmt = (
        sa.update(Lesson)
        .where(
            Lesson.id == lesson_id,
            sa.or_(
                Lesson.outlook_sync_status.is_(None),
                Lesson.outlook_sync_status != "syncing",
                Lesson.outlook_last_sync.is_(None),
                Lesson.outlook_last_sync < stale_cutoff,
            ),
        )
        .values(outlook_sync_status="syncing", outlook_last_sync=now)
    )
    result = db.execute(stmt)
    db.commit()
    return (result.rowcount or 0) > 0


async def _run_with_401_retry(
    sync_user_id: int,
    db: Session,
    token: str,
    op: Callable[[str], Awaitable[T]],
) -> tuple[T, str]:
    """Run a Graph API operation; on 401 force-refresh token and retry exactly once."""
    try:
        return await op(token), token
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code != 401:
            raise
        logger.warning(f"[OutlookSync] Graph API trả 401 cho user_id={sync_user_id}, thử refresh token 1 lần...")
        refreshed_token = await OutlookTokenService.get_access_token_async(
            sync_user_id, db, force_refresh=True
        )
        return await op(refreshed_token), refreshed_token


async def sync_lesson_to_outlook(
    lesson_id: int,
    action: str,  # 'create' | 'update' | 'delete' | 'cancel'
    user_id: int,
):
    """
    Task chính: sync một lesson lên Outlook.
    Tạo DB session riêng (chạy trong background thread).

    action:
    - 'create' → tạo event mới
    - 'update' → cập nhật event đã có (hoặc tạo mới inline nếu chưa có / 404)
    - 'delete' → xóa event khỏi Outlook
    - 'cancel' → đánh dấu event là [Đã huỷ]
    """
    db = SessionLocal()
    try:
        # Resolve active connected Outlook owner (supports staff edits using center admin's connection)
        sync_user_id = OutlookTokenService.resolve_active_sync_user_id(user_id, db)
        if not sync_user_id:
            logger.debug(f"[OutlookSync] Không có kết nối Outlook đang hoạt động — bỏ qua sync lesson_id={lesson_id}")
            return

        calendar_id = OutlookTokenService.get_calendar_id(sync_user_id, db)
        if not calendar_id:
            logger.debug(f"[OutlookSync] Chưa chọn calendar — bỏ qua sync lesson_id={lesson_id}")
            return

        lesson = db.query(Lesson).filter(Lesson.id == lesson_id).first()
        if not lesson:
            logger.warning(f"[OutlookSync] Không tìm thấy lesson_id={lesson_id}")
            return

        if action != "delete" and (not lesson.date or not lesson.start_time or not lesson.end_time):
            logger.warning(f"[OutlookSync] Lesson {lesson_id} thiếu date/time — bỏ qua")
            _update_lesson_sync_status(lesson_id, db, "skipped", error="Thiếu ngày hoặc giờ học")
            return

        # Atomically claim the lesson so concurrent workers do not create duplicate Outlook events
        if not _claim_lesson_sync(lesson_id, db):
            logger.info(f"[OutlookSync] Lesson {lesson_id} đang được đồng bộ bởi worker khác — bỏ qua")
            return

        db.refresh(lesson)

        # Lấy access token
        try:
            token = await OutlookTokenService.get_access_token_async(sync_user_id, db)
        except TokenNotConnectedError:
            _update_lesson_sync_status(lesson_id, db, None)
            return
        except TokenRefreshError as e:
            _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
            return

        ctx = _get_lesson_context(lesson, db)

        # Normalize action for cancelled/deleted states so we never resurrect cancelled lessons
        if action in ("create", "update") and lesson.deleted_at is not None:
            action = "delete"
        elif action in ("create", "update") and lesson.status == "cancelled":
            action = "cancel"
        elif action in ("create", "update") and ctx["class_deleted"]:
            action = "delete" if lesson.outlook_event_id else "skip"

        if action == "skip":
            _update_lesson_sync_status(lesson_id, db, "skipped")
            return

        async def _create_inline(active_token: str) -> None:
            event_id, _ = await _run_with_401_retry(
                sync_user_id,
                db,
                active_token,
                lambda tk: OutlookGraphService.create_event(
                    access_token=tk,
                    calendar_id=calendar_id,
                    lesson_id=lesson_id,
                    lesson_date=lesson.date,
                    start_time=lesson.start_time,
                    end_time=lesson.end_time,
                    class_name=ctx["class_name"],
                    class_code=ctx["class_code"],
                    teacher_name=ctx["teacher_name"],
                    subject_name=ctx["subject_name"],
                    location=lesson.location,
                    mode=lesson.mode,
                    online_link=lesson.online_link,
                    notes=lesson.notes,
                ),
            )
            if event_id:
                _update_lesson_sync_status(lesson_id, db, "synced", event_id=event_id)
                logger.info(f"[OutlookSync] ✅ CREATE thành công: lesson_id={lesson_id}, event_id={event_id}")
            else:
                _update_lesson_sync_status(lesson_id, db, "failed", error="Graph API không trả về event_id")

        # ── CREATE ──────────────────────────────────────────────────────────────
        if action == "create":
            if lesson.outlook_event_id:
                logger.info(f"[OutlookSync] lesson_id={lesson_id} đã có event_id={lesson.outlook_event_id}, chuyển sang update")
                action = "update"
            else:
                try:
                    await _create_inline(token)
                except httpx.HTTPStatusError as e:
                    err_msg = f"HTTP {e.response.status_code}: {_extract_graph_error(e)}"
                    _update_lesson_sync_status(lesson_id, db, "failed", error=err_msg)
                    logger.error(f"[OutlookSync] ❌ CREATE thất bại lesson_id={lesson_id}: {err_msg}")
                except TokenRefreshError as e:
                    _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                except Exception as e:
                    _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                    logger.error(f"[OutlookSync] ❌ CREATE lỗi lesson_id={lesson_id}: {e}", exc_info=True)
                return

        # ── UPDATE ──────────────────────────────────────────────────────────────
        if action == "update":
            if not lesson.outlook_event_id:
                logger.info(f"[OutlookSync] lesson_id={lesson_id} chưa có event_id, tạo mới inline")
                try:
                    await _create_inline(token)
                except httpx.HTTPStatusError as e:
                    err_msg = f"HTTP {e.response.status_code}: {_extract_graph_error(e)}"
                    _update_lesson_sync_status(lesson_id, db, "failed", error=err_msg)
                    logger.error(f"[OutlookSync] ❌ CREATE (từ UPDATE) thất bại lesson_id={lesson_id}: {err_msg}")
                except TokenRefreshError as e:
                    _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                except Exception as e:
                    _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                    logger.error(f"[OutlookSync] ❌ CREATE (từ UPDATE) lỗi lesson_id={lesson_id}: {e}", exc_info=True)
                return

            try:
                success, token = await _run_with_401_retry(
                    sync_user_id,
                    db,
                    token,
                    lambda tk: OutlookGraphService.update_event(
                        access_token=tk,
                        event_id=lesson.outlook_event_id,
                        lesson_id=lesson_id,
                        lesson_date=lesson.date,
                        start_time=lesson.start_time,
                        end_time=lesson.end_time,
                        class_name=ctx["class_name"],
                        class_code=ctx["class_code"],
                        teacher_name=ctx["teacher_name"],
                        subject_name=ctx["subject_name"],
                        location=lesson.location,
                        mode=lesson.mode,
                        online_link=lesson.online_link,
                        notes=lesson.notes,
                    ),
                )
                if success:
                    _update_lesson_sync_status(lesson_id, db, "synced")
                    logger.info(f"[OutlookSync] ✅ UPDATE thành công: lesson_id={lesson_id}")
                else:
                    _update_lesson_sync_status(lesson_id, db, "failed", error="Graph API update trả về None")
            except httpx.HTTPStatusError as e:
                if e.response.status_code == 404:
                    # Event bị xóa ngoài Outlook → xóa event_id cũ và tạo lại đúng 1 lần inline (không đệ quy)
                    logger.warning(f"[OutlookSync] Event không tồn tại trên Outlook (404) cho lesson_id={lesson_id}, tạo lại 1 lần...")
                    _update_lesson_sync_status(lesson_id, db, "syncing", event_id=None)
                    try:
                        await _create_inline(token)
                    except httpx.HTTPStatusError as create_err:
                        err_msg = f"HTTP {create_err.response.status_code}: {_extract_graph_error(create_err)}"
                        _update_lesson_sync_status(lesson_id, db, "failed", event_id=None, error=err_msg)
                        logger.error(f"[OutlookSync] ❌ RECREATE thất bại lesson_id={lesson_id}: {err_msg}")
                    except Exception as create_err:
                        _update_lesson_sync_status(lesson_id, db, "failed", event_id=None, error=str(create_err))
                        logger.error(f"[OutlookSync] ❌ RECREATE lỗi lesson_id={lesson_id}: {create_err}", exc_info=True)
                else:
                    err_msg = f"HTTP {e.response.status_code}: {_extract_graph_error(e)}"
                    _update_lesson_sync_status(lesson_id, db, "failed", error=err_msg)
                    logger.error(f"[OutlookSync] ❌ UPDATE thất bại lesson_id={lesson_id}: {err_msg}")
            except TokenRefreshError as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
            except Exception as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                logger.error(f"[OutlookSync] ❌ UPDATE lỗi lesson_id={lesson_id}: {e}", exc_info=True)
            return

        # ── CANCEL ──────────────────────────────────────────────────────────────
        if action == "cancel":
            if not lesson.outlook_event_id:
                _update_lesson_sync_status(lesson_id, db, "skipped")
                return

            try:
                original_subject = format_cancel_subject(
                    class_code=ctx.get("class_code"),
                    class_name=ctx.get("class_name"),
                    subject_name=ctx.get("subject_name"),
                    teacher_name=ctx.get("teacher_name"),
                )
                success, _ = await _run_with_401_retry(
                    sync_user_id,
                    db,
                    token,
                    lambda tk: OutlookGraphService.cancel_event(
                        access_token=tk,
                        event_id=lesson.outlook_event_id,
                        lesson_id=lesson_id,
                        original_subject=original_subject,
                    ),
                )
                status = "cancelled" if success else "failed"
                _update_lesson_sync_status(lesson_id, db, status)
                if success:
                    logger.info(f"[OutlookSync] ✅ CANCEL thành công: lesson_id={lesson_id}")
            except httpx.HTTPStatusError as e:
                if e.response.status_code == 404:
                    _update_lesson_sync_status(lesson_id, db, "cancelled", event_id=None)
                else:
                    err_msg = f"HTTP {e.response.status_code}: {_extract_graph_error(e)}"
                    _update_lesson_sync_status(lesson_id, db, "failed", error=err_msg)
                    logger.error(f"[OutlookSync] ❌ CANCEL thất bại lesson_id={lesson_id}: {err_msg}")
            except TokenRefreshError as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
            except Exception as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                logger.error(f"[OutlookSync] ❌ CANCEL lỗi lesson_id={lesson_id}: {e}", exc_info=True)
            return

        # ── DELETE ──────────────────────────────────────────────────────────────
        if action == "delete":
            if not lesson.outlook_event_id:
                _update_lesson_sync_status(lesson_id, db, "skipped")
                return

            try:
                success, _ = await _run_with_401_retry(
                    sync_user_id,
                    db,
                    token,
                    lambda tk: OutlookGraphService.delete_event(
                        access_token=tk,
                        event_id=lesson.outlook_event_id,
                        lesson_id=lesson_id,
                    ),
                )
                if success:
                    _update_lesson_sync_status(lesson_id, db, "deleted", event_id=None)
                    logger.info(f"[OutlookSync] ✅ DELETE thành công: lesson_id={lesson_id}")
                else:
                    _update_lesson_sync_status(lesson_id, db, "failed", error="Graph API delete trả về False")
            except httpx.HTTPStatusError as e:
                if e.response.status_code == 404:
                    _update_lesson_sync_status(lesson_id, db, "deleted", event_id=None)
                else:
                    err_msg = f"HTTP {e.response.status_code}: {_extract_graph_error(e)}"
                    _update_lesson_sync_status(lesson_id, db, "failed", error=err_msg)
                    logger.error(f"[OutlookSync] ❌ DELETE thất bại lesson_id={lesson_id}: {err_msg}")
            except TokenRefreshError as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
            except Exception as e:
                _update_lesson_sync_status(lesson_id, db, "failed", error=str(e))
                logger.error(f"[OutlookSync] ❌ DELETE lỗi lesson_id={lesson_id}: {e}", exc_info=True)

    except Exception as e:
        logger.error(f"[OutlookSync] Lỗi không xử lý được cho lesson_id={lesson_id}: {e}", exc_info=True)
    finally:
        db.close()


def _extract_graph_error(exc: httpx.HTTPStatusError) -> str:
    """Trích xuất thông báo lỗi từ Graph API response."""
    try:
        data = exc.response.json()
        err = data.get("error", {})
        return err.get("message", str(exc))
    except Exception:
        return str(exc)


def run_sync_task(lesson_id: int, action: str, user_id: int):
    """
    Wrapper để chạy async task từ FastAPI BackgroundTasks (sync context).
    Tránh dùng asyncio.get_event_loop() (deprecated trên Python 3.12).
    """
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(sync_lesson_to_outlook(lesson_id, action, user_id))
    except RuntimeError:
        asyncio.run(sync_lesson_to_outlook(lesson_id, action, user_id))
