import os
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from sqlalchemy.orm import Session

from app.logger import user_id_var
from app.models.audit import AuditLog
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.tuition import TuitionInvoice, TuitionMessageTemplate, TuitionPayment, TuitionPaymentIntent
from cryptography.fernet import Fernet
from app.services.backup import (
    create_sqlite_backup,
    list_offsite_backups,
    list_sqlite_backups,
)
from app.services.outlook_graph import _build_event_body
from app.utils.time import vn_now, vn_today
from tests.helpers import get_auth_headers


def test_vn_timezone_helpers_return_naive_vn_time():
    now = vn_now()
    today = vn_today()
    assert isinstance(now, datetime)
    assert now.tzinfo is None
    assert isinstance(today, date)
    assert abs((now.date() - today).days) <= 1


def test_tuition_get_endpoints_do_not_commit(client, db_session, monkeypatch):
    cls = Class_(code="GET_RO_CLS", name="Get Readonly Class", default_fee=500000, fee_type="monthly")
    student = Student(code="GET_RO_STU", full_name="Get Readonly Student", status="active")
    db_session.add_all([cls, student])
    db_session.flush()
    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))

    invoice = TuitionInvoice(
        student_id=student.id,
        class_id=cls.id,
        period="2026-08",
        base_amount=500000,
        discount=0,
        surcharge=0,
        total_due=500000,
        total_paid=0,
        remaining=500000,
        due_date=None,
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.flush()
    payment = TuitionPayment(
        invoice_id=invoice.id,
        student_id=student.id,
        amount=100000,
        payment_date=datetime(2026, 8, 15, 10, 0, 0),
        method="cash",
        receipt_number=None,
    )
    intent = TuitionPaymentIntent(
        invoice_id=invoice.id,
        student_id=student.id,
        amount=100000,
        provider="bank_transfer",
        token="ro-intent-token-123",
        status="pending",
        expires_at=datetime(2020, 1, 1, 0, 0, 0),
    )
    db_session.add_all([payment, intent])
    db_session.commit()

    commits = []
    orig_commit = Session.commit

    def tracked_commit(self, *args, **kwargs):
        commits.append(True)
        return orig_commit(self, *args, **kwargs)

    monkeypatch.setattr(Session, "commit", tracked_commit)
    headers = get_auth_headers("admin")

    r1 = client.get("/tuition/invoices?period=2026-08", headers=headers)
    r2 = client.get(f"/tuition/invoices/{invoice.id}", headers=headers)
    r3 = client.get("/tuition/students/summary?period=2026-08", headers=headers)
    r4 = client.get("/tuition/debts", headers=headers)
    r5 = client.get("/tuition/message-templates", headers=headers)
    r6 = client.get(f"/tuition/payments/{payment.id}/receipt", headers=headers)
    r7 = client.get(f"/tuition/payments/{payment.id}/receipt/html", headers=headers)
    r8 = client.get(f"/tuition/payment-intents/{intent.token}", headers=headers)

    for res in (r1, r2, r3, r4, r5, r6, r7, r8):
        assert res.status_code == 200, res.text
    assert commits == [], f"Unexpected commits inside GET endpoints: {len(commits)}"
    assert r2.json()["due_date"] == "2026-08-31"
    assert r8.json()["status"] == "expired"
    assert r6.json()["receipt_number"].startswith("PT-")


def test_backup_listing_does_not_write_to_os_temp(tmp_path, monkeypatch):
    source_db = tmp_path / "source.db"
    import sqlite3
    from app.config import settings

    conn = sqlite3.connect(str(source_db))
    conn.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY)")
    conn.commit()
    conn.close()

    backup_dir = tmp_path / "backups"
    offsite_dir = tmp_path / "offsite"
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(settings, "BACKUP_ENCRYPTION_KEY", key)
    created = create_sqlite_backup(
        f"sqlite:///{source_db.as_posix()}",
        str(backup_dir),
        offsite_directory=str(offsite_dir),
        encryption_key=key,
        encrypt_local=True,
    )
    assert created is not None

    with patch.object(tempfile, "NamedTemporaryFile", side_effect=AssertionError("Should not write temp file")):
        local_list = list_sqlite_backups(str(backup_dir))
        offsite_list = list_offsite_backups(str(offsite_dir), key)

    assert len(local_list) == 1 and local_list[0]["valid"] is True
    assert len(offsite_list) == 1 and offsite_list[0]["valid"] is True


def test_student_fk_validation_and_soft_deactivate_enrollment(client, db_session):
    headers = get_auth_headers("admin")

    bad_create = client.post(
        "/students/",
        headers=headers,
        json={"full_name": "Invalid FK Student", "class_ids": [999999]},
    )
    assert bad_create.status_code == 400

    create_res = client.post(
        "/students/",
        headers=headers,
        json={"full_name": "Enroll Toggle Student", "class_ids": [1]},
    )
    assert create_res.status_code == 200, create_res.text
    student_id = create_res.json()["id"]

    # Remove from class 1 -> soft-deactivated instead of deleted
    upd_remove = client.put(
        f"/students/{student_id}",
        headers=headers,
        json={"class_ids": []},
    )
    assert upd_remove.status_code == 200
    assert upd_remove.json()["class_ids"] == []
    sc_row = db_session.query(StudentClass).filter(
        StudentClass.student_id == student_id,
        StudentClass.class_id == 1,
    ).one()
    assert sc_row.deleted_at is not None
    assert sc_row.status == "inactive"

    # Re-enroll in class 1 -> reactivated cleanly without unique violation
    upd_add = client.put(
        f"/students/{student_id}",
        headers=headers,
        json={"class_ids": [1]},
    )
    assert upd_add.status_code == 200
    assert upd_add.json()["class_ids"] == [1]
    db_session.refresh(sc_row)
    assert sc_row.deleted_at is None
    assert sc_row.status == "active"


def test_teacher_fk_validation_and_subjects_audit_logs(client, db_session):
    headers = get_auth_headers("admin")

    bad_teacher = client.post(
        "/teachers/",
        headers=headers,
        json={"full_name": "Bad Subject Teacher", "subject_ids": [888888]},
    )
    assert bad_teacher.status_code == 400

    sbj_create = client.post(
        "/subjects/",
        headers=headers,
        json={"name": "Môn Audit P2", "grades": [10, 10, 11]},
    )
    assert sbj_create.status_code == 200, sbj_create.text
    sbj_id = sbj_create.json()["id"]
    assert sbj_create.json()["grades"] == [10, 11]

    sbj_upd = client.put(f"/subjects/{sbj_id}", headers=headers, json={"notes": "Updated"})
    assert sbj_upd.status_code == 200
    sbj_del = client.delete(f"/subjects/{sbj_id}", headers=headers)
    assert sbj_del.status_code == 200
    sbj_res = client.post(f"/subjects/restore/{sbj_id}", headers=headers)
    assert sbj_res.status_code == 200

    actions = {
        row.action
        for row in db_session.query(AuditLog).filter(
            AuditLog.entity_type == "subject",
            AuditLog.entity_id == sbj_id,
        ).all()
    }
    assert {"subject.create", "subject.update", "subject.delete", "subject.restore"}.issubset(actions)


def test_import_lessons_rejects_missing_class_and_invalid_times(client):
    headers = get_auth_headers("admin")

    missing_cls = client.post(
        "/import/lessons",
        headers=headers,
        json={"rows": [{"date": "2026-10-15", "start_time": "14:00", "end_time": "15:30"}]},
    )
    assert missing_cls.status_code == 400

    invalid_time = client.post(
        "/import/lessons",
        headers=headers,
        json={"rows": [{"class_id": 1, "date": "2026-10-15", "start_time": "25:99", "end_time": "26:00"}]},
    )
    assert invalid_time.status_code == 400

    inverted_time = client.post(
        "/import/lessons",
        headers=headers,
        json={"rows": [{"class_id": 1, "date": "2026-10-15", "start_time": "16:00", "end_time": "15:00"}]},
    )
    assert inverted_time.status_code == 400


def test_tuition_restore_skips_active_conflict_and_bulk_create_partial_skips(client, db_session):
    headers = get_auth_headers("admin")

    cls_valid = Class_(code="P2_VALID", name="P2 Valid Fee", default_fee=600000, fee_type="monthly")
    cls_nofee = Class_(code="P2_NOFEE", name="P2 Missing Fee", default_fee=None, fee_type="monthly")
    stu_a = Student(code="P2_ST_A", full_name="Student A", status="active")
    stu_b = Student(code="P2_ST_B", full_name="Student B", status="active")
    db_session.add_all([cls_valid, cls_nofee, stu_a, stu_b])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=stu_a.id, class_id=cls_valid.id, status="active"),
        StudentClass(student_id=stu_b.id, class_id=cls_nofee.id, status="active"),
    ])
    db_session.commit()

    # Multi-class bulk-create skips cls_nofee instead of aborting cls_valid
    bulk_res = client.post(
        "/tuition/invoices/bulk-create",
        headers=headers,
        json={"period": "2026-11"},
    )
    assert bulk_res.status_code == 200, bulk_res.text
    bulk_data = bulk_res.json()
    assert bulk_data["created_count"] >= 1
    assert bulk_data["skipped_count"] >= 1
    assert "P2 Missing Fee" in bulk_data["skipped_classes"]

    # Create a deleted conflicting invoice for stu_a + cls_valid + 2026-11
    deleted_conflict = TuitionInvoice(
        student_id=stu_a.id,
        class_id=cls_valid.id,
        period="2026-11",
        base_amount=600000,
        discount=0,
        surcharge=0,
        total_due=600000,
        total_paid=0,
        remaining=600000,
        status="unpaid",
        deleted_at=datetime(2026, 11, 2, 0, 0, 0),
    )
    db_session.add(deleted_conflict)
    db_session.commit()

    restore_res = client.post(
        "/tuition/period-data/restore",
        headers=headers,
        json={"period": "2026-11", "include_tuition": True, "include_attendance": False, "confirm": True},
    )
    assert restore_res.status_code == 200, restore_res.text
    assert restore_res.json()["skipped"]["invoices"] >= 1


def test_outlook_event_body_escapes_html_and_user_id_context_resets(client):
    body = _build_event_body(
        lesson_date=date(2026, 10, 20),
        start_time=datetime.strptime("17:30", "%H:%M").time(),
        end_time=datetime.strptime("19:00", "%H:%M").time(),
        class_name="<script>alert(1)</script>",
        class_code="C1",
        teacher_name="GV <b>Test</b>",
        subject_name="Toán & Lý",
        location="P.101",
        mode="offline",
        online_link=None,
        notes="<img src=x onerror=alert(2)>",
        lesson_id=42,
    )
    html_content = body["body"]["content"]
    assert "<script>" not in html_content
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html_content
    assert "&lt;img src=x onerror=alert(2)&gt;" in html_content

    tok = user_id_var.set("outer-sentinel")
    try:
        res = client.get("/auth/me", headers=get_auth_headers("admin"))
        assert res.status_code == 200
        assert user_id_var.get() == "outer-sentinel"
    finally:
        user_id_var.reset(tok)
