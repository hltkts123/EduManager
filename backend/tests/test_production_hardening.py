from app.config import settings
from app.services.rate_limiter import login_rate_limiter
from tests.helpers import get_auth_headers


def test_security_headers_are_present(client, monkeypatch):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Cross-Origin-Resource-Policy"] == "same-origin"
    assert response.headers["X-Permitted-Cross-Domain-Policies"] == "none"
    assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"]
    assert "connect-src" in response.headers["Content-Security-Policy"]

    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    production_response = client.get("/health")
    assert production_response.headers["Strict-Transport-Security"].startswith("max-age=")
    monkeypatch.setattr(settings, "ENVIRONMENT", "development")


def test_login_rate_limit_returns_retry_after(client, monkeypatch):
    login_rate_limiter.clear()
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT", 1)
    monkeypatch.setattr(settings, "LOGIN_RATE_WINDOW_SECONDS", 60)
    username = "unknown-rate-limit-user"
    first = client.post("/auth/login", json={"username": username, "password": "wrongpass1"})
    second = client.post("/auth/login", json={"username": username, "password": "wrongpass1"})
    assert first.status_code == 400
    assert second.status_code == 429
    assert int(second.headers["Retry-After"]) >= 1
    login_rate_limiter.clear()


def test_password_policy_and_page_size_guard(client):
    invalid_password = client.post(
        "/auth/register",
        json={
            "username": "invalid-policy-user",
            "email": "invalid-policy@example.com",
            "password": "onlyletters",
            "full_name": "Invalid Policy",
            "role": "staff",
        },
    )
    assert invalid_password.status_code == 422

    invalid_page_size = client.get("/students?limit=0", headers=get_auth_headers("admin"))
    assert invalid_page_size.status_code == 422


def test_password_policy_rejects_bcrypt_overflow(client):
    response = client.post(
        "/auth/register",
        json={
            "username": "long-password-user",
            "email": "long-password@example.com",
            "password": "A1" + ("é" * 40),
            "full_name": "Long Password",
            "role": "staff",
        },
    )
    assert response.status_code == 422


def _run_production_import(script: str, extra_env: dict, tmp_path):
    import os
    import subprocess
    import sys
    from pathlib import Path

    backend_dir = Path(__file__).resolve().parents[1]
    db_file = tmp_path / "edumanager_pytest.db"

    env = os.environ.copy()
    env.pop("QA_RUN_ID", None)
    env.update(
        {
            "ENVIRONMENT": "production",
            "SECRET_KEY": "pytest-production-secret-key-0123456789abcdef",
            "ENCRYPTION_KEY": "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
            "DEMO_MODE": "false",
            "DATABASE_URL": f"sqlite:///{db_file.as_posix()}",
            "CORS_ORIGINS": "https://app.example.com",
            "PYTHONPATH": str(backend_dir),
        }
    )
    env.update(extra_env)
    return subprocess.run(
        [sys.executable, "-c", script],
        env=env,
        capture_output=True,
        text=True,
        cwd=backend_dir,
    )


def test_production_rejects_wildcard_cors_methods(tmp_path):
    result = _run_production_import(
        "import app.main",
        {
            "CORS_ALLOW_METHODS": "*",
            "CORS_ALLOW_HEADERS": "Authorization,Content-Type",
        },
        tmp_path,
    )
    assert result.returncode != 0
    assert "CORS_ALLOW_METHODS/CORS_ALLOW_HEADERS must be explicit in production." in (
        result.stdout + result.stderr
    )


def test_production_uses_explicit_cors_allowlists(tmp_path):
    script = (
        "from app.main import app\n"
        "from starlette.middleware.cors import CORSMiddleware\n"
        "mw = next(m for m in app.user_middleware if m.cls is CORSMiddleware)\n"
        "assert mw.kwargs['allow_methods'] == ['GET', 'POST'], mw.kwargs\n"
        "assert mw.kwargs['allow_headers'] == ['Authorization', 'Content-Type'], mw.kwargs\n"
        "print('CORS_OK')\n"
    )
    result = _run_production_import(
        script,
        {
            "CORS_ALLOW_METHODS": "GET,POST",
            "CORS_ALLOW_HEADERS": "Authorization,Content-Type",
        },
        tmp_path,
    )
    assert result.returncode == 0, result.stderr
    assert "CORS_OK" in result.stdout


def test_chunked_streaming_body_exceeding_limit_is_rejected_413(client, monkeypatch):
    monkeypatch.setattr(settings, "MAX_IMPORT_FILE_SIZE_BYTES", 1024)
    limit = 1024 + 2 * 1024 * 1024

    def chunked_body():
        chunk = b"a" * (256 * 1024)
        sent = 0
        while sent <= limit:
            sent += len(chunk)
            yield chunk

    response = client.post(
        "/import/students",
        headers={
            **get_auth_headers("admin"),
            "Content-Type": "application/json",
            "Transfer-Encoding": "chunked",
        },
        content=chunked_body(),
    )
    assert response.status_code == 413, response.text
    assert response.json()["detail"] == "Yêu cầu vượt quá dung lượng cho phép."

