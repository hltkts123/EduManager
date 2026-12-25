"""Rotating refresh-token session storage.

Only a SHA-256 digest is stored in the database. A refresh token is single-use:
when it is rotated, reusing the old value revokes the complete token family.
"""

import hashlib
import secrets
from datetime import timedelta

from fastapi import Request
from sqlalchemy.orm import Session

from ..config import settings
from ..models.refresh_session import RefreshSession
from ..models.user import User
from ..utils.time import utc_now


class RefreshSessionError(Exception):
    """Base class for invalid or unsafe refresh-session operations."""


class RefreshTokenReuseError(RefreshSessionError):
    """Raised when a previously rotated refresh token is presented again."""


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _request_metadata(request: Request) -> tuple[str | None, str | None]:
    user_agent = request.headers.get("user-agent")
    if user_agent:
        user_agent = user_agent[:1000]
    ip_address = request.client.host if request.client else None
    return user_agent, ip_address[:64] if ip_address else None


def issue_refresh_session(
    user: User,
    request: Request,
    db: Session,
    *,
    family_id: str | None = None,
) -> str:
    raw_token = secrets.token_urlsafe(48)
    user_agent, ip_address = _request_metadata(request)
    now = utc_now()
    db.add(
        RefreshSession(
            user_id=user.id,
            token_hash=hash_refresh_token(raw_token),
            family_id=family_id or secrets.token_urlsafe(24),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            last_used_at=now,
            user_agent=user_agent,
            ip_address=ip_address,
        )
    )
    db.commit()
    return raw_token


def get_refresh_session_family(raw_token: str | None, db: Session) -> str | None:
    if not raw_token:
        return None
    session = db.query(RefreshSession).filter(
        RefreshSession.token_hash == hash_refresh_token(raw_token),
    ).first()
    return session.family_id if session else None


def is_session_family_active(db: Session, user_id: int, family_id: str) -> bool:
    if not family_id:
        return False
    now = utc_now()
    session = db.query(RefreshSession.id).filter(
        RefreshSession.user_id == user_id,
        RefreshSession.family_id == family_id,
        RefreshSession.revoked_at.is_(None),
        RefreshSession.expires_at > now,
    ).first()
    return session is not None


def revoke_session_family(db: Session, family_id: str | None) -> int:
    if not family_id:
        return 0
    now = utc_now()
    count = db.query(RefreshSession).filter(
        RefreshSession.family_id == family_id,
        RefreshSession.revoked_at.is_(None),
    ).update({"revoked_at": now}, synchronize_session=False)
    db.commit()
    return count


def _revoke_family(db: Session, family_id: str, now=None) -> None:
    db.query(RefreshSession).filter(
        RefreshSession.family_id == family_id,
        RefreshSession.revoked_at.is_(None),
    ).update({"revoked_at": now or utc_now()}, synchronize_session=False)


def rotate_refresh_session(raw_token: str, request: Request, db: Session) -> tuple[User, str]:
    now = utc_now()
    token_hash = hash_refresh_token(raw_token)
    session = db.query(RefreshSession).filter(RefreshSession.token_hash == token_hash).first()
    if session is None:
        raise RefreshSessionError("Refresh token không hợp lệ.")
    if session.revoked_at is not None:
        _revoke_family(db, session.family_id, now)
        db.commit()
        raise RefreshTokenReuseError("Refresh token đã được sử dụng hoặc bị thu hồi.")
    if session.is_expired():
        session.revoked_at = now
        db.commit()
        raise RefreshSessionError("Refresh token đã hết hạn.")

    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        session.revoked_at = now
        db.commit()
        raise RefreshSessionError("Tài khoản không còn hoạt động.")
    if user.locked_until and user.locked_until > now:
        session.revoked_at = now
        db.commit()
        raise RefreshSessionError("Tài khoản đang tạm khóa.")

    replacement = secrets.token_urlsafe(48)
    replacement_hash = hash_refresh_token(replacement)
    user_agent, ip_address = _request_metadata(request)

    # Atomic single-use rotation guard: only one concurrent refresh request may
    # claim an unrevoked RefreshSession row.
    claimed = db.query(RefreshSession).filter(
        RefreshSession.id == session.id,
        RefreshSession.revoked_at.is_(None),
    ).update(
        {
            RefreshSession.revoked_at: now,
            RefreshSession.last_used_at: now,
            RefreshSession.replaced_by_hash: replacement_hash,
        },
        synchronize_session=False,
    )
    if claimed != 1:
        _revoke_family(db, session.family_id, now)
        db.commit()
        raise RefreshTokenReuseError("Refresh token đã được sử dụng hoặc bị thu hồi.")

    db.add(
        RefreshSession(
            user_id=user.id,
            token_hash=replacement_hash,
            family_id=session.family_id,
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            last_used_at=now,
            user_agent=user_agent,
            ip_address=ip_address,
        )
    )
    db.commit()
    db.refresh(user)
    return user, replacement


def revoke_refresh_session(raw_token: str | None, db: Session) -> None:
    if not raw_token:
        return
    session = db.query(RefreshSession).filter(
        RefreshSession.token_hash == hash_refresh_token(raw_token),
    ).first()
    if session:
        _revoke_family(db, session.family_id, utc_now())
        db.commit()


def revoke_user_sessions(user_id: int, db: Session) -> int:
    count = db.query(RefreshSession).filter(
        RefreshSession.user_id == user_id,
        RefreshSession.revoked_at.is_(None),
    ).update({"revoked_at": utc_now()}, synchronize_session=False)
    db.commit()
    return count
