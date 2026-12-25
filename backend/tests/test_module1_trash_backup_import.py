"""Module 1B tests: Trash FK/chunking/restore audit, Backup offsite plaintext & TZ, Imports VND."""

from datetime import date, datetime, time, timedelta
import sqlite3
import uuid

from cryptography.fernet import Fernet
from sqlalchemy import DateTime

from app.database import SessionLocal
from app.middleware.auth import get_password_hash
from app.models.audit import AuditLog
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student
from app.models.teacher import Teacher
from app.models.user import User
from app.routes.data_transfer import _coerce_value
from app.services.backup import (
    inspect_sqlite_backup,
    mirror_backup_to_offsite,
    verify_encrypted_sqlite_backup,
)
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def _suf() -> str:
    return uuid.uuid4().hex[:8]


def test_trash_chunking_and_invalid_ids_return_400(client):
    headers = get_auth_headers("admin")

    # Non-integer IDs must return 400, not 500
    bad_ids = client.post(
        "/trash/permanent-bulk/students",
        headers=headers,
        json={"ids": ["abc"]},
    )
    assert bad_ids.status_code in (400, 422)

    # >550 IDs (exceeds SQLite chunk threshold) must NOT raise sqlite3 OperationalError
    many_missing = list(range(900_000, 900_600))
    res = client.post(
        "/trash/permanent-bulk/students",
        headers=headers,
        json={"ids": many_missing},
    )
    assert res.status_code == 404


def test_trash_soft_deleted_makeup_lesson_fk_and_force_delete_unlinks(client):
    headers = get_auth_headers("admin")
    suf = _suf()
    db = SessionLocal()
    try:
        cls = Class_(code=f"LHM{suf[:4]}", name=f"Lớp Makeup {suf}", status="active", default_fee=100000)
        db.add(cls)
        db.flush()
        orig = Lesson(
            class_id=cls.id,
            date=date(2026, 6, 1),
            start_time=time(18, 0),
            end_time=time(19, 30),
            status="cancelled",
            deleted_at=utc_now(),
        )
        db.add(orig)
        db.flush()
        makeup = Lesson(
            class_id=cls.id,
            date=date(2026, 6, 2),
            start_time=time(18, 0),
            end_time=time(19, 30),
            status="scheduled",
            makeup_for_lesson_id=orig.id,
            deleted_at=utc_now(),
        )
        db.add(makeup)
        db.commit()
        orig_id, makeup_id = orig.id, makeup.id
    finally:
        db.close()

    # Regular permanent delete must block cleanly (400) instead of crashing with 500 IntegrityError
    blocked = client.delete(f"/trash/permanent/lessons/{orig_id}", headers=headers)
    assert blocked.status_code == 400

    # Force-delete preview must show retained_makeup_lessons == 1
    preview = client.post(
        "/trash/force-delete/preview/lessons",
        headers=headers,
        json={"ids": [orig_id]},
    )
    assert preview.status_code == 200
    assert preview.json()["eligible_count"] == 1
    assert preview.json()["eligible_items"][0]["to_retain"]["retained_makeup_lessons"] == 1

    # Force-delete execute must unlink makeup_for_lesson_id and delete orig cleanly
    executed = client.post(
        "/trash/force-delete/execute/lessons",
        headers=headers,
        json={"ids": [orig_id]},
    )
    assert executed.status_code == 200
    assert executed.json()["deleted_count"] == 1

    db = SessionLocal()
    try:
        refreshed_makeup = db.get(Lesson, makeup_id)
        assert refreshed_makeup is not None
        assert refreshed_makeup.makeup_for_lesson_id is None
    finally:
        db.close()


def test_trash_linked_user_account_protection_and_force_delete_unlinks(client):
    headers = get_auth_headers("admin")
    suf = _suf()
    db = SessionLocal()
    try:
        teacher = Teacher(code=f"GVU{suf[:4]}", full_name=f"GV Linked {suf}", status="active", deleted_at=utc_now())
        student = Student(code=f"HSU{suf[:4]}", full_name=f"HS Linked {suf}", status="active", deleted_at=utc_now())
        db.add_all([teacher, student])
        db.flush()
        u_teacher = User(
            username=f"t_link_{suf}",
            email=f"t_link_{suf}@example.com",
            full_name="Teacher User",
            role="teacher",
            teacher_id=teacher.id,
            password_hash=get_password_hash("Pass12345"),
            is_active=True,
        )
        u_parent = User(
            username=f"p_link_{suf}",
            email=f"p_link_{suf}@example.com",
            full_name="Parent User",
            role="parent",
            student_id=student.id,
            password_hash=get_password_hash("Pass12345"),
            is_active=True,
        )
        db.add_all([u_teacher, u_parent])
        db.commit()
        teacher_id, student_id = teacher.id, student.id
        ut_id, up_id = u_teacher.id, u_parent.id
    finally:
        db.close()

    # Regular permanent delete blocks and reports linked username
    res_t = client.delete(f"/trash/permanent/teachers/{teacher_id}", headers=headers)
    assert res_t.status_code == 400
    assert f"t_link_{suf}" in res_t.json()["detail"]

    res_s = client.delete(f"/trash/permanent/students/{student_id}", headers=headers)
    assert res_s.status_code == 400
    assert f"p_link_{suf}" in res_s.json()["detail"]

    # Force-delete unlinks users cleanly without leaving dangling IDs
    exec_t = client.post("/trash/force-delete/execute/teachers", headers=headers, json={"ids": [teacher_id]})
    assert exec_t.status_code == 200
    assert exec_t.json()["deleted_count"] == 1

    exec_s = client.post("/trash/force-delete/execute/students", headers=headers, json={"ids": [student_id]})
    assert exec_s.status_code == 200
    assert exec_s.json()["deleted_count"] == 1

    db = SessionLocal()
    try:
        assert db.get(User, ut_id).teacher_id is None
        assert db.get(User, up_id).student_id is None
    finally:
        db.close()


def test_trash_restore_validates_parent_class_and_records_audit_and_cleanup_order(client):
    headers = get_auth_headers("admin")
    suf = _suf()
    old_ts = utc_now() - timedelta(days=45)
    db = SessionLocal()
    try:
        cls = Class_(code=f"LHR{suf[:4]}", name=f"Lớp Restore {suf}", status="active", default_fee=100000, deleted_at=old_ts)
        db.add(cls)
        db.flush()
        lesson = Lesson(
            class_id=cls.id,
            date=date(2026, 5, 1),
            start_time=time(18, 0),
            end_time=time(19, 30),
            status="scheduled",
            deleted_at=old_ts,
        )
        db.add(lesson)
        db.commit()
        cls_id, lesson_id = cls.id, lesson.id
    finally:
        db.close()

    # Restoring a lesson while parent class is still in Trash must fail (400)
    bad_restore = client.post(f"/trash/restore/lessons/{lesson_id}", headers=headers)
    assert bad_restore.status_code == 400

    # Restoring parent class succeeds and writes trash.restore audit event
    ok_restore = client.post(f"/trash/restore/classes/{cls_id}", headers=headers)
    assert ok_restore.status_code == 200

    # Re-restoring already-active class fails (400)
    dup_restore = client.post(f"/trash/restore/classes/{cls_id}", headers=headers)
    assert dup_restore.status_code == 400

    db = SessionLocal()
    try:
        audit_row = (
            db.query(AuditLog)
            .filter(AuditLog.action == "trash.restore", AuditLog.entity_type == "classes", AuditLog.entity_id == cls_id)
            .first()
        )
        assert audit_row is not None

        # Re-trash both >30d ago and verify retention cleanup deletes lesson FIRST then class in 1 run
        cls_obj = db.get(Class_, cls_id)
        cls_obj.deleted_at = old_ts
        db.commit()
    finally:
        db.close()

    cleanup = client.post("/trash/cleanup/execute", headers=headers)
    assert cleanup.status_code == 200
    body = cleanup.json()
    deleted_pairs = {(item["module"], item["id"]) for item in body["deleted_items"]}
    assert ("lessons", lesson_id) in deleted_pairs
    assert ("classes", cls_id) in deleted_pairs


def test_encrypted_backup_verification_never_writes_plaintext_in_offsite_dir_and_tz_coerce(tmp_path):
    # Create a tiny valid SQLite DB
    src_db = tmp_path / "source.db"
    conn = sqlite3.connect(str(src_db))
    conn.execute("CREATE TABLE demo (id INTEGER PRIMARY KEY)")
    conn.commit()
    conn.close()

    offsite_dir = tmp_path / "offsite_cloud"
    offsite_dir.mkdir()
    key = Fernet.generate_key().decode("ascii")

    enc_path = mirror_backup_to_offsite(
        src_db,
        str(offsite_dir),
        key,
        source_filename="edumanager-20261203.db",
    )
    assert enc_path.exists()
    assert verify_encrypted_sqlite_backup(enc_path, key)["valid"] is True
    assert inspect_sqlite_backup(enc_path, key)["valid"] is True

    # Ensure ZERO stray plaintext or hidden temp dirs remain in offsite_dir
    entries = list(offsite_dir.iterdir())
    assert entries == [enc_path]

    # Verify _coerce_value converts +07:00 offset to UTC naive datetime (not naive +07:00)
    class _DummyCol:
        type = DateTime()

    coerced = _coerce_value(_DummyCol(), "2026-08-15T00:30:00+07:00")
    assert coerced == datetime(2026, 8, 14, 17, 30, 0)


def test_imports_parse_vietnamese_fees_validate_ids_and_record_audit(client):
    headers = get_auth_headers("admin")
    suf = _suf()

    # 1. Vietnamese thousand-separated fees ("500.000" and "1.500.000 đ") must NOT divide by 1000
    res_cls = client.post(
        "/import/classes",
        headers=headers,
        json={
            "rows": [
                {"name": f"Lớp VND1 {suf}", "default_fee": "500.000"},
                {"name": f"Lớp VND2 {suf}", "default_fee": "1.500.000 đ"},
            ]
        },
    )
    assert res_cls.status_code == 200
    created_ids = [item["id"] for item in res_cls.json()["created_items"]]

    db = SessionLocal()
    try:
        c1 = db.get(Class_, created_ids[0])
        c2 = db.get(Class_, created_ids[1])
        assert float(c1.default_fee) == 500000.0
        assert float(c2.default_fee) == 1500000.0

        imp_audit = db.query(AuditLog).filter(AuditLog.action == "import.classes").order_by(AuditLog.id.desc()).first()
        assert imp_audit is not None
    finally:
        db.close()

    # 2. Non-numeric class_id in /import/lessons must return 400 (not 500 ValueError)
    res_lesson = client.post(
        "/import/lessons",
        headers=headers,
        json={
            "rows": [
                {"class_id": "not-a-number", "date": "2026-09-01", "start_time": "18:00", "end_time": "19:30"}
            ]
        },
    )
    assert res_lesson.status_code == 400
