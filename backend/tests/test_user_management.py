from tests.helpers import get_auth_headers
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models.user import User
from app.models.teacher import Teacher


def _user_payload(username: str, email: str, role: str = "staff"):
    payload = {
        "username": username,
        "email": email,
        "full_name": "Tài khoản kiểm thử",
        "role": role,
        "password": "StrongPass123!",
        "is_active": True,
    }
    if role == "teacher":
        payload["teacher_id"] = 1
    return payload


def test_user_management_requires_admin(client):
    response = client.get("/users", headers=get_auth_headers("teacher_test"))
    assert response.status_code == 403


def test_first_registration_must_be_admin():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    session = session_factory()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as isolated_client:
            non_admin = isolated_client.post(
                "/auth/register",
                json=_user_payload("first_teacher", "first_teacher@example.com", "teacher"),
            )
            assert non_admin.status_code == 400
            assert "quản trị viên" in non_admin.json()["detail"]

            admin = isolated_client.post(
                "/auth/register",
                json=_user_payload("first_admin", "first_admin@example.com", "admin"),
            )
            assert admin.status_code == 200
            assert admin.json()["role"] == "admin"
    finally:
        app.dependency_overrides.pop(get_db, None)
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def test_admin_can_list_and_filter_users(client):
    all_users = client.get("/users", headers=get_auth_headers("admin"))
    assert all_users.status_code == 200
    assert any(item["username"] == "disabled_test" for item in all_users.json()["data"])
    assert all("password_hash" not in item for item in all_users.json()["data"])

    response = client.get("/users?search=teacher_test", headers=get_auth_headers("admin"))
    assert response.status_code == 200
    body = response.json()
    assert body["pagination"]["total"] == 1
    assert body["data"][0]["username"] == "teacher_test"
    assert "password_hash" not in body["data"][0]


def test_admin_can_create_update_reset_and_disable_user(client, db_session):
    headers = get_auth_headers("admin")
    linked_teacher = Teacher(code="T_USER_MANAGEMENT", full_name="User Management Teacher", status="active")
    db_session.add(linked_teacher)
    db_session.commit()
    db_session.refresh(linked_teacher)
    payload = _user_payload(
        "qa_user_management",
        "qa_user_management@example.com",
        "teacher",
    ) | {"teacher_id": linked_teacher.id}

    created = client.post("/users", json=payload, headers=headers)
    assert created.status_code == 201
    user = created.json()
    assert user["role"] == "teacher"
    assert user["teacher_id"] == linked_teacher.id
    assert "password_hash" not in user

    duplicate = client.post("/users", json=payload, headers=headers)
    assert duplicate.status_code == 400
    assert "tồn tại" in duplicate.json()["detail"]

    updated = client.put(
        f"/users/{user['id']}",
        json={"full_name": "Tài khoản đã sửa", "role": "accountant", "password": "NewStrongPass123!"},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "Tài khoản đã sửa"
    assert updated.json()["role"] == "accountant"
    assert updated.json()["teacher_id"] is None

    reset = client.post(
        f"/users/{user['id']}/password",
        json={"password": "ResetStrongPass123!"},
        headers=headers,
    )
    assert reset.status_code == 200

    login = client.post(
        "/auth/login",
        json={"username": "qa_user_management", "password": "ResetStrongPass123!"},
    )
    assert login.status_code == 200

    disabled = client.put(
        f"/users/{user['id']}",
        json={"is_active": False},
        headers=headers,
    )
    assert disabled.status_code == 200
    assert client.post(
        "/auth/login",
        json={"username": "qa_user_management", "password": "ResetStrongPass123!"},
    ).status_code == 403
    db_session.query(User).filter(User.username == "qa_user_management").delete(synchronize_session=False)
    db_session.query(Teacher).filter(Teacher.id == linked_teacher.id).delete(synchronize_session=False)
    db_session.commit()


def test_cannot_disable_or_demote_last_admin(client):
    headers = get_auth_headers("admin")

    demote = client.put("/users/1", json={"role": "staff"}, headers=headers)
    assert demote.status_code == 400
    assert "tự hạ quyền" in demote.json()["detail"]

    disable = client.put("/users/1", json={"is_active": False}, headers=headers)
    assert disable.status_code == 400
    assert "vô hiệu hóa" in disable.json()["detail"]


def test_change_own_password_requires_current_password(client):
    headers = get_auth_headers("staff_test")
    wrong = client.post(
        "/auth/change-password",
        json={"current_password": "wrong-password", "new_password": "AnotherStrong123!"},
        headers=headers,
    )
    assert wrong.status_code == 400
    assert "hiện tại" in wrong.json()["detail"]


def test_teacher_account_requires_unique_active_teacher_link(client, db_session):
    headers = get_auth_headers("admin")
    missing_teacher = client.post(
        "/users",
        json=_user_payload("missing_teacher_link", "missing_teacher_link@example.com", "teacher")
        | {"teacher_id": None},
        headers=headers,
    )
    assert missing_teacher.status_code == 400
    assert "chọn giáo viên" in missing_teacher.json()["detail"]

    linked_teacher = Teacher(code="T_USER_LINK", full_name="Linked Teacher", status="active")
    db_session.add(linked_teacher)
    db_session.commit()
    db_session.refresh(linked_teacher)

    first = client.post(
        "/users",
        json=_user_payload("linked_teacher_one", "linked_teacher_one@example.com", "teacher")
        | {"teacher_id": linked_teacher.id},
        headers=headers,
    )
    assert first.status_code == 201

    try:
        duplicate = client.post(
            "/users",
            json=_user_payload("linked_teacher_two", "linked_teacher_two@example.com", "teacher")
            | {"teacher_id": linked_teacher.id},
            headers=headers,
        )
        assert duplicate.status_code == 400
        assert "tài khoản khác" in duplicate.json()["detail"]
    finally:
        db_session.query(User).filter(User.username == "linked_teacher_one").delete(synchronize_session=False)
        db_session.query(Teacher).filter(Teacher.id == linked_teacher.id).delete(synchronize_session=False)
        db_session.commit()
