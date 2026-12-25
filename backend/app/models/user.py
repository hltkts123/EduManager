import json

from sqlalchemy import String, Boolean, DateTime, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel
from datetime import datetime
from ..utils.time import utc_now

class User(BaseModel):
    __tablename__ = "users"

    username: Mapped[str] = mapped_column(String, unique=True, index=True)
    email: Mapped[str] = mapped_column(String, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String)
    full_name: Mapped[str] = mapped_column(String)
    role: Mapped[str] = mapped_column(String)
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
        index=True,
    )
    student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    permissions_json: Mapped[str | None] = mapped_column(String, nullable=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    two_factor_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    two_factor_secret: Mapped[str | None] = mapped_column(String, nullable=True)
    two_factor_recovery_codes: Mapped[str | None] = mapped_column(String, nullable=True)
    two_factor_last_used_step: Mapped[int | None] = mapped_column(Integer, nullable=True)

    @property
    def is_locked(self) -> bool:
        return bool(self.locked_until and self.locked_until > utc_now())

    @property
    def permissions(self) -> list[str] | None:
        if not self.permissions_json:
            return None
        try:
            value = json.loads(self.permissions_json)
            return value if isinstance(value, list) else None
        except (TypeError, ValueError):
            return None
