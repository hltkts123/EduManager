from datetime import date, time

from app.routes.dashboard import _collection_reminder_payload
from app.models.tuition import TuitionInvoice, TuitionReminder
from app.models.lesson import Lesson
from tests.helpers import get_auth_headers


def test_collection_reminder_starts_on_day_20_and_uses_month_end():
    before = _collection_reminder_payload(date(2026, 10, 19), 3, 250000)
    assert before["active"] is False
    assert before["due_date"] == "2026-10-31"

    active = _collection_reminder_payload(date(2026, 10, 20), 3, 250000)
    assert active["active"] is True
    assert active["period"] == "2026-10"
    assert active["start_day"] == 20
    assert active["outstanding_students"] == 3
    assert active["outstanding_amount"] == 250000


def test_dashboard_alerts_exposes_collection_reminder_for_current_period(client, db_session):
    today = date.today()
    period = today.strftime("%Y-%m")
    invoice = TuitionInvoice(
        student_id=1,
        class_id=1,
        period=period,
        base_amount=125000,
        total_due=125000,
        total_paid=0,
        remaining=125000,
        due_date=date(today.year, today.month, 1),
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.commit()

    response = client.get("/dashboard/alerts", headers=get_auth_headers("admin"))
    assert response.status_code == 200, response.text
    reminder = response.json()["collection_reminder"]
    assert reminder["period"] == period
    assert reminder["due_date"].startswith(period)
    assert reminder["outstanding_students"] == 1
    assert reminder["outstanding_amount"] == 125000
    assert reminder["active"] is (today.day >= 20)


def test_dashboard_alerts_reports_upcoming_lessons_without_teacher(client, db_session):
    upcoming = Lesson(
        class_id=1,
        date=date.today(),
        start_time=time(20, 0),
        end_time=time(21, 30),
        status="scheduled",
        teacher_id=None,
    )
    db_session.add(upcoming)
    db_session.commit()

    response = client.get("/dashboard/alerts", headers=get_auth_headers("admin"))
    assert response.status_code == 200, response.text
    alerts = response.json()["unassigned_lessons"]
    assert any(item["id"] == upcoming.id for item in alerts)


def test_dashboard_notifications_is_read_only_for_tuition_reminder_queue(client, db_session):
    today = date.today()
    period = today.strftime("%Y-%m")
    db_session.add(TuitionInvoice(
        student_id=1,
        class_id=1,
        period=period,
        base_amount=125000,
        total_due=125000,
        total_paid=0,
        remaining=125000,
        due_date=date(today.year, today.month, 1),
        status="unpaid",
    ))
    db_session.commit()

    response = client.get("/dashboard/notifications", headers=get_auth_headers("admin"))

    assert response.status_code == 200, response.text
    assert db_session.query(TuitionReminder).count() == 0
