from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_, or_
import calendar
from ..database import get_db
from ..models.student import Student
from ..models.class_ import Class_
from ..models.teacher import Teacher
from ..models.lesson import Lesson, LessonStudent
from ..models.subject import Subject
from ..models.tuition import TuitionInvoice, TuitionPayment
from ..models.attendance import Attendance
from ..models.user import User
from ..middleware.auth import get_current_user
from ..services.attendance_backlog import get_pending_attendance_lessons, lesson_has_ended
from ..services.permissions import effective_permissions, permission_checker
from ..services.access_scope import (
    class_scope_filter,
    require_teacher_link,
    student_scope_filter,
    teacher_lesson_filter,
)
from ..utils.time import vn_now, vn_today
from datetime import date, datetime, timedelta

router = APIRouter(
    prefix="/dashboard",
    tags=["dashboard"],
    dependencies=[Depends(permission_checker("VIEW_DASHBOARD"))],
)

WEEKDAY_NAMES_VI = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"]


def _can_view_financial(user: User) -> bool:
    """Keep dashboard financial cards aligned with effective RBAC grants."""
    return user.role in ("admin", "accountant") and "VIEW_FINANCIAL" in effective_permissions(user)


def _lesson_has_ended(lesson: Lesson, now: datetime) -> bool:
    """Evaluate the end moment without misclassifying a lesson crossing midnight."""
    return lesson_has_ended(lesson, now)


def _month_start_offset(current: date, months_back: int) -> date:
    """Return the first day of a calendar month, avoiding 30-day drift."""
    month_index = current.year * 12 + (current.month - 1) - months_back
    year, month_zero_based = divmod(month_index, 12)
    return date(year, month_zero_based + 1, 1)


def _collection_reminder_payload(current: date, outstanding_students: int, outstanding_amount: float) -> dict:
    """Return the monthly collection reminder using the agreed calendar rules."""
    period = current.strftime("%Y-%m")
    due_date = date(current.year, current.month, calendar.monthrange(current.year, current.month)[1])
    return {
        "active": current.day >= 20 and outstanding_amount > 0,
        "period": period,
        "start_day": 20,
        "due_date": due_date.isoformat(),
        "outstanding_students": outstanding_students,
        "outstanding_amount": round(float(outstanding_amount or 0), 2),
    }


def _unassigned_lesson_alerts(db: Session, current_user: User, today: date) -> list[dict]:
    """Return upcoming lessons that still need a teacher assignment.

    This is deliberately an advisory dashboard signal. It does not mutate a
    timetable and it respects the same teacher/class visibility rules as the
    timetable endpoints.
    """
    if current_user.role in ("accountant", "parent"):
        return []
    query = db.query(Lesson, Class_).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Lesson.teacher_id.is_(None),
        Lesson.deleted_at.is_(None),
        Lesson.date >= today,
        Lesson.date <= today + timedelta(days=30),
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    )
    rows = teacher_lesson_filter(query, db, current_user).order_by(
        Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()
    ).limit(20).all()
    return [
        {
            "id": lesson.id,
            "date": lesson.date.isoformat(),
            "date_display": lesson.date.strftime("%d/%m/%Y"),
            "start_time": lesson.start_time.strftime("%H:%M") if lesson.start_time else None,
            "end_time": lesson.end_time.strftime("%H:%M") if lesson.end_time else None,
            "class_id": lesson.class_id,
            "class_name": cls.name,
            "message": f"{cls.name} ngày {lesson.date.strftime('%d/%m/%Y')} chưa có giáo viên phụ trách.",
        }
        for lesson, cls in rows
    ]

@router.get("/stats")
def get_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    can_view_financial = _can_view_financial(current_user)
    # 1. KPIs
    total_students = student_scope_filter(db.query(Student), db, current_user).filter(
        Student.deleted_at.is_(None), Student.status == "active"
    ).count()
    active_classes = class_scope_filter(db.query(Class_), db, current_user).filter(
        Class_.deleted_at.is_(None), Class_.status == "active"
    ).count()
    teacher_query = db.query(Teacher).filter(Teacher.deleted_at.is_(None), Teacher.status == "active")
    if current_user.role == "teacher":
        teacher_query = teacher_query.filter(Teacher.id == current_user.teacher_id)
    elif current_user.role == "parent":
        # Parent accounts do not need a centre-wide teacher count.
        teacher_query = teacher_query.filter(False)
    total_teachers = teacher_query.count()
    
    # Week lessons (only from active classes)
    today = vn_today()
    monday = today - timedelta(days=today.weekday())
    sunday = monday + timedelta(days=6)
    week_lesson_query = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.date >= monday,
        Lesson.date <= sunday
    )
    week_lessons = teacher_lesson_filter(week_lesson_query, db, current_user).count()
    
    # Month tuition (only from active students and classes). Do not query
    # financial rows when the effective permission is not granted.
    total_due = total_paid = total_unpaid = 0
    collection_rate = 0
    if can_view_financial:
        current_period = today.strftime("%Y-%m")
        due_sum, paid_sum, rem_sum = db.query(
            func.coalesce(func.sum(TuitionInvoice.total_due), 0),
            func.coalesce(func.sum(TuitionInvoice.total_paid), 0),
            func.coalesce(func.sum(TuitionInvoice.remaining), 0),
        ).join(
            Student, Student.id == TuitionInvoice.student_id
        ).join(
            Class_, Class_.id == TuitionInvoice.class_id
        ).filter(
            TuitionInvoice.deleted_at.is_(None),
            Student.deleted_at.is_(None),
            Student.status == "active",
            Class_.deleted_at.is_(None),
            Class_.status == "active",
            TuitionInvoice.period == current_period
        ).one()
        total_due = float(due_sum or 0)
        total_paid = float(paid_sum or 0)
        total_unpaid = float(rem_sum or 0)
        collection_rate = round((total_paid / total_due * 100), 1) if total_due > 0 else 0

    # Attendance rate for sessions that have already taken place this month.
    # Count only explicit attendance statuses; unmarked records are not valid
    # evidence of attendance and therefore stay out of the denominator.
    month_start = today.replace(day=1)
    attendance_query = db.query(
        func.count(Attendance.id),
        func.coalesce(func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)), 0),
    ).join(
        Lesson, Lesson.id == Attendance.lesson_id
    ).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Attendance.deleted_at.is_(None),
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Lesson.date >= month_start,
        Lesson.date <= today,
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Attendance.status.in_(["present", "late", "absent", "excused"]),
    )
    att_total_row = teacher_lesson_filter(attendance_query, db, current_user).one()
    attendance_denominator = int(att_total_row[0] or 0)
    attendance_present_or_late = int(att_total_row[1] or 0)
    attendance_rate = (
        round(attendance_present_or_late / attendance_denominator * 100, 1)
        if attendance_denominator > 0
        else None
    )
    
    # Student statuses
    status_counts = {}
    status_query = student_scope_filter(
        db.query(Student.status, func.count(Student.id)), db, current_user
    )
    for st, count in status_query.filter(Student.deleted_at.is_(None)).group_by(Student.status).all():
        status_counts[st] = count

    # Revenue by month (last 6 months - 1 grouped SQL query)
    revenue_chart = []
    if can_view_financial:
        target_months = [_month_start_offset(today, m_offset) for m_offset in range(5, -1, -1)]
        target_periods = [m.strftime("%Y-%m") for m in target_months]
        grouped_revenue = {
            period: (float(due_val or 0), float(paid_val or 0))
            for period, due_val, paid_val in db.query(
                TuitionInvoice.period,
                func.coalesce(func.sum(TuitionInvoice.total_due), 0),
                func.coalesce(func.sum(TuitionInvoice.total_paid), 0),
            ).join(
                Student, Student.id == TuitionInvoice.student_id
            ).join(
                Class_, Class_.id == TuitionInvoice.class_id
            ).filter(
                TuitionInvoice.deleted_at.is_(None),
                Student.deleted_at.is_(None),
                Student.status == "active",
                Class_.deleted_at.is_(None),
                Class_.status == "active",
                TuitionInvoice.period.in_(target_periods),
            ).group_by(TuitionInvoice.period).all()
        }
        for target_month, p_str in zip(target_months, target_periods):
            p_label = f"T{target_month.month}/{target_month.year}"
            m_due, m_paid = grouped_revenue.get(p_str, (0.0, 0.0))
            revenue_chart.append({
                "period": p_label,
                "due": m_due,
                "paid": m_paid,
                "debt": max(0.0, m_due - m_paid),
            })

    return {
        "total_students": total_students,
        "active_classes": active_classes,
        "total_teachers": total_teachers,
        "week_lessons": week_lessons,
        "total_due": total_due,
        "total_paid": total_paid,
        "total_unpaid": total_unpaid,
        "collection_rate": collection_rate,
        "attendance_rate": attendance_rate,
        "student_statuses": status_counts,
        "revenue_chart": revenue_chart
    }

@router.get("/today-sessions")
def get_today_sessions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        return []
    today = vn_today()
    lesson_query = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.date == today,
    ).order_by(Lesson.start_time)
    lessons = teacher_lesson_filter(lesson_query, db, current_user).all()
    
    # Batch preload Class, Subject, Teacher, Attendance counts
    class_ids = {l.class_id for l in lessons if l.class_id}
    subject_ids = {l.subject_id for l in lessons if l.subject_id}
    teacher_ids = {l.teacher_id for l in lessons if l.teacher_id}
    lesson_ids = [l.id for l in lessons]

    classes = {c.id: c for c in db.query(Class_).filter(Class_.id.in_(class_ids), Class_.deleted_at.is_(None)).all()} if class_ids else {}
    subjects = {s.id: s for s in db.query(Subject).filter(Subject.id.in_(subject_ids), Subject.deleted_at.is_(None)).all()} if subject_ids else {}
    teachers = {t.id: t for t in db.query(Teacher).filter(Teacher.id.in_(teacher_ids), Teacher.deleted_at.is_(None)).all()} if teacher_ids else {}

    # A lesson keeps its own student roster snapshot. Load all names in one
    # query so the dashboard can show the roster without introducing an N+1
    # query for each card.
    student_names_by_lesson = {}
    if lesson_ids:
        student_rows = db.query(
            LessonStudent.lesson_id,
            Student.id,
            Student.full_name,
        ).join(
            Student, Student.id == LessonStudent.student_id
        ).filter(
            LessonStudent.lesson_id.in_(lesson_ids),
            LessonStudent.deleted_at.is_(None),
            Student.deleted_at.is_(None),
        ).order_by(
            LessonStudent.lesson_id,
            Student.full_name,
            Student.id,
        ).all()
        for lesson_id, student_id, full_name in student_rows:
            names = student_names_by_lesson.setdefault(lesson_id, [])
            if full_name and full_name not in names:
                names.append(full_name)

    att_counts = {}
    present_counts = {}
    if lesson_ids:
        att_rows = db.query(
            Attendance.lesson_id,
            func.count(Attendance.id),
            func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)),
        ).filter(
            Attendance.lesson_id.in_(lesson_ids),
            Attendance.deleted_at.is_(None)
        ).group_by(Attendance.lesson_id).all()
        for lid, count, present_cnt in att_rows:
            att_counts[lid] = count
            present_counts[lid] = int(present_cnt or 0)

    result = []
    for l in lessons:
        cls = classes.get(l.class_id)
        sbj = subjects.get(l.subject_id) if l.subject_id else None
        tch = teachers.get(l.teacher_id) if l.teacher_id else None
        has_att = att_counts.get(l.id, 0) > 0
        has_hw = bool(l.homework_assigned)
        rem_status = "completed" if has_att else "pending_attendance"

        result.append({
            "id": l.id,
            "class_id": l.class_id,
            "class_name": cls.name if cls else "Lớp học",
            "student_names": student_names_by_lesson.get(l.id, []),
            "subject_name": sbj.name if sbj else "Môn học",
            "teacher_name": tch.full_name if tch else "Giáo viên",
            "teacher_color": tch.calendar_color if (tch and tch.calendar_color) else "#2563EB",
            "start_time": l.start_time.strftime("%H:%M") if l.start_time else "17:30",
            "end_time": l.end_time.strftime("%H:%M") if l.end_time else "19:00",
            "mode": l.mode or (cls.mode if cls else "offline"),
            # No fabricated room name: an empty location is different from
            # assigning the lesson to a real room.
            "location": l.location or (cls.location if cls and cls.location else ""),
            "online_link": l.online_link or (cls.online_link if cls else ""),
            "status": l.status,
            "attendance_recorded": has_att,
            "homework_assigned": has_hw,
            "reminder_status": rem_status
        })
    return result


@router.get("/teacher-overview")
def get_teacher_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the focused, read-only workspace for a linked teacher account.

    The regular dashboard is useful for managers, but a teacher needs a small
    operational view: their own upcoming lessons, roster sizes and unfinished
    attendance.  Keep this endpoint fail-closed so a teacher account without
    an explicit profile link cannot accidentally receive centre-wide data.
    """
    teacher_id = require_teacher_link(current_user)
    teacher = db.query(Teacher).filter(
        Teacher.id == teacher_id,
        Teacher.deleted_at.is_(None),
    ).first()
    if teacher is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ giáo viên liên kết.")

    today = vn_today()
    horizon = today + timedelta(days=14)
    lesson_query = db.query(Lesson).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Lesson.deleted_at.is_(None),
        Lesson.date >= today,
        Lesson.date <= horizon,
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    ).order_by(Lesson.date, Lesson.start_time, Lesson.id)
    lessons = teacher_lesson_filter(lesson_query, db, current_user).all()

    lesson_ids = [lesson.id for lesson in lessons]
    attendance_ids: set[int] = set()
    roster_counts: dict[int, int] = {}
    if lesson_ids:
        attendance_ids = {
            lesson_id for (lesson_id,) in db.query(Attendance.lesson_id).filter(
                Attendance.lesson_id.in_(lesson_ids),
                Attendance.deleted_at.is_(None),
                Attendance.status.in_(["present", "late", "absent", "excused"]),
            ).distinct().all()
        }
        for lesson_id, count in db.query(
            LessonStudent.lesson_id,
            func.count(LessonStudent.student_id),
        ).join(
            Student, Student.id == LessonStudent.student_id
        ).filter(
            LessonStudent.lesson_id.in_(lesson_ids),
            LessonStudent.deleted_at.is_(None),
            Student.deleted_at.is_(None),
            Student.status == "active",
        ).group_by(LessonStudent.lesson_id).all():
            roster_counts[lesson_id] = int(count or 0)

    class_ids = {lesson.class_id for lesson in lessons}
    subject_ids = {lesson.subject_id for lesson in lessons if lesson.subject_id}
    classes = {
        item.id: item for item in db.query(Class_).filter(
            Class_.id.in_(class_ids),
            Class_.deleted_at.is_(None),
        ).all()
    } if class_ids else {}
    subjects = {
        item.id: item for item in db.query(Subject).filter(
            Subject.id.in_(subject_ids),
            Subject.deleted_at.is_(None),
        ).all()
    } if subject_ids else {}

    now = vn_now()
    lesson_payload = []
    for lesson in lessons:
        cls = classes.get(lesson.class_id)
        subject = subjects.get(lesson.subject_id) if lesson.subject_id else None
        attendance_recorded = lesson.id in attendance_ids
        lesson_payload.append({
            "id": lesson.id,
            "date": lesson.date.isoformat(),
            "date_display": lesson.date.strftime("%d/%m/%Y"),
            "weekday": WEEKDAY_NAMES_VI[lesson.date.weekday()],
            "start_time": lesson.start_time.strftime("%H:%M") if lesson.start_time else "",
            "end_time": lesson.end_time.strftime("%H:%M") if lesson.end_time else "",
            "class_id": lesson.class_id,
            "class_name": cls.name if cls else "Lớp học",
            "subject_name": subject.name if subject else "Môn học",
            "location": lesson.location or (cls.location if cls and cls.location else ""),
            "student_count": roster_counts.get(lesson.id, 0),
            "attendance_recorded": attendance_recorded,
            "is_makeup": bool(lesson.makeup_for_lesson_id),
            "is_past": _lesson_has_ended(lesson, now),
        })

    visible_student_count = student_scope_filter(
        db.query(Student.id), db, current_user
    ).filter(
        Student.deleted_at.is_(None),
        Student.status == "active",
    ).distinct().count()
    visible_class_count = class_scope_filter(
        db.query(Class_.id), db, current_user
    ).filter(
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    ).distinct().count()
    pending_attendance = sum(
        1 for lesson in lessons
        if _lesson_has_ended(lesson, now) and lesson.id not in attendance_ids
    )

    return {
        "teacher": {
            "id": teacher.id,
            "code": teacher.code,
            "full_name": teacher.full_name,
        },
        "period": {
            "from": today.isoformat(),
            "to": horizon.isoformat(),
        },
        "summary": {
            "class_count": visible_class_count,
            "student_count": visible_student_count,
            "upcoming_lesson_count": len(lesson_payload),
            "pending_attendance_count": pending_attendance,
        },
        "lessons": lesson_payload,
    }


@router.get("/parent-overview")
def get_parent_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the read-only workspace for one linked student."""
    from ..services.access_scope import require_student_link

    student_id = require_student_link(current_user)
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.deleted_at.is_(None),
    ).first()
    if student is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ học sinh liên kết.")

    today = vn_today()
    horizon = today + timedelta(days=14)
    classes = class_scope_filter(
        db.query(Class_).filter(
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        ), db, current_user
    ).order_by(Class_.name.asc(), Class_.id.asc()).all()
    class_ids = {item.id for item in classes}

    lesson_query = db.query(Lesson).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Lesson.deleted_at.is_(None),
        Lesson.date >= today,
        Lesson.date <= horizon,
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    ).order_by(Lesson.date, Lesson.start_time, Lesson.id)
    lessons = teacher_lesson_filter(lesson_query, db, current_user).all()
    lesson_ids = [lesson.id for lesson in lessons]

    attendance_by_lesson = {}
    if lesson_ids:
        # The newest row wins when a lesson has been re-saved more than once.
        # ``setdefault`` is intentional because the rows are ordered newest
        # first; a plain dict comprehension would let an older row overwrite
        # the current status.
        for lesson_id, status in db.query(
            Attendance.lesson_id,
            Attendance.status,
        ).filter(
            Attendance.lesson_id.in_(lesson_ids),
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None),
        ).order_by(Attendance.id.desc()).all():
            attendance_by_lesson.setdefault(lesson_id, status)

    subject_ids = {lesson.subject_id for lesson in lessons if lesson.subject_id}
    subjects = {
        item.id: item for item in db.query(Subject).filter(
            Subject.id.in_(subject_ids),
            Subject.deleted_at.is_(None),
        ).all()
    } if subject_ids else {}
    class_map = {item.id: item for item in classes}

    lesson_payload = []
    for lesson in lessons:
        cls = class_map.get(lesson.class_id)
        subject = subjects.get(lesson.subject_id) if lesson.subject_id else None
        lesson_payload.append({
            "id": lesson.id,
            "date": lesson.date.isoformat(),
            "date_display": lesson.date.strftime("%d/%m/%Y"),
            "weekday": WEEKDAY_NAMES_VI[lesson.date.weekday()],
            "start_time": lesson.start_time.strftime("%H:%M") if lesson.start_time else "",
            "end_time": lesson.end_time.strftime("%H:%M") if lesson.end_time else "",
            "class_name": cls.name if cls else "Lớp học",
            "subject_name": subject.name if subject else "Môn học",
            "location": lesson.location or (cls.location if cls and cls.location else ""),
            "attendance_status": attendance_by_lesson.get(lesson.id),
            "is_makeup": bool(lesson.makeup_for_lesson_id),
        })

    recent_attendance = db.query(
        Attendance.lesson_id,
        Attendance.status,
        Lesson.date,
        Lesson.start_time,
        Class_.name,
        Subject.name,
    ).join(
        Lesson, Lesson.id == Attendance.lesson_id
    ).join(
        Class_, Class_.id == Lesson.class_id
    ).outerjoin(
        Subject, Subject.id == Lesson.subject_id
    ).filter(
        Attendance.student_id == student_id,
        Attendance.deleted_at.is_(None),
        Lesson.deleted_at.is_(None),
        Lesson.date <= today,
    ).order_by(Lesson.date.desc(), Lesson.start_time.desc(), Attendance.id.desc()).limit(12).all()

    tuition_base = db.query(TuitionInvoice).outerjoin(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
    )
    tuition_agg = tuition_base.with_entities(
        func.count(TuitionInvoice.id),
        func.coalesce(func.sum(TuitionInvoice.total_due), 0),
        func.coalesce(func.sum(TuitionInvoice.total_paid), 0),
        func.coalesce(
            func.sum(case((TuitionInvoice.remaining > 0, TuitionInvoice.remaining), else_=0)),
            0,
        ),
    ).one()
    tuition_invoice_total_count = int(tuition_agg[0] or 0)
    tuition_total_due = float(tuition_agg[1] or 0)
    tuition_total_paid = float(tuition_agg[2] or 0)
    tuition_total_remaining = float(tuition_agg[3] or 0)

    tuition_rows = db.query(TuitionInvoice, Class_).outerjoin(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
    ).order_by(TuitionInvoice.period.desc(), TuitionInvoice.id.desc()).limit(24).all()

    return {
        "student": {
            "id": student.id,
            "code": student.code,
            "full_name": student.full_name,
            "grade": student.grade,
            "status": student.status,
        },
        "summary": {
            "class_count": len(class_ids),
            "upcoming_lesson_count": len(lesson_payload),
            "attendance_record_count": len(recent_attendance),
            "tuition_invoice_count": tuition_invoice_total_count,
            "tuition_total_due": round(tuition_total_due, 2),
            "tuition_total_paid": round(tuition_total_paid, 2),
            "tuition_total_remaining": round(tuition_total_remaining, 2),
        },
        "classes": [{"id": item.id, "name": item.name, "code": item.code} for item in classes],
        "tuition": [
            {
                "id": invoice.id,
                "period": invoice.period,
                "class_name": cls.name if cls else "Lớp học",
                "total_due": float(invoice.total_due or 0),
                "total_paid": float(invoice.total_paid or 0),
                "remaining": float(invoice.remaining or 0),
                "due_date": invoice.due_date.isoformat() if invoice.due_date else None,
                "status": invoice.status,
            }
            for invoice, cls in tuition_rows
        ],
        "lessons": lesson_payload,
        "recent_attendance": [
            {
                "lesson_id": lesson_id,
                "date": lesson_date.isoformat(),
                "date_display": lesson_date.strftime("%d/%m/%Y"),
                "start_time": start_time.strftime("%H:%M") if start_time else "",
                "class_name": class_name,
                "subject_name": subject_name or "Môn học",
                "status": status,
            }
            for lesson_id, status, lesson_date, start_time, class_name, subject_name in recent_attendance
        ],
    }

@router.get("/reminders")
def get_post_class_reminders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role in ("accountant", "parent"):
        return {
            "total_needing_attention": 0,
            "pending_attendance_count": 0,
            "pending_homework_count": 0,
            "completed_count": 0,
            "lessons": [],
        }
    today = vn_today()
    now = vn_now()
    # Only include lessons whose end time has passed. A lesson on today's date
    # must be past its end_time before it can trigger a post-class reminder.
    candidate_query = db.query(Lesson).join(Class_, Lesson.class_id == Class_.id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        Lesson.status != "cancelled",
        or_(
            Lesson.date < today,
            and_(
                Lesson.date == today,
                Lesson.end_time.isnot(None),
                or_(Lesson.start_time.is_(None), Lesson.end_time >= Lesson.start_time),
                Lesson.end_time <= now.time(),
            ),
        ),
    ).order_by(Lesson.date.desc(), Lesson.start_time.desc())
    candidate_lessons = teacher_lesson_filter(candidate_query, db, current_user).all()
    lessons = [lesson for lesson in candidate_lessons if _lesson_has_ended(lesson, now)]

    lesson_ids = [l.id for l in lessons]
    att_counts = {}
    present_counts = {}
    for offset in range(0, len(lesson_ids), 500):
        chunk_ids = lesson_ids[offset:offset + 500]
        att_rows = db.query(
            Attendance.lesson_id,
            func.count(Attendance.id),
            func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)),
        ).filter(
            Attendance.lesson_id.in_(chunk_ids),
            Attendance.deleted_at.is_(None)
        ).group_by(Attendance.lesson_id).all()
        for lid, count, present_cnt in att_rows:
            att_counts[lid] = count
            present_counts[lid] = int(present_cnt or 0)

    # Batch preload Class, Subject, Teacher
    class_ids = {l.class_id for l in lessons if l.class_id}
    subject_ids = {l.subject_id for l in lessons if l.subject_id}
    teacher_ids = {l.teacher_id for l in lessons if l.teacher_id}

    classes = {c.id: c for c in db.query(Class_).filter(Class_.id.in_(class_ids), Class_.deleted_at.is_(None)).all()} if class_ids else {}
    subjects = {s.id: s for s in db.query(Subject).filter(Subject.id.in_(subject_ids), Subject.deleted_at.is_(None)).all()} if subject_ids else {}
    teachers = {t.id: t for t in db.query(Teacher).filter(Teacher.id.in_(teacher_ids), Teacher.deleted_at.is_(None)).all()} if teacher_ids else {}

    needing = []
    completed_count = 0

    for l in lessons:
        cls = classes.get(l.class_id)
        sbj = subjects.get(l.subject_id) if l.subject_id else None
        tch = teachers.get(l.teacher_id) if l.teacher_id else None

        has_att = att_counts.get(l.id, 0) > 0
        has_hw = bool(l.homework_assigned)

        if not has_att:
            status_code = "pending_attendance"
            status_label = "Chưa điểm danh"
            reason = "Chưa điểm danh"
        else:
            status_code = "completed"
            status_label = "Đã hoàn tất"
            reason = "Đã hoàn tất điểm danh"
            completed_count += 1
            continue

        needing.append({
            "id": l.id,
            "class_id": l.class_id,
            "class_name": cls.name if cls else "Lớp học",
            "subject_name": sbj.name if sbj else "Môn học",
            "teacher_name": tch.full_name if tch else "Giáo viên",
            "teacher_color": tch.calendar_color if (tch and tch.calendar_color) else "#2563EB",
            "date": l.date.strftime("%Y-%m-%d"),
            "date_display": l.date.strftime("%d/%m/%Y"),
            "start_time": l.start_time.strftime("%H:%M") if l.start_time else "17:30",
            "end_time": l.end_time.strftime("%H:%M") if l.end_time else "19:00",
            "attendance_recorded": has_att,
            "homework_assigned": has_hw,
            "homework_notes": l.homework_notes,
            "reminder_status": status_code,
            "status_label": status_label,
            "reason": reason
        })

    pending_att = sum(1 for item in needing if item["reminder_status"] == "pending_attendance")
    pending_hw = sum(1 for item in needing if item["reminder_status"] == "pending_homework")

    return {
        "total_needing_attention": len(needing),
        "pending_attendance_count": pending_att,
        "pending_homework_count": pending_hw,
        "completed_count": completed_count,
        "lessons": needing
    }

@router.get("/alerts")
def get_alerts(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    today = vn_today()
    if not _can_view_financial(current_user):
        return {
            "overdue_invoices": [],
            "collection_reminder": _collection_reminder_payload(today, 0, 0),
            "unassigned_lessons": _unassigned_lesson_alerts(db, current_user, today),
        }
    current_period = today.strftime("%Y-%m")

    # The reminder starts on the 20th and always points to the last day of
    # the selected calendar month. Only active students/classes are counted.
    collection_row = db.query(
        func.count(func.distinct(TuitionInvoice.student_id)),
        func.coalesce(func.sum(TuitionInvoice.remaining), 0),
    ).join(
        Student, TuitionInvoice.student_id == Student.id
    ).join(
        Class_, TuitionInvoice.class_id == Class_.id
    ).filter(
        TuitionInvoice.deleted_at.is_(None),
        TuitionInvoice.period == current_period,
        TuitionInvoice.remaining > 0,
        Student.deleted_at.is_(None),
        Student.status == "active",
        Class_.deleted_at.is_(None),
        Class_.status == "active",
    ).one()
    collection_reminder = _collection_reminder_payload(
        today,
        int(collection_row[0] or 0),
        float(collection_row[1] or 0),
    )

    # Overdue invoices for active students and active classes (consistent with /notifications)
    overdue_invoices = db.query(TuitionInvoice).join(
        Student, TuitionInvoice.student_id == Student.id
    ).join(
        Class_, TuitionInvoice.class_id == Class_.id
    ).filter(
        TuitionInvoice.deleted_at.is_(None),
        Student.deleted_at.is_(None),
        Student.status == "active",
        Class_.deleted_at.is_(None),
        Class_.status == "active",
        TuitionInvoice.status.in_(["overdue", "unpaid", "partial"]),
        TuitionInvoice.due_date < today,
        TuitionInvoice.remaining > 0
    ).order_by(TuitionInvoice.due_date.asc(), TuitionInvoice.id.asc()).limit(10).all()
    
    # Batch preload Student and Class
    student_ids = {inv.student_id for inv in overdue_invoices if inv.student_id}
    class_ids = {inv.class_id for inv in overdue_invoices if inv.class_id}

    students = {s.id: s for s in db.query(Student).filter(Student.id.in_(student_ids), Student.deleted_at.is_(None)).all()} if student_ids else {}
    classes = {c.id: c for c in db.query(Class_).filter(Class_.id.in_(class_ids), Class_.deleted_at.is_(None)).all()} if class_ids else {}

    overdue_list = []
    for inv in overdue_invoices:
        st = students.get(inv.student_id)
        cls = classes.get(inv.class_id)
        overdue_list.append({
            "id": inv.id,
            "student_name": st.full_name if st else "Học sinh",
            "class_name": cls.name if cls else "Lớp",
            "remaining": float(inv.remaining),
            "due_date": inv.due_date.strftime("%d/%m/%Y") if inv.due_date else ""
        })
        
    return {
        "overdue_invoices": overdue_list,
        "collection_reminder": collection_reminder,
        "unassigned_lessons": _unassigned_lesson_alerts(db, current_user, today),
    }


@router.get("/notifications")
def get_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return a compact, role-aware notification feed for the app header."""
    notifications: list[dict] = []
    now = vn_now()
    today = now.date()

    if _can_view_financial(current_user):
        # This feed is intentionally read-only. Reminder queue generation is
        # handled by the explicit tuition reminder endpoint; writing the queue
        # from every header poll makes concurrent browser tabs contend for the
        # SQLite write lock and can delay or fail otherwise harmless reads.
        period = today.strftime("%Y-%m")
        collection_row = db.query(
            func.count(func.distinct(TuitionInvoice.student_id)),
            func.coalesce(func.sum(TuitionInvoice.remaining), 0),
        ).join(
            Student, TuitionInvoice.student_id == Student.id
        ).join(
            Class_, TuitionInvoice.class_id == Class_.id
        ).filter(
            TuitionInvoice.deleted_at.is_(None),
            TuitionInvoice.period == period,
            TuitionInvoice.remaining > 0,
            Student.deleted_at.is_(None),
            Student.status == "active",
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        ).one()
        collection = _collection_reminder_payload(today, int(collection_row[0] or 0), float(collection_row[1] or 0))
        if collection["active"]:
            notifications.append({
                "id": f"collection-{period}",
                "kind": "tuition",
                "severity": "warning",
                "title": "Nhắc thu học phí",
                "message": f"Còn {collection['outstanding_students']} học sinh chưa hoàn tất học phí; hạn thu {collection['due_date']}.",
                "href": "/tuition",
            })

        overdue_count = db.query(TuitionInvoice).join(
            Student, TuitionInvoice.student_id == Student.id
        ).join(
            Class_, TuitionInvoice.class_id == Class_.id
        ).filter(
            TuitionInvoice.deleted_at.is_(None),
            TuitionInvoice.due_date < today,
            TuitionInvoice.remaining > 0,
            Student.deleted_at.is_(None),
            Student.status == "active",
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        ).count()
        if overdue_count:
            notifications.append({
                "id": f"overdue-{period}",
                "kind": "tuition",
                "severity": "danger",
                "title": "Học phí quá hạn",
                "message": f"Có {overdue_count} hóa đơn đã quá hạn cần xử lý.",
                "href": "/debts?status=overdue",
            })

    if current_user.role not in ("accountant", "parent"):
        pending_items = get_pending_attendance_lessons(db, current_user, now)
        if pending_items:
            newest_date = pending_items[0].lesson.date
            oldest_date = pending_items[-1].lesson.date
            if oldest_date == newest_date:
                msg = f"Có {len(pending_items)} buổi học ngày {newest_date.strftime('%d/%m/%Y')} đã kết thúc nhưng chưa điểm danh xong."
            else:
                msg = (
                    f"Có {len(pending_items)} buổi học đã kết thúc chưa điểm danh xong "
                    f"({oldest_date.strftime('%d/%m/%Y')} – {newest_date.strftime('%d/%m/%Y')})."
                )
            notifications.append({
                "id": f"attendance-{pending_items[0].lesson.id}",
                "kind": "attendance",
                "severity": "warning",
                "title": "Chưa hoàn tất điểm danh",
                "message": msg,
                "href": f"/attendance?date={newest_date.isoformat()}",
            })

        unassigned = _unassigned_lesson_alerts(db, current_user, today)
        if unassigned:
            notifications.append({
                "id": f"unassigned-{unassigned[0]['id']}",
                "kind": "schedule",
                "severity": "danger",
                "title": "Lịch chưa có giáo viên",
                "message": f"Có {len(unassigned)} buổi học sắp tới chưa được phân công giáo viên.",
                "href": f"/timetable?unassigned=1&date={unassigned[0]['date']}",
            })

        upcoming_query = db.query(Lesson).join(
            Class_, Lesson.class_id == Class_.id
        ).filter(
            Lesson.deleted_at.is_(None),
            Lesson.status != "cancelled",
            Lesson.date >= today,
            Lesson.date <= today + timedelta(days=1),
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        )
        upcoming_count = teacher_lesson_filter(upcoming_query, db, current_user).count()
        if upcoming_count:
            notifications.append({
                "id": f"upcoming-{today.isoformat()}",
                "kind": "schedule",
                "severity": "info",
                "title": "Lịch dạy sắp tới",
                "message": f"Có {upcoming_count} buổi học trong hôm nay và ngày mai.",
                "href": "/timetable",
            })

    notifications.sort(key=lambda item: (item["severity"] != "danger", item["kind"], item["id"]))
    return {"data": notifications, "unread_count": len(notifications)}
