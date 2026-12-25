from sqlalchemy import func, or_
from sqlalchemy.orm import Session, aliased

from ..models.attendance import Attendance
from ..models.class_ import Class_
from ..models.lesson import Lesson
from ..models.student import Student
from ..models.user import User
from .access_scope import is_parent, require_student_link, teacher_lesson_filter


def get_attendance_stats(
    db: Session,
    current_user: User,
    student_id: int | None = None,
    class_id: int | None = None,
) -> dict[str, int]:
    original_lesson = aliased(Lesson)
    effective_student_id = require_student_link(current_user) if is_parent(current_user) else student_id

    query = (
        db.query(Attendance.status, func.count(Attendance.id))
        .join(Lesson, Lesson.id == Attendance.lesson_id)
        .join(Class_, Class_.id == Lesson.class_id)
        .join(Student, Student.id == Attendance.student_id)
        .filter(
            Attendance.deleted_at.is_(None),
            Lesson.deleted_at.is_(None),
            Lesson.status != "cancelled",
            Class_.deleted_at.is_(None),
            Student.deleted_at.is_(None),
            or_(
                Lesson.makeup_for_lesson_id.is_(None),
                Lesson.makeup_for_lesson_id.in_(
                    db.query(original_lesson.id).filter(original_lesson.deleted_at.is_(None))
                ),
            ),
        )
    )
    query = teacher_lesson_filter(query, db, current_user)
    if effective_student_id is not None:
        query = query.filter(Attendance.student_id == effective_student_id)
    if class_id is not None:
        query = query.filter(Lesson.class_id == class_id)

    stats = {"present": 0, "absent": 0, "excused": 0, "late": 0, "makeup": 0}
    for status_val, cnt in query.group_by(Attendance.status).all():
        if status_val in stats:
            stats[status_val] = int(cnt or 0)
    return stats
