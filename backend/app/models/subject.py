from sqlalchemy import String, Integer, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel

class SubjectGrade(BaseModel):
    __tablename__ = "subject_grades"
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))
    grade: Mapped[int] = mapped_column(Integer)

class Subject(BaseModel):
    __tablename__ = "subjects"

    name: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="active")
    calendar_color: Mapped[str | None] = mapped_column(String, nullable=True, default="#2563EB")
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
