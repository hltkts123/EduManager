from datetime import date, time

from app.models.class_ import Class_
from app.models.lesson import Lesson
from tests.helpers import get_auth_headers


def test_dashboard_uses_calendar_months_and_hides_cancelled_roomless_sessions(client, db_session):
    headers = get_auth_headers("admin")
    cls = Class_(
        code="DASHBOARD_INTEGRITY_CLASS",
        name="Dashboard Integrity Class",
        status="active",
        default_fee=100000,
    )
    db_session.add(cls)
    db_session.flush()
    db_session.add_all([
        Lesson(
            class_id=cls.id,
            date=date.today(),
            start_time=time(8, 0),
            end_time=time(9, 0),
            status="cancelled",
        ),
        Lesson(
            class_id=cls.id,
            date=date.today(),
            start_time=time(9, 0),
            end_time=time(10, 0),
            status="scheduled",
        ),
    ])
    db_session.commit()

    try:
        sessions = client.get("/dashboard/today-sessions", headers=headers)
        assert sessions.status_code == 200, sessions.text
        matching = [item for item in sessions.json() if item["class_id"] == cls.id]
        assert len(matching) == 1
        assert matching[0]["location"] == ""

        stats = client.get("/dashboard/stats", headers=headers)
        assert stats.status_code == 200, stats.text
        chart = stats.json()["revenue_chart"]
        assert len(chart) == 6
        assert len({item["period"] for item in chart}) == 6
    finally:
        db_session.query(Lesson).filter(Lesson.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.commit()
