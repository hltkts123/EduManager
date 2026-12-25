from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import ConfigDict, EmailStr, field_validator, model_validator

from .common import CleanBaseModel, validate_phone_number
from .attendance import AttendanceStats

VALID_STUDENT_STATUSES = {"active", "inactive", "suspended", "graduated", "withdrawn", "paused"}
VALID_PARENT_CONSENT = {"unknown", "granted", "revoked"}
VALID_PARENT_CHANNELS = {"zalo", "sms", "email", "none"}


class StudentBase(CleanBaseModel):
    full_name: str
    birthday: Optional[date] = None
    gender: Optional[str] = None
    grade: Optional[int] = None
    status: str = "active"
    father_name: Optional[str] = None
    mother_name: Optional[str] = None
    student_phone: Optional[str] = None
    parent_phone: Optional[str] = None
    parent_name: Optional[str] = None
    parent_zalo_uid: Optional[str] = None
    parent_consent_status: str = "unknown"
    parent_preferred_channel: str = "zalo"
    email: Optional[EmailStr] = None
    address: Optional[str] = None
    enrollment_date: Optional[date] = None
    withdrawal_date: Optional[date] = None
    notes: Optional[str] = None


class StudentCreate(StudentBase):
    class_ids: Optional[List[int]] = []

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Họ tên học sinh không được để trống")
        return cleaned

    @field_validator("grade")
    @classmethod
    def validate_grade(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and (v < 1 or v > 12):
            raise ValueError("Khối lớp phải nằm trong khoảng từ 1 đến 12")
        return v

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_STUDENT_STATUSES:
            raise ValueError("Trạng thái học sinh không hợp lệ")
        return v

    @field_validator("student_phone", "parent_phone", mode="before")
    @classmethod
    def validate_phones(cls, v):
        return validate_phone_number(v)

    @field_validator("parent_consent_status")
    @classmethod
    def validate_parent_consent(cls, v):
        if v not in VALID_PARENT_CONSENT:
            raise ValueError("Trạng thái đồng ý nhận Zalo không hợp lệ")
        return v

    @field_validator("parent_preferred_channel")
    @classmethod
    def validate_parent_channel(cls, v):
        if v not in VALID_PARENT_CHANNELS:
            raise ValueError("Kênh liên hệ phụ huynh không hợp lệ")
        return v

    @model_validator(mode="after")
    def validate_dates(self):
        if self.enrollment_date and self.withdrawal_date and self.withdrawal_date < self.enrollment_date:
            raise ValueError("Ngày nghỉ học không được nhỏ hơn ngày nhập học")
        return self


class StudentUpdate(CleanBaseModel):
    full_name: Optional[str] = None
    birthday: Optional[date] = None
    gender: Optional[str] = None
    grade: Optional[int] = None
    status: Optional[str] = None
    father_name: Optional[str] = None
    mother_name: Optional[str] = None
    student_phone: Optional[str] = None
    parent_phone: Optional[str] = None
    parent_name: Optional[str] = None
    parent_zalo_uid: Optional[str] = None
    parent_consent_status: Optional[str] = None
    parent_preferred_channel: Optional[str] = None
    email: Optional[EmailStr] = None
    address: Optional[str] = None
    enrollment_date: Optional[date] = None
    withdrawal_date: Optional[date] = None
    notes: Optional[str] = None
    class_ids: Optional[List[int]] = None

    @field_validator("grade")
    @classmethod
    def validate_grade(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and (v < 1 or v > 12):
            raise ValueError("Khối lớp phải nằm trong khoảng từ 1 đến 12")
        return v

    @field_validator("student_phone", "parent_phone", mode="before")
    @classmethod
    def validate_phones(cls, v):
        return validate_phone_number(v)

    @field_validator("parent_consent_status")
    @classmethod
    def validate_parent_consent(cls, v):
        if v is not None and v not in VALID_PARENT_CONSENT:
            raise ValueError("Trạng thái đồng ý nhận Zalo không hợp lệ")
        return v

    @field_validator("parent_preferred_channel")
    @classmethod
    def validate_parent_channel(cls, v):
        if v is not None and v not in VALID_PARENT_CHANNELS:
            raise ValueError("Kênh liên hệ phụ huynh không hợp lệ")
        return v

    @model_validator(mode="after")
    def validate_non_null_required_fields(self):
        if "full_name" in self.model_fields_set:
            if not self.full_name or not self.full_name.strip():
                raise ValueError("Họ tên học sinh không được để trống")
            self.full_name = self.full_name.strip()
        if "status" in self.model_fields_set:
            if not self.status or self.status not in VALID_STUDENT_STATUSES:
                raise ValueError("Trạng thái học sinh không hợp lệ")
        if "parent_consent_status" in self.model_fields_set and self.parent_consent_status is None:
            raise ValueError("Trạng thái đồng ý nhận Zalo không được để trống")
        if "parent_preferred_channel" in self.model_fields_set and self.parent_preferred_channel is None:
            raise ValueError("Kênh liên hệ phụ huynh không được để trống")
        if self.enrollment_date and self.withdrawal_date and self.withdrawal_date < self.enrollment_date:
            raise ValueError("Ngày nghỉ học không được nhỏ hơn ngày nhập học")
        return self


class StudentResponse(StudentBase):
    id: int
    code: str
    created_at: datetime
    updated_at: datetime
    deleted_at: Optional[datetime] = None
    class_ids: Optional[List[int]] = []

    model_config = ConfigDict(from_attributes=True)


class StudentBulkStatusRequest(CleanBaseModel):
    ids: List[int]
    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_STUDENT_STATUSES:
            raise ValueError("Trạng thái học sinh không hợp lệ")
        return v


class StudentSummaryResponse(CleanBaseModel):
    total: int = 0
    active: int = 0
    suspended: int = 0
    inactive: int = 0
    new_this_month: int = 0
    unassigned_class: int = 0


class StudentTransferRequest(CleanBaseModel):
    from_class_id: int
    to_class_id: int
    force_over_capacity: bool = False
    note: Optional[str] = None


class StudentTransferResponse(CleanBaseModel):
    ok: bool = True
    student_id: int
    from_class_id: int
    to_class_id: int
    billing_warning: Optional[str] = None
    current_month_invoices: int = 0
    over_capacity_warning: Optional[str] = None


class StudentBulkEnrollRequest(CleanBaseModel):
    student_ids: List[int]
    class_id: int
    force_over_capacity: bool = False


class StudentBulkEnrollResponse(CleanBaseModel):
    ok: bool = True
    class_id: int
    enrolled_count: int = 0
    already_enrolled_count: int = 0
    over_capacity_warning: Optional[str] = None


class StudentBulkPromoteRequest(CleanBaseModel):
    student_ids: List[int]
    grade12_action: Literal["keep", "graduate_inactive"] = "keep"


class StudentBulkPromoteResponse(CleanBaseModel):
    ok: bool = True
    promoted_count: int = 0
    grade12_kept_count: int = 0
    grade12_graduated_count: int = 0
    skipped_no_grade_count: int = 0


class LinkedAccountSummary(CleanBaseModel):
    id: int
    username: str
    email: Optional[str] = None
    full_name: str
    role: str
    is_active: bool
    last_login: Optional[datetime] = None


class StudentClassHistoryItem(CleanBaseModel):
    class_id: int
    class_code: str
    class_name: str
    class_status: str
    membership_status: str
    joined_at: Optional[datetime] = None
    left_at: Optional[datetime] = None


class StudentAttendanceHistoryItem(CleanBaseModel):
    lesson_id: int
    date: date
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    class_id: int
    class_name: str
    status: str
    notes: Optional[str] = None


class StudentFinancialSummary(CleanBaseModel):
    total_invoices: int = 0
    unpaid_count: int = 0
    total_due: float = 0
    total_paid: float = 0
    total_debt: float = 0


class StudentProfileResponse(CleanBaseModel):
    student: StudentResponse
    class_history: List[StudentClassHistoryItem] = []
    attendance_stats: AttendanceStats
    recent_attendance: List[StudentAttendanceHistoryItem] = []
    financial_summary: Optional[StudentFinancialSummary] = None
    linked_account: Optional[LinkedAccountSummary] = None
