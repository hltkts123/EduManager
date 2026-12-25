"""Pydantic schemas for organization and bank transfer settings."""

from datetime import datetime
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_BANK_ACCOUNT_RE = re.compile(r"^[A-Za-z0-9\-\s]{4,50}$")


def _strip_optional(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class OrganizationSettingsUpdate(BaseModel):
    center_name: str = Field(..., min_length=1, max_length=200)
    hotline: Optional[str] = Field(default=None, max_length=50)
    address: Optional[str] = Field(default=None, max_length=500)
    email: Optional[str] = Field(default=None, max_length=200)
    default_currency: Literal["VND", "USD"] = "VND"
    bank_name: Optional[str] = Field(default=None, max_length=200)
    bank_account_number: Optional[str] = Field(default=None, max_length=100)
    bank_account_holder: Optional[str] = Field(default=None, max_length=200)
    transfer_syntax: Optional[str] = Field(default="[Mã HS] [Họ tên] HP [Kỳ]", max_length=300)

    @field_validator("center_name")
    @classmethod
    def validate_center_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Tên trung tâm không được để trống")
        return cleaned

    @field_validator(
        "hotline",
        "address",
        "email",
        "bank_name",
        "bank_account_number",
        "bank_account_holder",
        "transfer_syntax",
    )
    @classmethod
    def normalize_optional_fields(cls, value: Optional[str]) -> Optional[str]:
        return _strip_optional(value)

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, value: Optional[str]) -> Optional[str]:
        cleaned = _strip_optional(value)
        if cleaned is not None and not _EMAIL_RE.match(cleaned):
            raise ValueError("Địa chỉ email không đúng định dạng")
        return cleaned

    @field_validator("bank_account_number")
    @classmethod
    def validate_bank_account_number(cls, value: Optional[str]) -> Optional[str]:
        cleaned = _strip_optional(value)
        if cleaned is not None and not _BANK_ACCOUNT_RE.match(cleaned):
            raise ValueError("Số tài khoản ngân hàng chỉ được gồm chữ, số, dấu cách hoặc gạch nối (4–50 ký tự)")
        return cleaned


class OrganizationSettingsResponse(BaseModel):
    center_name: str
    hotline: Optional[str] = None
    address: Optional[str] = None
    email: Optional[str] = None
    default_currency: str = "VND"
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_holder: Optional[str] = None
    transfer_syntax: Optional[str] = "[Mã HS] [Họ tên] HP [Kỳ]"
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
