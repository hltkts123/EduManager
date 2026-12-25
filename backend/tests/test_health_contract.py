from tests.helpers import get_auth_headers
from app.main import login_rate_limiter


def test_health_exposes_backend_contract_and_capabilities(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["api_contract_version"]
    assert "versioned-health" in body["capabilities"]
    assert "user-management" in body["capabilities"]


def test_health_does_not_require_authentication(client):
    response = client.get("/health", headers=get_auth_headers("teacher_test"))
    assert response.status_code == 200


def test_health_probes_separate_liveness_and_readiness(client):
    live = client.get("/health/live")
    ready = client.get("/health/ready")
    assert live.status_code == 200
    assert live.json()["status"] == "ok"
    assert ready.status_code == 200
    assert ready.json()["status"] == "ok"
    assert "health-probes" in ready.json()["capabilities"]


def test_readiness_fails_when_configured_redis_is_unavailable(client, monkeypatch):
    class BrokenRedis:
        def ping(self):
            raise ConnectionError("redis unavailable")

    class ConfiguredRemote:
        client = BrokenRedis()

    monkeypatch.setattr(login_rate_limiter, "remote", ConfiguredRemote())
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["detail"] == "Required dependency unavailable"


def test_readiness_exposes_desktop_instance_id_when_configured(client, monkeypatch):
    monkeypatch.setenv("EDUMANAGER_INSTANCE_ID", "desktop-test-instance-01")
    response = client.get("/health/ready")
    assert response.status_code == 200
    assert response.json()["instance_id"] == "desktop-test-instance-01"
