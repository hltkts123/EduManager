from app.services.totp import make_code
from tests.helpers import get_auth_headers
from app.utils.time import utc_now


def test_login_lockout_after_repeated_failures(client):
    try:
        for _ in range(5):
            response = client.post("/auth/login", json={"username": "admin", "password": "wrong-password"})
            assert response.status_code == 400
        locked = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        assert locked.status_code == 423
    finally:
        from app.database import SessionLocal
        from app.models.user import User
        db = SessionLocal()
        admin = db.query(User).filter(User.username == "admin").one()
        admin.failed_login_attempts = 0
        admin.locked_until = None
        db.commit()
        db.close()


def test_optional_totp_requires_code_and_can_be_disabled(client):
    setup = client.post("/auth/2fa/setup", headers=get_auth_headers())
    assert setup.status_code == 200
    secret = setup.json()["secret"]

    confirmed = client.post(
        "/auth/2fa/confirm",
        headers=get_auth_headers(),
        json={"password": "admin123", "code": make_code(secret)},
    )
    assert confirmed.status_code == 200

    missing_code = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
    assert missing_code.status_code == 401
    with_code = client.post(
        "/auth/login",
        json={"username": "admin", "password": "admin123", "otp": make_code(secret)},
    )
    assert with_code.status_code == 200

    disabled = client.post(
        "/auth/2fa/disable",
        headers=get_auth_headers(),
        json={"password": "admin123", "code": make_code(secret)},
    )
    assert disabled.status_code == 200


def test_two_factor_secret_is_protected_and_recovery_code_is_one_time(client):
    setup = client.post("/auth/2fa/setup", headers=get_auth_headers())
    assert setup.status_code == 200
    secret = setup.json()["secret"]

    confirmed = client.post(
        "/auth/2fa/confirm",
        headers=get_auth_headers(),
        json={"password": "admin123", "code": make_code(secret)},
    )
    assert confirmed.status_code == 200
    recovery_code = confirmed.json()["recovery_codes"][0]

    from app.database import SessionLocal
    from app.models.user import User

    db = SessionLocal()
    admin = db.query(User).filter(User.username == "admin").one()
    assert admin.two_factor_secret.startswith("enc:v1:")
    db.close()

    login = client.post(
        "/auth/login",
        json={"username": "admin", "password": "admin123", "otp": recovery_code},
    )
    assert login.status_code == 200
    reused = client.post(
        "/auth/login",
        json={"username": "admin", "password": "admin123", "otp": recovery_code},
    )
    assert reused.status_code == 401

    disabled = client.post(
        "/auth/2fa/disable",
        headers=get_auth_headers(),
        json={"password": "admin123", "code": make_code(secret)},
    )
    assert disabled.status_code == 200


def test_admin_permission_override_is_enforced(client):
    created = client.post(
        "/users/",
        headers=get_auth_headers(),
        json={
            "username": "restricted_admin",
            "email": "restricted-admin@test.com",
            "full_name": "Restricted Admin",
            "role": "admin",
            "password": "restricted123",
            "permissions": ["VIEW_DASHBOARD"],
        },
    )
    assert created.status_code == 201, created.text
    login = client.post("/auth/login", json={"username": "restricted_admin", "password": "restricted123"})
    assert login.status_code == 200
    denied = client.get("/users/", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
    assert denied.status_code == 403


def test_user_can_revoke_existing_sessions(client):
    headers = get_auth_headers("teacher_test")
    response = client.post(
        "/auth/revoke-sessions",
        headers=headers,
        json={"current_password": "testpassword123"},
    )
    assert response.status_code == 200
    assert client.get("/auth/me", headers=headers).status_code == 401

    # Keep the shared test fixture reusable for the remaining security tests.
    from app.database import SessionLocal
    from app.models.user import User
    from app.utils.time import utc_now

    db = SessionLocal()
    teacher = db.query(User).filter(User.username == "teacher_test").one()
    teacher.password_changed_at = utc_now()
    db.commit()
    db.close()


def test_admin_can_unlock_temporarily_locked_account(client):
    from app.database import SessionLocal
    from app.models.user import User

    db = SessionLocal()
    target = db.query(User).filter(User.username == "teacher_test").one()
    target_id = target.id
    target.failed_login_attempts = 5
    target.locked_until = utc_now()
    db.commit()
    db.close()

    response = client.post(f"/users/{target_id}/unlock", headers=get_auth_headers("admin"))
    assert response.status_code == 200

    db = SessionLocal()
    target = db.query(User).filter(User.username == "teacher_test").one()
    assert target.failed_login_attempts == 0
    assert target.locked_until is None
    db.close()


def test_corrupted_two_factor_secret_does_not_500_and_recovery_code_works(client):
    from app.database import SessionLocal
    from app.models.user import User
    from app.services.secret_storage import SecretDecryptionError, reveal_secret

    try:
        reveal_secret("enc:v1:invalid-corrupted-cipher")
        raise AssertionError("Expected SecretDecryptionError for invalid enc:v1 token")
    except SecretDecryptionError:
        pass

    setup = client.post("/auth/2fa/setup", headers=get_auth_headers("admin"))
    assert setup.status_code == 200
    secret = setup.json()["secret"]

    confirmed = client.post(
        "/auth/2fa/confirm",
        headers=get_auth_headers("admin"),
        json={"password": "admin123", "code": make_code(secret)},
    )
    assert confirmed.status_code == 200
    recovery_codes = confirmed.json()["recovery_codes"]

    db = SessionLocal()
    try:
        admin = db.query(User).filter(User.username == "admin").one()
        admin.two_factor_secret = "enc:v1:corrupted-or-wrong-key-secret"
        db.commit()

        bad_otp = client.post("/auth/login", json={"username": "admin", "password": "admin123", "otp": "123456"})
        assert bad_otp.status_code == 401

        recovered_login = client.post(
            "/auth/login",
            json={"username": "admin", "password": "admin123", "otp": recovery_codes[0]},
        )
        assert recovered_login.status_code == 200, recovered_login.text

        bad_disable = client.post(
            "/auth/2fa/disable",
            headers=get_auth_headers("admin"),
            json={"password": "admin123", "code": "000000"},
        )
        assert bad_disable.status_code == 400

        disabled_with_recovery = client.post(
            "/auth/2fa/disable",
            headers=get_auth_headers("admin"),
            json={"password": "admin123", "code": recovery_codes[1]},
        )
        assert disabled_with_recovery.status_code == 200, disabled_with_recovery.text
        assert disabled_with_recovery.json()["enabled"] is False
    finally:
        admin = db.query(User).filter(User.username == "admin").one()
        admin.two_factor_enabled = False
        admin.two_factor_secret = None
        admin.two_factor_recovery_codes = None
        admin.failed_login_attempts = 0
        admin.locked_until = None
        db.commit()
        db.close()
