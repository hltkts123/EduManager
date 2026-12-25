from app.middleware.auth import verify_password
from app.models.user import User
from app.services.desktop_bootstrap import ensure_initial_desktop_admin


class _Query:
    def __init__(self, count):
        self._count = count

    def count(self):
        return self._count


class _FakeSession:
    def __init__(self, user_count):
        self.user_count = user_count
        self.added = []
        self.commits = 0

    def query(self, model):
        assert model is User
        return _Query(self.user_count)

    def add(self, value):
        self.added.append(value)

    def commit(self):
        self.commits += 1


def test_initial_desktop_admin_is_created_only_for_empty_database(monkeypatch):
    monkeypatch.setenv("EDUMANAGER_INITIAL_ADMIN_PASSWORD", "admin123")

    empty_db = _FakeSession(user_count=0)
    assert ensure_initial_desktop_admin(empty_db) is True
    assert len(empty_db.added) == 1
    assert empty_db.commits == 1

    admin = empty_db.added[0]
    assert admin.username == "admin"
    assert admin.role == "admin"
    assert admin.is_active is True
    assert verify_password("admin123", admin.password_hash)

    existing_db = _FakeSession(user_count=1)
    assert ensure_initial_desktop_admin(existing_db) is False
    assert existing_db.added == []
    assert existing_db.commits == 0


def test_initial_desktop_admin_defers_to_setup_wizard_without_env_password(monkeypatch):
    """Mục 2 SEC-02: thiếu EDUMANAGER_INITIAL_ADMIN_PASSWORD thì không tự tạo admin.

    Mật khẩu sinh ngẫu nhiên không thể lấy lại được sẽ khóa người dùng khỏi chính
    máy của họ, nên DB trống phải chờ luồng Onboarding qua giao diện.
    """
    monkeypatch.delenv("EDUMANAGER_INITIAL_ADMIN_PASSWORD", raising=False)

    empty_db = _FakeSession(user_count=0)
    assert ensure_initial_desktop_admin(empty_db) is False
    assert empty_db.added == []
    assert empty_db.commits == 0

    monkeypatch.setenv("EDUMANAGER_INITIAL_ADMIN_PASSWORD", "   ")
    whitespace_db = _FakeSession(user_count=0)
    assert ensure_initial_desktop_admin(whitespace_db) is False
    assert whitespace_db.added == []
    assert whitespace_db.commits == 0


def test_desktop_static_dir_serves_index_html_and_respects_cookie_secure_override(client, tmp_path, monkeypatch):
    from fastapi import Response
    from app import main
    from app.config import settings
    from app.routes import auth as auth_routes

    monkeypatch.delenv("EDUMANAGER_STATIC_DIR", raising=False)
    root_api = client.get("/")
    assert root_api.status_code == 200
    assert root_api.json()["message"] == "EduManager API is running"

    dist_dir = tmp_path / "dist"
    dist_dir.mkdir()
    (dist_dir / "index.html").write_text("<html><body>EduManager Desktop</body></html>", encoding="utf-8")
    monkeypatch.setenv("EDUMANAGER_STATIC_DIR", str(dist_dir))

    root_spa = client.get("/")
    assert root_spa.status_code == 200
    assert "EduManager Desktop" in root_spa.text
    assert "Content-Security-Policy" in root_spa.headers
    csp = root_spa.headers["Content-Security-Policy"]
    assert "script-src 'self';" in csp
    assert "'unsafe-inline'" not in csp.split("script-src", 1)[1].split(";", 1)[0]

    resolved = main._desktop_static_dir()
    assert resolved == dist_dir.resolve()
    (dist_dir / "assets").mkdir()
    (dist_dir / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")
    asset_resp = main._serve_desktop_static_asset(resolved, "assets/app.js")
    assert asset_resp.path == (resolved / "assets" / "app.js")

    # Loopback desktop sets ENVIRONMENT=production + AUTH_COOKIE_SECURE=false so
    # Chromium keeps the HttpOnly refresh cookie over http://127.0.0.1:<port>.
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "AUTH_COOKIE_SECURE", False)
    response = Response()
    auth_routes._set_refresh_cookie(response, "refresh-token-value")
    set_cookie = response.headers.get("set-cookie", "")
    assert "HttpOnly" in set_cookie
    assert "SameSite=lax" in set_cookie
    assert "; Secure" not in set_cookie


def test_desktop_entry_parent_watchdog_detects_live_and_dead_pids():
    import os
    import subprocess
    import sys
    import desktop_entry

    assert desktop_entry._is_parent_alive(os.getpid()) is True

    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait(timeout=5)
    assert desktop_entry._is_parent_alive(child.pid) is False
    assert desktop_entry._is_parent_alive(0) is False
    assert desktop_entry._is_parent_alive(-1) is False
