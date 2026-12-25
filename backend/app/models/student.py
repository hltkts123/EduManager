from sqlalchemy import String, Integer, ForeignKey, DateTime, Index
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel
from datetime import date, datetime

class StudentClass(BaseModel):
    __tablename__ = "student_classes"
    __table_args__ = (Index('uq_student_class', 'class_id', 'student_id', unique=True),)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"), index=True)
    joined_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    left_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String, default="active")

class Student(BaseModel):
    __tablename__ = "students"

    code: Mapped[str] = mapped_column(String, unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String)
    birthday: Mapped[date | None] = mapped_column(nullable=True)
    gender: Mapped[str | None] = mapped_column(String, nullable=True)
    grade: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String, default="active")
    father_name: Mapped[str | None] = mapped_column(String, nullable=True)
    mother_name: Mapped[str | None] = mapped_column(String, nullable=True)
    student_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_name: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_zalo_uid: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    parent_consent_status: Mapped[str] = mapped_column(String, default="unknown", index=True)
    parent_preferred_channel: Mapped[str] = mapped_column(String, default="zalo")
    email: Mapped[str | None] = mapped_column(String, nullable=True)
    address: Mapped[str | None] = mapped_column(String, nullable=True)
    enrollment_date: Mapped[date | None] = mapped_column(nullable=True)
    withdrawal_date: Mapped[date | None] = mapped_column(nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
