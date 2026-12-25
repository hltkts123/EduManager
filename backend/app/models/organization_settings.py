"""Persistent center profile and tuition transfer configuration."""

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from .base import BaseModel


class OrganizationSettings(BaseModel):
    __tablename__ = "organization_settings"

    center_name: Mapped[str] = mapped_column(String(200), nullable=False, default="Trung tâm EduManager")
    hotline: Mapped[str | None] = mapped_column(String(50), nullable=True)
    address: Mapped[str | None] = mapped_column(String(500), nullable=True)
    email: Mapped[str | None] = mapped_column(String(200), nullable=True)
    default_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="VND")
    bank_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    bank_account_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    bank_account_holder: Mapped[str | None] = mapped_column(String(200), nullable=True)
    transfer_syntax: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
        default="[Mã HS] [Họ tên] HP [Kỳ]",
    )
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
