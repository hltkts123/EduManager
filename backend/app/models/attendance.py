from sqlalchemy import String, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel

class Attendance(BaseModel):
    __tablename__ = "attendance"
    __table_args__ = (
        Index("ix_attendance_lesson_student", "lesson_id", "student_id"),
        Index(
            "uq_attendance_active_lesson_student",
            "lesson_id",
            "student_id",
            unique=True,
            sqlite_where=text("deleted_at IS NULL"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id"))
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    status: Mapped[str] = mapped_column(String, default="present")
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
