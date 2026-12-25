from datetime import date

from app.models.lesson import Lesson, LessonSeries
from app.routes.lessons import _compute_recurring_dates
from tests.helpers import get_auth_headers


def test_open_ended_weekly_recurrence_uses_a_bounded_materialization_horizon():
    dates = _compute_recurring_dates(
        start_date=date(2026, 1, 1),
        recurrence_type="weekly",
        repeat_interval=1,
        repeat_days=[0],  # Sunday in the public recurrence format
        end_type="never",
        end_date=None,
        end_count=None,
    )

    # A weekly rule should not materialize ten years (about 522 rows) just
    # because it has no business end date.
    assert len(dates) < 150
    assert dates[-1] >= date.today()


def test_setting_only_an_end_date_removes_future_materialized_occurrences(
    client, db_session
):
    auth_headers = get_auth_headers("admin")
    response = client.post(
        "/lessons/",
        headers=auth_headers,
        json={
            "class_id": 1,
            "date": "2026-10-11",
            "start_time": "08:00",
            "end_time": "09:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_days": [0],
            # Deliberately omit end_type: this reproduces the old client
            # payload that caused an end date to be ignored.
            "repeat_until": None,
        },
    )
    assert response.status_code == 200, response.text
    series_id = response.json()["series_id"]

    before = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).all()
    assert any(lesson.date > date(2026, 12, 31) for lesson in before)

    anchor = min(before, key=lambda lesson: lesson.date)
    updated = client.put(
        f"/lessons/{anchor.id}",
        headers=auth_headers,
        json={
            "update_scope": "all_series",
            "repeat_until": "2026-12-31",
            "repeat_days": [0],
        },
    )
    assert updated.status_code == 200, updated.text

    active = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).all()
    assert active
    assert all(lesson.date <= date(2026, 12, 31) for lesson in active)

    series = db_session.query(LessonSeries).filter(LessonSeries.id == anchor.lesson_series_id).one()
    assert series.end_type == "until_date"
    assert series.end_date == date(2026, 12, 31)
