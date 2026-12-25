import pytest
from datetime import datetime, date, time, timezone
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher, TeacherSubject, TeacherGrade
from app.models.class_ import Class_, ClassGrade, ClassSubject, ClassTeacher
from app.models.subject import Subject
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.audit import AuditLog
from tests.helpers import get_auth_headers


def test_bulk_permanent_delete_auth(client, db_session):
    """Must require authentication and admin role."""
    # Unauthenticated
    res = client.post("/trash/permanent-bulk/students", json=[999])
    assert res.status_code == 401

    # Non-admin (teacher)
    teacher_headers = get_auth_headers("teacher_test")
    res = client.post(
        "/trash/permanent-bulk/students",
        headers=teacher_headers,
        json=[999],
    )
    assert res.status_code == 403
    assert "không có quyền" in res.json()["detail"].lower()


def test_bulk_permanent_delete_validation(client, db_session):
    """Empty list or invalid module must return 400."""
    admin_headers = get_auth_headers("admin")

    # Empty payload array
    res = client.post("/trash/permanent-bulk/students", headers=admin_headers, json=[])
    assert res.status_code == 400
    assert "Danh sách ID" in res.json()["detail"]

    # Empty payload dict
    res = client.post("/trash/permanent-bulk/students", headers=admin_headers, json={"ids": []})
    assert res.status_code == 400

    # Invalid module
    res = client.post("/trash/permanent-bulk/invalid_mod", headers=admin_headers, json=[1, 2])
    assert res.status_code == 400
    assert "Phân hệ không hợp lệ" in res.json()["detail"]


def test_bulk_permanent_delete_rejects_active_records(client, db_session):
    """Active records (deleted_at is None) must NOT be permanently deleted."""
    admin_headers = get_auth_headers("admin")

    # Create active student
    active_student = Student(full_name="Active Stu", code="HS_ACT_01", status="active", deleted_at=None)
    db_session.add(active_student)
    db_session.commit()
    db_session.refresh(active_student)
    stu_id = active_student.id

    res = client.post("/trash/permanent-bulk/students", headers=admin_headers, json=[stu_id])
    assert res.status_code == 200
    data = res.json()
    assert data["deleted_count"] == 0
    assert data["rejected_count"] == 1
    assert data["rejected_items"][0]["id"] == stu_id
    assert "chưa xóa mềm" in data["rejected_items"][0]["reason"]

    # Verify student is still in DB
    found = db_session.query(Student).filter(Student.id == stu_id).first()
    assert found is not None


def test_bulk_permanent_delete_students_success(client, db_session):
    """Soft-deleted students without blocking history are permanently deleted."""
    admin_headers = get_auth_headers("admin")

    now = datetime.now(timezone.utc)
    s1 = Student(full_name="Trash Stu 1", code="HS_TR1", status="active", deleted_at=now)
    s2 = Student(full_name="Trash Stu 2", code="HS_TR2", status="active", deleted_at=now)
    db_session.add_all([s1, s2])
    db_session.commit()
    db_session.refresh(s1)
    db_session.refresh(s2)

    # Bulk delete with duplicate ID in list
    res = client.post("/trash/permanent-bulk/students", headers=admin_headers, json=[s1.id, s2.id, s1.id])
    assert res.status_code == 200
    data = res.json()
    assert data["deleted_count"] == 2
    assert set(data["deleted_ids"]) == {s1.id, s2.id}
    assert data["rejected_count"] == 0

    # Verify deleted from DB
    assert db_session.query(Student).filter(Student.id.in_([s1.id, s2.id])).count() == 0

    # Verify audit log
    audit = db_session.query(AuditLog).filter(AuditLog.action == "trash.bulk_permanent_delete").order_by(AuditLog.id.desc()).first()
    assert audit is not None
    assert audit.entity_type == "students"


def test_bulk_permanent_delete_partial_and_constraints(client, db_session):
    """Item with attendance history is rejected while clean item is deleted."""
    admin_headers = get_auth_headers("admin")

    now = datetime.now(timezone.utc)
    # s_clean can be deleted
    s_clean = Student(full_name="Clean Stu", code="HS_CLN", status="active", deleted_at=now)
    # s_blocked has attendance
    s_blocked = Student(full_name="Blocked Stu", code="HS_BLK", status="active", deleted_at=now)
    db_session.add_all([s_clean, s_blocked])
    db_session.commit()
    db_session.refresh(s_clean)
    db_session.refresh(s_blocked)

    # Attach attendance to s_blocked
    lesson = Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 1),
        start_time=time(8, 0),
        end_time=time(9, 30)
    )
    db_session.add(lesson)
    db_session.commit()
    db_session.refresh(lesson)

    att = Attendance(lesson_id=lesson.id, student_id=s_blocked.id, status="present")
    db_session.add(att)
    db_session.commit()

    # Call bulk permanent delete with payload dict format
    res = client.post(
        "/trash/permanent-bulk/students",
        headers=admin_headers,
        json={"ids": [s_clean.id, s_blocked.id]},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["deleted_count"] == 1
    assert data["deleted_ids"] == [s_clean.id]
    assert data["rejected_count"] == 1
    assert data["rejected_items"][0]["id"] == s_blocked.id
    assert "điểm danh" in data["rejected_items"][0]["reason"]

    # Verify DB state
    assert db_session.query(Student).filter(Student.id == s_clean.id).first() is None
    assert db_session.query(Student).filter(Student.id == s_blocked.id).first() is not None


def test_bulk_permanent_delete_classes_and_teachers(client, db_session):
    """Test bulk deletion for classes and teachers."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # Teachers
    t1 = Teacher(full_name="Teacher Tr 1", code="GV_TR1", status="active", deleted_at=now)
    t2 = Teacher(full_name="Teacher Tr 2", code="GV_TR2", status="active", deleted_at=now)
    db_session.add_all([t1, t2])
    db_session.commit()
    db_session.refresh(t1)
    db_session.refresh(t2)

    # Add association to t1
    ts = TeacherSubject(teacher_id=t1.id, subject_id=1)
    tg = TeacherGrade(teacher_id=t1.id, grade=10)
    db_session.add_all([ts, tg])
    db_session.commit()

    # Bulk delete teachers
    res = client.post("/trash/permanent-bulk/teachers", headers=admin_headers, json=[t1.id, t2.id])
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 2
    assert db_session.query(Teacher).filter(Teacher.id.in_([t1.id, t2.id])).count() == 0
    assert db_session.query(TeacherSubject).filter(TeacherSubject.teacher_id == t1.id).count() == 0
    assert db_session.query(TeacherGrade).filter(TeacherGrade.teacher_id == t1.id).count() == 0

    # Classes
    c1 = Class_(name="Class Tr 1", code="LH_TR1", status="active", default_fee=1000, deleted_at=now)
    db_session.add(c1)
    db_session.commit()
    db_session.refresh(c1)

    cg = ClassGrade(class_id=c1.id, grade=11)
    db_session.add(cg)
    db_session.commit()

    res = client.post("/trash/permanent-bulk/classes", headers=admin_headers, json=[c1.id])
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 1
    assert db_session.query(Class_).filter(Class_.id == c1.id).first() is None
    assert db_session.query(ClassGrade).filter(ClassGrade.class_id == c1.id).count() == 0


def test_bulk_permanent_delete_lessons_and_subjects(client, db_session):
    """Test bulk deletion for lessons and subjects."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # Subject
    sub = Subject(name="Trash Subject", deleted_at=now)
    db_session.add(sub)
    db_session.commit()
    db_session.refresh(sub)

    res = client.post("/trash/permanent-bulk/subjects", headers=admin_headers, json=[sub.id])
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 1
    assert db_session.query(Subject).filter(Subject.id == sub.id).first() is None

    # Lesson
    les = Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 2),
        start_time=time(10, 0),
        end_time=time(11, 30),
        deleted_at=now
    )
    db_session.add(les)
    db_session.commit()
    db_session.refresh(les)

    ls = LessonStudent(lesson_id=les.id, student_id=1)
    db_session.add(ls)
    db_session.commit()

    res = client.post("/trash/permanent-bulk/lessons", headers=admin_headers, json=[les.id])
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 1
    assert db_session.query(Lesson).filter(Lesson.id == les.id).first() is None
    assert db_session.query(LessonStudent).filter(LessonStudent.lesson_id == les.id).count() == 0
