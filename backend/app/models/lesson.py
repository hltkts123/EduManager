from sqlalchemy import String, Integer, ForeignKey, Time, DateTime, Text, Boolean, Numeric, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .base import BaseModel
import datetime
import sqlalchemy as sa

class LessonSeries(BaseModel):
    __tablename__ = "lesson_series"

    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"), index=True)
    subject_id: Mapped[int | None] = mapped_column(ForeignKey("subjects.id"), nullable=True)
    teacher_id: Mapped[int | None] = mapped_column(ForeignKey("teachers.id"), nullable=True, index=True)
    start_time: Mapped[datetime.time] = mapped_column(Time)
    end_time: Mapped[datetime.time] = mapped_column(Time)
    recurrence_rule: Mapped[str | None] = mapped_column(String, nullable=True)
    end_type: Mapped[str | None] = mapped_column(String, nullable=True)
    end_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_date: Mapped[datetime.date | None] = mapped_column(sa.Date, nullable=True)
    status: Mapped[str] = mapped_column(String, default="active")

    lessons: Mapped[list["Lesson"]] = relationship("Lesson", back_populates="lesson_series", cascade="save-update, merge", passive_deletes=True)


class Lesson(BaseModel):
    __tablename__ = "lessons"

    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"), index=True)
    subject_id: Mapped[int | None] = mapped_column(ForeignKey("subjects.id"), nullable=True)
    teacher_id: Mapped[int | None] = mapped_column(ForeignKey("teachers.id"), nullable=True, index=True)
    date: Mapped[datetime.date] = mapped_column(index=True)
    start_time: Mapped[datetime.time] = mapped_column(Time)
    end_time: Mapped[datetime.time] = mapped_column(Time)
    periods: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mode: Mapped[str | None] = mapped_column(String, nullable=True)
    location: Mapped[str | None] = mapped_column(String, nullable=True)
    online_link: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="scheduled")
    series_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    recurrence_rule: Mapped[str | None] = mapped_column(String, nullable=True)
    recurrence_end_type: Mapped[str | None] = mapped_column(String, nullable=True)
    recurrence_end_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recurrence_end_date: Mapped[datetime.date | None] = mapped_column(sa.Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
    homework_assigned: Mapped[bool | None] = mapped_column(Boolean, default=False, nullable=True)
    homework_notes: Mapped[str | None] = mapped_column(String, nullable=True)
    outlook_event_id: Mapped[str | None] = mapped_column(String, nullable=True)
    outlook_sync_status: Mapped[str | None] = mapped_column(String, nullable=True)
    outlook_last_sync: Mapped[datetime.datetime | None] = mapped_column(DateTime, nullable=True)
    outlook_sync_error: Mapped[str | None] = mapped_column(String, nullable=True)
    external_updated_at: Mapped[datetime.datetime | None] = mapped_column(DateTime, nullable=True)
    teacher_pay_rate: Mapped[float | None] = mapped_column(Numeric, nullable=True)
    lesson_series_id: Mapped[int | None] = mapped_column(ForeignKey("lesson_series.id", ondelete="RESTRICT"), nullable=True, index=True)
    makeup_for_lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id"), nullable=True, index=True)

    lesson_series: Mapped["LessonSeries"] = relationship("LessonSeries", back_populates="lessons")


class LessonStudent(BaseModel):
    __tablename__ = "lesson_students"
    __table_args__ = (Index('uq_lesson_student', 'lesson_id', 'student_id', unique=True),)

    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id"), nullable=False, index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), nullable=False, index=True)
