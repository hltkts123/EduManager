import pytest
from datetime import date, time, timedelta
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.student import Student
from app.models.attendance import Attendance

@pytest.fixture
def auth_headers(db_session):
    from app.middleware.auth import create_access_token
    token = create_access_token(data={"sub": "admin"})
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture(autouse=True)
def setup_students(db_session):
    st2 = db_session.query(Student).filter(Student.id == 2).first()
    if not st2:
        st2 = Student(id=2, full_name="Student Two", code="S002", status="active")
        db_session.add(st2)
    else:
        # Earlier tests may soft-delete the shared seed row. Restore the
        # fixture state so duplicate-roster tests remain order-independent.
        st2.full_name = "Student Two"
        st2.code = "S002"
        st2.status = "active"
        st2.deleted_at = None
    db_session.commit()
    yield

# 1. Nhân đôi buổi thường
def test_duplicate_regular_lesson(client, auth_headers, db_session):
    # Create single regular lesson
    create_payload = {
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": 1,
        "date": "2026-11-03",
        "start_time": "08:00",
        "end_time": "09:30",
        "mode": "offline",
        "location": "Phòng 101",
        "notes": "Original Regular Lesson",
        "student_ids": [1, 2]
    }
    resp = client.post("/lessons/", json=create_payload, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    source_lesson = resp.json()
    source_id = source_lesson["id"]
    assert source_lesson["series_id"] is None

    # Duplicate: new day and time
    dup_payload = {
        "class_id": source_lesson["class_id"],
        "teacher_id": source_lesson["teacher_id"],
        "subject_id": source_lesson["subject_id"],
        "date": "2026-11-04",
        "start_time": "10:00",
        "end_time": "11:30",
        "mode": source_lesson["mode"],
        "location": source_lesson["location"],
        "notes": source_lesson["notes"],
        "student_ids": [1, 2]
    }
    dup_resp = client.post("/lessons/", json=dup_payload, headers=auth_headers)
    assert dup_resp.status_code == 200, dup_resp.text
    new_lesson = dup_resp.json()

    assert new_lesson["id"] != source_id
    assert new_lesson["date"] == "2026-11-04"
    assert new_lesson["start_time"][:5] == "10:00"
    assert new_lesson["end_time"][:5] == "11:30"
    assert new_lesson["status"] == "scheduled"
    assert new_lesson["series_id"] is None

# 2. Nhân đôi một occurrence thuộc chuỗi lặp
def test_duplicate_recurring_occurrence(client, auth_headers, db_session):
    # Setup recurring series
    series_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-11-09",
        "start_time": "14:00",
        "end_time": "15:30",
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1], # Monday
        "end_type": "count",
        "end_count": 4,
        "notes": "Series Source"
    }, headers=auth_headers)
    assert series_resp.status_code == 200
    series_id = series_resp.json()["series_id"]
    assert series_id is not None

    occurrences = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    assert len(occurrences) == 4
    target_occ = occurrences[1] # occurrence 2

    # Duplicate occurrence 2 to Friday of that week
    dup_payload = {
        "class_id": target_occ.class_id,
        "teacher_id": target_occ.teacher_id,
        "subject_id": target_occ.subject_id,
        "date": "2026-11-20",
        "start_time": "16:00",
        "end_time": "17:30",
        "mode": target_occ.mode,
        "location": target_occ.location,
        "notes": target_occ.notes,
        "student_ids": [1]
    }
    dup_resp = client.post("/lessons/", json=dup_payload, headers=auth_headers)
    assert dup_resp.status_code == 200
    dup_lesson = dup_resp.json()

    assert dup_lesson["series_id"] is None
    assert dup_lesson["id"] != target_occ.id

    # Original series still has exactly 4 occurrences with original series_id
    db_session.expire_all()
    after_series = db_session.query(Lesson).filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None)).all()
    assert len(after_series) == 4

# 3. Xác nhận bản gốc không thay đổi
def test_duplicate_source_lesson_unmodified(client, auth_headers, db_session):
    orig_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-11-23",
        "start_time": "08:00",
        "end_time": "09:30",
        "location": "Phòng A1",
        "notes": "Immutable Source"
    }, headers=auth_headers)
    orig_id = orig_resp.json()["id"]

    orig_before = db_session.query(Lesson).filter(Lesson.id == orig_id).first()
    b_date = orig_before.date
    b_start = orig_before.start_time
    b_end = orig_before.end_time
    b_loc = orig_before.location
    b_notes = orig_before.notes
    b_status = orig_before.status
    b_updated_at = orig_before.updated_at

    # Perform duplication
    dup_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-11-24",
        "start_time": "10:00",
        "end_time": "11:30",
        "location": "Phòng A2",
        "notes": "Immutable Source Copied"
    }, headers=auth_headers)
    assert dup_resp.status_code == 200

    db_session.expire_all()
    orig_after = db_session.query(Lesson).filter(Lesson.id == orig_id).first()
    assert orig_after.date == b_date
    assert orig_after.start_time == b_start
    assert orig_after.end_time == b_end
    assert orig_after.location == b_loc
    assert orig_after.notes == b_notes
    assert orig_after.status == b_status
    assert orig_after.updated_at == b_updated_at

# 4. Xác nhận roster được tạo độc lập
def test_duplicate_roster_independent(client, auth_headers, db_session):
    # Create lesson with students [1, 2]
    resp1 = client.post("/lessons/", json={
        "class_id": 1,
        "date": "2026-11-25",
        "start_time": "08:00",
        "end_time": "09:30",
        "student_ids": [1, 2]
    }, headers=auth_headers)
    l1_id = resp1.json()["id"]

    # Duplicate with same initial roster
    resp2 = client.post("/lessons/", json={
        "class_id": 1,
        "date": "2026-11-26",
        "start_time": "08:00",
        "end_time": "09:30",
        "student_ids": [1, 2]
    }, headers=auth_headers)
    l2_id = resp2.json()["id"]

    # Check distinct LessonStudent rows
    ls1 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l1_id).all()
    ls2 = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l2_id).all()
    assert len(ls1) == 2
    assert len(ls2) == 2
    assert set(x.id for x in ls1).isdisjoint(set(x.id for x in ls2))

    # Update roster of l2 only (change to [1])
    put_resp = client.put(f"/lessons/{l2_id}", json={
        "update_scope": "single",
        "student_ids": [1]
    }, headers=auth_headers)
    assert put_resp.status_code == 200

    db_session.expire_all()
    ls1_after = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l1_id).all()
    ls2_after = db_session.query(LessonStudent).filter(LessonStudent.lesson_id == l2_id).all()
    assert len(ls1_after) == 2
    assert len(ls2_after) == 1

# 5. Xác nhận attendance của học sinh ở buổi mới đi vào báo cáo/học phí đúng logic hiện tại
def test_duplicate_attendance_and_reports(client, auth_headers, db_session):
    # Baseline stats for student 1
    stats_before = client.get("/attendance/stats?student_id=1", headers=auth_headers).json()
    present_before = stats_before.get("present", 0)

    # Create duplicated lesson
    past_date = (date.today() - timedelta(days=2)).isoformat()
    dup_resp = client.post("/lessons/", json={
        "class_id": 1,
        "date": past_date,
        "start_time": "08:00",
        "end_time": "09:30",
        "student_ids": [1]
    }, headers=auth_headers)
    dup_id = dup_resp.json()["id"]

    # Mark attendance for student 1 in duplicated lesson
    att_resp = client.post("/attendance/bulk", json={
        "lesson_id": dup_id,
        "records": [{"student_id": 1, "status": "present", "notes": "Attended duplicated session"}]
    }, headers=auth_headers)
    assert att_resp.status_code == 200

    # Query attendance stats -> present count incremented by 1
    stats_after = client.get("/attendance/stats?student_id=1", headers=auth_headers).json()
    assert stats_after.get("present", 0) == present_before + 1

    # Query lesson attendance endpoint
    att_lesson = client.get(f"/attendance/lesson/{dup_id}", headers=auth_headers).json()
    assert len(att_lesson) == 1
    assert att_lesson[0]["student_id"] == 1
    assert att_lesson[0]["status"] == "present"

# 6. Xác nhận không sao chép attendance hoặc thanh toán cũ
def test_duplicate_does_not_copy_attendance_or_pay(client, auth_headers, db_session):
    # Create lesson and mark attendance + completed
    orig_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-11-28",
        "start_time": "08:00",
        "end_time": "09:30",
        "status": "completed",
        "student_ids": [1]
    }, headers=auth_headers)
    orig_id = orig_resp.json()["id"]

    client.post("/attendance/bulk", json={
        "lesson_id": orig_id,
        "records": [{"student_id": 1, "status": "present"}]
    }, headers=auth_headers)

    # Duplicate to new lesson
    dup_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-11-29",
        "start_time": "08:00",
        "end_time": "09:30",
        "status": "scheduled",
        "student_ids": [1]
    }, headers=auth_headers)
    assert dup_resp.status_code == 200
    dup_id = dup_resp.json()["id"]

    # Verify duplicated lesson has no attendance records
    dup_att = client.get(f"/attendance/lesson/{dup_id}", headers=auth_headers).json()
    assert len(dup_att) == 0

    # Verify teacher pay rate is None for scheduled lesson
    dup_obj = db_session.query(Lesson).filter(Lesson.id == dup_id).first()
    assert dup_obj.teacher_pay_rate is None
    assert dup_obj.status == "scheduled"

# 7. Nhân đôi buổi đã được bảo vệ
def test_duplicate_protected_lesson_safety(client, auth_headers, db_session):
    # Create protected lesson
    p_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": (date.today() - timedelta(days=3)).isoformat(),
        "start_time": "08:00",
        "end_time": "09:30",
        "status": "completed",
        "homework_assigned": True,
        "student_ids": [1]
    }, headers=auth_headers)
    p_id = p_resp.json()["id"]

    client.post("/attendance/bulk", json={
        "lesson_id": p_id,
        "records": [{"student_id": 1, "status": "present"}]
    }, headers=auth_headers)

    # Duplicate protected lesson
    dup_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-12-01",
        "start_time": "08:00",
        "end_time": "09:30",
        "status": "scheduled",
        "student_ids": [1]
    }, headers=auth_headers)
    assert dup_resp.status_code == 200

    # Source protected lesson remains completed with attendance
    db_session.expire_all()
    p_after = db_session.query(Lesson).filter(Lesson.id == p_id).first()
    assert p_after.status == "completed"
    assert p_after.homework_assigned is True
    p_att = db_session.query(Attendance).filter(Attendance.lesson_id == p_id).all()
    assert len(p_att) == 1

# 8. Xung đột và atomicity
def test_duplicate_conflict_and_atomicity(client, auth_headers, db_session):
    # Existing lesson on 2026-12-02 from 10:00 to 11:30
    client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-12-02",
        "start_time": "10:00",
        "end_time": "11:30",
        "notes": "Existing Slot"
    }, headers=auth_headers)

    # Attempt to duplicate into overlapping slot (10:30 to 12:00) on same date for same class (Allowed under P8-41)
    conflict_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-12-02",
        "start_time": "10:30",
        "end_time": "12:00",
        "notes": "Conflicting Duplicate Allowed",
        "student_ids": [1, 2]
    }, headers=auth_headers)
    assert conflict_resp.status_code == 200

    # Verify lesson with notes 'Conflicting Duplicate Allowed' was created
    db_session.expire_all()
    created = db_session.query(Lesson).filter(Lesson.notes == "Conflicting Duplicate Allowed").first()
    assert created is not None

# 9. P8-18: Nhân đôi một buổi đơn thành chuỗi lặp độc lập
def test_duplicate_single_lesson_into_recurring_series(client, auth_headers, db_session):
    # Buổi nguồn: thứ Ba 08:00 - 09:30
    src_resp = client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": 1,
        "date": "2026-12-08", # Tuesday
        "start_time": "08:00",
        "end_time": "09:30",
        "mode": "offline",
        "location": "Phòng 102",
        "notes": "Single Source For Series",
        "student_ids": [1, 2]
    }, headers=auth_headers)
    assert src_resp.status_code == 200
    src_lesson = src_resp.json()
    assert src_lesson["series_id"] is None

    # Nhân đôi thành chuỗi mới: thứ Tư 10:00 - 11:30, lặp 5 buổi
    dup_resp = client.post("/lessons/recurring", json={
        "class_id": src_lesson["class_id"],
        "teacher_id": src_lesson["teacher_id"],
        "subject_id": src_lesson["subject_id"],
        "date": "2026-12-09", # Wednesday
        "start_time": "10:00",
        "end_time": "11:30",
        "mode": src_lesson["mode"],
        "location": src_lesson["location"],
        "notes": src_lesson["notes"],
        "is_recurring": True,
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [3], # Wednesday
        "end_type": "after_count",
        "repeat_count": 5,
        "student_ids": [1, 2]
    }, headers=auth_headers)
    assert dup_resp.status_code == 200, dup_resp.text
    first_new = dup_resp.json()
    new_series_id = first_new["series_id"]
    assert new_series_id is not None

    # Buổi nguồn vẫn giữ nguyên độc lập, series_id=None
    db_session.expire_all()
    src_check = db_session.query(Lesson).filter(Lesson.id == src_lesson["id"]).first()
    assert src_check.series_id is None
    assert src_check.date == date(2026, 12, 8)

    # Chuỗi mới có đúng 5 buổi vào các ngày thứ Tư
    new_occurrences = db_session.query(Lesson).filter(Lesson.series_id == new_series_id).order_by(Lesson.date).all()
    assert len(new_occurrences) == 5
    for occ in new_occurrences:
        assert occ.date.weekday() == 2 # Wednesday
        assert occ.start_time == time(10, 0)
        assert occ.end_time == time(11, 30)
        assert occ.lesson_series_id is not None
        # Roster độc lập trên từng occurrence
        occ_students = [ls.student_id for ls in db_session.query(LessonStudent).filter(LessonStudent.lesson_id == occ.id).all()]
        assert sorted(occ_students) == [1, 2]

# 10. P8-18: Nhân đôi một occurrence thuộc chuỗi cũ thành chuỗi mới (đổi thứ, giờ, until_date)
def test_duplicate_occurrence_into_new_recurring_series(client, auth_headers, db_session):
    # Chuỗi nguồn: 4 buổi thứ Hai
    src_series_resp = client.post("/lessons/recurring", json={
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": 1,
        "date": "2026-12-07",
        "start_time": "14:00",
        "end_time": "15:30",
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [1], # Monday
        "end_type": "count",
        "end_count": 4,
        "notes": "Old Series",
        "student_ids": [1]
    }, headers=auth_headers)
    assert src_series_resp.status_code == 200
    old_series_id = src_series_resp.json()["series_id"]

    # Lấy occurrence 1
    occ1 = db_session.query(Lesson).filter(Lesson.series_id == old_series_id).order_by(Lesson.date).first()

    # Nhân đôi occurrence 1 thành chuỗi mới: thứ Năm 16:00 - 17:30 đến 2026-12-31
    dup_series_resp = client.post("/lessons/recurring", json={
        "class_id": occ1.class_id,
        "teacher_id": occ1.teacher_id,
        "subject_id": occ1.subject_id,
        "date": "2026-12-10", # Thursday
        "start_time": "16:00",
        "end_time": "17:30",
        "mode": occ1.mode,
        "location": occ1.location,
        "notes": "New Series from Occurrence",
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [4], # Thursday
        "end_type": "until_date",
        "repeat_until": "2026-12-31",
        "student_ids": [1, 2]
    }, headers=auth_headers)
    assert dup_series_resp.status_code == 200
    new_series_id = dup_series_resp.json()["series_id"]
    assert new_series_id != old_series_id

    # Chuỗi cũ giữ nguyên 4 buổi
    db_session.expire_all()
    old_lessons = db_session.query(Lesson).filter(Lesson.series_id == old_series_id).all()
    assert len(old_lessons) == 4

    # Chuỗi mới độc lập với series_id và lesson_series_id riêng
    new_lessons = db_session.query(Lesson).filter(Lesson.series_id == new_series_id).order_by(Lesson.date).all()
    assert len(new_lessons) >= 3
    for nl in new_lessons:
        assert nl.series_id == new_series_id
        assert nl.lesson_series_id != occ1.lesson_series_id
        assert nl.date.weekday() == 3 # Thursday
        assert nl.start_time == time(16, 0)
        assert nl.end_time == time(17, 30)

# 11. P8-18: Roster độc lập và điểm danh trên occurrence mới
def test_duplicate_recurring_roster_and_attendance_impact(client, auth_headers, db_session):
    # Tạo chuỗi lặp nhân đôi gồm 3 buổi
    dup_resp = client.post("/lessons/recurring", json={
        "class_id": 1,
        "teacher_id": 1,
        "subject_id": 1,
        "date": "2026-09-04",
        "start_time": "08:00",
        "end_time": "09:30",
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [5], # Friday
        "end_type": "count",
        "end_count": 3,
        "student_ids": [1, 2]
    }, headers=auth_headers)
    assert dup_resp.status_code == 200
    series_id = dup_resp.json()["series_id"]

    occs = db_session.query(Lesson).filter(Lesson.series_id == series_id).order_by(Lesson.date).all()
    assert len(occs) == 3

    # Sửa roster của occ 2 thành chỉ còn student 1
    edit_resp = client.put(f"/lessons/{occs[1].id}", json={
        "student_ids": [1],
        "update_scope": "single"
    }, headers=auth_headers)
    assert edit_resp.status_code == 200

    # occ 0 và occ 2 vẫn có [1, 2], occ 1 chỉ có [1]
    db_session.expire_all()
    sids_0 = [ls.student_id for ls in db_session.query(LessonStudent).filter(LessonStudent.lesson_id == occs[0].id).all()]
    sids_1 = [ls.student_id for ls in db_session.query(LessonStudent).filter(LessonStudent.lesson_id == occs[1].id).all()]
    sids_2 = [ls.student_id for ls in db_session.query(LessonStudent).filter(LessonStudent.lesson_id == occs[2].id).all()]
    assert sorted(sids_0) == [1, 2]
    assert sorted(sids_1) == [1]
    assert sorted(sids_2) == [1, 2]

    # Điểm danh occ 0
    att_resp = client.post("/attendance/bulk", json={
        "lesson_id": occs[0].id,
        "records": [
            {"student_id": 1, "status": "present"},
            {"student_id": 2, "status": "absent"}
        ]
    }, headers=auth_headers)
    assert att_resp.status_code == 200

    # Thống kê điểm danh ghi nhận chính xác
    stats = client.get("/attendance/stats?student_id=1", headers=auth_headers).json()
    assert stats.get("present", 0) >= 1

# 12. P8-18: Xung đột và atomicity khi nhân đôi chuỗi lặp
def test_duplicate_recurring_conflict_and_atomicity(client, auth_headers, db_session):
    # Tạo sẵn 1 ca học chặn ở ngày 2026-12-23 từ 10:00 đến 11:30
    client.post("/lessons/", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-12-23", # Wednesday
        "start_time": "10:00",
        "end_time": "11:30",
        "notes": "Existing Wednesday Block"
    }, headers=auth_headers)

    # Thử nhân đôi thành chuỗi 4 buổi thứ Tư từ 2026-12-09
    # Ngày 1: 2026-12-09
    # Ngày 2: 2026-12-16
    # Ngày 3: 2026-12-23 (Xung đột tại đây!)
    # Ngày 4: 2026-12-30
    conflict_resp = client.post("/lessons/recurring", json={
        "class_id": 1,
        "teacher_id": 1,
        "date": "2026-12-09",
        "start_time": "10:00",
        "end_time": "11:30",
        "notes": "Atomic Recurring Conflict Series",
        "recurrence_type": "weekly",
        "repeat_interval": 1,
        "repeat_days": [3],
        "end_type": "count",
        "end_count": 4,
        "student_ids": [1]
    }, headers=auth_headers)
    assert conflict_resp.status_code == 200

    # P8-41: Tất cả 4 buổi đều được tạo thành công
    db_session.expire_all()
    created_lessons = db_session.query(Lesson).filter(Lesson.notes == "Atomic Recurring Conflict Series").all()
    assert len(created_lessons) == 4
