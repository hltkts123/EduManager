from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Iterable

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from ..models.attendance import Attendance
from ..models.class_ import Class_
from ..models.lesson import Lesson, LessonStudent
from ..models.student import Student, StudentClass
from ..models.user import User
from ..services.access_scope import teacher_lesson_filter
from ..utils.time import vn_now

MARKED_ATTENDANCE_STATUSES = ("present", "late", "absent", "excused")


def _chunked(values: Iterable[int], size: int = 450):
    items = list(values)
    for offset in range(0, len(items), size):
        yield items[offset : offset + size]


def lesson_has_ended(lesson: Lesson, now: datetime) -> bool:
    """Evaluate the end moment without misclassifying a lesson crossing midnight."""
    if lesson.date < now.date():
        return True
    if lesson.date > now.date() or lesson.end_time is None:
        return False
    end_at = datetime.combine(lesson.date, lesson.end_time)
    if lesson.start_time and lesson.end_time < lesson.start_time:
        end_at += timedelta(days=1)
    return end_at <= now


@dataclass
class PendingAttendanceLesson:
    lesson: Lesson
    valid_student_ids: list[int]
    unmarked_student_ids: list[int]


def get_pending_attendance_lessons(
    db: Session,
    current_user: User,
    now: datetime | None = None,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[PendingAttendanceLesson]:
    """Return ended, active-class lessons that still have at least one unmarked valid student.

    Batches LessonStudent, active StudentClass, and marked Attendance queries in chunks to
    avoid N+1 queries and stay well within SQLite's bind-parameter limit.
    """
    if current_user.role in ("accountant", "parent"):
        return []

    current_now = now or vn_now()
    today = current_now.date()

    query = (
        db.query(Lesson)
        .join(Class_, Lesson.class_id == Class_.id)
        .filter(
            Lesson.deleted_at.is_(None),
            Lesson.status.notin_(["cancelled", "rescheduled"]),
            or_(
                Lesson.date < today,
                and_(
                    Lesson.date == today,
                    Lesson.end_time.isnot(None),
                ),
            ),
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        )
    )
    if date_from is not None:
        query = query.filter(Lesson.date >= date_from)
    if date_to is not None:
        query = query.filter(Lesson.date <= date_to)

    query = teacher_lesson_filter(query, db, current_user)
    candidates = query.order_by(Lesson.date.desc(), Lesson.start_time.desc(), Lesson.id.desc()).all()
    ended = [lesson for lesson in candidates if lesson_has_ended(lesson, current_now)]
    if not ended:
        return []

    makeup_parent_ids = {l.makeup_for_lesson_id for l in ended if l.makeup_for_lesson_id is not None}
    valid_makeup_parents: set[int] = set()
    if makeup_parent_ids:
        for chunk in _chunked(makeup_parent_ids):
            rows = db.query(Lesson.id).filter(Lesson.id.in_(chunk), Lesson.deleted_at.is_(None)).all()
            valid_makeup_parents.update(r[0] for r in rows)
        ended = [
            l for l in ended
            if l.makeup_for_lesson_id is None or l.makeup_for_lesson_id in valid_makeup_parents
        ]
        if not ended:
            return []

    lesson_ids = [lesson.id for lesson in ended]
    non_makeup_class_ids = {lesson.class_id for lesson in ended if lesson.makeup_for_lesson_id is None}

    lesson_students_map: dict[int, list[int]] = {}
    for chunk in _chunked(lesson_ids):
        rows = (
            db.query(LessonStudent.lesson_id, LessonStudent.student_id)
            .join(Student, Student.id == LessonStudent.student_id)
            .filter(
                LessonStudent.lesson_id.in_(chunk),
                LessonStudent.deleted_at.is_(None),
                Student.deleted_at.is_(None),
            )
            .all()
        )
        for lid, sid in rows:
            lesson_students_map.setdefault(lid, []).append(sid)

    class_students_map: dict[int, list[int]] = {}
    if non_makeup_class_ids:
        for chunk in _chunked(non_makeup_class_ids):
            rows = (
                db.query(StudentClass.class_id, StudentClass.student_id)
                .join(Student, Student.id == StudentClass.student_id)
                .filter(
                    StudentClass.class_id.in_(chunk),
                    StudentClass.deleted_at.is_(None),
                    StudentClass.status == "active",
                    Student.deleted_at.is_(None),
                )
                .all()
            )
            for cid, sid in rows:
                class_students_map.setdefault(cid, []).append(sid)

    marked_map: dict[int, set[int]] = {}
    for chunk in _chunked(lesson_ids):
        rows = (
            db.query(Attendance.lesson_id, Attendance.student_id)
            .filter(
                Attendance.lesson_id.in_(chunk),
                Attendance.deleted_at.is_(None),
                Attendance.status.in_(MARKED_ATTENDANCE_STATUSES),
            )
            .all()
        )
        for lid, sid in rows:
            marked_map.setdefault(lid, set()).add(sid)

    pending: list[PendingAttendanceLesson] = []
    for lesson in ended:
        custom_sids = lesson_students_map.get(lesson.id, [])
        if lesson.makeup_for_lesson_id is not None:
            valid_sids = list(dict.fromkeys(custom_sids))
        else:
            valid_sids = list(dict.fromkeys([*custom_sids, *class_students_map.get(lesson.class_id, [])]))
        if not valid_sids:
            continue
        marked_sids = marked_map.get(lesson.id, set())
        unmarked_sids = [sid for sid in valid_sids if sid not in marked_sids]
        if unmarked_sids:
            pending.append(
                PendingAttendanceLesson(
                    lesson=lesson,
                    valid_student_ids=valid_sids,
                    unmarked_student_ids=unmarked_sids,
                )
            )
    return pending
