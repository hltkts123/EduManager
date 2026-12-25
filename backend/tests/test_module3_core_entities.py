import json
from datetime import date, datetime, time, timedelta

from app.models.attendance import Attendance
from app.models.class_ import Class_, ClassSubject, ClassTeacher
from app.models.lesson import Lesson, LessonStudent
from app.models.student import Student, StudentClass
from app.models.subject import Subject
from app.models.teacher import Teacher, TeacherSubject
from app.models.user import User
from app.utils.time import utc_now, vn_today
from tests.helpers import get_auth_headers


def _create_user(db_session, username: str, role: str, *, student_id=None, teacher_id=None, permissions=None):
    user = User(
        username=username,
        email=f"{username}@example.com",
        password_hash="not-used-in-jwt-tests",
        full_name=f"User {username}",
        role=role,
        is_active=True,
        student_id=student_id,
        teacher_id=teacher_id,
        permissions_json=json.dumps(permissions) if permissions is not None else None,
    )
    db_session.add(user)
    db_session.flush()
    return user


def test_search_masks_sensitive_fields_and_escapes_wildcards(client, db_session):
    teacher = Teacher(
        code="GV_SEARCH_1",
        full_name="Thầy Hoàng Bảo Mật",
        phone="0901234567",
        email="hoang@example.com",
        hourly_rate=350000,
        notes="Ghi chú nội bộ lương giáo viên",
        status="active",
    )
    student = Student(
        code="HS_SEARCH_1",
        full_name="Nguyễn 100% Chăm Chỉ",
        notes="Ghi chú nội bộ học sinh",
        status="active",
    )
    other_student = Student(
        code="HS_SEARCH_2",
        full_name="Trần Bình Thường",
        status="active",
    )
    db_session.add_all([teacher, student, other_student])
    db_session.commit()

    headers = get_auth_headers("admin")
    res = client.get("/search/", params={"q": "Hoàng Bảo Mật"}, headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert len(data["teachers"]) == 1
    teacher_item = data["teachers"][0]
    assert teacher_item["full_name"] == "Thầy Hoàng Bảo Mật"
    assert "hourly_rate" not in teacher_item
    assert "notes" not in teacher_item
    assert "phone" not in teacher_item

    # '%' wildcard must be escaped and only match literal '%'
    res_pct = client.get("/search/", params={"q": "100%"}, headers=headers)
    assert res_pct.status_code == 200
    student_names = [s["full_name"] for s in res_pct.json()["students"]]
    assert "Nguyễn 100% Chăm Chỉ" in student_names
    assert "Trần Bình Thường" not in student_names
    for s in res_pct.json()["students"]:
        assert "notes" not in s


def test_teachers_hide_hourly_rate_and_notes_without_financial_permission(client, db_session):
    teacher = Teacher(
        code="GV_FIN_1",
        full_name="Cô Lan Tài Chính",
        hourly_rate=420000,
        notes="Thỏa thuận riêng",
        status="active",
    )
    db_session.add(teacher)
    db_session.flush()
    _create_user(db_session, "staff_nofin", "staff")
    db_session.commit()

    staff_headers = get_auth_headers("staff_nofin")
    res_list = client.get("/teachers/?limit=100", headers=staff_headers)
    assert res_list.status_code == 200
    matched = [t for t in res_list.json()["data"] if t["id"] == teacher.id]
    assert len(matched) == 1
    assert matched[0]["hourly_rate"] is None
    assert matched[0]["notes"] is None

    res_detail = client.get(f"/teachers/{teacher.id}", headers=staff_headers)
    assert res_detail.status_code == 200
    assert res_detail.json()["hourly_rate"] is None
    assert res_detail.json()["notes"] is None

    # Admin still sees full sensitive fields and DB value was not mutated
    admin_headers = get_auth_headers("admin")
    res_admin = client.get(f"/teachers/{teacher.id}", headers=admin_headers)
    assert res_admin.status_code == 200
    assert res_admin.json()["hourly_rate"] == 420000
    assert res_admin.json()["notes"] == "Thỏa thuận riêng"


def test_parent_cannot_view_other_students_in_class_or_unrelated_subjects(client, db_session):
    child = Student(code="HS_PAR_1", full_name="Con Phụ Huynh", status="active")
    classmate = Student(code="HS_PAR_2", full_name="Bạn Cùng Lớp", parent_phone="0912345678", status="active")
    cls = Class_(code="LH_PAR_1", name="Lớp Phụ Huynh Test", default_fee=200000, fee_type="per_session", status="active")
    unrelated_subject = Subject(name="Môn Học Bí Mật", status="active")
    db_session.add_all([child, classmate, cls, unrelated_subject])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=child.id, class_id=cls.id, status="active"),
        StudentClass(student_id=classmate.id, class_id=cls.id, status="active"),
    ])
    _create_user(
        db_session,
        "parent_scope_test",
        "parent",
        student_id=child.id,
        permissions=["VIEW_DASHBOARD", "VIEW_ACADEMIC"],
    )
    db_session.commit()

    parent_headers = get_auth_headers("parent_scope_test")
    res_students = client.get(f"/classes/{cls.id}/students", headers=parent_headers)
    assert res_students.status_code == 200
    returned_ids = [s["id"] for s in res_students.json()]
    assert returned_ids == [child.id]

    res_subject = client.get(f"/subjects/{unrelated_subject.id}", headers=parent_headers)
    assert res_subject.status_code == 403


def test_include_deleted_and_restore_require_trash_permissions(client, db_session):
    student = Student(code="HS_DEL_1", full_name="HS Xóa Mềm", status="active", deleted_at=utc_now())
    cls = Class_(code="LH_DEL_1", name="Lớp Xóa Mềm", default_fee=150000, fee_type="per_session", status="active", deleted_at=utc_now())
    db_session.add_all([student, cls])
    _create_user(db_session, "staff_notrash", "staff")
    db_session.commit()

    staff_headers = get_auth_headers("staff_notrash")
    assert client.get("/students/?include_deleted=true", headers=staff_headers).status_code == 403
    assert client.get("/classes/?include_deleted=true", headers=staff_headers).status_code == 403
    assert client.get("/teachers/?include_deleted=true", headers=staff_headers).status_code == 403
    assert client.get("/subjects/?include_deleted=true", headers=staff_headers).status_code == 403
    assert client.post(f"/students/restore/{student.id}", headers=staff_headers).status_code == 403
    assert client.post(f"/classes/restore/{cls.id}", headers=staff_headers).status_code == 403

    admin_headers = get_auth_headers("admin")
    assert client.get("/students/?include_deleted=true", headers=admin_headers).status_code == 200
    assert client.post(f"/students/restore/{student.id}", headers=admin_headers).status_code == 200


def test_class_create_update_dedup_dates_status_and_student_timestamps(client, db_session):
    subject = Subject(name="Môn Dedupe", status="active")
    teacher = Teacher(code="GV_DED_1", full_name="GV Dedupe", status="active")
    student1 = Student(code="HS_DED_1", full_name="HS Dedupe 1", status="active")
    student2 = Student(code="HS_DED_2", full_name="HS Dedupe 2", status="active")
    db_session.add_all([subject, teacher, student1, student2])
    db_session.commit()

    headers = get_auth_headers("admin")
    # Duplicate IDs in create_class should deduplicate cleanly (no 500, no orphan)
    res_create = client.post(
        "/classes/",
        json={
            "name": "Lớp Dedupe Test",
            "default_fee": 250000,
            "fee_type": "per_session",
            "status": "active",
            "subject_ids": [subject.id, subject.id],
            "teacher_ids": [teacher.id, teacher.id],
            "student_ids": [student1.id, student1.id],
            "start_date": "2026-09-01",
            "end_date": "2026-12-31",
        },
        headers=headers,
    )
    assert res_create.status_code == 200, res_create.text
    cls_data = res_create.json()
    assert cls_data["subject_ids"] == [subject.id]
    assert cls_data["teacher_ids"] == [teacher.id]
    assert cls_data["student_ids"] == [student1.id]

    sc1 = db_session.query(StudentClass).filter(
        StudentClass.class_id == cls_data["id"],
        StudentClass.student_id == student1.id,
    ).first()
    assert sc1 is not None and sc1.joined_at is not None

    # Update class: swap student1 -> student2 with duplicate IDs; student1 gets left_at
    res_update = client.put(
        f"/classes/{cls_data['id']}",
        json={
            "teacher_ids": [teacher.id, teacher.id],
            "subject_ids": [subject.id, subject.id],
            "student_ids": [student2.id, student2.id],
        },
        headers=headers,
    )
    assert res_update.status_code == 200, res_update.text
    db_session.expire_all()
    sc1_after = db_session.query(StudentClass).filter(
        StudentClass.class_id == cls_data["id"],
        StudentClass.student_id == student1.id,
    ).first()
    assert sc1_after.status == "inactive"
    assert sc1_after.left_at is not None

    # Invalid date range and status="archived" bypass must be rejected
    res_bad_dates = client.put(
        f"/classes/{cls_data['id']}",
        json={"end_date": "2026-08-01"},
        headers=headers,
    )
    assert res_bad_dates.status_code == 400

    res_archived = client.put(
        f"/classes/{cls_data['id']}",
        json={"status": "archived"},
        headers=headers,
    )
    assert res_archived.status_code == 422


def test_validation_blocks_null_required_fields_and_negative_hourly_rate(client, db_session):
    student = Student(code="HS_VAL_1", full_name="HS Validate", status="active")
    teacher = Teacher(code="GV_VAL_1", full_name="GV Validate", status="active")
    cls = Class_(code="LH_VAL_1", name="Lớp Validate", default_fee=150000, fee_type="per_session", status="active")
    subject = Subject(name="Môn Validate", status="active")
    db_session.add_all([student, teacher, cls, subject])
    db_session.commit()

    headers = get_auth_headers("admin")
    assert client.put(f"/students/{student.id}", json={"full_name": "   "}, headers=headers).status_code == 422
    assert client.put(f"/students/{student.id}", json={"status": ""}, headers=headers).status_code == 422
    assert client.put(f"/teachers/{teacher.id}", json={"full_name": "   "}, headers=headers).status_code == 422
    assert client.put(f"/teachers/{teacher.id}", json={"hourly_rate": -10000}, headers=headers).status_code == 422
    assert client.put(f"/classes/{cls.id}", json={"name": None}, headers=headers).status_code == 400
    assert client.put(f"/classes/{cls.id}", json={"status": None}, headers=headers).status_code == 422
    assert client.put(f"/subjects/{subject.id}", json={"name": "   "}, headers=headers).status_code == 422
    assert client.put(f"/subjects/{subject.id}", json={"name": None}, headers=headers).status_code == 422


def test_trash_and_subject_restore_return_409_on_active_name_conflict(client, db_session):
    active_cls = Class_(code="LH_CNF_1", name="Lớp Trùng Tên", default_fee=200000, fee_type="per_session", status="active")
    deleted_cls = Class_(code="LH_CNF_2", name="lớp trùng tên", default_fee=200000, fee_type="per_session", status="active", deleted_at=utc_now())
    active_sub = Subject(name="Môn Trùng Tên", status="active")
    deleted_sub = Subject(name="môn trùng tên", status="active", deleted_at=utc_now())
    db_session.add_all([active_cls, deleted_cls, active_sub, deleted_sub])
    db_session.commit()

    headers = get_auth_headers("admin")
    res_trash_cls = client.post(f"/trash/restore/classes/{deleted_cls.id}", headers=headers)
    assert res_trash_cls.status_code == 409

    res_trash_sub = client.post(f"/trash/restore/subjects/{deleted_sub.id}", headers=headers)
    assert res_trash_sub.status_code == 409

    res_sub = client.post(f"/subjects/restore/{deleted_sub.id}", headers=headers)
    assert res_sub.status_code == 409


def test_class_soft_delete_and_bulk_delete_cascade_safe(client, db_session):
    today = vn_today()
    cls1 = Class_(code="LH_DELC_1", name="Lớp Cascade 1", default_fee=200000, fee_type="per_session", status="active")
    cls2 = Class_(code="LH_DELC_2", name="Lớp Cascade 2", default_fee=200000, fee_type="per_session", status="active")
    student = Student(code="HS_DELC_1", full_name="HS Cascade", status="active")
    db_session.add_all([cls1, cls2, student])
    db_session.flush()

    sc1 = StudentClass(student_id=student.id, class_id=cls1.id, status="active", joined_at=utc_now())
    sc2 = StudentClass(student_id=student.id, class_id=cls2.id, status="active", joined_at=utc_now())
    past_lesson = Lesson(
        class_id=cls1.id,
        date=today - timedelta(days=2),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="completed",
    )
    future_unprotected = Lesson(
        class_id=cls1.id,
        date=today + timedelta(days=2),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled",
    )
    future_protected = Lesson(
        class_id=cls1.id,
        date=today + timedelta(days=3),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled",
    )
    cls2_future = Lesson(
        class_id=cls2.id,
        date=today + timedelta(days=1),
        start_time=time(18, 0),
        end_time=time(19, 30),
        status="scheduled",
    )
    db_session.add_all([sc1, sc2, past_lesson, future_unprotected, future_protected, cls2_future])
    db_session.flush()

    ls_unprotected = LessonStudent(lesson_id=future_unprotected.id, student_id=student.id)
    att_protected = Attendance(lesson_id=future_protected.id, student_id=student.id, status="present")
    db_session.add_all([ls_unprotected, att_protected])
    db_session.commit()

    headers = get_auth_headers("admin")
    res_single = client.delete(f"/classes/{cls1.id}", headers=headers)
    assert res_single.status_code == 200
    body = res_single.json()
    assert body["ok"] is True
    assert body["affected_memberships"] == 1
    assert body["affected_future_lessons"] == 1

    db_session.expire_all()
    assert db_session.query(Class_).filter(Class_.id == cls1.id).first().deleted_at is not None
    sc1_after = db_session.query(StudentClass).filter(StudentClass.id == sc1.id).first()
    assert sc1_after.status == "inactive"
    assert sc1_after.left_at is not None
    assert sc1_after.deleted_at is not None

    assert db_session.query(Lesson).filter(Lesson.id == past_lesson.id).first().deleted_at is None
    unprot_after = db_session.query(Lesson).filter(Lesson.id == future_unprotected.id).first()
    assert unprot_after.deleted_at is not None
    assert unprot_after.status == "cancelled"
    assert db_session.query(LessonStudent).filter(LessonStudent.id == ls_unprotected.id).first().deleted_at is not None
    # Protected future lesson with Attendance must remain intact
    assert db_session.query(Lesson).filter(Lesson.id == future_protected.id).first().deleted_at is None

    # Bulk delete also cascades memberships and unprotected future lessons
    res_bulk = client.post("/classes/bulk-delete", json=[cls2.id], headers=headers)
    assert res_bulk.status_code == 200
    bulk_body = res_bulk.json()
    assert bulk_body["ok"] is True
    assert bulk_body["affected_memberships"] == 1
    assert bulk_body["affected_future_lessons"] == 1


def test_teacher_soft_delete_reports_future_scheduled_lessons(client, db_session):
    today = vn_today()
    cls = Class_(code="LH_TCHDEL", name="Lớp GV Xóa", default_fee=150000, fee_type="per_session", status="active")
    busy_teacher = Teacher(code="GV_BUSY_1", full_name="GV Còn Lịch", status="active")
    free_teacher = Teacher(code="GV_FREE_1", full_name="GV Hết Lịch", status="active")
    db_session.add_all([cls, busy_teacher, free_teacher])
    db_session.flush()

    db_session.add_all([
        Lesson(class_id=cls.id, teacher_id=busy_teacher.id, date=today - timedelta(days=1), start_time=time(17, 0), end_time=time(18, 0), status="completed"),
        Lesson(class_id=cls.id, teacher_id=busy_teacher.id, date=today, start_time=time(18, 0), end_time=time(19, 0), status="scheduled"),
        Lesson(class_id=cls.id, teacher_id=busy_teacher.id, date=today + timedelta(days=2), start_time=time(18, 0), end_time=time(19, 0), status="scheduled"),
    ])
    db_session.commit()

    headers = get_auth_headers("admin")
    res_busy = client.delete(f"/teachers/{busy_teacher.id}", headers=headers)
    assert res_busy.status_code == 200
    busy_data = res_busy.json()
    assert busy_data["ok"] is True
    assert busy_data["future_scheduled_lessons"] == 2
    assert busy_data["warning"] and "2" in busy_data["warning"]

    res_free = client.delete(f"/teachers/{free_teacher.id}", headers=headers)
    assert res_free.status_code == 200
    free_data = res_free.json()
    assert free_data["ok"] is True
    assert free_data["future_scheduled_lessons"] == 0
    assert free_data["warning"] is None


def test_vietnamese_diacritic_insensitive_search(client, db_session):
    student = Student(code="HS_VN_1", full_name="Nguyễn Tiến Đạt", status="active")
    teacher = Teacher(code="GV_VN_1", full_name="Đặng Thùy Trâm", status="active")
    cls = Class_(code="LH_VN_1", name="Toán Nâng Cao Đợt 1", default_fee=200000, fee_type="per_session", status="active")
    subject = Subject(name="Địa lý", status="active")
    db_session.add_all([student, teacher, cls, subject])
    db_session.commit()

    headers = get_auth_headers("admin")
    for query in ("nguyen", "dat", "ĐẠT", "tien dat"):
        res = client.get("/students/", params={"search": query, "limit": 50}, headers=headers)
        assert res.status_code == 200
        names = [s["full_name"] for s in res.json()["data"]]
        assert "Nguyễn Tiến Đạt" in names, f"Expected match for query={query!r}, got {names}"

    res_g_teacher = client.get("/search/", params={"q": "dang thuy"}, headers=headers)
    assert res_g_teacher.status_code == 200
    assert any(t["full_name"] == "Đặng Thùy Trâm" for t in res_g_teacher.json()["teachers"])

    res_g_class = client.get("/search/", params={"q": "dot 1"}, headers=headers)
    assert res_g_class.status_code == 200
    assert any(c["name"] == "Toán Nâng Cao Đợt 1" for c in res_g_class.json()["classes"])

    res_g_sub = client.get("/search/", params={"q": "dia ly"}, headers=headers)
    assert res_g_sub.status_code == 200
    assert any(s["name"] == "Địa lý" for s in res_g_sub.json()["subjects"])


def test_student_grade_and_date_range_validation(client, db_session):
    headers = get_auth_headers("admin")
    assert client.post("/students/", json={"full_name": "HS Grade 0", "grade": 0}, headers=headers).status_code == 422
    assert client.post("/students/", json={"full_name": "HS Grade 13", "grade": 13}, headers=headers).status_code == 422
    assert (
        client.post(
            "/students/",
            json={
                "full_name": "HS Bad Dates",
                "enrollment_date": "2026-09-10",
                "withdrawal_date": "2026-09-01",
            },
            headers=headers,
        ).status_code
        == 422
    )

    res_ok = client.post(
        "/students/",
        json={
            "full_name": "HS Good Dates",
            "grade": 8,
            "enrollment_date": "2026-09-10",
        },
        headers=headers,
    )
    assert res_ok.status_code == 200
    sid = res_ok.json()["id"]

    # Updating withdrawal_date before stored enrollment_date must return 400
    assert client.put(f"/students/{sid}", json={"withdrawal_date": "2026-09-01"}, headers=headers).status_code == 400
    assert client.put(f"/students/{sid}", json={"grade": 15}, headers=headers).status_code == 422
    assert client.put(f"/students/{sid}", json={"withdrawal_date": "2026-10-01"}, headers=headers).status_code == 200


def test_create_code_collision_retries_cleanly(client, db_session, monkeypatch):
    from app.routes import classes as classes_route
    from app.routes import students as students_route
    from app.routes import teachers as teachers_route

    existing_student = Student(code="HS_RACE_1", full_name="Existing Student", status="active")
    existing_teacher = Teacher(code="GV_RACE_1", full_name="Existing Teacher", status="active")
    existing_class = Class_(code="LH_RACE_1", name="Existing Race Class", default_fee=150000, fee_type="per_session", status="active")
    db_session.add_all([existing_student, existing_teacher, existing_class])
    db_session.commit()

    def make_colliding_allocator(collide_code: str, next_code: str):
        calls = {"n": 0}

        def _alloc(db, model, generator, attempt_offset=0):
            calls["n"] += 1
            return collide_code if calls["n"] == 1 else next_code

        return _alloc

    monkeypatch.setattr(students_route, "allocate_unique_code", make_colliding_allocator("HS_RACE_1", "HS_RACE_2"))
    monkeypatch.setattr(teachers_route, "allocate_unique_code", make_colliding_allocator("GV_RACE_1", "GV_RACE_2"))
    monkeypatch.setattr(classes_route, "allocate_unique_code", make_colliding_allocator("LH_RACE_1", "LH_RACE_2"))

    headers = get_auth_headers("admin")
    res_s = client.post("/students/", json={"full_name": "Retry Student"}, headers=headers)
    assert res_s.status_code == 200, res_s.text
    assert res_s.json()["code"] == "HS_RACE_2"

    res_t = client.post("/teachers/", json={"full_name": "Retry Teacher"}, headers=headers)
    assert res_t.status_code == 200, res_t.text
    assert res_t.json()["code"] == "GV_RACE_2"

    res_c = client.post(
        "/classes/",
        json={"name": "Retry Race Class", "default_fee": 200000, "fee_type": "per_session", "status": "active"},
        headers=headers,
    )
    assert res_c.status_code == 200, res_c.text
    assert res_c.json()["code"] == "LH_RACE_2"


def test_search_sort_and_student_class_filter_endpoints(client, db_session):
    cls_a = Class_(code="LH_SRT_1", name="Lớp Đại Số A", default_fee=100000, fee_type="per_session", status="active")
    cls_b = Class_(code="LH_SRT_2", name="Lớp Đại Số B", default_fee=300000, fee_type="per_session", status="active")
    tch_a = Teacher(code="GV_SRT_1", full_name="Đỗ Minh An", status="active")
    tch_b = Teacher(code="GV_SRT_2", full_name="Đỗ Minh Bình", status="active")
    sub_a = Subject(name="Địa chất A", status="active")
    sub_b = Subject(name="Địa chất B", status="active")
    stu_in = Student(code="HS_FLT_1", full_name="HS Trong Lớp", status="active")
    stu_out = Student(code="HS_FLT_2", full_name="HS Ngoài Lớp", status="active")
    db_session.add_all([cls_a, cls_b, tch_a, tch_b, sub_a, sub_b, stu_in, stu_out])
    db_session.flush()
    db_session.add(StudentClass(student_id=stu_in.id, class_id=cls_a.id, status="active"))
    db_session.commit()

    headers = get_auth_headers("admin")

    res_cls = client.get(
        "/classes/",
        params={"search": "dai so", "sort_by": "default_fee", "sort_order": "desc", "limit": 50},
        headers=headers,
    )
    assert res_cls.status_code == 200
    cls_names = [c["name"] for c in res_cls.json()["data"]]
    assert cls_names[:2] == ["Lớp Đại Số B", "Lớp Đại Số A"]

    res_tch = client.get(
        "/teachers/",
        params={"search": "do minh", "sort_by": "full_name", "sort_order": "desc", "limit": 50},
        headers=headers,
    )
    assert res_tch.status_code == 200
    tch_names = [t["full_name"] for t in res_tch.json()["data"]]
    assert tch_names[:2] == ["Đỗ Minh Bình", "Đỗ Minh An"]

    res_sub = client.get(
        "/subjects/",
        params={"search": "dia chat", "sort_by": "name", "sort_order": "desc", "limit": 50},
        headers=headers,
    )
    assert res_sub.status_code == 200
    sub_names = [s["name"] for s in res_sub.json()["data"]]
    assert sub_names[:2] == ["Địa chất B", "Địa chất A"]

    res_stu = client.get("/students/", params={"class_id": cls_a.id, "limit": 50}, headers=headers)
    assert res_stu.status_code == 200
    assert [s["id"] for s in res_stu.json()["data"]] == [stu_in.id]


def test_sub_endpoints_support_bounded_pagination(client, db_session):
    today = vn_today()
    cls1 = Class_(code="LH_LIM_1", name="Lớp Limit 1", default_fee=150000, fee_type="per_session", status="active")
    cls2 = Class_(code="LH_LIM_2", name="Lớp Limit 2", default_fee=150000, fee_type="per_session", status="active")
    s1 = Student(code="HS_LIM_1", full_name="HS Limit 1", status="active")
    s2 = Student(code="HS_LIM_2", full_name="HS Limit 2", status="active")
    db_session.add_all([cls1, cls2, s1, s2])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=s1.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=s2.id, class_id=cls1.id, status="active"),
        StudentClass(student_id=s1.id, class_id=cls2.id, status="active"),
        Lesson(class_id=cls1.id, date=today, start_time=time(8, 0), end_time=time(9, 0), status="scheduled"),
        Lesson(class_id=cls1.id, date=today + timedelta(days=1), start_time=time(8, 0), end_time=time(9, 0), status="scheduled"),
    ])
    db_session.commit()

    headers = get_auth_headers("admin")
    assert len(client.get(f"/classes/{cls1.id}/students", params={"skip": 0, "limit": 1}, headers=headers).json()) == 1
    assert len(client.get(f"/classes/{cls1.id}/lessons", params={"skip": 0, "limit": 1}, headers=headers).json()) == 1
    assert len(client.get(f"/students/{s1.id}/classes", params={"skip": 0, "limit": 1}, headers=headers).json()) == 1
    assert client.get(f"/classes/{cls1.id}/students", params={"limit": 2000}, headers=headers).status_code == 422
    assert client.get(f"/students/{s1.id}/invoices", params={"limit": 2000}, headers=headers).status_code == 422


def test_bulk_status_students_and_teachers_with_audit(client, db_session):
    from app.models.audit import AuditLog

    s1 = Student(code="HS_BS_1", full_name="HS Bulk Status 1", status="active")
    s2 = Student(code="HS_BS_2", full_name="HS Bulk Status 2", status="active")
    t1 = Teacher(code="GV_BS_1", full_name="GV Bulk Status 1", status="active")
    db_session.add_all([s1, s2, t1])
    _create_user(db_session, "staff_bulk_status", "staff")
    db_session.commit()

    admin_headers = get_auth_headers("admin")
    staff_headers = get_auth_headers("staff_bulk_status")

    res_stu = client.post(
        "/students/bulk-status",
        json={"ids": [s1.id, s2.id, s1.id], "status": "suspended"},
        headers=staff_headers,
    )
    assert res_stu.status_code == 200
    assert res_stu.json() == {"ok": True, "count": 2, "status": "suspended"}

    assert client.post("/students/bulk-status", json={"ids": [s1.id], "status": "invalid"}, headers=admin_headers).status_code == 422
    assert client.post("/students/bulk-status", json={"ids": [], "status": "active"}, headers=admin_headers).status_code == 400

    # Staff cannot bulk-update teacher status (admin-only)
    assert client.post("/teachers/bulk-status", json={"ids": [t1.id], "status": "paused"}, headers=staff_headers).status_code == 403

    res_tch = client.post(
        "/teachers/bulk-status",
        json={"ids": [t1.id], "status": "paused"},
        headers=admin_headers,
    )
    assert res_tch.status_code == 200
    assert res_tch.json() == {"ok": True, "count": 1, "status": "paused"}

    db_session.expire_all()
    assert db_session.query(Student).filter(Student.id == s1.id).first().status == "suspended"
    assert db_session.query(Teacher).filter(Teacher.id == t1.id).first().status == "paused"
    assert db_session.query(AuditLog).filter(AuditLog.action == "student.bulk_status").first() is not None
    assert db_session.query(AuditLog).filter(AuditLog.action == "teacher.bulk_status").first() is not None


def test_module3_summary_endpoints_and_multi_filters(client, db_session):
    today = vn_today()
    cls_full = Class_(
        code="LH_SUM_1",
        name="Lớp Đầy Sĩ Số",
        mode="online",
        status="active",
        default_fee=200000,
        fee_type="per_session",
        max_students=1,
    )
    cls_avail = Class_(
        code="LH_SUM_2",
        name="Lớp Còn Chỗ",
        mode="offline",
        status="paused",
        default_fee=250000,
        fee_type="per_session",
        max_students=10,
    )
    stu_active = Student(
        code="HS_SUM_1",
        full_name="Học Sinh Đang Học",
        grade=8,
        status="active",
        enrollment_date=today,
    )
    stu_unassigned = Student(
        code="HS_SUM_2",
        full_name="Học Sinh Chưa Xếp Lớp",
        grade=9,
        status="suspended",
        enrollment_date=today - timedelta(days=90),
    )
    tch_online = Teacher(
        code="GV_SUM_1",
        full_name="GV Online",
        teaching_mode="online",
        status="active",
    )
    sub_assigned = Subject(name="Môn Có GV", status="active")
    sub_empty = Subject(name="Môn Chưa GV", status="inactive")
    db_session.add_all([cls_full, cls_avail, stu_active, stu_unassigned, tch_online, sub_assigned, sub_empty])
    db_session.flush()
    db_session.add(StudentClass(student_id=stu_active.id, class_id=cls_full.id, status="active"))
    db_session.add(TeacherSubject(teacher_id=tch_online.id, subject_id=sub_assigned.id))
    db_session.commit()

    headers = get_auth_headers("admin")

    res_st_sum = client.get("/students/summary", headers=headers)
    assert res_st_sum.status_code == 200
    st_sum = res_st_sum.json()
    assert st_sum["total"] >= 2
    assert st_sum["unassigned_class"] >= 1
    assert st_sum["new_this_month"] >= 1

    res_cls_sum = client.get("/classes/summary", headers=headers)
    assert res_cls_sum.status_code == 200
    assert res_cls_sum.json()["full_classes"] >= 1

    res_tch_sum = client.get("/teachers/summary", headers=headers)
    assert res_tch_sum.status_code == 200
    assert res_tch_sum.json()["online_capable"] >= 1

    res_sub_sum = client.get("/subjects/summary", headers=headers)
    assert res_sub_sum.status_code == 200
    assert res_sub_sum.json()["unassigned_teachers"] >= 1

    # Multi-select filters
    res_st_multi = client.get(
        "/students/",
        params={"statuses": "active,suspended", "grades": "8,9", "unassigned_class": True, "limit": 50},
        headers=headers,
    )
    assert res_st_multi.status_code == 200
    assert [s["id"] for s in res_st_multi.json()["data"]] == [stu_unassigned.id]

    res_cls_full = client.get(
        "/classes/",
        params={"statuses": "active,paused", "capacity_state": "full", "limit": 50},
        headers=headers,
    )
    assert res_cls_full.status_code == 200
    assert any(c["id"] == cls_full.id for c in res_cls_full.json()["data"])
    assert all(c["id"] != cls_avail.id for c in res_cls_full.json()["data"])


def test_student_transfer_preserves_history_checks_capacity_and_warns_billing(client, db_session):
    from app.models.tuition import TuitionInvoice

    today = vn_today()
    cls_from = Class_(code="LH_TR_1", name="Lớp Nguồn", default_fee=200000, fee_type="per_session", status="active")
    cls_to = Class_(
        code="LH_TR_2",
        name="Lớp Đích Đầy",
        default_fee=220000,
        fee_type="per_session",
        status="active",
        max_students=1,
    )
    st_move = Student(code="HS_TR_1", full_name="HS Chuyển Lớp", grade=8, status="active")
    st_existing = Student(code="HS_TR_2", full_name="HS Đã Ở Lớp Đích", grade=8, status="active")
    db_session.add_all([cls_from, cls_to, st_move, st_existing])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=st_move.id, class_id=cls_from.id, status="active", joined_at=utc_now()),
        StudentClass(student_id=st_existing.id, class_id=cls_to.id, status="active", joined_at=utc_now()),
    ])
    lesson = Lesson(class_id=cls_from.id, date=today, start_time=time(18, 0), end_time=time(19, 30), status="completed")
    db_session.add(lesson)
    db_session.flush()
    att = Attendance(lesson_id=lesson.id, student_id=st_move.id, status="present")
    inv = TuitionInvoice(
        student_id=st_move.id,
        class_id=cls_from.id,
        period=today.strftime("%Y-%m"),
        base_amount=800000,
        total_due=800000,
        total_paid=0,
        remaining=800000,
        status="unpaid",
    )
    db_session.add_all([att, inv])
    db_session.commit()

    headers = get_auth_headers("admin")

    # 1. Soft capacity warning (HTTP 409) when destination is full and force=False
    res_block = client.post(
        f"/students/{st_move.id}/transfer",
        json={"from_class_id": cls_from.id, "to_class_id": cls_to.id, "force_over_capacity": False},
        headers=headers,
    )
    assert res_block.status_code == 409
    assert res_block.json()["detail"]["code"] == "CLASS_AT_CAPACITY"

    # 2. Succeed with force_over_capacity=True and warn about current month invoice
    res_ok = client.post(
        f"/students/{st_move.id}/transfer",
        json={"from_class_id": cls_from.id, "to_class_id": cls_to.id, "force_over_capacity": True},
        headers=headers,
    )
    assert res_ok.status_code == 200
    body = res_ok.json()
    assert body["ok"] is True
    assert body["current_month_invoices"] == 1
    assert body["billing_warning"] is not None
    assert body["over_capacity_warning"] is not None

    # 3. Verify old membership kept with left_at, new active, attendance & invoice untouched
    db_session.expire_all()
    old_sc = db_session.query(StudentClass).filter(
        StudentClass.student_id == st_move.id, StudentClass.class_id == cls_from.id
    ).first()
    new_sc = db_session.query(StudentClass).filter(
        StudentClass.student_id == st_move.id, StudentClass.class_id == cls_to.id
    ).first()
    assert old_sc.status == "inactive" and old_sc.left_at is not None
    assert new_sc.status == "active" and new_sc.joined_at is not None
    assert db_session.query(Attendance).filter(Attendance.id == att.id, Attendance.deleted_at.is_(None)).first() is not None
    assert db_session.query(TuitionInvoice).filter(TuitionInvoice.id == inv.id, TuitionInvoice.deleted_at.is_(None)).first() is not None


def test_student_bulk_enroll_and_bulk_promote(client, db_session):
    cls_cap = Class_(
        code="LH_BE_1",
        name="Lớp Sĩ Số 1",
        default_fee=180000,
        fee_type="per_session",
        status="active",
        max_students=1,
    )
    s_g8 = Student(code="HS_PR_8", full_name="HS Khối 8", grade=8, status="active")
    s_g12 = Student(code="HS_PR_12", full_name="HS Khối 12", grade=12, status="active")
    s_none = Student(code="HS_PR_N", full_name="HS Chưa Khối", grade=None, status="active")
    db_session.add_all([cls_cap, s_g8, s_g12, s_none])
    db_session.commit()

    headers = get_auth_headers("admin")

    # Bulk enroll 2 students into max_students=1 -> 409 soft warning first
    res_warn = client.post(
        "/students/bulk-enroll",
        json={"student_ids": [s_g8.id, s_g12.id], "class_id": cls_cap.id, "force_over_capacity": False},
        headers=headers,
    )
    assert res_warn.status_code == 409
    assert res_warn.json()["detail"]["code"] == "CLASS_AT_CAPACITY"

    # Confirm over capacity -> succeeds
    res_enroll = client.post(
        "/students/bulk-enroll",
        json={"student_ids": [s_g8.id, s_g12.id], "class_id": cls_cap.id, "force_over_capacity": True},
        headers=headers,
    )
    assert res_enroll.status_code == 200
    assert res_enroll.json()["enrolled_count"] == 2

    # Bulk promote with grade12_action="keep"
    res_keep = client.post(
        "/students/bulk-promote",
        json={"student_ids": [s_g8.id, s_g12.id, s_none.id], "grade12_action": "keep"},
        headers=headers,
    )
    assert res_keep.status_code == 200
    assert res_keep.json() == {
        "ok": True,
        "promoted_count": 1,
        "grade12_kept_count": 1,
        "grade12_graduated_count": 0,
        "skipped_no_grade_count": 1,
    }
    db_session.expire_all()
    assert db_session.query(Student).filter(Student.id == s_g8.id).first().grade == 9
    assert db_session.query(Student).filter(Student.id == s_g12.id).first().status == "active"

    # Bulk promote with grade12_action="graduate_inactive"
    res_grad = client.post(
        "/students/bulk-promote",
        json={"student_ids": [s_g12.id], "grade12_action": "graduate_inactive"},
        headers=headers,
    )
    assert res_grad.status_code == 200
    assert res_grad.json()["grade12_graduated_count"] == 1
    db_session.expire_all()
    g12_after = db_session.query(Student).filter(Student.id == s_g12.id).first()
    assert g12_after.grade == 12
    assert g12_after.status == "inactive"


def test_class_clone_and_student_membership_endpoints(client, db_session):
    sub = Subject(name="Môn Clone", status="active")
    tch = Teacher(code="GV_CL_1", full_name="GV Clone", status="active")
    stu = Student(code="HS_CL_1", full_name="HS Clone", grade=10, status="active")
    cls_src = Class_(
        code="LH_CL_SRC",
        name="Toán Nâng Cao 10",
        mode="hybrid",
        status="active",
        default_fee=300000,
        fee_type="per_session",
        max_students=15,
        location="Phòng A1",
    )
    db_session.add_all([sub, tch, stu, cls_src])
    db_session.flush()
    db_session.add_all([
        ClassSubject(class_id=cls_src.id, subject_id=sub.id),
        ClassTeacher(class_id=cls_src.id, teacher_id=tch.id),
    ])
    db_session.commit()

    headers = get_auth_headers("admin")

    # Add student via POST /classes/{id}/students/{student_id}
    res_add = client.post(f"/classes/{cls_src.id}/students/{stu.id}", headers=headers)
    assert res_add.status_code == 200
    assert res_add.json()["ok"] is True

    # Clone without students (default)
    res_clone_no_stu = client.post(f"/classes/{cls_src.id}/clone", json={"copy_students": False}, headers=headers)
    assert res_clone_no_stu.status_code == 200
    cloned_1 = res_clone_no_stu.json()
    assert cloned_1["name"] == "Toán Nâng Cao 10 (Bản sao)"
    assert cloned_1["max_students"] == 15
    assert cloned_1["subject_ids"] == [sub.id]
    assert cloned_1["teacher_ids"] == [tch.id]
    assert cloned_1["student_ids"] == []

    # Clone WITH students (auto-suffixed unique name)
    res_clone_with_stu = client.post(f"/classes/{cls_src.id}/clone", json={"copy_students": True}, headers=headers)
    assert res_clone_with_stu.status_code == 200
    cloned_2 = res_clone_with_stu.json()
    assert cloned_2["name"] == "Toán Nâng Cao 10 (Bản sao 2)"
    assert cloned_2["student_ids"] == [stu.id]

    # Remove student via DELETE /classes/{id}/students/{student_id}
    res_rm = client.delete(f"/classes/{cls_src.id}/students/{stu.id}", headers=headers)
    assert res_rm.status_code == 200
    assert res_rm.json()["ok"] is True


def test_student_and_teacher_360_profiles_enforce_rbac(client, db_session):
    from app.models.tuition import TuitionInvoice

    today = vn_today()
    tch = Teacher(code="GV_360_1", full_name="GV 360", hourly_rate=250000, status="active")
    cls = Class_(code="LH_360_1", name="Lớp 360", default_fee=200000, fee_type="per_session", status="active", max_students=20)
    stu = Student(code="HS_360_1", full_name="HS 360", grade=7, status="active")
    db_session.add_all([tch, cls, stu])
    db_session.flush()
    db_session.add_all([
        ClassTeacher(class_id=cls.id, teacher_id=tch.id),
        StudentClass(student_id=stu.id, class_id=cls.id, status="active", joined_at=utc_now()),
        Lesson(
            class_id=cls.id,
            teacher_id=tch.id,
            date=today,
            start_time=time(9, 0),
            end_time=time(11, 0),
            status="scheduled",
        ),
        TuitionInvoice(
            student_id=stu.id,
            class_id=cls.id,
            period=today.strftime("%Y-%m"),
            base_amount=600000,
            total_due=600000,
            total_paid=200000,
            remaining=400000,
            status="partial",
        ),
    ])
    _create_user(db_session, "teacher_360", "teacher", teacher_id=tch.id)
    _create_user(db_session, "parent_360", "parent", student_id=stu.id)
    _create_user(db_session, "staff_360", "staff")
    db_session.commit()

    admin_headers = get_auth_headers("admin")
    teacher_headers = get_auth_headers("teacher_360")
    staff_headers = get_auth_headers("staff_360")

    # Admin sees financial_summary & linked_account on Student 360° profile
    res_admin_stu = client.get(f"/students/{stu.id}/profile", headers=admin_headers)
    assert res_admin_stu.status_code == 200
    body_admin_stu = res_admin_stu.json()
    assert body_admin_stu["financial_summary"]["total_debt"] == 400000
    assert body_admin_stu["linked_account"]["username"] == "parent_360"
    assert len(body_admin_stu["class_history"]) == 1

    # Teacher sees class_history but NEVER financial_summary or linked_account
    res_tch_stu = client.get(f"/students/{stu.id}/profile", headers=teacher_headers)
    assert res_tch_stu.status_code == 200
    body_tch_stu = res_tch_stu.json()
    assert body_tch_stu["financial_summary"] is None
    assert body_tch_stu["linked_account"] is None

    # Admin sees teacher classes, estimated_pay & linked_account on Teacher 360° profile
    res_admin_tch = client.get(f"/teachers/{tch.id}/profile", headers=admin_headers)
    assert res_admin_tch.status_code == 200
    body_admin_tch = res_admin_tch.json()
    assert len(body_admin_tch["classes"]) == 1
    assert body_admin_tch["monthly_teaching_stats"]["total_minutes"] == 120
    assert body_admin_tch["monthly_teaching_stats"]["estimated_pay"] == 500000
    assert body_admin_tch["linked_account"]["username"] == "teacher_360"

    # Staff without VIEW_FINANCIAL/VIEW_USERS sees classes/schedule but NOT estimated_pay or linked_account
    res_staff_tch = client.get(f"/teachers/{tch.id}/profile", headers=staff_headers)
    assert res_staff_tch.status_code == 200
    body_staff_tch = res_staff_tch.json()
    assert body_staff_tch["monthly_teaching_stats"]["estimated_pay"] is None
    assert body_staff_tch["linked_account"] is None

    # GET /teachers/{id}/classes works and respects access scope
    res_tch_classes = client.get(f"/teachers/{tch.id}/classes", headers=teacher_headers)
    assert res_tch_classes.status_code == 200
    assert [c["id"] for c in res_tch_classes.json()] == [cls.id]



