from datetime import date

from app.middleware.auth import get_password_hash
from app.models.class_ import Class_, ClassTeacher
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def test_management_report_endpoints_return_stable_shapes(client):
    finance = client.get(
        "/reports/finance-summary?start_date=2026-01-01&end_date=2026-12-31",
        headers=get_auth_headers("admin"),
    )
    assert finance.status_code == 200, finance.text
    finance_body = finance.json()
    assert finance_body["invoice_count"] == 0
    assert finance_body["periods"] == []
    assert {"total_due", "total_paid", "total_remaining", "collection_rate"}.issubset(finance_body)

    performance = client.get(
        "/reports/teacher-performance?start_date=2026-01-01&end_date=2026-12-31",
        headers=get_auth_headers("admin"),
    )
    assert performance.status_code == 200, performance.text
    assert performance.json()["data"] == []

    overview = client.get(
        "/reports/management-overview?start_date=2026-01-01&end_date=2026-12-31",
        headers=get_auth_headers("admin"),
    )
    assert overview.status_code == 200, overview.text
    overview_body = overview.json()
    assert overview_body["lessons"] == {
        "total": 0,
        "completed": 0,
        "upcoming": 0,
        "attendance_recorded": 0,
    }
    assert overview_body["attendance"]["records"] == 0
    assert overview_body["finance"]["invoice_count"] == 0
    assert overview_body["classes"] == []
    assert overview_body["teachers"] == []


def test_management_report_endpoints_validate_date_ranges_and_scope_notifications(client):
    invalid_finance = client.get(
        "/reports/finance-summary?start_date=2026-12-31&end_date=2026-01-01",
        headers=get_auth_headers("accountant_test"),
    )
    assert invalid_finance.status_code == 400

    invalid_performance = client.get(
        "/reports/teacher-performance?start_date=2026-12-31&end_date=2026-01-01",
        headers=get_auth_headers("accountant_test"),
    )
    assert invalid_performance.status_code == 400

    invalid_overview = client.get(
        "/reports/management-overview?start_date=2026-12-31&end_date=2026-01-01",
        headers=get_auth_headers("accountant_test"),
    )
    assert invalid_overview.status_code == 400

    notifications = client.get("/dashboard/notifications", headers=get_auth_headers("teacher_test"))
    assert notifications.status_code == 200, notifications.text
    body = notifications.json()
    assert isinstance(body["data"], list)
    assert body["unread_count"] == len(body["data"])


def test_management_overview_joins_student_no_cartesian_and_excludes_deleted_student(client, db_session):
    cls = Class_(code="OV_CLS_01", name="Overview Class", status="active", mode="both", default_fee=500000)
    s1 = Student(code="S_OV_1", full_name="Overview Student 1", status="active")
    s2 = Student(code="S_OV_2", full_name="Overview Student 2", status="active")
    s_del = Student(code="S_OV_DEL", full_name="Overview Deleted Student", status="active", deleted_at=utc_now())
    db_session.add_all([cls, s1, s2, s_del])
    db_session.flush()

    inv1 = TuitionInvoice(
        student_id=s1.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=500000,
        discount=0,
        surcharge=0,
        total_due=500000,
        total_paid=200000,
        remaining=300000,
        due_date=date(2026, 9, 30),
        status="partial",
    )
    inv2 = TuitionInvoice(
        student_id=s2.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=300000,
        discount=0,
        surcharge=0,
        total_due=300000,
        total_paid=300000,
        remaining=0,
        due_date=date(2026, 9, 30),
        status="paid",
    )
    inv_del = TuitionInvoice(
        student_id=s_del.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=999000,
        discount=0,
        surcharge=0,
        total_due=999000,
        total_paid=0,
        remaining=999000,
        due_date=date(2026, 9, 30),
        status="unpaid",
    )
    db_session.add_all([inv1, inv2, inv_del])
    db_session.commit()

    try:
        for username in ("admin", "accountant_test"):
            res = client.get(
                "/reports/management-overview?start_date=2026-09-01&end_date=2026-09-30",
                headers=get_auth_headers(username),
            )
            assert res.status_code == 200, res.text
            finance = res.json()["finance"]
            assert finance["invoice_count"] == 2
            assert finance["total_due"] == 800000
            assert finance["total_paid"] == 500000
            assert finance["total_remaining"] == 300000
    finally:
        db_session.query(TuitionInvoice).filter(
            TuitionInvoice.student_id.in_([s1.id, s2.id, s_del.id])
        ).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id.in_([s1.id, s2.id, s_del.id])).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id == cls.id).delete(synchronize_session=False)
        db_session.commit()


def test_management_overview_hides_finance_from_teacher_with_view_financial(client, db_session):
    temp_teacher = Teacher(code="T_OV_FIN", full_name="Temp Overview Teacher", status="active", teaching_mode="both")
    cls_own = Class_(code="OV_CLS_OWN", name="Own Class", status="active", mode="both", default_fee=400000)
    cls_other = Class_(code="OV_CLS_OTH", name="Other Class", status="active", mode="both", default_fee=400000)
    s_own_1 = Student(code="S_OV_OWN1", full_name="Own Student 1", status="active")
    s_own_2 = Student(code="S_OV_OWN2", full_name="Own Student 2", status="active")
    s_other = Student(code="S_OV_OTH1", full_name="Other Student 1", status="active")
    db_session.add_all([temp_teacher, cls_own, cls_other, s_own_1, s_own_2, s_other])
    db_session.flush()

    temp_user = User(
        username="teacher_overview_fin_test",
        email="teacher_overview_fin_test@test.com",
        full_name="Teacher Overview Finance",
        role="teacher",
        teacher_id=temp_teacher.id,
        is_active=True,
        password_hash=get_password_hash("testpassword123"),
        permissions_json='["VIEW_DASHBOARD", "VIEW_ACADEMIC", "VIEW_FINANCIAL"]',
    )
    db_session.add(temp_user)
    db_session.add(ClassTeacher(class_id=cls_own.id, teacher_id=temp_teacher.id))
    db_session.add_all([
        StudentClass(student_id=s_own_1.id, class_id=cls_own.id, status="active"),
        StudentClass(student_id=s_own_2.id, class_id=cls_own.id, status="active"),
        StudentClass(student_id=s_other.id, class_id=cls_other.id, status="active"),
    ])
    db_session.add_all([
        TuitionInvoice(
            student_id=s_own_1.id,
            class_id=cls_own.id,
            period="2026-09",
            base_amount=400000,
            total_due=400000,
            total_paid=100000,
            remaining=300000,
            due_date=date(2026, 9, 30),
            status="partial",
        ),
        TuitionInvoice(
            student_id=s_own_2.id,
            class_id=cls_own.id,
            period="2026-09",
            base_amount=400000,
            total_due=400000,
            total_paid=0,
            remaining=400000,
            due_date=date(2026, 9, 30),
            status="unpaid",
        ),
        TuitionInvoice(
            student_id=s_other.id,
            class_id=cls_other.id,
            period="2026-09",
            base_amount=500000,
            total_due=500000,
            total_paid=500000,
            remaining=0,
            due_date=date(2026, 9, 30),
            status="paid",
        ),
    ])
    db_session.commit()

    try:
        res = client.get(
            "/reports/management-overview?start_date=2026-09-01&end_date=2026-09-30",
            headers=get_auth_headers(temp_user.username),
        )
        assert res.status_code == 200, res.text
        payload = res.json()
        assert payload["active_students"] == 2
        assert payload["finance"] == {
            "invoice_count": 0,
            "total_due": 0,
            "total_paid": 0,
            "total_remaining": 0,
            "overdue_count": 0,
            "collection_rate": 0,
        }
    finally:
        db_session.query(TuitionInvoice).filter(
            TuitionInvoice.student_id.in_([s_own_1.id, s_own_2.id, s_other.id])
        ).delete(synchronize_session=False)
        db_session.query(StudentClass).filter(
            StudentClass.student_id.in_([s_own_1.id, s_own_2.id, s_other.id])
        ).delete(synchronize_session=False)
        db_session.query(ClassTeacher).filter(
            ClassTeacher.class_id == cls_own.id
        ).delete(synchronize_session=False)
        db_session.query(User).filter(User.id == temp_user.id).delete(synchronize_session=False)
        db_session.query(Student).filter(
            Student.id.in_([s_own_1.id, s_own_2.id, s_other.id])
        ).delete(synchronize_session=False)
        db_session.query(Class_).filter(Class_.id.in_([cls_own.id, cls_other.id])).delete(synchronize_session=False)
        db_session.query(Teacher).filter(Teacher.id == temp_teacher.id).delete(synchronize_session=False)
        db_session.commit()
