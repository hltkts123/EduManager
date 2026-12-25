"""Centralized data-visibility rules for authenticated users.

The UI hides navigation items by role, but that is not an authorization
boundary.  Route handlers use these helpers to apply the same visibility
rules to every read and write operation.
"""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy.orm import Query, Session
from sqlalchemy import and_, or_

from ..models.class_ import Class_, ClassSubject, ClassTeacher
from ..models.lesson import Lesson, LessonStudent
from ..models.student import Student, StudentClass
from ..models.subject import Subject
from ..models.teacher import Teacher, TeacherSubject
from ..models.user import User


def is_admin(user: User) -> bool:
    return user.role == "admin"


def is_teacher(user: User) -> bool:
    return user.role == "teacher"


def is_parent(user: User) -> bool:
    return user.role == "parent"


def require_teacher_link(user: User) -> int:
    """Return the linked teacher id or fail closed for an unlinked account."""
    if not is_teacher(user):
        raise HTTPException(status_code=403, detail="Tài khoản này không có phạm vi giáo viên riêng.")
    if not user.teacher_id:
        raise HTTPException(
            status_code=403,
            detail="Tài khoản giáo viên chưa được gắn với hồ sơ giáo viên.",
        )
    return user.teacher_id


def require_student_link(user: User) -> int:
    """Return the linked student id or fail closed for parent accounts."""
    if not is_parent(user):
        raise HTTPException(status_code=403, detail="Tài khoản này không có phạm vi học sinh riêng.")
    if not user.student_id:
        raise HTTPException(
            status_code=403,
            detail="Tài khoản phụ huynh chưa được gắn với hồ sơ học sinh.",
        )
    return user.student_id


def teacher_class_ids(db: Session, teacher_id: int):
    """A teacher's classes, including legacy lessons assigned without a link row."""
    assigned_classes = db.query(ClassTeacher.class_id).filter(
        ClassTeacher.teacher_id == teacher_id,
        ClassTeacher.deleted_at.is_(None),
    )
    lesson_classes = db.query(Lesson.class_id).filter(
        Lesson.teacher_id == teacher_id,
        Lesson.deleted_at.is_(None),
    )
    return assigned_classes.union(lesson_classes)


def parent_class_ids(db: Session, student_id: int):
    return db.query(StudentClass.class_id).filter(
        StudentClass.student_id == student_id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
    )


def teacher_lesson_filter(query: Query, db: Session, user: User) -> Query:
    if is_teacher(user):
        teacher_id = require_teacher_link(user)
        class_ids = teacher_class_ids(db, teacher_id)
        # A directly assigned lesson is always visible.  A lesson with no
        # teacher assignment is visible when it belongs to one of the
        # teacher's classes; this keeps old timetable rows usable without
        # exposing another teacher's explicitly assigned lesson.
        return query.filter(
            or_(
                Lesson.teacher_id == teacher_id,
                and_(Lesson.teacher_id.is_(None), Lesson.class_id.in_(class_ids)),
            )
        )
    if is_parent(user):
        student_id = require_student_link(user)
        class_ids = parent_class_ids(db, student_id)
        linked_lesson_ids = db.query(LessonStudent.lesson_id).filter(
            LessonStudent.student_id == student_id,
            LessonStudent.deleted_at.is_(None),
        )
        return query.filter(
            or_(
                Lesson.id.in_(linked_lesson_ids),
                and_(
                    Lesson.class_id.in_(class_ids),
                    Lesson.makeup_for_lesson_id.is_(None),
                ),
            )
        )
    return query


def class_scope_filter(query: Query, db: Session, user: User) -> Query:
    if is_teacher(user):
        teacher_id = require_teacher_link(user)
        return query.filter(Class_.id.in_(teacher_class_ids(db, teacher_id)))
    if is_parent(user):
        return query.filter(Class_.id.in_(parent_class_ids(db, require_student_link(user))))
    return query


def student_scope_filter(query: Query, db: Session, user: User) -> Query:
    if is_parent(user):
        return query.filter(Student.id == require_student_link(user))
    if not is_teacher(user):
        return query
    teacher_id = require_teacher_link(user)
    class_student_ids = db.query(StudentClass.student_id).filter(
        StudentClass.class_id.in_(teacher_class_ids(db, teacher_id)),
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
    )
    lesson_student_ids = db.query(LessonStudent.student_id).join(
        Lesson, Lesson.id == LessonStudent.lesson_id
    ).filter(
        LessonStudent.deleted_at.is_(None),
        Lesson.deleted_at.is_(None),
        Lesson.teacher_id == teacher_id,
    )
    return query.filter(Student.id.in_(class_student_ids.union(lesson_student_ids)))


def subject_scope_filter(query: Query, db: Session, user: User) -> Query:
    if is_parent(user):
        student_id = require_student_link(user)
        return query.filter(Subject.id.in_(db.query(Lesson.subject_id).join(
            LessonStudent, LessonStudent.lesson_id == Lesson.id
        ).filter(
            LessonStudent.student_id == student_id,
            LessonStudent.deleted_at.is_(None),
            Lesson.deleted_at.is_(None),
            Lesson.subject_id.isnot(None),
        )))
    if not is_teacher(user):
        return query
    teacher_id = require_teacher_link(user)
    class_subject_ids = db.query(ClassSubject.subject_id).filter(
        ClassSubject.class_id.in_(teacher_class_ids(db, teacher_id)),
        ClassSubject.deleted_at.is_(None),
    )
    lesson_subject_ids = db.query(Lesson.subject_id).filter(
        Lesson.teacher_id == teacher_id,
        Lesson.deleted_at.is_(None),
        Lesson.subject_id.isnot(None),
    )
    teacher_subject_ids = db.query(TeacherSubject.subject_id).filter(
        TeacherSubject.teacher_id == teacher_id,
        TeacherSubject.deleted_at.is_(None),
    )
    return query.filter(
        Subject.id.in_(
            teacher_subject_ids.union(class_subject_ids, lesson_subject_ids)
        )
    )


def teacher_scope_filter(query: Query, db: Session, user: User) -> Query:
    """Limit teacher records to the people visible in the user's scope."""
    if is_teacher(user):
        return query.filter(Teacher.id == require_teacher_link(user))
    if not is_parent(user):
        return query

    student_id = require_student_link(user)
    class_ids = parent_class_ids(db, student_id)
    linked_lesson_ids = db.query(LessonStudent.lesson_id).filter(
        LessonStudent.student_id == student_id,
        LessonStudent.deleted_at.is_(None),
    )
    related_teacher_ids = db.query(ClassTeacher.teacher_id).filter(
        ClassTeacher.class_id.in_(class_ids),
        ClassTeacher.deleted_at.is_(None),
    ).union(
        db.query(Lesson.teacher_id).filter(
            Lesson.deleted_at.is_(None),
            Lesson.teacher_id.isnot(None),
            or_(
                Lesson.class_id.in_(class_ids),
                Lesson.id.in_(linked_lesson_ids),
            ),
        )
    )
    return query.filter(Teacher.id.in_(related_teacher_ids))


def teacher_can_access_class(db: Session, user: User, class_id: int) -> bool:
    if is_parent(user):
        return db.query(Class_).filter(
            Class_.id == class_id,
            Class_.id.in_(parent_class_ids(db, require_student_link(user))),
        ).first() is not None
    if not is_teacher(user):
        return True
    teacher_id = require_teacher_link(user)
    return db.query(Class_).filter(
        Class_.id == class_id,
        Class_.id.in_(teacher_class_ids(db, teacher_id)),
    ).first() is not None


def teacher_can_access_student(db: Session, user: User, student_id: int) -> bool:
    if is_parent(user):
        return student_id == require_student_link(user)
    if not is_teacher(user):
        return True
    teacher_id = require_teacher_link(user)
    query = student_scope_filter(db.query(Student.id), db, user)
    return query.filter(Student.id == student_id).first() is not None


def teacher_can_access_lesson(db: Session, user: User, lesson: Lesson) -> bool:
    if is_parent(user):
        student_id = require_student_link(user)
        directly_linked = db.query(LessonStudent.lesson_id).filter(
            LessonStudent.lesson_id == lesson.id,
            LessonStudent.student_id == student_id,
            LessonStudent.deleted_at.is_(None),
        ).first() is not None
        if directly_linked:
            return True
        if lesson.makeup_for_lesson_id is not None:
            return False
        return lesson.class_id in {
            class_id for (class_id,) in parent_class_ids(db, student_id).all()
        }
    if not is_teacher(user):
        return True
    teacher_id = require_teacher_link(user)
    if lesson.teacher_id == teacher_id:
        return True
    return lesson.teacher_id is None and teacher_can_access_class(db, user, lesson.class_id)


def teacher_can_access_teacher(db: Session, user: User, teacher_id: int) -> bool:
    return teacher_scope_filter(db.query(Teacher.id), db, user).filter(
        Teacher.id == teacher_id
    ).first() is not None


def can_include_deleted(user: User) -> bool:
    """Only admins or users with VIEW_TRASH may read soft-deleted records."""
    from .permissions import effective_permissions

    return is_admin(user) or "VIEW_TRASH" in effective_permissions(user)


def ensure_include_deleted_access(user: User, include_deleted: bool) -> None:
    if include_deleted and not can_include_deleted(user):
        raise HTTPException(
            status_code=403,
            detail="Chỉ quản trị viên hoặc người có quyền Xem thùng rác mới được xem bản ghi đã xóa.",
        )


def teacher_can_access_subject(db: Session, user: User, subject_id: int) -> bool:
    if not is_teacher(user) and not is_parent(user):
        return True
    return subject_scope_filter(db.query(Subject.id), db, user).filter(
        Subject.id == subject_id
    ).first() is not None


def ensure_teacher_lesson_access(db: Session, user: User, lesson: Lesson) -> None:
    if not teacher_can_access_lesson(db, user, lesson):
        raise HTTPException(status_code=403, detail="Bạn chỉ được xem dữ liệu các ca do mình phụ trách.")


def ensure_teacher_class_access(db: Session, user: User, class_id: int) -> None:
    if not teacher_can_access_class(db, user, class_id):
        raise HTTPException(status_code=403, detail="Bạn chỉ được xem dữ liệu các lớp liên quan đến mình.")


def ensure_teacher_student_access(db: Session, user: User, student_id: int) -> None:
    if not teacher_can_access_student(db, user, student_id):
        raise HTTPException(status_code=403, detail="Bạn chỉ được xem dữ liệu học sinh liên quan đến mình.")


def ensure_teacher_teacher_access(db: Session, user: User, teacher_id: int) -> None:
    if not teacher_can_access_teacher(db, user, teacher_id):
        raise HTTPException(status_code=403, detail="Bạn chỉ được xem hồ sơ giáo viên của chính mình.")


def ensure_teacher_subject_access(db: Session, user: User, subject_id: int) -> None:
    if not teacher_can_access_subject(db, user, subject_id):
        raise HTTPException(status_code=403, detail="Bạn chỉ được xem môn học liên quan đến mình.")
