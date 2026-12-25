from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.class_ import Class_
from ..models.student import Student
from ..models.subject import Subject
from ..models.teacher import Teacher
from ..models.user import User
from ..services.access_scope import (
    class_scope_filter,
    student_scope_filter,
    subject_scope_filter,
    teacher_scope_filter,
)
from ..services.permissions import effective_permissions, permission_checker
from ..utils.search import vn_ilike

router = APIRouter(
    prefix="/search",
    tags=["search"],
    dependencies=[Depends(permission_checker("VIEW_DASHBOARD"))],
)


class SearchStudentItem(BaseModel):
    id: int
    code: str
    full_name: str
    grade: Optional[int] = None
    status: str

    model_config = ConfigDict(from_attributes=True)


class SearchTeacherItem(BaseModel):
    id: int
    code: str
    full_name: str
    teaching_mode: Optional[str] = None
    status: str

    model_config = ConfigDict(from_attributes=True)


class SearchClassItem(BaseModel):
    id: int
    code: str
    name: str
    mode: Optional[str] = None
    status: str
    location: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class SearchSubjectItem(BaseModel):
    id: int
    name: str
    status: str
    calendar_color: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class SearchResponse(BaseModel):
    students: List[SearchStudentItem]
    teachers: List[SearchTeacherItem]
    classes: List[SearchClassItem]
    subjects: List[SearchSubjectItem]


@router.get("", response_model=SearchResponse)
@router.get("/", response_model=SearchResponse)
def search(
    q: str = Query("", max_length=80),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not q or not q.strip():
        return {"students": [], "teachers": [], "classes": [], "subjects": []}

    cleaned_q = q.strip()
    perms = effective_permissions(current_user)
    has_academic = "VIEW_ACADEMIC" in perms
    is_accountant = current_user.role == "accountant" and "VIEW_FINANCIAL" in perms
    is_parent = current_user.role == "parent"

    students: list[Student] = []
    teachers: list[Teacher] = []
    classes: list[Class_] = []
    subjects: list[Subject] = []

    if has_academic or is_accountant or is_parent:
        if has_academic and current_user.role not in ("teacher", "parent"):
            student_criteria = or_(
                vn_ilike(Student.full_name, cleaned_q, db),
                vn_ilike(Student.code, cleaned_q, db),
                vn_ilike(Student.student_phone, cleaned_q, db),
                vn_ilike(Student.parent_phone, cleaned_q, db),
                vn_ilike(Student.email, cleaned_q, db),
                vn_ilike(Student.father_name, cleaned_q, db),
                vn_ilike(Student.mother_name, cleaned_q, db),
            )
        else:
            # Restrict searchable fields for parent/teacher/accountant to avoid PII probing.
            student_criteria = or_(
                vn_ilike(Student.full_name, cleaned_q, db),
                vn_ilike(Student.code, cleaned_q, db),
            )

        students = (
            student_scope_filter(db.query(Student), db, current_user)
            .filter(Student.deleted_at.is_(None), student_criteria)
            .order_by(Student.id.asc())
            .limit(10)
            .all()
        )

        classes = (
            class_scope_filter(db.query(Class_), db, current_user)
            .filter(
                Class_.deleted_at.is_(None),
                or_(
                    vn_ilike(Class_.name, cleaned_q, db),
                    vn_ilike(Class_.code, cleaned_q, db),
                    vn_ilike(Class_.location, cleaned_q, db),
                ),
            )
            .order_by(Class_.id.asc())
            .limit(10)
            .all()
        )

    if (has_academic or is_parent) and not is_accountant:
        if has_academic and not is_parent:
            teacher_criteria = or_(
                vn_ilike(Teacher.full_name, cleaned_q, db),
                vn_ilike(Teacher.code, cleaned_q, db),
                vn_ilike(Teacher.phone, cleaned_q, db),
                vn_ilike(Teacher.email, cleaned_q, db),
            )
        else:
            # Parents may only match teachers by public name/code, never private phone/email.
            teacher_criteria = or_(
                vn_ilike(Teacher.full_name, cleaned_q, db),
                vn_ilike(Teacher.code, cleaned_q, db),
            )

        teachers = (
            teacher_scope_filter(db.query(Teacher), db, current_user)
            .filter(Teacher.deleted_at.is_(None), teacher_criteria)
            .order_by(Teacher.id.asc())
            .limit(10)
            .all()
        )

        subjects = (
            subject_scope_filter(db.query(Subject), db, current_user)
            .filter(
                Subject.deleted_at.is_(None),
                vn_ilike(Subject.name, cleaned_q, db),
            )
            .order_by(Subject.id.asc())
            .limit(10)
            .all()
        )

    return {
        "students": students,
        "teachers": teachers,
        "classes": classes,
        "subjects": subjects,
    }
