import json

from fastapi.testclient import TestClient

from tests.helpers import get_auth_headers


def test_business_data_export_and_merge_import(client: TestClient):
    exported = client.get("/data-transfer/export", headers=get_auth_headers())
    assert exported.status_code == 200
    assert exported.headers["content-type"].startswith("application/json")

    payload = exported.json()
    assert payload["format"] == "EduManager Data Backup"
    assert "users" not in payload["tables"]
    assert "password_hash" not in json.dumps(payload)
    assert "students" in payload["tables"]
    assert "lessons" in payload["tables"]
    assert len(payload["checksum_sha256"]) == 64

    imported = client.post(
        "/data-transfer/import",
        headers=get_auth_headers(),
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert imported.status_code == 200, imported.text
    result = imported.json()
    assert result["success"] is True
    assert result["total_rows"] == payload["total_rows"]


def test_business_data_import_rejects_modified_checksum(client: TestClient):
    exported = client.get("/data-transfer/export", headers=get_auth_headers())
    assert exported.status_code == 200
    payload = exported.json()
    payload["tables"]["students"]["rows"][0]["full_name"] = "Dữ liệu đã bị sửa"

    imported = client.post(
        "/data-transfer/import",
        headers=get_auth_headers(),
        files={"file": ("tampered.json", json.dumps(payload).encode("utf-8"), "application/json")},
    )
    assert imported.status_code == 400
    assert "checksum" in imported.json()["detail"].lower()


def test_business_data_preview_validates_without_writing(client: TestClient):
    exported = client.get("/data-transfer/export", headers=get_auth_headers())
    assert exported.status_code == 200

    preview = client.post(
        "/data-transfer/preview",
        headers=get_auth_headers(),
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["format"] == "EduManager Data Backup"
    assert body["total_rows"] > 0
    assert body["tables"]["students"] >= 1
    assert body["would_create"] >= 0
    assert body["would_update"] >= 1
    assert body["table_details"]["students"]["existing"] >= 1


def test_business_data_preview_rejects_invalid_row_id(client: TestClient):
    exported = client.get("/data-transfer/export", headers=get_auth_headers())
    assert exported.status_code == 200
    payload = exported.json()
    payload["tables"]["students"]["rows"][0]["id"] = "not-a-number"
    payload["checksum_sha256"] = None

    preview = client.post(
        "/data-transfer/preview",
        headers=get_auth_headers(),
        files={"file": ("invalid.json", json.dumps(payload).encode("utf-8"), "application/json")},
    )
    assert preview.status_code == 400
    assert "ID" in preview.json()["detail"]


def test_restore_backup_endpoint_closes_session_and_records_audit_on_fresh_session(client: TestClient, db_session, tmp_path, monkeypatch):
    from app.config import settings
    from app.database import SessionLocal
    from app.models.audit import AuditLog
    from app.services.backup import create_sqlite_backup

    backup_dir = tmp_path / "backups"
    monkeypatch.setenv("EDUMANAGER_AUTO_BACKUP_DIR", str(backup_dir))
    monkeypatch.delenv("EDUMANAGER_OFFSITE_BACKUP_DIR", raising=False)
    monkeypatch.setattr(settings, "LOCAL_BACKUP_ENCRYPTION", False)
    monkeypatch.setattr(settings, "BACKUP_OFFSITE_DIRECTORY", None)
    monkeypatch.setattr(settings, "AUTO_BACKUP_MIN_FREE_SPACE_BYTES", 0)

    snapshot = create_sqlite_backup(settings.DATABASE_URL, str(backup_dir))
    assert snapshot is not None

    resp = client.post(
        f"/data-transfer/backups/{snapshot.name}/restore",
        headers=get_auth_headers("admin"),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["success"] is True
    assert body["restored"] == snapshot.name
    assert body["safety_backup"]

    with SessionLocal() as fresh_db:
        audit = fresh_db.query(AuditLog).filter(
            AuditLog.action == "data.restore_backup",
            AuditLog.username == "admin",
        ).order_by(AuditLog.id.desc()).first()
        assert audit is not None
        assert snapshot.name in (audit.summary or "")


def test_export_import_includes_tuition_workflow_tables_and_sanitizes_user_fks(client: TestClient, db_session):
    from datetime import date
    from app.routes.data_transfer import _payload_checksum
    from app.models.tuition import (
        TuitionInvoice,
        TuitionMessageTemplate,
        TuitionNoticeHistory,
        TuitionPaymentIntent,
        TuitionReminder,
    )

    invoice = TuitionInvoice(
        student_id=1,
        class_id=1,
        period="2028-09",
        base_amount=500000,
        discount=0,
        surcharge=0,
        total_due=500000,
        total_paid=0,
        remaining=500000,
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.flush()

    template = TuitionMessageTemplate(
        name="Mẫu Test Data Transfer",
        category="tuition",
        content="Học phí kỳ {ky_hoc}",
        is_default=False,
        is_active=True,
        created_by=1,
        updated_by=1,
    )
    db_session.add(template)
    db_session.flush()

    intent = TuitionPaymentIntent(
        invoice_id=invoice.id,
        student_id=1,
        amount=500000,
        provider="bank_transfer",
        token="dt-intent-token-1",
        status="pending",
        created_by=1,
    )
    reminder = TuitionReminder(
        invoice_id=invoice.id,
        student_id=1,
        reminder_type="collection",
        channel="in_app",
        scheduled_for=date(2028, 9, 20),
        subject="Nhắc học phí",
        message="Nội dung nhắc học phí",
        status="queued",
        dedupe_key="dt-reminder-1",
    )
    notice = TuitionNoticeHistory(
        student_id=1,
        period="2028-09",
        template_id=template.id,
        created_by=1,
        student_code_snapshot="S001",
        student_name_snapshot="Test Student",
        content="Thông báo học phí kỳ 09/2028",
        status="draft",
    )
    db_session.add_all([intent, reminder, notice])
    db_session.commit()

    exported = client.get("/data-transfer/export", headers=get_auth_headers("admin"))
    assert exported.status_code == 200, exported.text
    payload = exported.json()

    for table_name in (
        "tuition_payment_intents",
        "tuition_reminders",
        "tuition_message_templates",
        "tuition_notice_history",
    ):
        assert table_name in payload["tables"], table_name
        assert len(payload["tables"][table_name]["rows"]) >= 1

    # Simulate destination machine missing the original creator user_id.
    payload["tables"]["tuition_message_templates"]["rows"][0]["created_by"] = 999999
    payload["tables"]["tuition_notice_history"]["rows"][0]["created_by"] = 999999
    payload["checksum_sha256"] = _payload_checksum(payload)

    db_session.query(TuitionNoticeHistory).delete()
    db_session.query(TuitionReminder).delete()
    db_session.query(TuitionPaymentIntent).delete()
    db_session.query(TuitionMessageTemplate).delete()
    db_session.commit()

    imported = client.post(
        "/data-transfer/import",
        headers=get_auth_headers("admin"),
        files={"file": ("backup.json", json.dumps(payload).encode("utf-8"), "application/json")},
    )
    assert imported.status_code == 200, imported.text

    db_session.expire_all()
    assert db_session.query(TuitionPaymentIntent).filter(TuitionPaymentIntent.token == "dt-intent-token-1").count() == 1
    assert db_session.query(TuitionReminder).filter(TuitionReminder.dedupe_key == "dt-reminder-1").count() == 1
    restored_tpl = db_session.query(TuitionMessageTemplate).one()
    restored_notice = db_session.query(TuitionNoticeHistory).one()
    assert restored_tpl.created_by is None
    assert restored_notice.created_by is None


def test_sync_postgres_sequences_executes_setval_for_imported_tables():
    from types import SimpleNamespace
    from app.routes.data_transfer import _sync_postgres_sequences

    executed = []

    class _FakeResult:
        def __init__(self, value):
            self._value = value

        def scalar(self):
            return self._value

    class _FakePgSession:
        def get_bind(self):
            return SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))

        def execute(self, stmt, params=None):
            sql_text = str(stmt)
            executed.append((sql_text, params))
            if "pg_get_serial_sequence" in sql_text:
                return _FakeResult(f"{params['table_name']}_id_seq")
            if "setval" in sql_text:
                return _FakeResult(params["val"])
            return _FakeResult(42)

    synced = _sync_postgres_sequences(_FakePgSession(), ["students", "tuition_notice_history", "unknown_table"])
    assert synced == 2
    setval_calls = [(sql, params) for sql, params in executed if "setval" in sql]
    assert setval_calls == [
        ("SELECT setval(:seq_name, :val, :is_called)", {"seq_name": "students_id_seq", "val": 42, "is_called": True}),
        ("SELECT setval(:seq_name, :val, :is_called)", {"seq_name": "tuition_notice_history_id_seq", "val": 42, "is_called": True}),
    ]
