from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import List, Optional
from collections import defaultdict
from ..database import get_db
from ..models.subject import Subject, SubjectGrade
from ..models.teacher import Teacher, TeacherSubject
from ..schemas.subject import SubjectCreate, SubjectResponse, SubjectSummaryResponse, SubjectUpdate
from ..schemas.common import PaginatedResponse, Pagination
from datetime import datetime
from ..utils.time import utc_now
from ..utils.search import parse_csv_values, vn_ilike

from sqlalchemy import func, or_
from ..middleware.auth import role_checker
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.access_scope import (
    ensure_include_deleted_access,
    ensure_teacher_subject_access,
    subject_scope_filter,
)
from ..services.audit import record_audit_event
from ..services.permissions import permission_checker

router = APIRouter(prefix="/subjects", tags=["subjects"])

def populate_subject_grades(sbj: Subject, db: Session):
    sbj.grades = [sg.grade for sg in db.query(SubjectGrade).filter(SubjectGrade.subject_id == sbj.id).all()]
    return sbj

@router.get("/summary", response_model=SubjectSummaryResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_subjects_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem môn học.")
    rows = (
        subject_scope_filter(db.query(Subject), db, current_user)
        .filter(Subject.deleted_at.is_(None))
        .with_entities(Subject.id, Subject.status)
        .all()
    )
    if not rows:
        return SubjectSummaryResponse()
    subject_ids = [r[0] for r in rows]
    assigned_subject_ids = {
        row[0]
        for row in db.query(TeacherSubject.subject_id)
        .join(Teacher, Teacher.id == TeacherSubject.teacher_id)
        .filter(
            TeacherSubject.subject_id.in_(subject_ids),
            Teacher.deleted_at.is_(None),
        )
        .distinct()
        .all()
    }
    active = sum(1 for _, st in rows if st == "active")
    inactive = sum(1 for _, st in rows if st != "active")
    unassigned = sum(1 for sid, _ in rows if sid not in assigned_subject_ids)
    return SubjectSummaryResponse(
        total=len(rows),
        active=active,
        inactive=inactive,
        unassigned_teachers=unassigned,
    )


@router.get("", response_model=PaginatedResponse[SubjectResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=PaginatedResponse[SubjectResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_subjects(
    skip: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=10000),
    search: Optional[str] = None,
    status: Optional[str] = None,
    statuses: Optional[str] = None,
    unassigned_only: Optional[bool] = None,
    sort_by: Optional[str] = None,
    sort_order: Optional[str] = "asc",
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_include_deleted_access(current_user, include_deleted)
    limit = min(limit, 1000)
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem môn học.")
    query = db.query(Subject)
    query = subject_scope_filter(query, db, current_user)
    if not include_deleted:
        query = query.filter(Subject.deleted_at.is_(None))
    status_list = parse_csv_values(statuses)
    if status_list:
        query = query.filter(Subject.status.in_(status_list))
    elif status and status != "all":
        query = query.filter(Subject.status == status)
    if unassigned_only is True:
        assigned_sq = (
            db.query(TeacherSubject.subject_id)
            .join(Teacher, Teacher.id == TeacherSubject.teacher_id)
            .filter(Teacher.deleted_at.is_(None))
        )
        query = query.filter(~Subject.id.in_(assigned_sq))
    if search and search.strip():
        cleaned_search = search.strip()
        query = query.filter(
            or_(
                vn_ilike(Subject.name, cleaned_search, db),
                vn_ilike(Subject.notes, cleaned_search, db),
            )
        )
    total = query.count()
    field_map = {
        "name": Subject.name,
        "status": Subject.status,
        "created_at": Subject.created_at,
        "id": Subject.id,
    }
    col = field_map.get(sort_by or "")
    if col is not None:
        if sort_order == "desc":
            query = query.order_by(col.desc().nullslast(), Subject.id.asc())
        else:
            query = query.order_by(col.asc().nullslast(), Subject.id.asc())
    else:
        query = query.order_by(Subject.id.asc())
    subjects = query.offset(skip).limit(limit).all()
    subject_ids = [subject.id for subject in subjects]
    grade_map: dict[int, list[int]] = defaultdict(list)
    if subject_ids:
        for subject_id, grade in db.query(SubjectGrade.subject_id, SubjectGrade.grade).filter(
            SubjectGrade.subject_id.in_(subject_ids)
        ).all():
            grade_map[subject_id].append(grade)
    for subject in subjects:
        subject.grades = grade_map[subject.id]
    pages = (total + limit - 1) // limit if limit > 0 else 1
    return {
        "data": subjects,
        "pagination": {"total": total, "page": skip // limit + 1 if limit > 0 else 1, "size": limit, "pages": pages}
    }

@router.post("", response_model=SubjectResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
@router.post("/", response_model=SubjectResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_subject(subject: SubjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    cleaned_name = subject.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Tên môn học không được để trống")

    existing = db.query(Subject).filter(
        func.lower(func.trim(Subject.name)) == cleaned_name.lower(),
        Subject.deleted_at.is_(None)
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Môn học '{cleaned_name}' đã tồn tại trong hệ thống")

    db_subject = Subject(
        name=cleaned_name,
        status=subject.status or "active",
        calendar_color=subject.calendar_color or "#2563EB",
        notes=subject.notes
    )
    db.add(db_subject)
    db.flush()
    db.refresh(db_subject)

    for grade in dict.fromkeys(subject.grades):
        db.add(SubjectGrade(subject_id=db_subject.id, grade=grade))
    db.flush()
    record_audit_event(
        db,
        current_user,
        "subject.create",
        "subject",
        db_subject.id,
        f"Tạo môn học {db_subject.name}",
        {"name": db_subject.name},
    )
    db.commit()
    db.refresh(db_subject)
    populate_subject_grades(db_subject, db)
    return db_subject

@router.get("/{id}", response_model=SubjectResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_subject(
    id: int,
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem môn học.")
    ensure_include_deleted_access(current_user, include_deleted)
    ensure_teacher_subject_access(db, current_user, id)
    query = db.query(Subject).filter(Subject.id == id)
    if not include_deleted:
        query = query.filter(Subject.deleted_at.is_(None))
    subject = query.first()
    if not subject:
        raise HTTPException(status_code=404, detail="Subject not found")
    populate_subject_grades(subject, db)
    return subject

@router.put("/{id}", response_model=SubjectResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def update_subject(id: int, subject: SubjectUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_subject = db.query(Subject).filter(Subject.id == id, Subject.deleted_at.is_(None)).first()
    if not db_subject:
        raise HTTPException(status_code=404, detail="Subject not found")
    
    update_data = subject.model_dump(exclude_unset=True)
    if "name" in update_data and update_data["name"]:
        cleaned_name = update_data["name"].strip()
        existing = db.query(Subject).filter(
            func.lower(func.trim(Subject.name)) == cleaned_name.lower(),
            Subject.id != id,
            Subject.deleted_at.is_(None)
        ).first()
        if existing:
            raise HTTPException(status_code=400, detail=f"Môn học '{cleaned_name}' đã tồn tại trong hệ thống")
        update_data["name"] = cleaned_name

    grades = update_data.pop("grades", None)

    for key, value in update_data.items():
        setattr(db_subject, key, value)
    
    if grades is not None:
        db.query(SubjectGrade).filter(SubjectGrade.subject_id == id).delete()
        for grade in dict.fromkeys(grades):
            db.add(SubjectGrade(subject_id=id, grade=grade))

    db.flush()
    record_audit_event(
        db,
        current_user,
        "subject.update",
        "subject",
        db_subject.id,
        f"Cập nhật môn học {db_subject.name}",
        {"updated_fields": list(update_data.keys())},
    )
    db.commit()
    db.refresh(db_subject)
    populate_subject_grades(db_subject, db)
    return db_subject

@router.delete("/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def delete_subject(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    subject = db.query(Subject).filter(Subject.id == id, Subject.deleted_at.is_(None)).first()
    if not subject:
        raise HTTPException(status_code=404, detail="Subject not found")
    subject.deleted_at = utc_now()
    record_audit_event(db, current_user, "subject.delete", "subject", id, f"Xóa môn học {subject.name}")
    db.commit()
    return {"ok": True}

@router.post("/bulk-delete", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_delete_subjects(ids: List[int], db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách môn học cần xóa không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Subject.id).filter(
            Subject.id.in_(unique_ids),
            Subject.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [subject_id for subject_id in unique_ids if subject_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy môn học đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    db.query(Subject).filter(Subject.id.in_(unique_ids), Subject.deleted_at.is_(None)).update({"deleted_at": utc_now()}, synchronize_session=False)
    record_audit_event(
        db,
        current_user,
        "subject.bulk_delete",
        "subject",
        None,
        f"Xóa {len(unique_ids)} môn học",
        {"ids": unique_ids},
    )
    db.commit()
    return {"ok": True, "count": len(unique_ids)}

@router.post("/restore/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_TRASH"))])
def restore_subject(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    subject = db.query(Subject).filter(Subject.id == id).first()
    if not subject:
        raise HTTPException(status_code=404, detail="Subject not found")
    duplicate = db.query(Subject).filter(
        func.lower(func.trim(Subject.name)) == subject.name.strip().lower(),
        Subject.id != id,
        Subject.deleted_at.is_(None),
    ).first()
    if duplicate:
        raise HTTPException(
            status_code=409,
            detail=f'Không thể khôi phục môn học "{subject.name}" vì tên này đang được sử dụng.',
        )
    subject.deleted_at = None
    record_audit_event(db, current_user, "subject.restore", "subject", id, f"Khôi phục môn học {subject.name}")
    db.commit()
    return {"ok": True}
