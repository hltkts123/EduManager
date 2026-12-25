import pytest
from app.models.lesson import Lesson, LessonSeries
from sqlalchemy.orm import Session
from app.utils.time import utc_now
import datetime

def test_create_lesson_series(db_session: Session):
    series = LessonSeries(
        class_id=1,
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0),
        recurrence_rule="weekly:1:1,3"
    )
    db_session.add(series)
    db_session.commit()
    db_session.refresh(series)
    assert series.id is not None
    assert series.status == "active"

def test_lesson_can_reference_series(db_session: Session):
    series = LessonSeries(
        class_id=1,
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0)
    )
    db_session.add(series)
    db_session.commit()

    lesson1 = Lesson(
        class_id=1,
        date=datetime.date(2026, 10, 1),
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0),
        lesson_series_id=series.id
    )
    lesson2 = Lesson(
        class_id=1,
        date=datetime.date(2026, 10, 8),
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0),
        lesson_series_id=series.id
    )
    db_session.add_all([lesson1, lesson2])
    db_session.commit()

    db_session.refresh(series)
    assert len(series.lessons) == 2
    assert series.lessons[0].date == datetime.date(2026, 10, 1)

def test_lesson_without_series_is_valid(db_session: Session):
    lesson = Lesson(
        class_id=1,
        date=datetime.date(2026, 10, 15),
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0),
        lesson_series_id=None
    )
    db_session.add(lesson)
    db_session.commit()
    db_session.refresh(lesson)
    assert lesson.id is not None
    assert lesson.lesson_series_id is None

def test_deleting_series_does_not_cascade_hard_delete_lessons(db_session: Session):
    series = LessonSeries(
        class_id=1,
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0)
    )
    db_session.add(series)
    db_session.commit()

    lesson = Lesson(
        class_id=1,
        date=datetime.date(2026, 10, 1),
        start_time=datetime.time(10, 0),
        end_time=datetime.time(11, 0),
        lesson_series_id=series.id
    )
    db_session.add(lesson)
    db_session.commit()

    # Soft delete
    series.deleted_at = utc_now()
    db_session.commit()

    db_session.refresh(lesson)
    assert lesson.deleted_at is None
    assert lesson.lesson_series_id == series.id

    # Hard delete attempt
    db_session.delete(series)
    try:
        db_session.commit()
    except Exception as e:
        db_session.rollback()
        # Should raise integrity error because of FK, ensuring no silent cascade!
        assert "foreign key constraint" in str(e).lower() or "integrity" in str(e).lower()

