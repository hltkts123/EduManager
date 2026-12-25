"""Shared validation for user accounts linked to application teachers."""

from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ..models.student import Student
from ..models.teacher import Teacher
from ..models.user import User


def validate_teacher_assignment(
    db: Session,
    *,
    role: str,
    teacher_id: Optional[int],
    existing_user_id: Optional[int] = None,
) -> Optional[int]:
    """Validate and normalize the optional teacher account association.

    A teacher account must point to one active, non-deleted teacher. Other
    roles cannot retain a teacher association. The unique constraint is also
    checked here so API clients receive a useful Vietnamese error message
    instead of a raw database error.
    """
    if role != "teacher":
        if teacher_id is not None:
            raise HTTPException(
                status_code=400,
                detail="Chỉ tài khoản có chức vụ Giáo viên mới được gắn với giáo viên.",
            )
        return None

    if teacher_id is None:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng chọn giáo viên hiện có để gắn với tài khoản.",
        )

    teacher = (
        db.query(Teacher)
        .filter(
            Teacher.id == teacher_id,
            Teacher.deleted_at.is_(None),
            Teacher.status == "active",
        )
        .first()
    )
    if teacher is None:
        raise HTTPException(
            status_code=400,
            detail="Giáo viên được chọn không tồn tại hoặc đã ngừng hoạt động.",
        )

    query = db.query(User).filter(User.teacher_id == teacher_id)
    if existing_user_id is not None:
        query = query.filter(User.id != existing_user_id)
    if query.first() is not None:
        raise HTTPException(
            status_code=400,
            detail="Giáo viên này đã được gắn với một tài khoản khác.",
        )

    return teacher_id


def validate_student_assignment(
    db: Session,
    *,
    role: str,
    student_id: Optional[int],
) -> Optional[int]:
    """Validate the single-student scope used by parent accounts."""
    if role != "parent":
        if student_id is not None:
            raise HTTPException(
                status_code=400,
                detail="Chỉ tài khoản có chức vụ Phụ huynh mới được gắn với học sinh.",
            )
        return None

    if student_id is None:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng chọn học sinh hiện có để gắn với tài khoản phụ huynh.",
        )
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.deleted_at.is_(None),
        Student.status == "active",
    ).first()
    if student is None:
        raise HTTPException(
            status_code=400,
            detail="Học sinh được chọn không tồn tại hoặc đã ngừng học.",
        )
    return student_id
