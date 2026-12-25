"""Regression tests for organization settings migration, RBAC, and receipt wiring."""

from __future__ import annotations

import json
from alembic.config import Config
from alembic.script import ScriptDirectory
import sqlalchemy as sa

from app.models.audit import AuditLog
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.middleware.auth import get_password_hash
from app.services.migrations import resolve_alembic_paths, run_alembic_upgrade
from tests.helpers import get_auth_headers


def test_organization_settings_migration_has_single_linear_head(tmp_path):
    ini_path, script_dir = resolve_alembic_paths()
    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(script_dir))
    script_directory = ScriptDirectory.from_config(cfg)
    heads = script_directory.get_heads()
    assert len(heads) == 1
    revisions = [rev.revision for rev in script_directory.walk_revisions()]
    assert "b1c2d3e4f5a6" in revisions
    assert "c2d3e4f5a6b7" in revisions
    assert "d3e4f5a6b7c8" in revisions

    db_file = tmp_path / "edumanager_pytest.db"
    test_engine = sa.create_engine(f"sqlite:///{db_file.as_posix()}")
    try:
        run_alembic_upgrade(test_engine)
        with test_engine.connect() as conn:
            inspector = sa.inspect(conn)
            assert inspector.has_table("organization_settings")
            cols = {col["name"] for col in inspector.get_columns("organization_settings")}
            assert {
                "center_name",
                "hotline",
                "address",
                "email",
                "default_currency",
                "bank_name",
                "bank_account_number",
                "bank_account_holder",
                "transfer_syntax",
                "updated_by",
            }.issubset(cols)
    finally:
        test_engine.dispose()


def test_organization_settings_crud_rbac_audit_and_receipt(client, db_session):
    default_res = client.get("/settings/organization", headers=get_auth_headers("accountant_test"))
    assert default_res.status_code == 200, default_res.text
    default_body = default_res.json()
    assert default_body["center_name"] == "Trung tâm EduManager"
    assert default_body["bank_account_number"] is None

    # Non-admin users and restricted admins without VIEW_SYSTEM cannot update settings.
    for role_username in ("accountant_test", "teacher_test", "staff_test"):
        forbidden = client.put(
            "/settings/organization",
            headers=get_auth_headers(role_username),
            json={"center_name": "Unauthorized Center"},
        )
        assert forbidden.status_code == 403, (role_username, forbidden.status_code)

    restricted_admin = User(
        username="org_restricted_admin",
        email="org_restricted_admin@test.com",
        full_name="Org Restricted Admin",
        role="admin",
        is_active=True,
        password_hash=get_password_hash("Password123!"),
        permissions_json=json.dumps(["VIEW_DASHBOARD"]),
    )
    db_session.add(restricted_admin)
    db_session.commit()
    try:
        restricted_put = client.put(
            "/settings/organization",
            headers=get_auth_headers("org_restricted_admin"),
            json={"center_name": "No View System"},
        )
        assert restricted_put.status_code == 403

        updated = client.put(
            "/settings/organization",
            headers=get_auth_headers("admin"),
            json={
                "center_name": "Trung tâm Toán Học Ánh Dương",
                "hotline": "0909 888 777",
                "address": "45 Lê Lợi, Q1, TP.HCM",
                "email": "anhduong@edu.vn",
                "default_currency": "VND",
                "bank_name": "Vietcombank",
                "bank_account_number": "0071001234567",
                "bank_account_holder": "NGUYEN VAN A",
                "transfer_syntax": "[Mã HS] [Họ tên] HP [Kỳ]",
            },
        )
        assert updated.status_code == 200, updated.text
        body = updated.json()
        assert body["center_name"] == "Trung tâm Toán Học Ánh Dương"
        assert body["bank_account_number"] == "0071001234567"

        persisted = client.get("/settings/organization", headers=get_auth_headers("admin")).json()
        assert persisted["center_name"] == "Trung tâm Toán Học Ánh Dương"
        assert persisted["bank_name"] == "Vietcombank"

        audit = db_session.query(AuditLog).filter(
            AuditLog.action == "settings.organization_update"
        ).order_by(AuditLog.id.desc()).first()
        assert audit is not None
        assert "Ánh Dương" in (audit.summary or "")

        invoice = TuitionInvoice(
            student_id=1,
            class_id=1,
            period="2028-10",
            base_amount=600000,
            discount=0,
            surcharge=0,
            total_due=600000,
            total_paid=0,
            remaining=600000,
            status="unpaid",
        )
        db_session.add(invoice)
        db_session.commit()
        payment_res = client.post(
            "/tuition/payments",
            headers=get_auth_headers("admin"),
            json={
                "invoice_id": invoice.id,
                "student_id": 1,
                "amount": 600000,
                "method": "transfer",
            },
        )
        assert payment_res.status_code == 200, payment_res.text
        payment_id = payment_res.json()["id"]

        receipt_json = client.get(f"/tuition/payments/{payment_id}/receipt", headers=get_auth_headers("admin"))
        assert receipt_json.status_code == 200
        assert receipt_json.json()["organization"]["center_name"] == "Trung tâm Toán Học Ánh Dương"
        assert receipt_json.json()["organization"]["bank_account_number"] == "0071001234567"

        receipt_html = client.get(f"/tuition/payments/{payment_id}/receipt/html", headers=get_auth_headers("admin"))
        assert receipt_html.status_code == 200
        assert "Trung tâm Toán Học Ánh Dương" in receipt_html.text
        assert "0071001234567" in receipt_html.text
        assert "BIÊN LAI THU HỌC PHÍ" in receipt_html.text
    finally:
        db_session.query(User).filter(User.username == "org_restricted_admin").delete(synchronize_session=False)
        db_session.commit()
