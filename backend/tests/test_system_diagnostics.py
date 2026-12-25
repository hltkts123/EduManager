from tests.helpers import get_auth_headers


def test_diagnostics_reports_unavailable_backup_storage_as_warning(client, monkeypatch, tmp_path):
    from app.routes import system as system_routes

    unavailable_path = tmp_path / "backup-path-file"
    unavailable_path.write_text("not a directory", encoding="utf-8")
    monkeypatch.setattr(system_routes, "_backup_directory", lambda: str(unavailable_path))

    response = client.get("/system/diagnostics", headers=get_auth_headers("admin"))

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "warning"
    assert body["storage"]["storage_error"] == "FileExistsError"


def test_admin_can_read_system_diagnostics(client, monkeypatch, tmp_path):
    from app.routes import system as system_routes

    monkeypatch.setattr(system_routes, "_backup_directory", lambda: str(tmp_path))
    monkeypatch.setattr(system_routes, "_offsite_backup_directory", lambda: None)

    response = client.get("/system/diagnostics", headers=get_auth_headers("admin"))
    assert response.status_code == 200
    body = response.json()
    assert body["status"] in {"ok", "warning"}
    assert body["database"]["connected"] is True
    assert "system-diagnostics" in body["capabilities"]
    assert "backup_count" in body["storage"]
    assert "backup_stale" in body["storage"]
    assert "latest_backup_age_hours" in body["storage"]


def test_non_admin_cannot_read_system_diagnostics(client):
    response = client.get("/system/diagnostics", headers=get_auth_headers("teacher_test"))
    assert response.status_code == 403


def test_admin_can_query_bounded_metrics(client):
    response = client.get(
        "/system/metrics?slow_threshold_ms=1&limit=3",
        headers=get_auth_headers("admin"),
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["routes"]) <= 3
    assert all("slow" in route for route in body["routes"])
