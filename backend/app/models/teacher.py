from sqlalchemy import String, Integer, ForeignKey, Numeric
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .base import BaseModel
from typing import List
from datetime import date

class TeacherSubject(BaseModel):
    __tablename__ = "teacher_subjects"
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))

class TeacherGrade(BaseModel):
    __tablename__ = "teacher_grades"
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id"))
    grade: Mapped[int] = mapped_column(Integer)

class Teacher(BaseModel):
    __tablename__ = "teachers"

    code: Mapped[str] = mapped_column(String, unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String)
    phone: Mapped[str | None] = mapped_column(String, nullable=True)
    email: Mapped[str | None] = mapped_column(String, nullable=True)
    birthday: Mapped[date | None] = mapped_column(nullable=True)
    gender: Mapped[str | None] = mapped_column(String, nullable=True)
    teaching_mode: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="active")
    calendar_color: Mapped[str | None] = mapped_column(String, nullable=True)
    hourly_rate: Mapped[float | None] = mapped_column(Numeric, nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
