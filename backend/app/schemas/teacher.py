import math
from datetime import date, datetime
from typing import List, Optional

from pydantic import ConfigDict, EmailStr, field_validator, model_validator

from .common import CleanBaseModel, validate_phone_number

VALID_TEACHER_STATUSES = {"active", "inactive", "on_leave", "paused"}


def _validate_hourly_rate(v: Optional[float]) -> Optional[float]:
    if v is None:
        return None
    if not math.isfinite(v) or v < 0:
        raise ValueError("Mức lương theo giờ phải là số hợp lệ và không được âm")
    return v


class TeacherBase(CleanBaseModel):
    full_name: str
    phone: Optional[str] = None
    email: Optional[EmailStr] = None
    birthday: Optional[date] = None
    gender: Optional[str] = None
    teaching_mode: Optional[str] = None
    status: str = "active"
    calendar_color: Optional[str] = None
    hourly_rate: Optional[float] = None
    notes: Optional[str] = None


class TeacherCreate(TeacherBase):
    subject_ids: Optional[List[int]] = []
    grades: Optional[List[int]] = []

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Họ tên giáo viên không được để trống")
        return cleaned

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_TEACHER_STATUSES:
            raise ValueError("Trạng thái giáo viên không hợp lệ")
        return v

    @field_validator("hourly_rate")
    @classmethod
    def validate_rate(cls, v: Optional[float]) -> Optional[float]:
        return _validate_hourly_rate(v)

    @field_validator("phone", mode="before")
    @classmethod
    def validate_phone(cls, v):
        return validate_phone_number(v)


class TeacherUpdate(CleanBaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[EmailStr] = None
    birthday: Optional[date] = None
    gender: Optional[str] = None
    teaching_mode: Optional[str] = None
    status: Optional[str] = None
    calendar_color: Optional[str] = None
    hourly_rate: Optional[float] = None
    notes: Optional[str] = None
    subject_ids: Optional[List[int]] = None
    grades: Optional[List[int]] = None

    @field_validator("hourly_rate")
    @classmethod
    def validate_rate(cls, v: Optional[float]) -> Optional[float]:
        return _validate_hourly_rate(v)

    @field_validator("phone", mode="before")
    @classmethod
    def validate_phone(cls, v):
        return validate_phone_number(v)

    @model_validator(mode="after")
    def validate_non_null_required_fields(self):
        if "full_name" in self.model_fields_set:
            if not self.full_name or not self.full_name.strip():
                raise ValueError("Họ tên giáo viên không được để trống")
            self.full_name = self.full_name.strip()
        if "status" in self.model_fields_set:
            if not self.status or self.status not in VALID_TEACHER_STATUSES:
                raise ValueError("Trạng thái giáo viên không hợp lệ")
        return self


class TeacherResponse(TeacherBase):
    id: int
    code: str
    created_at: datetime
    updated_at: datetime
    deleted_at: Optional[datetime] = None
    subject_ids: Optional[List[int]] = []
    grades: Optional[List[int]] = []

    model_config = ConfigDict(from_attributes=True)


class TeacherList(TeacherResponse):
    pass


class TeacherPayrollSummary(CleanBaseModel):
    teacher_id: int
    teacher_name: str
    teacher_code: str
    session_count: int
    total_minutes: int
    current_hourly_rate: Optional[float] = None
    total_pay: int


class TeacherPayrollResponse(CleanBaseModel):
    start_date: date
    end_date: date
    summaries: List[TeacherPayrollSummary]


class TeacherBulkStatusRequest(CleanBaseModel):
    ids: List[int]
    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_TEACHER_STATUSES:
            raise ValueError("Trạng thái giáo viên không hợp lệ")
        return v


class TeacherSummaryResponse(CleanBaseModel):
    total: int = 0
    active: int = 0
    paused: int = 0
    inactive: int = 0
    online_capable: int = 0
    offline_capable: int = 0


class TeacherClassBrief(CleanBaseModel):
    id: int
    code: str
    name: str
    status: str
    mode: Optional[str] = None
    location: Optional[str] = None
    student_count: int = 0
    max_students: Optional[int] = None


class TeacherUpcomingLessonItem(CleanBaseModel):
    id: int
    date: date
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    class_id: int
    class_name: str
    status: str
    mode: Optional[str] = None
    location: Optional[str] = None


class TeacherMonthlyTeachingStats(CleanBaseModel):
    month: str
    lesson_count: int = 0
    completed_count: int = 0
    total_minutes: int = 0
    estimated_pay: Optional[int] = None


class TeacherLinkedAccountSummary(CleanBaseModel):
    id: int
    username: str
    email: Optional[str] = None
    full_name: str
    role: str
    is_active: bool
    last_login: Optional[datetime] = None


class TeacherProfileResponse(CleanBaseModel):
    teacher: TeacherResponse
    classes: List[TeacherClassBrief] = []
    upcoming_lessons: List[TeacherUpcomingLessonItem] = []
    monthly_teaching_stats: TeacherMonthlyTeachingStats
    linked_account: Optional[TeacherLinkedAccountSummary] = None
