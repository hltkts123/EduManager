import pytest
from datetime import date, datetime
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from app.models.lesson import Lesson, LessonStudent
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.middleware.auth import create_access_token
from app.utils.time import utc_now

@pytest.fixture
def auth_headers(db_session):
    token = create_access_token(data={"sub": "admin"})
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture
def test_setup(db_session):
    # Setup test students and class
    s1 = db_session.query(Student).filter(Student.id == 101).first()
    if not s1:
        s1 = Student(id=101, full_name="Student 101", code="S101", status="active")
        db_session.add(s1)
    s2 = db_session.query(Student).filter(Student.id == 102).first()
    if not s2:
        s2 = Student(id=102, full_name="Student 102", code="S102", status="active")
        db_session.add(s2)
    s3 = db_session.query(Student).filter(Student.id == 103).first()
    if not s3:
        s3 = Student(id=103, full_name="Student 103", code="S103", status="active")
        db_session.add(s3)

    cls = db_session.query(Class_).filter(Class_.id == 10).first()
    if not cls:
        cls = Class_(id=10, name="Class 10", code="C010", status="active", mode="both", default_fee=1000)
        db_session.add(cls)

    # Clean existing memberships for class 10
    db_session.query(StudentClass).filter(StudentClass.class_id == 10).delete()
    db_session.commit()

    return {"s1": 101, "s2": 102, "s3": 103, "cls": 10}


def test_create_single_lesson_copies_class_students(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    # Enroll s1 and s2 in class
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Create single lesson without explicit student_ids
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-15",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    lesson_id = resp.json()["id"]

    # Verify LessonStudent rows were copied from class
    ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    student_ids = {r.student_id for r in ls_rows}
    assert student_ids == {s1, s2}
    assert len(ls_rows) == 2


def test_add_student_to_class_does_not_change_old_lesson_students(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    # Initially only s1 is in class
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    # Create lesson
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-16",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    # Now add s2 to class
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Verify old LessonStudent DB rows still only contain s1
    ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    assert [r.student_id for r in ls_rows] == [s1]

    # Verify endpoint GET /lessons/{id}/students returns only s1 (no retroactive addition)
    resp_students = client.get(f"/lessons/{lesson_id}/students", headers=auth_headers)
    assert resp_students.status_code == 200
    returned_sids = [s["id"] for s in resp_students.json()]
    assert returned_sids == [s1]


def test_remove_student_from_class_does_not_change_old_lesson_students(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    # Both s1 and s2 in class
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Create lesson
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-17",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    # Deactivate / withdraw s2 from class
    sc2 = db_session.query(StudentClass).filter(StudentClass.class_id == cls_id, StudentClass.student_id == s2).first()
    sc2.status = "inactive"
    db_session.commit()

    # Verify old LessonStudent DB rows still contain both s1 and s2
    ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    student_ids = {r.student_id for r in ls_rows}
    assert student_ids == {s1, s2}

    # Verify endpoint GET /lessons/{id}/students returns both s1 and s2 (preserves historical snapshot)
    resp_students = client.get(f"/lessons/{lesson_id}/students", headers=auth_headers)
    returned_sids = {s["id"] for s in resp_students.json()}
    assert returned_sids == {s1, s2}


def test_recurring_lesson_membership_behavior(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1 = test_setup["s1"]

    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-19",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1], # Mon
        "end_type": "count",
        "end_count": 3
    }, headers=auth_headers)
    assert resp.status_code == 200
    series_id = resp.json()["series_id"]

    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).all()
    assert len(lessons) == 3

    # Each occurrence has its own independent LessonStudent row
    for l in lessons:
        ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l.id).all()
        assert len(ls_rows) == 1
        assert ls_rows[0].student_id == s1


def test_duplicate_lesson_student_behavior(db_session, test_setup):
    cls_id = test_setup["cls"]
    s1 = test_setup["s1"]

    les = Lesson(
        class_id=cls_id,
        teacher_id=1,
        date=date(2026, 10, 20),
        start_time=date(2026, 10, 20).ctime(), # time object or string
        end_time=date(2026, 10, 20).ctime(),
        status="scheduled"
    )
    from datetime import time
    les.start_time = time(14, 0)
    les.end_time = time(15, 30)
    db_session.add(les)
    db_session.flush()

    # The database prevents duplicate membership snapshots.
    ls1 = LessonStudent(lesson_id=les.id, student_id=s1)
    ls2 = LessonStudent(lesson_id=les.id, student_id=s1)
    db_session.add(ls1)
    db_session.commit()
    db_session.add(ls2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == les.id).all()
    assert len(rows) == 1
    assert rows[0].student_id == s1


def test_empty_class_lesson_keeps_empty_snapshot(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1 = test_setup["s1"]

    # Class has NO students initially
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-21",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    # In DB, 0 LessonStudent rows exist
    ls_count = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).count()
    assert ls_count == 0

    # GET /lessons/{id}/students returns [] initially
    resp1 = client.get(f"/lessons/{lesson_id}/students", headers=auth_headers)
    assert resp1.json() == []

    # Now add s1 to the class later
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    # Since there is no dynamic fallback, it should still return [] 
    # even though s1 is now in the class.
    resp2 = client.get(f"/lessons/{lesson_id}/students", headers=auth_headers)
    assert resp2.json() == []

def test_sync_future_lesson_with_class(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2, s3 = test_setup["s1"], test_setup["s2"], test_setup["s3"]

    # Initially s1 and s2 in class
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Create a future lesson (date way in the future so it doesn't fail the past check)
    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    # Now class changes: s2 leaves, s3 joins
    sc2 = db_session.query(StudentClass).filter(StudentClass.class_id == cls_id, StudentClass.student_id == s2).first()
    sc2.status = "inactive"
    db_session.add(StudentClass(class_id=cls_id, student_id=s3, status="active"))
    db_session.commit()

    # Explicit Sync
    resp_sync = client.post(f"/lessons/{lesson_id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync.status_code == 200
    
    returned_sids = {s["id"] for s in resp_sync.json()}
    assert returned_sids == {s1, s3}

    # Verify no duplicates in DB
    ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    assert len(ls_rows) == 2
    
    # Idempotent sync
    resp_sync2 = client.post(f"/lessons/{lesson_id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync2.status_code == 200
    ls_rows2 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    assert len(ls_rows2) == 2

def test_sync_past_lesson_refused(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    past_date = date.today().replace(year=date.today().year - 1).isoformat()
    
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": past_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    lesson_id = resp.json()["id"]
    
    resp_sync = client.post(f"/lessons/{lesson_id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync.status_code == 400
    assert "quá khứ" in resp_sync.json()["detail"]

def test_sync_lesson_with_attendance_refused(client, auth_headers, db_session, test_setup):
    from app.models.attendance import Attendance
    cls_id = test_setup["cls"]
    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    lesson_id = resp.json()["id"]

    # Add attendance
    db_session.add(Attendance(lesson_id=lesson_id, student_id=test_setup["s1"], status="present"))
    db_session.commit()
    
    resp_sync = client.post(f"/lessons/{lesson_id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync.status_code == 400
    assert "điểm danh" in resp_sync.json()["detail"]


def test_sync_empty_class_results_in_empty_snapshot(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1 = test_setup["s1"]

    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    db_session.query(StudentClass).filter(StudentClass.class_id == cls_id).delete()
    db_session.commit()

    resp_sync = client.post(f"/lessons/{lesson_id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync.status_code == 200
    assert resp_sync.json() == []

    ls_count = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).count()
    assert ls_count == 0


def test_recurring_lesson_sync_affects_only_selected(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1 = test_setup["s1"]
    
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()

    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1],
        "end_type": "count",
        "end_count": 3
    }, headers=auth_headers)
    assert resp.status_code == 200
    series_id = resp.json()["series_id"]

    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    assert len(lessons) == 3
    l1, l2, l3 = lessons

    db_session.query(StudentClass).filter(StudentClass.class_id == cls_id).delete()
    db_session.commit()

    resp_sync = client.post(f"/lessons/{l2.id}/sync-students-from-class", headers=auth_headers)
    assert resp_sync.status_code == 200

    assert db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l2.id).count() == 0

    ls1 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l1.id).all()
    assert len(ls1) == 1 and ls1[0].student_id == s1

    ls3 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l3.id).all()
    assert len(ls3) == 1 and ls3[0].student_id == s1

def test_protected_lesson_rejects_student_ids_replacement(client, auth_headers, db_session, test_setup):
    from app.models.attendance import Attendance
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": "2026-10-15",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": False
    }, headers=auth_headers)
    assert resp.status_code == 200
    lesson_id = resp.json()["id"]

    db_session.add(Attendance(lesson_id=lesson_id, student_id=s1, status="present"))
    db_session.commit()

    # Try updating student_ids
    resp_update = client.put(f"/lessons/{lesson_id}", json={
        "student_ids": [s1, s2]
    }, headers=auth_headers)
    
    assert resp_update.status_code == 400
    assert "điểm danh" in resp_update.json()["detail"]
    
    # Verify roster wasn't changed
    ls_rows = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson_id).all()
    assert len(ls_rows) == 1
    assert ls_rows[0].student_id == s1

def test_recurring_update_skips_protected_sibling_roster(client, auth_headers, db_session, test_setup):
    from app.models.attendance import Attendance
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1],
        "end_type": "count",
        "end_count": 3
    }, headers=auth_headers)
    assert resp.status_code == 200
    series_id = resp.json()["series_id"]

    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    assert len(lessons) == 3
    l1, l2, l3 = lessons

    # Mark l2 as protected
    db_session.add(Attendance(lesson_id=l2.id, student_id=s1, status="present"))
    db_session.commit()

    # Update all_series with new student roster [s1, s2] via l1
    # l1 is NOT protected, but l2 is. The update call should REJECT the whole operation.
    resp_update = client.put(f"/lessons/{l1.id}", json={
        "update_scope": "all_series",
        "student_ids": [s1, s2]
    }, headers=auth_headers)
    
    assert resp_update.status_code == 400
    assert "điểm danh" in resp_update.json()["detail"]
    
    # Check rosters remain unchanged
    ls1 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l1.id).all()
    assert {ls.student_id for ls in ls1} == {s1}
    
    ls3 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l3.id).all()
    assert {ls.student_id for ls in ls3} == {s1}
    
    ls2 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l2.id).all()
    assert {ls.student_id for ls in ls2} == {s1}

def test_recurring_update_allows_non_roster_edit_if_protected(client, auth_headers, db_session, test_setup):
    from app.models.attendance import Attendance
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1],
        "end_type": "count",
        "end_count": 3
    }, headers=auth_headers)
    assert resp.status_code == 200
    series_id = resp.json()["series_id"]

    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    l1, l2, l3 = lessons

    # Mark l2 as protected
    db_session.add(Attendance(lesson_id=l2.id, student_id=s1, status="present"))
    db_session.commit()

    # Update all_series with location change. Include SAME student_ids as it already has.
    resp_update = client.put(f"/lessons/{l1.id}", json={
        "update_scope": "all_series",
        "student_ids": [s1],
        "location": "New Location"
    }, headers=auth_headers)
    
    assert resp_update.status_code == 200
    
    db_session.refresh(l1)
    assert l1.location == "New Location"

def test_derived_student_count_zero_and_two(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    future_date = date.today().replace(year=date.today().year + 1).isoformat()

    # 1. Create lesson with 0 students explicitly
    resp0 = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "08:00",
        "end_time": "09:30",
        "student_ids": []
    }, headers=auth_headers)
    assert resp0.status_code == 200
    lid0 = resp0.json()["id"]
    assert resp0.json()["student_count"] == 0
    assert resp0.json()["student_ids"] == []

    # Verify single fetch returns count 0
    single0 = client.get(f"/lessons/{lid0}", headers=auth_headers).json()
    assert single0["student_count"] == 0
    assert single0["student_ids"] == []

    # 2. Create lesson with 2 students explicitly
    resp2 = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "10:00",
        "end_time": "11:30",
        "student_ids": [s1, s2]
    }, headers=auth_headers)
    assert resp2.status_code == 200
    lid2 = resp2.json()["id"]
    assert resp2.json()["student_count"] == 2
    assert set(resp2.json()["student_ids"]) == {s1, s2}

    # Verify single fetch returns count 2
    single2 = client.get(f"/lessons/{lid2}", headers=auth_headers).json()
    assert single2["student_count"] == 2
    assert set(single2["student_ids"]) == {s1, s2}

    # Verify list fetch derives count accurately without N+1 or fallback
    all_lessons = client.get(f"/lessons/?start_date={future_date}&end_date={future_date}", headers=auth_headers).json()
    by_id = {l["id"]: l for l in all_lessons}
    assert by_id[lid0]["student_count"] == 0
    assert by_id[lid2]["student_count"] == 2

def test_adding_class_member_without_sync_does_not_change_count(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    # Class has s1 initially
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "14:00",
        "end_time": "15:30",
    }, headers=auth_headers)
    assert resp.status_code == 200
    lid = resp.json()["id"]
    assert resp.json()["student_count"] == 1
    assert resp.json()["student_ids"] == [s1]

    # Add s2 to class membership
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Query lesson without sync: student_count MUST remain 1
    single = client.get(f"/lessons/{lid}", headers=auth_headers).json()
    assert single["student_count"] == 1
    assert single["student_ids"] == [s1]

    list_resp = client.get(f"/lessons/?start_date={future_date}&end_date={future_date}", headers=auth_headers).json()
    lesson_in_list = next(l for l in list_resp if l["id"] == lid)
    assert lesson_in_list["student_count"] == 1
    assert lesson_in_list["student_ids"] == [s1]

def test_explicit_sync_updates_derived_count(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    # Class has s1 initially
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "16:00",
        "end_time": "17:30",
    }, headers=auth_headers)
    lid = resp.json()["id"]
    assert resp.json()["student_count"] == 1

    # Add s2 to class membership
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Call sync endpoint
    sync_resp = client.post(f"/lessons/{lid}/sync-students-from-class", headers=auth_headers)
    assert sync_resp.status_code == 200
    assert len(sync_resp.json()) == 2

    # Verify derived count is now 2
    single = client.get(f"/lessons/{lid}", headers=auth_headers).json()
    assert single["student_count"] == 2
    assert set(single["student_ids"]) == {s1, s2}

def test_protected_historical_lesson_count_remains_stable(client, auth_headers, db_session, test_setup):
    from app.models.attendance import Attendance
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]
    
    db_session.add(StudentClass(class_id=cls_id, student_id=s1, status="active"))
    db_session.commit()

    past_date = date.today().replace(year=date.today().year - 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": past_date,
        "start_time": "14:00",
        "end_time": "15:30",
        "student_ids": [s1]
    }, headers=auth_headers)
    lid = resp.json()["id"]

    # Mark as protected with Attendance
    db_session.add(Attendance(lesson_id=lid, student_id=s1, status="present"))
    db_session.commit()

    # Add s2 to class
    db_session.add(StudentClass(class_id=cls_id, student_id=s2, status="active"))
    db_session.commit()

    # Verify count remains 1
    single = client.get(f"/lessons/{lid}", headers=auth_headers).json()
    assert single["student_count"] == 1
    assert single["student_ids"] == [s1]

    # Attempt to sync must fail (400) and preserve count
    sync_resp = client.post(f"/lessons/{lid}/sync-students-from-class", headers=auth_headers)
    assert sync_resp.status_code == 400

    single_after = client.get(f"/lessons/{lid}", headers=auth_headers).json()
    assert single_after["student_count"] == 1
    assert single_after["student_ids"] == [s1]

def test_recurring_occurrences_have_independent_derived_counts(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "18:00",
        "end_time": "19:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1],
        "end_type": "count",
        "end_count": 3,
        "student_ids": [s1, s2]
    }, headers=auth_headers)
    assert resp.status_code == 200
    series_id = resp.json()["series_id"]

    lessons = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    l1, l2, l3 = lessons

    # Edit l1 to have [s1] (count 1)
    upd1 = client.put(f"/lessons/{l1.id}", json={
        "update_scope": "single",
        "student_ids": [s1]
    }, headers=auth_headers)
    assert upd1.status_code == 200
    assert upd1.json()["student_count"] == 1

    # Edit l2 to have [] (count 0)
    upd2 = client.put(f"/lessons/{l2.id}", json={
        "update_scope": "single",
        "student_ids": []
    }, headers=auth_headers)
    assert upd2.status_code == 200
    assert upd2.json()["student_count"] == 0

    # l3 remains untouched with [s1, s2] (count 2)

    # Verify all 3 in list view
    list_resp = client.get("/lessons/", headers=auth_headers).json()
    by_id = {l["id"]: l for l in list_resp}
    assert by_id[l1.id]["student_count"] == 1
    assert by_id[l2.id]["student_count"] == 0
    assert by_id[l3.id]["student_count"] == 2

def test_soft_deleted_lesson_student_is_not_counted(client, auth_headers, db_session, test_setup):
    cls_id = test_setup["cls"]
    s1, s2 = test_setup["s1"], test_setup["s2"]

    future_date = date.today().replace(year=date.today().year + 1).isoformat()
    resp = client.post("/lessons/", json={
        "class_id": cls_id,
        "teacher_id": 1,
        "date": future_date,
        "start_time": "20:00",
        "end_time": "21:30",
        "student_ids": [s1, s2]
    }, headers=auth_headers)
    lid = resp.json()["id"]
    assert resp.json()["student_count"] == 2

    # Soft delete LessonStudent for s2
    ls_s2 = db_session.query(LessonStudent).filter(
        LessonStudent.lesson_id == lid,
        LessonStudent.student_id == s2
    ).first()
    assert ls_s2 is not None
    ls_s2.deleted_at = utc_now()
    db_session.commit()

    # Query single lesson
    single = client.get(f"/lessons/{lid}", headers=auth_headers).json()
    assert single["student_count"] == 1
    assert single["student_ids"] == [s1]

    # Query list of lessons
    list_resp = client.get(f"/lessons/?start_date={future_date}&end_date={future_date}", headers=auth_headers).json()
    lesson_in_list = next(l for l in list_resp if l["id"] == lid)
    assert lesson_in_list["student_count"] == 1
    assert lesson_in_list["student_ids"] == [s1]

