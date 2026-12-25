from datetime import date, time

from app.models.class_ import Class_, ClassTeacher
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.teacher import Teacher, TeacherSubject
from app.models.tuition import TuitionInvoice
from app.models.user import User
from app.middleware.auth import get_password_hash
from tests.helpers import get_auth_headers
from app.utils.time import utc_now


def test_teacher_only_sees_linked_teacher_scope(client, db_session):
    teacher = db_session.query(Teacher).filter(Teacher.id == 1).one()
    other_teacher = Teacher(code="T_SCOPE_OTHER", full_name="Other Scope Teacher", status="active")
    own_class = Class_(code="C_SCOPE_OWN", name="Scope Own Class", status="active", default_fee=1000)
    other_class = Class_(code="C_SCOPE_OTHER", name="Scope Other Class", status="active", default_fee=1000)
    own_student = Student(code="S_SCOPE_OWN", full_name="Own Scope Student", status="active")
    other_student = Student(code="S_SCOPE_OTHER", full_name="Other Scope Student", status="active")
    own_subject = Subject(name="Scope Own Subject", status="active")
    other_subject = Subject(name="Scope Other Subject", status="active")
    db_session.add_all([
        other_teacher,
        own_class,
        other_class,
        own_student,
        other_student,
        own_subject,
        other_subject,
    ])
    db_session.flush()
    db_session.add_all([
        ClassTeacher(class_id=own_class.id, teacher_id=teacher.id),
        ClassTeacher(class_id=other_class.id, teacher_id=other_teacher.id),
        StudentClass(class_id=own_class.id, student_id=own_student.id, status="active"),
        StudentClass(class_id=other_class.id, student_id=other_student.id, status="active"),
        TeacherSubject(teacher_id=teacher.id, subject_id=own_subject.id),
        TeacherSubject(teacher_id=other_teacher.id, subject_id=other_subject.id),
        Lesson(
            class_id=own_class.id,
            subject_id=own_subject.id,
            teacher_id=teacher.id,
            date=date.today(),
            start_time=time(8, 0),
            end_time=time(9, 30),
            status="scheduled",
        ),
        Lesson(
            class_id=other_class.id,
            subject_id=other_subject.id,
            teacher_id=other_teacher.id,
            date=date.today(),
            start_time=time(10, 0),
            end_time=time(11, 30),
            status="scheduled",
        ),
        TuitionInvoice(
            student_id=own_student.id,
            class_id=own_class.id,
            period=date.today().strftime("%Y-%m"),
            base_amount=100,
            total_due=100,
            total_paid=0,
            remaining=100,
            due_date=date.today(),
            status="unpaid",
        ),
        TuitionInvoice(
            student_id=other_student.id,
            class_id=other_class.id,
            period=date.today().strftime("%Y-%m"),
            base_amount=900,
            total_due=900,
            total_paid=0,
            remaining=900,
            due_date=date.today(),
            status="unpaid",
        ),
    ])
    db_session.commit()
    db_session.refresh(own_class)
    db_session.refresh(other_class)
    db_session.refresh(own_student)
    db_session.refresh(other_student)

    headers = get_auth_headers("teacher_test")

    classes = client.get("/classes?limit=100", headers=headers)
    assert classes.status_code == 200
    assert {item["id"] for item in classes.json()["data"]} == {own_class.id}

    students = client.get("/students?limit=100", headers=headers)
    assert students.status_code == 200
    assert {item["id"] for item in students.json()["data"]} == {own_student.id}

    own_student.class_ids = [own_class.id, other_class.id]
    db_session.add(StudentClass(class_id=other_class.id, student_id=own_student.id, status="active"))
    db_session.commit()
    student_detail = client.get(f"/students/{own_student.id}", headers=headers)
    assert student_detail.status_code == 200
    assert student_detail.json()["class_ids"] == [own_class.id]
    student_classes = client.get(f"/students/{own_student.id}/classes", headers=headers)
    assert student_classes.status_code == 200
    assert {item["id"] for item in student_classes.json()} == {own_class.id}

    teachers = client.get("/teachers?limit=100", headers=headers)
    assert teachers.status_code == 200
    assert {item["id"] for item in teachers.json()["data"]} == {teacher.id}

    subjects = client.get("/subjects?limit=100", headers=headers)
    assert subjects.status_code == 200
    assert {item["id"] for item in subjects.json()["data"]} == {own_subject.id}

    lessons = client.get("/lessons", headers=headers)
    assert lessons.status_code == 200
    assert {item["class_id"] for item in lessons.json()} == {own_class.id}

    stats = client.get("/dashboard/stats", headers=headers)
    assert stats.status_code == 200
    assert stats.json()["total_due"] == 0
    assert stats.json()["total_unpaid"] == 0

    assert client.get(f"/classes/{other_class.id}", headers=headers).status_code == 403
    assert client.get(f"/students/{other_student.id}", headers=headers).status_code == 403
    assert client.get(f"/teachers/{other_teacher.id}", headers=headers).status_code == 403
    assert client.get(f"/subjects/{other_subject.id}", headers=headers).status_code == 403

    scoped_search = client.get("/search/?q=Scope", headers=headers)
    assert scoped_search.status_code == 200, scoped_search.text
    search_payload = scoped_search.json()
    assert {item["id"] for item in search_payload["students"]} == {own_student.id}
    assert {item["id"] for item in search_payload["classes"]} == {own_class.id}
    assert {item["id"] for item in search_payload["subjects"]} == {own_subject.id}

    teacher_search = client.get("/search/?q=T001", headers=headers)
    assert teacher_search.status_code == 200, teacher_search.text
    assert {item["id"] for item in teacher_search.json()["teachers"]} == {teacher.id}


def test_soft_deleted_teacher_links_do_not_grant_scope(client, db_session):
    teacher = db_session.query(Teacher).filter(Teacher.id == 1).one()
    scoped_class = Class_(code="C_SCOPE_SOFT_DELETED", name="Soft Deleted Scope Class", status="active")
    scoped_subject = Subject(name="Soft Deleted Scope Subject", status="active")
    db_session.add_all([scoped_class, scoped_subject])
    db_session.flush()
    class_link = ClassTeacher(class_id=scoped_class.id, teacher_id=teacher.id)
    subject_link = TeacherSubject(teacher_id=teacher.id, subject_id=scoped_subject.id)
    db_session.add_all([class_link, subject_link])
    db_session.commit()

    headers = get_auth_headers("teacher_test")
    assert scoped_class.id in {
        item["id"] for item in client.get("/classes?limit=100", headers=headers).json()["data"]
    }
    assert scoped_subject.id in {
        item["id"] for item in client.get("/subjects?limit=100", headers=headers).json()["data"]
    }

    class_link.deleted_at = utc_now()
    subject_link.deleted_at = utc_now()
    db_session.commit()

    assert scoped_class.id not in {
        item["id"] for item in client.get("/classes?limit=100", headers=headers).json()["data"]
    }
    assert scoped_subject.id not in {
        item["id"] for item in client.get("/subjects?limit=100", headers=headers).json()["data"]
    }


def test_teacher_overview_is_scoped_and_exposes_operational_summary(client, db_session):
    teacher = db_session.query(Teacher).filter(Teacher.id == 1).one()
    own_class = Class_(code="C_PORTAL_OWN", name="Teacher Portal Own", status="active")
    other_teacher = Teacher(code="T_PORTAL_OTHER", full_name="Other Portal Teacher", status="active")
    other_class = Class_(code="C_PORTAL_OTHER", name="Teacher Portal Other", status="active")
    own_student = Student(code="S_PORTAL_OWN", full_name="Portal Own Student", status="active")
    other_student = Student(code="S_PORTAL_OTHER", full_name="Portal Other Student", status="active")
    subject = Subject(name="Portal Subject", status="active")
    db_session.add_all([own_class, other_teacher, other_class, own_student, other_student, subject])
    db_session.flush()
    own_lesson = Lesson(
        class_id=own_class.id,
        subject_id=subject.id,
        teacher_id=teacher.id,
        date=date.today(),
        start_time=time(8, 0),
        end_time=time(9, 0),
        status="scheduled",
    )
    other_lesson = Lesson(
        class_id=other_class.id,
        subject_id=subject.id,
        teacher_id=other_teacher.id,
        date=date.today(),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status="scheduled",
    )
    db_session.add_all([
        ClassTeacher(class_id=own_class.id, teacher_id=teacher.id),
        ClassTeacher(class_id=other_class.id, teacher_id=other_teacher.id),
        StudentClass(class_id=own_class.id, student_id=own_student.id, status="active"),
        StudentClass(class_id=other_class.id, student_id=other_student.id, status="active"),
        own_lesson,
        other_lesson,
    ])
    db_session.flush()
    from app.models.lesson import LessonStudent
    db_session.add(LessonStudent(lesson_id=own_lesson.id, student_id=own_student.id))
    db_session.commit()

    response = client.get("/dashboard/teacher-overview", headers=get_auth_headers("teacher_test"))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["teacher"]["id"] == teacher.id
    assert payload["summary"]["class_count"] == 1
    assert payload["summary"]["student_count"] == 1
    assert [item["id"] for item in payload["lessons"]] == [own_lesson.id]
    assert payload["lessons"][0]["student_count"] == 1

    forbidden = client.get("/dashboard/teacher-overview", headers=get_auth_headers("admin"))
    assert forbidden.status_code == 403


def test_parent_portal_is_limited_to_the_linked_student(client, db_session):
    own_class = Class_(code="C_PARENT_OWN", name="Parent Own Class", status="active")
    other_class = Class_(code="C_PARENT_OTHER", name="Parent Other Class", status="active")
    own_student = Student(code="S_PARENT_OWN", full_name="Parent Own Student", status="active")
    other_student = Student(code="S_PARENT_OTHER", full_name="Parent Other Student", status="active")
    subject = Subject(name="Parent Subject", status="active")
    db_session.add_all([own_class, other_class, own_student, other_student, subject])
    db_session.flush()
    own_lesson = Lesson(
        class_id=own_class.id,
        subject_id=subject.id,
        teacher_id=1,
        date=date.today(),
        start_time=time(8, 0),
        end_time=time(9, 0),
        status="scheduled",
    )
    other_lesson = Lesson(
        class_id=other_class.id,
        subject_id=subject.id,
        teacher_id=1,
        date=date.today(),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status="scheduled",
    )
    parent = User(
        username="parent_scope_test",
        email="parent_scope@test.com",
        full_name="Parent Scope",
        role="parent",
        student_id=own_student.id,
        is_active=True,
        password_hash=get_password_hash("testpassword123"),
    )
    db_session.add_all([
        StudentClass(class_id=own_class.id, student_id=own_student.id, status="active"),
        StudentClass(class_id=other_class.id, student_id=other_student.id, status="active"),
        own_lesson,
        other_lesson,
        parent,
    ])
    db_session.flush()
    from app.models.lesson import LessonStudent
    from app.models.attendance import Attendance
    db_session.add_all([
        LessonStudent(lesson_id=own_lesson.id, student_id=own_student.id),
        LessonStudent(lesson_id=other_lesson.id, student_id=other_student.id),
        Attendance(lesson_id=own_lesson.id, student_id=own_student.id, status="present"),
    ])
    db_session.commit()

    response = client.get("/dashboard/parent-overview", headers=get_auth_headers("parent_scope_test"))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["student"]["id"] == own_student.id
    assert [item["id"] for item in payload["classes"]] == [own_class.id]
    assert [item["id"] for item in payload["lessons"]] == [own_lesson.id]
    assert payload["lessons"][0]["attendance_status"] == "present"
    assert payload["recent_attendance"][0]["lesson_id"] == own_lesson.id

    stats = client.get("/dashboard/stats", headers=get_auth_headers("parent_scope_test"))
    assert stats.status_code == 200, stats.text
    assert stats.json()["total_students"] == 1
    assert stats.json()["active_classes"] == 1
    assert stats.json()["total_teachers"] == 0
    assert stats.json()["total_due"] == 0

    today = client.get("/dashboard/today-sessions", headers=get_auth_headers("parent_scope_test"))
    assert today.status_code == 200, today.text
    assert {item["id"] for item in today.json()} == {own_lesson.id}

    reminders = client.get("/dashboard/reminders", headers=get_auth_headers("parent_scope_test"))
    assert reminders.status_code == 200, reminders.text
    assert reminders.json()["total_needing_attention"] == 0
    assert reminders.json()["lessons"] == []

    notifications = client.get("/dashboard/notifications", headers=get_auth_headers("parent_scope_test"))
    assert notifications.status_code == 200, notifications.text
    assert all(item["kind"] not in ("attendance", "schedule") for item in notifications.json()["data"])


def test_lesson_conflicts_scoped_and_finance_and_parent_invoices_restricted(client, db_session):
    import json
    from datetime import timedelta

    other_teacher = Teacher(code="T_CONFLICT_OTHER", full_name="Other Conflict Teacher", status="active")
    other_class = Class_(code="C_CONFLICT_OTHER", name="Other Conflict Class", status="active")
    own_student = Student(code="S_INV_OWN", full_name="Parent Invoice Own", status="active")
    other_student = Student(code="S_INV_OTHER", full_name="Parent Invoice Other", status="active")
    db_session.add_all([other_teacher, other_class, own_student, other_student])
    db_session.flush()

    conflict_day = date.today() + timedelta(days=5)
    own_lesson = Lesson(
        class_id=1,
        teacher_id=1,
        date=conflict_day,
        start_time=time(14, 0),
        end_time=time(15, 0),
        location="Room-Scope-A",
        status="scheduled",
    )
    other_lesson = Lesson(
        class_id=other_class.id,
        teacher_id=other_teacher.id,
        date=conflict_day,
        start_time=time(14, 0),
        end_time=time(15, 0),
        location="Room-Scope-A",
        status="scheduled",
    )
    parent_user = User(
        username="parent_invoice_scope_test",
        email="parent_invoice_scope@test.com",
        full_name="Parent Invoice Scope",
        role="parent",
        student_id=own_student.id,
        is_active=True,
        password_hash=get_password_hash("testpassword123"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_ACADEMIC", "VIEW_FINANCIAL"]),
    )
    teacher_fin_user = User(
        username="teacher_fin_scope_test",
        email="teacher_fin_scope@test.com",
        full_name="Teacher Fin Scope",
        role="teacher",
        teacher_id=other_teacher.id,
        is_active=True,
        password_hash=get_password_hash("testpassword123"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_ACADEMIC", "VIEW_FINANCIAL"]),
    )
    db_session.add_all([
        own_lesson,
        other_lesson,
        parent_user,
        teacher_fin_user,
        TuitionInvoice(
            student_id=own_student.id,
            class_id=other_class.id,
            period=conflict_day.strftime("%Y-%m"),
            base_amount=100000,
            total_due=100000,
            total_paid=0,
            remaining=100000,
            status="unpaid",
        ),
        TuitionInvoice(
            student_id=other_student.id,
            class_id=other_class.id,
            period=conflict_day.strftime("%Y-%m"),
            base_amount=200000,
            total_due=200000,
            total_paid=0,
            remaining=200000,
            status="unpaid",
        ),
    ])
    db_session.commit()

    try:
        conflicts_teacher = client.get(
            f"/lessons/conflicts?date={conflict_day.isoformat()}&start_time=14:15&end_time=14:45&location=Room-Scope-A",
            headers=get_auth_headers("teacher_test"),
        )
        assert conflicts_teacher.status_code == 200, conflicts_teacher.text
        conflict_ids = {item["lesson_id"] for item in conflicts_teacher.json()["conflicts"]}
        assert own_lesson.id in conflict_ids
        assert other_lesson.id not in conflict_ids

        conflicts_accountant = client.get(
            f"/lessons/conflicts?date={conflict_day.isoformat()}&start_time=14:15&end_time=14:45&location=Room-Scope-A",
            headers=get_auth_headers("accountant_test"),
        )
        assert conflicts_accountant.status_code == 403

        own_invoices = client.get(
            f"/students/{own_student.id}/invoices",
            headers=get_auth_headers("parent_invoice_scope_test"),
        )
        assert own_invoices.status_code == 200, own_invoices.text
        assert len(own_invoices.json()) == 1

        other_invoices = client.get(
            f"/students/{other_student.id}/invoices",
            headers=get_auth_headers("parent_invoice_scope_test"),
        )
        assert other_invoices.status_code == 403

        teacher_fin_summary = client.get(
            f"/reports/finance-summary?start_date={conflict_day.isoformat()}&end_date={conflict_day.isoformat()}",
            headers=get_auth_headers("teacher_fin_scope_test"),
        )
        assert teacher_fin_summary.status_code == 403
    finally:
        db_session.query(User).filter(
            User.username.in_(["parent_invoice_scope_test", "teacher_fin_scope_test"])
        ).delete(synchronize_session=False)
        db_session.commit()
