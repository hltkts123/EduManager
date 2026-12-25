"""Tests for upgraded attendance routes: bulk-day batch + undo, paid-period RBAC, and AuditLog."""

from __future__ import annotations

from datetime import time, timedelta
import uuid

from app.middleware.auth import create_access_token, get_password_hash
from app.models.attendance import Attendance
from app.models.audit import AuditLog
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.utils.time import vn_today
from tests.helpers import get_auth_headers


def _seed_attendance_upgrade_fixture(db_session):
    tag = uuid.uuid4().hex[:6]
    today = vn_today()
    cls = Class_(code=f"ATT_{tag}", name=f"Lớp ĐD {tag}", fee_type="per_session", default_fee=100000, status="active")
    st1 = Student(code=f"HS_A_{tag}", full_name=f"Học Sinh Một {tag}", status="active")
    st2 = Student(code=f"HS_B_{tag}", full_name=f"Học Sinh Hai {tag}", status="active")
    db_session.add_all([cls, st1, st2])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=st1.id, class_id=cls.id, status="active"),
        StudentClass(student_id=st2.id, class_id=cls.id, status="active"),
    ])

    lesson1 = Lesson(
        class_id=cls.id, date=today, start_time=time(17, 0), end_time=time(18, 30),
        status="scheduled", homework_assigned=False,
    )
    lesson2 = Lesson(
        class_id=cls.id, date=today, start_time=time(18, 45), end_time=time(20, 15),
        status="scheduled", homework_assigned=False,
    )
    db_session.add_all([lesson1, lesson2])
    db_session.commit()
    return cls, st1, st2, lesson1, lesson2, today


def test_bulk_day_mark_present_assign_homework_and_undo(client, db_session):
    headers = get_auth_headers("admin")
    cls, st1, st2, lesson1, lesson2, today = _seed_attendance_upgrade_fixture(db_session)

    # In lesson1: mark st1 absent (must be preserved by mark_present)
    db_session.add(Attendance(lesson_id=lesson1.id, student_id=st1.id, status="absent"))
    # In lesson2: mark BOTH st1 & st2 absent -> 100% absent (assign_homework must skip lesson2)
    db_session.add(Attendance(lesson_id=lesson2.id, student_id=st1.id, status="absent"))
    db_session.add(Attendance(lesson_id=lesson2.id, student_id=st2.id, status="excused"))
    db_session.commit()

    # 1. bulk-day mark_present fills only unmarked st2 in lesson1
    res_mark = client.post(
        "/attendance/bulk-day",
        json={"date": today.isoformat(), "action": "mark_present"},
        headers=headers,
    )
    assert res_mark.status_code == 200
    body_mark = res_mark.json()
    assert body_mark["updated_lessons_count"] == 1
    assert body_mark["updated_students_count"] == 1
    assert len(body_mark["undo_snapshots"]) == 1

    att_st1 = db_session.query(Attendance).filter(
        Attendance.lesson_id == lesson1.id, Attendance.student_id == st1.id, Attendance.deleted_at.is_(None)
    ).first()
    att_st2 = db_session.query(Attendance).filter(
        Attendance.lesson_id == lesson1.id, Attendance.student_id == st2.id, Attendance.deleted_at.is_(None)
    ).first()
    assert att_st1.status == "absent"
    assert att_st2.status == "present"

    # 2. Undo mark_present -> st2 goes back to unmarked (deleted), st1 stays absent
    res_undo_mark = client.post(
        "/attendance/bulk-day/undo",
        json={"action": "mark_present", "snapshots": body_mark["undo_snapshots"]},
        headers=headers,
    )
    assert res_undo_mark.status_code == 200
    assert res_undo_mark.json()["restored_lessons_count"] == 1
    att_st2_after = db_session.query(Attendance).filter(
        Attendance.lesson_id == lesson1.id, Attendance.student_id == st2.id, Attendance.deleted_at.is_(None)
    ).first()
    assert att_st2_after is None

    # Now make lesson1 have st1 present so lesson1 is eligible for assign_homework while lesson2 stays 100% absent
    att_st1.status = "present"
    db_session.commit()

    res_hw = client.post(
        "/attendance/bulk-day",
        json={"date": today.isoformat(), "action": "assign_homework"},
        headers=headers,
    )
    assert res_hw.status_code == 200
    body_hw = res_hw.json()
    assert body_hw["updated_lessons_count"] == 1  # lesson2 skipped because 100% absent!
    db_session.refresh(lesson1)
    db_session.refresh(lesson2)
    assert lesson1.homework_assigned is True
    assert lesson2.homework_assigned is False

    # Undo homework
    res_undo_hw = client.post(
        "/attendance/bulk-day/undo",
        json={"action": "assign_homework", "snapshots": body_hw["undo_snapshots"]},
        headers=headers,
    )
    assert res_undo_hw.status_code == 200
    db_session.refresh(lesson1)
    assert lesson1.homework_assigned is False


def test_paid_period_attendance_lock_rbac_and_audit_logs(client, db_session):
    admin_headers = get_auth_headers("admin")
    cls, st1, st2, lesson1, _, today = _seed_attendance_upgrade_fixture(db_session)
    period = today.strftime("%Y-%m")

    tag = uuid.uuid4().hex[:6]
    staff_user = User(
        username=f"att_staff_{tag}",
        email=f"att_staff_{tag}@test.com",
        full_name="Staff Attendance",
        role="staff",
        is_active=True,
        password_hash=get_password_hash("Password123!"),
    )
    db_session.add(staff_user)
    db_session.flush()
    staff_token = create_access_token({"sub": staff_user.username, "role": staff_user.role, "uid": staff_user.id})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    # Seed paid tuition invoice in the same class & period
    inv = TuitionInvoice(
        student_id=st1.id,
        class_id=cls.id,
        period=period,
        base_amount=100000,
        discount=0,
        surcharge=0,
        total_due=100000,
        total_paid=100000,
        remaining=0,
        status="paid",
    )
    db_session.add(inv)
    db_session.commit()

    # Check lock-status for staff vs admin
    staff_lock = client.get(f"/attendance/lesson/{lesson1.id}/lock-status", headers=staff_headers)
    assert staff_lock.status_code == 200
    assert staff_lock.json()["has_paid_invoices"] is True
    assert staff_lock.json()["can_edit"] is False

    admin_lock = client.get(f"/attendance/lesson/{lesson1.id}/lock-status", headers=admin_headers)
    assert admin_lock.status_code == 200
    assert admin_lock.json()["has_paid_invoices"] is True
    assert admin_lock.json()["can_edit"] is True

    # Staff editing attendance in a paid period must be blocked (403)
    staff_save = client.post(
        "/attendance/bulk",
        json={"lesson_id": lesson1.id, "records": [{"student_id": st1.id, "status": "present"}]},
        headers=staff_headers,
    )
    assert staff_save.status_code == 403

    # Admin editing attendance in a paid period succeeds and records AuditLog
    admin_save = client.post(
        "/attendance/bulk",
        json={"lesson_id": lesson1.id, "records": [{"student_id": st1.id, "status": "present"}]},
        headers=admin_headers,
    )
    assert admin_save.status_code == 200

    audit_row = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "attendance.bulk_save", AuditLog.entity_id == lesson1.id)
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_row is not None
    assert "paid_period_override" in (audit_row.metadata_json or "")
