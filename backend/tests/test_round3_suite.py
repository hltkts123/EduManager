import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.teacher import Teacher
from app.models.student import Student
from app.models.subject import Subject

from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))

class TestRound3Suite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db = SessionLocal()
        try:
            # Teacher
            t = db.query(Teacher).filter(Teacher.code == "GV_TEST_R3").first()
            if not t:
                t = Teacher(code="GV_TEST_R3", full_name="Thầy Test R3", calendar_color="#10b981", status="active")
                db.add(t)
                db.commit()
                db.refresh(t)
            else:
                t.deleted_at = None
                t.status = "active"
                db.commit()
            cls.teacher_id = t.id

            # Subject
            sub = db.query(Subject).filter(Subject.name == "Môn R3 Test").first()
            if not sub:
                sub = Subject(name="Môn R3 Test", status="active")
                db.add(sub)
                db.commit()
                db.refresh(sub)
            else:
                sub.deleted_at = None
                db.commit()
            cls.subject_id = sub.id

            # Students
            st1 = db.query(Student).filter(Student.code == "HS_TEST_R3_1").first()
            if not st1:
                st1 = Student(code="HS_TEST_R3_1", full_name="Học Sinh R3-1", status="active")
                db.add(st1)
                db.commit()
                db.refresh(st1)
            else:
                st1.deleted_at = None
                st1.status = "active"
                db.commit()
            cls.student1_id = st1.id

            st2 = db.query(Student).filter(Student.code == "HS_TEST_R3_2").first()
            if not st2:
                st2 = Student(code="HS_TEST_R3_2", full_name="Học Sinh R3-2", status="active")
                db.add(st2)
                db.commit()
                db.refresh(st2)
            else:
                st2.deleted_at = None
                st2.status = "active"
                db.commit()
            cls.student2_id = st2.id
        finally:
            db.close()

    def test_01_class_with_student_ids(self):
        """Test creating and updating a class with student_ids enrolled directly"""
        res = client.post("/classes/", json={
            "name": "Lớp R3 Test Students",
            "mode": "offline",
            "status": "active",
            "default_fee": 500000.0,
            "subject_ids": [self.subject_id],
            "teacher_ids": [self.teacher_id],
            "student_ids": [self.student1_id, self.student2_id]
        })
        self.assertEqual(res.status_code, 200)
        cdata = res.json()
        class_id = cdata["id"]
        self.assertEqual(cdata["student_count"], 2)
        self.assertIn(self.student1_id, cdata["student_ids"])
        self.assertIn(self.student2_id, cdata["student_ids"])

        # Check get class students
        st_res = client.get(f"/classes/{class_id}/students")
        self.assertEqual(st_res.status_code, 200)
        st_list = st_res.json()
        self.assertEqual(len(st_list), 2)

        # Update to only 1 student
        up_res = client.put(f"/classes/{class_id}", json={
            "student_ids": [self.student1_id]
        })
        self.assertEqual(up_res.status_code, 200)
        up_data = up_res.json()
        self.assertEqual(up_data["student_count"], 1)
        self.assertEqual(up_data["student_ids"], [self.student1_id])

    def test_02_recurring_lessons_preview(self):
        """Test recurring lessons preview returns total_count, total_occurrences, preview_dates"""
        # Count based
        res_count = client.post("/lessons/preview-recurring", json={
            "date": "2026-10-05",
            "start_time": "08:00",
            "end_time": "09:30",
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [0, 3],
            "end_type": "after_count",
            "repeat_count": 6
        })
        self.assertEqual(res_count.status_code, 200)
        data_count = res_count.json()
        self.assertEqual(data_count["total_count"], 6)
        self.assertEqual(data_count["total_occurrences"], 6)
        self.assertEqual(len(data_count["occurrences"]), 6)
        self.assertEqual(len(data_count["preview_dates"]), 6)

        # Date based
        res_until = client.post("/lessons/preview-recurring", json={
            "date": "2026-10-01",
            "start_time": "14:00",
            "end_time": "15:30",
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [3],
            "end_type": "until_date",
            "repeat_until": "2026-10-25"
        })
        self.assertEqual(res_until.status_code, 200)
        data_until = res_until.json()
        self.assertGreaterEqual(data_until["total_count"], 3)
        self.assertEqual(data_until["total_count"], data_until["total_occurrences"])

    def test_03_lesson_creation_without_periods_and_with_students(self):
        """Test creating a lesson without specifying 'periods' and with specific student_ids"""
        c_res = client.post("/classes/", json={
            "name": "Lớp R3 Lesson Test",
            "default_fee": 100000,
            "status": "active"
        })
        cid = c_res.json()["id"]

        l_res = client.post("/lessons/", json={
            "class_id": cid,
            "subject_id": self.subject_id,
            "teacher_id": self.teacher_id,
            "date": "2026-10-15",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": "offline",
            "location": "Phòng 102",
            "student_ids": [self.student1_id]
        })
        self.assertEqual(l_res.status_code, 200)
        ldata = l_res.json()
        self.assertEqual(ldata["student_count"], 1)
        self.assertEqual(ldata["student_ids"], [self.student1_id])
        self.assertIsNone(ldata["periods"])

    def test_04_lesson_duplicate_slots_are_allowed(self):
        """Overlapping slots are valid because the timetable does not block them."""
        c_res = client.post("/classes/", json={
            "name": "Lớp R3 Duplicate Test",
            "default_fee": 100000,
            "status": "active"
        })
        cid = c_res.json()["id"]

        l_res1 = client.post("/lessons/", json={
            "class_id": cid,
            "subject_id": self.subject_id,
            "teacher_id": self.teacher_id,
            "date": "2026-11-20",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": "offline"
        })
        self.assertEqual(l_res1.status_code, 200)

        # Exact overlap is allowed; users may intentionally schedule parallel
        # or replacement sessions in the same time slot.
        l_res2 = client.post("/lessons/", json={
            "class_id": cid,
            "subject_id": self.subject_id,
            "teacher_id": self.teacher_id,
            "date": "2026-11-20",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": "offline"
        })
        self.assertEqual(l_res2.status_code, 200)
        self.assertNotEqual(l_res1.json()["id"], l_res2.json()["id"])

    def test_05_class_update_no_changes_preserves_updated_at(self):
        """Test issue 1: Updating class with identical data does not change updated_at"""
        res = client.post("/classes/", json={
            "name": "Lớp R3 No Change Check",
            "mode": "offline",
            "status": "active",
            "default_fee": 600000.0,
            "subject_ids": [self.subject_id],
            "teacher_ids": [self.teacher_id],
            "student_ids": [self.student1_id, self.student2_id]
        })
        self.assertEqual(res.status_code, 200)
        cdata = res.json()
        cid = cdata["id"]
        original_updated_at = cdata["updated_at"]

        # Call update with IDENTICAL payload
        up_res1 = client.put(f"/classes/{cid}", json={
            "name": "Lớp R3 No Change Check",
            "mode": "offline",
            "status": "active",
            "default_fee": 600000.0,
            "subject_ids": [self.subject_id],
            "teacher_ids": [self.teacher_id],
            "student_ids": [self.student1_id, self.student2_id]
        })
        self.assertEqual(up_res1.status_code, 200)
        up_data1 = up_res1.json()
        self.assertEqual(up_data1["updated_at"], original_updated_at)

        # Call update with actual change
        up_res2 = client.put(f"/classes/{cid}", json={
            "name": "Lớp R3 Name Changed"
        })
        self.assertEqual(up_res2.status_code, 200)
        up_data2 = up_res2.json()
        self.assertEqual(up_data2["name"], "Lớp R3 Name Changed")

    def test_06_post_class_reminders_and_attendance_flow(self):
        """Test issue 2: Post-class reminders correctly track attendance, homework, and accurate count reduction"""
        # Create a past lesson needing attendance
        c_res = client.post("/classes/", json={
            "name": "Lớp R3 Reminder Test",
            "status": "active",
            "default_fee": 500000,
            "student_ids": [self.student1_id]
        })
        cid = c_res.json()["id"]

        l_res = client.post("/lessons/", json={
            "class_id": cid,
            "subject_id": self.subject_id,
            "teacher_id": self.teacher_id,
            "date": "2026-09-01",
            "start_time": "18:00",
            "end_time": "19:30",
            "mode": "offline",
            "student_ids": [self.student1_id]
        })
        self.assertEqual(l_res.status_code, 200)
        lid = l_res.json()["id"]

        # 1. Check reminders before attendance
        rem1 = client.get("/dashboard/reminders").json()
        matching1 = [item for item in rem1["lessons"] if item["id"] == lid]
        self.assertEqual(len(matching1), 1)
        self.assertEqual(matching1[0]["reminder_status"], "pending_attendance")
        self.assertEqual(matching1[0]["reason"], "Chưa điểm danh")
        initial_count = rem1["total_needing_attention"]

        # 2. Record attendance (but no homework yet)
        att_res = client.post("/attendance/bulk", json={
            "lesson_id": lid,
            "records": [{"student_id": self.student1_id, "status": "present", "notes": "Học tốt"}]
        })
        self.assertEqual(att_res.status_code, 200)

        rem2 = client.get("/dashboard/reminders").json()
        matching2 = [item for item in rem2["lessons"] if item["id"] == lid]
        self.assertEqual(len(matching2), 0)
        self.assertEqual(rem2["pending_homework_count"], 0)
        self.assertEqual(rem2["total_needing_attention"], initial_count - 1)

    def test_07_class_validation_error_responses(self):
        """Test BUG-CLASS-ERROR-OBJECT: API error formats are human-readable, structured, and no [object Object]"""
        # Create a class to test with
        c_res = client.post("/classes/", json={
            "name": "Lớp Test Error Handling",
            "default_fee": 100000,
            "status": "active"
        })
        self.assertEqual(c_res.status_code, 200)
        cid = c_res.json()["id"]

        # 1. Empty name should return 400 with Vietnamese message
        err_res1 = client.put(f"/classes/{cid}", json={"name": "   "})
        self.assertEqual(err_res1.status_code, 400)
        self.assertIn("Tên lớp học không được để trống", err_res1.json().get("detail", ""))

        # 2. Negative default_fee should return 400 or 422 with Vietnamese message
        err_res2 = client.put(f"/classes/{cid}", json={"default_fee": -50000})
        self.assertIn(err_res2.status_code, [400, 422])
        r2_text = str(err_res2.json())
        self.assertTrue("không được là số âm" in r2_text or "phải lớn hơn 0" in r2_text)

        # 3. 422 Type error returns structured response with message and field_errors
        err_res3 = client.put(f"/classes/{cid}", json={"default_fee": "chữ_không_phải_số"})
        self.assertEqual(err_res3.status_code, 422)
        r3_json = err_res3.json()
        self.assertIn("message", r3_json)
        self.assertIn("field_errors", r3_json)
        self.assertIn("default_fee", r3_json["field_errors"])
        self.assertIn("Học phí mặc định", r3_json["field_errors"]["default_fee"])

        # 4. Invalid teacher ID returns 400 with exact ID in message
        err_res4 = client.put(f"/classes/{cid}", json={"teacher_ids": [999999]})
        self.assertEqual(err_res4.status_code, 400)
        self.assertIn("999999", err_res4.json().get("detail", ""))
        self.assertIn("không tồn tại", err_res4.json().get("detail", ""))

        # 5. Invalid student ID returns 400 with exact ID in message
        err_res5 = client.put(f"/classes/{cid}", json={"student_ids": [888888]})
        self.assertEqual(err_res5.status_code, 400)
        self.assertIn("888888", err_res5.json().get("detail", ""))
        self.assertIn("không tồn tại", err_res5.json().get("detail", ""))

        # 6. Valid update succeeds normally
        ok_res = client.put(f"/classes/{cid}", json={
            "name": "Lớp Test Error Handling - Sửa Thành Công",
            "default_fee": 1200000.0,
            "teacher_ids": [self.teacher_id],
            "student_ids": [self.student1_id]
        })
        self.assertEqual(ok_res.status_code, 200)
        ok_data = ok_res.json()
        self.assertEqual(ok_data["name"], "Lớp Test Error Handling - Sửa Thành Công")
        self.assertEqual(ok_data["teacher_ids"], [self.teacher_id])
        self.assertEqual(ok_data["student_ids"], [self.student1_id])


