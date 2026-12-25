import json
import logging
import secrets
from datetime import timedelta
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from jose import JWTError, jwt
from sqlalchemy import case, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..middleware.auth import (
    create_access_token,
    get_current_user,
    get_current_user_optional,
    get_password_hash,
    verify_password,
)
from ..models.user import User
from ..schemas.user import (
    ChangePasswordRequest,
    LoginRequest,
    RevokeSessionsRequest,
    TokenResponse,
    TwoFactorConfirmRequest,
    TwoFactorDisableRequest,
    TwoFactorRecoveryCodesRequest,
    UserCreate,
    UserResponse,
)
from ..services.audit import record_audit_event
from ..services.auth_sessions import (
    RefreshSessionError,
    RefreshTokenReuseError,
    get_refresh_session_family,
    issue_refresh_session,
    revoke_refresh_session,
    revoke_session_family,
    revoke_user_sessions,
    rotate_refresh_session,
)
from ..services.permissions import effective_permissions, require_full_admin, validate_permissions
from ..services.rate_limiter import login_rate_limiter
from ..services.recovery_codes import consume_recovery_code, generate_recovery_codes, hash_recovery_codes
from ..services.secret_storage import is_protected, protect_secret, reveal_secret
from ..services.totp import new_secret, verify_code, verify_code_with_step
from ..services.user_account import validate_student_assignment, validate_teacher_assignment
from ..utils.time import utc_now

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])


def _client_host(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _enforce_rate_limit(key: str, limit: int, window_seconds: int, detail: str) -> None:
    allowed, retry_after = login_rate_limiter.allow(key, limit, window_seconds)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
            headers={"Retry-After": str(retry_after)},
        )


def _consume_totp_login_step(db: Session, user: User, step: int) -> bool:
    """Atomically advance two_factor_last_used_step to block TOTP replay within 90s."""
    updated = db.query(User).filter(
        User.id == user.id,
        or_(
            User.two_factor_last_used_step.is_(None),
            User.two_factor_last_used_step < step,
        ),
    ).update(
        {User.two_factor_last_used_step: step},
        synchronize_session=False,
    )
    return updated == 1


def _consume_recovery_code_atomic(db: Session, user: User, code: str | None) -> bool:
    """Compare-and-swap recovery code JSON so concurrent logins cannot reuse one code."""
    old_codes = user.two_factor_recovery_codes
    valid_recovery, remaining_codes = consume_recovery_code(old_codes, code)
    if not valid_recovery:
        return False
    updated = db.query(User).filter(
        User.id == user.id,
        User.two_factor_recovery_codes == old_codes,
    ).update(
        {User.two_factor_recovery_codes: remaining_codes},
        synchronize_session=False,
    )
    if updated == 1:
        user.two_factor_recovery_codes = remaining_codes
        return True
    return False


def _cookie_secure() -> bool:
    return settings.AUTH_COOKIE_SECURE if settings.AUTH_COOKIE_SECURE is not None else settings.ENVIRONMENT.lower() == "production"


def _set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.AUTH_COOKIE_NAME,
        value=token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=True,
        secure=_cookie_secure(),
        samesite=settings.AUTH_COOKIE_SAMESITE,
        domain=settings.AUTH_COOKIE_DOMAIN,
        path=settings.AUTH_COOKIE_PATH,
    )


def _reveal_two_factor_secret(stored: str | None) -> str | None:
    try:
        return reveal_secret(stored)
    except ValueError as exc:
        logger.warning("Failed to decrypt stored 2FA secret: %s", exc.__class__.__name__)
        return None


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.AUTH_COOKIE_NAME,
        domain=settings.AUTH_COOKIE_DOMAIN,
        path=settings.AUTH_COOKIE_PATH,
    )


def _record_failed_login(db: Session, user: User) -> bool:
    """Atomically count a failed password/OTP attempt and apply account lockout."""
    now = utc_now()
    attempts = func.coalesce(User.failed_login_attempts, 0) + 1
    lock_threshold = max(int(settings.LOGIN_MAX_FAILURES), 1)
    reached_threshold = attempts >= lock_threshold
    lock_expiry = now + timedelta(minutes=settings.LOGIN_LOCK_MINUTES)

    # Do the increment in SQL so concurrent requests cannot overwrite each
    # other's counters and evade the per-account lockout.
    db.query(User).filter(
        User.id == user.id,
        or_(User.locked_until.is_(None), User.locked_until <= now),
    ).update(
        {
            User.failed_login_attempts: case(
                (reached_threshold, 0),
                else_=attempts,
            ),
            User.locked_until: case(
                (reached_threshold, lock_expiry),
                else_=None,
            ),
        },
        synchronize_session=False,
    )
    db.commit()
    db.refresh(user)
    return bool(user.locked_until and user.locked_until > now)

@router.get("/setup-status")
def get_setup_status(db: Session = Depends(get_db)):
    """Kiểm tra xem hệ thống có cần thiết lập tài khoản quản trị viên ban đầu hay không."""
    total_users = db.query(User).count()
    return {"needs_setup": total_users == 0}


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    client_host = _client_host(request)
    rate_key = f"{client_host}:{username}"
    ip_rate_key = f"login-ip:{client_host}"
    _enforce_rate_limit(
        rate_key,
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần thử đăng nhập. Vui lòng thử lại sau.",
    )
    _enforce_rate_limit(
        ip_rate_key,
        max(settings.LOGIN_RATE_LIMIT * 6, 60),
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều yêu cầu đăng nhập từ địa chỉ này. Vui lòng thử lại sau.",
    )

    user = db.query(User).filter(User.username == username).first()
    if user and user.locked_until and user.locked_until > utc_now():
        raise HTTPException(status_code=status.HTTP_423_LOCKED, detail="Tài khoản đang tạm khóa do đăng nhập sai nhiều lần.")
    if not user or not verify_password(payload.password, user.password_hash):
        if user:
            locked = _record_failed_login(db, user)
            record_audit_event(
                db,
                user,
                "auth.login_locked" if locked else "auth.login_failed",
                "auth",
                user.id,
                f"Tài khoản {user.username} bị tạm khóa do sai mật khẩu" if locked else f"Đăng nhập thất bại: {user.username}",
                {"ip": client_host, "reason": "invalid_password"},
            )
            db.commit()
        raise HTTPException(status_code=400, detail="Tên đăng nhập hoặc mật khẩu không đúng")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Tài khoản đã bị vô hiệu hóa")
    if user.two_factor_enabled:
        secret = _reveal_two_factor_secret(user.two_factor_secret)
        matched_step = verify_code_with_step(secret, payload.otp)
        valid_otp = False
        if matched_step is not None:
            valid_otp = _consume_totp_login_step(db, user, matched_step)
        valid_recovery = False
        if not valid_otp:
            valid_recovery = _consume_recovery_code_atomic(db, user, payload.otp)
        if not valid_otp and not valid_recovery:
            locked = _record_failed_login(db, user)
            record_audit_event(
                db,
                user,
                "auth.login_locked" if locked else "auth.login_failed",
                "auth",
                user.id,
                f"Tài khoản {user.username} bị tạm khóa do sai mã 2FA" if locked else f"Sai mã xác thực 2 bước: {user.username}",
                {"ip": client_host, "reason": "invalid_or_replayed_2fa"},
            )
            db.commit()
            if locked:
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail="Tài khoản đang tạm khóa do nhập sai mã xác thực nhiều lần.",
                )
            raise HTTPException(status_code=401, detail="Mã xác thực 2 bước không đúng hoặc đã hết hạn.")
        if secret and user.two_factor_secret and not is_protected(user.two_factor_secret):
            user.two_factor_secret = protect_secret(secret)

    user.last_login = utc_now()
    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()

    login_rate_limiter.reset(rate_key)

    family_id = secrets.token_urlsafe(24)
    refresh_token = issue_refresh_session(user, request, db, family_id=family_id)
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        data={"sub": user.username, "sid": family_id},
        expires_delta=access_token_expires,
    )
    _set_refresh_cookie(response, refresh_token)
    return {"access_token": access_token, "token_type": "bearer", "user": user}


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_token = request.cookies.get(settings.AUTH_COOKIE_NAME)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Không tìm thấy refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        user, replacement = rotate_refresh_session(raw_token, request, db)
    except RefreshTokenReuseError as exc:
        _clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    except RefreshSessionError as exc:
        _clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    family_id = get_refresh_session_family(replacement, db)
    access_token = create_access_token(
        data={"sub": user.username, "sid": family_id},
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    _set_refresh_cookie(response, replacement)
    return {"access_token": access_token, "token_type": "bearer", "user": user}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    revoke_refresh_session(request.cookies.get(settings.AUTH_COOKIE_NAME), db)
    auth_header = request.headers.get("authorization", "")
    logout_user: User | None = None
    if auth_header.lower().startswith("bearer "):
        bearer_token = auth_header[7:].strip()
        if bearer_token:
            try:
                token_payload = jwt.decode(
                    bearer_token,
                    settings.SECRET_KEY,
                    algorithms=["HS256"],
                    options={"verify_exp": False},
                )
                sid = token_payload.get("sid")
                sub = token_payload.get("sub")
                if isinstance(sid, str) and sid:
                    revoke_session_family(db, sid)
                if isinstance(sub, str) and sub:
                    logout_user = db.query(User).filter(User.username == sub).first()
            except JWTError:
                pass
    if logout_user is not None:
        record_audit_event(
            db,
            logout_user,
            "auth.logout",
            "auth",
            logout_user.id,
            f"Đăng xuất tài khoản {logout_user.username}",
            {"ip": _client_host(request)},
        )
        db.commit()
    _clear_refresh_cookie(response)
    return {"message": "Đã đăng xuất và thu hồi phiên hiện tại."}


@router.post("/2fa/setup")
def setup_two_factor(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.two_factor_enabled:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Xác thực 2 bước đã bật. Hãy xác minh mật khẩu và mã hiện tại để tắt trước khi thiết lập lại.",
        )
    secret = new_secret()
    current_user.two_factor_secret = protect_secret(secret)
    current_user.two_factor_enabled = False
    current_user.two_factor_recovery_codes = None
    current_user.two_factor_last_used_step = None
    db.commit()
    label = quote(f"{settings.TOTP_ISSUER}:{current_user.username}")
    issuer = quote(settings.TOTP_ISSUER)
    return {
        "secret": secret,
        "otpauth_url": f"otpauth://totp/{label}?secret={secret}&issuer={issuer}",
        "message": "Hãy thêm khóa vào ứng dụng xác thực rồi xác nhận bằng mã 6 số.",
    }


@router.post("/2fa/confirm")
def confirm_two_factor(
    payload: TwoFactorConfirmRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(
        f"2fa-confirm:{_client_host(request)}:{current_user.id}",
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần xác nhận 2FA. Vui lòng thử lại sau.",
    )
    if current_user.two_factor_enabled:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Xác thực 2 bước đã được kích hoạt.",
        )
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hiện tại không đúng.")
    secret = _reveal_two_factor_secret(current_user.two_factor_secret)
    if not verify_code(secret, payload.code):
        raise HTTPException(status_code=400, detail="Mã xác thực 2 bước không đúng.")
    recovery_codes = generate_recovery_codes()
    current_user.two_factor_enabled = True
    current_user.two_factor_recovery_codes = hash_recovery_codes(recovery_codes)
    current_user.two_factor_last_used_step = None
    record_audit_event(
        db,
        current_user,
        "auth.2fa_enabled",
        "auth",
        current_user.id,
        f"Bật xác thực 2 bước cho tài khoản {current_user.username}",
    )
    db.commit()
    return {"enabled": True, "recovery_codes": recovery_codes, "message": "Đã bật xác thực 2 bước. Hãy lưu các mã khôi phục ở nơi an toàn."}


@router.post("/2fa/disable")
def disable_two_factor(
    payload: TwoFactorDisableRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(
        f"2fa-disable:{_client_host(request)}:{current_user.id}",
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần thử tắt 2FA. Vui lòng thử lại sau.",
    )
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hoặc mã xác thực 2 bước không đúng.")
    secret = _reveal_two_factor_secret(current_user.two_factor_secret)
    valid_otp = verify_code(secret, payload.code)
    valid_recovery = False
    if not valid_otp:
        valid_recovery = _consume_recovery_code_atomic(db, current_user, payload.code)
    if not valid_otp and not valid_recovery:
        raise HTTPException(status_code=400, detail="Mật khẩu hoặc mã xác thực 2 bước không đúng.")
    current_user.two_factor_enabled = False
    current_user.two_factor_secret = None
    current_user.two_factor_recovery_codes = None
    current_user.two_factor_last_used_step = None
    record_audit_event(
        db,
        current_user,
        "auth.2fa_disabled",
        "auth",
        current_user.id,
        f"Tắt xác thực 2 bước cho tài khoản {current_user.username}",
        {"used_recovery_code": valid_recovery},
    )
    db.commit()
    return {"enabled": False, "message": "Đã tắt xác thực 2 bước."}


@router.post("/2fa/recovery-codes")
def regenerate_recovery_codes(
    payload: TwoFactorRecoveryCodesRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(
        f"2fa-recovery:{_client_host(request)}:{current_user.id}",
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần thử tạo lại mã khôi phục. Vui lòng thử lại sau.",
    )
    if not current_user.two_factor_enabled:
        raise HTTPException(status_code=400, detail="Xác thực 2 bước chưa được bật.")
    if not verify_password(payload.password, current_user.password_hash) or not verify_code(_reveal_two_factor_secret(current_user.two_factor_secret), payload.code):
        raise HTTPException(status_code=400, detail="Mật khẩu hoặc mã xác thực 2 bước không đúng.")
    recovery_codes = generate_recovery_codes()
    current_user.two_factor_recovery_codes = hash_recovery_codes(recovery_codes)
    record_audit_event(
        db,
        current_user,
        "auth.2fa_recovery_regenerated",
        "auth",
        current_user.id,
        f"Tạo lại mã khôi phục 2FA cho tài khoản {current_user.username}",
    )
    db.commit()
    return {"recovery_codes": recovery_codes, "message": "Đã tạo lại mã khôi phục. Các mã cũ không còn sử dụng được."}

@router.post("/register", response_model=UserResponse)
def register(
    user: UserCreate,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    total_users = db.query(User).count()
    if total_users == 0:
        _enforce_rate_limit(
            f"bootstrap-register:{_client_host(request)}",
            settings.LOGIN_RATE_LIMIT,
            settings.LOGIN_RATE_WINDOW_SECONDS,
            "Có quá nhiều lần thử thiết lập quản trị viên ban đầu. Vui lòng thử lại sau.",
        )
    if total_users == 0 and user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tài khoản đầu tiên phải có chức vụ quản trị viên.",
        )
    if total_users == 0:
        # Never expose an unauthenticated production bootstrap endpoint. A
        # deployment can provide a one-time token through its secret store.
        if settings.ENVIRONMENT.lower() == "production":
            import hmac
            supplied = request.headers.get("X-EduManager-Bootstrap-Token", "")
            if not settings.BOOTSTRAP_TOKEN or not supplied or not hmac.compare_digest(supplied, settings.BOOTSTRAP_TOKEN):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Production cần mã bootstrap hợp lệ để tạo quản trị viên đầu tiên.",
                )
        if user.permissions is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tài khoản quản trị đầu tiên phải dùng bộ quyền mặc định toàn quyền.",
            )
    if total_users > 0:
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Vui lòng đăng nhập để tạo người dùng mới",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Chỉ quản trị viên mới có quyền tạo người dùng"
            )
        if "MANAGE_USERS" not in effective_permissions(current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Bạn chưa được cấp quyền quản lý tài khoản.",
            )
        if user.role == "admin" or user.permissions is not None:
            require_full_admin(current_user)

    normalized_username = user.username.strip().lower()
    normalized_email = str(user.email).strip().lower()
    if db.query(User).filter(func.lower(User.username) == normalized_username).first():
        raise HTTPException(status_code=400, detail="Tên đăng nhập đã tồn tại.")
    if db.query(User).filter(func.lower(User.email) == normalized_email).first():
        raise HTTPException(status_code=400, detail="Email đã được sử dụng.")

    teacher_id = validate_teacher_assignment(
        db,
        role=user.role,
        teacher_id=user.teacher_id,
    )
    student_id = validate_student_assignment(
        db,
        role=user.role,
        student_id=user.student_id,
    )

    hashed_password = get_password_hash(user.password)
    db_user = User(
        username=normalized_username,
        email=normalized_email,
        password_hash=hashed_password,
        full_name=user.full_name,
        role=user.role,
        teacher_id=teacher_id,
        student_id=student_id,
        is_active=True if total_users == 0 else user.is_active,
        password_changed_at=utc_now(),
        permissions_json=(
            json.dumps(validate_permissions(user.permissions), ensure_ascii=False)
            if user.permissions is not None else None
        ),
    )
    try:
        db.add(db_user)
        db.flush()
        record_audit_event(
            db,
            current_user or db_user,
            "auth.user_registered",
            "user",
            db_user.id,
            f"Đăng ký tài khoản {db_user.username}",
            {"role": db_user.role, "bootstrap": total_users == 0},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Tên đăng nhập hoặc email đã tồn tại.")
    db.refresh(db_user)
    return db_user

@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user

@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    http_request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(
        f"change-password:{_client_host(http_request)}:{current_user.id}",
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần thử đổi mật khẩu. Vui lòng thử lại sau.",
    )
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hiện tại không đúng.")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="Mật khẩu mới phải khác mật khẩu hiện tại.")

    current_user.password_hash = get_password_hash(payload.new_password)
    current_user.password_changed_at = utc_now()
    record_audit_event(
        db,
        current_user,
        "auth.password_changed",
        "auth",
        current_user.id,
        f"Đổi mật khẩu tài khoản {current_user.username}",
    )
    db.commit()
    revoke_user_sessions(current_user.id, db)
    return {"message": "Đổi mật khẩu thành công."}


@router.post("/revoke-sessions")
def revoke_sessions(
    payload: RevokeSessionsRequest,
    http_request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Invalidate all existing JWT access tokens for the current account."""
    _enforce_rate_limit(
        f"revoke-sessions:{_client_host(http_request)}:{current_user.id}",
        settings.LOGIN_RATE_LIMIT,
        settings.LOGIN_RATE_WINDOW_SECONDS,
        "Có quá nhiều lần thử thu hồi phiên. Vui lòng thử lại sau.",
    )
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hiện tại không đúng.")
    current_user.password_changed_at = utc_now()
    record_audit_event(
        db,
        current_user,
        "auth.sessions_revoked",
        "auth",
        current_user.id,
        f"Thu hồi toàn bộ phiên đăng nhập của {current_user.username}",
    )
    db.commit()
    revoke_user_sessions(current_user.id, db)
    return {"message": "Đã thu hồi các phiên đăng nhập. Vui lòng đăng nhập lại trên thiết bị này."}
