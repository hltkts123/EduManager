"""Regression tests for Module 2 Phase 2A: Timetable, Recurrence, Makeup & Attendance."""

from __future__ import annotations

from datetime import date, time, timedelta
import json
import uuid

from alembic import command as alembic_command
from alembic.config import Config
import sqlalchemy as sa

from app.middleware.auth import get_password_hash
from app.models.attendance import Attendance
from app.models.audit import AuditLog
from app.models.class_ import Class_, ClassSubject, ClassTeacher
from app.models.lesson import Lesson, LessonStudent
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.routes.lessons_shared import OPEN_ENDED_MAX_OCCURRENCES, _compute_recurring_dates
from app.services.migrations import resolve_alembic_paths, run_alembic_upgrade
from app.utils.time import utc_now, vn_today
from tests.helpers import get_auth_headers


def _make_unique(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:6]}"


def _seed_academic_fixture(db_session):
    """Create isolated teacher, subject, 2 classes, 2 students, and a parent user."""
    tag = uuid.uuid4().hex[:6]
    teacher = Teacher(
        code=f"GV_M2_{tag}",
        full_name=f"Giáo viên M2 {tag}",
        status="active",
        hourly_rate=250000,
    )
    other_teacher = Teacher(
        code=f"GV_M2O_{tag}",
        full_name=f"Giáo viên Khác {tag}",
        status="active",
        hourly_rate=200000,
    )
    subject = Subject(name=f"Toán M2 {tag}", status="active")
    db_session.add_all([teacher, other_teacher, subject])
    db_session.flush()

    cls1 = Class_(
        code=f"LH_M2A_{tag}",
        name=f"Lớp M2A {tag}",
        fee_type="per_period",
        default_fee=100000,
        status="active",
    )
    cls2 = Class_(
        code=f"LH_M2B_{tag}",
        name=f"Lớp M2B {tag}",
        fee_type="per_session",
        default_fee=150000,
        status="active",
    )
    db_session.add_all([cls1, cls2])
    db_session.flush()

    db_session.add_all([
        ClassTeacher(class_id=cls1.id, teacher_id=teacher.id),
        ClassSubject(class_id=cls1.id, subject_id=subject.id),
        ClassTeacher(class_id=cls2.id, teacher_id=other_teacher.id),
        ClassSubject(class_id=cls2.id, subject_id=subject.id),
    ])

    s1 = Student(code=f"HS_M2A_{tag}", full_name=f"Học sinh A {tag}", status="active")
    s2 = Student(code=f"HS_M2B_{tag}", full_name=f"Học sinh B {tag}", status="active")
    s3_inactive = Student(code=f"HS_M2C_{tag}", full_name=f"Học sinh C {tag}", status="active")
    db_session.add_all([s1, s2, s3_inactive])
    db_session.flush()

    db_session.add_all([
        StudentClass(student_id=s1.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=s2.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=s3_inactive.id, class_id=cls1.id, status="inactive"),
    ])

    teacher_user = User(
        username=f"m2_teacher_{tag}",
        email=f"m2_teacher_{tag}@test.com",
        full_name="M2 Teacher",
        role="teacher",
        teacher_id=teacher.id,
        is_active=True,
        password_hash=get_password_hash("Password123!"),
    )
    other_teacher_user = User(
        username=f"m2_other_teacher_{tag}",
        email=f"m2_other_teacher_{tag}@test.com",
        full_name="M2 Other Teacher",
        role="teacher",
        teacher_id=other_teacher.id,
        is_active=True,
        password_hash=get_password_hash("Password123!"),
    )
    parent_user = User(
        username=f"m2_parent_{tag}",
        email=f"m2_parent_{tag}@test.com",
        full_name="M2 Parent",
        role="parent",
        student_id=s1.id,
        is_active=True,
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_ACADEMIC"]),
        password_hash=get_password_hash("Password123!"),
    )
    db_session.add_all([teacher_user, other_teacher_user, parent_user])
    db_session.commit()

    return {
        "teacher": teacher,
        "other_teacher": other_teacher,
        "subject": subject,
        "cls1": cls1,
        "cls2": cls2,
        "s1": s1,
        "s2": s2,
        "s3_inactive": s3_inactive,
        "teacher_user": teacher_user,
        "other_teacher_user": other_teacher_user,
        "parent_user": parent_user,
    }


def test_migration_d3e4f5a6b7c8_dedup_and_two_way(tmp_path):
    """Alembic upgrade deduplicates active (lesson_id, student_id) and enforces partial unique index."""
    db_file = tmp_path / "m2_alembic_test.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    ini_path, script_dir = resolve_alembic_paths()

    def _build_cfg(connection) -> Config:
        cfg = Config(str(ini_path))
        cfg.set_main_option("script_location", str(script_dir))
        cfg.set_main_option("sqlalchemy.url", db_url)
        cfg.attributes["connection"] = connection
        return cfg

    engine = sa.create_engine(db_url)
    try:
        # Initialize schema via production startup helper, then downgrade to previous head on the SAME temp engine
        run_alembic_upgrade(engine)
        with engine.begin() as conn:
            alembic_command.downgrade(_build_cfg(conn), "c2d3e4f5a6b7")

        # Insert duplicate active attendance rows directly before d3e4f5a6b7c8
        with engine.begin() as conn:
            conn.execute(sa.text("INSERT INTO classes (id, code, name, fee_type, default_fee, status, created_at, updated_at) VALUES (1, 'C1', 'Class 1', 'per_session', 100000, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
            conn.execute(sa.text("INSERT INTO students (id, code, full_name, status, created_at, updated_at) VALUES (1, 'S1', 'Student 1', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
            conn.execute(sa.text("INSERT INTO lessons (id, class_id, date, start_time, end_time, status, created_at, updated_at) VALUES (1, 1, '2026-05-01', '08:00:00', '09:30:00', 'scheduled', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
            conn.execute(sa.text("INSERT INTO attendance (id, lesson_id, student_id, status, deleted_at, created_at, updated_at) VALUES (10, 1, 1, 'absent', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
            conn.execute(sa.text("INSERT INTO attendance (id, lesson_id, student_id, status, deleted_at, created_at, updated_at) VALUES (11, 1, 1, 'present', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
            conn.execute(sa.text("INSERT INTO attendance (id, lesson_id, student_id, status, deleted_at, created_at, updated_at) VALUES (12, 1, 1, 'late', '2026-05-01 00:00:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))

        # Upgrade to head (d3e4f5a6b7c8) on the temp engine
        with engine.begin() as conn:
            alembic_command.upgrade(_build_cfg(conn), "head")

        with engine.connect() as conn:
            active_rows = conn.execute(
                sa.text("SELECT id, status FROM attendance WHERE lesson_id = 1 AND student_id = 1 AND deleted_at IS NULL ORDER BY id")
            ).fetchall()
            # Keeps latest id=11, soft-deleted id=10
            assert active_rows == [(11, "present")]

            # Inserting another active duplicate must fail with IntegrityError
            failed = False
            try:
                with engine.begin() as write_conn:
                    write_conn.execute(
                        sa.text("INSERT INTO attendance (lesson_id, student_id, status, deleted_at, created_at, updated_at) VALUES (1, 1, 'late', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")
                    )
            except sa.exc.IntegrityError:
                failed = True
            assert failed, "Partial unique index must reject duplicate active attendance"

        # Downgrade and re-upgrade cleanly on the temp engine
        with engine.begin() as conn:
            alembic_command.downgrade(_build_cfg(conn), "c2d3e4f5a6b7")
        with engine.begin() as conn:
            alembic_command.upgrade(_build_cfg(conn), "head")
    finally:
        engine.dispose()


def test_parent_idor_isolation_across_lessons_students_and_attendance(client, db_session):
    """Parents must never see classmates' PII, classmates' attendance, or private makeup lessons."""
    fx = _seed_academic_fixture(db_session)
    admin_h = get_auth_headers("admin")
    parent_h = get_auth_headers(fx["parent_user"].username)
    past_day = (vn_today() - timedelta(days=2)).isoformat()

    # Create normal lesson with both s1 and s2
    l_res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": past_day,
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "student_ids": [fx["s1"].id, fx["s2"].id],
        },
    )
    assert l_res.status_code == 200, l_res.text
    lesson_id = l_res.json()["id"]

    # Record attendance for both s1 (present) and s2 (absent)
    att_res = client.post(
        "/attendance/bulk",
        headers=admin_h,
        json={
            "lesson_id": lesson_id,
            "records": [
                {"student_id": fx["s1"].id, "status": "present"},
                {"student_id": fx["s2"].id, "status": "absent"},
            ],
        },
    )
    assert att_res.status_code == 200, att_res.text

    # Create private makeup lesson ONLY for s2 in cls1
    mk_res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": past_day,
            "start_time": "10:00",
            "end_time": "11:30",
            "periods": 2,
            "makeup_for_lesson_id": lesson_id,
            "student_ids": [fx["s2"].id],
        },
    )
    assert mk_res.status_code == 200, mk_res.text
    makeup_id = mk_res.json()["id"]

    # 1. GET /attendance/lesson/{id} for parent returns ONLY s1
    p_att = client.get(f"/attendance/lesson/{lesson_id}", headers=parent_h)
    assert p_att.status_code == 200, p_att.text
    assert [row["student_id"] for row in p_att.json()] == [fx["s1"].id]

    # 2. GET /lessons/{id}/students for parent returns ONLY s1
    p_students = client.get(f"/lessons/{lesson_id}/students", headers=parent_h)
    assert p_students.status_code == 200, p_students.text
    assert [row["id"] for row in p_students.json()] == [fx["s1"].id]

    # 3. GET /lessons for parent redacts classmate student_ids & hides s2's private makeup
    p_lessons = client.get(f"/lessons?date={past_day}", headers=parent_h)
    assert p_lessons.status_code == 200, p_lessons.text
    p_lesson_ids = [row["id"] for row in p_lessons.json()]
    assert lesson_id in p_lesson_ids
    assert makeup_id not in p_lesson_ids
    target_row = next(r for r in p_lessons.json() if r["id"] == lesson_id)
    assert target_row["student_ids"] == [fx["s1"].id]

    # 4. Direct GET /lessons/{makeup_id} for parent must be 403
    assert client.get(f"/lessons/{makeup_id}", headers=parent_h).status_code == 403

    # 5. Probing ?student_id=<s2> as parent must be 403
    assert client.get(f"/lessons?student_id={fx['s2'].id}", headers=parent_h).status_code == 403

    # 6. GET /attendance/stats without params returns ONLY s1's stats (1 present, 0 absent)
    p_stats = client.get("/attendance/stats", headers=parent_h)
    assert p_stats.status_code == 200, p_stats.text
    assert p_stats.json()["present"] == 1
    assert p_stats.json()["absent"] == 0


def test_patch_lesson_homework_rbac_and_audit(client, db_session):
    """Teachers with MANAGE_ATTENDANCE can update homework on their assigned lesson only."""
    fx = _seed_academic_fixture(db_session)
    admin_h = get_auth_headers("admin")
    teacher_h = get_auth_headers(fx["teacher_user"].username)
    other_teacher_h = get_auth_headers(fx["other_teacher_user"].username)
    parent_h = get_auth_headers(fx["parent_user"].username)
    accountant_h = get_auth_headers("accountant_test")

    lesson_res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": vn_today().isoformat(),
            "start_time": "14:00",
            "end_time": "15:30",
            "periods": 2,
        },
    )
    assert lesson_res.status_code == 200
    lesson_id = lesson_res.json()["id"]

    # Assigned teacher succeeds
    ok_res = client.patch(
        f"/lessons/{lesson_id}/homework",
        headers=teacher_h,
        json={"homework_assigned": True, "homework_notes": "Làm bài 1-5 trang 42"},
    )
    assert ok_res.status_code == 200, ok_res.text
    body = ok_res.json()
    assert body["homework_assigned"] is True
    assert body["homework_notes"] == "Làm bài 1-5 trang 42"

    # Audit log recorded
    audit = db_session.query(AuditLog).filter(
        AuditLog.action == "lesson.homework_update",
        AuditLog.entity_id == lesson_id,
    ).first()
    assert audit is not None

    # Unassigned teacher, parent, accountant get 403
    assert client.patch(
        f"/lessons/{lesson_id}/homework",
        headers=other_teacher_h,
        json={"homework_assigned": False},
    ).status_code == 403
    assert client.patch(
        f"/lessons/{lesson_id}/homework",
        headers=parent_h,
        json={"homework_assigned": False},
    ).status_code == 403
    assert client.patch(
        f"/lessons/{lesson_id}/homework",
        headers=accountant_h,
        json={"homework_assigned": False},
    ).status_code == 403

    # Cancelled lesson rejects homework update with 400
    client.put(f"/lessons/{lesson_id}", headers=admin_h, json={"status": "cancelled"})
    assert client.patch(
        f"/lessons/{lesson_id}/homework",
        headers=teacher_h,
        json={"homework_assigned": True},
    ).status_code == 400


def test_series_delete_preserves_protected_and_bulk_delete_blocks_protected(client, db_session):
    """Series delete preserves protected lessons; bulk-delete rejects protected lessons; invalid scope -> 400."""
    fx = _seed_academic_fixture(db_session)
    admin_h = get_auth_headers("admin")
    start_d = (vn_today() - timedelta(days=14)).isoformat()

    res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": start_d,
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "is_recurring": True,
            "recurrence_type": "daily",
            "repeat_interval": 1,
            "end_type": "after_count",
            "end_count": 3,
        },
    )
    assert res.status_code == 200, res.text
    series_id = res.json()["series_id"]
    lessons = db_session.query(Lesson).filter(
        Lesson.series_id == series_id,
        Lesson.deleted_at.is_(None),
    ).order_by(Lesson.date.asc()).all()
    assert len(lessons) == 3
    l1, l2, l3 = lessons

    # Mark l1 as attended (protected)
    att_res = client.post(
        "/attendance/bulk",
        headers=admin_h,
        json={"lesson_id": l1.id, "records": [{"student_id": fx["s1"].id, "status": "present"}]},
    )
    assert att_res.status_code == 200, att_res.text

    # Invalid delete_scope -> 400
    assert client.delete(f"/lessons/{l2.id}?delete_scope=invalid", headers=admin_h).status_code == 400

    # Bulk-delete including protected l1 -> 400 atomic rejection
    bulk_del = client.post("/lessons/bulk-delete", headers=admin_h, json=[l1.id, l2.id])
    assert bulk_del.status_code == 400

    # Non-pattern all_series PUT from l2 must NOT overwrite protected l1
    upd_res = client.put(
        f"/lessons/{l2.id}",
        headers=admin_h,
        json={"update_scope": "all_series", "location": "Phòng 999"},
    )
    assert upd_res.status_code == 200, upd_res.text
    db_session.expire_all()
    assert db_session.get(Lesson, l1.id).location != "Phòng 999"
    assert db_session.get(Lesson, l2.id).location == "Phòng 999"
    assert db_session.get(Lesson, l3.id).location == "Phòng 999"

    # Series delete all_series from l2 preserves protected l1 (detached) & deletes l2, l3
    del_res = client.delete(f"/lessons/{l2.id}?delete_scope=all_series", headers=admin_h)
    assert del_res.status_code == 200, del_res.text
    del_body = del_res.json()
    assert del_body["deleted_count"] == 2
    assert del_body["preserved_protected_count"] == 1

    db_session.expire_all()
    l1_after = db_session.get(Lesson, l1.id)
    assert l1_after.deleted_at is None
    assert l1_after.series_id is None
    assert db_session.get(Lesson, l2.id).deleted_at is not None
    assert db_session.get(Lesson, l3.id).deleted_at is not None


def test_attendance_validation_and_lesson_billing_sync(client, db_session):
    """Attendance blocks rescheduled & inactive members; cancelling attended lesson syncs tuition."""
    fx = _seed_academic_fixture(db_session)
    admin_h = get_auth_headers("admin")
    past_day = (vn_today() - timedelta(days=1)).isoformat()

    # Create rescheduled lesson -> attendance blocked
    resched = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": past_day,
            "start_time": "16:00",
            "end_time": "17:00",
            "periods": 1,
            "status": "rescheduled",
        },
    )
    assert resched.status_code == 200
    assert client.post(
        "/attendance/bulk",
        headers=admin_h,
        json={"lesson_id": resched.json()["id"], "records": [{"student_id": fx["s1"].id, "status": "present"}]},
    ).status_code == 400

    # Create scheduled lesson -> inactive StudentClass s3 not in LessonStudent is rejected
    sched = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": past_day,
            "start_time": "17:30",
            "end_time": "19:00",
            "periods": 2,
            "student_ids": [fx["s1"].id],
        },
    )
    assert sched.status_code == 200
    lesson_id = sched.json()["id"]
    assert client.post(
        "/attendance/bulk",
        headers=admin_h,
        json={"lesson_id": lesson_id, "records": [{"student_id": fx["s3_inactive"].id, "status": "present"}]},
    ).status_code == 400

    # Mark s1 present -> invoice created with 2 * 100000 = 200000
    assert client.post(
        "/attendance/bulk",
        headers=admin_h,
        json={"lesson_id": lesson_id, "records": [{"student_id": fx["s1"].id, "status": "present"}]},
    ).status_code == 200
    period = past_day[:7]
    inv = db_session.query(TuitionInvoice).filter(
        TuitionInvoice.student_id == fx["s1"].id,
        TuitionInvoice.class_id == fx["cls1"].id,
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
    ).first()
    assert inv is not None
    assert inv.base_amount == 200000

    # Update periods 2 -> 3 -> tuition automatically recalculates to 300000
    upd_periods = client.put(f"/lessons/{lesson_id}", headers=admin_h, json={"periods": 3})
    assert upd_periods.status_code == 200, upd_periods.text
    db_session.expire_all()
    inv_upd = db_session.query(TuitionInvoice).filter(TuitionInvoice.id == inv.id).first()
    assert inv_upd.deleted_at is None
    assert float(inv_upd.base_amount) == 300000.0

    # Cancel the lesson -> unpaid auto-generated invoice is soft-deleted (no phantom debt)
    cancel_res = client.put(f"/lessons/{lesson_id}", headers=admin_h, json={"status": "cancelled"})
    assert cancel_res.status_code == 200, cancel_res.text
    db_session.expire_all()
    inv_after = db_session.query(TuitionInvoice).filter(TuitionInvoice.id == inv.id).first()
    assert inv_after.deleted_at is not None


def test_makeup_recurrence_payrate_schema_and_accountant_guards(client, db_session):
    """Check makeup integrity, monthly day-31 math, open-ended cap, single pay rate, schema literals & accountant 403."""
    fx = _seed_academic_fixture(db_session)
    admin_h = get_auth_headers("admin")
    accountant_h = get_auth_headers("accountant_test")
    future_day = (vn_today() + timedelta(days=5)).isoformat()

    # 1. Invalid literal status/mode rejected with 422
    assert client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": future_day,
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "status": "invalid_status",
        },
    ).status_code == 422

    # 2. Single completed lesson captures teacher_pay_rate snapshot
    comp_res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": future_day,
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "status": "completed",
        },
    )
    assert comp_res.status_code == 200, comp_res.text
    comp_db = db_session.get(Lesson, comp_res.json()["id"])
    assert comp_db.teacher_pay_rate == 250000

    # 3. Makeup integrity: cannot change class_id, cannot convert to recurring, cannot sync-students-from-class
    mk_res = client.post(
        "/lessons",
        headers=admin_h,
        json={
            "class_id": fx["cls1"].id,
            "date": future_day,
            "start_time": "10:00",
            "end_time": "11:30",
            "periods": 2,
            "makeup_for_lesson_id": comp_db.id,
            "student_ids": [fx["s1"].id],
        },
    )
    assert mk_res.status_code == 200, mk_res.text
    mk_id = mk_res.json()["id"]

    assert client.put(f"/lessons/{mk_id}", headers=admin_h, json={"class_id": fx["cls2"].id}).status_code == 400
    assert client.put(f"/lessons/{comp_db.id}", headers=admin_h, json={"class_id": fx["cls2"].id}).status_code == 400
    assert client.put(
        f"/lessons/{mk_id}",
        headers=admin_h,
        json={"is_recurring": True, "recurrence_type": "weekly", "repeat_days": [1]},
    ).status_code == 400
    assert client.post(f"/lessons/{mk_id}/sync-students-from-class", headers=admin_h).status_code == 400

    # 4. Accountant blocked from preview-recurring & preview-scope
    assert client.post(
        "/lessons/preview-recurring",
        headers=accountant_h,
        json={
            "date": future_day,
            "start_time": "08:00",
            "end_time": "09:30",
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1],
            "end_type": "after_count",
            "end_count": 3,
        },
    ).status_code == 403
    assert client.post(
        f"/lessons/{comp_db.id}/preview-scope",
        headers=accountant_h,
        json={"update_scope": "single"},
    ).status_code == 403

    # 5. Monthly recurrence preserves anchor day 31 across months (Jan 31 -> Feb 28 -> Mar 31 -> Apr 30)
    monthly_dates = _compute_recurring_dates(
        start_date=date(2027, 1, 31),
        recurrence_type="monthly",
        repeat_interval=1,
        repeat_days=None,
        end_type="after_count",
        end_date=None,
        end_count=4,
    )
    assert monthly_dates == [date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31), date(2027, 4, 30)]

    # 6. Open-ended recurrence from far past is safely bounded by OPEN_ENDED_MAX_OCCURRENCES
    bounded = _compute_recurring_dates(
        start_date=date(2010, 1, 1),
        recurrence_type="daily",
        repeat_interval=1,
        repeat_days=None,
        end_type="never",
        end_date=None,
        end_count=None,
    )
    assert len(bounded) <= OPEN_ENDED_MAX_OCCURRENCES
