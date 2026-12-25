from app.config import settings


def test_api_csp_uses_configured_origins_instead_of_hardcoded_port_8000(client, monkeypatch):
    monkeypatch.setenv("EDUMANAGER_STATIC_DIR", "")
    monkeypatch.setattr(settings, "FRONTEND_URL", "http://localhost:4173")
    monkeypatch.setattr(settings, "CORS_ORIGINS", "http://127.0.0.1:4173,null,*")

    response = client.get("/health/live")
    assert response.status_code == 200
    csp = response.headers.get("content-security-policy", "")

    assert "http://localhost:8000" not in csp
    assert "http://127.0.0.1:8000" not in csp
    assert "http://localhost:4173" in csp
    assert "http://127.0.0.1:4173" in csp
    assert "frame-ancestors 'none'" in csp
    assert "object-src 'none'" in csp
    assert "base-uri 'self'" in csp


def test_desktop_static_csp_disallows_unsafe_inline_scripts(client, monkeypatch, tmp_path):
    static_dir = tmp_path / "dist"
    static_dir.mkdir()
    (static_dir / "index.html").write_text("<!doctype html><html><body>OK</body></html>", encoding="utf-8")
    monkeypatch.setenv("EDUMANAGER_STATIC_DIR", str(static_dir))

    response = client.get("/")
    assert response.status_code == 200
    csp = response.headers.get("content-security-policy", "")

    assert "script-src 'self';" in csp
    assert "'unsafe-inline'" not in csp.split("script-src", 1)[1].split(";", 1)[0]
    assert "frame-ancestors 'none'" in csp
    assert "object-src 'none'" in csp
