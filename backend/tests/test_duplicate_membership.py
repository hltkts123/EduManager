"""
Focused regression tests for duplicate StudentClass membership prevention.
Tests both POST /students/ and PUT /students/{id} endpoints.
"""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.main import app
from app.database import get_db, engine, Base
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from tests.helpers import get_auth_headers


@pytest.fixture(scope="function")
def db():
    """Get a fresh DB session for each test."""
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection)
    yield session
    session.close()
    transaction.rollback()
    connection.close()


@pytest.fixture(scope="function")
def client(db):
    def override_get_db():
        yield db
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


HEADERS = get_auth_headers()


def count_active_memberships(db: Session, student_id: int, class_id: int) -> int:
    return db.query(StudentClass).filter(
        StudentClass.student_id == student_id,
        StudentClass.class_id == class_id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
    ).count()


def test_create_student_deduplicates_class_ids(client, db):
    """Creating a student with [A, A] must create exactly 1 active membership for A."""
    cls = Class_(code="DEDUP-CLS-1", name="Dedup Class 1", mode="offline", status="active")
    db.add(cls)
    db.flush()

    resp = client.post("/students/", json={
        "full_name": "Test Dedup Create",
        "class_ids": [cls.id, cls.id],
        "status": "active",
    }, headers=HEADERS)
    assert resp.status_code == 200, resp.text
    student_id = resp.json()["id"]

    count = count_active_memberships(db, student_id, cls.id)
    assert count == 1, f"Expected 1 active membership, got {count}"

    returned_class_ids = resp.json()["class_ids"]
    assert returned_class_ids.count(cls.id) == 1


def test_update_student_deduplicates_class_ids(client, db):
    """Updating a student with [A, A] must result in exactly 1 active membership for A."""
    cls = Class_(code="DEDUP-CLS-2", name="Dedup Class 2", mode="offline", status="active")
    db.add(cls)
    db.flush()

    resp = client.post("/students/", json={"full_name": "Test Dedup Update", "status": "active"}, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    resp = client.put(f"/students/{student_id}", json={
        "class_ids": [cls.id, cls.id],
    }, headers=HEADERS)
    assert resp.status_code == 200, resp.text

    count = count_active_memberships(db, student_id, cls.id)
    assert count == 1, f"Expected 1 active membership, got {count}"
    assert resp.json()["class_ids"].count(cls.id) == 1


def test_update_student_deduplicates_multiple_classes(client, db):
    """Updating with [A, B, A, B] must result in exactly A=1, B=1."""
    cls_a = Class_(code="DEDUP-CLS-3A", name="Dedup Class 3A", mode="offline", status="active")
    cls_b = Class_(code="DEDUP-CLS-3B", name="Dedup Class 3B", mode="offline", status="active")
    db.add(cls_a); db.add(cls_b)
    db.flush()

    resp = client.post("/students/", json={"full_name": "Test Dedup Multi", "status": "active"}, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    resp = client.put(f"/students/{student_id}", json={
        "class_ids": [cls_a.id, cls_b.id, cls_a.id, cls_b.id],
    }, headers=HEADERS)
    assert resp.status_code == 200, resp.text

    count_a = count_active_memberships(db, student_id, cls_a.id)
    count_b = count_active_memberships(db, student_id, cls_b.id)
    assert count_a == 1, f"Expected 1 active membership for A, got {count_a}"
    assert count_b == 1, f"Expected 1 active membership for B, got {count_b}"

    returned_ids = resp.json()["class_ids"]
    assert returned_ids.count(cls_a.id) == 1
    assert returned_ids.count(cls_b.id) == 1


def test_repeated_put_keeps_stable_membership_count(client, db):
    """Multiple PUT with same [A, B] must not grow membership count."""
    cls_a = Class_(code="DEDUP-CLS-4A", name="Dedup Class 4A", mode="offline", status="active")
    cls_b = Class_(code="DEDUP-CLS-4B", name="Dedup Class 4B", mode="offline", status="active")
    db.add(cls_a); db.add(cls_b)
    db.flush()

    resp = client.post("/students/", json={"full_name": "Test Stable", "status": "active"}, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    for _ in range(4):
        resp = client.put(f"/students/{student_id}", json={
            "class_ids": [cls_a.id, cls_b.id],
        }, headers=HEADERS)
        assert resp.status_code == 200, resp.text

    count_a = count_active_memberships(db, student_id, cls_a.id)
    count_b = count_active_memberships(db, student_id, cls_b.id)
    assert count_a == 1, f"Expected 1 active membership for A after repeated PUT, got {count_a}"
    assert count_b == 1, f"Expected 1 active membership for B after repeated PUT, got {count_b}"


def test_remove_membership(client, db):
    """[A, B] -> [B] must result in A=0, B=1."""
    cls_a = Class_(code="DEDUP-CLS-5A", name="Dedup Class 5A", mode="offline", status="active")
    cls_b = Class_(code="DEDUP-CLS-5B", name="Dedup Class 5B", mode="offline", status="active")
    db.add(cls_a); db.add(cls_b)
    db.flush()

    resp = client.post("/students/", json={"full_name": "Test Remove", "status": "active"}, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    client.put(f"/students/{student_id}", json={"class_ids": [cls_a.id, cls_b.id]}, headers=HEADERS)

    # Remove A
    resp = client.put(f"/students/{student_id}", json={"class_ids": [cls_b.id]}, headers=HEADERS)
    assert resp.status_code == 200, resp.text

    count_a = count_active_memberships(db, student_id, cls_a.id)
    count_b = count_active_memberships(db, student_id, cls_b.id)
    assert count_a == 0, f"Expected 0 active membership for A, got {count_a}"
    assert count_b == 1, f"Expected 1 active membership for B, got {count_b}"
    assert cls_a.id not in resp.json()["class_ids"]
    assert cls_b.id in resp.json()["class_ids"]


def test_readd_membership(client, db):
    """After removing A, re-adding must create exactly 1 active A membership."""
    cls_a = Class_(code="DEDUP-CLS-6", name="Dedup Class 6", mode="offline", status="active")
    db.add(cls_a)
    db.flush()

    resp = client.post("/students/", json={"full_name": "Test ReAdd", "status": "active"}, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    # Add A
    client.put(f"/students/{student_id}", json={"class_ids": [cls_a.id]}, headers=HEADERS)
    # Remove A
    client.put(f"/students/{student_id}", json={"class_ids": []}, headers=HEADERS)
    # Re-add A
    resp = client.put(f"/students/{student_id}", json={"class_ids": [cls_a.id]}, headers=HEADERS)
    assert resp.status_code == 200, resp.text

    count = count_active_memberships(db, student_id, cls_a.id)
    assert count == 1, f"Expected 1 active membership after re-add, got {count}"
    assert cls_a.id in resp.json()["class_ids"]


def test_normal_single_class_workflow_unchanged(client, db):
    """Normal workflow with non-duplicate class_ids must remain unchanged."""
    cls_a = Class_(code="DEDUP-CLS-7A", name="Dedup Class 7A", mode="offline", status="active")
    cls_b = Class_(code="DEDUP-CLS-7B", name="Dedup Class 7B", mode="offline", status="active")
    db.add(cls_a); db.add(cls_b)
    db.flush()

    resp = client.post("/students/", json={
        "full_name": "Test Normal",
        "class_ids": [cls_a.id, cls_b.id],
        "status": "active",
    }, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    count_a = count_active_memberships(db, student_id, cls_a.id)
    count_b = count_active_memberships(db, student_id, cls_b.id)
    assert count_a == 1
    assert count_b == 1


def test_class_grade_unaffected_by_dedup(client, db):
    """Class effective grades must remain correct even when duplicate class_ids are sent."""
    cls = Class_(code="DEDUP-CLS-8", name="Dedup Class 8", mode="offline", status="active")
    db.add(cls)
    db.flush()

    resp = client.post("/students/", json={
        "full_name": "Test Grade",
        "grade": 4,
        "class_ids": [cls.id, cls.id],
        "status": "active",
    }, headers=HEADERS)
    assert resp.status_code == 200
    student_id = resp.json()["id"]

    # Verify only one active membership
    count = count_active_memberships(db, student_id, cls.id)
    assert count == 1

    # Verify class grades resolved correctly via API
    class_resp = client.get(f"/classes/{cls.id}", headers=HEADERS)
    assert class_resp.status_code == 200
    grades = class_resp.json().get("grades", [])
    assert grades == [4], f"Expected grades=[4], got {grades}"
