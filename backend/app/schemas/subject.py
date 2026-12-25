from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

VALID_SUBJECT_STATUSES = {"active", "inactive"}


class SubjectBase(BaseModel):
    name: str
    status: str = "active"
    calendar_color: Optional[str] = "#2563EB"
    notes: Optional[str] = None


class SubjectCreate(SubjectBase):
    grades: Optional[List[int]] = []

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in VALID_SUBJECT_STATUSES:
            raise ValueError("Trạng thái môn học không hợp lệ")
        return v


class SubjectUpdate(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    calendar_color: Optional[str] = None
    notes: Optional[str] = None
    grades: Optional[List[int]] = None

    @model_validator(mode="after")
    def validate_non_null_required_fields(self):
        if "name" in self.model_fields_set:
            if not self.name or not self.name.strip():
                raise ValueError("Tên môn học không được để trống")
            self.name = self.name.strip()
        if "status" in self.model_fields_set:
            if not self.status or self.status not in VALID_SUBJECT_STATUSES:
                raise ValueError("Trạng thái môn học không hợp lệ")
        return self


class SubjectResponse(SubjectBase):
    id: int
    created_at: datetime
    updated_at: datetime
    deleted_at: Optional[datetime] = None
    grades: Optional[List[int]] = []

    model_config = ConfigDict(from_attributes=True)


class SubjectSummaryResponse(BaseModel):
    total: int = 0
    active: int = 0
    inactive: int = 0
    unassigned_teachers: int = 0
