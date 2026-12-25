from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Literal, Optional, List, Any
from datetime import date as dt_date, time as dt_time, datetime as dt_datetime

VALID_LESSON_STATUS = Literal["scheduled", "completed", "cancelled", "rescheduled"]
VALID_LESSON_MODE = Literal["online", "offline", "hybrid", "both"]
VALID_LESSON_SCOPE = Literal["single", "following", "all_series"]


class LessonBase(BaseModel):
    class_id: int
    subject_id: Optional[int] = None
    teacher_id: Optional[int] = None
    date: dt_date
    start_time: dt_time
    end_time: dt_time
    periods: Optional[Any] = None
    mode: Optional[VALID_LESSON_MODE] = None
    location: Optional[str] = None
    online_link: Optional[str] = None
    status: VALID_LESSON_STATUS = "scheduled"
    notes: Optional[str] = None
    homework_assigned: Optional[bool] = False
    homework_notes: Optional[str] = None
    makeup_for_lesson_id: Optional[int] = None

    @model_validator(mode='after')
    def validate_time_order(self):
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu (end_time > start_time)")
        return self

class LessonCreate(LessonBase):
    student_ids: Optional[List[int]] = None
    # Recurrence options (Teams style)
    is_recurring: bool = False
    recurrence_type: Optional[str] = "none" # "none" | "daily" | "weekly" | "monthly"
    repeat_interval: int = 1
    repeat_days: Optional[List[int]] = None # 0=Mon, 1=Tue, ..., 6=Sun or 1..7
    end_type: Optional[str] = "never" # "never" | "until_date" | "after_count"
    recurrence_end_date: Optional[dt_date] = None
    repeat_until: Optional[dt_date] = None
    end_count: Optional[int] = None
    repeat_count: Optional[int] = None

class LessonRecurringCreate(LessonCreate):
    pass

class LessonRecurringPreviewRequest(BaseModel):
    date: dt_date
    start_time: dt_time
    end_time: dt_time

    @model_validator(mode='after')
    def validate_time_order(self):
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu (end_time > start_time)")
        return self
    recurrence_type: str = "weekly" # "daily" | "weekly" | "monthly"
    repeat_interval: int = 1
    repeat_days: Optional[List[int]] = None
    end_type: str = "never" # "never" | "until_date" | "after_count"
    end_date: Optional[dt_date] = None
    repeat_until: Optional[dt_date] = None
    end_count: Optional[int] = None
    repeat_count: Optional[int] = None

class LessonRecurringPreviewItem(BaseModel):
    occurrence_index: int
    date: str
    weekday_name: str
    time_str: str

class LessonRecurringPreviewResponse(BaseModel):
    total_occurrences: int
    total_count: Optional[int] = None
    occurrences: List[LessonRecurringPreviewItem]
    preview_dates: Optional[List[str]] = None

class LessonUpdate(BaseModel):
    class_id: Optional[int] = None
    subject_id: Optional[int] = None
    teacher_id: Optional[int] = None
    date: Optional[dt_date] = None
    start_time: Optional[dt_time] = None
    end_time: Optional[dt_time] = None
    periods: Optional[Any] = None
    mode: Optional[VALID_LESSON_MODE] = None
    location: Optional[str] = None
    online_link: Optional[str] = None
    status: Optional[VALID_LESSON_STATUS] = None
    notes: Optional[str] = None
    homework_assigned: Optional[bool] = None
    homework_notes: Optional[str] = None
    student_ids: Optional[List[int]] = None
    update_scope: Optional[VALID_LESSON_SCOPE] = "single" # "single" | "following" | "all_series"
    repeat_days: Optional[List[int]] = None
    makeup_for_lesson_id: Optional[int] = None
    is_recurring: Optional[bool] = False
    recurrence_type: Optional[str] = "none" # "none" | "daily" | "weekly" | "monthly"
    repeat_interval: Optional[int] = 1
    end_type: Optional[str] = "never" # "never" | "until_date" | "after_count"
    recurrence_end_date: Optional[dt_date] = None
    repeat_until: Optional[dt_date] = None
    end_count: Optional[int] = None
    repeat_count: Optional[int] = None

    @model_validator(mode="after")
    def validate_times(self):
        if self.start_time is not None and self.end_time is not None:
            if self.end_time <= self.start_time:
                raise ValueError("Giờ kết thúc phải sau giờ bắt đầu (end_time > start_time).")
        return self

class LessonResponse(LessonBase):
    id: int
    class_name: Optional[str] = None
    class_code: Optional[str] = None
    teacher_name: Optional[str] = None
    subject_name: Optional[str] = None
    series_id: Optional[str] = None
    recurrence_rule: Optional[str] = None
    recurrence_type: Optional[str] = None
    repeat_interval: Optional[int] = None
    recurrence_end_type: Optional[str] = None
    recurrence_end_count: Optional[int] = None
    recurrence_end_date: Optional[dt_date] = None
    student_ids: List[int] = []
    student_count: int = 0
    attendance_recorded: bool = False
    attendance_count: int = 0
    reminder_status: str = "completed"
    is_makeup: bool = False
    outlook_event_id: Optional[str] = None
    outlook_sync_status: Optional[str] = None
    created_at: dt_datetime
    updated_at: dt_datetime

    model_config = ConfigDict(from_attributes=True)

class LessonScopePreviewRequest(BaseModel):
    update_scope: str = "following"
    date: Optional[dt_date] = None
    repeat_days: Optional[List[int]] = None
    start_time: Optional[dt_time] = None
    end_time: Optional[dt_time] = None
    teacher_id: Optional[int] = None
    class_id: Optional[int] = None
    recurrence_type: Optional[str] = None
    repeat_interval: Optional[int] = None
    end_type: Optional[str] = None
    recurrence_end_date: Optional[dt_date] = None
    repeat_until: Optional[dt_date] = None
    end_count: Optional[int] = None
    repeat_count: Optional[int] = None

class LessonScopePreviewResponse(BaseModel):
    scope: str
    total_existing: int
    kept_count: int
    added_count: int
    removed_count: int
    detached_count: int
    has_conflicts: bool
    conflict_messages: List[str] = []


class LessonBulkChanges(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Optional[Literal["scheduled", "completed", "cancelled", "rescheduled"]] = None
    mode: Optional[Literal["online", "offline", "hybrid", "both"]] = None
    location: Optional[str] = Field(default=None, max_length=255)
    teacher_id: Optional[int] = Field(default=None, gt=0)
    subject_id: Optional[int] = Field(default=None, gt=0)
    start_time: Optional[dt_time] = None
    end_time: Optional[dt_time] = None


class LessonHomeworkUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    homework_assigned: bool
    homework_notes: Optional[str] = None


class LessonBulkUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lesson_ids: List[int]
    changes: LessonBulkChanges


class LessonSwapRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lesson_a_id: int
    lesson_b_id: int
    scope: Literal["single", "following", "all"] = "single"


class LessonCancelDayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: dt_date
    reason: Optional[str] = Field(default=None, max_length=300)


class LessonCancelDayUndoItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lesson_id: int
    previous_status: VALID_LESSON_STATUS
    previous_notes: Optional[str] = None


class LessonCancelDayUndoRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    snapshots: List[LessonCancelDayUndoItem] = Field(..., min_length=1, max_length=500)


class LessonCopyWeekRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_week_start: dt_date
    target_week_start: dt_date
    teacher_id: Optional[int] = Field(default=None, gt=0)
    class_id: Optional[int] = Field(default=None, gt=0)
    skip_conflicts: bool = True
