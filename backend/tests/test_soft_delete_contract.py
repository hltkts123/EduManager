from datetime import date, time
import json

from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.student import Student
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.middleware.auth import get_password_hash
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def test_single_delete_of_missing_or_already_deleted_record_fails(client, db_session):
    records = [
        (Student(code="DEL_CONTRACT_ST", full_name="Deleted student", status="active"), "/students/"),
        (Class_(code="DEL_CONTRACT_CL", name="Deleted class", status="active"), "/classes/"),
        (Teacher(code="DEL_CONTRACT_T", full_name="Deleted teacher", status="active", teaching_mode="both"), "/teachers/"),
        (Subject(name="Deleted subject", status="active"), "/subjects/"),
    ]
    for record, _ in records:
        record.deleted_at = utc_now()
    db_session.add_all([record for record, _ in records])
    db_session.commit()

    headers = get_auth_headers("admin")
    for record, path in records:
        response = client.delete(f"{path}{record.id}", headers=headers)
        assert response.status_code == 404
        assert response.json().get("ok") is not True


def test_bulk_delete_with_missing_id_is_atomic(client, db_session):
    student_one = Student(code="DEL_BULK_ST_1", full_name="Bulk student 1", status="active")
    student_two = Student(code="DEL_BULK_ST_2", full_name="Bulk student 2", status="active")
    class_one = Class_(code="DEL_BULK_CL_1", name="Bulk class 1", status="active")
    class_two = Class_(code="DEL_BULK_CL_2", name="Bulk class 2", status="active")
    teacher_one = Teacher(code="DEL_BULK_T_1", full_name="Bulk teacher 1", status="active", teaching_mode="both")
    teacher_two = Teacher(code="DEL_BULK_T_2", full_name="Bulk teacher 2", status="active", teaching_mode="both")
    subject_one = Subject(name="Bulk subject 1", status="active")
    subject_two = Subject(name="Bulk subject 2", status="active")
    db_session.add_all([
        student_one, student_two, class_one, class_two,
        teacher_one, teacher_two, subject_one, subject_two,
    ])
    db_session.commit()

    headers = get_auth_headers("admin")
    requests = [
        ("/students/bulk-delete", [student_one.id, 999999]),
        ("/classes/bulk-delete", [class_one.id, 999999]),
        ("/teachers/bulk-delete", [teacher_one.id, 999999]),
        ("/subjects/bulk-delete", [subject_one.id, 999999]),
    ]
    for endpoint, ids in requests:
        response = client.post(endpoint, json=ids, headers=headers)
        assert response.status_code == 404
        assert response.json().get("ok") is not True

    db_session.expire_all()
    for record in (student_one, class_one, teacher_one, subject_one):
        assert record.deleted_at is None


def test_bulk_lesson_delete_with_missing_id_is_atomic(client, db_session):
    lesson_one = Lesson(
        class_id=1,
        date=date(2026, 10, 20),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="scheduled",
    )
    lesson_two = Lesson(
        class_id=1,
        date=date(2026, 10, 21),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="scheduled",
    )
    db_session.add_all([lesson_one, lesson_two])
    db_session.commit()

    response = client.post(
        "/lessons/bulk-delete",
        json=[lesson_one.id, 999999],
        headers=get_auth_headers("admin"),
    )
    assert response.status_code == 404
    assert response.json().get("ok") is not True

    db_session.expire_all()
    assert db_session.get(Lesson, lesson_one.id).deleted_at is None


def test_invoice_delete_requires_tuition_permission_and_rejects_repeat(client, db_session):
    invoice = TuitionInvoice(
        student_id=1,
        class_id=1,
        period="2026-10",
        base_amount=100000,
        total_due=100000,
        remaining=100000,
        status="unpaid",
    )
    db_session.add(invoice)
    db_session.commit()

    unauthenticated = client.delete(f"/tuition/invoices/{invoice.id}")
    assert unauthenticated.status_code == 401

    headers = get_auth_headers("admin")
    deleted = client.delete(f"/tuition/invoices/{invoice.id}", headers=headers)
    assert deleted.status_code == 200
    repeated = client.delete(f"/tuition/invoices/{invoice.id}", headers=headers)
    assert repeated.status_code == 404


def test_bulk_permanent_delete_missing_id_fails_before_mutation(client, db_session):
    student = Student(
        code="DEL_TRASH_CONTRACT",
        full_name="Trash contract student",
        status="active",
        deleted_at=utc_now(),
    )
    db_session.add(student)
    db_session.commit()

    response = client.post(
        "/trash/permanent-bulk/students",
        json=[student.id, 999999],
        headers=get_auth_headers("admin"),
    )
    assert response.status_code == 404
    assert response.json().get("ok") is not True

    db_session.expire_all()
    assert db_session.get(Student, student.id) is not None


def test_financial_mutation_requires_manage_tuition_permission(client, db_session):
    restricted = User(
        username="restricted_accountant_contract",
        email="restricted_accountant_contract@example.com",
        full_name="Restricted accountant",
        role="accountant",
        is_active=True,
        password_hash=get_password_hash("Restricted123!"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_FINANCIAL"]),
    )
    db_session.add(restricted)
    db_session.commit()

    login = client.post(
        "/auth/login",
        json={"username": restricted.username, "password": "Restricted123!"},
    )
    assert login.status_code == 200
    response = client.post(
        "/tuition/invoices",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        json={
            "student_id": 1,
            "class_id": 1,
            "period": "2026-10",
            "base_amount": 100000,
        },
    )
    assert response.status_code == 403


def test_force_delete_missing_id_fails_before_mutation(client, db_session):
    student = Student(
        code="DEL_FORCE_CONTRACT",
        full_name="Force delete contract student",
        status="active",
        deleted_at=utc_now(),
    )
    db_session.add(student)
    db_session.commit()

    response = client.post(
        "/trash/force-delete/execute/students",
        json=[student.id, 999999],
        headers=get_auth_headers("admin"),
    )
    assert response.status_code == 404

    db_session.expire_all()
    assert db_session.get(Student, student.id) is not None
