from datetime import date, datetime, time

from app.middleware.auth import create_access_token
from app.models.lesson import Lesson, LessonStudent
from app.models.tuition import TuitionInvoice, TuitionPayment, TuitionReminder


def admin_headers():
    token = create_access_token({"sub": "admin"})
    return {"Authorization": f"Bearer {token}"}


def add_invoice(db_session, *, due_date=date(2026, 10, 31), amount=1000):
    invoice = TuitionInvoice(
        student_id=1,
        class_id=1,
        period="2026-10",
        base_amount=amount,
        discount=0,
        surcharge=0,
        total_due=amount,
        total_paid=0,
        remaining=amount,
        due_date=due_date,
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def test_payment_receipt_reconciliation_and_idempotent_duplicate_guard(client, db_session):
    invoice = add_invoice(db_session)
    headers = admin_headers()

    created = client.post("/tuition/payments", headers=headers, json={
        "invoice_id": invoice.id,
        "student_id": 1,
        "amount": 400,
        "method": "transfer",
        "content": "TK test",
    })
    assert created.status_code == 200, created.text
    payment = created.json()
    assert payment["receipt_number"].startswith("PT-")
    assert payment["reconciliation_status"] == "manual"

    receipt = client.get(f"/tuition/payments/{payment['id']}/receipt", headers=headers)
    assert receipt.status_code == 200, receipt.text
    assert receipt.json()["receipt_number"] == payment["receipt_number"]
    assert receipt.json()["student"]["code"] == "S001"

    printable = client.get(f"/tuition/payments/{payment['id']}/receipt/html", headers=headers)
    assert printable.status_code == 200, printable.text
    assert printable.headers["content-type"].startswith("text/html")
    assert "BIÊN LAI THU HỌC PHÍ" in printable.text
    assert payment["receipt_number"] in printable.text

    reconciled = client.post("/tuition/payments/reconcile", headers=headers, json={
        "payment_id": payment["id"],
        "external_reference": "BANK-TEST-001",
        "provider": "bank_transfer",
        "confirmed_amount": 400,
    })
    assert reconciled.status_code == 200, reconciled.text
    assert reconciled.json()["reconciliation_status"] == "reconciled"

    duplicate = client.post("/tuition/payments/reconcile", headers=headers, json={
        "payment_id": payment["id"],
        "external_reference": "BANK-TEST-001",
    })
    assert duplicate.status_code == 200, duplicate.text

    ledger = client.get("/tuition/payments/reconciliation", headers=headers)
    assert ledger.status_code == 200
    assert ledger.json()["totals"]["reconciled_count"] == 1


def test_reconciliation_normalizes_external_reference_and_rejects_active_duplicates(client, db_session):
    invoice = add_invoice(db_session, amount=1000)
    headers = admin_headers()
    first = client.post("/tuition/payments", headers=headers, json={
        "invoice_id": invoice.id,
        "student_id": 1,
        "amount": 200,
        "method": "transfer",
    })
    assert first.status_code == 200, first.text

    normalized = client.post("/tuition/payments/reconcile", headers=headers, json={
        "payment_id": first.json()["id"],
        "external_reference": "  BANK-NORMALIZED-001  ",
    })
    assert normalized.status_code == 200, normalized.text
    assert normalized.json()["external_reference"] == "BANK-NORMALIZED-001"

    second = client.post("/tuition/payments", headers=headers, json={
        "invoice_id": invoice.id,
        "student_id": 1,
        "amount": 100,
        "method": "transfer",
    })
    assert second.status_code == 200, second.text
    duplicate = client.post("/tuition/payments/reconcile", headers=headers, json={
        "payment_id": second.json()["id"],
        "external_reference": "BANK-NORMALIZED-001",
    })
    assert duplicate.status_code == 409


def test_online_payment_intent_marks_one_payment_only(client, db_session):
    invoice = add_invoice(db_session, amount=1200)
    headers = admin_headers()
    created = client.post("/tuition/payment-intents", headers=headers, json={
        "invoice_id": invoice.id,
        "amount": 1200,
        "provider": "test_gateway",
    })
    assert created.status_code == 200, created.text
    intent = created.json()
    assert intent["status"] == "pending"
    assert intent["token"]

    detail = client.get(f"/tuition/payment-intents/{intent['token']}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["amount"] == 1200

    paid = client.post(f"/tuition/payment-intents/{intent['token']}/mark-paid", headers=headers, json={
        "external_reference": "GATEWAY-001",
        "confirmed_amount": 1200,
    })
    assert paid.status_code == 200, paid.text
    assert paid.json()["method"] == "online"
    assert paid.json()["reconciliation_status"] == "reconciled"

    retry = client.post(f"/tuition/payment-intents/{intent['token']}/mark-paid", headers=headers, json={
        "external_reference": "GATEWAY-001",
    })
    assert retry.status_code == 200
    assert retry.json()["id"] == paid.json()["id"]
    assert db_session.query(TuitionPayment).filter(TuitionPayment.invoice_id == invoice.id).count() == 1


def test_tuition_reminders_start_on_day_20_and_are_idempotent(client, db_session):
    add_invoice(db_session)
    headers = admin_headers()
    before = client.post("/tuition/reminders/preview?as_of=2026-10-19", headers=headers)
    assert before.status_code == 200
    assert before.json()["items"] == []

    preview = client.post("/tuition/reminders/preview?as_of=2026-10-20", headers=headers)
    assert preview.status_code == 200
    assert len(preview.json()["items"]) == 1

    generated = client.post(
        "/tuition/reminders/generate?as_of=2026-10-20&channels=in_app,email,sms,zalo",
        headers=headers,
    )
    assert generated.status_code == 200, generated.text
    assert generated.json()["created"] == 4
    assert generated.json()["skipped"] == 3

    repeated = client.post(
        "/tuition/reminders/generate?as_of=2026-10-20&channels=in_app,email,sms,zalo",
        headers=headers,
    )
    assert repeated.status_code == 200
    assert repeated.json()["created"] == 0
    assert repeated.json()["existing"] == 4
    assert db_session.query(TuitionReminder).count() == 4


def test_advanced_conflict_scan_is_advisory_and_checks_resources(client, db_session):
    db_session.add(Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 12),
        start_time=time(9, 0),
        end_time=time(10, 0),
        location="Phòng A",
        status="scheduled",
    ))
    db_session.commit()
    headers = admin_headers()
    result = client.get(
        "/lessons/conflicts?date=2026-10-12&start_time=09:30&end_time=10:30&teacher_id=1&class_id=1&location=phòng%20a",
        headers=headers,
    )
    assert result.status_code == 200, result.text
    assert result.json()["total"] == 1
    assert set(result.json()["conflicts"][0]["conflict_types"]) == {"class", "teacher", "location"}

    consecutive = client.get(
        "/lessons/conflicts?date=2026-10-12&start_time=10:00&end_time=11:00&teacher_id=1&class_id=1&location=Phòng%20A",
        headers=headers,
    )
    assert consecutive.status_code == 200
    assert consecutive.json()["total"] == 0


def test_conflict_scan_detects_overlapping_student_roster(client, db_session):
    lesson = Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 12),
        start_time=time(9, 0),
        end_time=time(10, 0),
        status="scheduled",
    )
    db_session.add(lesson)
    db_session.commit()
    db_session.add(LessonStudent(lesson_id=lesson.id, student_id=1))
    db_session.commit()

    result = client.get(
        "/lessons/conflicts?date=2026-10-12&start_time=09:30&end_time=10:30&student_ids=1",
        headers=admin_headers(),
    )
    assert result.status_code == 200, result.text
    assert result.json()["total"] == 1
    assert result.json()["conflicts"][0]["conflict_types"] == ["student"]
