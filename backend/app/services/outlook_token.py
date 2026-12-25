"""
OutlookTokenService — Quản lý lifecycle của OAuth token Microsoft.

Responsibilities:
- Lưu / đọc / xóa token từ DB (đã mã hoá).
- Tự động refresh token khi sắp hết hạn.
- Không bao giờ trả access_token về frontend.
"""
import asyncio
from datetime import datetime, timedelta, timezone
import threading
import httpx
from sqlalchemy.orm import Session

from ..models.microsoft_token import MicrosoftOAuthToken
from ..config import settings
from ..utils.time import utc_now
from .secret_storage import is_protected, protect_secret, reveal_secret
from app.logger import get_logger

logger = get_logger("app.services.outlook_token")

# Token coi là hết hạn nếu còn dưới 5 phút
TOKEN_EXPIRY_BUFFER_MINUTES = 5

# Microsoft token endpoint
TOKEN_URL = "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"


class TokenNotConnectedError(Exception):
    """Raised khi user chưa kết nối Outlook."""
    pass


class TokenRefreshError(Exception):
    """Raised khi không thể refresh token."""
    pass


_refresh_locks: dict[int, threading.Lock] = {}
_refresh_locks_guard = threading.Lock()


def _get_refresh_lock(user_id: int) -> threading.Lock:
    """Thread-safe & event-loop-agnostic lock per user_id (safe across asyncio.run loops)."""
    with _refresh_locks_guard:
        lock = _refresh_locks.get(user_id)
        if lock is None:
            lock = threading.Lock()
            _refresh_locks[user_id] = lock
        return lock


def _is_token_expiring(record: MicrosoftOAuthToken) -> bool:
    buffer = timedelta(minutes=TOKEN_EXPIRY_BUFFER_MINUTES)
    now = utc_now()
    expires_at = record.token_expires_at
    if expires_at.tzinfo is not None:
        now = now.replace(tzinfo=timezone.utc)
    return expires_at - now < buffer


class OutlookTokenService:

    @staticmethod
    def is_connected(user_id: int, db: Session) -> bool:
        """Kiểm tra user có kết nối Outlook và token còn hợp lệ không."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()
        return record is not None

    @staticmethod
    def get_connection_info(user_id: int, db: Session) -> dict | None:
        """Trả về thông tin kết nối (không gồm token)."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()
        if not record:
            return None
        return {
            "connected": True,
            "microsoft_email": record.microsoft_email,
            "microsoft_account_id": record.microsoft_account_id,
            "outlook_calendar_id": record.outlook_calendar_id,
            "calendar_name": record.calendar_name,
            "sync_enabled": record.sync_enabled,
            "token_expires_at": record.token_expires_at.isoformat() if record.token_expires_at else None,
        }

    @staticmethod
    def resolve_active_sync_user_id(preferred_user_id: int, db: Session) -> int | None:
        """Resolve which user's Outlook connection should be used for background sync.

        Prefers `preferred_user_id` if they have an active connected calendar;
        otherwise falls back to the center's active connected Outlook owner so
        lesson edits made by staff/other authorized users still sync cleanly.
        """
        own = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == preferred_user_id,
            MicrosoftOAuthToken.is_active == True,
            MicrosoftOAuthToken.sync_enabled == True,
            MicrosoftOAuthToken.outlook_calendar_id.isnot(None),
        ).first()
        if own:
            return own.user_id

        fallback = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.is_active == True,
            MicrosoftOAuthToken.sync_enabled == True,
            MicrosoftOAuthToken.outlook_calendar_id.isnot(None),
        ).order_by(MicrosoftOAuthToken.updated_at.desc(), MicrosoftOAuthToken.id.asc()).first()
        return fallback.user_id if fallback else None

    @staticmethod
    def get_shared_connection_info(preferred_user_id: int, db: Session) -> tuple[int | None, dict | None]:
        """Return (owner_user_id, connection_info) preferring the user's own connection."""
        own_info = OutlookTokenService.get_connection_info(preferred_user_id, db)
        if own_info:
            return preferred_user_id, own_info
        fallback = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.is_active == True,
        ).order_by(MicrosoftOAuthToken.updated_at.desc(), MicrosoftOAuthToken.id.asc()).first()
        if not fallback:
            return None, None
        return fallback.user_id, {
            "connected": True,
            "microsoft_email": fallback.microsoft_email,
            "microsoft_account_id": fallback.microsoft_account_id,
            "outlook_calendar_id": fallback.outlook_calendar_id,
            "calendar_name": fallback.calendar_name,
            "sync_enabled": fallback.sync_enabled,
            "token_expires_at": fallback.token_expires_at.isoformat() if fallback.token_expires_at else None,
        }

    @staticmethod
    def get_calendar_id(user_id: int, db: Session) -> str | None:
        """Trả về calendar_id đã được chọn."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()
        return record.outlook_calendar_id if record else None

    @staticmethod
    def save_token(
        user_id: int,
        token_response: dict,
        microsoft_email: str | None,
        microsoft_account_id: str | None,
        db: Session
    ) -> MicrosoftOAuthToken:
        """
        Lưu hoặc cập nhật token OAuth vào DB.
        Token được mã hoá trước khi lưu.
        """
        access_token = token_response.get("access_token", "")
        refresh_token = token_response.get("refresh_token", "")
        expires_in = int(token_response.get("expires_in", 3600))
        scope = token_response.get("scope", "")

        expires_at = utc_now() + timedelta(seconds=expires_in)

        # Mã hoá token
        access_enc = protect_secret(access_token)
        refresh_enc = protect_secret(refresh_token) if refresh_token else ""

        # Upsert
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id
        ).first()

        if record:
            record.access_token_enc = access_enc
            if refresh_token:
                record.refresh_token_enc = refresh_enc
            record.token_expires_at = expires_at
            record.scope = scope
            record.is_active = True
            record.microsoft_email = microsoft_email or record.microsoft_email
            record.microsoft_account_id = microsoft_account_id or record.microsoft_account_id
            record.updated_at = utc_now()
        else:
            record = MicrosoftOAuthToken(
                user_id=user_id,
                microsoft_email=microsoft_email,
                microsoft_account_id=microsoft_account_id,
                access_token_enc=access_enc,
                refresh_token_enc=refresh_enc,
                token_expires_at=expires_at,
                scope=scope,
                is_active=True,
                sync_enabled=True
            )
            db.add(record)

        db.commit()
        db.refresh(record)
        logger.info(f"[OutlookTokenService] Token đã lưu cho user_id={user_id}, email={microsoft_email}")
        return record

    @staticmethod
    def get_access_token(user_id: int, db: Session) -> str:
        """
        Trả về access_token hợp lệ cho user.
        Tự động refresh nếu sắp hết hạn (được khóa theo user).
        Raises TokenNotConnectedError nếu chưa kết nối.
        Raises TokenRefreshError nếu refresh thất bại.
        """
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()

        if not record:
            raise TokenNotConnectedError(f"User {user_id} chưa kết nối Microsoft Outlook")

        if _is_token_expiring(record):
            with _get_refresh_lock(user_id):
                db.expire(record)
                record = db.query(MicrosoftOAuthToken).filter(
                    MicrosoftOAuthToken.user_id == user_id,
                    MicrosoftOAuthToken.is_active == True
                ).first()
                if not record:
                    raise TokenNotConnectedError(f"User {user_id} chưa kết nối Microsoft Outlook")
                if _is_token_expiring(record):
                    logger.info(f"[OutlookTokenService] Token sắp hết hạn cho user_id={user_id}, tiến hành refresh...")
                    record = OutlookTokenService._refresh_token(record, db)

        access_token = OutlookTokenService._read_secret(record, "access_token_enc", db)
        # Migrate the refresh token at the same time so an old record is
        # normalized in one successful read, before a future refresh is due.
        OutlookTokenService._read_secret(record, "refresh_token_enc", db)
        if not access_token:
            logger.error(f"[OutlookTokenService] Access token rỗng cho user_id={user_id}")
            raise TokenRefreshError("Token bị hỏng hoặc ENCRYPTION_KEY đã thay đổi")
        return access_token

    @staticmethod
    async def get_access_token_async(user_id: int, db: Session, force_refresh: bool = False) -> str:
        """Phiên bản async dùng httpx.AsyncClient + thread lock không phụ thuộc event loop."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()

        if not record:
            raise TokenNotConnectedError(f"User {user_id} chưa kết nối Microsoft Outlook")

        if force_refresh or _is_token_expiring(record):
            lock = _get_refresh_lock(user_id)
            await asyncio.to_thread(lock.acquire)
            try:
                db.expire(record)
                record = db.query(MicrosoftOAuthToken).filter(
                    MicrosoftOAuthToken.user_id == user_id,
                    MicrosoftOAuthToken.is_active == True
                ).first()
                if not record:
                    raise TokenNotConnectedError(f"User {user_id} chưa kết nối Microsoft Outlook")
                if force_refresh or _is_token_expiring(record):
                    logger.info(f"[OutlookTokenService] Refreshing token cho user_id={user_id} (force={force_refresh})...")
                    record = await OutlookTokenService._refresh_token_async(record, db)
            finally:
                lock.release()

        access_token = OutlookTokenService._read_secret(record, "access_token_enc", db)
        OutlookTokenService._read_secret(record, "refresh_token_enc", db)
        if not access_token:
            logger.error(f"[OutlookTokenService] Access token rỗng cho user_id={user_id}")
            raise TokenRefreshError("Token bị hỏng hoặc ENCRYPTION_KEY đã thay đổi")
        return access_token

    @staticmethod
    def _apply_refreshed_token(record: MicrosoftOAuthToken, db: Session, token_data: dict) -> MicrosoftOAuthToken:
        new_access = token_data.get("access_token", "")
        new_refresh = token_data.get("refresh_token", "")
        expires_in = int(token_data.get("expires_in", 3600))

        record.access_token_enc = protect_secret(new_access)
        if new_refresh:
            record.refresh_token_enc = protect_secret(new_refresh)
        record.token_expires_at = utc_now() + timedelta(seconds=expires_in)
        record.updated_at = utc_now()
        db.commit()
        db.refresh(record)
        logger.info(f"[OutlookTokenService] Token refresh thành công cho user_id={record.user_id}")
        return record

    @staticmethod
    def _handle_refresh_http_error(record: MicrosoftOAuthToken, db: Session, e: httpx.HTTPStatusError) -> None:
        err_body = {}
        try:
            err_body = e.response.json()
        except Exception:
            pass

        if e.response.status_code in (400, 401):
            record.is_active = False
            db.commit()
            logger.warning(f"[OutlookTokenService] Refresh token bị thu hồi cho user_id={record.user_id}")
            raise TokenRefreshError("Kết nối Microsoft đã bị thu hồi. Vui lòng kết nối lại.")
        raise TokenRefreshError(f"Refresh token thất bại: {err_body.get('error_description', str(e))}")

    @staticmethod
    async def _refresh_token_async(record: MicrosoftOAuthToken, db: Session) -> MicrosoftOAuthToken:
        """Gọi Microsoft token endpoint bất đồng bộ để refresh access_token."""
        refresh_token = OutlookTokenService._read_secret(record, "refresh_token_enc", db)
        if not refresh_token:
            logger.error(f"[OutlookTokenService] Refresh token rỗng cho user_id={record.user_id}")
            record.is_active = False
            db.commit()
            raise TokenRefreshError("Refresh token bị hỏng. Vui lòng kết nối lại.")

        tenant = settings.MICROSOFT_TENANT_ID or "common"
        token_url = TOKEN_URL.format(tenant=tenant)
        payload = {
            "client_id": settings.MICROSOFT_CLIENT_ID,
            "client_secret": settings.MICROSOFT_CLIENT_SECRET,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "scope": "offline_access Calendars.ReadWrite User.Read",
        }
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                response = await client.post(token_url, data=payload)
                response.raise_for_status()
                token_data = response.json()
        except httpx.HTTPStatusError as e:
            OutlookTokenService._handle_refresh_http_error(record, db, e)
        except Exception as e:
            raise TokenRefreshError(f"Lỗi kết nối khi refresh token: {str(e)}")
        return OutlookTokenService._apply_refreshed_token(record, db, token_data)

    @staticmethod
    def _refresh_token(record: MicrosoftOAuthToken, db: Session) -> MicrosoftOAuthToken:
        """Gọi Microsoft token endpoint để refresh access_token."""
        refresh_token = OutlookTokenService._read_secret(record, "refresh_token_enc", db)
        if not refresh_token:
            logger.error(f"[OutlookTokenService] Refresh token rỗng cho user_id={record.user_id}")
            record.is_active = False
            db.commit()
            raise TokenRefreshError("Refresh token bị hỏng. Vui lòng kết nối lại.")

        tenant = settings.MICROSOFT_TENANT_ID or "common"
        token_url = TOKEN_URL.format(tenant=tenant)

        try:
            response = httpx.post(token_url, data={
                "client_id": settings.MICROSOFT_CLIENT_ID,
                "client_secret": settings.MICROSOFT_CLIENT_SECRET,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "scope": "offline_access Calendars.ReadWrite User.Read",
            }, timeout=15)
            response.raise_for_status()
            token_data = response.json()
        except httpx.HTTPStatusError as e:
            OutlookTokenService._handle_refresh_http_error(record, db, e)
        except Exception as e:
            raise TokenRefreshError(f"Lỗi kết nối khi refresh token: {str(e)}")

        return OutlookTokenService._apply_refreshed_token(record, db, token_data)

    @staticmethod
    def _read_secret(record: MicrosoftOAuthToken, field_name: str, db: Session) -> str | None:
        """Read a token and prefix-migrate legacy encrypted/plaintext values once."""
        stored_value = getattr(record, field_name)
        if not stored_value:
            return None

        try:
            value = reveal_secret(stored_value)
        except ValueError as exc:
            logger.error(
                f"[OutlookTokenService] Không thể đọc {field_name} cho user_id={record.user_id}: {exc}",
                exc_info=True,
            )
            raise TokenRefreshError("Token bị hỏng hoặc ENCRYPTION_KEY đã thay đổi") from exc

        if value and not is_protected(stored_value):
            setattr(record, field_name, protect_secret(value))
            db.commit()
            db.refresh(record)
        return value

    @staticmethod
    def revoke(user_id: int, db: Session) -> bool:
        """Xóa token khỏi DB (ngắt kết nối)."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id
        ).first()
        if record:
            db.delete(record)
            db.commit()
            logger.info(f"[OutlookTokenService] Đã xóa token cho user_id={user_id}")
            return True
        return False

    @staticmethod
    def update_calendar(user_id: int, calendar_id: str, calendar_name: str, db: Session) -> bool:
        """Cập nhật calendar được chọn để sync."""
        record = db.query(MicrosoftOAuthToken).filter(
            MicrosoftOAuthToken.user_id == user_id,
            MicrosoftOAuthToken.is_active == True
        ).first()
        if not record:
            return False
        record.outlook_calendar_id = calendar_id
        record.calendar_name = calendar_name
        record.updated_at = utc_now()
        db.commit()
        logger.info(f"[OutlookTokenService] Đã chọn calendar '{calendar_name}' cho user_id={user_id}")
        return True
