import pytest
from sqlalchemy.exc import IntegrityError
from app.models.lesson import Lesson, LessonStudent
from app.models.student import Student, StudentClass
from app.models.class_ import Class_, ClassTeacher
from app.models.teacher import Teacher
from datetime import date, time

def test_db_rejects_duplicate_lesson_student_insertion(db_session):
    """
    Relationship rows are unique at the database level.
    """
    # 1. Setup minimal lesson and student
    st = Student(code="AUDIT_LS_01", full_name="Audit Student LS")
    db_session.add(st)
    db_session.flush()

    cls = Class_(code="AUDIT_CLS_LS", name="Audit Class LS", status="active")
    db_session.add(cls)
    db_session.flush()

    les = Lesson(
        class_id=cls.id,
        date=date(2026, 10, 1),
        start_time=time(9, 0),
        end_time=time(10, 30),
        status="scheduled"
    )
    db_session.add(les)
    db_session.flush()

    # 2. Persist the first row, then verify the duplicate is rejected.
    ls1 = LessonStudent(lesson_id=les.id, student_id=st.id)
    ls2 = LessonStudent(lesson_id=les.id, student_id=st.id)
    db_session.add(ls1)
    db_session.commit()
    db_session.add(ls2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # 3. Verify only the original row remains.
    rows = db_session.query(LessonStudent).filter(
        LessonStudent.lesson_id == les.id,
        LessonStudent.student_id == st.id
    ).all()
    assert len(rows) == 1

def test_db_rejects_duplicate_student_class_insertion(db_session):
    """
    Student memberships are unique at the database level.
    """
    st = Student(code="AUDIT_SC_01", full_name="Audit Student SC")
    db_session.add(st)
    db_session.flush()

    cls = Class_(code="AUDIT_CLS_SC", name="Audit Class SC", status="active")
    db_session.add(cls)
    db_session.flush()

    # Insert two identical StudentClass rows
    sc1 = StudentClass(class_id=cls.id, student_id=st.id, status="active")
    sc2 = StudentClass(class_id=cls.id, student_id=st.id, status="active")
    db_session.add(sc1)
    db_session.commit()
    db_session.add(sc2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    rows = db_session.query(StudentClass).filter(
        StudentClass.class_id == cls.id,
        StudentClass.student_id == st.id
    ).all()
    assert len(rows) == 1

def test_db_rejects_duplicate_class_teacher_insertion(db_session):
    """
    Class-teacher memberships are unique at the database level.
    """
    tch = Teacher(code="AUDIT_TCH_01", full_name="Audit Teacher")
    db_session.add(tch)
    db_session.flush()

    cls = Class_(code="AUDIT_CLS_TCH", name="Audit Class TCH", status="active")
    db_session.add(cls)
    db_session.flush()

    # Insert two identical ClassTeacher rows
    ct1 = ClassTeacher(class_id=cls.id, teacher_id=tch.id)
    ct2 = ClassTeacher(class_id=cls.id, teacher_id=tch.id)
    db_session.add(ct1)
    db_session.commit()
    db_session.add(ct2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    rows = db_session.query(ClassTeacher).filter(
        ClassTeacher.class_id == cls.id,
        ClassTeacher.teacher_id == tch.id
    ).all()
    assert len(rows) == 1
