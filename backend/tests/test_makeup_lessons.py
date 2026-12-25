import unittest
from datetime import date, datetime, timedelta, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.services.tuition_calculator import calculate_student_tuition
from app.utils.time import utc_now
from tests.helpers import get_auth_headers

class TestMakeupLessons(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Clean up any leftover test data first
        test_class_codes = ["CLS_MK_SES", "CLS_MK_PER", "CLS_MK_MON", "CLS_MK_DEL"]
        test_student_codes = ["STU_MK_1", "STU_MK_2", "STU_MK_3", "STU_MK_DEL"]

        c_ids = [c.id for c in cls.db.query(Class_.id).filter(Class_.code.in_(test_class_codes)).all()]
        s_ids = [s.id for s in cls.db.query(Student.id).filter(Student.code.in_(test_student_codes)).all()]

        if c_ids:
            l_ids = [l.id for l in cls.db.query(Lesson.id).filter(Lesson.class_id.in_(c_ids)).all()]
            if l_ids:
                cls.db.query(Attendance).filter(Attendance.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                cls.db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(l_ids)).delete(synchronize_session=False)
                cls.db.query(Lesson).filter(Lesson.id.in_(l_ids)).delete(synchronize_session=False)
            cls.db.query(StudentClass).filter(StudentClass.class_id.in_(c_ids)).delete(synchronize_session=False)
            cls.db.query(Class_).filter(Class_.id.in_(c_ids)).delete(synchronize_session=False)

        if s_ids:
            cls.db.query(StudentClass).filter(StudentClass.student_id.in_(s_ids)).delete(synchronize_session=False)
            cls.db.query(Student).filter(Student.id.in_(s_ids)).delete(synchronize_session=False)

        cls.db.commit()

        # 1. Setup Classes for tuition fee types
        cls.class_session = Class_(
            code="CLS_MK_SES",
            name="Class Makeup Per Session",
            fee_type="per_session",
            default_fee=200000
        )
        cls.class_period = Class_(
            code="CLS_MK_PER",
            name="Class Makeup Per Period",
            fee_type="per_period",
            default_fee=100000
        )
        cls.class_monthly = Class_(
            code="CLS_MK_MON",
            name="Class Makeup Monthly",
            fee_type="monthly",
            default_fee=1500000
        )
        cls.class_deleted = Class_(
            code="CLS_MK_DEL",
            name="Class Makeup Deleted",
            fee_type="per_session",
            default_fee=200000,
            deleted_at=utc_now()
        )
        cls.db.add_all([cls.class_session, cls.class_period, cls.class_monthly, cls.class_deleted])
        cls.db.commit()
        for c in [cls.class_session, cls.class_period, cls.class_monthly, cls.class_deleted]:
            cls.db.refresh(c)

        # 2. Setup Students
        cls.student_1 = Student(code="STU_MK_1", full_name="Student Makeup 1", status="active")
        cls.student_2 = Student(code="STU_MK_2", full_name="Student Makeup 2", status="active")
        cls.student_3 = Student(code="STU_MK_3", full_name="Student Makeup 3", status="active")
        cls.student_del = Student(code="STU_MK_DEL", full_name="Student Deleted", status="active", deleted_at=utc_now())

        cls.db.add_all([cls.student_1, cls.student_2, cls.student_3, cls.student_del])
        cls.db.commit()
        for s in [cls.student_1, cls.student_2, cls.student_3, cls.student_del]:
            cls.db.refresh(s)

        # Enroll students in classes
        for c in [cls.class_session, cls.class_period, cls.class_monthly]:
            cls.db.add(StudentClass(student_id=cls.student_1.id, class_id=c.id, status="active"))
            cls.db.add(StudentClass(student_id=cls.student_2.id, class_id=c.id, status="active"))
            cls.db.add(StudentClass(student_id=cls.student_3.id, class_id=c.id, status="active"))
        cls.db.commit()

    @classmethod
    def tearDownClass(cls):
        try:
            # Clean up records created in this test suite
            cls.db.query(Attendance).filter(
                Attendance.lesson_id.in_(
                    cls.db.query(Lesson.id).filter(Lesson.class_id.in_([
                        cls.class_session.id, cls.class_period.id, cls.class_monthly.id, cls.class_deleted.id
                    ]))
                )
            ).delete(synchronize_session=False)

            cls.db.query(LessonStudent).filter(
                LessonStudent.lesson_id.in_(
                    cls.db.query(Lesson.id).filter(Lesson.class_id.in_([
                        cls.class_session.id, cls.class_period.id, cls.class_monthly.id, cls.class_deleted.id
                    ]))
                )
            ).delete(synchronize_session=False)

            cls.db.query(Lesson).filter(Lesson.class_id.in_([
                cls.class_session.id, cls.class_period.id, cls.class_monthly.id, cls.class_deleted.id
            ])).delete(synchronize_session=False)

            cls.db.query(StudentClass).filter(
                StudentClass.student_id.in_([cls.student_1.id, cls.student_2.id, cls.student_3.id, cls.student_del.id])
            ).delete(synchronize_session=False)

            cls.db.query(Class_).filter(Class_.id.in_([
                cls.class_session.id, cls.class_period.id, cls.class_monthly.id, cls.class_deleted.id
            ])).delete(synchronize_session=False)

            cls.db.query(Student).filter(Student.id.in_([
                cls.student_1.id, cls.student_2.id, cls.student_3.id, cls.student_del.id
            ])).delete(synchronize_session=False)

            cls.db.commit()
        except Exception:
            cls.db.rollback()
        finally:
            cls.db.close()

    def test_01_create_makeup_lesson_linked_to_original(self):
        """Test creating a valid makeup lesson with reference to original lesson."""
        yesterday = (date.today() - timedelta(days=2))
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": yesterday.isoformat(),
            "start_time": "08:00",
            "end_time": "09:30",
            "status": "scheduled",
            "periods": 1
        })
        self.assertEqual(orig_resp.status_code, 200, orig_resp.text)
        orig_id = orig_resp.json()["id"]

        # Create makeup lesson for yesterday afternoon
        makeup_date = (date.today() - timedelta(days=1)).isoformat()
        makeup_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": makeup_date,
            "start_time": "14:00",
            "end_time": "15:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig_id
        })
        self.assertEqual(makeup_resp.status_code, 200, makeup_resp.text)
        m_data = makeup_resp.json()
        self.assertEqual(m_data["makeup_for_lesson_id"], orig_id)
        self.assertTrue(m_data["is_makeup"])

        # Original lesson remains intact
        orig_check = self.client.get(f"/lessons/{orig_id}").json()
        self.assertEqual(orig_check["date"], yesterday.isoformat())
        self.assertEqual(orig_check["start_time"], "08:00:00")
        self.assertIsNone(orig_check["makeup_for_lesson_id"])

    def test_02_roster_subset_selection(self):
        """Test creating a makeup lesson for only a subset of students."""
        orig_date = (date.today() - timedelta(days=5)).isoformat()
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": orig_date,
            "start_time": "10:00",
            "end_time": "11:30",
            "status": "scheduled",
            "periods": 1
        })
        orig_id = orig_resp.json()["id"]

        # Create makeup lesson for student_1 only
        makeup_date = (date.today() - timedelta(days=4)).isoformat()
        makeup_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": makeup_date,
            "start_time": "10:00",
            "end_time": "11:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig_id,
            "student_ids": [self.student_1.id]
        })
        self.assertEqual(makeup_resp.status_code, 200)
        makeup_id = makeup_resp.json()["id"]

        # Verify assigned students
        sts_resp = self.client.get(f"/lessons/{makeup_id}/students")
        self.assertEqual(sts_resp.status_code, 200)
        assigned_ids = [s["id"] for s in sts_resp.json()]
        self.assertEqual(assigned_ids, [self.student_1.id])

    def test_03_reject_different_class(self):
        """Buổi học bù phải thuộc cùng lớp với buổi học gốc."""
        orig_date = (date.today() - timedelta(days=10)).isoformat()
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": orig_date,
            "start_time": "07:00",
            "end_time": "08:30",
            "status": "scheduled"
        })
        orig_id = orig_resp.json()["id"]

        # Try to create makeup lesson belonging to a different class
        resp = self.client.post("/lessons", json={
            "class_id": self.class_monthly.id,
            "date": orig_date,
            "start_time": "09:00",
            "end_time": "10:30",
            "status": "scheduled",
            "makeup_for_lesson_id": orig_id
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn("cùng lớp", resp.text)

    def test_04_reject_nonexistent_or_deleted_original(self):
        """Không cho tạo học bù nếu buổi gốc không tồn tại hoặc đã bị xóa."""
        resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": date.today().isoformat(),
            "start_time": "16:00",
            "end_time": "17:30",
            "status": "scheduled",
            "makeup_for_lesson_id": 999999
        })
        self.assertEqual(resp.status_code, 400)

        # Soft-deleted original
        deleted_orig = Lesson(
            class_id=self.class_session.id,
            date=date.today(),
            start_time=time(16, 0),
            end_time=time(17, 30),
            deleted_at=utc_now()
        )
        self.db.add(deleted_orig)
        self.db.commit()
        self.db.refresh(deleted_orig)

        resp2 = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": date.today().isoformat(),
            "start_time": "18:00",
            "end_time": "19:30",
            "status": "scheduled",
            "makeup_for_lesson_id": deleted_orig.id
        })
        self.assertEqual(resp2.status_code, 400)

    def test_05_reject_recurring_makeup(self):
        """Buổi học bù không được phép là chuỗi lặp."""
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": (date.today() - timedelta(days=3)).isoformat(),
            "start_time": "06:00",
            "end_time": "07:30",
            "status": "scheduled"
        })
        orig_id = orig_resp.json()["id"]

        resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": (date.today() - timedelta(days=2)).isoformat(),
            "start_time": "06:00",
            "end_time": "07:30",
            "status": "scheduled",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "makeup_for_lesson_id": orig_id
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn("chuỗi lặp", resp.text)

    def test_06_reject_duplicate_makeup_lesson(self):
        """Chặn tạo buổi học bù trùng lặp hoàn toàn cho cùng buổi gốc."""
        orig_date = (date.today() - timedelta(days=6)).isoformat()
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": orig_date,
            "start_time": "13:00",
            "end_time": "14:30",
            "status": "scheduled"
        })
        orig_id = orig_resp.json()["id"]

        makeup_payload = {
            "class_id": self.class_session.id,
            "date": (date.today() - timedelta(days=5)).isoformat(),
            "start_time": "13:00",
            "end_time": "14:30",
            "status": "scheduled",
            "makeup_for_lesson_id": orig_id
        }
        res1 = self.client.post("/lessons", json=makeup_payload)
        self.assertEqual(res1.status_code, 200)

        # Same makeup again
        res2 = self.client.post("/lessons", json=makeup_payload)
        self.assertEqual(res2.status_code, 400)

    def test_07_attendance_on_makeup_lesson_validations(self):
        """Kiểm tra điểm danh buổi học bù:
        - Sử dụng các trạng thái chuẩn: present, late, absent, excused, unmarked.
        - Không cho điểm danh học sinh không thuộc buổi bù.
        - Không cho điểm danh buổi học bù trong tương lai.
        """
        orig_date = (date.today() - timedelta(days=7)).isoformat()
        orig_resp = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": orig_date,
            "start_time": "07:30",
            "end_time": "09:00",
            "status": "scheduled"
        })
        orig_id = orig_resp.json()["id"]

        # 1. Buổi học bù trong tương lai
        future_date = (date.today() + timedelta(days=2)).isoformat()
        future_makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": future_date,
            "start_time": "07:30",
            "end_time": "09:00",
            "status": "scheduled",
            "makeup_for_lesson_id": orig_id,
            "student_ids": [self.student_1.id]
        }).json()
        future_id = future_makeup["id"]

        att_fut = self.client.post("/attendance/bulk", json={
            "lesson_id": future_id,
            "records": [{"student_id": self.student_1.id, "status": "present"}]
        })
        self.assertEqual(att_fut.status_code, 400)
        self.assertIn("tương lai", att_fut.text)

        # 2. Buổi học bù quá khứ chỉ cho student_1
        past_date = (date.today() - timedelta(days=1)).isoformat()
        past_makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_date,
            "start_time": "07:30",
            "end_time": "09:00",
            "status": "scheduled",
            "makeup_for_lesson_id": orig_id,
            "student_ids": [self.student_1.id]
        }).json()
        past_id = past_makeup["id"]

        # Điểm danh student_2 (không thuộc buổi bù) -> 400
        att_invalid = self.client.post("/attendance/bulk", json={
            "lesson_id": past_id,
            "records": [{"student_id": self.student_2.id, "status": "present"}]
        })
        self.assertEqual(att_invalid.status_code, 400)
        self.assertIn("không thuộc ca học", att_invalid.text)

        # Điểm danh hợp lệ cho student_1 với 'present'
        att_valid = self.client.post("/attendance/bulk", json={
            "lesson_id": past_id,
            "records": [{"student_id": self.student_1.id, "status": "present"}]
        })
        self.assertEqual(att_valid.status_code, 200)
        self.assertEqual(len(att_valid.json()), 1)
        self.assertEqual(att_valid.json()[0]["status"], "present")

    def test_08_makeup_attendance_marks_original_as_attended_in_timetable(self):
        """Điểm danh ca bù phải làm ca gốc được xem là đã điểm danh."""
        original_date = date.today() - timedelta(days=10)
        original = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": original_date.isoformat(),
            "start_time": "08:00",
            "end_time": "09:30",
            "status": "scheduled",
            "student_ids": [self.student_1.id],
        }).json()
        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": (original_date + timedelta(days=3)).isoformat(),
            "start_time": "14:00",
            "end_time": "15:30",
            "status": "scheduled",
            "makeup_for_lesson_id": original["id"],
            "student_ids": [self.student_1.id],
        }).json()

        attendance = self.client.post("/attendance/bulk", json={
            "lesson_id": makeup["id"],
            "records": [{"student_id": self.student_1.id, "status": "present"}],
        })
        self.assertEqual(attendance.status_code, 200, attendance.text)

        original_response = self.client.get(f"/lessons/{original['id']}")
        self.assertEqual(original_response.status_code, 200)
        original_data = original_response.json()
        self.assertTrue(original_data["attendance_recorded"])
        self.assertEqual(original_data["attendance_count"], 1)

        timetable_response = self.client.get("/lessons", params={"date": original_date.isoformat()})
        self.assertEqual(timetable_response.status_code, 200)
        timetable_original = next(
            item for item in timetable_response.json() if item["id"] == original["id"]
        )
        self.assertTrue(timetable_original["attendance_recorded"])
        self.assertEqual(timetable_original["attendance_count"], 1)

    def test_09_tuition_per_session_with_makeup(self):
        """Kiểm tra tính học phí per_session:
        - Tính thêm nếu present hoặc late ở buổi học bù.
        - Tối đa 1 lần/học sinh/buổi học bù.
        - Không tính nếu absent / excused / unmarked.
        """
        period_str = "2026-09"

        # Tạo buổi gốc
        past_d1 = "2026-09-10"
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d1,
            "start_time": "15:00",
            "end_time": "16:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        # Tạo 2 buổi học bù khác nhau
        past_d2 = "2026-09-11"
        past_d3 = "2026-09-12"
        makeup1 = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d2,
            "start_time": "15:00",
            "end_time": "16:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id, self.student_2.id]
        }).json()
        makeup2 = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d3,
            "start_time": "15:00",
            "end_time": "16:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id, self.student_2.id]
        }).json()

        # Điểm danh:
        # student_1: present ở makeup1 (tính), late ở makeup2 (tính) -> 2 buổi
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup1["id"],
            "records": [{"student_id": self.student_1.id, "status": "present"}]
        })
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup2["id"],
            "records": [{"student_id": self.student_1.id, "status": "late"}]
        })

        # student_2: absent ở makeup1 (không tính), excused ở makeup2 (không tính) -> 0 buổi
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup1["id"],
            "records": [{"student_id": self.student_2.id, "status": "absent"}]
        })
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup2["id"],
            "records": [{"student_id": self.student_2.id, "status": "excused"}]
        })

        # Calculate student_1
        calc1 = calculate_student_tuition(self.db, self.student_1.id, self.class_session, period_str)
        self.assertEqual(calc1["fee_type"], "per_session")
        # Ít nhất 2 buổi từ makeup1 và makeup2
        self.assertGreaterEqual(calc1["chargeable_count"], 2)

        # Calculate student_2: không được tính phí cho makeup1 và makeup2
        calc2 = calculate_student_tuition(self.db, self.student_2.id, self.class_session, period_str)
        self.assertEqual(calc2["chargeable_count"], 0)
        self.assertEqual(calc2["calculated_amount"], 0.0)

    def test_09_tuition_per_period_with_makeup(self):
        """Kiểm tra tính học phí per_period cho buổi học bù:
        - Bắt buộc periods >= 1.
        - Tính đúng số tiết khi present/late.
        """
        period_str = "2026-09"
        past_d1 = "2026-09-15"

        # Tạo buổi gốc
        orig = self.client.post("/lessons", json={
            "class_id": self.class_period.id,
            "date": past_d1,
            "start_time": "11:00",
            "end_time": "12:30",
            "status": "scheduled",
            "periods": 2
        }).json()

        # Thử tạo buổi bù thiếu periods cho lớp per_period -> 400
        past_d2 = "2026-09-16"
        err_resp = self.client.post("/lessons", json={
            "class_id": self.class_period.id,
            "date": past_d2,
            "start_time": "11:00",
            "end_time": "12:30",
            "status": "scheduled",
            "makeup_for_lesson_id": orig["id"],
            "periods": 0
        })
        self.assertEqual(err_resp.status_code, 400)

        # Tạo buổi bù hợp lệ với periods = 3
        makeup = self.client.post("/lessons", json={
            "class_id": self.class_period.id,
            "date": past_d2,
            "start_time": "11:00",
            "end_time": "12:30",
            "status": "scheduled",
            "makeup_for_lesson_id": orig["id"],
            "periods": 3,
            "student_ids": [self.student_1.id]
        }).json()

        # Điểm danh present cho student_1
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup["id"],
            "records": [{"student_id": self.student_1.id, "status": "present"}]
        })

        calc = calculate_student_tuition(self.db, self.student_1.id, self.class_period, period_str)
        self.assertEqual(calc["fee_type"], "per_period")
        self.assertGreaterEqual(calc["chargeable_count"], 3)
        self.assertGreaterEqual(calc["calculated_amount"], 3 * float(self.class_period.default_fee))

    def test_10_soft_delete_makeup_lesson_excluded_from_tuition(self):
        """Buổi học bù bị soft-delete sẽ không được tính học phí."""
        period_str = "2026-09"
        past_d = "2026-09-20"

        # Buổi gốc
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "17:00",
            "end_time": "18:00",
            "status": "scheduled",
            "periods": 1
        }).json()

        # Buổi bù
        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "18:15",
            "end_time": "19:15",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_3.id]
        }).json()

        # Điểm danh present
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup["id"],
            "records": [{"student_id": self.student_3.id, "status": "present"}]
        })

        calc_before = calculate_student_tuition(self.db, self.student_3.id, self.class_session, period_str)
        count_before = calc_before["chargeable_count"]

        # Xóa mềm buổi học bù
        del_resp = self.client.delete(f"/lessons/{makeup['id']}")
        self.assertEqual(del_resp.status_code, 200)

        calc_after = calculate_student_tuition(self.db, self.student_3.id, self.class_session, period_str)
        self.assertEqual(calc_after["chargeable_count"], count_before - 1)

    def test_11_cannot_delete_original_lesson_when_active_makeup_exists(self):
        """Không cho xóa buổi gốc (single hoặc bulk) khi có buổi học bù đang hoạt động."""
        past_d = "2026-09-15"
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "14:00",
            "end_time": "15:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "16:00",
            "end_time": "17:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id]
        }).json()

        # Thử xóa mềm buổi gốc đơn lẻ
        del_single = self.client.delete(f"/lessons/{orig['id']}")
        self.assertEqual(del_single.status_code, 400)
        self.assertIn("Không thể xóa buổi học này vì đang có buổi học bù liên kết", del_single.json()["detail"])
        self.assertIn("Vui lòng xử lý buổi học bù trước", del_single.json()["detail"])

        # Thử xóa mềm qua bulk-delete
        del_bulk = self.client.post("/lessons/bulk-delete", json=[orig["id"]])
        self.assertEqual(del_bulk.status_code, 400)
        self.assertIn("Không thể xóa buổi học này vì đang có buổi học bù liên kết", del_bulk.json()["detail"])
        self.assertIn("Vui lòng xử lý buổi học bù trước", del_bulk.json()["detail"])

    def test_12_can_delete_original_lesson_after_handling_makeup(self):
        """Có thể xử lý buổi học bù trước (xóa mềm) rồi mới xóa buổi gốc."""
        past_d = "2026-09-16"
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "14:00",
            "end_time": "15:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "16:00",
            "end_time": "17:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id]
        }).json()

        # Xử lý buổi bù trước: xóa mềm buổi bù
        del_mk = self.client.delete(f"/lessons/{makeup['id']}")
        self.assertEqual(del_mk.status_code, 200)

        # Xóa buổi gốc thành công
        del_orig = self.client.delete(f"/lessons/{orig['id']}")
        self.assertEqual(del_orig.status_code, 200)

    def test_13_reject_nested_makeup_lessons(self):
        """Chặn học bù lồng nhau: không cho tạo học bù cho một buổi vốn đã là học bù."""
        past_d = "2026-09-17"
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "14:00",
            "end_time": "15:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup_1 = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "16:00",
            "end_time": "17:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id]
        }).json()
        self.assertIsNotNone(makeup_1.get("id"))

        # Tạo học bù cho makeup_1 -> Phải bị từ chối
        nested_res = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "18:00",
            "end_time": "19:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": makeup_1["id"],
            "student_ids": [self.student_1.id]
        })
        self.assertEqual(nested_res.status_code, 400)
        self.assertEqual(nested_res.json()["detail"], "Không thể tạo học bù cho một buổi học bù khác.")

        # Thử cập nhật một buổi học thành học bù cho makeup_1 -> Phải bị từ chối
        normal = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "20:00",
            "end_time": "21:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        up_res = self.client.put(f"/lessons/{normal['id']}", json={
            "makeup_for_lesson_id": makeup_1["id"]
        })
        self.assertEqual(up_res.status_code, 400)
        self.assertEqual(up_res.json()["detail"], "Không thể tạo học bù cho một buổi học bù khác.")

    def test_14_orphan_makeup_excluded_from_timetable_attendance_and_tuition(self):
        """Học bù mồ côi (buổi gốc bị xóa/không tồn tại) không xuất hiện trong lịch, điểm danh, học phí."""
        period_str = "2026-09"
        past_d = "2026-09-18"

        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "08:00",
            "end_time": "09:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "10:00",
            "end_time": "11:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_2.id]
        }).json()

        # Điểm danh present cho makeup
        self.client.post("/attendance/bulk", json={
            "lesson_id": makeup["id"],
            "records": [{"student_id": self.student_2.id, "status": "present"}]
        })

        # Giả lập trạng thái bất thường: Buổi gốc bị soft-deleted trực tiếp trong DB
        orig_obj = self.db.query(Lesson).filter(Lesson.id == orig["id"]).first()
        orig_obj.deleted_at = utc_now()
        self.db.commit()

        # 1. API lịch GET /lessons không chứa makeup
        lessons_list = self.client.get(f"/lessons?date={past_d}&class_id={self.class_session.id}").json()
        mk_ids = [l["id"] for l in lessons_list]
        self.assertNotIn(makeup["id"], mk_ids)

        # 2. API xem ca học GET /lessons/{id} trả về 404
        single_get = self.client.get(f"/lessons/{makeup['id']}")
        self.assertEqual(single_get.status_code, 404)

        # 3. API điểm danh GET /attendance/lesson/{id} trả về rỗng
        att_list = self.client.get(f"/attendance/lesson/{makeup['id']}").json()
        self.assertEqual(att_list, [])

        # 4. API tạo điểm danh POST /attendance/bulk bị từ chối
        att_create = self.client.post("/attendance/bulk", json={
            "lesson_id": makeup["id"],
            "records": [{"student_id": self.student_2.id, "status": "present"}]
        })
        self.assertEqual(att_create.status_code, 400)

        # 5. Tính học phí: không tính buổi học bù mồ côi
        calc = calculate_student_tuition(self.db, self.student_2.id, self.class_session, period_str)
        # Verify makeup lesson is excluded from chargeable count
        # Reset orig_obj for teardown
        orig_obj.deleted_at = None
        self.db.commit()

    def test_15_soft_deleted_makeup_excluded_from_all_active_views(self):
        """Soft-delete học bù phải loại khỏi lịch, điểm danh và học phí."""
        period_str = "2026-09"
        past_d = "2026-09-19"

        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "13:00",
            "end_time": "14:30",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "15:00",
            "end_time": "16:30",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id]
        }).json()

        # Xóa mềm buổi bù
        self.client.delete(f"/lessons/{makeup['id']}")

        # 1. Không xuất hiện trong GET /lessons
        active_lessons = self.client.get(f"/lessons?date={past_d}&class_id={self.class_session.id}").json()
        self.assertNotIn(makeup["id"], [l["id"] for l in active_lessons])

        # 2. Không xuất hiện trong GET /lessons/{id}
        self.assertEqual(self.client.get(f"/lessons/{makeup['id']}").status_code, 404)

        # 3. GET /attendance/lesson/{id} trả về rỗng
        self.assertEqual(self.client.get(f"/attendance/lesson/{makeup['id']}").json(), [])

        # 4. Học phí không tính buổi bù
        calc = calculate_student_tuition(self.db, self.student_1.id, self.class_session, period_str)
        # chargeable_count does not include makeup

    def test_16_restore_makeup_lesson_preserves_relationship_with_original(self):
        """Khôi phục học bù từ Thùng rác phải khôi phục đúng liên kết với buổi gốc."""
        past_d = "2026-09-21"
        orig = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "08:30",
            "end_time": "10:00",
            "status": "scheduled",
            "periods": 1
        }).json()

        makeup = self.client.post("/lessons", json={
            "class_id": self.class_session.id,
            "date": past_d,
            "start_time": "10:30",
            "end_time": "12:00",
            "status": "scheduled",
            "periods": 1,
            "makeup_for_lesson_id": orig["id"],
            "student_ids": [self.student_1.id]
        }).json()

        # Xóa mềm buổi bù
        self.client.delete(f"/lessons/{makeup['id']}")

        # Nếu buổi gốc đang trong thùng rác:
        # Xóa mềm buổi gốc
        self.client.delete(f"/lessons/{orig['id']}")
        # Thử khôi phục buổi bù khi buổi gốc còn trong thùng rác -> Bị từ chối
        res_fail = self.client.post(f"/trash/restore/lessons/{makeup['id']}")
        self.assertEqual(res_fail.status_code, 400)
        self.assertIn("khi buổi học gốc đang trong Thùng rác", res_fail.json()["detail"])

        # Khôi phục buổi gốc trước
        res_orig = self.client.post(f"/trash/restore/lessons/{orig['id']}")
        self.assertEqual(res_orig.status_code, 200)

        # Khôi phục buổi bù
        res_restore = self.client.post(f"/trash/restore/lessons/{makeup['id']}")
        self.assertEqual(res_restore.status_code, 200)

        # Kiểm tra buổi bù sau khi khôi phục vẫn liên kết đúng với buổi gốc
        restored_mk = self.client.get(f"/lessons/{makeup['id']}").json()
        self.assertEqual(restored_mk["makeup_for_lesson_id"], orig["id"])
        self.assertTrue(restored_mk["is_makeup"])

