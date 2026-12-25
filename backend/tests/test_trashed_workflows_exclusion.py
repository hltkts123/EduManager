import pytest
from datetime import date, time, datetime, timezone, timedelta
from app.models.class_ import Class_, ClassTeacher, ClassSubject
from app.models.teacher import Teacher, TeacherSubject
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from tests.helpers import get_auth_headers


def test_attendance_exclusion_trashed_lesson(client, db_session):
    headers = get_auth_headers()
    cls = Class_(name="Class Att Test 1", code="CAT01", status="active", mode="offline", default_fee=200000)
    db_session.add(cls)
    db_session.commit()

    now = datetime.now(timezone.utc)
    lesson = Lesson(
        class_id=cls.id,
        date=date.today(),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled",
        deleted_at=now
    )
    db_session.add(lesson)
    db_session.commit()

    student = Student(full_name="Student Att 1", code="SAT01", status="active")
    db_session.add(student)
    db_session.commit()

    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    db_session.commit()

    resp = client.post("/attendance/bulk", json={
        "lesson_id": lesson.id,
        "records": [{"student_id": student.id, "status": "present", "notes": ""}]
    }, headers=headers)
    assert resp.status_code == 400
    assert "xóa mềm" in resp.json()["detail"].lower()


def test_attendance_exclusion_trashed_class(client, db_session):
    headers = get_auth_headers()
    now = datetime.now(timezone.utc)
    cls = Class_(name="Class Att Trashed", code="CAT02", status="active", mode="offline", default_fee=200000, deleted_at=now)
    db_session.add(cls)
    db_session.commit()

    lesson = Lesson(
        class_id=cls.id,
        date=date.today(),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled"
    )
    db_session.add(lesson)
    db_session.commit()

    student = Student(full_name="Student Att 2", code="SAT02", status="active")
    db_session.add(student)
    db_session.commit()

    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    db_session.commit()

    resp = client.post("/attendance/bulk", json={
        "lesson_id": lesson.id,
        "records": [{"student_id": student.id, "status": "present", "notes": ""}]
    }, headers=headers)
    assert resp.status_code == 400
    assert "lớp đã bị xóa mềm" in resp.json()["detail"].lower()


def test_attendance_exclusion_trashed_student(client, db_session):
    headers = get_auth_headers()
    cls = Class_(name="Class Att Active", code="CAT03", status="active", mode="offline", default_fee=200000)
    db_session.add(cls)
    db_session.commit()

    lesson = Lesson(
        class_id=cls.id,
        date=date.today(),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled"
    )
    db_session.add(lesson)
    db_session.commit()

    now = datetime.now(timezone.utc)
    student = Student(full_name="Student Trashed", code="SAT03", status="active", deleted_at=now)
    db_session.add(student)
    db_session.commit()

    db_session.add(StudentClass(student_id=student.id, class_id=cls.id, status="active"))
    db_session.commit()

    resp = client.post("/attendance/bulk", json={
        "lesson_id": lesson.id,
        "records": [{"student_id": student.id, "status": "present", "notes": ""}]
    }, headers=headers)
    assert resp.status_code == 400
    assert "học sinh đã bị xóa mềm" in resp.json()["detail"].lower()


def test_timetable_and_dashboard_exclusion_trashed_class(client, db_session):
    headers = get_auth_headers()
    now = datetime.now(timezone.utc)
    cls_active = Class_(name="Active Class TT", code="CTT01", status="active", mode="offline", default_fee=200000)
    cls_deleted = Class_(name="Deleted Class TT", code="CTT02", status="active", mode="offline", default_fee=200000, deleted_at=now)
    db_session.add_all([cls_active, cls_deleted])
    db_session.commit()

    today = date.today()
    l_active = Lesson(class_id=cls_active.id, date=today, start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
    l_deleted_class = Lesson(class_id=cls_deleted.id, date=today, start_time=time(10, 0), end_time=time(11, 30), status="scheduled")
    db_session.add_all([l_active, l_deleted_class])
    db_session.commit()

    # 1. GET /lessons must only return lesson of active class
    resp = client.get(f"/lessons?start_date={today}&end_date={today}", headers=headers)
    assert resp.status_code == 200
    returned_ids = [item["id"] for item in resp.json()]
    assert l_active.id in returned_ids
    assert l_deleted_class.id not in returned_ids

    # 2. GET /dashboard/today-sessions must only return lesson of active class
    resp_today = client.get("/dashboard/today-sessions", headers=headers)
    assert resp_today.status_code == 200
    today_ids = [item["id"] for item in resp_today.json()]
    assert l_active.id in today_ids
    assert l_deleted_class.id not in today_ids

    # 3. Cannot create lesson for soft-deleted class
    resp_create = client.post("/lessons", json={
        "class_id": cls_deleted.id,
        "date": str(today + timedelta(days=1)),
        "start_time": "14:00",
        "end_time": "15:30",
        "status": "scheduled",
        "mode": "offline"
    }, headers=headers)
    assert resp_create.status_code == 400
    assert "lớp đã bị xóa mềm" in resp_create.json()["detail"].lower()

    # 4. Cannot update lesson belonging to soft-deleted class
    resp_update = client.put(f"/lessons/{l_deleted_class.id}", json={
        "notes": "trying to update"
    }, headers=headers)
    assert resp_update.status_code == 400
    assert "lớp đã bị xóa mềm" in resp_update.json()["detail"].lower()


def test_tuition_exclusion_trashed_records(client, db_session):
    headers = get_auth_headers()
    now = datetime.now(timezone.utc)
    cls_active = Class_(name="Tuition Active Class", code="CTU01", status="active", mode="offline", default_fee=500000)
    cls_deleted = Class_(name="Tuition Deleted Class", code="CTU02", status="active", mode="offline", default_fee=500000, deleted_at=now)
    st_active = Student(full_name="Tuition Active Student", code="STU01", status="active")
    st_deleted = Student(full_name="Tuition Trashed Student", code="STU02", status="active", deleted_at=now)
    db_session.add_all([cls_active, cls_deleted, st_active, st_deleted])
    db_session.commit()

    # Direct invoice creation tests:
    # Cannot create invoice for soft-deleted student
    resp1 = client.post("/tuition/invoices", json={
        "student_id": st_deleted.id,
        "class_id": cls_active.id,
        "period": "2026-10",
        "base_amount": 500000
    }, headers=headers)
    assert resp1.status_code == 400
    assert "học sinh đã bị xóa" in resp1.json()["detail"].lower()

    # Cannot create invoice for soft-deleted class
    resp2 = client.post("/tuition/invoices", json={
        "student_id": st_active.id,
        "class_id": cls_deleted.id,
        "period": "2026-10",
        "base_amount": 500000
    }, headers=headers)
    assert resp2.status_code == 400
    assert "lớp học đã bị xóa" in resp2.json()["detail"].lower()

    # Bulk preview test: memberships involving soft-deleted class or student must not be included
    db_session.add(StudentClass(student_id=st_active.id, class_id=cls_active.id, status="active"))
    db_session.add(StudentClass(student_id=st_deleted.id, class_id=cls_active.id, status="active"))
    db_session.add(StudentClass(student_id=st_active.id, class_id=cls_deleted.id, status="active"))
    db_session.commit()

    resp_prev = client.post("/tuition/invoices/preview-bulk", json={
        "period": "2026-10",
        "class_id": cls_active.id
    }, headers=headers)
    assert resp_prev.status_code == 200
    preview_data = resp_prev.json()
    student_ids_in_preview = [item["student_id"] for item in preview_data["items"]]
    assert st_active.id in student_ids_in_preview
    assert st_deleted.id not in student_ids_in_preview


def test_relations_exclusion_of_trashed_records(client, db_session):
    headers = get_auth_headers()
    now = datetime.now(timezone.utc)
    cls = Class_(name="Relation Class", code="CREL01", status="active", mode="offline", default_fee=100000)
    db_session.add(cls)
    db_session.commit()

    st_active = Student(full_name="Active Student Rel", code="SREL01", status="active", grade=6)
    st_deleted = Student(full_name="Deleted Student Rel", code="SREL02", status="active", grade=7, deleted_at=now)
    db_session.add_all([st_active, st_deleted])
    db_session.commit()

    db_session.add(StudentClass(student_id=st_active.id, class_id=cls.id, status="active"))
    db_session.add(StudentClass(student_id=st_deleted.id, class_id=cls.id, status="active"))

    tch_active = Teacher(full_name="Active Teacher Rel", code="TREL01", status="active", teaching_mode="both")
    tch_deleted = Teacher(full_name="Deleted Teacher Rel", code="TREL02", status="active", teaching_mode="both", deleted_at=now)
    db_session.add_all([tch_active, tch_deleted])
    db_session.commit()

    db_session.add(ClassTeacher(class_id=cls.id, teacher_id=tch_active.id))
    db_session.add(ClassTeacher(class_id=cls.id, teacher_id=tch_deleted.id))

    sbj_active = Subject(name="Active Sbj Rel", status="active")
    sbj_deleted = Subject(name="Deleted Sbj Rel", status="active", deleted_at=now)
    db_session.add_all([sbj_active, sbj_deleted])
    db_session.commit()

    db_session.add(ClassSubject(class_id=cls.id, subject_id=sbj_active.id))
    db_session.add(ClassSubject(class_id=cls.id, subject_id=sbj_deleted.id))
    db_session.commit()

    # Query class details via API
    resp = client.get(f"/classes", headers=headers)
    assert resp.status_code == 200
    classes = resp.json()["data"]
    target_cls = next(c for c in classes if c["id"] == cls.id)

    assert target_cls["student_count"] == 1
    assert st_active.id in target_cls["student_ids"]
    assert st_deleted.id not in target_cls["student_ids"]
    assert tch_active.id in target_cls["teacher_ids"]
    assert tch_deleted.id not in target_cls["teacher_ids"]
    assert sbj_active.id in target_cls["subject_ids"]
    assert sbj_deleted.id not in target_cls["subject_ids"]
    assert target_cls["grades"] == [6]
