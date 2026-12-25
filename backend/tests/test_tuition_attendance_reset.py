import pytest
from datetime import datetime, date, time
from unittest.mock import patch

from app.models.student import Student
from app.models.teacher import Teacher
from app.models.class_ import Class_
from app.models.subject import Subject
from app.models.lesson import Lesson
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment, TuitionPaymentIntent, TuitionReminder
from app.models.audit import AuditLog
from tests.helpers import get_auth_headers
from app.utils.time import utc_now


def test_reset_data_auth_and_permissions(client, db_session):
    """Reset data preview and execute require admin role; others are rejected with 401/403."""
    # 1. 401 unauthenticated
    res = client.get("/tuition/reset-data/preview")
    assert res.status_code == 401

    res = client.post("/tuition/reset-data/preview")
    assert res.status_code == 401

    res = client.post("/tuition/reset-data/execute", json={"confirm": True})
    assert res.status_code == 401

    # 2. 403 non-admin roles
    for role in ["teacher_test", "accountant_test", "staff_test"]:
        headers = get_auth_headers(role)
        res = client.get("/tuition/reset-data/preview", headers=headers)
        assert res.status_code == 403, f"Role {role} should be forbidden from preview"

        res = client.post("/tuition/reset-data/preview", headers=headers)
        assert res.status_code == 403, f"Role {role} should be forbidden from preview"

        res = client.post("/tuition/reset-data/execute", json={"confirm": True}, headers=headers)
        assert res.status_code == 403, f"Role {role} should be forbidden from execute"

    # 3. 200 for admin
    admin_headers = get_auth_headers("admin")
    res = client.get("/tuition/reset-data/preview", headers=admin_headers)
    assert res.status_code == 200


def test_reset_data_preview_accurate_counts_and_stats(client, db_session):
    """Preview endpoint accurately calculates counts and total amounts for payments, invoices, and attendance breakdown."""
    admin_headers = get_auth_headers("admin")

    # Clean existing rows first
    db_session.query(TuitionPayment).delete()
    db_session.query(TuitionInvoice).delete()
    db_session.query(Attendance).delete()

    # Create students, class, lesson
    s1 = Student(code="HS_R1", full_name="Student Reset 1", status="active")
    s2 = Student(code="HS_R2", full_name="Student Reset 2", status="active")
    c1 = Class_(code="C_R1", name="Class Reset 1", status="active")
    sub1 = Subject(name="Subject Reset 1", status="active")
    db_session.add_all([s1, s2, c1, sub1])
    db_session.flush()

    les1 = Lesson(class_id=c1.id, subject_id=sub1.id, date=date(2026, 9, 10), start_time=time(8, 0), end_time=time(9, 30), status="completed")
    les2 = Lesson(class_id=c1.id, subject_id=sub1.id, date=date(2026, 9, 11), start_time=time(8, 0), end_time=time(9, 30), status="completed")
    les3 = Lesson(class_id=c1.id, subject_id=sub1.id, date=date(2026, 9, 12), start_time=time(8, 0), end_time=time(9, 30), status="completed")
    db_session.add_all([les1, les2, les3])
    db_session.flush()

    # Create 2 invoices
    inv1 = TuitionInvoice(
        student_id=s1.id,
        class_id=c1.id,
        period="2026-09",
        base_amount=2000000,
        total_due=2000000,
        total_paid=1000000,
        remaining=1000000,
        status="partial"
    )
    inv2 = TuitionInvoice(
        student_id=s2.id,
        class_id=c1.id,
        period="2026-09",
        base_amount=1500000,
        total_due=1500000,
        total_paid=500000,
        remaining=1000000,
        status="partial"
    )
    db_session.add_all([inv1, inv2])
    db_session.flush()

    # Create 2 payments
    p1 = TuitionPayment(
        invoice_id=inv1.id,
        student_id=s1.id,
        amount=1000000,
        payment_date=utc_now(),
        method="transfer"
    )
    p2 = TuitionPayment(
        invoice_id=inv2.id,
        student_id=s2.id,
        amount=500000,
        payment_date=utc_now(),
        method="cash"
    )
    db_session.add_all([p1, p2])

    # Create attendance records with varied statuses (unique per lesson + student)
    att1 = Attendance(lesson_id=les1.id, student_id=s1.id, status="present")
    att2 = Attendance(lesson_id=les1.id, student_id=s2.id, status="absent")
    att3 = Attendance(lesson_id=les2.id, student_id=s1.id, status="excused")
    att4 = Attendance(lesson_id=les2.id, student_id=s2.id, status="late")
    att5 = Attendance(lesson_id=les3.id, student_id=s1.id, status="makeup")
    db_session.add_all([att1, att2, att3, att4, att5])

    db_session.commit()

    # Call preview
    res = client.get("/tuition/reset-data/preview", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()

    assert data["payments_count"] == 2
    assert data["total_paid_amount"] == 1500000.0
    assert data["invoices_count"] == 2
    assert data["total_due_amount"] == 3500000.0
    assert data["total_remaining_amount"] == 2000000.0
    assert data["attendance_count"] == 5
    assert data["attendance_by_status"]["present"] == 1
    assert data["attendance_by_status"]["absent"] == 1
    assert data["attendance_by_status"]["excused"] == 1
    assert data["attendance_by_status"]["late"] == 1
    assert data["attendance_by_status"]["makeup"] == 1


def test_reset_data_no_confirmation_does_not_delete(client, db_session):
    """When user chooses No (or confirm=False or omitted), no data is deleted and 400 is returned."""
    admin_headers = get_auth_headers("admin")

    s = Student(code="HS_NO_CONF", full_name="Student No Confirm", status="active")
    c = Class_(code="C_NO_CONF", name="Class No Confirm", status="active")
    db_session.add_all([s, c])
    db_session.flush()

    inv = TuitionInvoice(
        student_id=s.id,
        class_id=c.id,
        period="2026-09",
        base_amount=1000000,
        total_due=1000000,
        total_paid=0,
        remaining=1000000,
        status="unpaid"
    )
    db_session.add(inv)
    db_session.commit()

    # 1. No payload body
    res = client.post("/tuition/reset-data/execute", headers=admin_headers)
    assert res.status_code == 400
    assert "confirm=true" in res.json()["detail"]

    # 2. confirm: False
    res = client.post("/tuition/reset-data/execute", json={"confirm": False}, headers=admin_headers)
    assert res.status_code == 400
    assert "confirm=true" in res.json()["detail"]

    # 3. Verify data remains intact
    assert db_session.query(TuitionInvoice).filter_by(id=inv.id).first() is not None


def test_reset_data_yes_confirmation_safely_resets_and_preserves_core_entities(client, db_session):
    """When user chooses Yes (confirm=True), payments, invoices, and attendance are deleted; core operational data is preserved."""
    admin_headers = get_auth_headers("admin")

    # Clean existing
    db_session.query(TuitionPayment).delete()
    db_session.query(TuitionInvoice).delete()
    db_session.query(Attendance).delete()

    s = Student(code="HS_CORE", full_name="Core Student", status="active")
    t = Teacher(code="GV_CORE", full_name="Core Teacher", status="active")
    sub = Subject(name="Core Subject", status="active")
    c = Class_(code="C_CORE", name="Core Class", status="active")
    db_session.add_all([s, t, sub, c])
    db_session.flush()

    les = Lesson(class_id=c.id, teacher_id=t.id, subject_id=sub.id, date=date(2026, 9, 12), start_time=time(9, 0), end_time=time(10, 30), status="completed")
    db_session.add(les)
    db_session.flush()

    inv = TuitionInvoice(student_id=s.id, class_id=c.id, period="2026-09", base_amount=1200000, total_due=1200000, total_paid=1200000, remaining=0, status="paid")
    db_session.add(inv)
    db_session.flush()

    pay = TuitionPayment(invoice_id=inv.id, student_id=s.id, amount=1200000, payment_date=utc_now(), method="transfer")
    att = Attendance(lesson_id=les.id, student_id=s.id, status="present")
    db_session.add_all([pay, att])
    db_session.commit()

    # Pre-check counts
    assert db_session.query(TuitionPayment).count() >= 1
    assert db_session.query(TuitionInvoice).count() >= 1
    assert db_session.query(Attendance).count() >= 1

    # Execute reset with confirm=True
    res = client.post("/tuition/reset-data/execute", json={"confirm": True}, headers=admin_headers)
    assert res.status_code == 200
    res_data = res.json()
    assert res_data["ok"] is True
    assert res_data["deleted_payments"]["count"] >= 1
    assert res_data["deleted_invoices"]["count"] >= 1
    assert res_data["deleted_attendance"]["count"] >= 1

    # Verify tables are completely wiped for tuition & attendance
    assert db_session.query(TuitionPayment).count() == 0
    assert db_session.query(TuitionInvoice).count() == 0
    assert db_session.query(Attendance).count() == 0

    # Verify core operational records remain 100% intact!
    assert db_session.query(Student).filter_by(id=s.id).first() is not None
    assert db_session.query(Teacher).filter_by(id=t.id).first() is not None
    assert db_session.query(Subject).filter_by(id=sub.id).first() is not None
    assert db_session.query(Class_).filter_by(id=c.id).first() is not None
    assert db_session.query(Lesson).filter_by(id=les.id).first() is not None

    # Verify audit log was created
    audit = db_session.query(AuditLog).filter_by(action="admin.reset_tuition_attendance").order_by(AuditLog.id.desc()).first()
    assert audit is not None
    assert audit.username == "admin"
    assert "Reset dữ liệu học phí và điểm danh" in audit.summary


def test_reset_data_subsequent_api_calls_return_empty(client, db_session):
    """After reset, debts, payments, and invoices API endpoints return empty data gracefully."""
    admin_headers = get_auth_headers("admin")

    # Invoices list is empty
    res_inv = client.get("/tuition/invoices", headers=admin_headers)
    assert res_inv.status_code == 200
    assert res_inv.json() == []

    # Payments list is empty
    res_pay = client.get("/tuition/payments", headers=admin_headers)
    assert res_pay.status_code == 200
    assert res_pay.json() == []

    # Debts list is empty
    res_debt = client.get("/tuition/debts", headers=admin_headers)
    assert res_debt.status_code == 200
    assert res_debt.json() == []


def test_reset_data_transaction_rollback_on_error(client, db_session):
    """If an unhandled database error occurs during execution, the transaction is completely rolled back."""
    admin_headers = get_auth_headers("admin")

    s = Student(code="HS_RB", full_name="Student Rollback", status="active")
    c = Class_(code="C_RB", name="Class Rollback", status="active")
    db_session.add_all([s, c])
    db_session.flush()

    inv = TuitionInvoice(student_id=s.id, class_id=c.id, period="2026-09", base_amount=800000, total_due=800000, total_paid=0, remaining=800000, status="unpaid")
    db_session.add(inv)
    db_session.commit()

    inv_id = inv.id

    # Mock delete on Attendance to raise an Exception
    with patch("sqlalchemy.orm.query.Query.delete", side_effect=Exception("Simulated DB crash during delete")):
        res = client.post("/tuition/reset-data/execute", json={"confirm": True}, headers=admin_headers)
        assert res.status_code == 500
        assert "Lỗi khi xóa dữ liệu học phí và điểm danh" in res.json()["detail"]

    # Verify rollback preserved data
    db_session.expire_all()
    preserved_inv = db_session.query(TuitionInvoice).filter_by(id=inv_id).first()
    assert preserved_inv is not None


def test_reset_data_deletes_payment_intents_and_reminders_without_fk_error(client, db_session):
    """Reset must delete payment intents and reminders before payments and invoices."""
    admin_headers = get_auth_headers("admin")

    s = Student(code="HS_RST_FK", full_name="Student Reset FK", status="active")
    c = Class_(code="C_RST_FK", name="Class Reset FK", status="active")
    db_session.add_all([s, c])
    db_session.flush()

    les = Lesson(
        class_id=c.id,
        date=date(2026, 9, 15),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="completed",
    )
    inv = TuitionInvoice(
        student_id=s.id,
        class_id=c.id,
        period="2026-09",
        base_amount=500000,
        total_due=500000,
        total_paid=500000,
        remaining=0,
        status="paid",
    )
    db_session.add_all([les, inv])
    db_session.flush()

    pay = TuitionPayment(
        invoice_id=inv.id,
        student_id=s.id,
        amount=500000,
        payment_date=utc_now(),
        method="transfer",
    )
    db_session.add(pay)
    db_session.flush()

    intent = TuitionPaymentIntent(
        invoice_id=inv.id,
        student_id=s.id,
        amount=500000,
        token="INTENT_RST_01",
        status="paid",
        payment_id=pay.id,
    )
    reminder = TuitionReminder(
        invoice_id=inv.id,
        student_id=s.id,
        reminder_type="due_soon",
        channel="in_app",
        scheduled_for=date(2026, 9, 25),
        subject="Nhắc học phí",
        message="Vui lòng đóng học phí",
        dedupe_key="RST_REM_01",
    )
    att = Attendance(lesson_id=les.id, student_id=s.id, status="present")
    db_session.add_all([intent, reminder, att])
    db_session.commit()

    res = client.post("/tuition/reset-data/execute", json={"confirm": True}, headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["ok"] is True

    db_session.expire_all()
    assert db_session.query(TuitionPaymentIntent).count() == 0
    assert db_session.query(TuitionReminder).count() == 0
    assert db_session.query(TuitionPayment).count() == 0
    assert db_session.query(TuitionInvoice).count() == 0
    assert db_session.query(Attendance).count() == 0
    assert db_session.query(Student).filter_by(id=s.id).first() is not None
    assert db_session.query(Class_).filter_by(id=c.id).first() is not None
    assert db_session.query(Lesson).filter_by(id=les.id).first() is not None
