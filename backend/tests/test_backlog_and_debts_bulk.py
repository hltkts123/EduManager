"""Tests for notification deep links, attendance backlog batch + undo, and bulk invoice payments."""

from __future__ import annotations

from datetime import time, timedelta
import uuid

from app.models.attendance import Attendance
from app.models.audit import AuditLog
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.utils.time import utc_now, vn_today
from tests.helpers import get_auth_headers


def _seed_backlog_and_debts_fixture(db_session):
    tag = uuid.uuid4().hex[:6]
    today = vn_today()
    older_day = today - timedelta(days=3)
    newer_day = today - timedelta(days=1)

    cls1 = Class_(code=f"BL1_{tag}", name=f"Lớp Tồn 1 {tag}", fee_type="per_session", default_fee=100000, status="active")
    cls2 = Class_(code=f"BL2_{tag}", name=f"Lớp Tồn 2 {tag}", fee_type="per_session", default_fee=120000, status="active")
    st1 = Student(code=f"HS_BL1_{tag}", full_name=f"HS Backlog 1 {tag}", status="active")
    st2 = Student(code=f"HS_BL2_{tag}", full_name=f"HS Backlog 2 {tag}", status="active")
    db_session.add_all([cls1, cls2, st1, st2])
    db_session.flush()

    db_session.add_all([
        StudentClass(student_id=st1.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=st2.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=st1.id, class_id=cls2.id, status="active"),
    ])

    lesson_older = Lesson(
        class_id=cls1.id,
        date=older_day,
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="scheduled",
    )
    lesson_newer = Lesson(
        class_id=cls2.id,
        date=newer_day,
        start_time=time(18, 30),
        end_time=time(20, 0),
        status="scheduled",
    )
    db_session.add_all([lesson_older, lesson_newer])
    db_session.flush()

    # Partially mark lesson_older (st1 is absent; st2 remains unmarked)
    db_session.add(Attendance(lesson_id=lesson_older.id, student_id=st1.id, status="absent"))

    # Overdue invoices (due_date < today)
    inv_overdue_1 = TuitionInvoice(
        student_id=st1.id,
        class_id=cls1.id,
        period=older_day.strftime("%Y-%m"),
        base_amount=300000,
        discount=0,
        surcharge=0,
        total_due=300000,
        total_paid=0,
        remaining=300000,
        due_date=today - timedelta(days=5),
        status="unpaid",
    )
    inv_overdue_2 = TuitionInvoice(
        student_id=st2.id,
        class_id=cls2.id,
        period=newer_day.strftime("%Y-%m"),
        base_amount=400000,
        discount=0,
        surcharge=0,
        total_due=400000,
        total_paid=100000,
        remaining=300000,
        due_date=today - timedelta(days=2),
        status="partial",
    )
    inv_paid = TuitionInvoice(
        student_id=st1.id,
        class_id=cls2.id,
        period=newer_day.strftime("%Y-%m"),
        base_amount=200000,
        discount=0,
        surcharge=0,
        total_due=200000,
        total_paid=200000,
        remaining=0,
        due_date=today - timedelta(days=2),
        status="paid",
    )
    db_session.add_all([inv_overdue_1, inv_overdue_2, inv_paid])
    db_session.flush()
    now = utc_now()
    db_session.add_all([
        TuitionPayment(
            invoice_id=inv_overdue_2.id,
            student_id=st2.id,
            amount=100000,
            method="cash",
            content="Partial payment",
            payment_date=now,
        ),
        TuitionPayment(
            invoice_id=inv_paid.id,
            student_id=st1.id,
            amount=200000,
            method="cash",
            content="Full payment",
            payment_date=now,
        ),
    ])
    db_session.commit()
    return {
        "cls1": cls1,
        "cls2": cls2,
        "st1": st1,
        "st2": st2,
        "lesson_older": lesson_older,
        "lesson_newer": lesson_newer,
        "older_day": older_day,
        "newer_day": newer_day,
        "inv_overdue_1": inv_overdue_1,
        "inv_overdue_2": inv_overdue_2,
        "inv_paid": inv_paid,
    }


def test_notifications_point_to_overdue_and_latest_pending_date(client, db_session):
    headers = get_auth_headers("admin")
    fx = _seed_backlog_and_debts_fixture(db_session)

    res = client.get("/dashboard/notifications", headers=headers)
    assert res.status_code == 200, res.text
    items = res.json()["data"]

    overdue_notifs = [item for item in items if item["title"] == "Học phí quá hạn"]
    att_notifs = [item for item in items if item["title"] == "Chưa hoàn tất điểm danh"]
    assert overdue_notifs, items
    assert att_notifs, items

    assert overdue_notifs[0]["href"] == "/debts?status=overdue"
    assert att_notifs[0]["href"] == f"/attendance?date={fx['newer_day'].isoformat()}"


def test_attendance_backlog_bulk_and_undo(client, db_session):
    headers = get_auth_headers("admin")
    fx = _seed_backlog_and_debts_fixture(db_session)

    # 1. Backlog summary detects both untouched (lesson_newer) and partial (lesson_older)
    res_get = client.get("/attendance/backlog", headers=headers)
    assert res_get.status_code == 200, res_get.text
    backlog = res_get.json()
    assert backlog["total_lessons"] >= 2
    assert fx["newer_day"].isoformat() in [d["date"] for d in backlog["dates"]]
    assert fx["older_day"].isoformat() in [d["date"] for d in backlog["dates"]]

    # 2. Bulk mark present across the seeded range preserves absent st1 and fills st2 + lesson_newer st1
    res_bulk = client.post(
        "/attendance/bulk-backlog",
        json={
            "date_from": fx["older_day"].isoformat(),
            "date_to": fx["newer_day"].isoformat(),
            "action": "mark_present",
        },
        headers=headers,
    )
    assert res_bulk.status_code == 200, res_bulk.text
    body = res_bulk.json()
    assert body["updated_lessons_count"] == 2
    assert body["updated_students_count"] == 2
    assert len(body["undo_snapshots"]) == 2

    st1_older = (
        db_session.query(Attendance)
        .filter(
            Attendance.lesson_id == fx["lesson_older"].id,
            Attendance.student_id == fx["st1"].id,
            Attendance.deleted_at.is_(None),
        )
        .first()
    )
    st2_older = (
        db_session.query(Attendance)
        .filter(
            Attendance.lesson_id == fx["lesson_older"].id,
            Attendance.student_id == fx["st2"].id,
            Attendance.deleted_at.is_(None),
        )
        .first()
    )
    assert st1_older is not None and st1_older.status == "absent"
    assert st2_older is not None and st2_older.status == "present"

    # 3. Undo restores unmarked records back cleanly while leaving st1 absent untouched
    res_undo = client.post(
        "/attendance/bulk-day/undo",
        json={"action": "mark_present", "snapshots": body["undo_snapshots"]},
        headers=headers,
    )
    assert res_undo.status_code == 200, res_undo.text
    assert res_undo.json()["restored_lessons_count"] == 2

    st2_older_after = (
        db_session.query(Attendance)
        .filter(
            Attendance.lesson_id == fx["lesson_older"].id,
            Attendance.student_id == fx["st2"].id,
            Attendance.deleted_at.is_(None),
        )
        .first()
    )
    assert st2_older_after is None

    st1_older_after = (
        db_session.query(Attendance)
        .filter(
            Attendance.lesson_id == fx["lesson_older"].id,
            Attendance.student_id == fx["st1"].id,
            Attendance.deleted_at.is_(None),
        )
        .first()
    )
    assert st1_older_after is not None and st1_older_after.status == "absent"


def test_bulk_invoice_payments_collects_and_skips_paid(client, db_session):
    headers = get_auth_headers("admin")
    fx = _seed_backlog_and_debts_fixture(db_session)

    res = client.post(
        "/tuition/payments/bulk-invoices",
        json={
            "invoice_ids": [fx["inv_overdue_1"].id, fx["inv_overdue_2"].id, fx["inv_paid"].id],
            "method": "transfer",
            "notes": "Thu cong no qua han",
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["paid_invoices_count"] == 2
    assert body["skipped_count"] == 1
    assert body["total_amount"] == 600000.0

    db_session.expire_all()
    inv1 = db_session.get(TuitionInvoice, fx["inv_overdue_1"].id)
    inv2 = db_session.get(TuitionInvoice, fx["inv_overdue_2"].id)
    assert inv1.status == "paid" and float(inv1.remaining) == 0.0
    assert inv2.status == "paid" and float(inv2.remaining) == 0.0

    audit_row = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "tuition.bulk_invoice_payments")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_row is not None
