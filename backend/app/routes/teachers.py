from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import List, Optional
from collections import defaultdict
from datetime import datetime, date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from ..database import get_db
from ..models.teacher import Teacher, TeacherSubject, TeacherGrade
from ..models.lesson import Lesson
from ..models.subject import Subject
from ..models.class_ import Class_, ClassTeacher
from ..models.user import User
from ..schemas.class_ import ClassResponse
from ..schemas.teacher import (
    TeacherBulkStatusRequest,
    TeacherClassBrief,
    TeacherCreate,
    TeacherLinkedAccountSummary,
    TeacherMonthlyTeachingStats,
    TeacherProfileResponse,
    TeacherResponse,
    TeacherSummaryResponse,
    TeacherUpcomingLessonItem,
    TeacherUpdate,
)
from ..schemas.common import PaginatedResponse
from ..utils.code_generator import allocate_unique_code, gen_teacher_code
from ..utils.search import parse_csv_ints, parse_csv_values, vn_ilike
from ..middleware.auth import get_current_user, role_checker
from ..utils.time import utc_now, vn_today
from ..services.access_scope import (
    class_scope_filter,
    ensure_include_deleted_access,
    ensure_teacher_teacher_access,
    require_teacher_link,
    teacher_scope_filter,
)
from ..services.audit import record_audit_event
from ..services.permissions import effective_permissions, permission_checker

router = APIRouter(prefix="/teachers", tags=["teachers"])
payroll_router = APIRouter(prefix="/teachers", tags=["teachers"])


def _serialize_teacher(teacher: Teacher, current_user: User) -> TeacherResponse:
    response = TeacherResponse.model_validate(teacher)
    perms = effective_permissions(current_user)
    can_view_sensitive = (
        (current_user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in perms)
        or (current_user.role == "teacher" and current_user.teacher_id == teacher.id)
    )
    if not can_view_sensitive:
        response.hourly_rate = None
        response.notes = None
    return response


def _validate_active_subject_ids(db: Session, subject_ids: Optional[List[int]]) -> list[int]:
    unique_ids = list(dict.fromkeys(subject_ids or []))
    if not unique_ids:
        return []
    found_ids = {
        row[0]
        for row in db.query(Subject.id).filter(
            Subject.id.in_(unique_ids),
            Subject.deleted_at.is_(None),
        ).all()
    }
    missing = [sid for sid in unique_ids if sid not in found_ids]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Không tìm thấy môn học đang hoạt động với ID: {', '.join(map(str, missing))}",
        )
    return unique_ids

@router.get("/summary", response_model=TeacherSummaryResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_teachers_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem hồ sơ giáo viên.")
    rows = (
        teacher_scope_filter(db.query(Teacher), db, current_user)
        .filter(Teacher.deleted_at.is_(None))
        .with_entities(Teacher.status, Teacher.teaching_mode)
        .all()
    )
    active = paused = inactive = online_capable = offline_capable = 0
    for status_val, mode_val in rows:
        if status_val == "active":
            active += 1
        elif status_val in {"paused", "on_leave"}:
            paused += 1
        elif status_val == "inactive":
            inactive += 1
        if mode_val in {"online", "both"}:
            online_capable += 1
        if mode_val in {"offline", "both"}:
            offline_capable += 1
    return TeacherSummaryResponse(
        total=len(rows),
        active=active,
        paused=paused,
        inactive=inactive,
        online_capable=online_capable,
        offline_capable=offline_capable,
    )


@router.get("", response_model=PaginatedResponse[TeacherResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=PaginatedResponse[TeacherResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_teachers(
    skip: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=10000),
    search: Optional[str] = None,
    include_deleted: bool = False,
    status: Optional[str] = None,
    statuses: Optional[str] = None,
    teaching_mode: Optional[str] = None,
    teaching_modes: Optional[str] = None,
    subject_ids: Optional[str] = None,
    sort_by: Optional[str] = None,
    sort_order: Optional[str] = "asc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_include_deleted_access(current_user, include_deleted)
    limit = min(limit, 1000)
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem hồ sơ giáo viên.")
    query = db.query(Teacher)
    query = teacher_scope_filter(query, db, current_user)
    if not include_deleted:
        query = query.filter(Teacher.deleted_at.is_(None))
    status_list = parse_csv_values(statuses)
    if status_list:
        query = query.filter(Teacher.status.in_(status_list))
    elif status and status != "all":
        query = query.filter(Teacher.status == status)
    mode_list = parse_csv_values(teaching_modes)
    if mode_list:
        query = query.filter(Teacher.teaching_mode.in_(mode_list))
    elif teaching_mode and teaching_mode != "all":
        query = query.filter(Teacher.teaching_mode == teaching_mode)
    subject_id_list = parse_csv_ints(subject_ids)
    if subject_id_list:
        query = query.filter(
            Teacher.id.in_(
                db.query(TeacherSubject.teacher_id).filter(TeacherSubject.subject_id.in_(subject_id_list))
            )
        )
    if search and search.strip():
        cleaned_search = search.strip()
        query = query.filter(
            or_(
                vn_ilike(Teacher.full_name, cleaned_search, db),
                vn_ilike(Teacher.code, cleaned_search, db),
                vn_ilike(Teacher.phone, cleaned_search, db),
                vn_ilike(Teacher.email, cleaned_search, db),
            )
        )
    total = query.count()
    field_map = {
        "code": Teacher.code,
        "full_name": Teacher.full_name,
        "status": Teacher.status,
        "teaching_mode": Teacher.teaching_mode,
        "created_at": Teacher.created_at,
        "id": Teacher.id,
    }
    col = field_map.get(sort_by or "")
    if col is not None:
        if sort_order == "desc":
            query = query.order_by(col.desc().nullslast(), Teacher.id.asc())
        else:
            query = query.order_by(col.asc().nullslast(), Teacher.id.asc())
    else:
        query = query.order_by(Teacher.id.asc())
    teachers = query.offset(skip).limit(limit).all()
    teacher_ids = [teacher.id for teacher in teachers]
    subject_map: dict[int, list[int]] = defaultdict(list)
    grade_map: dict[int, list[int]] = defaultdict(list)
    if teacher_ids:
        for teacher_id, subject_id in db.query(TeacherSubject.teacher_id, TeacherSubject.subject_id).join(
            Subject, Subject.id == TeacherSubject.subject_id
        ).filter(
            TeacherSubject.teacher_id.in_(teacher_ids),
            Subject.deleted_at.is_(None),
        ).all():
            subject_map[teacher_id].append(subject_id)
        for teacher_id, grade in db.query(TeacherGrade.teacher_id, TeacherGrade.grade).filter(
            TeacherGrade.teacher_id.in_(teacher_ids)
        ).all():
            grade_map[teacher_id].append(grade)
    for teacher in teachers:
        teacher.subject_ids = subject_map[teacher.id]
        teacher.grades = grade_map[teacher.id]

    pages = (total + limit - 1) // limit if limit > 0 else 1
    return {
        "data": [_serialize_teacher(teacher, current_user) for teacher in teachers],
        "pagination": {"total": total, "page": skip // limit + 1 if limit > 0 else 1, "size": limit, "pages": pages}
    }

@router.post("", response_model=TeacherResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
@router.post("/", response_model=TeacherResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_teacher(teacher: TeacherCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    valid_subject_ids = _validate_active_subject_ids(db, teacher.subject_ids)
    unique_grades = list(dict.fromkeys(teacher.grades or []))

    last_error: Optional[IntegrityError] = None
    for attempt in range(5):
        code = allocate_unique_code(db, Teacher, gen_teacher_code, attempt_offset=attempt)
        db_teacher = Teacher(
            code=code,
            full_name=teacher.full_name.strip(),
            phone=teacher.phone,
            email=teacher.email,
            birthday=teacher.birthday,
            gender=teacher.gender,
            teaching_mode=teacher.teaching_mode,
            status=teacher.status or "active",
            calendar_color=teacher.calendar_color or "#2563EB",
            hourly_rate=teacher.hourly_rate,
            notes=teacher.notes,
        )
        db.add(db_teacher)
        try:
            db.flush()
            for sub_id in valid_subject_ids:
                db.add(TeacherSubject(teacher_id=db_teacher.id, subject_id=sub_id))
            for grade in unique_grades:
                db.add(TeacherGrade(teacher_id=db_teacher.id, grade=grade))
            db.flush()
            record_audit_event(db, current_user, "teacher.create", "teacher", db_teacher.id, f"Tạo giáo viên {db_teacher.code}", {"full_name": db_teacher.full_name})
            db.commit()
            db.refresh(db_teacher)
            db_teacher.subject_ids = valid_subject_ids
            db_teacher.grades = unique_grades
            return db_teacher
        except IntegrityError as exc:
            db.rollback()
            last_error = exc
            if db.query(Teacher.id).filter(Teacher.code == code).first() is not None:
                continue
            raise HTTPException(status_code=409, detail="Không thể tạo giáo viên do dữ liệu bị trùng hoặc không hợp lệ.")
    raise HTTPException(status_code=409, detail="Không thể sinh mã giáo viên duy nhất, vui lòng thử lại.") from last_error

from ..schemas.teacher import TeacherPayrollResponse, TeacherPayrollSummary
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.audit import record_audit_event

def _compute_lesson_minutes_and_pay(
    lesson: Lesson,
    teacher: Teacher,
    ref_date: date,
) -> tuple[int, Optional[float], Decimal]:
    """Return `(minutes, effective_hourly_rate, exact_pay_decimal)` for a completed lesson."""
    minutes = 0
    if lesson.start_time and lesson.end_time:
        dt_start = datetime.combine(ref_date, lesson.start_time)
        dt_end = datetime.combine(ref_date, lesson.end_time)
        diff = (dt_end - dt_start).total_seconds() / 60
        if diff > 0:
            minutes = int(diff)

    rate = lesson.teacher_pay_rate if lesson.teacher_pay_rate is not None else teacher.hourly_rate
    if rate is None:
        return minutes, None, Decimal("0")

    dec_rate = Decimal(str(rate))
    pay = (Decimal(minutes) / Decimal("60")) * dec_rate
    return minutes, float(dec_rate), pay


@payroll_router.get("/payroll/summary", response_model=TeacherPayrollResponse, dependencies=[Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))])
def get_payroll_summary(
    start_date: date,
    end_date: date,
    teacher_id: int = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date must be before or equal to end_date")

    # A teacher may be granted VIEW_FINANCIAL to see their own payroll, but
    # that permission must never broaden visibility to other teachers.
    if current_user.role == "teacher":
        linked_teacher_id = require_teacher_link(current_user)
        if teacher_id is not None and teacher_id != linked_teacher_id:
            raise HTTPException(status_code=403, detail="Bạn chỉ được xem bảng lương của chính mình.")
        teacher_id = linked_teacher_id
    
    # Base query for eligible lessons:
    # 1. Lesson is NOT cancelled or deleted.
    # 2. Status must be 'completed' (actual taught session).
    # 3. Date is within range and <= today.
    today = vn_today()
    query = db.query(Lesson, Teacher).join(
        Teacher, Lesson.teacher_id == Teacher.id
    ).join(
        Class_, Lesson.class_id == Class_.id
    ).filter(
        Lesson.deleted_at.is_(None),
        Teacher.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Lesson.status == "completed",
        Lesson.date >= start_date,
        Lesson.date <= end_date,
        Lesson.date <= today
    )
    if teacher_id:
        query = query.filter(Lesson.teacher_id == teacher_id)
        
    records = query.all()
    
    # Aggregate by teacher
    teacher_stats = {}

    for l, t in records:
        t_id = t.id
        if t_id not in teacher_stats:
            teacher_stats[t_id] = {
                "teacher": t,
                "session_count": 0,
                "total_minutes": 0,
                "total_pay": Decimal('0')
            }
            
        teacher_stats[t_id]["session_count"] += 1
        minutes, _, pay = _compute_lesson_minutes_and_pay(l, t, today)
        teacher_stats[t_id]["total_minutes"] += minutes
        teacher_stats[t_id]["total_pay"] += pay
                
    # Format response
    summaries = []
    for t_id, stats in teacher_stats.items():
        t = stats["teacher"]
        # Determine a display rate (either the current rate or None)
        # Note: Frontend should know individual sessions might have different historical rates, 
        # but we provide the current rate for reference if needed.
        display_rate = float(t.hourly_rate) if t.hourly_rate else None
        
        # Round deterministically to exact integer for VND using half-up
        final_pay_decimal = stats["total_pay"].quantize(Decimal('1'), rounding=ROUND_HALF_UP)
        final_pay = int(final_pay_decimal)
        
        summaries.append(TeacherPayrollSummary(
            teacher_id=t.id,
            teacher_name=t.full_name,
            teacher_code=t.code,
            session_count=stats["session_count"],
            total_minutes=stats["total_minutes"],
            current_hourly_rate=display_rate,
            total_pay=final_pay
        ))
            
    return TeacherPayrollResponse(
        start_date=start_date,
        end_date=end_date,
        summaries=summaries
    )


@payroll_router.get(
    "/{teacher_id}/payroll/detail",
    dependencies=[Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))],
)
def get_teacher_payroll_detail(
    teacher_id: int,
    start_date: date,
    end_date: date,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return per-session payroll breakdown matching `get_payroll_summary` Decimal totals."""
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date must be before or equal to end_date")

    if current_user.role == "teacher":
        linked_teacher_id = require_teacher_link(current_user)
        if teacher_id != linked_teacher_id:
            raise HTTPException(status_code=403, detail="Bạn chỉ được xem bảng lương của chính mình.")

    teacher = db.query(Teacher).filter(
        Teacher.id == teacher_id,
        Teacher.deleted_at.is_(None),
    ).first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Không tìm thấy giáo viên.")

    today = vn_today()
    rows = (
        db.query(Lesson, Class_, Subject)
        .join(Class_, Lesson.class_id == Class_.id)
        .outerjoin(Subject, Lesson.subject_id == Subject.id)
        .filter(
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
            Lesson.status == "completed",
            Lesson.teacher_id == teacher_id,
            Lesson.date >= start_date,
            Lesson.date <= end_date,
            Lesson.date <= today,
        )
        .order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc())
        .all()
    )

    sessions = []
    total_minutes = 0
    total_pay_decimal = Decimal("0")

    for lesson, cls, subject in rows:
        minutes, effective_rate, pay_dec = _compute_lesson_minutes_and_pay(lesson, teacher, today)
        total_minutes += minutes
        total_pay_decimal += pay_dec
        sessions.append({
            "lesson_id": lesson.id,
            "date": lesson.date.isoformat(),
            "start_time": lesson.start_time.strftime("%H:%M") if lesson.start_time else "",
            "end_time": lesson.end_time.strftime("%H:%M") if lesson.end_time else "",
            "class_name": cls.name,
            "subject_name": subject.name if subject else None,
            "minutes": minutes,
            "hourly_rate": effective_rate,
            "pay_amount": int(pay_dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP)),
        })

    return {
        "teacher_id": teacher.id,
        "teacher_code": teacher.code,
        "teacher_name": teacher.full_name,
        "teacher_phone": teacher.phone,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "session_count": len(sessions),
        "total_minutes": total_minutes,
        "total_pay": int(total_pay_decimal.quantize(Decimal("1"), rounding=ROUND_HALF_UP)),
        "sessions": sessions,
    }

@router.get("/{id}", response_model=TeacherResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_teacher(
    id: int,
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem hồ sơ giáo viên.")
    ensure_include_deleted_access(current_user, include_deleted)
    ensure_teacher_teacher_access(db, current_user, id)
    query = db.query(Teacher).filter(Teacher.id == id)
    if not include_deleted:
        query = query.filter(Teacher.deleted_at.is_(None))
    teacher = query.first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Teacher not found")
    teacher.subject_ids = [
        ts.subject_id for ts in db.query(TeacherSubject).join(
            Subject, Subject.id == TeacherSubject.subject_id
        ).filter(
            TeacherSubject.teacher_id == teacher.id,
            Subject.deleted_at.is_(None)
        ).all()
    ]
    teacher.grades = [tg.grade for tg in db.query(TeacherGrade).filter(TeacherGrade.teacher_id == teacher.id).all()]
    return _serialize_teacher(teacher, current_user)


@router.get("/{id}/classes", response_model=List[ClassResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_teacher_classes(
    id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from .classes import populate_classes_relations_batch

    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem hồ sơ giáo viên.")
    ensure_teacher_teacher_access(db, current_user, id)
    teacher = db.query(Teacher).filter(Teacher.id == id, Teacher.deleted_at.is_(None)).first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Không tìm thấy giáo viên.")

    class_q = (
        db.query(Class_)
        .join(ClassTeacher, ClassTeacher.class_id == Class_.id)
        .filter(ClassTeacher.teacher_id == id, Class_.deleted_at.is_(None))
    )
    classes = (
        class_scope_filter(class_q, db, current_user)
        .order_by(Class_.id.asc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    populate_classes_relations_batch(classes, db)
    return classes


@router.get("/{id}/profile", response_model=TeacherProfileResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_teacher_profile(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import Student, StudentClass

    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem hồ sơ giáo viên.")
    ensure_teacher_teacher_access(db, current_user, id)
    teacher = db.query(Teacher).filter(Teacher.id == id, Teacher.deleted_at.is_(None)).first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Không tìm thấy giáo viên.")

    teacher.subject_ids = [
        ts.subject_id
        for ts in db.query(TeacherSubject)
        .join(Subject, Subject.id == TeacherSubject.subject_id)
        .filter(TeacherSubject.teacher_id == teacher.id, Subject.deleted_at.is_(None))
        .all()
    ]
    teacher.grades = [tg.grade for tg in db.query(TeacherGrade).filter(TeacherGrade.teacher_id == teacher.id).all()]
    serialized_teacher = _serialize_teacher(teacher, current_user)

    # 1. Assigned classes with active student counts
    class_q = (
        db.query(Class_)
        .join(ClassTeacher, ClassTeacher.class_id == Class_.id)
        .filter(ClassTeacher.teacher_id == id, Class_.deleted_at.is_(None))
    )
    assigned_classes = class_scope_filter(class_q, db, current_user).order_by(Class_.name.asc(), Class_.id.asc()).all()
    class_ids = [c.id for c in assigned_classes]
    count_map: dict[int, int] = {}
    if class_ids:
        for cid, cnt in (
            db.query(StudentClass.class_id, func.count(StudentClass.student_id))
            .join(Student, Student.id == StudentClass.student_id)
            .filter(
                StudentClass.class_id.in_(class_ids),
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None),
                Student.deleted_at.is_(None),
            )
            .group_by(StudentClass.class_id)
            .all()
        ):
            count_map[cid] = int(cnt)
    class_briefs = [
        TeacherClassBrief(
            id=c.id,
            code=c.code,
            name=c.name,
            status=c.status,
            mode=c.mode,
            location=c.location,
            student_count=count_map.get(c.id, 0),
            max_students=c.max_students,
        )
        for c in assigned_classes
    ]

    # 2. Upcoming lessons (next 14 days, max 20)
    today = vn_today()
    horizon = today + timedelta(days=14)
    upcoming_rows = (
        db.query(Lesson, Class_)
        .join(Class_, Class_.id == Lesson.class_id)
        .filter(
            Lesson.teacher_id == id,
            Lesson.date >= today,
            Lesson.date <= horizon,
            Lesson.status != "cancelled",
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
        )
        .order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc())
        .limit(20)
        .all()
    )
    upcoming_lessons = [
        TeacherUpcomingLessonItem(
            id=l.id,
            date=l.date,
            start_time=l.start_time.strftime("%H:%M") if l.start_time else None,
            end_time=l.end_time.strftime("%H:%M") if l.end_time else None,
            class_id=c.id,
            class_name=c.name,
            status=l.status,
            mode=l.mode or c.mode,
            location=l.location or c.location,
        )
        for l, c in upcoming_rows
    ]

    # 3. Current month teaching stats (estimated_pay gated by financial permission or own teacher)
    month_start = today.replace(day=1)
    if today.month == 12:
        next_month_start = today.replace(year=today.year + 1, month=1, day=1)
    else:
        next_month_start = today.replace(month=today.month + 1, day=1)

    month_lessons = (
        db.query(Lesson)
        .join(Class_, Class_.id == Lesson.class_id)
        .filter(
            Lesson.teacher_id == id,
            Lesson.date >= month_start,
            Lesson.date < next_month_start,
            Lesson.status.notin_(["cancelled", "rescheduled"]),
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
        )
        .all()
    )
    lesson_count = len(month_lessons)
    completed_count = 0
    total_minutes = 0
    total_pay_dec = Decimal("0")
    default_rate = Decimal(str(teacher.hourly_rate)) if teacher.hourly_rate is not None else Decimal("0")

    for l in month_lessons:
        if l.status == "completed":
            completed_count += 1
        if l.start_time and l.end_time:
            dt_start = datetime.combine(l.date, l.start_time)
            dt_end = datetime.combine(l.date, l.end_time)
            mins = max(0, int((dt_end - dt_start).total_seconds() // 60))
        else:
            mins = 0
        total_minutes += mins
        rate = Decimal(str(l.teacher_pay_rate)) if l.teacher_pay_rate is not None else default_rate
        if mins > 0 and rate > 0:
            total_pay_dec += (Decimal(mins) / Decimal("60")) * rate

    perms = effective_permissions(current_user)
    can_view_pay = (
        (current_user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in perms)
        or (current_user.role == "teacher" and current_user.teacher_id == id)
    )
    estimated_pay = (
        int(total_pay_dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if can_view_pay
        else None
    )

    monthly_stats = TeacherMonthlyTeachingStats(
        month=today.strftime("%Y-%m"),
        lesson_count=lesson_count,
        completed_count=completed_count,
        total_minutes=total_minutes,
        estimated_pay=estimated_pay,
    )

    # 4. Linked teacher user account (strict RBAC: VIEW_USERS / MANAGE_USERS only)
    linked_account: Optional[TeacherLinkedAccountSummary] = None
    if "VIEW_USERS" in perms or "MANAGE_USERS" in perms:
        user_row = (
            db.query(User)
            .filter(User.teacher_id == id)
            .order_by(User.is_active.desc(), User.id.asc())
            .first()
        )
        if user_row:
            linked_account = TeacherLinkedAccountSummary(
                id=user_row.id,
                username=user_row.username,
                email=user_row.email,
                full_name=user_row.full_name,
                role=user_row.role,
                is_active=bool(user_row.is_active),
                last_login=user_row.last_login,
            )

    return TeacherProfileResponse(
        teacher=serialized_teacher,
        classes=class_briefs,
        upcoming_lessons=upcoming_lessons,
        monthly_teaching_stats=monthly_stats,
        linked_account=linked_account,
    )

@router.put("/{id}", response_model=TeacherResponse, dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def update_teacher(id: int, teacher: TeacherUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_teacher = db.query(Teacher).filter(Teacher.id == id, Teacher.deleted_at.is_(None)).first()
    if not db_teacher:
        raise HTTPException(status_code=404, detail="Teacher not found")
    
    update_data = teacher.model_dump(exclude_unset=True)
    subjects = update_data.pop("subject_ids", None)
    grades = update_data.pop("grades", None)
    valid_subject_ids = _validate_active_subject_ids(db, subjects) if subjects is not None else None

    for key, value in update_data.items():
        setattr(db_teacher, key, value)
    
    if valid_subject_ids is not None:
        db.query(TeacherSubject).filter(TeacherSubject.teacher_id == id).delete()
        for sub_id in valid_subject_ids:
            db.add(TeacherSubject(teacher_id=id, subject_id=sub_id))
    if grades is not None:
        db.query(TeacherGrade).filter(TeacherGrade.teacher_id == id).delete()
        for grade in dict.fromkeys(grades):
            db.add(TeacherGrade(teacher_id=id, grade=grade))

    db.flush()
    db.refresh(db_teacher)
    db_teacher.subject_ids = [
        ts.subject_id for ts in db.query(TeacherSubject).join(
            Subject, Subject.id == TeacherSubject.subject_id
        ).filter(
            TeacherSubject.teacher_id == db_teacher.id,
            Subject.deleted_at.is_(None),
        ).all()
    ]
    db_teacher.grades = [tg.grade for tg in db.query(TeacherGrade).filter(TeacherGrade.teacher_id == db_teacher.id).all()]
    record_audit_event(db, current_user, "teacher.update", "teacher", db_teacher.id, f"Cập nhật giáo viên {db_teacher.code}", {"updated_fields": list(update_data.keys())})
    db.commit()
    return db_teacher

@router.delete("/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def delete_teacher(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    teacher = db.query(Teacher).filter(Teacher.id == id, Teacher.deleted_at.is_(None)).first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Teacher not found")
    today = vn_today()
    future_scheduled_lessons = (
        db.query(Lesson)
        .filter(
            Lesson.teacher_id == id,
            Lesson.date >= today,
            Lesson.status == "scheduled",
            Lesson.deleted_at.is_(None),
        )
        .count()
    )
    teacher.deleted_at = utc_now()
    record_audit_event(
        db,
        current_user,
        "teacher.delete",
        "teacher",
        id,
        f"Xóa giáo viên {teacher.code}",
        {"future_scheduled_lessons": future_scheduled_lessons},
    )
    db.commit()
    warning = (
        f"Giáo viên này vẫn còn {future_scheduled_lessons} buổi dạy dự kiến từ hôm nay trở đi. Vui lòng phân công giáo viên thay thế."
        if future_scheduled_lessons > 0
        else None
    )
    return {
        "ok": True,
        "future_scheduled_lessons": future_scheduled_lessons,
        "warning": warning,
    }

@router.post("/bulk-delete", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_delete_teachers(ids: List[int], db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách giáo viên cần xóa không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Teacher.id).filter(
            Teacher.id.in_(unique_ids),
            Teacher.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [teacher_id for teacher_id in unique_ids if teacher_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy giáo viên đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    db.query(Teacher).filter(Teacher.id.in_(unique_ids), Teacher.deleted_at.is_(None)).update({"deleted_at": utc_now()}, synchronize_session=False)
    record_audit_event(db, current_user, "teacher.bulk_delete", "teacher", None, f"Xóa nhiều giáo viên: {len(unique_ids)}", {"ids": unique_ids})
    db.commit()
    return {"ok": True, "count": len(unique_ids)}

@router.post("/bulk-status", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_update_teacher_status(
    req: TeacherBulkStatusRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unique_ids = list(dict.fromkeys(req.ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách giáo viên cần cập nhật không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Teacher.id).filter(
            Teacher.id.in_(unique_ids),
            Teacher.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [teacher_id for teacher_id in unique_ids if teacher_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy giáo viên đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    now = utc_now()
    db.query(Teacher).filter(Teacher.id.in_(unique_ids), Teacher.deleted_at.is_(None)).update(
        {"status": req.status, "updated_at": now},
        synchronize_session=False,
    )
    record_audit_event(
        db,
        current_user,
        "teacher.bulk_status",
        "teacher",
        None,
        f"Cập nhật trạng thái {len(unique_ids)} giáo viên thành {req.status}",
        {"ids": unique_ids, "status": req.status},
    )
    db.commit()
    return {"ok": True, "count": len(unique_ids), "status": req.status}


@router.post("/restore/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_TRASH"))])
def restore_teacher(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    teacher = db.query(Teacher).filter(Teacher.id == id).first()
    if not teacher:
        raise HTTPException(status_code=404, detail="Teacher not found")
    teacher.deleted_at = None
    record_audit_event(db, current_user, "teacher.restore", "teacher", id, f"Khôi phục giáo viên {teacher.code}")
    db.commit()
    return {"ok": True}
