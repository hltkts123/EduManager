from datetime import date, datetime, time

from app.models.attendance import Attendance
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student
from app.models.subject import Subject
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def test_period_data_can_be_archived_and_restored(client, db_session):
    admin_headers = get_auth_headers("admin")

    db_session.query(TuitionPayment).delete()
    db_session.query(TuitionInvoice).delete()

    student = Student(code="HS_PERIOD", full_name="Student Period", status="active")
    cls = Class_(code="C_PERIOD", name="Class Period", status="active")
    subject = Subject(name="Subject Period", status="active")
    db_session.add_all([student, cls, subject])
    db_session.flush()

    lesson = Lesson(
        class_id=cls.id,
        subject_id=subject.id,
        date=date(2026, 10, 5),
        start_time=time(8, 0),
        end_time=time(9, 0),
        status="completed",
    )
    db_session.add(lesson)
    db_session.flush()

    invoice = TuitionInvoice(
        student_id=student.id,
        class_id=cls.id,
        period="2026-10",
        base_amount=500000,
        total_due=500000,
        total_paid=100000,
        remaining=400000,
        status="partial",
    )
    db_session.add(invoice)
    db_session.flush()
    payment = TuitionPayment(
        invoice_id=invoice.id,
        student_id=student.id,
        amount=100000,
        payment_date=utc_now(),
        method="cash",
    )
    attendance = Attendance(lesson_id=lesson.id, student_id=student.id, status="present")
    db_session.add_all([payment, attendance])
    db_session.commit()

    preview = client.post(
        "/tuition/period-data/preview",
        json={"period": "2026-10"},
        headers=admin_headers,
    )
    assert preview.status_code == 200
    assert preview.json()["active"]["tuition"]["count"] == 1
    assert preview.json()["active"]["tuition"]["payments"]["count"] == 1
    assert preview.json()["active"]["attendance"]["count"] == 1

    archived = client.post(
        "/tuition/period-data/archive",
        json={
            "period": "2026-10",
            "include_tuition": True,
            "include_attendance": True,
            "confirm": True,
            "confirmation": "LƯU TRỮ KỲ HỌC",
        },
        headers=admin_headers,
    )
    assert archived.status_code == 200
    assert archived.json()["archived"] == {"invoices": 1, "payments": 1, "attendance": 1}

    db_session.expire_all()
    assert db_session.get(TuitionInvoice, invoice.id).deleted_at is not None
    assert db_session.get(TuitionPayment, payment.id).deleted_at is not None
    assert db_session.get(Attendance, attendance.id).deleted_at is not None

    restored = client.post(
        "/tuition/period-data/restore",
        json={
            "period": "2026-10",
            "include_tuition": True,
            "include_attendance": True,
            "confirm": True,
        },
        headers=admin_headers,
    )
    assert restored.status_code == 200
    assert restored.json()["restored"] == {"invoices": 1, "payments": 1, "attendance": 1}

    db_session.expire_all()
    assert db_session.get(TuitionInvoice, invoice.id).deleted_at is None
    assert db_session.get(TuitionPayment, payment.id).deleted_at is None
    assert db_session.get(Attendance, attendance.id).deleted_at is None
