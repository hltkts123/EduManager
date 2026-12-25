"""Tests for POST /lessons/swap endpoint (single and recurring scopes)."""

from __future__ import annotations

from datetime import date, time
import uuid

from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.subject import Subject
from app.models.teacher import Teacher
from tests.helpers import get_auth_headers


def _seed_swap_fixture(db_session):
    tag = uuid.uuid4().hex[:6]
    subj1 = Subject(name=f"Ngữ Văn {tag}")
    subj2 = Subject(name=f"Tiếng Anh {tag}")
    t1 = Teacher(code=f"GV1_{tag}", full_name=f"Phương Chi {tag}", status="active")
    t2 = Teacher(code=f"GV2_{tag}", full_name=f"Tuệ Nhi {tag}", status="active")
    c1 = Class_(code=f"L1_{tag}", name=f"Văn {tag}", status="active", fee_type="per_session", default_fee=60000)
    c2 = Class_(code=f"L2_{tag}", name=f"Anh {tag}", status="active", fee_type="per_session", default_fee=60000)
    db_session.add_all([subj1, subj2, t1, t2, c1, c2])
    db_session.commit()
    return subj1, subj2, t1, t2, c1, c2


def test_swap_single_lesson_date_and_times_and_rejects_completed(client, db_session):
    headers = get_auth_headers("admin")
    subj1, subj2, t1, t2, c1, c2 = _seed_swap_fixture(db_session)

    la = Lesson(
        class_id=c1.id,
        subject_id=subj1.id,
        teacher_id=t1.id,
        date=date(2026, 12, 3),
        start_time=time(18, 30),
        end_time=time(20, 0),
        status="scheduled",
    )
    lb = Lesson(
        class_id=c2.id,
        subject_id=subj2.id,
        teacher_id=t2.id,
        date=date(2026, 12, 5),
        start_time=time(20, 0),
        end_time=time(21, 30),
        status="scheduled",
    )
    db_session.add_all([la, lb])
    db_session.commit()

    res = client.post(
        "/lessons/swap",
        json={"lesson_a_id": la.id, "lesson_b_id": lb.id, "scope": "single"},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["swapped_count"] == 2

    db_session.refresh(la)
    db_session.refresh(lb)
    assert la.date == date(2026, 12, 5)
    assert la.start_time == time(20, 0)
    assert la.end_time == time(21, 30)
    assert lb.date == date(2026, 12, 3)
    assert lb.start_time == time(18, 30)
    assert lb.end_time == time(20, 0)

    # Completed lessons cannot be swapped
    la.status = "completed"
    db_session.commit()
    blocked = client.post(
        "/lessons/swap",
        json={"lesson_a_id": la.id, "lesson_b_id": lb.id, "scope": "single"},
        headers=headers,
    )
    assert blocked.status_code == 400


def test_swap_recurring_following_shifts_future_only(client, db_session):
    headers = get_auth_headers("admin")
    subj1, subj2, t1, t2, c1, c2 = _seed_swap_fixture(db_session)

    ser_a_id = f"ser-a-{uuid.uuid4().hex[:6]}"
    ser_b_id = f"ser-b-{uuid.uuid4().hex[:6]}"

    a_past = Lesson(
        class_id=c1.id, subject_id=subj1.id, teacher_id=t1.id, series_id=ser_a_id,
        date=date(2026, 12, 1), start_time=time(17, 0), end_time=time(18, 30), status="scheduled",
    )
    a_w1 = Lesson(
        class_id=c1.id, subject_id=subj1.id, teacher_id=t1.id, series_id=ser_a_id,
        date=date(2026, 12, 8), start_time=time(17, 0), end_time=time(18, 30), status="scheduled",
    )
    a_w2 = Lesson(
        class_id=c1.id, subject_id=subj1.id, teacher_id=t1.id, series_id=ser_a_id,
        date=date(2026, 12, 15), start_time=time(17, 0), end_time=time(18, 30), status="scheduled",
    )

    b_past = Lesson(
        class_id=c2.id, subject_id=subj2.id, teacher_id=t2.id, series_id=ser_b_id,
        date=date(2026, 12, 2), start_time=time(19, 0), end_time=time(20, 30), status="scheduled",
    )
    b_w1 = Lesson(
        class_id=c2.id, subject_id=subj2.id, teacher_id=t2.id, series_id=ser_b_id,
        date=date(2026, 12, 9), start_time=time(19, 0), end_time=time(20, 30), status="scheduled",
    )
    b_w2 = Lesson(
        class_id=c2.id, subject_id=subj2.id, teacher_id=t2.id, series_id=ser_b_id,
        date=date(2026, 12, 16), start_time=time(19, 0), end_time=time(20, 30), status="scheduled",
    )
    db_session.add_all([a_past, a_w1, a_w2, b_past, b_w1, b_w2])
    db_session.commit()

    res = client.post(
        "/lessons/swap",
        json={"lesson_a_id": a_w1.id, "lesson_b_id": b_w1.id, "scope": "following"},
        headers=headers,
    )
    assert res.status_code == 200
    assert res.json()["swapped_count"] == 4

    for item in (a_past, a_w1, a_w2, b_past, b_w1, b_w2):
        db_session.refresh(item)

    # Past occurrences untouched
    assert a_past.date == date(2026, 12, 1)
    assert a_past.start_time == time(17, 0)
    assert b_past.date == date(2026, 12, 2)
    assert b_past.start_time == time(19, 0)

    # Following occurrences swapped dates (+1 / -1 day) and times
    assert a_w1.date == date(2026, 12, 9) and a_w1.start_time == time(19, 0)
    assert a_w2.date == date(2026, 12, 16) and a_w2.start_time == time(19, 0)
    assert b_w1.date == date(2026, 12, 8) and b_w1.start_time == time(17, 0)
    assert b_w2.date == date(2026, 12, 15) and b_w2.start_time == time(17, 0)
