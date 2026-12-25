import pytest
from datetime import datetime, timedelta, time, timezone
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher, TeacherSubject, TeacherGrade
from app.models.class_ import Class_, ClassGrade, ClassSubject, ClassTeacher
from app.models.subject import Subject
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.models.audit import AuditLog
from tests.helpers import get_auth_headers
from app.utils.time import utc_now


def test_cleanup_auth(client, db_session):
    """Cleanup preview and execute require admin authentication."""
    # 401 unauthenticated
    res = client.get("/trash/cleanup/preview")
    assert res.status_code == 401

    res = client.post("/trash/cleanup/preview")
    assert res.status_code == 401

    res = client.post("/trash/cleanup/execute")
    assert res.status_code == 401

    # 403 non-admin
    teacher_headers = get_auth_headers("teacher_test")
    res = client.get("/trash/cleanup/preview", headers=teacher_headers)
    assert res.status_code == 403

    res = client.post("/trash/cleanup/preview", headers=teacher_headers)
    assert res.status_code == 403

    res = client.post("/trash/cleanup/execute", headers=teacher_headers)
    assert res.status_code == 403


def test_cleanup_preview_retention_days_filter(client, db_session):
    """Only items soft-deleted beyond retention days (30 days) are scanned."""
    admin_headers = get_auth_headers("admin")
    now = utc_now()

    # 1 item deleted 40 days ago
    s_old = Student(full_name="Old Student", code="HS_OLD_RET", status="active", deleted_at=now - timedelta(days=40))
    # 1 item deleted 5 days ago
    s_recent = Student(full_name="Recent Student", code="HS_REC_RET", status="active", deleted_at=now - timedelta(days=5))
    # 1 active item (deleted_at is None)
    s_act = Student(full_name="Active Student", code="HS_ACT_RET", status="active", deleted_at=None)

    db_session.add_all([s_old, s_recent, s_act])
    db_session.commit()

    res = client.get("/trash/cleanup/preview?days=30", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["retention_days"] == 30
    assert data["total_scanned"] >= 1

    scanned_ids = [item["id"] for item in data["eligible_items"] + data["rejected_items"] if item["module"] == "students"]
    assert s_old.id in scanned_ids
    assert s_recent.id not in scanned_ids
    assert s_act.id not in scanned_ids


def test_cleanup_preview_identifies_eligible_and_rejected(client, db_session):
    """Preview accurately classifies items as eligible (no constraints) vs rejected (with constraints)."""
    admin_headers = get_auth_headers("admin")
    old_date = utc_now() - timedelta(days=35)

    # 1. Eligible student (no attendance, invoices, classes)
    s_eligible = Student(full_name="Eligible Student", code="HS_ELG", status="active", deleted_at=old_date)

    # 2. Constrained student (has attendance)
    s_constrained = Student(full_name="Constrained Student", code="HS_CST", status="active", deleted_at=old_date)
    db_session.add_all([s_eligible, s_constrained])
    db_session.flush()

    # Create the referenced lesson explicitly; relying on a hard-coded lesson
    # id makes this test pass or fail depending on the order of the suite.
    constraint_lesson = Lesson(
        class_id=1,
        date=(utc_now() - timedelta(days=35)).date(),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="completed",
    )
    db_session.add(constraint_lesson)
    db_session.flush()

    att = Attendance(
        lesson_id=constraint_lesson.id,
        student_id=s_constrained.id,
        status="present",
    )
    db_session.add(att)

    # 3. Eligible class (no lessons, series, invoices, students)
    c_eligible = Class_(code="C_ELG", name="Class Eligible", status="active", deleted_at=old_date)

    # 4. Constrained class (has lesson series)
    c_constrained = Class_(code="C_CST", name="Class Constrained", status="active", deleted_at=old_date)
    db_session.add_all([c_eligible, c_constrained])
    db_session.flush()

    series = LessonSeries(
        class_id=c_constrained.id,
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="active"
    )
    db_session.add(series)
    db_session.commit()

    res = client.post("/trash/cleanup/preview?days=30", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()

    eligible_student_ids = [i["id"] for i in data["eligible_items"] if i["module"] == "students"]
    rejected_student_ids = [i["id"] for i in data["rejected_items"] if i["module"] == "students"]

    assert s_eligible.id in eligible_student_ids
    assert s_constrained.id in rejected_student_ids

    # Verify rejection reason for student
    cst_reason = next(i["reason"] for i in data["rejected_items"] if i["module"] == "students" and i["id"] == s_constrained.id)
    assert "điểm danh" in cst_reason

    # Verify class
    eligible_class_ids = [i["id"] for i in data["eligible_items"] if i["module"] == "classes"]
    rejected_class_ids = [i["id"] for i in data["rejected_items"] if i["module"] == "classes"]

    assert c_eligible.id in eligible_class_ids
    assert c_constrained.id in rejected_class_ids

    # Verify rejection reason for class
    cls_reason = next(i["reason"] for i in data["rejected_items"] if i["module"] == "classes" and i["id"] == c_constrained.id)
    assert "chuỗi lịch lặp" in cls_reason


def test_cleanup_execute_safely_deletes_eligible_and_preserves_constrained(client, db_session):
    """Execute permanently deletes eligible records > 30 days while preserving constrained, recent, and active records."""
    admin_headers = get_auth_headers("admin")
    old_date = utc_now() - timedelta(days=40)
    recent_date = utc_now() - timedelta(days=2)

    # 1. Eligible student > 30 days
    s_del = Student(full_name="Del Student", code="HS_DEL_40", status="active", deleted_at=old_date)
    # 2. Constrained student > 30 days (has invoice)
    s_keep_cst = Student(full_name="Keep Constrained Student", code="HS_KEEP_40", status="active", deleted_at=old_date)
    # 3. Eligible student < 30 days (recent)
    s_keep_rec = Student(full_name="Keep Recent Student", code="HS_KEEP_2", status="active", deleted_at=recent_date)

    db_session.add_all([s_del, s_keep_cst, s_keep_rec])
    db_session.flush()

    inv = TuitionInvoice(student_id=s_keep_cst.id, class_id=1, period="2026-09", base_amount=1000, total_due=1000, total_paid=0, remaining=1000, status="unpaid")
    db_session.add(inv)
    db_session.commit()

    # Execute cleanup
    res = client.post("/trash/cleanup/execute?days=30", headers=admin_headers)
    assert res.status_code == 200
    res_data = res.json()

    assert res_data["ok"] is True
    deleted_ids = [i["id"] for i in res_data["deleted_items"] if i["module"] == "students"]
    rejected_ids = [i["id"] for i in res_data["rejected_items"] if i["module"] == "students"]

    assert s_del.id in deleted_ids
    assert s_keep_cst.id in rejected_ids

    # Verify DB state: s_del is deleted
    assert db_session.query(Student).filter_by(id=s_del.id).first() is None
    # Constrained student is preserved
    assert db_session.query(Student).filter_by(id=s_keep_cst.id).first() is not None
    # Recent student is preserved
    assert db_session.query(Student).filter_by(id=s_keep_rec.id).first() is not None

    # Verify audit log was recorded
    audit = db_session.query(AuditLog).filter_by(action="trash.retention_cleanup").order_by(AuditLog.id.desc()).first()
    assert audit is not None
    assert "Dọn dẹp Thùng rác an toàn" in audit.summary


def test_cleanup_empty_when_no_old_records(client, db_session):
    """When no records exceed retention period, cleanup returns 0 deleted and 0 rejected gracefully."""
    admin_headers = get_auth_headers("admin")
    # Clean up child records first to satisfy foreign key constraints
    for model in [Attendance, TuitionPayment, TuitionInvoice, LessonSeries, LessonStudent, StudentClass, ClassTeacher, ClassSubject, TeacherSubject, TeacherGrade, Lesson]:
        db_session.query(model).delete(synchronize_session=False)
    for model in [Student, Teacher, Class_, Subject]:
        db_session.query(model).filter(model.deleted_at.isnot(None)).delete(synchronize_session=False)
    db_session.commit()

    res = client.post("/trash/cleanup/execute", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["retention_days"] == 30
    assert data["deleted_count"] == 0
    assert data["rejected_count"] == 0
    assert "Không có bản ghi nào trong thùng rác" in data["message"]


def test_cleanup_enforces_30_day_retention_limit(client, db_session):
    """Verify that days cannot be altered from 30 (days=1, 7, 60 or body are rejected with 400)."""
    admin_headers = get_auth_headers("admin")

    # 1. No days parameter -> defaults to 30 days
    res = client.get("/trash/cleanup/preview", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["retention_days"] == 30

    res = client.post("/trash/cleanup/preview", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["retention_days"] == 30

    res = client.post("/trash/cleanup/execute", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["retention_days"] == 30

    # 2. days=30 -> explicitly allowed
    res = client.get("/trash/cleanup/preview?days=30", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["retention_days"] == 30

    res = client.post("/trash/cleanup/execute?days=30", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["retention_days"] == 30

    # 3. days=1 -> rejected
    res = client.get("/trash/cleanup/preview?days=1", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/preview?days=1", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/execute?days=1", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    # 4. days=7 -> rejected
    res = client.get("/trash/cleanup/preview?days=7", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/preview?days=7", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/execute?days=7", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    # 5. days=60 -> rejected
    res = client.get("/trash/cleanup/preview?days=60", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/preview?days=60", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    res = client.post("/trash/cleanup/execute?days=60", headers=admin_headers)
    assert res.status_code == 400
    assert "cố định ở 30 ngày" in res.json()["detail"]

    # 6. JSON body with days != 30 -> rejected
    for invalid_val in [1, 7, 60]:
        res = client.post("/trash/cleanup/preview", json={"days": invalid_val}, headers=admin_headers)
        assert res.status_code == 400
        assert "cố định ở 30 ngày" in res.json()["detail"]

        res = client.post("/trash/cleanup/execute", json={"days": invalid_val}, headers=admin_headers)
        assert res.status_code == 400
        assert "cố định ở 30 ngày" in res.json()["detail"]

        res = client.post("/trash/cleanup", json={"days": invalid_val}, headers=admin_headers)
        assert res.status_code == 400
        assert "cố định ở 30 ngày" in res.json()["detail"]
