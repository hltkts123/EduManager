from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import List, Optional
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from ..database import get_db
from ..models.student import Student, StudentClass
from ..models.user import User
from ..schemas.student import (
    LinkedAccountSummary,
    StudentAttendanceHistoryItem,
    StudentBulkEnrollRequest,
    StudentBulkEnrollResponse,
    StudentBulkPromoteRequest,
    StudentBulkPromoteResponse,
    StudentBulkStatusRequest,
    StudentClassHistoryItem,
    StudentCreate,
    StudentFinancialSummary,
    StudentProfileResponse,
    StudentResponse,
    StudentSummaryResponse,
    StudentTransferRequest,
    StudentTransferResponse,
    StudentUpdate,
)
from ..schemas.attendance import AttendanceStats
from ..schemas.common import PaginatedResponse
from ..utils.code_generator import allocate_unique_code, gen_student_code
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from ..utils.time import utc_now, vn_today
from ..middleware.auth import get_current_user
from ..middleware.auth import role_checker
from ..services.audit import record_audit_event
from ..services.access_scope import (
    class_scope_filter,
    ensure_include_deleted_access,
    ensure_teacher_student_access,
    require_student_link,
    student_scope_filter,
)
from ..services.attendance_stats import get_attendance_stats as build_attendance_stats
from ..services.permissions import effective_permissions, permission_checker
from ..utils.search import parse_csv_ints, parse_csv_values, vn_ilike

router = APIRouter(prefix="/students", tags=["students"])
invoices_router = APIRouter(prefix="/students", tags=["students"])

def populate_student_class_ids(student: Student, db: Session, current_user: User | None = None):
    from ..models.class_ import Class_
    class_ids = [
        sc.class_id for sc in db.query(StudentClass).join(
            Class_, Class_.id == StudentClass.class_id
        ).filter(
            StudentClass.student_id == student.id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Class_.deleted_at.is_(None)
        ).all()
    ]
    if current_user is not None and current_user.role == "teacher":
        visible_class_ids = {
            row[0] for row in class_scope_filter(db.query(Class_.id), db, current_user).all()
        }
        class_ids = [class_id for class_id in class_ids if class_id in visible_class_ids]
    student.class_ids = class_ids
    return student

@router.get("/summary", response_model=StudentSummaryResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_students_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.class_ import Class_

    base_q = student_scope_filter(db.query(Student), db, current_user).filter(Student.deleted_at.is_(None))
    rows = base_q.with_entities(Student.id, Student.status, Student.enrollment_date, Student.created_at).all()
    if not rows:
        return StudentSummaryResponse()

    student_ids = [r[0] for r in rows]
    assigned_ids = {
        row[0]
        for row in db.query(StudentClass.student_id)
        .join(Class_, Class_.id == StudentClass.class_id)
        .filter(
            StudentClass.student_id.in_(student_ids),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
        )
        .distinct()
        .all()
    }

    today = vn_today()
    month_start = today.replace(day=1)
    active = suspended = inactive = new_this_month = unassigned_class = 0
    for sid, status_val, enrollment_date, created_at in rows:
        if status_val == "active":
            active += 1
        elif status_val in {"suspended", "paused"}:
            suspended += 1
        elif status_val in {"inactive", "graduated", "withdrawn"}:
            inactive += 1
        if enrollment_date is not None:
            if enrollment_date >= month_start:
                new_this_month += 1
        elif created_at is not None and created_at.date() >= month_start:
            new_this_month += 1
        if sid not in assigned_ids:
            unassigned_class += 1

    return StudentSummaryResponse(
        total=len(rows),
        active=active,
        suspended=suspended,
        inactive=inactive,
        new_this_month=new_this_month,
        unassigned_class=unassigned_class,
    )


@router.get("", response_model=PaginatedResponse[StudentResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=PaginatedResponse[StudentResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_students(
    skip: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=10000),
    search: Optional[str] = None,
    status: Optional[str] = None,
    statuses: Optional[str] = None,
    grade: Optional[int] = None,
    grades: Optional[str] = None,
    class_id: Optional[int] = None,
    class_ids: Optional[str] = None,
    student_ids: Optional[str] = None,
    unassigned_class: Optional[bool] = None,
    enrolled_this_month: Optional[bool] = None,
    sort_by: Optional[str] = None,
    sort_order: Optional[str] = "asc",
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.class_ import Class_

    # Keep compatibility with existing screens that request a large lookup
    # list, while preventing an unbounded database result set.
    ensure_include_deleted_access(current_user, include_deleted)
    limit = min(limit, 1000)
    query = db.query(Student)
    query = student_scope_filter(query, db, current_user)
    if not include_deleted:
        query = query.filter(Student.deleted_at.is_(None))
    status_list = parse_csv_values(statuses)
    if status_list:
        query = query.filter(Student.status.in_(status_list))
    elif status and status != "all":
        query = query.filter(Student.status == status)

    grade_list = parse_csv_ints(grades)
    if grade_list:
        query = query.filter(Student.grade.in_(grade_list))
    elif grade is not None:
        query = query.filter(Student.grade == grade)

    class_id_list = parse_csv_ints(class_ids)
    if class_id_list:
        class_student_ids = db.query(StudentClass.student_id).filter(
            StudentClass.class_id.in_(class_id_list),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        )
        query = query.filter(Student.id.in_(class_student_ids))
    elif class_id is not None:
        class_student_ids = db.query(StudentClass.student_id).filter(
            StudentClass.class_id == class_id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        )
        query = query.filter(Student.id.in_(class_student_ids))

    student_id_list = parse_csv_ints(student_ids)
    if student_id_list:
        query = query.filter(Student.id.in_(student_id_list))

    if unassigned_class is True:
        assigned_sq = (
            db.query(StudentClass.student_id)
            .join(Class_, Class_.id == StudentClass.class_id)
            .filter(
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None),
                Class_.deleted_at.is_(None),
            )
        )
        query = query.filter(~Student.id.in_(assigned_sq))

    if enrolled_this_month is True:
        month_start = vn_today().replace(day=1)
        month_start_dt = datetime.combine(month_start, datetime.min.time())
        query = query.filter(
            or_(
                Student.enrollment_date >= month_start,
                (Student.enrollment_date.is_(None)) & (Student.created_at >= month_start_dt),
            )
        )

    if search and search.strip():
        cleaned_search = search.strip()
        query = query.filter(
            or_(
                vn_ilike(Student.full_name, cleaned_search, db),
                vn_ilike(Student.code, cleaned_search, db),
                vn_ilike(Student.student_phone, cleaned_search, db),
                vn_ilike(Student.parent_phone, cleaned_search, db),
                vn_ilike(Student.email, cleaned_search, db),
            )
        )
    total = query.count()

    if sort_by:
        field_map = {
            "code": Student.code,
            "full_name": Student.full_name,
            "grade": Student.grade,
            "parent_phone": Student.parent_phone,
            "student_phone": Student.student_phone,
            "address": Student.address,
            "status": Student.status,
            "id": Student.id,
        }
        col = field_map.get(sort_by)
        if col is not None:
            if sort_order == "desc":
                query = query.order_by(col.desc().nullslast(), Student.id.asc())
            else:
                query = query.order_by(col.asc().nullslast(), Student.id.asc())
        else:
            query = query.order_by(Student.id.asc())
    else:
        query = query.order_by(Student.id.asc())

    students = query.offset(skip).limit(limit).all()
    student_ids = [student.id for student in students]
    class_map: dict[int, list[int]] = {student_id: [] for student_id in student_ids}
    if student_ids:
        from ..models.class_ import Class_
        class_rows = db.query(StudentClass.student_id, StudentClass.class_id).join(
            Class_, Class_.id == StudentClass.class_id
        ).filter(
            StudentClass.student_id.in_(student_ids),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
        ).all()
        visible_class_ids = None
        if current_user.role == "teacher":
            visible_class_ids = {
                row[0] for row in class_scope_filter(db.query(Class_.id), db, current_user).all()
            }
        for student_id, class_id in class_rows:
            if visible_class_ids is None or class_id in visible_class_ids:
                class_map.setdefault(student_id, []).append(class_id)
    for student in students:
        student.class_ids = class_map.get(student.id, [])
    pages = (total + limit - 1) // limit if limit > 0 else 1
    return {
        "data": students,
        "pagination": {"total": total, "page": skip // limit + 1 if limit > 0 else 1, "size": limit, "pages": pages}
    }

def _validate_active_class_ids(db: Session, class_ids: Optional[List[int]]) -> list[int]:
    from ..models.class_ import Class_
    unique_class_ids = list(dict.fromkeys(class_ids or []))
    if not unique_class_ids:
        return []
    found_ids = {
        row[0]
        for row in db.query(Class_.id).filter(
            Class_.id.in_(unique_class_ids),
            Class_.deleted_at.is_(None),
        ).all()
    }
    missing = [cid for cid in unique_class_ids if cid not in found_ids]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Không tìm thấy lớp học đang hoạt động với ID: {', '.join(map(str, missing))}",
        )
    return unique_class_ids


@router.post("", response_model=StudentResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
@router.post("/", response_model=StudentResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_student(student: StudentCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    unique_class_ids = _validate_active_class_ids(db, student.class_ids)
    last_error: Optional[IntegrityError] = None
    for attempt in range(5):
        code = allocate_unique_code(db, Student, gen_student_code, attempt_offset=attempt)
        now = utc_now()
        db_student = Student(
            code=code,
            full_name=student.full_name,
            birthday=student.birthday,
            gender=student.gender,
            grade=student.grade,
            status=student.status or "active",
            father_name=student.father_name,
            mother_name=student.mother_name,
            student_phone=student.student_phone,
            parent_phone=student.parent_phone,
            parent_name=student.parent_name,
            parent_zalo_uid=student.parent_zalo_uid,
            parent_consent_status=student.parent_consent_status or "unknown",
            parent_preferred_channel=student.parent_preferred_channel or "zalo",
            email=student.email,
            address=student.address,
            enrollment_date=student.enrollment_date,
            withdrawal_date=student.withdrawal_date,
            notes=student.notes,
        )
        db.add(db_student)
        try:
            db.flush()
            for class_id in unique_class_ids:
                db.add(StudentClass(student_id=db_student.id, class_id=class_id, status="active", joined_at=now))
            db.flush()
            record_audit_event(db, current_user, 'student.create', 'student', db_student.id, f'Tạo học sinh {db_student.code}', {'full_name': db_student.full_name})
            db.commit()
            db.refresh(db_student)
            populate_student_class_ids(db_student, db, current_user)
            return db_student
        except IntegrityError as exc:
            db.rollback()
            last_error = exc
            if db.query(Student.id).filter(Student.code == code).first() is not None:
                continue
            raise HTTPException(status_code=409, detail="Không thể tạo học sinh do dữ liệu bị trùng hoặc không hợp lệ.")
    raise HTTPException(status_code=409, detail="Không thể sinh mã học sinh duy nhất, vui lòng thử lại.") from last_error

@router.get("/{id}", response_model=StudentResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_student(
    id: int,
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_include_deleted_access(current_user, include_deleted)
    ensure_teacher_student_access(db, current_user, id)
    query = db.query(Student).filter(Student.id == id)
    if not include_deleted:
        query = query.filter(Student.deleted_at.is_(None))
    student = query.first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    populate_student_class_ids(student, db, current_user)
    return student

@router.put("/{id}", response_model=StudentResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def update_student(id: int, student: StudentUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_student = db.query(Student).filter(Student.id == id, Student.deleted_at.is_(None)).first()
    if not db_student:
        raise HTTPException(status_code=404, detail="Student not found")
    
    update_data = student.model_dump(exclude_unset=True)
    effective_enrollment = (
        update_data["enrollment_date"]
        if "enrollment_date" in update_data
        else db_student.enrollment_date
    )
    effective_withdrawal = (
        update_data["withdrawal_date"]
        if "withdrawal_date" in update_data
        else db_student.withdrawal_date
    )
    if effective_enrollment and effective_withdrawal and effective_withdrawal < effective_enrollment:
        raise HTTPException(status_code=400, detail="Ngày nghỉ học không được nhỏ hơn ngày nhập học")

    class_ids = update_data.pop("class_ids", None)
    unique_class_ids = _validate_active_class_ids(db, class_ids) if class_ids is not None else None

    for key, value in update_data.items():
        setattr(db_student, key, value)
    
    if unique_class_ids is not None:
        now = utc_now()
        target_set = set(unique_class_ids)
        existing_rows = db.query(StudentClass).filter(StudentClass.student_id == id).all()
        existing_by_class = {row.class_id: row for row in existing_rows}

        for row in existing_rows:
            if row.class_id in target_set:
                row.status = "active"
                row.deleted_at = None
                row.left_at = None
            elif row.deleted_at is None or row.status == "active":
                row.status = "inactive"
                row.deleted_at = now
                row.left_at = now

        for class_id in unique_class_ids:
            if class_id not in existing_by_class:
                db.add(StudentClass(student_id=id, class_id=class_id, status="active", joined_at=now))
            
    db.flush()
    db.refresh(db_student)
    populate_student_class_ids(db_student, db, current_user)
    record_audit_event(db, current_user, 'student.update', 'student', db_student.id, f'Cập nhật học sinh {db_student.code}', {'full_name': db_student.full_name})
    db.commit()
    return db_student

def _cascade_soft_delete_students(ids: List[int], db: Session, now: datetime):
    if not ids:
        return
    # 1. Soft-delete students
    db.query(Student).filter(Student.id.in_(ids), Student.deleted_at.is_(None)).update(
        {"deleted_at": now}, synchronize_session=False
    )
    # 2. Withdraw class enrollments
    db.query(StudentClass).filter(
        StudentClass.student_id.in_(ids),
        StudentClass.deleted_at.is_(None)
    ).update({"status": "withdrawn", "deleted_at": now}, synchronize_session=False)

    # 3. Soft-delete future lesson assignments (skip protected lessons)
    from ..models.lesson import Lesson, LessonStudent
    from ..models.attendance import Attendance
    today = vn_today()

    # Find lessons >= today that are NOT protected (no Attendance)
    # We can do an outer join or subquery. Using subquery for clarity.
    protected_lesson_ids_subquery = db.query(Attendance.lesson_id).filter(
        Attendance.deleted_at.is_(None)
    )

    unprotected_future_lesson_ids = [
        r[0] for r in db.query(Lesson.id).filter(
            Lesson.date >= today,
            Lesson.deleted_at.is_(None),
            ~Lesson.id.in_(protected_lesson_ids_subquery)
        ).all()
    ]

    if unprotected_future_lesson_ids:
        db.query(LessonStudent).filter(
            LessonStudent.student_id.in_(ids),
            LessonStudent.lesson_id.in_(unprotected_future_lesson_ids),
            LessonStudent.deleted_at.is_(None)
        ).update({"deleted_at": now}, synchronize_session=False)

    # 4. Soft-delete unpaid invoices (keep paid invoices for accounting records)
    from ..models.tuition import TuitionInvoice
    db.query(TuitionInvoice).filter(
        TuitionInvoice.student_id.in_(ids),
        TuitionInvoice.status == "unpaid",
        TuitionInvoice.deleted_at.is_(None)
    ).update({"deleted_at": now}, synchronize_session=False)

@router.delete("/{id}", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def delete_student(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    student = db.query(Student).filter(Student.id == id, Student.deleted_at.is_(None)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    try:
        now = utc_now()
        _cascade_soft_delete_students([id], db, now)
        record_audit_event(db, current_user, 'student.delete', 'student', id, f'Xóa học sinh {student.code}')
        db.commit()
        return {"ok": True}
    except Exception:
        db.rollback()
        raise

@router.post("/bulk-delete", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_delete_students(ids: List[int], db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách học sinh cần xóa không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Student.id).filter(
            Student.id.in_(unique_ids),
            Student.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [student_id for student_id in unique_ids if student_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy học sinh đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    try:
        now = utc_now()
        _cascade_soft_delete_students(unique_ids, db, now)
        record_audit_event(db, current_user, 'student.bulk_delete', 'student', None, f'Xóa nhiều học sinh: {len(unique_ids)} học sinh', {'ids': unique_ids})
        db.commit()
        return {"ok": True, "count": len(unique_ids)}
    except Exception:
        db.rollback()
        raise

@router.post("/bulk-status", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_update_student_status(
    req: StudentBulkStatusRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unique_ids = list(dict.fromkeys(req.ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách học sinh cần cập nhật không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Student.id).filter(
            Student.id.in_(unique_ids),
            Student.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [student_id for student_id in unique_ids if student_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy học sinh đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    now = utc_now()
    db.query(Student).filter(Student.id.in_(unique_ids), Student.deleted_at.is_(None)).update(
        {"status": req.status, "updated_at": now},
        synchronize_session=False,
    )
    record_audit_event(
        db,
        current_user,
        "student.bulk_status",
        "student",
        None,
        f"Cập nhật trạng thái {len(unique_ids)} học sinh thành {req.status}",
        {"ids": unique_ids, "status": req.status},
    )
    db.commit()
    return {"ok": True, "count": len(unique_ids), "status": req.status}


@router.post(
    "/bulk-enroll",
    response_model=StudentBulkEnrollResponse,
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def bulk_enroll_students(
    req: StudentBulkEnrollRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.class_ import Class_
    from .classes import count_active_class_students, enforce_class_capacity

    unique_ids = list(dict.fromkeys(req.student_ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách học sinh cần xếp lớp không được để trống.")
    target_class = db.query(Class_).filter(Class_.id == req.class_id, Class_.deleted_at.is_(None)).first()
    if not target_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học đang hoạt động.")

    active_ids = {
        row[0]
        for row in db.query(Student.id)
        .filter(Student.id.in_(unique_ids), Student.deleted_at.is_(None))
        .all()
    }
    missing_ids = [sid for sid in unique_ids if sid not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy học sinh đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )

    existing_rows = (
        db.query(StudentClass)
        .filter(StudentClass.class_id == req.class_id, StudentClass.student_id.in_(unique_ids))
        .all()
    )
    existing_map = {sc.student_id: sc for sc in existing_rows}
    already_active_ids = {
        sid for sid, sc in existing_map.items() if sc.status == "active" and sc.deleted_at is None
    }
    to_enroll_ids = [sid for sid in unique_ids if sid not in already_active_ids]

    over_capacity_warning: Optional[str] = None
    if to_enroll_ids:
        current_count = count_active_class_students(db, req.class_id)
        over_capacity_warning = enforce_class_capacity(
            target_class,
            current_count=current_count,
            projected_count=current_count + len(to_enroll_ids),
            force_over_capacity=req.force_over_capacity,
        )

    now = utc_now()
    for sid in to_enroll_ids:
        existing = existing_map.get(sid)
        if existing:
            existing.status = "active"
            existing.deleted_at = None
            existing.joined_at = now
            existing.left_at = None
        else:
            db.add(StudentClass(class_id=req.class_id, student_id=sid, status="active", joined_at=now))

    record_audit_event(
        db,
        current_user,
        "student.bulk_enroll",
        "class",
        req.class_id,
        f"Xếp {len(to_enroll_ids)} học sinh vào lớp {target_class.code}",
        {
            "student_ids": to_enroll_ids,
            "already_enrolled_count": len(already_active_ids),
            "force_over_capacity": req.force_over_capacity,
        },
    )
    db.commit()
    return StudentBulkEnrollResponse(
        ok=True,
        class_id=req.class_id,
        enrolled_count=len(to_enroll_ids),
        already_enrolled_count=len(already_active_ids),
        over_capacity_warning=over_capacity_warning,
    )


@router.post(
    "/bulk-promote",
    response_model=StudentBulkPromoteResponse,
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def bulk_promote_students(
    req: StudentBulkPromoteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unique_ids = list(dict.fromkeys(req.student_ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách học sinh cần lên khối không được để trống.")

    students = (
        db.query(Student)
        .filter(Student.id.in_(unique_ids), Student.deleted_at.is_(None))
        .all()
    )
    found_ids = {s.id for s in students}
    missing_ids = [sid for sid in unique_ids if sid not in found_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy học sinh đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )

    now = utc_now()
    today = vn_today()
    promoted_count = 0
    grade12_kept_count = 0
    grade12_graduated_count = 0
    skipped_no_grade_count = 0

    for st in students:
        if st.grade is None:
            skipped_no_grade_count += 1
            continue
        if st.grade < 12:
            st.grade = st.grade + 1
            st.updated_at = now
            promoted_count += 1
        else:
            if req.grade12_action == "graduate_inactive":
                st.status = "inactive"
                if st.withdrawal_date is None and (st.enrollment_date is None or today >= st.enrollment_date):
                    st.withdrawal_date = today
                st.updated_at = now
                grade12_graduated_count += 1
            else:
                grade12_kept_count += 1

    record_audit_event(
        db,
        current_user,
        "student.bulk_promote",
        "student",
        None,
        f"Lên khối hàng loạt ({promoted_count} HS tăng khối, {grade12_graduated_count} HS Khối 12 tốt nghiệp/nghỉ)",
        {
            "ids": unique_ids,
            "grade12_action": req.grade12_action,
            "promoted_count": promoted_count,
            "grade12_kept_count": grade12_kept_count,
            "grade12_graduated_count": grade12_graduated_count,
            "skipped_no_grade_count": skipped_no_grade_count,
        },
    )
    db.commit()
    return StudentBulkPromoteResponse(
        ok=True,
        promoted_count=promoted_count,
        grade12_kept_count=grade12_kept_count,
        grade12_graduated_count=grade12_graduated_count,
        skipped_no_grade_count=skipped_no_grade_count,
    )


@router.post("/restore/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_TRASH"))])
def restore_student(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    student = db.query(Student).filter(Student.id == id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    student.deleted_at = None
    record_audit_event(db, current_user, 'student.restore', 'student', id, f'Khôi phục học sinh {student.code}')
    db.commit()
    return {"ok": True}

@router.get("/{id}/classes", dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_student_classes(
    id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_teacher_student_access(db, current_user, id)
    from ..models.class_ import Class_
    class_query = db.query(Class_).join(StudentClass).filter(
        StudentClass.student_id == id,
        StudentClass.deleted_at.is_(None),
        StudentClass.status == "active",
        Class_.deleted_at.is_(None)
    )
    classes = class_scope_filter(class_query, db, current_user).order_by(Class_.id.asc()).offset(skip).limit(limit).all()
    return classes

@invoices_router.get("/{id}/invoices")
def get_student_invoices(
    id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    perms = effective_permissions(current_user)
    if current_user.role == "parent":
        linked_student_id = require_student_link(current_user)
        if linked_student_id != id:
            raise HTTPException(status_code=403, detail="Phụ huynh chỉ được xem hóa đơn của học sinh liên kết.")
    elif current_user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in perms:
        pass
    else:
        raise HTTPException(status_code=403, detail="Bạn không có quyền xem dữ liệu hóa đơn học phí.")

    from ..models.tuition import TuitionInvoice
    invoices = (
        db.query(TuitionInvoice)
        .filter(TuitionInvoice.student_id == id, TuitionInvoice.deleted_at.is_(None))
        .order_by(TuitionInvoice.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    return invoices

@router.get("/{id}/attendance-stats", response_model=AttendanceStats, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_student_attendance_stats(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_teacher_student_access(db, current_user, id)
    return build_attendance_stats(db, current_user, student_id=id)


@router.get("/{id}/profile", response_model=StudentProfileResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_student_profile(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.attendance import Attendance
    from ..models.class_ import Class_
    from ..models.lesson import Lesson
    from ..models.tuition import TuitionInvoice

    ensure_teacher_student_access(db, current_user, id)
    student = db.query(Student).filter(Student.id == id, Student.deleted_at.is_(None)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh.")
    populate_student_class_ids(student, db, current_user)

    # 1. Class enrollment & transfer history (both active and past memberships)
    history_q = (
        db.query(StudentClass, Class_)
        .join(Class_, Class_.id == StudentClass.class_id)
        .filter(StudentClass.student_id == id, Class_.deleted_at.is_(None))
    )
    if current_user.role == "teacher":
        visible_class_ids = [
            row[0] for row in class_scope_filter(db.query(Class_.id), db, current_user).all()
        ]
        if visible_class_ids:
            history_q = history_q.filter(Class_.id.in_(visible_class_ids))
        else:
            history_q = history_q.filter(Class_.id == -1)

    history_rows = history_q.order_by(
        StudentClass.joined_at.desc().nullslast(), StudentClass.id.desc()
    ).all()
    class_history = [
        StudentClassHistoryItem(
            class_id=cls.id,
            class_code=cls.code,
            class_name=cls.name,
            class_status=cls.status,
            membership_status="inactive" if sc.deleted_at is not None else sc.status,
            joined_at=sc.joined_at,
            left_at=sc.left_at or sc.deleted_at,
        )
        for sc, cls in history_rows
    ]

    # 2. Attendance stats & recent 30 records
    attendance_stats = build_attendance_stats(db, current_user, student_id=id)
    att_q = (
        db.query(Attendance, Lesson, Class_)
        .join(Lesson, Lesson.id == Attendance.lesson_id)
        .join(Class_, Class_.id == Lesson.class_id)
        .filter(
            Attendance.student_id == id,
            Attendance.deleted_at.is_(None),
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
        )
    )
    if current_user.role == "teacher":
        visible_class_ids = [
            row[0] for row in class_scope_filter(db.query(Class_.id), db, current_user).all()
        ]
        if visible_class_ids:
            att_q = att_q.filter(Lesson.class_id.in_(visible_class_ids))
        else:
            att_q = att_q.filter(Lesson.class_id == -1)

    recent_att_rows = (
        att_q.order_by(Lesson.date.desc(), Lesson.start_time.desc(), Attendance.id.desc())
        .limit(30)
        .all()
    )
    recent_attendance = [
        StudentAttendanceHistoryItem(
            lesson_id=lesson.id,
            date=lesson.date,
            start_time=lesson.start_time.strftime("%H:%M") if lesson.start_time else None,
            end_time=lesson.end_time.strftime("%H:%M") if lesson.end_time else None,
            class_id=cls.id,
            class_name=cls.name,
            status=att.status,
            notes=att.notes,
        )
        for att, lesson, cls in recent_att_rows
    ]

    # 3. Financial summary (strict RBAC: admin/accountant with VIEW_FINANCIAL or linked parent only)
    perms = effective_permissions(current_user)
    can_view_financial = (
        (current_user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in perms)
        or (current_user.role == "parent" and current_user.student_id == id)
    )
    financial_summary: Optional[StudentFinancialSummary] = None
    if can_view_financial:
        inv_rows = (
            db.query(
                TuitionInvoice.total_due,
                TuitionInvoice.total_paid,
                TuitionInvoice.remaining,
                TuitionInvoice.status,
            )
            .filter(TuitionInvoice.student_id == id, TuitionInvoice.deleted_at.is_(None))
            .all()
        )
        q = Decimal("0.01")
        total_due_dec = sum((Decimal(str(r[0] or 0)) for r in inv_rows), Decimal("0.00")).quantize(q, rounding=ROUND_HALF_UP)
        total_paid_dec = sum((Decimal(str(r[1] or 0)) for r in inv_rows), Decimal("0.00")).quantize(q, rounding=ROUND_HALF_UP)
        total_debt_dec = sum(
            (max(Decimal("0.00"), Decimal(str(r[2] or 0))) for r in inv_rows if r[3] != "paid"),
            Decimal("0.00"),
        ).quantize(q, rounding=ROUND_HALF_UP)
        unpaid_count = sum(1 for r in inv_rows if r[3] != "paid" and Decimal(str(r[2] or 0)) > Decimal("0.00"))
        financial_summary = StudentFinancialSummary(
            total_invoices=len(inv_rows),
            unpaid_count=unpaid_count,
            total_due=float(total_due_dec),
            total_paid=float(total_paid_dec),
            total_debt=float(total_debt_dec),
        )

    # 4. Linked parent user account (strict RBAC: VIEW_USERS / MANAGE_USERS only)
    linked_account: Optional[LinkedAccountSummary] = None
    if "VIEW_USERS" in perms or "MANAGE_USERS" in perms:
        parent_user = (
            db.query(User)
            .filter(User.student_id == id, User.role == "parent")
            .order_by(User.is_active.desc(), User.id.asc())
            .first()
        )
        if parent_user:
            linked_account = LinkedAccountSummary(
                id=parent_user.id,
                username=parent_user.username,
                email=parent_user.email,
                full_name=parent_user.full_name,
                role=parent_user.role,
                is_active=bool(parent_user.is_active),
                last_login=parent_user.last_login,
            )

    return StudentProfileResponse(
        student=StudentResponse.model_validate(student),
        class_history=class_history,
        attendance_stats=attendance_stats,
        recent_attendance=recent_attendance,
        financial_summary=financial_summary,
        linked_account=linked_account,
    )


@router.post(
    "/{id}/transfer",
    response_model=StudentTransferResponse,
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def transfer_student_class(
    id: int,
    req: StudentTransferRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.class_ import Class_
    from ..models.tuition import TuitionInvoice
    from .classes import count_active_class_students, enforce_class_capacity

    if req.from_class_id == req.to_class_id:
        raise HTTPException(status_code=400, detail="Lớp chuyển đến phải khác lớp hiện tại.")

    student = db.query(Student).filter(Student.id == id, Student.deleted_at.is_(None)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh đang hoạt động.")

    from_class = db.query(Class_).filter(Class_.id == req.from_class_id, Class_.deleted_at.is_(None)).first()
    if not from_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp nguồn.")

    to_class = db.query(Class_).filter(Class_.id == req.to_class_id, Class_.deleted_at.is_(None)).first()
    if not to_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp đích đang hoạt động.")

    source_membership = (
        db.query(StudentClass)
        .filter(
            StudentClass.student_id == id,
            StudentClass.class_id == req.from_class_id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        )
        .first()
    )
    if not source_membership:
        raise HTTPException(status_code=400, detail=f'Học sinh hiện không học tại lớp "{from_class.name}".')

    target_membership = (
        db.query(StudentClass)
        .filter(StudentClass.student_id == id, StudentClass.class_id == req.to_class_id)
        .first()
    )
    already_in_target = bool(
        target_membership and target_membership.status == "active" and target_membership.deleted_at is None
    )
    if already_in_target:
        raise HTTPException(status_code=400, detail=f'Học sinh đã đang theo học tại lớp "{to_class.name}".')

    current_target_count = count_active_class_students(db, req.to_class_id)
    over_capacity_warning = enforce_class_capacity(
        to_class,
        current_count=current_target_count,
        projected_count=current_target_count + 1,
        force_over_capacity=req.force_over_capacity,
    )

    now = utc_now()
    source_membership.status = "inactive"
    source_membership.left_at = now

    if target_membership:
        target_membership.status = "active"
        target_membership.deleted_at = None
        target_membership.joined_at = now
        target_membership.left_at = None
    else:
        db.add(StudentClass(student_id=id, class_id=req.to_class_id, status="active", joined_at=now))

    # Do NOT mutate or delete existing attendance or invoices; only warn if current month has invoices.
    current_period = vn_today().strftime("%Y-%m")
    current_month_invoices = (
        db.query(TuitionInvoice.id)
        .filter(
            TuitionInvoice.student_id == id,
            TuitionInvoice.period == current_period,
            TuitionInvoice.deleted_at.is_(None),
        )
        .count()
    )
    billing_warning = (
        f"Lưu ý: Học sinh đã có {current_month_invoices} hóa đơn học phí trong kỳ {current_period}. "
        f"Hệ thống giữ nguyên hóa đơn/điểm danh cũ — vui lòng kiểm tra lại mức học phí nếu cần điều chỉnh."
        if current_month_invoices > 0
        else None
    )

    record_audit_event(
        db,
        current_user,
        "student.transfer",
        "student",
        id,
        f"Chuyển học sinh {student.code} từ {from_class.code} sang {to_class.code}",
        {
            "from_class_id": req.from_class_id,
            "to_class_id": req.to_class_id,
            "force_over_capacity": req.force_over_capacity,
            "current_month_invoices": current_month_invoices,
            "note": req.note,
        },
    )
    db.commit()
    return StudentTransferResponse(
        ok=True,
        student_id=id,
        from_class_id=req.from_class_id,
        to_class_id=req.to_class_id,
        billing_warning=billing_warning,
        current_month_invoices=current_month_invoices,
        over_capacity_warning=over_capacity_warning,
    )
