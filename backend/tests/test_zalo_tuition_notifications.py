from datetime import date

from app.models.student import Student
from app.models.tuition import TuitionInvoice, TuitionReminder
from tests.helpers import get_auth_headers


def test_zalo_status_is_safe_and_disabled_by_default(client):
    response = client.get("/tuition/zalo/status", headers=get_auth_headers("admin"))
    assert response.status_code == 200
    body = response.json()
    assert body["configured"] is False
    assert "access_token" not in body
    assert "secret" not in body


def test_zalo_reminder_dry_run_requires_consent_and_never_calls_provider(client, db_session):
    student = db_session.query(Student).filter(Student.id == 1).one()
    student.parent_name = "Nguyễn Văn A"
    student.parent_phone = "0901234567"
    student.parent_consent_status = "granted"
    student.parent_preferred_channel = "zalo"
    invoice = TuitionInvoice(
        student_id=student.id,
        class_id=1,
        period="2026-10",
        base_amount=1000,
        discount=0,
        surcharge=0,
        total_due=1000,
        total_paid=0,
        remaining=1000,
        due_date=date(2026, 10, 31),
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.commit()

    headers = get_auth_headers("admin")
    generated = client.post(
        "/tuition/reminders/generate?as_of=2026-10-20&channels=zalo",
        headers=headers,
    )
    assert generated.status_code == 200, generated.text
    assert generated.json()["created"] == 1

    reminder = db_session.query(TuitionReminder).filter(TuitionReminder.channel == "zalo").one()
    preview = client.post(
        f"/tuition/reminders/{reminder.id}/send",
        headers=headers,
        json={"dry_run": True},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["status"] == "preview"
    assert preview.json()["template_data"]["remaining"] == "1,000 đ"
    assert reminder.status == "queued"

    blocked = client.post(
        f"/tuition/reminders/{reminder.id}/send",
        headers=headers,
        json={"dry_run": False},
    )
    assert blocked.status_code == 409, blocked.text
    db_session.refresh(reminder)
    assert reminder.status == "blocked"
    assert "Zalo" in (reminder.error or "")


def test_zalo_reminder_dry_run_rejects_unknown_consent(client, db_session):
    student = db_session.query(Student).filter(Student.id == 1).one()
    student.parent_phone = "0901234567"
    student.parent_consent_status = "unknown"
    invoice = TuitionInvoice(
        student_id=student.id,
        class_id=1,
        period="2026-10",
        base_amount=500,
        discount=0,
        surcharge=0,
        total_due=500,
        total_paid=0,
        remaining=500,
        due_date=date(2026, 10, 31),
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.commit()
    headers = get_auth_headers("admin")
    client.post("/tuition/reminders/generate?as_of=2026-10-20&channels=zalo", headers=headers)
    reminder = db_session.query(TuitionReminder).filter(TuitionReminder.channel == "zalo").one()

    response = client.post(
        f"/tuition/reminders/{reminder.id}/send",
        headers=headers,
        json={"dry_run": True},
    )
    assert response.status_code == 409
    assert "đồng ý" in response.json()["detail"]
