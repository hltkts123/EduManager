import math
import re
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

VALID_CLASS_EDITABLE_STATUSES = {"active", "paused", "ended"}
VALID_CLASS_ALL_STATUSES = {"active", "paused", "ended", "archived"}


def _parse_optional_date(v):
    if v == "" or v is None:
        return None
    if isinstance(v, str):
        v_str = v.strip()
        if not v_str:
            return None
        m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", v_str)
        if m:
            d, mth, y = m.groups()
            return f"{y}-{int(mth):02d}-{int(d):02d}"
    return v


class ClassBase(BaseModel):
    name: str
    mode: Optional[str] = "online"
    status: str = "active"
    default_fee: Optional[float] = None
    fee_type: Optional[str] = "per_session"
    expected_sessions_month: Optional[int] = None
    max_students: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    location: Optional[str] = None
    online_link: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_empty_date(cls, v):
        return _parse_optional_date(v)


class ClassCreate(ClassBase):
    mode: Optional[str] = "online"
    fee_type: Optional[str] = "per_session"
    # Keep business validation in the route so invalid fees consistently
    # return the API's Vietnamese HTTP 400 response instead of Pydantic 422.
    default_fee: Optional[float] = Field(None, description="Học phí mặc định phải lớn hơn 0")
    expected_sessions_month: Optional[int] = Field(None, ge=0, description="Số buổi học không được âm")
    max_students: Optional[int] = Field(None, ge=1, le=5000, description="Sĩ số tối đa phải lớn hơn 0")
    subject_ids: Optional[List[int]] = []
    teacher_ids: Optional[List[int]] = []
    grades: Optional[List[int]] = []
    student_ids: Optional[List[int]] = []
    force_over_capacity: bool = False

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_CLASS_EDITABLE_STATUSES:
            raise ValueError("Trạng thái lớp học không hợp lệ")
        return v

    @field_validator("default_fee")
    @classmethod
    def validate_finite_fee(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not math.isfinite(v):
            raise ValueError("Học phí mặc định không hợp lệ")
        return v

    @model_validator(mode="after")
    def validate_date_range(self):
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("Ngày kết thúc không được nhỏ hơn ngày bắt đầu")
        return self


class ClassUpdate(BaseModel):
    name: Optional[str] = None
    mode: Optional[str] = None
    status: Optional[str] = None
    # Keep business validation in the route so invalid fees consistently
    # return the API's Vietnamese HTTP 400 response instead of Pydantic 422.
    default_fee: Optional[float] = Field(None, description="Học phí mặc định phải lớn hơn 0")
    fee_type: Optional[str] = None
    expected_sessions_month: Optional[int] = Field(None, ge=0, description="Số buổi học không được âm")
    max_students: Optional[int] = Field(None, ge=1, le=5000, description="Sĩ số tối đa phải lớn hơn 0")
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    location: Optional[str] = None
    online_link: Optional[str] = None
    notes: Optional[str] = None
    subject_ids: Optional[List[int]] = None
    teacher_ids: Optional[List[int]] = None
    grades: Optional[List[int]] = None
    student_ids: Optional[List[int]] = None
    force_over_capacity: bool = False

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_empty_date(cls, v):
        return _parse_optional_date(v)

    @field_validator("default_fee")
    @classmethod
    def validate_finite_fee(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not math.isfinite(v):
            raise ValueError("Học phí mặc định không hợp lệ")
        return v

    @model_validator(mode="after")
    def validate_update_fields(self):
        if "status" in self.model_fields_set:
            if not self.status or self.status not in VALID_CLASS_EDITABLE_STATUSES:
                raise ValueError("Trạng thái lớp học không hợp lệ (dùng chức năng Lưu trữ lớp để chuyển sang archived)")
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("Ngày kết thúc không được nhỏ hơn ngày bắt đầu")
        return self


class ClassResponse(ClassBase):
    id: int
    code: str
    created_at: datetime
    updated_at: datetime
    deleted_at: Optional[datetime] = None
    subject_ids: Optional[List[int]] = []
    teacher_ids: Optional[List[int]] = []
    grades: Optional[List[int]] = []
    student_ids: Optional[List[int]] = []
    student_count: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)


class BulkArchiveRequest(BaseModel):
    class_ids: List[int]


class BulkArchivePreview(BaseModel):
    selected_classes: int
    affected_memberships: int


class ClassSummaryResponse(BaseModel):
    total: int = 0
    active: int = 0
    paused: int = 0
    ended: int = 0
    archived: int = 0
    full_classes: int = 0
    total_active_enrollments: int = 0


class ClassCloneRequest(BaseModel):
    name: Optional[str] = None
    copy_students: bool = False


class ClassAddStudentRequest(BaseModel):
    force_over_capacity: bool = False
    affected_future_lessons: int
