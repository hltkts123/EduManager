from datetime import date, time

from sqlalchemy import text

from app.models.attendance import Attendance
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.services.tuition_calculator import sync_student_tuition_invoice
from tests.helpers import get_auth_headers


def test_attendance_creates_and_recalculates_per_session_invoice(client, db_session):
    headers = get_auth_headers("admin")
    cls = Class_(code="AUTO_FEE_SESSION", name="Auto Fee Session", default_fee=100000, fee_type="per_session")
    student = Student(code="AUTO_FEE_STUDENT", full_name="Auto Fee Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    lesson_one = Lesson(class_id=cls.id, date=date(2026, 9, 10), start_time=time(8, 0), end_time=time(9, 0), status="completed")
    lesson_two = Lesson(class_id=cls.id, date=date(2026, 9, 17), start_time=time(8, 0), end_time=time(9, 0), status="completed")
    db_session.add_all([lesson_one, lesson_two])
    db_session.commit()

    try:
        first = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson_one.id,
            "records": [{"student_id": student.id, "status": "present"}],
        })
        assert first.status_code == 200

        invoice = db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).one()
        assert float(invoice.total_due) == 100000

        second = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson_two.id,
            "records": [{"student_id": student.id, "status": "late"}],
        })
        assert second.status_code == 200
        db_session.refresh(invoice)
        assert float(invoice.total_due) == 200000

        correction = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson_two.id,
            "records": [{"student_id": student.id, "status": "absent"}],
        })
        assert correction.status_code == 200
        db_session.expire_all()
        invoice = db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).one()
        assert float(invoice.total_due) == 100000

        summary_response = client.get(
            f"/tuition/students/summary?period=2026-09&search={student.code}",
            headers=headers,
        )
        assert summary_response.status_code == 200
        charge_details = summary_response.json()[0]["invoices"][0]["charge_details"]
        assert len(charge_details) == 2
        assert charge_details[0]["attendance_status"] == "present"
        assert charge_details[0]["amount"] == 100000
        assert charge_details[1]["attendance_status"] == "absent"
        assert charge_details[1]["amount"] == 0
    finally:
        db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).delete(synchronize_session=False)
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Attendance).filter(Attendance.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Lesson).filter(Lesson.id.in_([lesson_one.id, lesson_two.id])).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()


def test_monthly_invoice_is_backfilled_when_period_is_opened(client, db_session):
    cls = Class_(code="AUTO_FEE_MONTHLY", name="Auto Fee Monthly", default_fee=900000, fee_type="monthly")
    student = Student(code="AUTO_MONTHLY_STUDENT", full_name="Auto Monthly Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    db_session.commit()

    try:
        sync_response = client.post(
            f"/tuition/periods/sync?period=2026-09&class_id={cls.id}",
            headers=get_auth_headers("admin"),
        )
        assert sync_response.status_code == 200
        assert sync_response.json()["updated"] is True

        response = client.get(
            f"/tuition/invoices?period=2026-09&class_id={cls.id}",
            headers=get_auth_headers("admin"),
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["period"] == "2026-09"
        assert data[0]["total_due"] == 900000
    finally:
        db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).delete(synchronize_session=False)
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()


def test_summary_repairs_duplicate_active_invoices(client, db_session):
    headers = get_auth_headers("admin")
    cls = Class_(code="DUPLICATE_FEE_CLASS", name="Duplicate Fee Class", default_fee=80000, fee_type="per_session")
    student = Student(code="DUPLICATE_FEE_STUDENT", full_name="Duplicate Fee Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    # Simulate legacy data created before the active-invoice unique index.
    db_session.execute(text("DROP INDEX IF EXISTS uq_active_tuition_invoice_student_class_period"))
    db_session.commit()
    first = TuitionInvoice(
        student_id=student.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=80000,
        discount=0,
        surcharge=0,
        total_due=80000,
        total_paid=0,
        remaining=80000,
        status="unpaid",
    )
    duplicate = TuitionInvoice(
        student_id=student.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=80000,
        discount=0,
        surcharge=0,
        total_due=80000,
        total_paid=0,
        remaining=80000,
        status="unpaid",
    )
    db_session.add_all([first, duplicate])
    db_session.commit()

    try:
        sync_response = client.post(
            "/tuition/periods/sync?period=2026-09",
            headers=headers,
        )
        assert sync_response.status_code == 200
        assert sync_response.json()["updated"] is True

        response = client.get(
            f"/tuition/students/summary?period=2026-09&search={student.code}",
            headers=headers,
        )
        assert response.status_code == 200
        summary = response.json()[0]
        assert summary["invoice_count"] == 1
        assert summary["total_due"] == 80000
        assert db_session.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == student.id,
            TuitionInvoice.class_id == cls.id,
            TuitionInvoice.period == "2026-09",
            TuitionInvoice.deleted_at.is_(None),
        ).count() == 1
        assert db_session.query(TuitionInvoice).filter(
            TuitionInvoice.id == duplicate.id,
            TuitionInvoice.deleted_at.isnot(None),
        ).count() == 1
    finally:
        db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).delete(synchronize_session=False)
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()


def test_per_session_unpaid_invoice_soft_deleted_when_attendance_cleared_to_absent(client, db_session):
    headers = get_auth_headers("admin")
    cls = Class_(code="AUTO_DEL_ZERO", name="Auto Delete Zero", default_fee=150000, fee_type="per_session")
    student = Student(code="AUTO_DEL_STU", full_name="Auto Delete Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    lesson = Lesson(class_id=cls.id, date=date(2026, 9, 10), start_time=time(8, 0), end_time=time(9, 0), status="completed")
    db_session.add(lesson)
    db_session.commit()

    try:
        present_res = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson.id,
            "records": [{"student_id": student.id, "status": "present"}],
        })
        assert present_res.status_code == 200, present_res.text

        active_inv = db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).one()
        assert float(active_inv.total_due) == 150000
        original_id = active_inv.id

        absent_res = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson.id,
            "records": [{"student_id": student.id, "status": "absent"}],
        })
        assert absent_res.status_code == 200, absent_res.text
        db_session.expire_all()

        assert db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).count() == 0
        soft_deleted = db_session.query(TuitionInvoice).filter(TuitionInvoice.id == original_id).one()
        assert soft_deleted.deleted_at is not None

        re_present_res = client.post("/attendance/bulk", headers=headers, json={
            "lesson_id": lesson.id,
            "records": [{"student_id": student.id, "status": "present"}],
        })
        assert re_present_res.status_code == 200, re_present_res.text
        db_session.expire_all()

        recreated = db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).one()
        assert float(recreated.total_due) == 150000
    finally:
        db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).delete(synchronize_session=False)
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Attendance).filter(Attendance.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Lesson).filter(Lesson.id == lesson.id).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()


def test_per_session_paid_invoice_clamped_to_paid_amount_when_attendance_cleared(client, db_session):
    headers = get_auth_headers("admin")
    cls = Class_(code="AUTO_CLAMP_ZERO", name="Auto Clamp Zero", default_fee=150000, fee_type="per_session")
    student = Student(code="AUTO_CLAMP_STU", full_name="Auto Clamp Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    lesson_one = Lesson(class_id=cls.id, date=date(2026, 9, 10), start_time=time(8, 0), end_time=time(9, 0), status="completed")
    lesson_two = Lesson(class_id=cls.id, date=date(2026, 9, 17), start_time=time(8, 0), end_time=time(9, 0), status="completed")
    db_session.add_all([lesson_one, lesson_two])
    db_session.commit()

    try:
        for lsn in (lesson_one, lesson_two):
            res = client.post("/attendance/bulk", headers=headers, json={
                "lesson_id": lsn.id,
                "records": [{"student_id": student.id, "status": "present"}],
            })
            assert res.status_code == 200, res.text

        invoice = db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09", deleted_at=None
        ).one()
        assert float(invoice.total_due) == 300000

        pay_res = client.post("/tuition/payments", headers=headers, json={
            "invoice_id": invoice.id,
            "student_id": student.id,
            "amount": 100000,
            "method": "transfer",
        })
        assert pay_res.status_code == 200, pay_res.text
        db_session.expire_all()
        invoice = db_session.query(TuitionInvoice).filter_by(id=invoice.id).one()
        assert float(invoice.total_paid) == 100000
        assert float(invoice.remaining) == 200000
        assert invoice.status == "partial"

        for lsn in (lesson_one, lesson_two):
            clear_res = client.post("/attendance/bulk", headers=headers, json={
                "lesson_id": lsn.id,
                "records": [{"student_id": student.id, "status": "absent"}],
            })
            assert clear_res.status_code == 200, clear_res.text

        db_session.expire_all()
        clamped = db_session.query(TuitionInvoice).filter_by(id=invoice.id).one()
        assert clamped.deleted_at is None
        assert float(clamped.base_amount) == 100000
        assert float(clamped.total_due) == 100000
        assert float(clamped.total_paid) == 100000
        assert float(clamped.remaining) == 0
        assert clamped.status == "paid"
    finally:
        db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).delete(synchronize_session=False)
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Attendance).filter(Attendance.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Lesson).filter(Lesson.id.in_([lesson_one.id, lesson_two.id])).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()


def test_monthly_zero_fee_class_does_not_create_empty_invoice(db_session):
    cls = Class_(code="AUTO_ZERO_MONTHLY", name="Zero Monthly", default_fee=0, fee_type="monthly")
    student = Student(code="AUTO_ZERO_STU", full_name="Zero Monthly Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    db_session.commit()

    try:
        result = sync_student_tuition_invoice(db_session, student.id, cls.id, "2026-09")
        assert result is None
        assert db_session.query(TuitionInvoice).filter_by(
            student_id=student.id, class_id=cls.id, period="2026-09"
        ).count() == 0
    finally:
        db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(StudentClass.student_id == student.id).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == student.id).delete(synchronize_session=False)
        db_session.commit()
