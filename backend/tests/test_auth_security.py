import calendar
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from fastapi.testclient import TestClient
from jose import jwt

from app.main import app
from app.database import SessionLocal, get_db
from app.models.user import User
from app.models.teacher import Teacher
from app.config import settings
from app.services import encryption
from app.utils.time import to_utc_timestamp, utc_now
from tests.helpers import get_test_token, get_auth_headers

# Key từng bị hard-code trong encryption.py trước TASK-SEC-01. Nó đã bị lộ và
# không còn được phép xuất hiện trong mã nguồn hay được dùng để giải mã.
BURNED_FALLBACK_KEY = b"ZmDfcTF7_60GrrY167zsiPd67pEvs0aGOv2oasOM1Pg="

class TestAuthSecurity(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_01_unauthenticated_request_rejected(self):
        """Endpoints without valid Bearer token should return 401 Unauthorized."""
        res = self.client.get("/students")
        self.assertEqual(res.status_code, 401)
        self.assertIn("detail", res.json())

    def test_02_authenticated_request_succeeds(self):
        """Endpoints with valid admin Bearer token should succeed."""
        self.client.headers.update(get_auth_headers("admin"))
        res = self.client.get("/students")
        self.assertEqual(res.status_code, 200)

    def test_03_login_endpoint_is_public(self):
        """POST /auth/login must be publicly accessible without token."""
        res = self.client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("access_token", data)
        self.assertEqual(data["token_type"], "bearer")

    def test_04_outlook_callback_is_public(self):
        """GET /outlook/connect/callback must NOT require authentication."""
        # When called without code and state, it should return 400 Bad Request, NOT 401 Unauthorized
        res = self.client.get("/outlook/connect/callback")
        self.assertEqual(res.status_code, 400)
        self.assertNotEqual(res.status_code, 401)

    def test_05_register_without_auth_when_users_exist(self):
        """POST /auth/register without token when users exist in DB should return 401."""
        res = self.client.post("/auth/register", json={
            "username": "qa_unauth_user",
            "email": "qa_unauth@example.com",
            "password": "password123",
            "full_name": "QA Unauth",
            "role": "teacher"
        })
        self.assertEqual(res.status_code, 401)

    def test_06_register_with_non_admin_auth_fails(self):
        """POST /auth/register with non-admin token should return 403 Forbidden."""
        self.client.headers.update(get_auth_headers("teacher_test"))
        res = self.client.post("/auth/register", json={
            "username": "qa_teacher_created",
            "email": "qa_teacher_created@example.com",
            "password": "password123",
            "full_name": "QA Teacher Created",
            "role": "teacher",
            "teacher_id": 1,
        })
        self.assertEqual(res.status_code, 403)

    def test_07_register_with_admin_auth_succeeds(self):
        """POST /auth/register with admin token should succeed."""
        db = SessionLocal()
        try:
            # Clean up prior test user if exists
            db.query(User).filter(User.username == "qa_admin_created").delete(synchronize_session=False)
            db.commit()

            registration_teacher = Teacher(
                code="T_AUTH_REGISTER",
                full_name="Registration Teacher",
                status="active",
            )
            db.add(registration_teacher)
            db.commit()
            db.refresh(registration_teacher)

            self.client.headers.update(get_auth_headers("admin"))
            res = self.client.post("/auth/register", json={
                "username": "qa_admin_created",
                "email": "qa_admin_created@example.com",
                "password": "password123",
                "full_name": "QA Admin Created",
                "role": "teacher",
                "teacher_id": registration_teacher.id,
            })
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertEqual(data["username"], "qa_admin_created")
            self.assertEqual(data["role"], "teacher")

            # Clean up QA user
            db.query(User).filter(User.username == "qa_admin_created").delete(synchronize_session=False)
            db.query(Teacher).filter(Teacher.code == "T_AUTH_REGISTER").delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_08_login_refresh_rotates_cookie_and_detects_reuse(self):
        """Refresh cookies are HttpOnly, single-use, and family-revoking on reuse."""
        login = self.client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(login.status_code, 200)
        set_cookie = login.headers.get("set-cookie", "")
        self.assertIn(f"{settings.AUTH_COOKIE_NAME}=", set_cookie)
        self.assertIn("HttpOnly", set_cookie)
        old_token = self.client.cookies.get(settings.AUTH_COOKIE_NAME)
        self.assertTrue(old_token)

        refreshed = self.client.post("/auth/refresh")
        self.assertEqual(refreshed.status_code, 200)
        new_token = self.client.cookies.get(settings.AUTH_COOKIE_NAME)
        self.assertTrue(new_token)
        self.assertNotEqual(old_token, new_token)

        # Replaying the rotated value revokes the complete token family.
        self.client.cookies.set(settings.AUTH_COOKIE_NAME, old_token, path="/")
        replay = self.client.post("/auth/refresh")
        self.assertEqual(replay.status_code, 401)

        self.client.cookies.set(settings.AUTH_COOKIE_NAME, new_token, path="/")
        family_revoked = self.client.post("/auth/refresh")
        self.assertEqual(family_revoked.status_code, 401)

    def test_09_logout_revokes_refresh_cookie(self):
        login = self.client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(login.status_code, 200)
        logout = self.client.post("/auth/logout")
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(self.client.post("/auth/refresh").status_code, 401)

    # ------------------------------------------------------------------
    # TASK-SEC-01
    # ------------------------------------------------------------------

    def _token_with_iat(self, username: str, issued_at: float) -> dict:
        """Mint an access token whose iat is pinned to an explicit UTC epoch."""
        token = jwt.encode(
            {
                "sub": username,
                "iat": issued_at,
                "exp": to_utc_timestamp(utc_now() + timedelta(hours=1)),
            },
            settings.SECRET_KEY,
            algorithm="HS256",
        )
        return {"Authorization": f"Bearer {token}"}

    def _set_password_changed_at(self, username: str, value):
        db = SessionLocal()
        try:
            user = db.query(User).filter(User.username == username).first()
            original = user.password_changed_at
            user.password_changed_at = value
            db.commit()
            return original
        finally:
            db.close()

    def test_10_token_issued_before_password_change_is_revoked(self):
        """Mục 1: iat trước password_changed_at -> /auth/me trả 401.

        Phép so sánh phải dùng epoch UTC chuẩn. Công thức cũ
        ``password_changed_at.timestamp()`` hiểu datetime naive UTC theo giờ
        địa phương, nên trên máy UTC+7 mọi token bị coi là cũ hơn 7 giờ và
        người dùng bị thu hồi phiên oan.
        """
        changed_at = utc_now()
        original = self._set_password_changed_at("admin", changed_at)
        try:
            headers = self._token_with_iat("admin", to_utc_timestamp(changed_at) - 60)
            res = self.client.get("/auth/me", headers=headers)
            self.assertEqual(res.status_code, 401)
            self.assertIn("hết hiệu lực", res.json()["detail"])
        finally:
            self._set_password_changed_at("admin", original)

    def test_11_token_issued_after_password_change_is_accepted(self):
        """Mục 1: iat sau password_changed_at -> token còn hiệu lực."""
        changed_at = utc_now()
        original = self._set_password_changed_at("admin", changed_at)
        try:
            headers = self._token_with_iat("admin", to_utc_timestamp(changed_at) + 60)
            res = self.client.get("/auth/me", headers=headers)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["username"], "admin")
        finally:
            self._set_password_changed_at("admin", original)

    def test_12_timestamp_helper_is_timezone_invariant(self):
        """Mục 1: naive UTC và aware biểu diễn cùng một thời điểm phải cho cùng epoch UTC."""
        naive_utc = datetime(2026, 11, 6, 3, 0, 0)
        aware_local = datetime(2026, 11, 6, 10, 0, 0, tzinfo=timezone(timedelta(hours=7)))

        self.assertEqual(to_utc_timestamp(naive_utc), to_utc_timestamp(aware_local))
        # naive được hiểu là UTC, không phụ thuộc múi giờ máy chủ
        self.assertEqual(to_utc_timestamp(naive_utc), calendar.timegm(naive_utc.timetuple()))

    def test_13_encryption_never_falls_back_to_burned_hardcoded_key(self):
        """Mục 2: dev/test sinh ephemeral key trong RAM, không dùng key cứng cũ."""
        source = Path(encryption.__file__).read_text(encoding="utf-8")
        self.assertNotIn("ZmDfcTF7", source)

        original_key = settings.ENCRYPTION_KEY
        original_env = settings.ENVIRONMENT
        original_cached = encryption._fernet
        try:
            settings.ENCRYPTION_KEY = None
            settings.ENVIRONMENT = "development"
            encryption._fernet = None
            first = encryption._get_fernet()

            legacy_token = Fernet(BURNED_FALLBACK_KEY).encrypt(b"probe")
            with self.assertRaises(InvalidToken):
                first.decrypt(legacy_token)

            # key tạm phải thật sự sinh lại, không phải một hằng số ẩn định
            encryption._fernet = None
            second = encryption._get_fernet()
            with self.assertRaises(InvalidToken):
                second.decrypt(first.encrypt(b"probe"))
        finally:
            settings.ENCRYPTION_KEY = original_key
            settings.ENVIRONMENT = original_env
            encryption._fernet = original_cached

    def test_14_encryption_requires_key_in_production(self):
        """Mục 2: production thiếu ENCRYPTION_KEY phải chặn, không âm thầm dùng key tạm."""
        original_key = settings.ENCRYPTION_KEY
        original_env = settings.ENVIRONMENT
        original_cached = encryption._fernet
        try:
            settings.ENCRYPTION_KEY = None
            settings.ENVIRONMENT = "production"
            encryption._fernet = None
            with self.assertRaises(RuntimeError):
                encryption._get_fernet()
        finally:
            settings.ENCRYPTION_KEY = original_key
            settings.ENVIRONMENT = original_env
            encryption._fernet = original_cached

    def test_15_setup_status_reflects_user_presence(self):
        """Mục 1 SEC-02B: GET /auth/setup-status công khai, CHỈ trả needs_setup (không lộ total_users)."""
        class _CountQuery:
            def __init__(self, total):
                self._total = total

            def count(self):
                return self._total

        class _CountSession:
            def __init__(self, total):
                self._total = total

            def query(self, model):
                assert model is User
                return _CountQuery(self._total)

        try:
            # Sandbox DB luôn được seed ít nhất một admin, nên DB thật không bao giờ
            # ở trạng thái cần setup; chỉ mô phỏng DB trống bằng dependency override.
            app.dependency_overrides[get_db] = lambda: _CountSession(0)
            res = self.client.get("/auth/setup-status")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json(), {"needs_setup": True})

            app.dependency_overrides[get_db] = lambda: _CountSession(3)
            res = self.client.get("/auth/setup-status")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json(), {"needs_setup": False})
        finally:
            app.dependency_overrides.pop(get_db, None)

        real = self.client.get("/auth/setup-status")
        self.assertEqual(real.status_code, 200)
        self.assertEqual(real.json(), {"needs_setup": False})

    def test_16_cors_allow_headers_admits_bootstrap_token(self):
        """Mục 1 SEC-02B: thiếu header trong allowlist production thì Setup Wizard chết vì preflight.

        Test env chạy ENVIRONMENT=development nên CORSMiddleware dùng "*" (main.py:184-186) —
        không phản ánh cấu hình production. Vì vậy kiểm tra thẳng chuỗi allowlist mà
        main.py:182-185 sẽ split khi bản production khởi động.
        """
        allow_headers = [item.strip().lower() for item in settings.CORS_ALLOW_HEADERS.split(",") if item.strip()]
        self.assertIn("x-edumanager-bootstrap-token", allow_headers)
        self.assertNotIn("*", allow_headers)
        self.assertNotIn("*", [item.strip() for item in settings.CORS_ALLOW_METHODS.split(",") if item.strip()])

    def test_17_logout_revokes_access_token_immediately(self):
        """POST /auth/logout must immediately revoke the session's access token."""
        login = self.client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(login.status_code, 200, login.text)
        token = login.json()["access_token"]
        bearer_headers = {"Authorization": f"Bearer {token}"}

        self.assertEqual(self.client.get("/auth/me", headers=bearer_headers).status_code, 200)

        logout = self.client.post("/auth/logout")
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(self.client.get("/auth/me", headers=bearer_headers).status_code, 401)

        # Bearer-only logout without refresh cookie must also revoke the session family.
        login2 = self.client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(login2.status_code, 200)
        bearer_only_headers = {"Authorization": f"Bearer {login2.json()['access_token']}"}
        bearer_only_client = TestClient(app)
        logout2 = bearer_only_client.post("/auth/logout", headers=bearer_only_headers)
        self.assertEqual(logout2.status_code, 200)
        self.assertEqual(bearer_only_client.get("/auth/me", headers=bearer_only_headers).status_code, 401)

    def test_18_username_normalized_to_lowercase_on_register_and_create(self):
        """Usernames created with uppercase/spaces are stored lowercase and can log in immediately."""
        db = SessionLocal()
        try:
            db.query(User).filter(
                User.username.in_(["mixedcase_reg_user", "MixedCase_Reg_User", "mixedcase_admin_user", "MixedCase_Admin_User"])
            ).delete(synchronize_session=False)
            db.commit()

            admin_headers = get_auth_headers("admin")
            reg = self.client.post(
                "/auth/register",
                headers=admin_headers,
                json={
                    "username": "  MixedCase_Reg_User  ",
                    "email": "mixed_reg@example.com",
                    "password": "Password123",
                    "full_name": "Mixed Reg User",
                    "role": "staff",
                },
            )
            self.assertEqual(reg.status_code, 200, reg.text)
            self.assertEqual(reg.json()["username"], "mixedcase_reg_user")

            dup_reg = self.client.post(
                "/auth/register",
                headers=admin_headers,
                json={
                    "username": "MIXEDCASE_REG_USER",
                    "email": "mixed_reg2@example.com",
                    "password": "Password123",
                    "full_name": "Mixed Reg Dup",
                    "role": "staff",
                },
            )
            self.assertEqual(dup_reg.status_code, 400)

            created = self.client.post(
                "/users/",
                headers=admin_headers,
                json={
                    "username": "  MixedCase_Admin_User ",
                    "email": "mixed_admin@example.com",
                    "password": "Password123",
                    "full_name": "Mixed Admin User",
                    "role": "staff",
                },
            )
            self.assertEqual(created.status_code, 201, created.text)
            self.assertEqual(created.json()["username"], "mixedcase_admin_user")

            login1 = self.client.post("/auth/login", json={"username": "MixedCase_Reg_User", "password": "Password123"})
            self.assertEqual(login1.status_code, 200, login1.text)
            login2 = self.client.post("/auth/login", json={"username": "MIXEDCASE_ADMIN_USER", "password": "Password123"})
            self.assertEqual(login2.status_code, 200, login2.text)
        finally:
            db.query(User).filter(
                User.username.in_(["mixedcase_reg_user", "MixedCase_Reg_User", "mixedcase_admin_user", "MixedCase_Admin_User"])
            ).delete(synchronize_session=False)
            db.commit()
            db.close()
