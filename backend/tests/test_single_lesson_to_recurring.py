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

class TestSingleLessonToRecurring(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        cls._cleanup()

        # Teacher
        cls.teacher = Teacher(
            code="GV_RECUR_EDIT",
            full_name="Teacher Recur Edit Test",
            status="active"
        )
        cls.db.add(cls.teacher)
        cls.db.flush()

        # Class with per_period fee type
        cls.test_class = Class_(
            code="CLS_RECUR_EDIT",
            name="Class Recur Edit Test",
            status="active",
            mode="offline",
            location="Room 501",
            fee_type="per_period",
            default_fee=150000
        )
        cls.db.add(cls.test_class)
        cls.db.flush()

        # Students
        cls.student1 = Student(code="STU_REC_1", full_name="Student Recur 1", status="active")
        cls.student2 = Student(code="STU_REC_2", full_name="Student Recur 2", status="active")
        cls.db.add(cls.student1)
        cls.db.add(cls.student2)
        cls.db.flush()

        cls.db.add(StudentClass(student_id=cls.student1.id, class_id=cls.test_class.id, status="active"))
        cls.db.add(StudentClass(student_id=cls.student2.id, class_id=cls.test_class.id, status="active"))
        cls.db.commit()

    @classmethod
    def tearDownClass(cls):
        cls._cleanup()
        cls.db.close()

    @classmethod
    def _cleanup(cls):
        try:
            t_ids = [t.id for t in cls.db.query(Teacher.id).filter(Teacher.code == "GV_RECUR_EDIT").all()]
            c_ids = [c.id for c in cls.db.query(Class_.id).filter(Class_.code == "CLS_RECUR_EDIT").all()]
            s_ids = [s.id for s in cls.db.query(Student.id).filter(Student.code.in_(["STU_REC_1", "STU_REC_2"])).all()]

            if c_ids or t_ids:
                l_ids = [l.id for l in cls.db.query(Lesson.id).filter(
                    (Lesson.class_id.in_(c_ids)) | (Lesson.teacher_id.in_(t_ids))
                ).all()]
                if l_ids:
                    cls.db.query(Attendance).filter(Attendance.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                    cls.db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                    cls.db.query(Lesson).filter(Lesson.id.in_(l_ids)).delete(synchronize_session=False)

                series_ids = [ls.id for ls in cls.db.query(LessonSeries.id).filter(LessonSeries.class_id.in_(c_ids)).all()]
                if series_ids:
                    cls.db.query(LessonSeries).filter(LessonSeries.id.in_(series_ids)).delete(synchronize_session=False)

            if s_ids:
                cls.db.query(StudentClass).filter(StudentClass.student_id.in_(s_ids)).delete(synchronize_session=False)
                cls.db.query(Student).filter(Student.id.in_(s_ids)).delete(synchronize_session=False)

            if c_ids:
                cls.db.query(Class_).filter(Class_.id.in_(c_ids)).delete(synchronize_session=False)
            if t_ids:
                cls.db.query(Teacher).filter(Teacher.id.in_(t_ids)).delete(synchronize_session=False)

            cls.db.commit()
        except Exception:
            cls.db.rollback()

    def test_01_convert_single_lesson_to_weekly_recurring(self):
        """1. Chỉnh ca đơn và chọn lặp hàng tuần, kiểm tra giữ nguyên ID, không trùng buổi hiện tại, kế thừa đầy đủ thuộc tính."""
        # Create a single lesson (start date is a Monday: 2026-11-02)
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-02",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "mode": "offline",
            "location": "Phòng 501",
            "notes": "Original Single Lesson",
            "student_ids": [self.student1.id, self.student2.id]
        })
        self.assertEqual(resp_create.status_code, 200, resp_create.text)
        orig_lesson = resp_create.json()
        orig_id = orig_lesson["id"]
        self.assertIsNone(orig_lesson["series_id"])

        # Edit and set weekly recurrence: Monday and Thursday, end after 4 counts
        resp_convert = self.client.put(f"/lessons/{orig_id}", json={
            "start_time": "08:30",
            "end_time": "10:00",
            "location": "Phòng 502",
            "notes": "Converted to Weekly Recurring",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1, 4], # Mon, Thu
            "end_type": "after_count",
            "end_count": 4
        })
        self.assertEqual(resp_convert.status_code, 200, resp_convert.text)
        updated_orig = resp_convert.json()

        # Original lesson ID preserved
        self.assertEqual(updated_orig["id"], orig_id)
        self.assertEqual(updated_orig["date"], "2026-11-02")
        self.assertEqual(updated_orig["start_time"], "08:30:00")
        self.assertEqual(updated_orig["end_time"], "10:00:00")
        self.assertEqual(updated_orig["location"], "Phòng 502")
        self.assertIsNotNone(updated_orig["series_id"])
        new_series_id = updated_orig["series_id"]

        # Check all lessons in series
        series_lessons = self.db.query(Lesson).filter(
            Lesson.series_id == new_series_id,
            Lesson.deleted_at.is_(None)
        ).order_by(Lesson.date).all()

        # Exactly 4 total occurrences
        self.assertEqual(len(series_lessons), 4)

        # First lesson is the original lesson
        self.assertEqual(series_lessons[0].id, orig_id)
        self.assertEqual(str(series_lessons[0].date), "2026-11-02")

        # No duplicate on 2026-11-02
        dates = [str(l.date) for l in series_lessons]
        self.assertEqual(len(dates), len(set(dates)))
        self.assertEqual(dates[0], "2026-11-02")

        # Verify subsequent lessons inherited all fields correctly
        for l in series_lessons[1:]:
            self.assertEqual(l.class_id, self.test_class.id)
            self.assertEqual(l.teacher_id, self.teacher.id)
            self.assertEqual(l.periods, 2)
            self.assertEqual(l.location, "Phòng 502")
            self.assertEqual(l.mode, "offline")
            self.assertEqual(l.start_time, time(8, 30))
            self.assertEqual(l.end_time, time(10, 0))
            self.assertEqual(l.notes, "Converted to Weekly Recurring")
            # Verify students inherited
            s_ids = [ls.student_id for ls in self.db.query(LessonStudent).filter(LessonStudent.lesson_id == l.id).all()]
            self.assertIn(self.student1.id, s_ids)
            self.assertIn(self.student2.id, s_ids)

    def test_02_convert_single_lesson_to_daily_recurring(self):
        """2. Chỉnh ca đơn và chọn lặp hàng ngày."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-10",
            "start_time": "14:00",
            "end_time": "15:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_convert = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "daily",
            "repeat_interval": 1,
            "end_type": "after_count",
            "end_count": 3
        })
        self.assertEqual(resp_convert.status_code, 200)
        data = resp_convert.json()
        series_id = data["series_id"]

        series_lessons = self.db.query(Lesson).filter(
            Lesson.series_id == series_id,
            Lesson.deleted_at.is_(None)
        ).order_by(Lesson.date).all()

        self.assertEqual(len(series_lessons), 3)
        self.assertEqual(series_lessons[0].id, orig_id)
        self.assertEqual([str(l.date) for l in series_lessons], ["2026-11-10", "2026-11-11", "2026-11-12"])

    def test_03_convert_single_lesson_to_monthly_recurring(self):
        """3. Chỉnh ca đơn và chọn lặp hàng tháng."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-10-15",
            "start_time": "16:00",
            "end_time": "17:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_convert = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "monthly",
            "repeat_interval": 1,
            "end_type": "after_count",
            "end_count": 3
        })
        self.assertEqual(resp_convert.status_code, 200)
        series_id = resp_convert.json()["series_id"]

        series_lessons = self.db.query(Lesson).filter(
            Lesson.series_id == series_id,
            Lesson.deleted_at.is_(None)
        ).order_by(Lesson.date).all()

        self.assertEqual(len(series_lessons), 3)
        self.assertEqual(series_lessons[0].id, orig_id)
        self.assertEqual([str(l.date) for l in series_lessons], ["2026-10-15", "2026-11-15", "2026-12-15"])

    def test_04_end_by_date_and_validation(self):
        """4. Kiểm tra kết thúc theo ngày và validation ngày kết thúc không được nhỏ hơn ngày buổi hiện tại."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-15",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        # Validation: end_date < current_date must be rejected
        resp_invalid = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "daily",
            "end_type": "until_date",
            "repeat_until": "2026-11-14"
        })
        self.assertEqual(resp_invalid.status_code, 400)
        self.assertIn("Ngày kết thúc lặp không được nhỏ hơn ngày của buổi học hiện tại", resp_invalid.text)

        # Valid until_date
        resp_valid = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "daily",
            "end_type": "until_date",
            "repeat_until": "2026-11-17"
        })
        self.assertEqual(resp_valid.status_code, 200)
        series_id = resp_valid.json()["series_id"]

        series_lessons = self.db.query(Lesson).filter(
            Lesson.series_id == series_id,
            Lesson.deleted_at.is_(None)
        ).order_by(Lesson.date).all()
        # Dates: 15, 16, 17
        self.assertEqual([str(l.date) for l in series_lessons], ["2026-11-15", "2026-11-16", "2026-11-17"])

    def test_05_non_recurring_selection_keeps_normal_edit(self):
        """5. Chọn 'Không lặp lại' (recurrence_type='none') vẫn chỉnh sửa ca đơn như trước, không tạo series."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-18",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_edit = self.client.put(f"/lessons/{orig_id}", json={
            "notes": "Updated without recurrence",
            "recurrence_type": "none",
            "is_recurring": False
        })
        self.assertEqual(resp_edit.status_code, 200)
        data = resp_edit.json()
        self.assertIsNone(data["series_id"])
        self.assertEqual(data["notes"], "Updated without recurrence")

    def test_06_already_recurring_lesson_keeps_scope_workflow(self):
        """6. Ca đã thuộc chuỗi lặp không chuyển thành chuỗi mới từ endpoint này, giữ workflow cũ."""
        # Create a recurring series with 3 occurrences
        resp_rec = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-20",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "is_recurring": True,
            "recurrence_type": "daily",
            "end_type": "after_count",
            "end_count": 3
        })
        self.assertEqual(resp_rec.status_code, 200)
        rec_data = resp_rec.json()
        existing_series_id = rec_data["series_id"]
        rec_id = rec_data["id"]

        # Edit single lesson within recurring series
        resp_edit = self.client.put(f"/lessons/{rec_id}", json={
            "notes": "Single occurrence note edit",
            "update_scope": "single"
        })
        self.assertEqual(resp_edit.status_code, 200)
        data = resp_edit.json()
        # Series id remains existing series id
        self.assertEqual(data["series_id"], existing_series_id)
        self.assertEqual(data["notes"], "Single occurrence note edit")

    def test_07_preserve_attendance_when_converting_to_recurring(self):
        """7. Buổi học đã có điểm danh không bị thay đổi hoặc mất điểm danh khi chuyển thành chuỗi lặp."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-09-10", # Past date for attendance
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2,
            "student_ids": [self.student1.id]
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        # Record attendance for student 1
        att = Attendance(lesson_id=orig_id, student_id=self.student1.id, status="present")
        self.db.add(att)
        self.db.commit()

        # Convert to daily recurrence with 2 counts
        resp_convert = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "daily",
            "end_type": "after_count",
            "end_count": 2
        })
        self.assertEqual(resp_convert.status_code, 200)
        data = resp_convert.json()
        self.assertEqual(data["id"], orig_id)

        # Check attendance still exists and linked to orig_id
        db_att = self.db.query(Attendance).filter(Attendance.lesson_id == orig_id, Attendance.deleted_at.is_(None)).first()
        self.assertIsNotNone(db_att)
        self.assertEqual(db_att.student_id, self.student1.id)
        self.assertEqual(db_att.status, "present")

        # Check newly created occurrence has NO attendance
        series_id = data["series_id"]
        new_lesson = self.db.query(Lesson).filter(
            Lesson.series_id == series_id,
            Lesson.id != orig_id,
            Lesson.deleted_at.is_(None)
        ).first()
        self.assertIsNotNone(new_lesson)
        new_att_count = self.db.query(Attendance).filter(Attendance.lesson_id == new_lesson.id).count()
        self.assertEqual(new_att_count, 0)

    def test_08_validation_repeat_interval_less_than_1(self):
        """8. Validation: repeat_interval < 1 bị từ chối 400."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-25",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_inv = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 0,
            "repeat_days": [1]
        })
        self.assertEqual(resp_inv.status_code, 400)
        self.assertIn("Khoảng lặp phải lớn hơn hoặc bằng 1.", resp_inv.text)

    def test_09_validation_weekly_empty_repeat_days(self):
        """9. Validation: recurrence_type='weekly' mà repeat_days rỗng bị từ chối 400."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-26",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_inv = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": []
        })
        self.assertEqual(resp_inv.status_code, 400)
        self.assertIn("Vui lòng chọn ít nhất một thứ trong tuần", resp_inv.text)

        # None repeat_days should also be rejected
        resp_inv_none = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": None
        })
        self.assertEqual(resp_inv_none.status_code, 400)
        self.assertIn("Vui lòng chọn ít nhất một thứ trong tuần", resp_inv_none.text)

    def test_10_validation_until_date_missing_or_earlier(self):
        """10. Validation: end_type='until_date' nếu không có ngày hoặc ngày nhỏ hơn bị từ chối 400."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-27",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 2
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_id = resp_create.json()["id"]

        resp_inv_missing = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1],
            "end_type": "until_date",
            "repeat_until": None
        })
        self.assertEqual(resp_inv_missing.status_code, 400)
        self.assertIn("Ngày kết thúc lặp không được nhỏ hơn ngày của buổi học hiện tại.", resp_inv_missing.text)

    def test_11_saturday_single_lesson_to_weekly_recurrence(self):
        """11. Đúng case người dùng báo: ca ngày 03/10/2026 (Thứ 7), giờ 09:30–11:00, chuyển sang lặp hàng tuần."""
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.test_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-10-03",
            "start_time": "09:30",
            "end_time": "11:00",
            "periods": 2,
            "location": "Room 501",
            "mode": "offline"
        })
        self.assertEqual(resp_create.status_code, 200)
        orig_lesson = resp_create.json()
        orig_id = orig_lesson["id"]
        self.assertEqual(orig_lesson["date"], "2026-10-03")
        self.assertIsNone(orig_lesson["series_id"])

        # Convert to weekly recurrence on Saturday (6) and Tuesday (2), 3 occurrences total
        resp_convert = self.client.put(f"/lessons/{orig_id}", json={
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [6, 2],
            "end_type": "after_count",
            "end_count": 3
        })
        self.assertEqual(resp_convert.status_code, 200)
        data = resp_convert.json()
        series_id = data["series_id"]
        self.assertIsNotNone(series_id)

        series_lessons = self.db.query(Lesson).filter(
            Lesson.series_id == series_id,
            Lesson.deleted_at.is_(None)
        ).order_by(Lesson.date).all()

        self.assertEqual(len(series_lessons), 3)
        self.assertEqual(series_lessons[0].id, orig_id)
        # Dates: 2026-10-03 (Sat), 2026-10-06 (Tue), 2026-10-10 (Sat)
        expected_dates = ["2026-10-03", "2026-10-06", "2026-10-10"]
        actual_dates = [str(l.date) for l in series_lessons]
        self.assertEqual(actual_dates, expected_dates)

if __name__ == "__main__":
    unittest.main()
