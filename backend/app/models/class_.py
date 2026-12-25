from sqlalchemy import String, Integer, Numeric, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel
from datetime import date

class ClassGrade(BaseModel):
    __tablename__ = "class_grades"
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"))
    grade: Mapped[int] = mapped_column(Integer)

class ClassSubject(BaseModel):
    __tablename__ = "class_subjects"
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))

class ClassTeacher(BaseModel):
    __tablename__ = "class_teachers"
    __table_args__ = (Index('uq_class_teacher', 'class_id', 'teacher_id', unique=True),)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"))
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id"))

class Class_(BaseModel):
    __tablename__ = "classes"
    __table_args__ = (
        # The API validates this rule before saving, while this partial
        # expression index closes the race between two concurrent requests.
        # Soft-deleted classes remain reusable and keep their audit history.
        Index(
            "uq_active_class_normalized_name",
            text("lower(trim(name))"),
            unique=True,
            sqlite_where=text("deleted_at IS NULL"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    code: Mapped[str] = mapped_column(String, unique=True, index=True)
    name: Mapped[str] = mapped_column(String)
    mode: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="active")
    default_fee: Mapped[float | None] = mapped_column(Numeric, nullable=True)
    fee_type: Mapped[str | None] = mapped_column(String, nullable=True)
    expected_sessions_month: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_students: Mapped[int | None] = mapped_column(Integer, nullable=True)
    start_date: Mapped[date | None] = mapped_column(nullable=True)
    end_date: Mapped[date | None] = mapped_column(nullable=True)
    location: Mapped[str | None] = mapped_column(String, nullable=True)
    online_link: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
