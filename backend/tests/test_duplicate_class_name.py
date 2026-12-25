def test_class_name_is_unique_for_create_and_update(client):
    from app.middleware.auth import create_access_token

    headers = {"Authorization": f"Bearer {create_access_token(data={'sub': 'admin'})}"}
    base_payload = {"name": "QA Duplicate Class", "default_fee": 500000}

    first = client.post("/classes/", json=base_payload, headers=headers)
    assert first.status_code == 200, first.text
    first_class = first.json()

    duplicate = client.post(
        "/classes/",
        json={"name": "  qa duplicate class  ", "default_fee": 500000},
        headers=headers,
    )
    assert duplicate.status_code == 400
    assert "đã tồn tại" in duplicate.json()["detail"]

    other = client.post(
        "/classes/",
        json={"name": "QA Other Class", "default_fee": 500000},
        headers=headers,
    )
    assert other.status_code == 200, other.text

    rename_duplicate = client.put(
        f"/classes/{other.json()['id']}",
        json={"name": "QA Duplicate Class"},
        headers=headers,
    )
    assert rename_duplicate.status_code == 400
    assert "đã tồn tại" in rename_duplicate.json()["detail"]

    rename_same_class = client.put(
        f"/classes/{first_class['id']}",
        json={"name": "  QA Duplicate Class  "},
        headers=headers,
    )
    assert rename_same_class.status_code == 200, rename_same_class.text
