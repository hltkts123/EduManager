import pytest
from datetime import date, time
from app.models.lesson import Lesson, LessonSeries
from fastapi.testclient import TestClient

@pytest.fixture
def auth_headers():
    from app.middleware.auth import create_access_token
    token = create_access_token(data={"sub": "admin"})
    return {"Authorization": f"Bearer {token}"}

def test_create_without_periods(client: TestClient, db_session, auth_headers):
    # A. CREATE WITHOUT PERIODS
    payload = {
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": None,
        "date": "2023-10-01",
        "start_time": "08:00:00",
        "end_time": "10:00:00"
    }
    response = client.post("/lessons", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["start_time"] == "08:00:00"
    assert data["end_time"] == "10:00:00"
    
    # DB check
    lesson = db_session.query(Lesson).filter(Lesson.id == data["id"]).first()
    assert lesson.periods is None

def test_create_with_legacy_periods(client: TestClient, db_session, auth_headers):
    # B. CREATE WITH LEGACY PERIODS
    payload = {
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": None,
        "date": "2023-10-02",
        "start_time": "09:00:00",
        "end_time": "11:00:00",
        "periods": 99
    }
    response = client.post("/lessons", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["start_time"] == "09:00:00"
    assert data["end_time"] == "11:00:00"
    
    lesson = db_session.query(Lesson).filter(Lesson.id == data["id"]).first()
    assert lesson.periods == 99

def test_update_periods_only(client: TestClient, db_session, auth_headers):
    # C. UPDATE PERIODS ONLY
    lesson = Lesson(
        class_id=1,
        teacher_id=1,
        subject_id=None,
        date=date(2023, 10, 3),
        start_time=time(14, 0),
        end_time=time(16, 0),
        periods=2,
        status="scheduled"
    )
    db_session.add(lesson)
    db_session.commit()
    
    payload = {"periods": 99}
    response = client.put(f"/lessons/{lesson.id}", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    
    db_session.refresh(lesson)
    assert lesson.periods == 99
    assert lesson.start_time == time(14, 0)
    assert lesson.end_time == time(16, 0)

def test_unrelated_update(client: TestClient, db_session, auth_headers):
    # D. UNRELATED UPDATE
    lesson = Lesson(
        class_id=1,
        teacher_id=1,
        subject_id=None,
        date=date(2023, 10, 4),
        start_time=time(8, 0),
        end_time=time(10, 0),
        periods=2,
        status="scheduled"
    )
    db_session.add(lesson)
    db_session.commit()
    
    payload = {"notes": "Updated note"}
    response = client.put(f"/lessons/{lesson.id}", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    
    db_session.refresh(lesson)
    assert lesson.periods == 2
    assert lesson.notes == "Updated note"

def test_recurring_create_without_periods(client: TestClient, db_session, auth_headers):
    # E. RECURRING CREATE WITHOUT PERIODS
    payload = {
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": None,
        "date": "2023-11-01",
        "start_time": "08:00:00",
        "end_time": "10:00:00",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [3],
        "end_type": "after_count",
        "end_count": 3
    }
    response = client.post("/lessons/recurring", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    
    lessons = db_session.query(Lesson).filter(Lesson.class_id == 1, Lesson.date >= date(2023,11,1), Lesson.date <= date(2023,11,30), Lesson.deleted_at.is_(None)).all()
    assert len(lessons) >= 3
    for l in lessons:
        assert l.periods is None
        assert l.start_time == time(8, 0)
        assert l.end_time == time(10, 0)

def test_recurring_create_with_legacy_periods(client: TestClient, db_session, auth_headers):
    # F. RECURRING CREATE WITH LEGACY PERIODS
    payload = {
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": None,
        "date": "2023-12-01",
        "start_time": "09:00:00",
        "end_time": "11:00:00",
        "periods": 99,
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [5],
        "end_type": "after_count",
        "end_count": 2
    }
    response = client.post("/lessons/recurring", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    
    lessons = db_session.query(Lesson).filter(Lesson.class_id == 1, Lesson.date >= date(2023,12,1), Lesson.date <= date(2023,12,31), Lesson.deleted_at.is_(None)).all()
    assert len(lessons) >= 2
    for l in lessons:
        assert l.periods == 99

def test_following_all_series_update(client: TestClient, db_session, auth_headers):
    # G. FOLLOWING / ALL_SERIES
    series = LessonSeries(
        class_id=1,
        teacher_id=1,
        subject_id=None,
        start_time=time(14, 0),
        end_time=time(16, 0),
        recurrence_rule="FREQ=WEEKLY;INTERVAL=1;BYDAY=MO"
    )
    db_session.add(series)
    db_session.commit()
    
    l1 = Lesson(class_id=1, date=date(2024, 1, 1), start_time=time(14,0), end_time=time(16,0), periods=2, series_id="test_series", lesson_series_id=series.id, recurrence_rule="FREQ=WEEKLY;INTERVAL=1;BYDAY=MO")
    l2 = Lesson(class_id=1, date=date(2024, 1, 8), start_time=time(14,0), end_time=time(16,0), periods=2, series_id="test_series", lesson_series_id=series.id, recurrence_rule="FREQ=WEEKLY;INTERVAL=1;BYDAY=MO")
    db_session.add_all([l1, l2])
    db_session.commit()
    
    payload = {
        "start_time": "15:00:00",
        "end_time": "17:00:00",
        "update_scope": "following"
    }
    response = client.put(f"/lessons/{l1.id}", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    
    db_session.refresh(l1)
    print(f'DEBUG L1: {l1.start_time}')
    series_lessons = db_session.query(Lesson).filter(Lesson.lesson_series_id == l1.lesson_series_id, Lesson.deleted_at.is_(None)).all()
    
    print(f'DEBUG SERIES: {[l.start_time for l in series_lessons]}')
    for lesson in series_lessons:
        assert lesson.start_time == time(15, 0)
        assert lesson.end_time == time(17, 0)
        assert lesson.periods == 2

def test_legacy_read(client: TestClient, db_session, auth_headers):
    # H. LEGACY READ
    lesson = Lesson(
        class_id=1,
        teacher_id=1,
        subject_id=None,
        date=date(2024, 2, 1),
        start_time=time(8, 0),
        end_time=time(10, 0),
        periods=2,
        status="scheduled"
    )
    db_session.add(lesson)
    db_session.commit()
    
    response = client.get(f"/lessons", headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    my_lesson = next(l for l in data if l["id"] == lesson.id)
    assert my_lesson["periods"] == 2
