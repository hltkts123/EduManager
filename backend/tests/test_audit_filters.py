from datetime import datetime

from app.models.audit import AuditLog
from tests.helpers import get_auth_headers


def test_admin_can_filter_audit_logs_by_inclusive_date_range(client, db_session):
    db_session.add_all(
        [
            AuditLog(username="admin", role="admin", action="student.create", entity_type="student", summary="Trong khoảng", timestamp=datetime(2026, 10, 10, 8, 0)),
            AuditLog(username="admin", role="admin", action="student.update", entity_type="student", summary="Ngoài khoảng", timestamp=datetime(2026, 10, 12, 8, 0)),
        ]
    )
    db_session.commit()

    response = client.get(
        "/audit-logs",
        params={"start_date": "2026-10-10", "end_date": "2026-10-10"},
        headers=get_auth_headers("admin"),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["pagination"]["total"] == 1
    assert body["data"][0]["summary"] == "Trong khoảng"
