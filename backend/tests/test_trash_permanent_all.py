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


def test_permanent_all_auth(client, db_session):
    """Must require authentication and admin role."""
    # Unauthenticated
    res = client.post("/trash/permanent-all/students")
    assert res.status_code == 401

    # Non-admin (teacher)
    teacher_headers = get_auth_headers("teacher_test")
    res = client.post(
        "/trash/permanent-all/students",
        headers=teacher_headers,
    )
    assert res.status_code == 403
    assert "không có quyền" in res.json()["detail"].lower()


def test_permanent_all_invalid_module(client, db_session):
    """Invalid module returns 400."""
    admin_headers = get_auth_headers("admin")
    res = client.post("/trash/permanent-all/invalid_module", headers=admin_headers)
    assert res.status_code == 400
    assert "Phân hệ không hợp lệ" in res.json()["detail"]


def test_permanent_all_empty(client, db_session):
    """Empty trash returns ok with deleted_count: 0."""
    admin_headers = get_auth_headers("admin")
    db_session.query(Student).filter(Student.deleted_at.isnot(None)).delete()
    db_session.commit()
    res = client.post("/trash/permanent-all/students", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["deleted_count"] == 0
    assert "Không có" in data["message"]


def test_permanent_all_ignores_active_records(client, db_session):
    """Active records (deleted_at is None) must NEVER be touched."""
    admin_headers = get_auth_headers("admin")
    # Ensure active student exists
    s_active = Student(full_name="Active Student Never Delete", code="HS_ACT_ALL", status="active", deleted_at=None)
    db_session.add(s_active)
    db_session.commit()
    db_session.refresh(s_active)

    res = client.post("/trash/permanent-all/students", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 0

    # Verify student is still in DB
    found = db_session.query(Student).filter(Student.id == s_active.id).first()
    assert found is not None


def test_permanent_all_deletes_clean_and_cascades(client, db_session):
    """Clean soft-deleted records of that specific module are deleted completely."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # 2 clean soft-deleted teachers
    t1 = Teacher(full_name="Soft Teacher 1", code="GV_DEL_1", status="active", deleted_at=now)
    t2 = Teacher(full_name="Soft Teacher 2", code="GV_DEL_2", status="active", deleted_at=now)
    db_session.add_all([t1, t2])
    db_session.commit()
    db_session.refresh(t1)
    db_session.refresh(t2)

    # Teacher associations
    ts = TeacherSubject(teacher_id=t1.id, subject_id=1)
    tg = TeacherGrade(teacher_id=t1.id, grade=10)
    db_session.add_all([ts, tg])
    db_session.commit()

    # Also add a soft-deleted student to verify other modules are NOT touched
    s_other = Student(full_name="Other Module Student", code="HS_OTHER", status="active", deleted_at=now)
    db_session.add(s_other)
    db_session.commit()
    db_session.refresh(s_other)

    res = client.post("/trash/permanent-all/teachers", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["deleted_count"] == 2
    assert set(data["deleted_ids"]) == {t1.id, t2.id}
    assert data["rejected_count"] == 0

    # Verify teachers deleted
    assert db_session.query(Teacher).filter(Teacher.id.in_([t1.id, t2.id])).count() == 0
    assert db_session.query(TeacherSubject).filter(TeacherSubject.teacher_id == t1.id).count() == 0
    assert db_session.query(TeacherGrade).filter(TeacherGrade.teacher_id == t1.id).count() == 0

    # Verify student in other module is NOT deleted
    assert db_session.query(Student).filter(Student.id == s_other.id).first() is not None

    # Verify audit log
    audit = db_session.query(AuditLog).filter(AuditLog.action == "trash.permanent_all").order_by(AuditLog.id.desc()).first()
    assert audit is not None
    assert audit.entity_type == "teachers"


def test_permanent_all_partial_and_constraints(client, db_session):
    """Items with protected history are rejected with reasons, clean items deleted."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # 1 clean student, 1 student with attendance history
    s_clean = Student(full_name="Clean Stu All", code="HS_CLN_ALL", status="active", deleted_at=now)
    s_blocked = Student(full_name="Blocked Stu All", code="HS_BLK_ALL", status="active", deleted_at=now)
    db_session.add_all([s_clean, s_blocked])
    db_session.commit()
    db_session.refresh(s_clean)
    db_session.refresh(s_blocked)

    lesson = Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 1),
        start_time=time(9, 0),
        end_time=time(10, 30),
    )
    db_session.add(lesson)
    db_session.commit()
    db_session.refresh(lesson)

    att = Attendance(lesson_id=lesson.id, student_id=s_blocked.id, status="present")
    db_session.add(att)
    db_session.commit()

    res = client.post("/trash/permanent-all/students", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["deleted_count"] >= 1
    assert s_clean.id in data["deleted_ids"]
    assert s_blocked.id not in data["deleted_ids"]

    rejected_ids = [r["id"] for r in data["rejected_items"]]
    assert s_blocked.id in rejected_ids

    # Find reason for blocked student
    blocked_item = next(r for r in data["rejected_items"] if r["id"] == s_blocked.id)
    assert "điểm danh" in blocked_item["reason"]

    # Verify DB state
    assert db_session.query(Student).filter(Student.id == s_clean.id).first() is None
    assert db_session.query(Student).filter(Student.id == s_blocked.id).first() is not None
