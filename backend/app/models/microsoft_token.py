from sqlalchemy import String, Boolean, DateTime, Text, Integer, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from ..database import Base
from datetime import datetime
from ..utils.time import utc_now


class MicrosoftOAuthToken(Base):
    """
    Lưu trữ OAuth token Microsoft của người dùng.
    Token được mã hoá bằng Fernet trước khi lưu DB.
    Không bao giờ trả token về frontend.
    """
    __tablename__ = "microsoft_oauth_token"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)

    # Liên kết với User
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True
    )

    # Thông tin tài khoản Microsoft
    microsoft_account_id: Mapped[str | None] = mapped_column(String, nullable=True)
    microsoft_email: Mapped[str | None] = mapped_column(String, nullable=True)

    # Calendar được chọn để sync
    outlook_calendar_id: Mapped[str | None] = mapped_column(String, nullable=True)
    calendar_name: Mapped[str | None] = mapped_column(String, nullable=True)

    # Token mã hoá (Fernet) — KHÔNG lưu plaintext
    access_token_enc: Mapped[str] = mapped_column(Text, nullable=False)
    refresh_token_enc: Mapped[str] = mapped_column(Text, nullable=False)
    token_expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)

    # Metadata
    scope: Mapped[str | None] = mapped_column(String, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sync_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, onupdate=utc_now)
