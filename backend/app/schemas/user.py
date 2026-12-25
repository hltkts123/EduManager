import re
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from typing import Literal, Optional
from datetime import datetime

UserRole = Literal["admin", "teacher", "accountant", "staff", "parent"]
USERNAME_RE = re.compile(r"^[a-z0-9._-]{3,50}$")

def _clean_text(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} không được để trống")
    return cleaned


def _validate_password(value: str) -> str:
    if any(char.isspace() for char in value):
        raise ValueError("Mật khẩu không được chứa khoảng trắng")
    if len(value) < 8:
        raise ValueError("Mật khẩu phải có ít nhất 8 ký tự")
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Mật khẩu không được vượt quá 72 byte")
    if not any(char.isalpha() for char in value) or not any(char.isdigit() for char in value):
        raise ValueError("Mật khẩu phải có cả chữ cái và chữ số")
    return value

class UserBase(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    role: UserRole
    teacher_id: Optional[int] = Field(default=None, gt=0)
    student_id: Optional[int] = Field(default=None, gt=0)
    is_active: bool = True
    permissions: Optional[list[str]] = None

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        return _clean_text(value, "Tên đăng nhập")

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str) -> str:
        return _clean_text(value, "Họ và tên")

class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        cleaned = _clean_text(value, "Tên đăng nhập").lower()
        if not USERNAME_RE.match(cleaned):
            raise ValueError("Tên đăng nhập chỉ gồm chữ thường, chữ số và ký tự . _ - (3–50 ký tự)")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password(value)

class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    role: Optional[UserRole] = None
    teacher_id: Optional[int] = Field(default=None, gt=0)
    student_id: Optional[int] = Field(default=None, gt=0)
    is_active: Optional[bool] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)
    permissions: Optional[list[str]] = None

    @field_validator("full_name")
    @classmethod
    def validate_optional_full_name(cls, value: Optional[str]) -> Optional[str]:
        return _clean_text(value, "Họ và tên") if value is not None else None

    @field_validator("password")
    @classmethod
    def validate_optional_password(cls, value: Optional[str]) -> Optional[str]:
        return _validate_password(value) if value is not None else None

class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password(value)


class RevokeSessionsRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)

class ResetPasswordRequest(BaseModel):
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def validate_reset_password(cls, value: str) -> str:
        return _validate_password(value)

class UserResponse(UserBase):
    id: int
    # Keep responses compatible with legacy rows that may contain an old role
    # value (for example a historical `student` account). New writes are still
    # restricted by UserRole above.
    role: str
    last_login: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    failed_login_attempts: int = 0
    locked_until: Optional[datetime] = None
    is_locked: bool = False
    password_changed_at: Optional[datetime] = None
    two_factor_enabled: bool = False

    model_config = ConfigDict(from_attributes=True)

class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=128)
    otp: Optional[str] = Field(default=None, min_length=6, max_length=32)


class TwoFactorConfirmRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=8)


class TwoFactorDisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=32)


class TwoFactorRecoveryCodesRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=32)

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
