from pydantic import BaseModel
from typing import Optional, List

class StudentProgressSession(BaseModel):
    lesson_id: int
    date: str
    time: str
    class_name: str
    subject_name: Optional[str] = None
    teacher_name: Optional[str] = None
    lesson_status: str = "scheduled"
    is_makeup: bool = False
    attendance_status: Optional[str] = None  # present, absent, excused, late, or unrecorded
    attendance_notes: Optional[str] = None
    homework_assigned: bool = False
    homework_notes: Optional[str] = None
    lesson_notes: Optional[str] = None

class StudentProgressAttendanceSummary(BaseModel):
    total_sessions: int
    recorded_sessions: int
    unrecorded_sessions: int
    present: int
    absent: int
    excused: int
    late: int
    attendance_rate: Optional[float] = None  # None if denominator == 0

class StudentProgressReportResponse(BaseModel):
    student_id: int
    student_name: str
    student_code: str
    grade: Optional[int] = None
    parent_phone: Optional[str] = None
    student_phone: Optional[str] = None
    start_date: str
    end_date: str
    classes: List[str]
    attendance_summary: StudentProgressAttendanceSummary
    sessions: List[StudentProgressSession]


# ---------------------------------------------------------------------------
# Báo cáo tổng hợp theo tuần (TASK-03)
# ---------------------------------------------------------------------------

class WeeklyAttendanceMetrics(BaseModel):
    total_records: int
    present: int
    late: int
    excused: int
    absent: int
    attendance_rate: Optional[float] = None  # (present + late) / total_records * 100


class WeeklyCenterClassSummary(BaseModel):
    class_id: int
    class_code: str
    class_name: str
    subject_name: Optional[str] = None
    teacher_name: Optional[str] = None
    total_lessons: int
    completed_lessons: int
    scheduled_lessons: int
    cancelled_lessons: int
    student_count: int
    attendance: WeeklyAttendanceMetrics


class WeeklyCenterReportResponse(BaseModel):
    start_date: str
    end_date: str
    total_lessons: int
    completed_lessons: int
    scheduled_lessons: int
    cancelled_lessons: int
    homework_assigned_count: int
    total_student_sessions: int
    attendance_overview: WeeklyAttendanceMetrics
    classes_breakdown: List[WeeklyCenterClassSummary]


class WeeklyStudentSessionItem(BaseModel):
    lesson_id: int
    date: str
    day_of_week: str          # "Thứ 2", "Thứ 3", ...
    time_str: str             # "18:00 - 19:30"
    class_name: str
    subject_name: Optional[str] = None
    teacher_name: Optional[str] = None
    lesson_status: str
    is_makeup: bool
    attendance_status: Optional[str] = None  # present, late, excused, absent, unrecorded
    attendance_notes: Optional[str] = None
    homework_assigned: bool = False
    homework_notes: Optional[str] = None
    lesson_notes: Optional[str] = None


class WeeklyStudentReportResponse(BaseModel):
    student_id: int
    student_name: str
    student_code: str
    grade: Optional[int] = None
    parent_name: Optional[str] = None
    parent_phone: Optional[str] = None
    student_phone: Optional[str] = None
    start_date: str
    end_date: str
    week_label: str
    attendance_summary: WeeklyAttendanceMetrics
    homework_assigned_count: int
    sessions: List[WeeklyStudentSessionItem]
