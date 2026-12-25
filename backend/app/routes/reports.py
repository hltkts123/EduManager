from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import and_, or_, func, case
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable, List, Optional
from ..utils.time import VN_TZ, vn_now, vn_today

from ..database import get_db
from ..models.student import Student, StudentClass
from ..models.class_ import Class_, ClassSubject, ClassTeacher
from ..models.lesson import Lesson, LessonStudent
from ..models.attendance import Attendance
from ..models.subject import Subject
from ..models.teacher import Teacher
from ..models.tuition import TuitionInvoice, TuitionPayment
from ..schemas.report import (
    StudentProgressReportResponse,
    StudentProgressAttendanceSummary,
    StudentProgressSession,
    WeeklyAttendanceMetrics,
    WeeklyCenterClassSummary,
    WeeklyCenterReportResponse,
    WeeklyStudentSessionItem,
    WeeklyStudentReportResponse,
)
from ..schemas.student import StudentResponse
from ..schemas.common import PaginatedResponse
from ..middleware.auth import role_checker
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.access_scope import (
    ensure_teacher_student_access,
    class_scope_filter,
    student_scope_filter,
    teacher_lesson_filter,
)
from ..services.permissions import effective_permissions, permission_checker

router = APIRouter(prefix="/reports", tags=["reports"])

_MONEY_QUANT = Decimal("0.01")


def _to_dec(val) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(_MONEY_QUANT, rounding=ROUND_HALF_UP)


def _chunked(values: Iterable, size: int = 500):
    items = list(values)
    for offset in range(0, len(items), size):
        yield items[offset:offset + size]


def _can_view_financial_overview(user: User) -> bool:
    """Keep management financial aggregates restricted to admin and accountant roles."""
    return user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in effective_permissions(user)


def _require_report_student_selector_access(
    current_user: User = Depends(get_current_user),
) -> User:
    """Allow admin/accountant/staff/teacher with academic or financial permission to list report students."""
    if current_user.role not in ("admin", "accountant", "staff", "teacher"):
        raise HTTPException(status_code=403, detail="Bạn không có quyền xem danh sách học sinh báo cáo.")
    if not (effective_permissions(current_user) & {"VIEW_FINANCIAL", "VIEW_ACADEMIC"}):
        raise HTTPException(status_code=403, detail="Bạn không có quyền xem danh sách học sinh báo cáo.")
    return current_user


@router.get("/students", response_model=PaginatedResponse[StudentResponse], dependencies=[Depends(_require_report_student_selector_access)])
def list_report_students(
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=2000),
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    """Return the student selector data without granting financial users full academic CRUD access."""
    query = student_scope_filter(db.query(Student), db, _current_user).filter(
        Student.deleted_at.is_(None),
        Student.status == "active",
    )
    total = query.count()
    students = query.order_by(Student.full_name.asc(), Student.id.asc()).offset(skip).limit(limit).all()
    for student in students:
        student.class_ids = []
    return {
        "data": students,
        "pagination": {
            "total": total,
            "page": skip // limit + 1,
            "size": limit,
            "pages": (total + limit - 1) // limit if total else 0,
        },
    }


@router.get(
    "/finance-summary",
    dependencies=[Depends(role_checker(["admin", "accountant"])), Depends(permission_checker("VIEW_FINANCIAL"))],
)
def get_finance_summary(
    start_date: date = Query(..., description="Ngày bắt đầu (YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    """Return finance KPIs and a period breakdown for management reports."""
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    # Join Student and Class_ before applying the central visibility scope so
    # soft-deleted students/classes are excluded consistently.
    invoice_query = db.query(TuitionInvoice).join(
        Student, Student.id == TuitionInvoice.student_id
    ).join(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionInvoice.deleted_at.is_(None),
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        TuitionInvoice.due_date.isnot(None),
        TuitionInvoice.due_date >= start_date,
        TuitionInvoice.due_date <= end_date,
    )
    scoped_query = student_scope_filter(invoice_query, db, _current_user)
    today = vn_today()
    period_rows = scoped_query.with_entities(
        TuitionInvoice.period,
        func.count(TuitionInvoice.id),
        func.coalesce(func.sum(TuitionInvoice.total_due), 0),
        func.coalesce(func.sum(TuitionInvoice.total_paid), 0),
        func.coalesce(func.sum(TuitionInvoice.remaining), 0),
        func.coalesce(func.sum(case(
            (and_(TuitionInvoice.due_date < today, TuitionInvoice.remaining > 0), 1),
            else_=0,
        )), 0),
    ).group_by(TuitionInvoice.period).order_by(TuitionInvoice.period.asc()).all()
    by_period: dict[str, dict[str, float | int | str]] = {}
    total_due_dec = Decimal("0.00")
    total_paid_dec = Decimal("0.00")
    total_remaining_dec = Decimal("0.00")
    for period_value, invoice_count, total_due_v, total_paid_v, remaining_v, overdue_count in period_rows:
        period = period_value or "khac"
        p_due = _to_dec(total_due_v)
        p_paid = _to_dec(total_paid_v)
        p_rem = _to_dec(remaining_v)
        total_due_dec += p_due
        total_paid_dec += p_paid
        total_remaining_dec += p_rem
        by_period[period] = {
            "period": period,
            "invoice_count": int(invoice_count or 0),
            "total_due": float(p_due),
            "total_paid": float(p_paid),
            "remaining": float(p_rem),
            "overdue_count": int(overdue_count or 0),
        }

    # Cash-basis collections within [start_date 00:00 VN, end_date+1 00:00 VN) stored as naive UTC
    start_utc = datetime(start_date.year, start_date.month, start_date.day, tzinfo=VN_TZ).astimezone(timezone.utc).replace(tzinfo=None)
    next_day = end_date + timedelta(days=1)
    end_utc = datetime(next_day.year, next_day.month, next_day.day, tzinfo=VN_TZ).astimezone(timezone.utc).replace(tzinfo=None)
    cash_query = db.query(func.coalesce(func.sum(TuitionPayment.amount), 0)).join(
        TuitionInvoice, TuitionInvoice.id == TuitionPayment.invoice_id
    ).join(
        Student, Student.id == TuitionPayment.student_id
    ).join(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionPayment.deleted_at.is_(None),
        TuitionInvoice.deleted_at.is_(None),
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        TuitionPayment.payment_date >= start_utc,
        TuitionPayment.payment_date < end_utc,
    )
    cash_collected_dec = _to_dec(student_scope_filter(cash_query, db, _current_user).scalar() or 0)

    total_due = float(total_due_dec)
    total_paid = float(total_paid_dec)
    total_remaining = float(total_remaining_dec)
    return {
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "invoice_count": sum(int(item["invoice_count"]) for item in by_period.values()),
        "total_due": total_due,
        "total_paid": total_paid,
        "total_remaining": total_remaining,
        "collected_cash_in_range": float(cash_collected_dec),
        "collection_rate": round(total_paid / total_due * 100, 1) if total_due else 0,
        "periods": [by_period[key] for key in sorted(by_period)],
    }


@router.get(
    "/teacher-performance",
    dependencies=[Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))],
)
def get_teacher_performance(
    start_date: date = Query(..., description="Ngày bắt đầu (YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Summarise delivered lessons and attendance completion per teacher."""
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    lesson_query = db.query(Lesson, Teacher).join(
        Teacher, Teacher.id == Lesson.teacher_id
    ).filter(
        Lesson.deleted_at.is_(None),
        Teacher.deleted_at.is_(None),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
        Lesson.status.notin_(["cancelled", "rescheduled"]),
    )
    lesson_query = teacher_lesson_filter(lesson_query, db, current_user)
    rows = lesson_query.order_by(Teacher.full_name.asc(), Lesson.date.asc(), Lesson.start_time.asc()).all()
    lesson_ids = [lesson.id for lesson, _teacher in rows]
    attendance_counts: dict[int, int] = {}
    for chunk in _chunked(lesson_ids):
        for lesson_id, count in db.query(
            Attendance.lesson_id, func.count(Attendance.id)
        ).filter(
            Attendance.lesson_id.in_(chunk),
            Attendance.deleted_at.is_(None),
            Attendance.status.in_(["present", "late", "absent", "excused"]),
        ).group_by(Attendance.lesson_id).all():
            attendance_counts[lesson_id] = count

    grouped: dict[int, dict[str, object]] = {}
    for lesson, teacher in rows:
        item = grouped.setdefault(teacher.id, {
            "teacher_id": teacher.id,
            "teacher_code": teacher.code,
            "teacher_name": teacher.full_name,
            "lesson_count": 0,
            "attendance_recorded_lessons": 0,
            "total_hours": 0.0,
        })
        item["lesson_count"] = int(item["lesson_count"]) + 1
        if attendance_counts.get(lesson.id, 0) > 0:
            item["attendance_recorded_lessons"] = int(item["attendance_recorded_lessons"]) + 1
        if lesson.start_time and lesson.end_time:
            minutes = (lesson.end_time.hour * 60 + lesson.end_time.minute) - (lesson.start_time.hour * 60 + lesson.start_time.minute)
            if minutes < 0:
                minutes += 24 * 60
            item["total_hours"] = float(item["total_hours"]) + minutes / 60

    result = []
    for item in grouped.values():
        lesson_count = int(item["lesson_count"])
        recorded = int(item["attendance_recorded_lessons"])
        item["total_hours"] = round(float(item["total_hours"]), 2)
        item["attendance_completion_rate"] = round(recorded / lesson_count * 100, 1) if lesson_count else 0
        result.append(item)
    return {
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "data": result,
    }


@router.get(
    "/management-overview",
    dependencies=[Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))],
)
def get_management_overview(
    start_date: date = Query(..., description="Ngày bắt đầu (YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return one consistent, scoped KPI payload for management reporting.

    The endpoint deliberately uses the same access-scope helpers as the
    academic and finance endpoints.  This keeps teacher accounts limited to
    their linked classes/lessons while administrators and accountants retain
    the centre-wide view.  Financial aggregates are restricted to
    administrators and accountants.
    """
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    active_students = student_scope_filter(
        db.query(Student), db, current_user
    ).filter(
        Student.deleted_at.is_(None),
        Student.status == "active",
    ).count()
    active_classes = class_scope_filter(
        db.query(Class_), db, current_user
    ).filter(
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    ).count()
    teacher_query = db.query(Teacher).filter(
        Teacher.deleted_at.is_(None),
        Teacher.status == "active",
    )
    if current_user.role == "teacher":
        teacher_query = teacher_query.filter(Teacher.id == current_user.teacher_id)
    active_teachers = teacher_query.count()

    lesson_query = db.query(Lesson).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
    )
    lessons = teacher_lesson_filter(lesson_query, db, current_user).order_by(
        Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()
    ).all()

    lesson_ids = [lesson.id for lesson in lessons]
    attendance_rows = []
    for chunk in _chunked(lesson_ids):
        attendance_rows.extend(
            db.query(
                Attendance.lesson_id,
                Attendance.status,
            ).filter(
                Attendance.lesson_id.in_(chunk),
                Attendance.deleted_at.is_(None),
                Attendance.status.in_(["present", "late", "absent", "excused"]),
            ).all()
        )

    attendance_counts = {
        "present": 0,
        "late": 0,
        "absent": 0,
        "excused": 0,
    }
    recorded_lesson_ids: set[int] = set()
    for lesson_id, status in attendance_rows:
        recorded_lesson_ids.add(lesson_id)
        if status in attendance_counts:
            attendance_counts[status] += 1

    now = vn_now()
    completed_lessons = 0
    class_breakdown: dict[int, dict[str, object]] = {}
    teacher_breakdown: dict[int, dict[str, object]] = {}
    for lesson in lessons:
        if lesson.date < now.date():
            has_ended = True
        elif lesson.date > now.date() or lesson.end_time is None:
            has_ended = False
        else:
            end_at = datetime.combine(lesson.date, lesson.end_time)
            if lesson.start_time and lesson.end_time < lesson.start_time:
                end_at += timedelta(days=1)
            has_ended = end_at <= now
        if has_ended:
            completed_lessons += 1

        class_item = class_breakdown.setdefault(lesson.class_id, {
            "class_id": lesson.class_id,
            "lesson_count": 0,
            "completed_lessons": 0,
        })
        class_item["lesson_count"] = int(class_item["lesson_count"]) + 1
        if has_ended:
            class_item["completed_lessons"] = int(class_item["completed_lessons"]) + 1

        if lesson.teacher_id is not None:
            teacher_item = teacher_breakdown.setdefault(lesson.teacher_id, {
                "teacher_id": lesson.teacher_id,
                "lesson_count": 0,
                "completed_lessons": 0,
                "total_hours": 0.0,
            })
            teacher_item["lesson_count"] = int(teacher_item["lesson_count"]) + 1
            if has_ended:
                teacher_item["completed_lessons"] = int(teacher_item["completed_lessons"]) + 1
            if lesson.start_time and lesson.end_time:
                minutes = (lesson.end_time.hour * 60 + lesson.end_time.minute) - (
                    lesson.start_time.hour * 60 + lesson.start_time.minute
                )
                if minutes < 0:
                    minutes += 24 * 60
                teacher_item["total_hours"] = float(teacher_item["total_hours"]) + minutes / 60

    class_ids = list(class_breakdown)
    classes: dict[int, Class_] = {}
    for chunk in _chunked(class_ids):
        for item in db.query(Class_).filter(
            Class_.id.in_(chunk),
            Class_.deleted_at.is_(None),
        ).all():
            classes[item.id] = item
    students_by_class: dict[int, list[str]] = {}
    for chunk in _chunked(class_ids):
        student_rows = db.query(StudentClass.class_id, Student.full_name).join(
            Student, Student.id == StudentClass.student_id
        ).filter(
            StudentClass.class_id.in_(chunk),
            StudentClass.deleted_at.is_(None),
            StudentClass.status != "withdrawn",
            Student.deleted_at.is_(None),
            Student.status == "active",
        ).order_by(Student.full_name.asc()).all()
        for class_id, student_name in student_rows:
            students_by_class.setdefault(class_id, []).append(student_name)

    for item in class_breakdown.values():
        item["class_name"] = classes.get(item["class_id"]).name if classes.get(item["class_id"]) else "Lớp học"
        item["student_names"] = students_by_class.get(item["class_id"], [])

    teacher_ids = list(teacher_breakdown)
    teachers: dict[int, Teacher] = {}
    for chunk in _chunked(teacher_ids):
        for item in db.query(Teacher).filter(
            Teacher.id.in_(chunk),
            Teacher.deleted_at.is_(None),
        ).all():
            teachers[item.id] = item
    for item in teacher_breakdown.values():
        teacher = teachers.get(item["teacher_id"])
        item["teacher_code"] = teacher.code if teacher else None
        item["teacher_name"] = teacher.full_name if teacher else "Giáo viên"
        item["total_hours"] = round(float(item["total_hours"]), 2)

    if _can_view_financial_overview(current_user):
        invoice_query = db.query(TuitionInvoice).join(
            Student, Student.id == TuitionInvoice.student_id
        ).join(
            Class_, Class_.id == TuitionInvoice.class_id
        ).filter(
            TuitionInvoice.deleted_at.is_(None),
            Student.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
            TuitionInvoice.due_date.isnot(None),
            TuitionInvoice.due_date >= start_date,
            TuitionInvoice.due_date <= end_date,
        )
        invoices = student_scope_filter(invoice_query, db, current_user).all()
    else:
        invoices = []
    total_due = float(sum((_to_dec(invoice.total_due) for invoice in invoices), Decimal("0.00")))
    total_paid = float(sum((_to_dec(invoice.total_paid) for invoice in invoices), Decimal("0.00")))
    total_remaining = float(sum((_to_dec(invoice.remaining) for invoice in invoices), Decimal("0.00")))
    today = vn_today()
    overdue_count = sum(
        1 for invoice in invoices
        if invoice.due_date and invoice.due_date < today and float(invoice.remaining or 0) > 0
    )
    recorded = sum(attendance_counts.values())

    return {
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "active_students": active_students,
        "active_classes": active_classes,
        "active_teachers": active_teachers,
        "lessons": {
            "total": len(lessons),
            "completed": completed_lessons,
            "upcoming": len(lessons) - completed_lessons,
            "attendance_recorded": len(recorded_lesson_ids),
        },
        "attendance": {
            "records": recorded,
            **attendance_counts,
            "rate": round((attendance_counts["present"] + attendance_counts["late"]) / recorded * 100, 1)
            if recorded else None,
        },
        "finance": {
            "invoice_count": len(invoices),
            "total_due": total_due,
            "total_paid": total_paid,
            "total_remaining": total_remaining,
            "overdue_count": overdue_count,
            "collection_rate": round(total_paid / total_due * 100, 1) if total_due else 0,
        },
        "classes": sorted(
            class_breakdown.values(),
            key=lambda item: (-int(item["lesson_count"]), str(item["class_name"])),
        ),
        "teachers": sorted(
            teacher_breakdown.values(),
            key=lambda item: (-int(item["lesson_count"]), str(item["teacher_name"])),
        ),
    }

@router.get(
    "/student-progress",
    response_model=StudentProgressReportResponse,
    dependencies=[Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))]
)
def get_student_progress_report(
    student_id: int = Query(..., description="ID của học sinh"),
    start_date: date = Query(..., description="Ngày bắt đầu (YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    ensure_teacher_student_access(db, current_user, student_id)

    # 1. Fetch Student
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.deleted_at.is_(None)
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh")

    # 2. Fetch Enrolled Classes
    enrolled_class_query = db.query(Class_).join(
        StudentClass, StudentClass.class_id == Class_.id
    ).filter(
        StudentClass.student_id == student_id,
        StudentClass.deleted_at.is_(None),
        StudentClass.status != "withdrawn",
        Class_.deleted_at.is_(None)
    )
    enrolled_classes = class_scope_filter(enrolled_class_query, db, current_user).all()

    class_ids = [c.id for c in enrolled_classes]
    class_names = [c.name for c in enrolled_classes]

    # 3. Fetch Custom Lesson IDs for this student
    custom_lesson_query = db.query(LessonStudent.lesson_id).join(
        Lesson, Lesson.id == LessonStudent.lesson_id
    ).filter(
            LessonStudent.student_id == student_id,
            LessonStudent.deleted_at.is_(None)
    )
    custom_lesson_ids = [r[0] for r in teacher_lesson_filter(custom_lesson_query, db, current_user).all()]

    # If student is not in any class and has no custom lessons, return empty report
    if not class_ids and not custom_lesson_ids:
        return StudentProgressReportResponse(
            student_id=student.id,
            student_name=student.full_name,
            student_code=student.code,
            grade=student.grade,
            parent_phone=student.parent_phone,
            student_phone=student.student_phone,
            start_date=start_date.isoformat(),
            end_date=end_date.isoformat(),
            classes=class_names,
            attendance_summary=StudentProgressAttendanceSummary(
                total_sessions=0,
                recorded_sessions=0,
                unrecorded_sessions=0,
                present=0,
                absent=0,
                excused=0,
                late=0,
                attendance_rate=None
            ),
            sessions=[]
        )

    # 4. Fetch Eligible Lessons
    # Eligibility rule:
    # - Not deleted
    # - The lesson has already ended. Past scheduled lessons remain visible so
    #   missing attendance can be reported instead of silently disappearing.
    # - Cancelled and rescheduled lessons are excluded.
    # - Date in [start_date, end_date]
    # - Date <= today
    # - Lesson belongs to student (via class_id or custom_lesson_ids)
    now = vn_now()
    today = now.date()
    filters = [
        Lesson.deleted_at.is_(None),
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
        or_(
            Lesson.date < today,
            and_(Lesson.date == today, Lesson.end_time <= now.time()),
        ),
    ]

    membership_filters = []
    if class_ids:
        membership_filters.append(Lesson.class_id.in_(class_ids))
    if custom_lesson_ids:
        membership_filters.append(Lesson.id.in_(custom_lesson_ids))
    filters.append(or_(*membership_filters))

    records = db.query(Lesson, Class_, Subject, Teacher).\
        outerjoin(Class_, Lesson.class_id == Class_.id).\
        outerjoin(Subject, Lesson.subject_id == Subject.id).\
        outerjoin(Teacher, Lesson.teacher_id == Teacher.id).\
        filter(*filters).\
        order_by(Lesson.date.asc(), Lesson.start_time.asc()).\
        all()

    # Deduplicate lessons by id in case of any duplicate joins
    unique_lessons_map = {}
    for les, cls, subj, tch in records:
        if les.id not in unique_lessons_map:
            unique_lessons_map[les.id] = (les, cls, subj, tch)

    unique_records = list(unique_lessons_map.values())
    lesson_ids = list(unique_lessons_map.keys())

    # 5. Fetch Attendance records in chunked batch queries
    att_map = {}
    for chunk in _chunked(lesson_ids):
        attendances = db.query(Attendance).filter(
            Attendance.lesson_id.in_(chunk),
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None)
        ).all()
        for a in attendances:
            # "unmarked" is a legacy/non-recorded state. It should not count
            # as a completed attendance record in metrics.
            if a.status != "unmarked":
                att_map[a.lesson_id] = a

    # 6. Aggregate Attendance Metrics
    present_count = 0
    absent_count = 0
    excused_count = 0
    late_count = 0

    sessions_data = []
    for les, cls, subj, tch in unique_records:
        att = att_map.get(les.id)
        att_status = att.status if att else None
        att_notes = att.notes if att else None

        if att_status == "present":
            present_count += 1
        elif att_status == "absent":
            absent_count += 1
        elif att_status == "excused":
            excused_count += 1
        elif att_status == "late":
            late_count += 1

        time_str = f"{les.start_time.strftime('%H:%M')} - {les.end_time.strftime('%H:%M')}"
        class_str = cls.name if cls else (f"Lớp {les.class_id}")

        sessions_data.append(StudentProgressSession(
            lesson_id=les.id,
            date=les.date.isoformat(),
            time=time_str,
            class_name=class_str,
            subject_name=subj.name if subj else None,
            teacher_name=tch.full_name if tch else None,
            lesson_status=les.status,
            is_makeup=les.makeup_for_lesson_id is not None,
            attendance_status=att_status,
            attendance_notes=att_notes,
            homework_assigned=bool(les.homework_assigned),
            homework_notes=les.homework_notes,
            lesson_notes=les.notes
        ))

    total_sessions = len(unique_records)
    recorded_sessions = len(att_map)
    unrecorded_sessions = total_sessions - recorded_sessions
    denominator = present_count + absent_count + excused_count + late_count
    attendance_rate = round(((present_count + late_count) / denominator) * 100, 1) if denominator > 0 else None

    return StudentProgressReportResponse(
        student_id=student.id,
        student_name=student.full_name,
        student_code=student.code,
        grade=student.grade,
        parent_phone=student.parent_phone,
        student_phone=student.student_phone,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        classes=class_names,
        attendance_summary=StudentProgressAttendanceSummary(
            total_sessions=total_sessions,
            recorded_sessions=recorded_sessions,
            unrecorded_sessions=unrecorded_sessions,
            present=present_count,
            absent=absent_count,
            excused=excused_count,
            late=late_count,
            attendance_rate=attendance_rate
        ),
        sessions=sessions_data
    )


# ---------------------------------------------------------------------------
# Báo cáo tổng hợp theo tuần (TASK-03)
# ---------------------------------------------------------------------------

WEEKDAY_NAMES_VI = {
    0: "Thứ Hai",
    1: "Thứ Ba",
    2: "Thứ Tư",
    3: "Thứ Năm",
    4: "Thứ Sáu",
    5: "Thứ Bảy",
    6: "Chủ Nhật",
}


def _format_date_vn(value: date) -> str:
    return f"{value.strftime('%d/%m/%Y')}"


def _weekly_metrics(present: int, late: int, excused: int, absent: int) -> WeeklyAttendanceMetrics:
    total_records = present + late + excused + absent
    attendance_rate = round((present + late) / total_records * 100, 1) if total_records else None
    return WeeklyAttendanceMetrics(
        total_records=total_records,
        present=present,
        late=late,
        excused=excused,
        absent=absent,
        attendance_rate=attendance_rate,
    )


def _class_display_metadata(db: Session, class_id: int) -> tuple[Optional[str], Optional[str]]:
    """First active subject/teacher configured on a class (schedule defaults)."""
    subject_row = db.query(Subject.name).join(
        ClassSubject, ClassSubject.subject_id == Subject.id
    ).filter(
        ClassSubject.class_id == class_id,
        ClassSubject.deleted_at.is_(None),
        Subject.deleted_at.is_(None),
    ).order_by(ClassSubject.id.asc()).first()

    teacher_row = db.query(Teacher.full_name).join(
        ClassTeacher, ClassTeacher.teacher_id == Teacher.id
    ).filter(
        ClassTeacher.class_id == class_id,
        ClassTeacher.deleted_at.is_(None),
        Teacher.deleted_at.is_(None),
    ).order_by(ClassTeacher.id.asc()).first()

    return (subject_row[0] if subject_row else None, teacher_row[0] if teacher_row else None)


@router.get(
    "/weekly/center",
    response_model=WeeklyCenterReportResponse,
    dependencies=[
        Depends(role_checker(["admin", "staff", "teacher"])),
        Depends(permission_checker("VIEW_ACADEMIC")),
    ],
)
def get_weekly_center_report(
    start_date: date = Query(..., description="Ngày bắt đầu tuần (Thứ Hai, YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc tuần (Chủ Nhật, YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Weekly centre-wide summary: lesson KPIs, attendance rate and per-class breakdown."""
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    lesson_query = db.query(Lesson).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
    )
    lessons = teacher_lesson_filter(lesson_query, db, current_user).order_by(
        Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()
    ).all()

    completed_lessons = sum(1 for lesson in lessons if lesson.status == "completed")
    cancelled_lessons = sum(1 for lesson in lessons if lesson.status == "cancelled")
    scheduled_lessons = len(lessons) - completed_lessons - cancelled_lessons
    homework_assigned_count = sum(1 for lesson in lessons if lesson.homework_assigned)

    lesson_ids = [lesson.id for lesson in lessons]
    lesson_class_map = {lesson.id: lesson.class_id for lesson in lessons}

    # Per-lesson attendance counts in one grouped query, then aggregated by
    # status and by class without materialising per-record ORM objects.
    attendance_by_lesson: dict[int, dict[str, int]] = {}
    for chunk in _chunked(lesson_ids):
        grouped_rows = db.query(
            Attendance.lesson_id,
            Attendance.status,
            func.count(Attendance.id),
        ).filter(
            Attendance.lesson_id.in_(chunk),
            Attendance.deleted_at.is_(None),
            Attendance.status.in_(["present", "late", "absent", "excused"]),
        ).group_by(Attendance.lesson_id, Attendance.status).all()
        for lesson_id, status, count in grouped_rows:
            attendance_by_lesson.setdefault(lesson_id, {})[status] = int(count or 0)

    totals = {"present": 0, "late": 0, "absent": 0, "excused": 0}
    class_attendance: dict[int, dict[str, int]] = {}
    for lesson_id, status_counts in attendance_by_lesson.items():
        for status, count in status_counts.items():
            totals[status] += count
            class_id = lesson_class_map.get(lesson_id)
            if class_id is not None:
                class_totals = class_attendance.setdefault(class_id, {"present": 0, "late": 0, "absent": 0, "excused": 0})
                class_totals[status] += count

    class_ids = sorted({lesson.class_id for lesson in lessons})
    classes_map: dict[int, Class_] = {}
    for chunk in _chunked(class_ids):
        for item in db.query(Class_).filter(Class_.id.in_(chunk), Class_.deleted_at.is_(None)).all():
            classes_map[item.id] = item

    class_student_counts: dict[int, int] = {}
    for chunk in _chunked(class_ids):
        enrollment_rows = db.query(
            StudentClass.class_id,
            func.count(func.distinct(StudentClass.student_id)),
        ).filter(
            StudentClass.class_id.in_(chunk),
            StudentClass.deleted_at.is_(None),
            StudentClass.status == "active",
            Student.deleted_at.is_(None),
            Student.status == "active",
        ).join(
            Student, Student.id == StudentClass.student_id
        ).group_by(StudentClass.class_id).all()
        for class_id, count in enrollment_rows:
            class_student_counts[class_id] = int(count or 0)

    class_subject_map: dict[int, str] = {}
    class_teacher_map: dict[int, str] = {}
    for chunk in _chunked(class_ids):
        for cid, subject_name in db.query(ClassSubject.class_id, Subject.name).join(
            Subject, ClassSubject.subject_id == Subject.id
        ).filter(
            ClassSubject.class_id.in_(chunk),
            ClassSubject.deleted_at.is_(None),
            Subject.deleted_at.is_(None),
        ).order_by(ClassSubject.id.asc()).all():
            class_subject_map.setdefault(cid, subject_name)

        for cid, teacher_name in db.query(ClassTeacher.class_id, Teacher.full_name).join(
            Teacher, ClassTeacher.teacher_id == Teacher.id
        ).filter(
            ClassTeacher.class_id.in_(chunk),
            ClassTeacher.deleted_at.is_(None),
            Teacher.deleted_at.is_(None),
        ).order_by(ClassTeacher.id.asc()).all():
            class_teacher_map.setdefault(cid, teacher_name)

    classes_breakdown: list[WeeklyCenterClassSummary] = []
    for class_id in class_ids:
        cls = classes_map.get(class_id)
        if not cls:
            continue
        class_lessons = [lesson for lesson in lessons if lesson.class_id == class_id]
        subject_name = class_subject_map.get(class_id)
        teacher_name = class_teacher_map.get(class_id)
        counts = class_attendance.get(class_id, {"present": 0, "late": 0, "absent": 0, "excused": 0})
        classes_breakdown.append(WeeklyCenterClassSummary(
            class_id=class_id,
            class_code=cls.code,
            class_name=cls.name,
            subject_name=subject_name,
            teacher_name=teacher_name,
            total_lessons=len(class_lessons),
            completed_lessons=sum(1 for lesson in class_lessons if lesson.status == "completed"),
            scheduled_lessons=sum(1 for lesson in class_lessons if lesson.status not in ("completed", "cancelled")),
            cancelled_lessons=sum(1 for lesson in class_lessons if lesson.status == "cancelled"),
            student_count=class_student_counts.get(class_id, 0),
            attendance=_weekly_metrics(counts["present"], counts["late"], counts["excused"], counts["absent"]),
        ))

    return WeeklyCenterReportResponse(
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        total_lessons=len(lessons),
        completed_lessons=completed_lessons,
        scheduled_lessons=scheduled_lessons,
        cancelled_lessons=cancelled_lessons,
        homework_assigned_count=homework_assigned_count,
        total_student_sessions=totals["present"] + totals["late"],
        attendance_overview=_weekly_metrics(totals["present"], totals["late"], totals["excused"], totals["absent"]),
        classes_breakdown=classes_breakdown,
    )


@router.get(
    "/weekly/student",
    response_model=WeeklyStudentReportResponse,
    dependencies=[
        Depends(role_checker(["admin", "staff", "teacher"])),
        Depends(permission_checker("VIEW_ACADEMIC")),
    ],
)
def get_weekly_student_report(
    student_id: int = Query(..., description="ID của học sinh"),
    start_date: date = Query(..., description="Ngày bắt đầu tuần (Thứ Hai, YYYY-MM-DD)"),
    end_date: date = Query(..., description="Ngày kết thúc tuần (Chủ Nhật, YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Weekly per-student summary used to build the Zalo parent report card."""
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc")

    ensure_teacher_student_access(db, current_user, student_id)

    student = db.query(Student).filter(
        Student.id == student_id,
        Student.deleted_at.is_(None),
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh")

    # Classes the student is actively enrolled in, restricted by user scope.
    enrolled_class_query = db.query(Class_).join(
        StudentClass, StudentClass.class_id == Class_.id
    ).filter(
        StudentClass.student_id == student_id,
        StudentClass.deleted_at.is_(None),
        StudentClass.status == "active",
        Class_.deleted_at.is_(None),
    )
    enrolled_classes = class_scope_filter(enrolled_class_query, db, current_user).all()
    enrolled_class_ids = [c.id for c in enrolled_classes]

    # Directly assigned lessons (LessonStudent), restricted by user scope.
    custom_lesson_query = db.query(LessonStudent.lesson_id).join(
        Lesson, Lesson.id == LessonStudent.lesson_id
    ).filter(
        LessonStudent.student_id == student_id,
        LessonStudent.deleted_at.is_(None),
    )
    custom_lesson_ids = [r[0] for r in teacher_lesson_filter(custom_lesson_query, db, current_user).all()]

    filters = [
        Lesson.deleted_at.is_(None),
        Lesson.status != "cancelled",
        Lesson.date >= start_date,
        Lesson.date <= end_date,
    ]
    membership_filters = []
    if enrolled_class_ids:
        # Makeup lessons stay exclusive to the students assigned in LessonStudent;
        # classmates only see the regular class lessons of the week.
        membership_filters.append(and_(
            Lesson.class_id.in_(enrolled_class_ids),
            Lesson.makeup_for_lesson_id.is_(None),
        ))
    if custom_lesson_ids:
        membership_filters.append(Lesson.id.in_(custom_lesson_ids))

    # Student not in any class and without custom assignments: empty report.
    if not membership_filters:
        iso_year, iso_week, _ = start_date.isocalendar()
        week_label = f"Tuần {iso_week} ({_format_date_vn(start_date)} - {_format_date_vn(end_date)})"
        return WeeklyStudentReportResponse(
            student_id=student.id,
            student_name=student.full_name,
            student_code=student.code,
            grade=student.grade,
            parent_name=student.parent_name or student.father_name or student.mother_name,
            parent_phone=student.parent_phone,
            student_phone=student.student_phone,
            start_date=start_date.isoformat(),
            end_date=end_date.isoformat(),
            week_label=week_label,
            attendance_summary=_weekly_metrics(0, 0, 0, 0),
            homework_assigned_count=0,
            sessions=[],
        )
    filters.append(or_(*membership_filters))

    records = db.query(Lesson, Class_, Subject, Teacher).\
        outerjoin(Class_, Lesson.class_id == Class_.id).\
        outerjoin(Subject, Lesson.subject_id == Subject.id).\
        outerjoin(Teacher, Lesson.teacher_id == Teacher.id).\
        filter(*filters).\
        order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()).\
        all()

    unique_records_map: dict[int, tuple] = {}
    for les, cls, subj, tch in records:
        unique_records_map.setdefault(les.id, (les, cls, subj, tch))
    unique_records = list(unique_records_map.values())
    lesson_ids = list(unique_records_map.keys())

    att_map: dict[int, Attendance] = {}
    for chunk in _chunked(lesson_ids):
        attendances = db.query(Attendance).filter(
            Attendance.lesson_id.in_(chunk),
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None),
        ).all()
        for attendance in attendances:
            if attendance.status != "unmarked":
                att_map[attendance.lesson_id] = attendance

    counts = {"present": 0, "late": 0, "absent": 0, "excused": 0}
    sessions: list[WeeklyStudentSessionItem] = []
    for les, cls, subj, tch in unique_records:
        attendance = att_map.get(les.id)
        att_status = attendance.status if attendance else None
        att_notes = attendance.notes if attendance else None
        if att_status in counts:
            counts[att_status] += 1

        sessions.append(WeeklyStudentSessionItem(
            lesson_id=les.id,
            date=les.date.isoformat(),
            day_of_week=WEEKDAY_NAMES_VI[les.date.weekday()],
            time_str=f"{les.start_time.strftime('%H:%M')} - {les.end_time.strftime('%H:%M')}",
            class_name=cls.name if cls else f"Lớp {les.class_id}",
            subject_name=subj.name if subj else None,
            teacher_name=tch.full_name if tch else None,
            lesson_status=les.status,
            is_makeup=les.makeup_for_lesson_id is not None,
            attendance_status=att_status,
            attendance_notes=att_notes,
            homework_assigned=bool(les.homework_assigned),
            homework_notes=les.homework_notes,
            lesson_notes=les.notes,
        ))

    iso_year, iso_week, _ = start_date.isocalendar()
    week_label = f"Tuần {iso_week} ({_format_date_vn(start_date)} - {_format_date_vn(end_date)})"

    return WeeklyStudentReportResponse(
        student_id=student.id,
        student_name=student.full_name,
        student_code=student.code,
        grade=student.grade,
        parent_name=student.parent_name or student.father_name or student.mother_name,
        parent_phone=student.parent_phone,
        student_phone=student.student_phone,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        week_label=week_label,
        attendance_summary=_weekly_metrics(counts["present"], counts["late"], counts["excused"], counts["absent"]),
        homework_assigned_count=sum(1 for item in sessions if item.homework_assigned),
        sessions=sessions,
    )
