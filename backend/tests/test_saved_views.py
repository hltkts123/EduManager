from tests.helpers import get_auth_headers


def test_saved_views_are_crud_and_scoped_to_current_user(client):
    headers = get_auth_headers("admin")
    payload = {
        "module": "students",
        "name": "Đang học",
        "config": {"status": "active", "sort": "name"},
        "is_default": True,
    }

    created = client.post("/views/", headers=headers, json=payload)
    assert created.status_code == 200
    view = created.json()
    assert view["config"] == payload["config"]
    assert view["is_default"] is True

    listed = client.get("/views/students", headers=headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [view["id"]]

    updated = client.put(
        f"/views/{view['id']}",
        headers=headers,
        json={**payload, "name": "Đang học - mới", "config": {"status": "active"}},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Đang học - mới"

    deleted = client.delete(f"/views/{view['id']}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json()["ok"] is True
    assert client.get("/views/students", headers=headers).json() == []


def test_saved_views_reject_duplicate_names_and_cross_user_access(client):
    headers = get_auth_headers("admin")
    payload = {"module": "classes", "name": "Mặc định", "config": {}}
    first = client.post("/views/", headers=headers, json=payload)
    assert first.status_code == 200
    duplicate = client.post("/views/", headers=headers, json=payload)
    assert duplicate.status_code == 409

    assert client.get(f"/views/{payload['module']}", headers=get_auth_headers("teacher_test")).json() == []
    assert client.put(
        f"/views/{first.json()['id']}",
        headers=get_auth_headers("teacher_test"),
        json=payload,
    ).status_code == 404
    assert client.delete(f"/views/{first.json()['id']}", headers=get_auth_headers("teacher_test")).status_code == 404
