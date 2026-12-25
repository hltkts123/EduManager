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

class TestInheritLessonMode(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        cls._cleanup()

        # Create Teacher
        cls.teacher = Teacher(
            code="GV_MODE_TEST",
            full_name="Teacher Mode Test",
            status="active"
        )
        cls.db.add(cls.teacher)
        cls.db.flush()

        # Create Online Class
        cls.online_class = Class_(
            code="CLS_MODE_ONLINE",
            name="Class Mode Online",
            status="active",
            mode="online",
            location="Teams Room 1",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.online_class)

        # Create Offline Class
        cls.offline_class = Class_(
            code="CLS_MODE_OFFLINE",
            name="Class Mode Offline",
            status="active",
            mode="offline",
            location="Room 202",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.offline_class)

        # Create Class without mode (fallback testing)
        cls.none_mode_class = Class_(
            code="CLS_MODE_NONE",
            name="Class Mode None",
            status="active",
            mode=None,
            location="Room 303",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.none_mode_class)

        # Create Hybrid Class
        cls.hybrid_class = Class_(
            code="CLS_MODE_HYBRID",
            name="Class Mode Hybrid",
            status="active",
            mode="hybrid",
            location="Room 404",
            fee_type="monthly",
            default_fee=1000000
        )
        cls.db.add(cls.hybrid_class)
        cls.db.flush()

        # Create Student
        cls.student = Student(
            code="STU_MODE_TEST",
            full_name="Student Mode Test",
            status="active"
        )
        cls.db.add(cls.student)
        cls.db.flush()

        # Assign student to classes
        for c in [cls.online_class, cls.offline_class, cls.none_mode_class, cls.hybrid_class]:
            sc = StudentClass(student_id=cls.student.id, class_id=c.id, status="active")
            cls.db.add(sc)

        cls.db.commit()

    @classmethod
    def tearDownClass(cls):
        cls._cleanup()
        cls.db.close()

    @classmethod
    def _cleanup(cls):
        try:
            t_ids = [t.id for t in cls.db.query(Teacher.id).filter(Teacher.code == "GV_MODE_TEST").all()]
            c_ids = [c.id for c in cls.db.query(Class_.id).filter(
                Class_.code.in_(["CLS_MODE_ONLINE", "CLS_MODE_OFFLINE", "CLS_MODE_NONE", "CLS_MODE_HYBRID"])
            ).all()]
            s_ids = [s.id for s in cls.db.query(Student.id).filter(Student.code == "STU_MODE_TEST").all()]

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

    def test_1_online_class_creates_online_lesson(self):
        """1. Lớp Online tạo buổi mới thì nhận hình thức Online."""
        resp = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-20",
            "start_time": "08:00",
            "end_time": "09:30",
            "notes": "Lesson for Online Class without explicit mode"
        })
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["mode"], "online")

    def test_2_offline_class_creates_offline_lesson(self):
        """2. Lớp Offline tạo buổi mới thì nhận hình thức Offline."""
        resp = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-20",
            "start_time": "08:00",
            "end_time": "09:30",
            "notes": "Lesson for Offline Class without explicit mode"
        })
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["mode"], "offline")

    def test_3_save_both_modes_explicitly(self):
        """3. Lưu thành công buổi học với cả hai hình thức online và offline."""
        # Explicit online on offline class (e.g. special online session)
        resp_online = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-21",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": "online",
            "notes": "Explicit online override"
        })
        self.assertEqual(resp_online.status_code, 200)
        self.assertEqual(resp_online.json()["mode"], "online")

        # Explicit offline on online class
        resp_offline = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-21",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": "offline",
            "notes": "Explicit offline override"
        })
        self.assertEqual(resp_offline.status_code, 200)
        self.assertEqual(resp_offline.json()["mode"], "offline")

    def test_4_edit_lesson_preserves_mode(self):
        """4. Chỉnh sửa buổi học giữ nguyên hình thức đã lưu, không tự ghi đè theo lớp."""
        # Create an offline lesson under the online class
        resp_create = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-22",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": "offline",
            "notes": "Preserve offline mode during edit"
        })
        self.assertEqual(resp_create.status_code, 200)
        lesson_id = resp_create.json()["id"]
        self.assertEqual(resp_create.json()["mode"], "offline")

        # Update date/time without passing mode
        resp_edit = self.client.put(f"/lessons/{lesson_id}", json={
            "start_time": "08:30",
            "end_time": "10:00",
            "update_scope": "single"
        })
        self.assertEqual(resp_edit.status_code, 200)
        # Mode must remain offline despite class being online
        self.assertEqual(resp_edit.json()["mode"], "offline")

    def test_5_duplicate_preserves_original_mode(self):
        """5. Nhân đôi giữ hình thức của buổi gốc."""
        # Source lesson 1: online
        resp_src_online = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-23",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": "online"
        })
        self.assertEqual(resp_src_online.status_code, 200)
        src_online = resp_src_online.json()

        # Duplicate: sends src_online["mode"]
        resp_dup_online = self.client.post("/lessons/", json={
            "class_id": src_online["class_id"],
            "teacher_id": src_online["teacher_id"],
            "date": "2026-11-24",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": src_online["mode"]
        })
        self.assertEqual(resp_dup_online.status_code, 200)
        self.assertEqual(resp_dup_online.json()["mode"], "online")

        # Source lesson 2: offline
        resp_src_offline = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-23",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": "offline"
        })
        self.assertEqual(resp_src_offline.status_code, 200)
        src_offline = resp_src_offline.json()

        # Duplicate: sends src_offline["mode"]
        resp_dup_offline = self.client.post("/lessons/", json={
            "class_id": src_offline["class_id"],
            "teacher_id": src_offline["teacher_id"],
            "date": "2026-11-24",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": src_offline["mode"]
        })
        self.assertEqual(resp_dup_offline.status_code, 200)
        self.assertEqual(resp_dup_offline.json()["mode"], "offline")

    def test_6_makeup_preserves_original_mode(self):
        """6. Học bù giữ hình thức của buổi gốc."""
        # Original lesson 1: online
        resp_orig_online = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-25",
            "start_time": "08:00",
            "end_time": "09:30",
            "mode": "online"
        })
        self.assertEqual(resp_orig_online.status_code, 200)
        orig_online = resp_orig_online.json()

        # Makeup creation without explicit mode -> inherits orig_online.mode
        resp_makeup_online = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-26",
            "start_time": "08:00",
            "end_time": "09:30",
            "makeup_for_lesson_id": orig_online["id"]
        })
        self.assertEqual(resp_makeup_online.status_code, 200)
        self.assertEqual(resp_makeup_online.json()["mode"], "online")
        self.assertEqual(resp_makeup_online.json()["makeup_for_lesson_id"], orig_online["id"])

        # Original lesson 2: offline
        resp_orig_offline = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-25",
            "start_time": "10:00",
            "end_time": "11:30",
            "mode": "offline"
        })
        self.assertEqual(resp_orig_offline.status_code, 200)
        orig_offline = resp_orig_offline.json()

        # Makeup creation without explicit mode -> inherits orig_offline.mode
        resp_makeup_offline = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-26",
            "start_time": "10:00",
            "end_time": "11:30",
            "makeup_for_lesson_id": orig_offline["id"]
        })
        self.assertEqual(resp_makeup_offline.status_code, 200)
        self.assertEqual(resp_makeup_offline.json()["mode"], "offline")
        self.assertEqual(resp_makeup_offline.json()["makeup_for_lesson_id"], orig_offline["id"])

    def test_7_recurring_inherits_class_mode(self):
        """7. Chuỗi lặp kế thừa hình thức từ lớp học."""
        # Online recurring
        resp_rec_online = self.client.post("/lessons/", json={
            "class_id": self.online_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-27",
            "start_time": "08:00",
            "end_time": "09:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [4],
            "end_type": "after_count",
            "end_count": 2
        })
        self.assertEqual(resp_rec_online.status_code, 200, resp_rec_online.text)
        self.assertEqual(resp_rec_online.json()["mode"], "online")

        # Offline recurring
        resp_rec_offline = self.client.post("/lessons/", json={
            "class_id": self.offline_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-27",
            "start_time": "10:00",
            "end_time": "11:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [4],
            "end_type": "after_count",
            "end_count": 2
        })
        self.assertEqual(resp_rec_offline.status_code, 200, resp_rec_offline.text)
        self.assertEqual(resp_rec_offline.json()["mode"], "offline")

    def test_8_fallback_mode_for_none_or_hybrid_class(self):
        """8. Cơ chế fallback khi lớp không có mode hoặc mode là hybrid -> fallback offline."""
        # None mode class
        resp_none = self.client.post("/lessons/", json={
            "class_id": self.none_mode_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-28",
            "start_time": "08:00",
            "end_time": "09:30"
        })
        self.assertEqual(resp_none.status_code, 200)
        self.assertEqual(resp_none.json()["mode"], "offline")

        # Hybrid class
        resp_hybrid = self.client.post("/lessons/", json={
            "class_id": self.hybrid_class.id,
            "teacher_id": self.teacher.id,
            "date": "2026-11-28",
            "start_time": "10:00",
            "end_time": "11:30"
        })
        self.assertEqual(resp_hybrid.status_code, 200)
        self.assertEqual(resp_hybrid.json()["mode"], "offline")

if __name__ == "__main__":
    unittest.main()
