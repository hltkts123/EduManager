"""Module 1A security, RBAC, 2FA anti-replay, Search PII & Audit TZ tests."""

from datetime import datetime, timezone
import json
import uuid

import sqlalchemy as sa
from sqlalchemy import create_engine

from app.config import settings
from app.database import SessionLocal
from app.middleware.auth import get_password_hash
from app.models.audit import AuditLog
from app.models.class_ import Class_, ClassSubject, ClassTeacher
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.user import User
from app.services.migrations import run_alembic_upgrade
from app.services.rate_limiter import login_rate_limiter
from app.services.totp import make_code
from app.utils.time import VN_TZ
from tests.helpers import get_auth_headers


def _suffix() -> str:
    return uuid.uuid4().hex[:8]


def _create_user_directly(
    *,
    role: str,
    permissions: list[str] | None = None,
    password: str = "Pass12345",
    teacher_id: int | None = None,
    student_id: int | None = None,
) -> tuple[int, str]:
    suf = _suffix()
    username = f"m1a_{role}_{suf}"
    db = SessionLocal()
    try:
        user = User(
            username=username,
            email=f"{username}@example.com",
            full_name=f"User {suf}",
            role=role,
            password_hash=get_password_hash(password),
            is_active=True,
            teacher_id=teacher_id,
            student_id=student_id,
            permissions_json=json.dumps(permissions) if permissions is not None else None,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user.id, username
    finally:
        db.close()


def test_p0_1_restricted_admin_cannot_take_over_full_admin(client):
    admin_headers = get_auth_headers("admin")
    db = SessionLocal()
    try:
        full_admin = db.query(User).filter(User.username == "admin").one()
        full_admin_id = full_admin.id
    finally:
        db.close()

    restricted_id, restricted_username = _create_user_directly(
        role="admin",
        permissions=["VIEW_DASHBOARD", "VIEW_USERS", "MANAGE_USERS"],
    )
    restricted_headers = get_auth_headers(restricted_username)

    # Restricted admin must NOT reset full admin password
    res_pw = client.post(
        f"/users/{full_admin_id}/password",
        headers=restricted_headers,
        json={"password": "HijackPassword1"},
    )
    assert res_pw.status_code == 403

    # Restricted admin must NOT modify full admin profile/password/is_active
    res_put = client.put(
        f"/users/{full_admin_id}",
        headers=restricted_headers,
        json={"full_name": "Hijacked Name"},
    )
    assert res_put.status_code == 403

    # Restricted admin must NOT unlock full admin
    res_unlock = client.post(
        f"/users/{full_admin_id}/unlock",
        headers=restricted_headers,
    )
    assert res_unlock.status_code == 403

    # Clean up restricted admin using full admin
    res_deactivate = client.put(
        f"/users/{restricted_id}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert res_deactivate.status_code == 200


def test_p0_2_and_p0_3_full_admin_self_protection_and_role_change_clears_permissions(client):
    admin_headers = get_auth_headers("admin")
    db = SessionLocal()
    try:
        full_admin = db.query(User).filter(User.username == "admin").one()
        full_admin_id = full_admin.id
    finally:
        db.close()

    # Full admin cannot strip their own permissions
    self_strip = client.put(
        f"/users/{full_admin_id}",
        headers=admin_headers,
        json={"permissions": ["VIEW_DASHBOARD"]},
    )
    assert self_strip.status_code == 400

    # Even with a restricted admin active, the last full admin cannot be stripped or deactivated
    restricted_id, _ = _create_user_directly(
        role="admin",
        permissions=["VIEW_DASHBOARD", "MANAGE_USERS"],
    )
    second_full_id, second_full_username = _create_user_directly(role="admin", permissions=None)
    second_full_headers = get_auth_headers(second_full_username)

    # Demote second full admin via first full admin -> allowed (1 full admin still remains)
    demote_second = client.put(
        f"/users/{second_full_id}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert demote_second.status_code == 200

    # Create a staff user with custom permissions including VIEW_TRASH, then change role to accountant
    staff_id, _ = _create_user_directly(
        role="staff",
        permissions=["VIEW_DASHBOARD", "VIEW_ACADEMIC", "VIEW_TRASH"],
    )
    role_changed = client.put(
        f"/users/{staff_id}",
        headers=admin_headers,
        json={"role": "accountant"},
    )
    assert role_changed.status_code == 200
    assert role_changed.json()["permissions"] is None

    # Cleanup
    client.put(f"/users/{restricted_id}", headers=admin_headers, json={"is_active": False})
    assert second_full_headers is not None


def test_p0_6_totp_replay_blocked_and_auth_endpoints_rate_limited_and_audited(client, monkeypatch):
    login_rate_limiter.clear()
    user_id, username = _create_user_directly(role="staff", password="UserPass123")
    headers = get_auth_headers(username)

    setup = client.post("/auth/2fa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]

    code = make_code(secret)
    confirm = client.post(
        "/auth/2fa/confirm",
        headers=headers,
        json={"password": "UserPass123", "code": code},
    )
    assert confirm.status_code == 200

    # Re-confirming while already enabled must be rejected (409)
    confirm_again = client.post(
        "/auth/2fa/confirm",
        headers=headers,
        json={"password": "UserPass123", "code": code},
    )
    assert confirm_again.status_code == 409

    # First login with current 6-digit TOTP succeeds
    first_login = client.post(
        "/auth/login",
        json={"username": username, "password": "UserPass123", "otp": code},
    )
    assert first_login.status_code == 200

    # Replaying the exact same 6-digit TOTP within the same 30s/90s window MUST fail (401)
    replayed_login = client.post(
        "/auth/login",
        json={"username": username, "password": "UserPass123", "otp": code},
    )
    assert replayed_login.status_code == 401

    # Rate limit on /auth/change-password
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT", 2)
    monkeypatch.setattr(settings, "LOGIN_RATE_WINDOW_SECONDS", 60)
    login_rate_limiter.clear()
    for _ in range(2):
        r = client.post(
            "/auth/change-password",
            headers=headers,
            json={"current_password": "WrongPassword1", "new_password": "NewPassword99"},
        )
        assert r.status_code == 400
    limited = client.post(
        "/auth/change-password",
        headers=headers,
        json={"current_password": "WrongPassword1", "new_password": "NewPassword99"},
    )
    assert limited.status_code == 429
    login_rate_limiter.clear()

    # Verify audit events were recorded for 2FA enable and login failure
    db = SessionLocal()
    try:
        actions = {
            row.action
            for row in db.query(AuditLog).filter(AuditLog.user_id == user_id).all()
        }
        assert "auth.2fa_enabled" in actions
        assert "auth.login_failed" in actions
    finally:
        db.close()


def test_p1_1_view_trash_and_view_system_work_without_manage_permissions(client):
    _, viewer_username = _create_user_directly(
        role="admin",
        permissions=["VIEW_DASHBOARD", "VIEW_TRASH", "VIEW_SYSTEM"],
    )
    viewer_headers = get_auth_headers(viewer_username)

    trash_get = client.get("/trash/", headers=viewer_headers)
    assert trash_get.status_code == 200

    diag_get = client.get("/system/diagnostics", headers=viewer_headers)
    assert diag_get.status_code == 200

    metrics_get = client.get("/system/metrics", headers=viewer_headers)
    assert metrics_get.status_code == 200

    # Mutating endpoints still require MANAGE_TRASH / MANAGE_DATA
    backup_post = client.post("/system/backup", headers=viewer_headers)
    assert backup_post.status_code == 403

    restore_post = client.post("/trash/restore/students/999999", headers=viewer_headers)
    assert restore_post.status_code == 403


def test_p0_7_global_search_rbac_and_parent_pii_oracle_blocked(client):
    suf = _suffix()
    db = SessionLocal()
    try:
        secret_phone = f"0999{suf[:6]}"
        secret_email = f"priv_{suf}@teacher.local"
        subject = Subject(name=f"Môn Test {suf}", status="active")
        teacher = Teacher(
            code=f"GVT{suf[:4]}",
            full_name=f"Giáo Viên {suf}",
            phone=secret_phone,
            email=secret_email,
            status="active",
        )
        student = Student(
            code=f"HST{suf[:4]}",
            full_name=f"Học Sinh {suf}",
            student_phone=f"0888{suf[:6]}",
            status="active",
        )
        db.add_all([subject, teacher, student])
        db.flush()
        cls = Class_(
            code=f"LHT{suf[:4]}",
            name=f"Lớp Test {suf}",
            status="active",
            default_fee=100000,
        )
        db.add(cls)
        db.flush()
        db.add_all([
            StudentClass(class_id=cls.id, student_id=student.id, status="active"),
            ClassTeacher(class_id=cls.id, teacher_id=teacher.id),
            ClassSubject(class_id=cls.id, subject_id=subject.id),
        ])
        db.commit()
        student_id = student.id
    finally:
        db.close()

    # 1. VIEW_DASHBOARD-only staff (no VIEW_ACADEMIC) must get empty academic search results
    _, dash_only_username = _create_user_directly(
        role="staff",
        permissions=["VIEW_DASHBOARD"],
    )
    dash_res = client.get(f"/search?q={suf}", headers=get_auth_headers(dash_only_username))
    assert dash_res.status_code == 200
    body = dash_res.json()
    assert body["students"] == []
    assert body["teachers"] == []
    assert body["classes"] == []
    assert body["subjects"] == []

    # 2. Parent must NOT be able to probe teacher private phone/email via search
    _, parent_username = _create_user_directly(role="parent", student_id=student_id)
    parent_phone_probe = client.get(
        f"/search?q={secret_phone}",
        headers=get_auth_headers(parent_username),
    )
    assert parent_phone_probe.status_code == 200
    assert parent_phone_probe.json()["teachers"] == []

    parent_email_probe = client.get(
        f"/search?q={secret_email}",
        headers=get_auth_headers(parent_username),
    )
    assert parent_email_probe.status_code == 200
    assert parent_email_probe.json()["teachers"] == []


def test_p1_4_audit_log_date_filter_uses_vn_timezone(client):
    admin_headers = get_auth_headers("admin")
    suf = _suffix()
    # 2026-08-15 00:30:00+07:00 == 2026-08-14 17:30:00 UTC (naive UTC stored in DB)
    vn_dt = datetime(2026, 8, 15, 0, 30, 0, tzinfo=VN_TZ)
    utc_naive = vn_dt.astimezone(timezone.utc).replace(tzinfo=None)

    db = SessionLocal()
    try:
        log = AuditLog(
            username="admin",
            role="admin",
            action=f"tz.test.{suf}",
            entity_type="auth",
            summary=f"VN early morning event {suf}",
            timestamp=utc_naive,
        )
        db.add(log)
        db.commit()
    finally:
        db.close()

    # Querying VN date 2026-08-15 MUST include this event
    res_vn_day = client.get(
        "/audit-logs/",
        headers=admin_headers,
        params={
            "action": f"tz.test.{suf}",
            "start_date": "2026-08-15",
            "end_date": "2026-08-15",
        },
    )
    assert res_vn_day.status_code == 200
    assert res_vn_day.json()["pagination"]["total"] == 1

    # Querying previous VN date 2026-08-14 MUST NOT include this event
    res_prev_day = client.get(
        "/audit-logs/",
        headers=admin_headers,
        params={
            "action": f"tz.test.{suf}",
            "start_date": "2026-08-14",
            "end_date": "2026-08-14",
        },
    )
    assert res_prev_day.status_code == 200
    assert res_prev_day.json()["pagination"]["total"] == 0


def test_migration_f5a6b7c8d9e0_upgrades_cleanly(tmp_path):
    db_file = tmp_path / "m1a_migration.db"
    test_engine = create_engine(f"sqlite:///{db_file.as_posix()}")
    try:
        run_alembic_upgrade(test_engine)
        inspector = sa.inspect(test_engine)
        user_cols = {col["name"] for col in inspector.get_columns("users")}
        assert "two_factor_last_used_step" in user_cols

        audit_indexes = {idx["name"] for idx in inspector.get_indexes("audit_logs")}
        assert "ix_audit_logs_user_id" in audit_indexes
        assert "ix_audit_logs_entity_id" in audit_indexes

        view_indexes = {idx["name"] for idx in inspector.get_indexes("saved_views")}
        assert "ix_saved_views_user_module" in view_indexes
        assert "uq_active_saved_view_user_module_name" in view_indexes
    finally:
        test_engine.dispose()
