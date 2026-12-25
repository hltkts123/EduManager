"""Tests for Timetable upgrade: deep-link notification, holiday cancel-day + undo, and copy-week preview/execute."""

from __future__ import annotations

from datetime import time, timedelta
import uuid

from app.models.attendance import Attendance
from app.models.audit import AuditLog
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher
from app.utils.time import vn_today
from tests.helpers import get_auth_headers


def test_unassigned_teacher_notification_deep_link(client, db_session):
    headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]
    target_date = vn_today() + timedelta(days=2)

    cls = Class_(code=f"TT_UN_{tag}", name=f"Lớp Thiếu GV {tag}", status="active", default_fee=100000)
    db_session.add(cls)
    db_session.flush()

    les = Lesson(
        class_id=cls.id,
        teacher_id=None,
        date=target_date,
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="scheduled",
    )
    db_session.add(les)
    db_session.commit()

    res = client.get("/dashboard/notifications", headers=headers)
    assert res.status_code == 200, res.text
    items = [item for item in res.json()["data"] if item["title"] == "Lịch chưa có giáo viên"]
    assert items, res.json()["data"]
    assert items[0]["href"].startswith("/timetable?unassigned=1&date=")


def test_cancel_day_and_undo_protects_attended(client, db_session):
    headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]
    today = vn_today()

    cls1 = Class_(code=f"HD1_{tag}", name=f"Lớp Nghỉ Lễ 1 {tag}", status="active", default_fee=100000)
    cls2 = Class_(code=f"HD2_{tag}", name=f"Lớp Nghỉ Lễ 2 {tag}", status="active", default_fee=100000)
    st = Student(code=f"HS_HD_{tag}", full_name=f"HS Lễ {tag}", status="active")
    db_session.add_all([cls1, cls2, st])
    db_session.flush()

    les_free = Lesson(
        class_id=cls1.id,
        date=today,
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="scheduled",
        notes="Ghi chú gốc",
    )
    les_attended = Lesson(
        class_id=cls2.id,
        date=today,
        start_time=time(19, 0),
        end_time=time(20, 30),
        status="scheduled",
    )
    db_session.add_all([les_free, les_attended])
    db_session.flush()
    db_session.add(Attendance(lesson_id=les_attended.id, student_id=st.id, status="present"))
    db_session.commit()

    res_cancel = client.post(
        "/lessons/cancel-day",
        json={"date": today.isoformat(), "reason": "Giỗ Tổ"},
        headers=headers,
    )
    assert res_cancel.status_code == 200, res_cancel.text
    body = res_cancel.json()
    assert body["cancelled_count"] >= 1
    assert body["skipped_protected_count"] >= 1
    cancelled_ids = {s["lesson_id"] for s in body["undo_snapshots"]}
    assert les_free.id in cancelled_ids
    assert les_attended.id not in cancelled_ids

    db_session.expire_all()
    refreshed_free = db_session.get(Lesson, les_free.id)
    refreshed_att = db_session.get(Lesson, les_attended.id)
    assert refreshed_free.status == "cancelled"
    assert "[Nghỉ lễ] Giỗ Tổ" in (refreshed_free.notes or "")
    assert refreshed_att.status == "scheduled"

    audit_cancel = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "lesson.cancel_day")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_cancel is not None

    # Undo cancels
    res_undo = client.post(
        "/lessons/cancel-day/undo",
        json={"snapshots": body["undo_snapshots"]},
        headers=headers,
    )
    assert res_undo.status_code == 200, res_undo.text
    assert res_undo.json()["ok"] is True

    db_session.expire_all()
    restored_free = db_session.get(Lesson, les_free.id)
    assert restored_free.status == "scheduled"
    assert restored_free.notes == "Ghi chú gốc"

    audit_undo = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "lesson.cancel_day_undo")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_undo is not None


def test_copy_week_preview_and_execute_skips_conflicts_and_copies_students(client, db_session):
    headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]
    today = vn_today()
    source_monday = today + timedelta(days=(28 - today.weekday()))
    target_monday = source_monday + timedelta(days=7)

    teacher = Teacher(code=f"GV_CW_{tag}", full_name=f"GV Copy {tag}", status="active")
    cls1 = Class_(code=f"CW1_{tag}", name=f"Lớp Copy 1 {tag}", status="active", default_fee=100000)
    cls2 = Class_(code=f"CW2_{tag}", name=f"Lớp Copy 2 {tag}", status="active", default_fee=100000)
    cls_other = Class_(code=f"CWO_{tag}", name=f"Lớp Chặn {tag}", status="active", default_fee=100000)
    st1 = Student(code=f"HS_CW1_{tag}", full_name=f"HS Copy {tag}", status="active")
    db_session.add_all([teacher, cls1, cls2, cls_other, st1])
    db_session.flush()
    db_session.add(StudentClass(student_id=st1.id, class_id=cls1.id, status="active"))

    # Eligible source lesson 1 (Mon 17:00-18:30) with LessonStudent
    src_ok = Lesson(
        class_id=cls1.id,
        teacher_id=teacher.id,
        date=source_monday,
        start_time=time(17, 0),
        end_time=time(18, 30),
        mode="offline",
        location="P201",
        status="scheduled",
    )
    # Eligible source lesson 2 (Tue 18:30-20:00) -> will conflict on target week by teacher
    src_conflict = Lesson(
        class_id=cls2.id,
        teacher_id=teacher.id,
        date=source_monday + timedelta(days=1),
        start_time=time(18, 30),
        end_time=time(20, 0),
        mode="offline",
        location="P202",
        status="scheduled",
    )
    # Excluded: cancelled lesson & makeup lesson
    src_cancelled = Lesson(
        class_id=cls1.id,
        teacher_id=teacher.id,
        date=source_monday + timedelta(days=2),
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="cancelled",
    )
    db_session.add_all([src_ok, src_conflict, src_cancelled])
    db_session.flush()

    src_makeup = Lesson(
        class_id=cls1.id,
        teacher_id=teacher.id,
        date=source_monday + timedelta(days=3),
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="scheduled",
        makeup_for_lesson_id=src_ok.id,
    )
    # Existing target-week lesson colliding with src_conflict by teacher_id
    target_blocker = Lesson(
        class_id=cls_other.id,
        teacher_id=teacher.id,
        date=target_monday + timedelta(days=1),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled",
    )
    db_session.add_all([src_makeup, target_blocker, LessonStudent(lesson_id=src_ok.id, student_id=st1.id)])
    db_session.commit()

    # 1. Preview
    res_preview = client.post(
        "/lessons/copy-week/preview",
        json={
            "source_week_start": source_monday.isoformat(),
            "target_week_start": target_monday.isoformat(),
            "teacher_id": teacher.id,
            "skip_conflicts": True,
        },
        headers=headers,
    )
    assert res_preview.status_code == 200, res_preview.text
    preview = res_preview.json()
    assert preview["source_count"] == 2
    assert preview["conflict_count"] == 1
    assert preview["will_create_count"] == 1

    # 2. Execute copy
    res_copy = client.post(
        "/lessons/copy-week",
        json={
            "source_week_start": source_monday.isoformat(),
            "target_week_start": target_monday.isoformat(),
            "teacher_id": teacher.id,
            "skip_conflicts": True,
        },
        headers=headers,
    )
    assert res_copy.status_code == 200, res_copy.text
    copy_body = res_copy.json()
    assert copy_body["created_count"] == 1
    assert copy_body["skipped_conflict_count"] == 1
    created_id = copy_body["created_ids"][0]

    copied_lesson = db_session.get(Lesson, created_id)
    assert copied_lesson.date == target_monday
    assert copied_lesson.class_id == cls1.id
    assert copied_lesson.series_id is None

    copied_roster = db_session.query(LessonStudent).filter(
        LessonStudent.lesson_id == created_id, LessonStudent.deleted_at.is_(None)
    ).all()
    assert [r.student_id for r in copied_roster] == [st1.id]

    audit_copy = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "lesson.copy_week")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_copy is not None
