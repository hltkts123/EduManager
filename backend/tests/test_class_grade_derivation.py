import pytest
from fastapi.testclient import TestClient
from app.main import app
from tests.helpers import get_auth_headers

client = TestClient(app)

@pytest.fixture
def auth_headers():
    return get_auth_headers()

def test_class_grade_derivation(auth_headers):
    # Create students
    s1 = client.post("/students/", headers=auth_headers, json={"full_name": "QA Student 1", "grade": 2}).json()
    s2 = client.post("/students/", headers=auth_headers, json={"full_name": "QA Student 2", "grade": 2}).json()
    s3 = client.post("/students/", headers=auth_headers, json={"full_name": "QA Student 3", "grade": 3}).json()
    s4 = client.post("/students/", headers=auth_headers, json={"full_name": "QA Student 4", "grade": None}).json()
    s_ids = [s1["id"], s2["id"], s3["id"], s4["id"]]
    
    # 1. zero students -> [] and 10. Class name does not determine grade
    cls_res = client.post("/classes/", headers=auth_headers, json={"name": "Toán 9A", "mode": "offline", "status": "active", "default_fee": 500000})
    cls = cls_res.json()
    assert cls["grades"] == []

    # 2. one Student grade
    client.put(f"/classes/{cls['id']}", headers=auth_headers, json={"name": "Toán 9A", "student_ids": [s1["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [2]

    # 3. duplicate Student grades
    client.put(f"/classes/{cls['id']}", headers=auth_headers, json={"name": "Toán 9A", "student_ids": [s1["id"], s2["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [2]

    # 4. multiple different grades and 9. deterministic ordering
    client.put(f"/classes/{cls['id']}", headers=auth_headers, json={"name": "Toán 9A", "student_ids": [s3["id"], s1["id"], s2["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [2, 3]

    # 5. null Student grade ignored
    client.put(f"/classes/{cls['id']}", headers=auth_headers, json={"name": "Toán 9A", "student_ids": [s3["id"], s4["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [3]

    # 7. Student removed from Class (and added)
    client.put(f"/classes/{cls['id']}", headers=auth_headers, json={"name": "Toán 9A", "student_ids": [s1["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [2]

    # 6. Student grade changed without Class update (CRITICAL REGRESSION)
    client.put(f"/students/{s1['id']}", headers=auth_headers, json={"full_name": "QA Student 1", "grade": 4})
    # Do NOT update class
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [4], "Critical Regression failed: Class grade did not automatically reflect student's updated grade"
    
    # 8. Student membership changed from Student side
    # Remove from class
    client.put(f"/students/{s1['id']}", headers=auth_headers, json={"full_name": "QA Student 1", "grade": 4, "class_ids": []})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == []
    # Add to class
    client.put(f"/students/{s1['id']}", headers=auth_headers, json={"full_name": "QA Student 1", "grade": 4, "class_ids": [cls["id"]]})
    res = client.get(f"/classes/{cls['id']}", headers=auth_headers).json()
    assert res["grades"] == [4]

    # Cleanup
    client.delete(f"/classes/{cls['id']}", headers=auth_headers)
    for sid in s_ids:
        client.delete(f"/students/{sid}", headers=auth_headers)
