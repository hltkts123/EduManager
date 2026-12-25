import pytest
from sqlalchemy import create_engine, func, text
from sqlalchemy.orm import sessionmaker, Session
from datetime import datetime, time
import os

from app.database import Base
from app.models.student import Student, StudentClass
from app.models.class_ import Class_, ClassTeacher
from app.models.teacher import Teacher
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance

engine = create_engine("sqlite:///:memory:")
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def setup_module(module):
    Base.metadata.create_all(bind=engine)
    # This module simulates cleanup of rows from a legacy database that did
    # not yet have the production UNIQUE indexes. Keep those indexes disabled
    # only on this isolated in-memory engine; production schema tests verify
    # that duplicates are rejected.
    with engine.begin() as connection:
        for index_name in ("uq_student_class", "uq_lesson_student", "uq_class_teacher"):
            connection.exec_driver_sql(f"DROP INDEX IF EXISTS {index_name}")

def teardown_module(module):
    Base.metadata.drop_all(bind=engine)

@pytest.fixture
def db():
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        for table in reversed(Base.metadata.sorted_tables):
            session.execute(table.delete())
        session.commit()
        session.close()

# -------------------------------------------------------------------------
# CLEANUP SIMULATION LOGIC
# -------------------------------------------------------------------------

class AmbiguousDuplicateError(Exception):
    pass

def cleanup_duplicates(db: Session):
    _cleanup_student_class(db)
    _cleanup_lesson_student(db)
    _cleanup_class_teacher(db)
    db.commit()

def _cleanup_student_class(db: Session):
    duplicates = db.query(
        StudentClass.class_id,
        StudentClass.student_id,
        func.count(StudentClass.id).label('cnt')
    ).group_by(
        StudentClass.class_id,
        StudentClass.student_id
    ).having(func.count(StudentClass.id) > 1).all()

    for row in duplicates:
        records = db.query(StudentClass).filter(
            StudentClass.class_id == row.class_id,
            StudentClass.student_id == row.student_id
        ).all()

        first = records[0]
        for rec in records[1:]:
            if (rec.status != first.status or
                rec.joined_at != first.joined_at or
                rec.left_at != first.left_at or
                rec.deleted_at != first.deleted_at):
                raise AmbiguousDuplicateError(f"Ambiguous StudentClass duplicates found for class {row.class_id}, student {row.student_id}")

        # If they are exactly equivalent, collapse safely
        sorted_records = sorted(records, key=lambda x: x.id, reverse=True)
        duplicates_to_remove = sorted_records[1:]
        
        for dup in duplicates_to_remove:
            db.delete(dup)

def _cleanup_lesson_student(db: Session):
    duplicates = db.query(
        LessonStudent.lesson_id,
        LessonStudent.student_id,
        func.count(LessonStudent.id).label('cnt')
    ).group_by(
        LessonStudent.lesson_id,
        LessonStudent.student_id
    ).having(func.count(LessonStudent.id) > 1).all()

    for row in duplicates:
        records = db.query(LessonStudent).filter(
            LessonStudent.lesson_id == row.lesson_id,
            LessonStudent.student_id == row.student_id
        ).all()

        def sort_key(ls):
            is_not_deleted = 1 if ls.deleted_at is None else 0
            return (is_not_deleted, ls.id)
            
        sorted_records = sorted(records, key=sort_key, reverse=True)
        for dup in sorted_records[1:]:
            db.delete(dup)

def _cleanup_class_teacher(db: Session):
    duplicates = db.query(
        ClassTeacher.class_id,
        ClassTeacher.teacher_id,
        func.count(ClassTeacher.id).label('cnt')
    ).group_by(
        ClassTeacher.class_id,
        ClassTeacher.teacher_id
    ).having(func.count(ClassTeacher.id) > 1).all()

    for row in duplicates:
        records = db.query(ClassTeacher).filter(
            ClassTeacher.class_id == row.class_id,
            ClassTeacher.teacher_id == row.teacher_id
        ).all()

        def sort_key(ct):
            is_not_deleted = 1 if ct.deleted_at is None else 0
            return (is_not_deleted, ct.id)
            
        sorted_records = sorted(records, key=sort_key, reverse=True)
        for dup in sorted_records[1:]:
            db.delete(dup)

# -------------------------------------------------------------------------
# TESTS
# -------------------------------------------------------------------------

def test_lesson_student_exact_duplicate_collapses(db: Session):
    s1 = Student(code="S03", full_name="Student 3")
    c1 = Class_(code="C03", name="Class 3")
    l1 = Lesson(class_id=1, date=datetime.now().date(), start_time=time(10, 0), end_time=time(11, 0))
    db.add_all([s1, c1, l1])
    db.commit()
    
    ls1 = LessonStudent(student_id=s1.id, lesson_id=l1.id, deleted_at=None)
    ls2 = LessonStudent(student_id=s1.id, lesson_id=l1.id, deleted_at=None)
    db.add_all([ls1, ls2])
    db.commit()
    
    cleanup_duplicates(db)
    
    remaining = db.query(LessonStudent).all()
    assert len(remaining) == 1
    assert remaining[0].id == ls2.id

def test_class_teacher_exact_duplicate_collapses(db: Session):
    t1 = Teacher(code="T01", full_name="Teacher 1")
    c1 = Class_(code="C04", name="Class 4")
    db.add_all([t1, c1])
    db.commit()
    
    ct1 = ClassTeacher(class_id=c1.id, teacher_id=t1.id)
    ct2 = ClassTeacher(class_id=c1.id, teacher_id=t1.id)
    db.add_all([ct1, ct2])
    db.commit()
    
    cleanup_duplicates(db)
    
    remaining = db.query(ClassTeacher).all()
    assert len(remaining) == 1
    assert remaining[0].id == ct2.id

def test_student_class_equivalent_duplicate_collapses_safely(db: Session):
    s1 = Student(code="S02", full_name="Student 2")
    c1 = Class_(code="C02", name="Class 2")
    db.add_all([s1, c1])
    db.commit()
    
    sc1 = StudentClass(student_id=s1.id, class_id=c1.id, status="active", joined_at=None)
    sc2 = StudentClass(student_id=s1.id, class_id=c1.id, status="active", joined_at=None)
    db.add_all([sc1, sc2])
    db.commit()
    
    cleanup_duplicates(db)
    
    remaining = db.query(StudentClass).all()
    assert len(remaining) == 1
    assert remaining[0].id == sc2.id

def test_student_class_conflicting_duplicate_refuses_cleanup(db: Session):
    s1 = Student(code="S01", full_name="Student 1")
    c1 = Class_(code="C01", name="Class 1")
    db.add_all([s1, c1])
    db.commit()

    now = datetime.now()
    
    # Conflicting: one withdrawn, one active
    sc1 = StudentClass(student_id=s1.id, class_id=c1.id, status="withdrawn", deleted_at=now)
    sc2 = StudentClass(student_id=s1.id, class_id=c1.id, status="active", deleted_at=None)
    db.add_all([sc1, sc2])
    db.commit()

    assert db.query(StudentClass).count() == 2

    # Should raise and not perform cleanup
    with pytest.raises(AmbiguousDuplicateError):
        cleanup_duplicates(db)
        
    db.rollback()

    # Original rows must be completely untouched
    remaining = db.query(StudentClass).all()
    assert len(remaining) == 2
    assert {r.status for r in remaining} == {"active", "withdrawn"}

def test_post_safe_cleanup_integrity_and_duplicate_count(db: Session):
    # Setup safe duplicates
    s1 = Student(code="S05", full_name="Student 5")
    c1 = Class_(code="C05", name="Class 5")
    db.add_all([s1, c1])
    db.commit()
    
    sc1 = StudentClass(student_id=s1.id, class_id=c1.id, status="active")
    sc2 = StudentClass(student_id=s1.id, class_id=c1.id, status="active")
    db.add_all([sc1, sc2])
    db.commit()
    
    cleanup_duplicates(db)
    
    # Verify post-cleanup state
    assert db.query(StudentClass).count() == 1
    
    # Check duplicate count = 0
    dups = db.query(StudentClass.class_id, StudentClass.student_id).group_by(StudentClass.class_id, StudentClass.student_id).having(func.count(StudentClass.id) > 1).count()
    assert dups == 0
    
    # PRAGMA integrity_check and foreign_key_check
    fk_check = db.execute(text("PRAGMA foreign_key_check")).fetchall()
    assert len(fk_check) == 0, f"FK violations: {fk_check}"
    
    integrity = db.execute(text("PRAGMA integrity_check")).fetchone()[0]
    assert integrity.lower() == "ok"
