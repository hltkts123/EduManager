from sqlalchemy import text

from app.models.class_ import Class_
from tests.helpers import get_auth_headers


def test_deleted_class_name_can_be_reused_but_restore_is_guarded(client, db_session):
    headers = get_auth_headers("admin")
    first = client.post(
        "/classes/",
        headers=headers,
        json={"name": "Reusable Class", "default_fee": 100000},
    )
    assert first.status_code == 200, first.text
    first_id = first.json()["id"]

    assert client.delete(f"/classes/{first_id}", headers=headers).status_code == 200

    second = client.post(
        "/classes/",
        headers=headers,
        json={"name": "Reusable Class", "default_fee": 100000},
    )
    assert second.status_code == 200, second.text
    second_id = second.json()["id"]

    restored = client.post(f"/classes/restore/{first_id}", headers=headers)
    assert restored.status_code == 409
    assert "đang được sử dụng" in restored.json()["detail"]

    db_session.query(Class_).filter(Class_.id.in_([first_id, second_id])).delete(
        synchronize_session=False,
    )
    db_session.commit()


def test_database_rejects_case_and_space_variant_active_class_name(db_session):
    first = Class_(code="CLASS_NAME_IDX_A", name="  Atomic Name  ", default_fee=100000)
    db_session.add(first)
    db_session.commit()

    duplicate = Class_(code="CLASS_NAME_IDX_B", name="atomic name", default_fee=100000)
    db_session.add(duplicate)
    try:
        import pytest

        with pytest.raises(Exception):
            db_session.commit()
    finally:
        db_session.rollback()
        db_session.query(Class_).filter(Class_.id == first.id).delete(synchronize_session=False)
        db_session.commit()


def test_active_class_name_index_exists(db_session):
    indexes = db_session.execute(text("PRAGMA index_list('classes')")).fetchall()
    assert any(row[1] == "uq_active_class_normalized_name" for row in indexes)
