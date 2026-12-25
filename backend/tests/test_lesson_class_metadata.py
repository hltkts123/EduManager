from app.middleware.auth import create_access_token
from app.models.class_ import ClassSubject, ClassTeacher
from app.models.subject import Subject


def test_lesson_inherits_subject_and_teacher_from_class(client, db_session):
    auth_headers = {"Authorization": f"Bearer {create_access_token(data={'sub': 'admin'})}"}
    subject = Subject(name="Môn kế thừa từ lớp", status="active")
    db_session.add(subject)
    db_session.flush()
    db_session.add(ClassSubject(class_id=1, subject_id=subject.id))
    db_session.add(ClassTeacher(class_id=1, teacher_id=1))
    db_session.commit()

    response = client.post("/lessons/", json={
        "class_id": 1,
        "subject_id": 999999,
        "teacher_id": 999999,
        "date": "2026-12-01",
        "start_time": "08:00",
        "end_time": "09:30",
        "mode": "offline",
    }, headers=auth_headers)

    assert response.status_code == 200, response.text
    lesson = response.json()
    assert lesson["subject_id"] == subject.id
    assert lesson["teacher_id"] == 1
    assert lesson["subject_name"] == subject.name
    assert lesson["teacher_name"] == "Test Teacher"

    stored = client.get(f"/lessons/{lesson['id']}", headers=auth_headers)
    assert stored.status_code == 200, stored.text
    assert stored.json()["subject_id"] == subject.id
    assert stored.json()["teacher_id"] == 1

    updated = client.put(f"/lessons/{lesson['id']}", json={
        "subject_id": 888888,
        "teacher_id": 888888,
        "notes": "Metadata vẫn lấy từ lớp",
    }, headers=auth_headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["subject_id"] == subject.id
    assert updated.json()["teacher_id"] == 1
