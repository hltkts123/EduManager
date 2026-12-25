import json

from app.middleware.auth import get_password_hash
from app.models.class_ import Class_, ClassTeacher
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher
from app.models.user import User
from tests.helpers import get_auth_headers


def test_parent_search_and_teacher_reads_are_limited_to_related_teachers(client, db_session):
    own_teacher = db_session.query(Teacher).filter(Teacher.id == 1).one()
    other_teacher = Teacher(
        code="T_PARENT_SEARCH_OTHER",
        full_name="Other Search Teacher",
        status="active",
    )
    own_class = Class_(code="C_PARENT_SEARCH_OWN", name="Parent Search Own", status="active")
    other_class = Class_(code="C_PARENT_SEARCH_OTHER", name="Parent Search Other", status="active")
    student = Student(code="S_PARENT_SEARCH", full_name="Parent Search Student", status="active")
    parent = User(
        username="parent_search_scope",
        email="parent_search_scope@test.com",
        full_name="Parent Search Scope",
        role="parent",
        student_id=None,
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_ACADEMIC"]),
        is_active=True,
        password_hash=get_password_hash("testpassword123"),
    )
    db_session.add_all([other_teacher, own_class, other_class, student, parent])
    db_session.flush()
    parent.student_id = student.id
    db_session.add_all([
        ClassTeacher(class_id=own_class.id, teacher_id=own_teacher.id),
        ClassTeacher(class_id=other_class.id, teacher_id=other_teacher.id),
        StudentClass(class_id=own_class.id, student_id=student.id, status="active"),
    ])
    db_session.commit()

    headers = get_auth_headers(parent.username)
    search = client.get("/search?q=Search+Teacher", headers=headers)
    assert search.status_code == 200, search.text
    assert search.json()["teachers"] == []

    # The query term now matches both teachers; only the teacher linked to the
    # parent's class may be returned.
    own_teacher.full_name = "Search Teacher Own"
    db_session.commit()
    search = client.get("/search?q=Search+Teacher", headers=headers)
    assert {item["id"] for item in search.json()["teachers"]} == {own_teacher.id}

    teacher_list = client.get("/teachers?limit=100", headers=headers)
    assert teacher_list.status_code == 200, teacher_list.text
    assert {item["id"] for item in teacher_list.json()["data"]} == {own_teacher.id}
    assert client.get(f"/teachers/{other_teacher.id}", headers=headers).status_code == 403
