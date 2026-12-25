from tests.helpers import get_auth_headers


def _create_and_login(client, payload):
    created = client.post("/users/", headers=get_auth_headers("admin"), json=payload)
    assert created.status_code == 201, created.text
    login = client.post(
        "/auth/login",
        json={"username": payload["username"], "password": payload["password"]},
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_teacher_cannot_modify_academic_catalogs(client):
    headers = get_auth_headers("teacher_test")
    attempts = [
        ("/classes/", {"name": "RBAC Teacher Class", "default_fee": 100000}),
        ("/students/", {"full_name": "RBAC Teacher Student"}),
        ("/subjects/", {"name": "RBAC Teacher Subject"}),
        ("/lessons/", {
            "class_id": 1,
            "date": "2026-10-12",
            "start_time": "08:00",
            "end_time": "09:00",
        }),
    ]
    for path, payload in attempts:
        response = client.post(path, headers=headers, json=payload)
        assert response.status_code == 403, (path, response.status_code, response.text)
        assert "không có quyền" in response.json()["detail"].lower()


def test_teacher_can_submit_attendance_but_accountant_cannot(client):
    teacher_response = client.post(
        "/attendance/bulk",
        headers=get_auth_headers("teacher_test"),
        json={"lesson_id": 999999, "records": []},
    )
    # Authorization is evaluated before lesson validation.
    assert teacher_response.status_code != 403

    accountant_response = client.post(
        "/attendance/bulk",
        headers=get_auth_headers("accountant_test"),
        json={"lesson_id": 999999, "records": []},
    )
    assert accountant_response.status_code == 403


def test_custom_permissions_are_enforced_for_academic_writes(client):
    headers = _create_and_login(
        client,
        {
            "username": "restricted_academic_admin",
            "email": "restricted-academic-admin@test.com",
            "full_name": "Restricted Academic Admin",
            "role": "admin",
            "password": "RestrictedAcademic123!",
            "permissions": ["VIEW_DASHBOARD"],
        },
    )

    for path, payload in [
        ("/classes/", {"name": "Restricted Class", "default_fee": 100000}),
        ("/subjects/", {"name": "Restricted Subject"}),
    ]:
        response = client.post(path, headers=headers, json=payload)
        assert response.status_code == 403, (path, response.status_code, response.text)
        assert "quyền" in response.json()["detail"].lower()


def test_custom_permissions_are_enforced_for_attendance_writes(client):
    headers = _create_and_login(
        client,
        {
            "username": "restricted_attendance_staff",
            "email": "restricted-attendance-staff@test.com",
            "full_name": "Restricted Attendance Staff",
            "role": "staff",
            "password": "RestrictedAttendance123!",
            "permissions": ["VIEW_DASHBOARD", "VIEW_ACADEMIC", "MANAGE_ACADEMIC"],
        },
    )
    response = client.post(
        "/attendance/bulk",
        headers=headers,
        json={"lesson_id": 999999, "records": []},
    )
    assert response.status_code == 403
    assert "quyền" in response.json()["detail"].lower()


def test_custom_admin_cannot_bypass_user_permission_via_auth_register(client):
    headers = _create_and_login(
        client,
        {
            "username": "restricted_user_admin",
            "email": "restricted-user-admin@test.com",
            "full_name": "Restricted User Admin",
            "role": "admin",
            "password": "RestrictedUser123!",
            "permissions": ["VIEW_DASHBOARD"],
        },
    )
    response = client.post(
        "/auth/register",
        headers=headers,
        json={
            "username": "bypass_user",
            "email": "bypass-user@test.com",
            "full_name": "Bypass User",
            "role": "staff",
            "password": "BypassUser123!",
        },
    )
    assert response.status_code == 403
    assert "quản lý tài khoản" in response.json()["detail"].lower()


def test_restricted_admin_cannot_grant_admin_role_or_custom_permissions(client):
    restricted_headers = _create_and_login(
        client,
        {
            "username": "restricted_delegator",
            "email": "restricted-delegator@test.com",
            "full_name": "Restricted Delegator",
            "role": "admin",
            "password": "RestrictedDelegator123!",
            "permissions": ["MANAGE_USERS"],
        },
    )

    create_admin = client.post(
        "/users",
        headers=restricted_headers,
        json={
            "username": "escalated_admin",
            "email": "escalated-admin@test.com",
            "full_name": "Escalated Admin",
            "role": "admin",
            "password": "EscalatedAdmin123!",
        },
    )
    assert create_admin.status_code == 403

    normal_user = client.post(
        "/users",
        headers=get_auth_headers("admin"),
        json={
            "username": "permission_target",
            "email": "permission-target@test.com",
            "full_name": "Permission Target",
            "role": "staff",
            "password": "PermissionTarget123!",
        },
    )
    assert normal_user.status_code == 201
    target_id = normal_user.json()["id"]
    try:
        grant_permission = client.put(
            f"/users/{target_id}",
            headers=restricted_headers,
            json={"permissions": ["MANAGE_DATA"]},
        )
        assert grant_permission.status_code == 403
    finally:
        client.put(
            f"/users/{target_id}",
            headers=get_auth_headers("admin"),
            json={"is_active": False},
        )


def test_custom_admin_cannot_bypass_tuition_write_permission(client):
    headers = _create_and_login(
        client,
        {
            "username": "restricted_tuition_admin",
            "email": "restricted-tuition-admin@test.com",
            "full_name": "Restricted Tuition Admin",
            "role": "admin",
            "password": "RestrictedTuition123!",
            "permissions": ["VIEW_DASHBOARD", "VIEW_FINANCIAL"],
        },
    )
    response = client.post(
        "/tuition/reset-data/execute",
        headers=headers,
        json={"confirm": True},
    )
    assert response.status_code == 403
    assert "thu" in response.json()["detail"].lower() or "quyền" in response.json()["detail"].lower()


def test_custom_admin_without_financial_permission_gets_no_financial_dashboard_data(client):
    headers = _create_and_login(
        client,
        {
            "username": "dashboard_limited_admin",
            "email": "dashboard-limited-admin@test.com",
            "full_name": "Dashboard Limited Admin",
            "role": "admin",
            "password": "DashboardLimited123!",
            "permissions": ["VIEW_DASHBOARD"],
        },
    )
    stats = client.get("/dashboard/stats", headers=headers)
    assert stats.status_code == 200
    assert stats.json()["total_due"] == 0
    assert stats.json()["total_paid"] == 0
    assert stats.json()["revenue_chart"] == []

    alerts = client.get("/dashboard/alerts", headers=headers)
    assert alerts.status_code == 200
    assert alerts.json()["overdue_invoices"] == []

    notifications = client.get("/dashboard/notifications", headers=headers)
    assert notifications.status_code == 200
    assert all(item["kind"] != "tuition" for item in notifications.json()["data"])


def test_restricted_admin_cannot_read_sensitive_operational_endpoints(client):
    headers = _create_and_login(
        client,
        {
            "username": "restricted_sensitive_reader",
            "email": "restricted-sensitive-reader@test.com",
            "full_name": "Restricted Sensitive Reader",
            "role": "admin",
            "password": "RestrictedSensitive123!",
            "permissions": ["VIEW_DASHBOARD"],
        },
    )
    protected_gets = [
        "/classes",
        "/students",
        "/teachers",
        "/subjects",
        "/lessons",
        "/tuition/invoices",
        "/reports/finance-summary?start_date=2026-10-01&end_date=2026-10-31",
        "/system/diagnostics",
        "/audit-logs",
        "/data-transfer/backups",
        "/trash/",
        "/outlook/status",
    ]
    for path in protected_gets:
        response = client.get(path, headers=headers)
        assert response.status_code == 403, (path, response.status_code, response.text)

    import_response = client.post(
        "/import/parse-file",
        headers=headers,
        files={"file": ("students.csv", b"name\nRestricted\n", "text/csv")},
    )
    assert import_response.status_code == 403


def test_dashboard_and_search_require_view_dashboard_permission(client):
    headers = _create_and_login(
        client,
        {
            "username": "no_dashboard_permission",
            "email": "no-dashboard-permission@test.com",
            "full_name": "No Dashboard Permission",
            "role": "admin",
            "password": "NoDashboardPermission123!",
            "permissions": ["VIEW_ACADEMIC"],
        },
    )

    for path in ("/dashboard/stats", "/dashboard/notifications", "/search?q=Toan"):
        response = client.get(path, headers=headers)
        assert response.status_code == 403, (path, response.status_code, response.text)


def test_user_management_requires_manage_users_permission(client):
    headers = get_auth_headers("teacher_test")
    assert client.get("/users/", headers=headers).status_code == 403
    response = client.post(
        "/users/",
        headers=headers,
        json={
            "username": "unauthorized_user_management",
            "email": "unauthorized-user-management@test.com",
            "full_name": "Unauthorized User Management",
            "role": "staff",
            "password": "UnauthorizedUser123!",
        },
    )
    assert response.status_code == 403
