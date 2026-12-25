from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks
from sqlalchemy.orm import Session
from sqlalchemy import func, case
import sqlalchemy as sa
from typing import List, Optional
from datetime import date, datetime, time, timedelta
import calendar
import uuid

from ..database import get_db
from ..models.lesson import Lesson, LessonStudent, LessonSeries
from ..models.student import Student, StudentClass
from ..models.class_ import Class_, ClassSubject, ClassTeacher
from ..models.teacher import Teacher
from ..models.subject import Subject
from ..models.attendance import Attendance
from ..schemas.lesson import (
    LessonBulkUpdateRequest,
    LessonCreate, LessonUpdate, LessonResponse,
    LessonRecurringPreviewRequest, LessonRecurringPreviewResponse, LessonRecurringPreviewItem,
    LessonScopePreviewRequest, LessonScopePreviewResponse
)
from ..schemas.student import StudentResponse
from ..tasks.outlook_sync import run_sync_task
from ..services.tuition_calculator import validate_periods_value
from ..utils.time import utc_now, vn_today
from ..middleware.auth import role_checker, get_current_user
from ..models.user import User
from ..services.access_scope import (
    ensure_teacher_class_access,
    ensure_teacher_lesson_access,
    teacher_lesson_filter,
)
from ..services.permissions import permission_checker

def _get_teacher_pay_rate(db: Session, teacher_id: Optional[int]) -> Optional[float]:
    if not teacher_id:
        return None
    t = db.query(Teacher).filter(Teacher.id == teacher_id).first()
    return t.hourly_rate if t else None

def _get_class_schedule_defaults(db: Session, class_id: int) -> tuple[Optional[int], Optional[int]]:
    """Return the first active subject and teacher configured on a class.

    Lesson rows still keep the legacy subject_id/teacher_id columns for history
    and compatibility, but the class assignment is now the source of truth.
    """
    subject_row = db.query(Subject.id).join(
        ClassSubject, ClassSubject.subject_id == Subject.id
    ).filter(
        ClassSubject.class_id == class_id,
        Subject.deleted_at.is_(None),
    ).order_by(ClassSubject.id).first()
    teacher_row = db.query(Teacher.id).join(
        ClassTeacher, ClassTeacher.teacher_id == Teacher.id
    ).filter(
        ClassTeacher.class_id == class_id,
        Teacher.deleted_at.is_(None),
    ).order_by(ClassTeacher.id).first()
    return (
        subject_row[0] if subject_row else None,
        teacher_row[0] if teacher_row else None,
    )


WEEKDAY_NAMES_VI = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"]

# Open-ended series have no business end date. Lessons are materialized ahead
# of time so the timetable can query ordinary Lesson rows; this horizon is an
# implementation safeguard, not a user-visible recurrence limit.
OPEN_ENDED_MATERIALIZATION_DAYS = 365
OPEN_ENDED_MAX_OCCURRENCES = 400


def _chunked(items: list, size: int = 500):
    for idx in range(0, len(items), size):
        yield items[idx:idx + size]


def _compute_recurring_dates(
    start_date: date,
    recurrence_type: str,
    repeat_interval: int,
    repeat_days: Optional[List[int]],
    end_type: str,
    end_date: Optional[date],
    end_count: Optional[int]
) -> List[date]:
    dates = []
    max_days = 365
    current_date = start_date
    interval = max(1, repeat_interval)

    # Convert repeat days to standard Python weekday (0=Mon, ..., 6=Sun)
    if repeat_days:
        # Check if 1-indexed (1=Mon..7=Sun) or 0-indexed (0=Mon..6=Sun)
        py_days = set()
        for d in repeat_days:
            if d == 7 or d == 0: # Sunday
                py_days.add(6)
            elif 1 <= d <= 6:
                py_days.add(d - 1)
            else:
                py_days.add(d % 7)
    else:
        py_days = {start_date.weekday()}

    if end_type in ("until_date", "date") and end_date:
        if hasattr(end_date, 'date') and type(end_date) is not type(start_date):
            end_date = end_date.date()
        elif isinstance(end_date, str):
            from datetime import datetime
            end_date = datetime.strptime(end_date, '%Y-%m-%d').date()
        final_date = min(end_date, start_date + timedelta(days=max_days))
        target_count = 999
    elif end_type in ("after_count", "count") and end_count:
        final_date = start_date + timedelta(days=max_days)
        target_count = max(1, end_count)
    else: # never: no user-visible end date
        # Keep past occurrences when a series starts in the past, while only
        # materializing one year ahead of today for an open-ended rule.
        final_date = max(start_date, vn_today()) + timedelta(days=OPEN_ENDED_MATERIALIZATION_DAYS)
        target_count = OPEN_ENDED_MAX_OCCURRENCES


    if recurrence_type == "daily":
        while current_date <= final_date and len(dates) < target_count:
            dates.append(current_date)
            current_date += timedelta(days=interval)
    elif recurrence_type == "weekly":
        week_start = current_date - timedelta(days=current_date.weekday())
        while week_start <= final_date and len(dates) < target_count:
            for wd in sorted(py_days):
                d = week_start + timedelta(days=wd)
                if d >= start_date and d <= final_date and len(dates) < target_count:
                    dates.append(d)
            week_start += timedelta(weeks=interval)
    elif recurrence_type == "monthly":
        anchor_day = start_date.day
        while current_date <= final_date and len(dates) < target_count:
            dates.append(current_date)
            month = current_date.month - 1 + interval
            year = current_date.year + month // 12
            month = month % 12 + 1
            max_day = calendar.monthrange(year, month)[1]
            day = min(anchor_day, max_day)
            current_date = date(year, month, day)
    else:
        dates.append(start_date)

    return sorted(list(set(dates)))

def _get_lesson_student_ids(lesson: Lesson, db: Session) -> List[int]:
    ls_records = db.query(LessonStudent.student_id).join(
        Student, Student.id == LessonStudent.student_id
    ).filter(
        LessonStudent.lesson_id == lesson.id,
        LessonStudent.deleted_at.is_(None),
        Student.deleted_at.is_(None)
    ).all()
    seen = set()
    unique_sids = []
    for r in ls_records:
        if r[0] not in seen:
            seen.add(r[0])
            unique_sids.append(r[0])
    return unique_sids

def _get_effective_attendance_counts(
    db: Session,
    lesson_ids: List[int],
    own_counts: Optional[dict[int, int]] = None,
) -> dict[int, int]:
    """Return attendance counts, treating an attended makeup as its original.

    Attendance is intentionally not copied into the original lesson table: a
    makeup is still one real attended session for tuition and history. The
    timetable/read models do, however, need to know that the original lesson
    has been fulfilled so it is shown as attended and cannot be moved as an
    unprotected lesson.
    """
    if not lesson_ids:
        return {}

    counts = dict(own_counts or {})
    if own_counts is None:
        for chunk in _chunked(lesson_ids):
            own_rows = db.query(
                Attendance.lesson_id,
                func.count(Attendance.id),
            ).filter(
                Attendance.lesson_id.in_(chunk),
                Attendance.deleted_at.is_(None),
            ).group_by(Attendance.lesson_id).all()
            counts.update({lesson_id: count for lesson_id, count in own_rows})

    for chunk in _chunked(lesson_ids):
        makeup_rows = db.query(
            Lesson.makeup_for_lesson_id,
            func.count(Attendance.id),
        ).join(
            Attendance, Attendance.lesson_id == Lesson.id
        ).filter(
            Lesson.makeup_for_lesson_id.in_(chunk),
            Lesson.deleted_at.is_(None),
            Attendance.deleted_at.is_(None),
        ).group_by(Lesson.makeup_for_lesson_id).all()

        for original_id, makeup_count in makeup_rows:
            counts[original_id] = max(counts.get(original_id, 0), makeup_count)
    return counts


def _get_effective_present_counts(
    db: Session,
    lesson_ids: List[int],
    own_present_counts: Optional[dict[int, int]] = None,
) -> dict[int, int]:
    """Return present/late attendance counts, including fulfilled makeup lessons."""
    if not lesson_ids:
        return {}

    counts = dict(own_present_counts or {})
    if own_present_counts is None:
        for chunk in _chunked(lesson_ids):
            own_rows = db.query(
                Attendance.lesson_id,
                func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)),
            ).filter(
                Attendance.lesson_id.in_(chunk),
                Attendance.deleted_at.is_(None),
            ).group_by(Attendance.lesson_id).all()
            for lid, present_cnt in own_rows:
                counts[lid] = int(present_cnt or 0)

    for chunk in _chunked(lesson_ids):
        makeup_rows = db.query(
            Lesson.makeup_for_lesson_id,
            func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)),
        ).join(
            Attendance, Attendance.lesson_id == Lesson.id
        ).filter(
            Lesson.makeup_for_lesson_id.in_(chunk),
            Lesson.deleted_at.is_(None),
            Attendance.deleted_at.is_(None),
        ).group_by(Lesson.makeup_for_lesson_id).all()
        for original_id, present_cnt in makeup_rows:
            counts[original_id] = max(counts.get(original_id, 0), int(present_cnt or 0))
    return counts

def _get_lesson_series_record(lesson: Lesson, db: Session) -> Optional[LessonSeries]:
    """Resolve the recurrence source of truth for a lesson.

    Older lesson rows may have a series_id without lesson_series_id. In that
    case, use another active occurrence in the same series to recover the
    shared LessonSeries record instead of falling back to stale row metadata.
    """
    if not lesson.series_id:
        return None

    series_pk = lesson.lesson_series_id
    if series_pk is None:
        linked_row = db.query(Lesson.lesson_series_id).filter(
            Lesson.series_id == lesson.series_id,
            Lesson.deleted_at.is_(None),
            Lesson.lesson_series_id.isnot(None),
        ).order_by(Lesson.date.asc()).first()
        series_pk = linked_row[0] if linked_row else None

    if series_pk is None:
        return None
    return db.query(LessonSeries).filter(LessonSeries.id == series_pk).first()

def _build_lesson_response(
    l: Lesson,
    db: Session,
    sids: Optional[List[int]] = None,
    att_count: Optional[int] = None,
    present_count: Optional[int] = None,
    class_info: Optional[dict] = None,
    teacher_name: Optional[str] = None,
    subject_name: Optional[str] = None,
    schedule_defaults: Optional[tuple[Optional[int], Optional[int]]] = None,
    series_record: Optional[LessonSeries] = None,
    series_preloaded: bool = False,
) -> LessonResponse:
    if sids is None:
        sids = _get_lesson_student_ids(l, db)
    if att_count is None:
        att_count = _get_effective_attendance_counts(db, [l.id]).get(l.id, 0)
    if present_count is None and att_count > 0:
        present_count = _get_effective_present_counts(db, [l.id]).get(l.id, 0)

    has_att = att_count > 0
    has_hw = bool(l.homework_assigned)
    rem_status = "completed" if has_att else "pending_attendance"

    if schedule_defaults is None and l.class_id:
        schedule_defaults = _get_class_schedule_defaults(db, l.class_id)
    effective_subject_id = (schedule_defaults[0] if schedule_defaults else None) or l.subject_id
    effective_teacher_id = (
        l.teacher_id
        if l.status == "completed" and l.teacher_id is not None
        else ((schedule_defaults[1] if schedule_defaults else None) or l.teacher_id)
    )

    if class_info is None and l.class_id:
        c = db.query(Class_).filter(Class_.id == l.class_id, Class_.deleted_at.is_(None)).first()
        if c:
            class_info = {"name": c.name, "code": c.code}
    if teacher_name is None and effective_teacher_id:
        t = db.query(Teacher).filter(Teacher.id == effective_teacher_id, Teacher.deleted_at.is_(None)).first()
        if t:
            teacher_name = t.full_name
    if subject_name is None and effective_subject_id:
        s = db.query(Subject).filter(Subject.id == effective_subject_id, Subject.deleted_at.is_(None)).first()
        if s:
            subject_name = s.name

    c_name = class_info.get("name") if class_info else None
    c_code = class_info.get("code") if class_info else None

    if not series_preloaded:
        series_record = _get_lesson_series_record(l, db)

    effective_recurrence_rule = (
        series_record.recurrence_rule
        if series_record and series_record.recurrence_rule
        else l.recurrence_rule
    )
    effective_recurrence_end_type = (
        series_record.end_type
        if series_record and series_record.end_type
        else l.recurrence_end_type
    )
    effective_recurrence_end_count = (
        series_record.end_count
        if series_record and series_record.end_count is not None
        else l.recurrence_end_count
    )
    effective_recurrence_end_date = (
        series_record.end_date
        if series_record and series_record.end_date is not None
        else l.recurrence_end_date
    )
    if effective_recurrence_end_date is not None and effective_recurrence_end_type in (None, "never"):
        effective_recurrence_end_type = "until_date"

    recurrence_parts = (effective_recurrence_rule or "").split(":")
    parsed_recurrence_type = recurrence_parts[0] if recurrence_parts and recurrence_parts[0] in {"daily", "weekly", "monthly"} else None
    try:
        parsed_repeat_interval = int(recurrence_parts[1]) if len(recurrence_parts) > 1 else None
    except (TypeError, ValueError):
        parsed_repeat_interval = None

    return LessonResponse(
        id=l.id,
        class_id=l.class_id,
        class_name=c_name,
        class_code=c_code,
        subject_id=effective_subject_id,
        subject_name=subject_name,
        teacher_id=effective_teacher_id,
        teacher_name=teacher_name,
        date=l.date,
        start_time=l.start_time,
        end_time=l.end_time,
        periods=l.periods,
        mode=l.mode,
        location=l.location,
        online_link=l.online_link,
        status=l.status,
        notes=l.notes,
        homework_assigned=has_hw,
        homework_notes=l.homework_notes,
        attendance_recorded=has_att,
        attendance_count=att_count,
        reminder_status=rem_status,
        series_id=l.series_id,
        recurrence_rule=effective_recurrence_rule,
        recurrence_type=parsed_recurrence_type,
        repeat_interval=parsed_repeat_interval,
        recurrence_end_type=effective_recurrence_end_type,
        recurrence_end_count=effective_recurrence_end_count,
        recurrence_end_date=effective_recurrence_end_date,
        makeup_for_lesson_id=l.makeup_for_lesson_id,
        is_makeup=bool(l.makeup_for_lesson_id is not None),
        student_ids=sids,
        student_count=len(sids),
        outlook_event_id=l.outlook_event_id,
        outlook_sync_status=l.outlook_sync_status,
        created_at=l.created_at or utc_now(),
        updated_at=l.updated_at or utc_now()
    )

def _is_lesson_protected(l: Lesson, db: Session) -> bool:
    if l.status == "completed":
        return True
    if l.homework_assigned:
        return True
    if l.teacher_pay_rate is not None:
        return True
    if db.query(Attendance.id).filter(
        Attendance.lesson_id == l.id,
        Attendance.deleted_at.is_(None),
    ).first():
        return True
    if db.query(Lesson.id).filter(
        Lesson.makeup_for_lesson_id == l.id,
        Lesson.deleted_at.is_(None),
    ).first():
        return True
    return False


def _get_protected_lesson_ids(db: Session, lessons: List[Lesson]) -> set[int]:
    """Batch-determine which lessons are protected (no N+1 queries)."""
    protected: set[int] = set()
    check_ids: list[int] = []
    for l in lessons:
        if l.status == "completed" or l.homework_assigned or l.teacher_pay_rate is not None:
            protected.add(l.id)
        else:
            check_ids.append(l.id)

    if not check_ids:
        return protected

    for chunk in _chunked(check_ids):
        for (lid,) in db.query(Attendance.lesson_id).filter(
            Attendance.lesson_id.in_(chunk),
            Attendance.deleted_at.is_(None),
        ).distinct().all():
            protected.add(lid)
        for (orig_id,) in db.query(Lesson.makeup_for_lesson_id).filter(
            Lesson.makeup_for_lesson_id.in_(chunk),
            Lesson.deleted_at.is_(None),
        ).distinct().all():
            if orig_id is not None:
                protected.add(orig_id)
    return protected

def _analyze_scope_impact(
    lesson_id: int,
    scope: str,
    repeat_days: Optional[List[int]],
    db: Session,
    start_time: Optional[time] = None,
    end_time: Optional[time] = None,
    teacher_id: Optional[int] = None,
    class_id: Optional[int] = None,
    update_date: Optional[date] = None,
    recurrence_type: Optional[str] = None,
    repeat_interval: Optional[int] = None,
    recurrence_end_type: Optional[str] = None,
    recurrence_end_date: Optional[date] = None,
    recurrence_end_count: Optional[int] = None,
) -> dict:
    db_lesson = db.query(Lesson).filter(Lesson.id == lesson_id, Lesson.deleted_at.is_(None)).first()
    if not db_lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")

    series_record = _get_lesson_series_record(db_lesson, db)
    effective_recurrence_rule = (
        series_record.recurrence_rule
        if series_record and series_record.recurrence_rule
        else db_lesson.recurrence_rule
    )
    effective_recurrence_end_type = (
        series_record.end_type
        if series_record and series_record.end_type
        else db_lesson.recurrence_end_type
    )
    effective_recurrence_end_count = (
        series_record.end_count
        if series_record and series_record.end_count is not None
        else db_lesson.recurrence_end_count
    )
    effective_recurrence_end_date = (
        series_record.end_date
        if series_record and series_record.end_date is not None
        else db_lesson.recurrence_end_date
    )
    if effective_recurrence_end_date is not None and effective_recurrence_end_type in (None, "never"):
        effective_recurrence_end_type = "until_date"

    effective_start_time = start_time or db_lesson.start_time
    effective_end_time = end_time or db_lesson.end_time
    effective_teacher_id = teacher_id if teacher_id is not None else db_lesson.teacher_id
    effective_class_id = class_id if class_id is not None else db_lesson.class_id
    effective_date = update_date or db_lesson.date

    if effective_end_time <= effective_start_time:
        raise HTTPException(status_code=400, detail="Giờ kết thúc phải sau giờ bắt đầu.")

    if scope == "single" or not db_lesson.series_id:
        return {
            "scope": "single",
            "db_lesson": db_lesson,
            "total_existing": 1,
            "kept": [db_lesson],
            "added_dates": [],
            "removed": [],
            "detached": [],
            "conflicts": [],
            "new_dates": [effective_date],
            "new_rule": effective_recurrence_rule,
            "end_type": effective_recurrence_end_type,
            "end_count": effective_recurrence_end_count,
            "end_date": effective_recurrence_end_date,
            "start_date": effective_date,
            "rec_type": None,
            "rec_interval": 1,
            "effective_start_time": effective_start_time,
            "effective_end_time": effective_end_time,
            "effective_teacher_id": effective_teacher_id,
            "effective_class_id": effective_class_id,
            "existing_by_date": {db_lesson.date: db_lesson},
            "scope_lessons": [db_lesson],
            "scope_lesson_ids": {db_lesson.id}
        }

    existing_parts = (effective_recurrence_rule or "weekly:1").split(":")
    rec_type = recurrence_type or (existing_parts[0] if existing_parts else "weekly")
    try:
        rec_interval = repeat_interval if repeat_interval is not None else (int(existing_parts[1]) if len(existing_parts) > 1 else 1)
    except Exception:
        rec_interval = 1

    if repeat_days is not None:
        clean_repeat_days = sorted(set(repeat_days))
    else:
        if len(existing_parts) >= 3 and existing_parts[2]:
            clean_repeat_days = [int(x) for x in existing_parts[2].split(",") if x.isdigit()]
        else:
            all_s = db.query(Lesson).filter(Lesson.series_id == db_lesson.series_id, Lesson.deleted_at.is_(None)).all()
            clean_repeat_days = sorted({((l.date.weekday() + 1) % 7) for l in all_s})

    new_rule = f"{rec_type}:{rec_interval}:{','.join(map(str, clean_repeat_days))}"

    if scope == "following":
        # A changed recurrence anchor may intentionally move the current
        # occurrence earlier (for example, 09/10 -> 02/10). Keep the normal
        # current-lesson anchor when no new date was supplied.
        start_date = effective_date
        scope_start_date = min(db_lesson.date, start_date)
        scope_lessons = db.query(Lesson).filter(
            Lesson.series_id == db_lesson.series_id,
            Lesson.date >= scope_start_date
        ).all()
        active_in_scope = [l for l in scope_lessons if l.deleted_at is None]
        end_type = recurrence_end_type if recurrence_end_type is not None else (effective_recurrence_end_type or "never")
        end_count = recurrence_end_count if recurrence_end_type is not None else effective_recurrence_end_count
        end_date = recurrence_end_date if recurrence_end_type is not None else effective_recurrence_end_date

        if end_type in ("count", "after_count"):
            if recurrence_end_type is None:
                end_count = len(active_in_scope)
        elif end_type in ("until_date", "date"):
            pass
        else:
            # Do not turn an open-ended series into a fixed occurrence count
            # merely because its rows are materialized in batches.
            end_count = None

    elif scope == "all_series":
        # For the whole series, an explicitly supplied recurrence start date
        # becomes the first day from which the new cycle is generated.
        start_date = effective_date if update_date else (
            db.query(func.min(Lesson.date)).filter(Lesson.series_id == db_lesson.series_id).scalar()
            or db_lesson.date
        )
        scope_lessons = db.query(Lesson).filter(Lesson.series_id == db_lesson.series_id).all()
        active_in_scope = [l for l in scope_lessons if l.deleted_at is None]
        end_type = recurrence_end_type if recurrence_end_type is not None else (effective_recurrence_end_type or "never")
        end_count = recurrence_end_count if recurrence_end_type is not None else effective_recurrence_end_count
        end_date = recurrence_end_date if recurrence_end_type is not None else effective_recurrence_end_date

        if end_type in ("count", "after_count") and not end_count:
            if recurrence_end_type is None:
                end_count = len(active_in_scope)
        elif not end_type or end_type == "never":
            # Keep the recurrence open-ended when rebuilding the series.
            end_count = None

    new_dates = _compute_recurring_dates(
        start_date=start_date,
        recurrence_type=rec_type,
        repeat_interval=rec_interval,
        repeat_days=clean_repeat_days,
        end_type=end_type,
        end_date=end_date,
        end_count=end_count
    )

    # Prefer active rows over soft-deleted tombstones on the same date so an old
    # deleted row can never shadow a live occurrence.
    existing_by_date: dict[date, Lesson] = {}
    for l in scope_lessons:
        prev = existing_by_date.get(l.date)
        if prev is None or (prev.deleted_at is not None and l.deleted_at is None):
            existing_by_date[l.date] = l
    scope_lesson_ids = {l.id for l in scope_lessons}
    new_dates_set = set(new_dates)

    kept = []
    added_dates = []
    for d in new_dates:
        if d in existing_by_date:
            tgt = existing_by_date[d]
            if tgt.deleted_at is not None:
                continue
            kept.append(tgt)
        else:
            added_dates.append(d)

    candidate_removals = [
        tgt for d, tgt in existing_by_date.items()
        if d not in new_dates_set and tgt.deleted_at is None
    ]
    protected_removal_ids = _get_protected_lesson_ids(db, candidate_removals)
    removed = []
    detached = []
    for tgt in candidate_removals:
        if tgt.id in protected_removal_ids:
            detached.append(tgt)
        else:
            removed.append(tgt)

    conflicts = []

    return {
        "scope": scope,
        "db_lesson": db_lesson,
        "total_existing": len(active_in_scope),
        "kept": kept,
        "added_dates": added_dates,
        "removed": removed,
        "detached": detached,
        "conflicts": conflicts,
        "new_dates": new_dates,
        "new_rule": new_rule,
        "end_type": end_type,
        "end_count": end_count,
        "end_date": end_date,
        "start_date": start_date,
        "rec_type": rec_type,
        "rec_interval": rec_interval,
        "effective_start_time": effective_start_time,
        "effective_end_time": effective_end_time,
        "effective_teacher_id": effective_teacher_id,
        "effective_class_id": effective_class_id,
        "existing_by_date": existing_by_date,
        "scope_lessons": scope_lessons,
        "scope_lesson_ids": scope_lesson_ids
    }

def is_lesson_roster_protected(lesson_id: int, db: Session) -> bool:
    att_exists = db.query(Attendance).filter(
        Attendance.lesson_id == lesson_id,
        Attendance.deleted_at.is_(None)
    ).first()
    return bool(att_exists)

def _save_lesson_students(lesson_id: int, student_ids: Optional[List[int]], class_id: int, db: Session):
    # Clear existing
    # Synchronize loaded rows before inserting the replacement snapshot so a
    # reused primary key cannot collide with a stale identity-map entry.
    db.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).delete(synchronize_session="fetch")

    if student_ids is None:
        # Default to all active students in class
        scs = db.query(StudentClass.student_id).join(
            Student, Student.id == StudentClass.student_id
        ).filter(
            StudentClass.class_id == class_id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Student.deleted_at.is_(None)
        ).all()
        target_sids = [r[0] for r in scs]
    else:
        active_sts = db.query(Student.id).filter(
            Student.id.in_(student_ids),
            Student.deleted_at.is_(None)
        ).all()
        target_sids = [r[0] for r in active_sts]

    seen = set()
    for sid in target_sids:
        if sid not in seen:
            seen.add(sid)
            db.add(LessonStudent(lesson_id=lesson_id, student_id=sid))
