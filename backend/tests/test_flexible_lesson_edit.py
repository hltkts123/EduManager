import pytest
from datetime import date, time
from app.models.lesson import Lesson, LessonSeries
from app.models.attendance import Attendance

@pytest.fixture
def auth_headers(db_session):
    from app.middleware.auth import create_access_token
    token = create_access_token(data={"sub": "admin"})
    return {"Authorization": f"Bearer {token}"}

def setup_test_series(client, auth_headers, repeat_days=[1, 4], end_type="count", end_count=6, start_date="2026-10-12", class_id=1, teacher_id=1):
    data = {
        "class_id": class_id,
        "teacher_id": teacher_id,
        "date": start_date, # Monday
        "start_time": "18:00",
        "end_time": "19:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": repeat_days,
        "end_type": end_type,
        "end_count": end_count
    }
    resp = client.post("/lessons/", json=data, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    return resp.json()["series_id"]


def test_bulk_time_update_validates_and_persists(client, auth_headers, db_session):
    lessons = [
        Lesson(class_id=1, date=date(2026, 10, 20), start_time=time(8, 0), end_time=time(9, 0)),
        Lesson(class_id=1, date=date(2026, 10, 21), start_time=time(8, 0), end_time=time(9, 0)),
    ]
    db_session.add_all(lessons)
    db_session.commit()

    invalid = client.patch("/lessons/bulk", json={
        "lesson_ids": [lesson.id for lesson in lessons],
        "changes": {"start_time": "10:00", "end_time": "09:00"},
    }, headers=auth_headers)
    assert invalid.status_code == 400
    assert "Giờ kết thúc" in invalid.json()["detail"]

    valid = client.patch("/lessons/bulk", json={
        "lesson_ids": [lesson.id for lesson in lessons],
        "changes": {"start_time": "10:00", "end_time": "11:30"},
    }, headers=auth_headers)
    assert valid.status_code == 200

    db_session.expire_all()
    updated = db_session.query(Lesson).filter(Lesson.id.in_([lesson.id for lesson in lessons])).all()
    assert {(item.start_time, item.end_time) for item in updated} == {
        (time(10, 0), time(11, 30)),
    }

def test_scope_preview_add_and_remove_weekdays(client, auth_headers, db_session):
    series_id = setup_test_series(client, auth_headers, [1, 4], "count", 6)
    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    first_lesson = lessons[0]

    # Preview adding Friday [1, 4, 5]
    prev_resp = client.post(f"/lessons/{first_lesson.id}/preview-scope", json={
        "update_scope": "all_series",
        "repeat_days": [1, 4, 5]
    }, headers=auth_headers)
    assert prev_resp.status_code == 200
    data = prev_resp.json()
    assert data["scope"] == "all_series"
    assert data["kept_count"] == 4
    assert data["added_count"] == 2
    assert data["removed_count"] == 2
    assert data["detached_count"] == 0
    assert data["has_conflicts"] is False

    # Preview removing Thursday [1]
    prev_resp2 = client.post(f"/lessons/{first_lesson.id}/preview-scope", json={
        "update_scope": "all_series",
        "repeat_days": [1]
    }, headers=auth_headers)
    assert prev_resp2.status_code == 200
    data2 = prev_resp2.json()
    assert data2["scope"] == "all_series"
    assert data2["kept_count"] == 3 # 3 Mondays kept
    assert data2["removed_count"] == 3 # 3 Thursdays removed
    assert data2["detached_count"] == 0
    assert data2["added_count"] == 3 # 3 new Mondays added to maintain count=6

def test_scope_preview_with_protected_occurrence(client, auth_headers, db_session):
    series_id = setup_test_series(client, auth_headers, [1, 4], "count", 4)
    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    
    # Mark the first Thursday lesson (index 1) as attended (protected)
    thu_lesson = lessons[1]
    att = Attendance(lesson_id=thu_lesson.id, student_id=1, status="present")
    db_session.add(att)
    db_session.commit()

    # Preview removing Thursday
    first_lesson = lessons[0]
    prev_resp = client.post(f"/lessons/{first_lesson.id}/preview-scope", json={
        "update_scope": "all_series",
        "repeat_days": [1]
    }, headers=auth_headers)
    assert prev_resp.status_code == 200
    data = prev_resp.json()
    assert data["kept_count"] == 2 # 2 Mondays kept
    assert data["detached_count"] == 1 # 1 attended Thursday detached
    assert data["removed_count"] == 1 # 1 unattended Thursday removed

def test_conflict_detection_and_atomicity(client, auth_headers, db_session):
    # Setup series on Mon, Thu 18:00 - 19:30
    series_id = setup_test_series(client, auth_headers, [1, 4], "count", 4, start_date="2026-10-12")
    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    
    # Create an external conflicting lesson on Friday 2026-10-16 for the same teacher (teacher_id=1)
    # with another class (class_id=2 or created standalone)
    conflict_lesson = Lesson(
        class_id=1,
        teacher_id=1,
        date=date(2026, 10, 16), # Friday
        start_time=date(2026, 10, 16).replace(year=2000, month=1, day=1), # time object placeholder
        end_time=date(2026, 10, 16).replace(year=2000, month=1, day=1)
    )
    # Use proper time objects
    from datetime import time
    conflict_lesson.start_time = time(18, 0)
    conflict_lesson.end_time = time(19, 30)
    conflict_lesson.series_id = "external_series_999"
    db_session.add(conflict_lesson)
    db_session.commit()

    # 1. Preview adding Friday [1, 4, 5] should NOT report conflict under P8-41
    prev_resp = client.post(f"/lessons/{lessons[0].id}/preview-scope", json={
        "update_scope": "all_series",
        "repeat_days": [1, 4, 5]
    }, headers=auth_headers)
    assert prev_resp.status_code == 200
    data = prev_resp.json()
    assert data["has_conflicts"] is False
    assert len(data["conflict_messages"]) == 0

    # 2. Attempt to update series adding Friday: SUCCEEDS under P8-41
    update_resp = client.put(f"/lessons/{lessons[0].id}", json={
        "update_scope": "all_series",
        "repeat_days": [1, 4, 5]
    }, headers=auth_headers)
    assert update_resp.status_code == 200

def test_following_scope_preview_and_execution(client, auth_headers, db_session):
    series_id = setup_test_series(client, auth_headers, [1, 4], "count", 6, start_date="2026-10-12")
    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    
    # Target 3rd lesson (index 2)
    target = lessons[2]
    
    # Preview following scope with [1, 5] (Mon, Fri)
    prev_resp = client.post(f"/lessons/{target.id}/preview-scope", json={
        "update_scope": "following",
        "repeat_days": [1, 5]
    }, headers=auth_headers)
    assert prev_resp.status_code == 200
    data = prev_resp.json()
    assert data["scope"] == "following"
    assert data["total_existing"] == 4 # 4 lessons from index 2 onwards

    # Execute following update
    put_resp = client.put(f"/lessons/{target.id}", json={
        "update_scope": "following",
        "repeat_days": [1, 5]
    }, headers=auth_headers)
    assert put_resp.status_code == 200
    new_series_id = put_resp.json()["series_id"]
    assert new_series_id != series_id

    # Lessons prior to target date are intact in original series
    orig_lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None)).order_by(Lesson.date).all()
    assert len(orig_lessons) == 2
    assert orig_lessons[0].date == lessons[0].date
    assert orig_lessons[1].date == lessons[1].date

def test_all_series_can_move_recurrence_start_date_backwards(client, auth_headers, db_session):
    series_id = setup_test_series(
        client,
        auth_headers,
        repeat_days=[5],  # Friday
        end_type="count",
        end_count=1,
        start_date="2026-10-09",
    )
    current = db_session.query(Lesson).filter(Lesson.series_id == series_id).one()

    put_resp = client.put(f"/lessons/{current.id}", json={
        "update_scope": "all_series",
        "date": "2026-10-02",
        "repeat_days": [5],
    }, headers=auth_headers)

    assert put_resp.status_code == 200, put_resp.text
    moved = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).all()
    assert len(moved) == 1
    assert moved[0].date == date(2026, 10, 2)

def test_all_series_date_move_uses_existing_recurrence_rule_when_days_are_omitted(client, auth_headers, db_session):
    series_id = setup_test_series(
        client,
        auth_headers,
        repeat_days=[5],  # Friday
        end_type="count",
        end_count=1,
        start_date="2026-10-09",
    )
    current = db_session.query(Lesson).filter(Lesson.series_id == series_id).one()

    put_resp = client.put(f"/lessons/{current.id}", json={
        "update_scope": "all_series",
        "date": "2026-10-02",
    }, headers=auth_headers)

    assert put_resp.status_code == 200, put_resp.text
    moved = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).one()
    assert moved.date == date(2026, 10, 2)

def test_scope_preview_uses_changed_recurrence_start_date(client, auth_headers, db_session):
    series_id = setup_test_series(
        client,
        auth_headers,
        repeat_days=[5],  # Friday
        end_type="count",
        end_count=8,
        start_date="2026-10-09",
    )
    current = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).first()

    preview = client.post(f"/lessons/{current.id}/preview-scope", json={
        "update_scope": "all_series",
        "date": "2026-10-02",
        "repeat_days": [5],
    }, headers=auth_headers)

    assert preview.status_code == 200, preview.text
    assert preview.json()["added_count"] == 1
    assert preview.json()["removed_count"] == 1

def test_scope_preview_and_update_apply_new_end_date(client, auth_headers, db_session):
    """Changing an open-ended series to 31/12 must preview and remove later occurrences."""
    series_id = setup_test_series(
        client,
        auth_headers,
        repeat_days=[1],
        end_type="never",
        end_count=None,
        start_date="2026-10-12",
    )
    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    first_lesson = lessons[0]
    boundary = "2026-12-31"
    recurrence_fields = {
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "end_type": "until_date",
        "repeat_until": boundary,
        "recurrence_end_date": boundary,
        "repeat_days": [1],
    }

    preview = client.post(
        f"/lessons/{first_lesson.id}/preview-scope",
        json={"update_scope": "all_series", **recurrence_fields},
        headers=auth_headers,
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["removed_count"] > 0
    assert preview.json()["added_count"] == 0

    updated = client.put(
        f"/lessons/{first_lesson.id}",
        json={"update_scope": "all_series", **recurrence_fields},
        headers=auth_headers,
    )
    assert updated.status_code == 200, updated.text

    active = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).all()
    assert active
    assert max(lesson.date for lesson in active) <= date(2026, 12, 31)
    assert all(lesson.recurrence_end_date == date(2026, 12, 31) for lesson in active)
