from fastapi.testclient import TestClient
import pytest
from datetime import date, time, timedelta
from app.models.lesson import Lesson, LessonSeries
from app.models.teacher import Teacher
from app.models.student import Student
from app.models.class_ import Class_
from app.main import app
from app.middleware.auth import get_current_user
from app.models.user import User
from app.routes.lessons import _compute_recurring_dates

def mock_get_current_user():
    return User(id=1, username="testadmin", role="admin")

@pytest.fixture(autouse=True)
def override_auth():
    app.dependency_overrides[get_current_user] = mock_get_current_user
    yield
    app.dependency_overrides.pop(get_current_user, None)

client = TestClient(app)

import uuid

def setup_data(db):
    unique = str(uuid.uuid4())[:8]
    cls = Class_(code=f"C_{unique}", name="C1", default_fee=100)
    db.add(cls)
    t = Teacher(code=f"T_{unique}", full_name="T1")
    db.add(t)
    db.commit()
    return cls.id, t.id

def test_recurring_create_creates_lesson_series(db_session):
    cid, tid = setup_data(db_session)
    resp = client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "end_type": "count",
        "end_count": 3
    })
    assert resp.status_code == 200
    
    # Verify exactly one LessonSeries created
    series = db_session.query(LessonSeries).filter(LessonSeries.class_id == cid).all()
    assert len(series) == 1
    ls = series[0]
    
    # Verify occurrences
    lessons = db_session.query(Lesson).filter(Lesson.lesson_series_id == ls.id).all()
    assert len(lessons) == 3
    
    for l in lessons:
        assert l.lesson_series_id == ls.id
        assert l.series_id is not None # legacy series_id populated

def test_open_ended_recurrence_is_not_capped_at_60_days():
    dates = _compute_recurring_dates(
        start_date=date(2026, 1, 1),
        recurrence_type="weekly",
        repeat_interval=1,
        repeat_days=[4],
        end_type="never",
        end_date=None,
        end_count=None,
    )

    assert len(dates) > 8
    assert dates[-1] > date(2026, 3, 2)

def test_open_ended_series_does_not_persist_a_fixed_count(db_session):
    cid, tid = setup_data(db_session)
    resp = client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-01-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "repeat_days": [4],
        "end_type": "never",
        "repeat_count": 10,
    })
    assert resp.status_code == 200, resp.text

    series = db_session.query(LessonSeries).filter(LessonSeries.class_id == cid).one()
    lessons = db_session.query(Lesson).filter(Lesson.lesson_series_id == series.id).all()
    assert series.end_type == "never"
    assert series.end_count is None
    assert len(lessons) > 8

def test_non_recurring_leaves_lesson_series_null(db_session):
    cid, tid = setup_data(db_session)
    resp = client.post("/lessons", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-02",
        "start_time": "08:00",
        "end_time": "10:00"
    })
    assert resp.status_code == 200
    
    series_count = db_session.query(LessonSeries).filter(LessonSeries.class_id == cid).count()
    assert series_count == 0
    
    lesson = db_session.query(Lesson).filter(Lesson.class_id == cid).first()
    assert lesson.lesson_series_id is None

def test_single_edit_keeps_lesson_series(db_session):
    cid, tid = setup_data(db_session)
    # Create recurring
    resp = client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "end_type": "count",
        "end_count": 2
    })
    
    l_id = resp.json()["id"]
    lesson = db_session.get(Lesson, l_id)
    ls_id = lesson.lesson_series_id
    
    # Single edit
    client.put(f"/lessons/{l_id}", json={
        "update_scope": "single",
        "start_time": "09:00",
        "end_time": "11:00"
    })
    
    db_session.refresh(lesson)
    assert lesson.lesson_series_id == ls_id
    
    ls = db_session.get(LessonSeries, ls_id)
    assert ls.start_time.strftime("%H:%M") == "08:00" # series default untouched

def test_following_edit_creates_new_series(db_session):
    cid, tid = setup_data(db_session)
    client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "end_type": "count",
        "end_count": 3
    })
    
    lessons = db_session.query(Lesson).filter(Lesson.class_id == cid).order_by(Lesson.date).all()
    orig_ls_id = lessons[0].lesson_series_id
    
    # following edit on second occurrence
    tgt = lessons[1]
    client.put(f"/lessons/{tgt.id}", json={
        "update_scope": "following",
        "start_time": "14:00",
        "end_time": "16:00"
    })
    
    db_session.expire_all()
    l0 = db_session.get(Lesson, lessons[0].id)
    l1 = db_session.get(Lesson, lessons[1].id)
    l2 = db_session.get(Lesson, lessons[2].id)
    
    assert l0.lesson_series_id == orig_ls_id
    assert l1.lesson_series_id != orig_ls_id
    assert l1.lesson_series_id == l2.lesson_series_id
    
    new_ls = db_session.get(LessonSeries, l1.lesson_series_id)
    assert new_ls.start_time.strftime("%H:%M") == "14:00"

def test_all_series_updates_metadata(db_session):
    cid, tid = setup_data(db_session)
    client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "end_type": "count",
        "end_count": 2
    })
    
    l = db_session.query(Lesson).filter(Lesson.class_id == cid).first()
    ls_id = l.lesson_series_id
    
    client.put(f"/lessons/{l.id}", json={
        "update_scope": "all_series",
        "start_time": "07:00",
        "end_time": "09:00"
    })
    
    db_session.expire_all()
    ls = db_session.get(LessonSeries, ls_id)
    assert ls.start_time.strftime("%H:%M") == "07:00"

def test_rule_change_preserves_fk(db_session):
    cid, tid = setup_data(db_session)
    client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "end_type": "count",
        "end_count": 2
    })
    
    l = db_session.query(Lesson).filter(Lesson.class_id == cid).first()
    ls_id = l.lesson_series_id
    
    # Change rule
    client.put(f"/lessons/{l.id}", json={
        "update_scope": "all_series",
        "repeat_days": [1, 3]
    })
    
    db_session.expire_all()
    ls = db_session.get(LessonSeries, ls_id)
    assert "1,3" in ls.recurrence_rule

def test_legacy_fallback(db_session):
    cid, tid = setup_data(db_session)
    # create legacy lesson (no LessonSeries)
    l = Lesson(
        class_id=cid, teacher_id=tid, date=date(2026, 9, 1),
        start_time=time(8, 0), end_time=time(10, 0),
        series_id="legacy_123"
    )
    db_session.add(l)
    db_session.commit()
    
    # edit all_series
    resp = client.put(f"/lessons/{l.id}", json={
        "update_scope": "all_series",
        "start_time": "09:00",
        "end_time": "11:00"
    })
    assert resp.status_code == 200
    
    db_session.refresh(l)
    assert l.start_time.strftime("%H:%M") == "09:00"
    assert l.lesson_series_id is None # should not crash or magically create it

def test_atomicity(db_session, monkeypatch):
    cid, tid = setup_data(db_session)
    
    # Mock something to throw in create_lesson
    import app.routes.lessons_write
    def mock_save(*args, **kwargs):
        raise Exception("Simulated DB failure")
    
    monkeypatch.setattr(app.routes.lessons_write, "_save_lesson_students", mock_save)
    
    try:
        client.post("/lessons/recurring", json={
            "class_id": cid,
            "teacher_id": tid,
            "date": "2026-09-01",
            "start_time": "08:00",
            "end_time": "10:00",
            "recurrence_type": "weekly",
            "end_type": "count",
            "end_count": 2
        })
    except Exception:
        pass
    
    # DB should be completely rolled back
    assert db_session.query(LessonSeries).filter(LessonSeries.class_id == cid).count() == 0
    assert db_session.query(Lesson).filter(Lesson.class_id == cid).count() == 0



def test_update_split_atomicity(db_session, monkeypatch):
    cid, tid = setup_data(db_session)
    client.post("/lessons/recurring", json={
        "class_id": cid,
        "teacher_id": tid,
        "date": "2026-09-01",
        "start_time": "08:00",
        "end_time": "10:00",
        "recurrence_type": "weekly",
        "end_type": "count",
        "end_count": 3
    })
    
    lessons = db_session.query(Lesson).filter(Lesson.class_id == cid).order_by(Lesson.date).all()
    orig_ls_id = lessons[0].lesson_series_id
    orig_series_id = lessons[0].series_id
    tgt = lessons[1]
    
    initial_series_count = db_session.query(LessonSeries).count()
    
    # We call the function directly to bypass TestClient middleware/exception handling quirks
    from app.routes.lessons import update_lesson
    from app.schemas.lesson import LessonUpdate
    from fastapi import BackgroundTasks
    
    update_data = LessonUpdate(
        update_scope="following",
        start_time="14:00",
        end_time="16:00"
    )
    
    original_commit = db_session.commit
    def mock_commit(*args, **kwargs):
        raise Exception("Simulated DB failure during commit")
    monkeypatch.setattr(db_session, "commit", mock_commit)
    
    try:
        update_lesson(tgt.id, update_data, BackgroundTasks(), db_session)
    except Exception:
        pass
        
    db_session.expire_all()
    
    final_count = db_session.query(LessonSeries).count()
    assert final_count == initial_series_count
    
    l1 = db_session.get(Lesson, tgt.id)
    assert l1.series_id == orig_series_id
    assert l1.lesson_series_id == orig_ls_id
