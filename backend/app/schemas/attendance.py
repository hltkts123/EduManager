from datetime import date as dt_date, datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict


class AttendanceBase(BaseModel):
    student_id: int
    status: str
    notes: Optional[str] = None


class AttendanceCreate(AttendanceBase):
    pass


class AttendanceBulkCreate(BaseModel):
    lesson_id: int
    records: List[AttendanceCreate]


class AttendanceResponse(AttendanceBase):
    id: int
    lesson_id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AttendanceStats(BaseModel):
    present: int
    absent: int
    excused: int
    late: int
    makeup: int


class AttendanceBulkDayRequest(BaseModel):
    date: dt_date
    action: Literal["mark_present", "assign_homework"]


class AttendanceBulkBacklogRequest(BaseModel):
    date_from: Optional[dt_date] = None
    date_to: Optional[dt_date] = None
    action: Literal["mark_present"] = "mark_present"


class AttendanceUndoSnapshotItem(BaseModel):
    lesson_id: int
    records: Optional[List[AttendanceCreate]] = None
    homework_assigned: Optional[bool] = None
    homework_notes: Optional[str] = None


class AttendanceBulkDayUndoRequest(BaseModel):
    action: Literal["mark_present", "assign_homework"]
    snapshots: List[AttendanceUndoSnapshotItem]


class AttendanceLockStatusResponse(BaseModel):
    lesson_id: int
    period: str
    has_paid_invoices: bool
    paid_invoice_count: int
    can_edit: bool
    warning_message: Optional[str] = None
