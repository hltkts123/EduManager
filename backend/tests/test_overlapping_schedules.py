import unittest
from datetime import date, datetime, timedelta, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.teacher import Teacher
from app.models.class_ import Class_
from app.models.student import Student, StudentClass
from app.models.lesson import Lesson, LessonSeries, LessonStudent
from app.models.attendance import Attendance
from tests.helpers import get_auth_headers

class TestOverlappingSchedules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Clean up previous test entities
        cls._cleanup()

        # Create Teacher
        cls.teacher = Teacher(
            code="GV_OVERLAP",
            full_name="Teacher Overlap Test",
            status="active"
        )
        cls.db.add(cls.teacher)
        cls.db.flush()

        # Create Class 1
        cls.class1 = Class_(
            code="CLS_OVERLAP_1",
            name="Class Overlap 1",
            status="active",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.class1)

        # Create Class 2
        cls.class2 = Class_(
            code="CLS_OVERLAP_2",
            name="Class Overlap 2",
            status="active",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.class2)
        cls.db.flush()

        # Create Student
        cls.student = Student(
            code="STU_OVERLAP_1",
            full_name="Student Overlap Test",
            status="active"
        )
        cls.db.add(cls.student)
        cls.db.flush()

        # Assign student to class 1
        cls.sc1 = StudentClass(
            student_id=cls.student.id,
            class_id=cls.class1.id,
            status="active"
        )
        cls.db.add(cls.sc1)
        cls.db.commit()

    @classmethod
    def tearDownClass(cls):
        cls._cleanup()
        cls.db.close()

    @classmethod
    def _cleanup(cls):
        try:
            t_ids = [t.id for t in cls.db.query(Teacher.id).filter(Teacher.code == "GV_OVERLAP").all()]
            c_ids = [c.id for c in cls.db.query(Class_.id).filter(Class_.code.in_(["CLS_OVERLAP_1", "CLS_OVERLAP_2"])).all()]
            s_ids = [s.id for s in cls.db.query(Student.id).filter(Student.code == "STU_OVERLAP_1").all()]

            if c_ids or t_ids:
                l_ids = [l.id for l in cls.db.query(Lesson.id).filter(
                    (Lesson.class_id.in_(c_ids)) | (Lesson.teacher_id.in_(t_ids))
                ).all()]
                if l_ids:
                    cls.db.query(Attendance).filter(Attendance.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                    cls.db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                    cls.db.query(Lesson).filter(Lesson.id.in_(l_ids)).delete(synchronize_session=False)

                cls.db.query(LessonSeries).filter(
                    (LessonSeries.class_id.in_(c_ids)) | (LessonSeries.teacher_id.in_(t_ids))
                ).delete(synchronize_session=False)

            if c_ids:
                cls.db.query(StudentClass).filter(StudentClass.class_id.in_(c_ids)).delete(synchronize_session=False)
                cls.db.query(Class_).filter(Class_.id.in_(c_ids)).delete(synchronize_session=False)

            if s_ids:
                cls.db.query(StudentClass).filter(StudentClass.student_id.in_(s_ids)).delete(synchronize_session=False)
                cls.db.query(Student).filter(Student.id.in_(s_ids)).delete(synchronize_session=False)

            if t_ids:
                cls.db.query(Teacher).filter(Teacher.id.in_(t_ids)).delete(synchronize_session=False)

            cls.db.commit()
        except Exception:
            cls.db.rollback()

    def test_01_exact_same_time_slots_saved(self):
        """1. Hai ca giống hệt giờ nhau (08:00-09:00 và 08:00-09:00) vẫn lưu được."""
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-01",
            "start_time": "08:00",
            "end_time": "09:00",
            "notes": "Exact Same 1"
        })
        self.assertEqual(resp1.status_code, 200)

        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-01",
            "start_time": "08:00",
            "end_time": "09:00",
            "notes": "Exact Same 2"
        })
        self.assertEqual(resp2.status_code, 200)

        data1 = resp1.json()
        data2 = resp2.json()
        self.assertNotEqual(data1["id"], data2["id"])
        self.assertEqual(data1["start_time"][:5], "08:00")
        self.assertEqual(data2["start_time"][:5], "08:00")

    def test_02_partial_overlap_saved(self):
        """2. Hai ca chồng một phần (08:00-10:00 và 09:00-11:00) vẫn lưu được."""
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-02",
            "start_time": "08:00",
            "end_time": "10:00",
            "notes": "Partial Overlap 1"
        })
        self.assertEqual(resp1.status_code, 200)

        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-02",
            "start_time": "09:00",
            "end_time": "11:00",
            "notes": "Partial Overlap 2"
        })
        self.assertEqual(resp2.status_code, 200)

    def test_03_enclosed_time_slot_saved(self):
        """3. Một ca nằm trong ca khác (08:00-10:00 và 08:30-09:30, hoặc 08:00-09:00 và 08:00-10:00) vẫn lưu được."""
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-03",
            "start_time": "08:00",
            "end_time": "10:00",
            "notes": "Outer Slot"
        })
        self.assertEqual(resp1.status_code, 200)

        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-03",
            "start_time": "08:30",
            "end_time": "09:30",
            "notes": "Inner Enclosed Slot"
        })
        self.assertEqual(resp2.status_code, 200)

        resp3 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-03",
            "start_time": "08:00",
            "end_time": "09:00",
            "notes": "Co-beginning Enclosed Slot"
        })
        self.assertEqual(resp3.status_code, 200)

    def test_04_consecutive_time_slots_saved(self):
        """4. Hai ca nối tiếp (08:00-09:30 và 09:30-11:00) vẫn lưu được."""
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-04",
            "start_time": "08:00",
            "end_time": "09:30",
            "notes": "Consecutive 1"
        })
        self.assertEqual(resp1.status_code, 200)

        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-04",
            "start_time": "09:30",
            "end_time": "11:00",
            "notes": "Consecutive 2"
        })
        self.assertEqual(resp2.status_code, 200)

    def test_05_same_teacher_multiple_overlapping_lessons(self):
        """5. Cùng giáo viên có nhiều ca trùng giờ (khác lớp hoặc cùng lớp) vẫn lưu được."""
        # Giáo viên dạy ở Class 1 lúc 14:00-15:30
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-05",
            "start_time": "14:00",
            "end_time": "15:30",
            "notes": "Teacher Slot Class 1"
        })
        self.assertEqual(resp1.status_code, 200)

        # Cùng giáo viên đó dạy ở Class 2 lúc 14:00-15:30 cùng ngày
        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class2.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-05",
            "start_time": "14:00",
            "end_time": "15:30",
            "notes": "Teacher Slot Class 2"
        })
        self.assertEqual(resp2.status_code, 200)

    def test_06_same_class_multiple_overlapping_lessons(self):
        """6. Cùng lớp có nhiều ca trùng giờ vẫn lưu được."""
        # Class 1 có ca học 16:00-17:30
        resp1 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-06",
            "start_time": "16:00",
            "end_time": "17:30",
            "notes": "Class 1 Session A"
        })
        self.assertEqual(resp1.status_code, 200)

        # Class 1 có ca học khác lúc 16:30-18:00
        resp2 = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": None,
            "date": "2026-11-06",
            "start_time": "16:30",
            "end_time": "18:00",
            "notes": "Class 1 Session B"
        })
        self.assertEqual(resp2.status_code, 200)

    def test_07_create_edit_duplicate_and_recurring_all_unblocked(self):
        """7. Tạo mới, chỉnh sửa, nhân đôi và lặp ca đều không bị chặn."""
        # A. Tạo mới buổi gốc
        resp_base = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-07",
            "start_time": "10:00",
            "end_time": "11:30",
            "notes": "Base Lesson"
        })
        self.assertEqual(resp_base.status_code, 200)
        base_id = resp_base.json()["id"]

        # B. Nhân đôi buổi học vào giờ trùng lặp
        resp_dup = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-07",
            "start_time": "10:00",
            "end_time": "11:30",
            "notes": "Duplicated Overlapping Lesson"
        })
        self.assertEqual(resp_dup.status_code, 200)
        dup_id = resp_dup.json()["id"]

        # C. Chỉnh sửa một buổi khác để trùng giờ với buổi gốc
        resp_other = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-07",
            "start_time": "13:00",
            "end_time": "14:30",
            "notes": "Other Lesson"
        })
        self.assertEqual(resp_other.status_code, 200)
        other_id = resp_other.json()["id"]

        resp_edit = self.client.put(f"/lessons/{other_id}", json={
            "start_time": "10:00",
            "end_time": "11:30",
            "update_scope": "single"
        })
        self.assertEqual(resp_edit.status_code, 200)
        self.assertEqual(resp_edit.json()["start_time"][:5], "10:00")

        # D. Tạo chuỗi lặp có chứa ngày/giờ trùng với ca đã có
        # 2026-11-07 là thứ Bảy (Saturday -> repeat_day 6)
        resp_rec = self.client.post("/lessons/recurring", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-07",
            "start_time": "10:00",
            "end_time": "11:30",
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [6],
            "end_type": "count",
            "end_count": 3,
            "notes": "Recurring Overlapping Series"
        })
        self.assertEqual(resp_rec.status_code, 200)

        # E. Preview scope không báo xung đột
        resp_preview = self.client.post(f"/lessons/{base_id}/preview-scope", json={
            "update_scope": "single",
            "start_time": "10:00",
            "end_time": "11:30"
        })
        self.assertEqual(resp_preview.status_code, 200)
        self.assertFalse(resp_preview.json()["has_conflicts"])
        self.assertEqual(resp_preview.json()["conflict_messages"], [])

    def test_08_invalid_time_slots_rejected(self):
        """8. Giờ kết thúc nhỏ hơn hoặc bằng giờ bắt đầu vẫn bị từ chối."""
        # end_time == start_time
        resp_equal = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-08",
            "start_time": "08:00",
            "end_time": "08:00",
            "notes": "Equal times"
        })
        self.assertIn(resp_equal.status_code, [400, 422])
        self.assertIn("end_time > start_time", str(resp_equal.json()))

        # end_time < start_time
        resp_reversed = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-08",
            "start_time": "09:30",
            "end_time": "08:00",
            "notes": "Reversed times"
        })
        self.assertIn(resp_reversed.status_code, [400, 422])
        self.assertIn("end_time > start_time", str(resp_reversed.json()))

        # Update with invalid time
        lesson_for_test = self.client.post("/lessons/", json={
            "class_id": self.class1.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-08",
            "start_time": "10:00",
            "end_time": "11:00"
        }).json()

        resp_update_invalid = self.client.put(f"/lessons/{lesson_for_test['id']}", json={
            "start_time": "12:00",
            "end_time": "11:00",
            "update_scope": "single"
        })
        self.assertIn(resp_update_invalid.status_code, [400, 422])
        self.assertTrue(
            "Giờ kết thúc phải sau giờ bắt đầu" in str(resp_update_invalid.json()) or
            "end_time > start_time" in str(resp_update_invalid.json())
        )
