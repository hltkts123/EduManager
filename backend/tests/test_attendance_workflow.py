import unittest
from datetime import date, datetime, timedelta, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from tests.helpers import get_auth_headers

class TestAttendanceWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Create Active Class
        cls.active_class = Class_(
            code="P835_CLS_ACT",
            name="Class P8-35 Active",
            default_fee=1000000
        )
        # Create Soft-deleted Class
        cls.deleted_class = Class_(
            code="P835_CLS_DEL",
            name="Class P8-35 Deleted",
            default_fee=1000000,
            deleted_at=datetime(2026, 9, 1, 0, 0, 0)
        )
        cls.db.add_all([cls.active_class, cls.deleted_class])
        cls.db.commit()
        cls.db.refresh(cls.active_class)
        cls.db.refresh(cls.deleted_class)

        # Create Students
        cls.student_1 = Student(code="P835_STU1", full_name="Student One", status="active")
        cls.student_2 = Student(code="P835_STU2", full_name="Student Two", status="active")
        cls.student_3 = Student(code="P835_STU3", full_name="Student Three", status="active")
        cls.student_4 = Student(code="P835_STU4", full_name="Student Four", status="active")
        cls.student_deleted = Student(
            code="P835_STU_DEL",
            full_name="Student Deleted",
            status="active",
            deleted_at=datetime(2026, 9, 1, 0, 0, 0)
        )
        cls.student_outsider = Student(code="P835_STU_OUT", full_name="Student Outsider", status="active")

        cls.db.add_all([
            cls.student_1, cls.student_2, cls.student_3, cls.student_4,
            cls.student_deleted, cls.student_outsider
        ])
        cls.db.commit()
        for s in [cls.student_1, cls.student_2, cls.student_3, cls.student_4, cls.student_deleted, cls.student_outsider]:
            cls.db.refresh(s)

        # Enroll student_1, 2, 3, 4, deleted into active_class
        for s in [cls.student_1, cls.student_2, cls.student_3, cls.student_4, cls.student_deleted]:
            cls.db.add(StudentClass(student_id=s.id, class_id=cls.active_class.id, status="active"))
        cls.db.commit()

        # Lessons:
        # 1. Valid lesson today
        cls.lesson_today = Lesson(
            class_id=cls.active_class.id,
            date=date.today(),
            start_time=time(8, 0),
            end_time=time(9, 30),
            status="scheduled",
            notes="Lesson Today"
        )
        # 2. Future lesson
        cls.lesson_future = Lesson(
            class_id=cls.active_class.id,
            date=date.today() + timedelta(days=2),
            start_time=time(10, 0),
            end_time=time(11, 30),
            status="scheduled",
            notes="Lesson Future"
        )
        # 3. Cancelled lesson
        cls.lesson_cancelled = Lesson(
            class_id=cls.active_class.id,
            date=date.today(),
            start_time=time(14, 0),
            end_time=time(15, 30),
            status="cancelled",
            notes="Lesson Cancelled"
        )
        # 4. Lesson in soft-deleted class
        cls.lesson_deleted_class = Lesson(
            class_id=cls.deleted_class.id,
            date=date.today(),
            start_time=time(16, 0),
            end_time=time(17, 30),
            status="scheduled",
            notes="Lesson Deleted Class"
        )
        # 5. Second active lesson today (for testing multiple lessons & sorting)
        cls.lesson_today_session2 = Lesson(
            class_id=cls.active_class.id,
            date=date.today(),
            start_time=time(19, 0),
            end_time=time(20, 30),
            status="scheduled",
            notes="Lesson Today Session 2"
        )
        # 6. Soft-deleted lesson today (must not appear in date filter)
        cls.lesson_today_deleted = Lesson(
            class_id=cls.active_class.id,
            date=date.today(),
            start_time=time(11, 0),
            end_time=time(12, 30),
            status="scheduled",
            notes="Lesson Today Deleted",
            deleted_at=datetime(2026, 9, 20, 0, 0, 0)
        )
        cls.db.add_all([
            cls.lesson_today, cls.lesson_future,
            cls.lesson_cancelled, cls.lesson_deleted_class,
            cls.lesson_today_session2, cls.lesson_today_deleted
        ])
        cls.db.commit()
        for l in [
            cls.lesson_today, cls.lesson_future, cls.lesson_cancelled,
            cls.lesson_deleted_class, cls.lesson_today_session2, cls.lesson_today_deleted
        ]:
            cls.db.refresh(l)

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            db.query(Attendance).filter(
                Attendance.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("P835_%"))
                )
            ).delete(synchronize_session=False)

            db.query(StudentClass).filter(
                StudentClass.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("P835_%"))
                )
            ).delete(synchronize_session=False)

            db.query(Lesson).filter(
                Lesson.class_id.in_([cls.active_class.id, cls.deleted_class.id])
            ).delete(synchronize_session=False)

            db.query(Class_).filter(
                Class_.id.in_([cls.active_class.id, cls.deleted_class.id])
            ).delete(synchronize_session=False)

            db.query(Student).filter(Student.code.like("P835_%")).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_valid_attendance_all_statuses(self):
        """Attendance submission handles present, late, absent, excused properly."""
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present", "notes": "On time"},
                {"student_id": self.student_2.id, "status": "late", "notes": "Late 10 mins"},
                {"student_id": self.student_3.id, "status": "absent", "notes": "No reason"},
                {"student_id": self.student_4.id, "status": "excused", "notes": "Family trip"},
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data), 4)

        status_by_stu = {item["student_id"]: item["status"] for item in data}
        self.assertEqual(status_by_stu[self.student_1.id], "present")
        self.assertEqual(status_by_stu[self.student_2.id], "late")
        self.assertEqual(status_by_stu[self.student_3.id], "absent")
        self.assertEqual(status_by_stu[self.student_4.id], "excused")

    def test_02_update_saved_attendance_no_duplicate(self):
        """Updating existing attendance modifies status and notes without creating duplicates."""
        # Update student_1 from present to late
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_1.id, "status": "late", "notes": "Updated note: traffic jam"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)

        # Check in DB that student_1 still has only 1 attendance record for this lesson
        records = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_1.id
        ).all()
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].status, "late")
        self.assertEqual(records[0].notes, "Updated note: traffic jam")

    def test_03_deduplication_in_single_payload(self):
        """Sending duplicate student_id in a single payload should be deduplicated safely."""
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_2.id, "status": "absent", "notes": "First entry"},
                {"student_id": self.student_2.id, "status": "present", "notes": "Final correction"},
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["status"], "present")
        self.assertEqual(data[0]["notes"], "Final correction")

    def test_04_unmark_removes_attendance_record(self):
        """Unmarking a student (status='unmarked') deletes the attendance record."""
        # student_3 currently has absent record
        records_before = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_3.id
        ).all()
        self.assertEqual(len(records_before), 1)

        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_3.id, "status": "unmarked"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)

        # Check DB: record must be deleted
        records_after = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_3.id
        ).all()
        self.assertEqual(len(records_after), 0)

    def test_05_reject_future_lesson(self):
        """Attendance submission for future lesson must return 400 Bad Request."""
        payload = {
            "lesson_id": self.lesson_future.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertIn("tương lai", res.json()["detail"].lower())

    def test_06_reject_cancelled_lesson(self):
        """Attendance submission for cancelled lesson must return 400 Bad Request."""
        payload = {
            "lesson_id": self.lesson_cancelled.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertIn("hủy", res.json()["detail"].lower())

    def test_07_reject_soft_deleted_class(self):
        """Attendance submission for lesson of a soft-deleted class must return 400 Bad Request."""
        payload = {
            "lesson_id": self.lesson_deleted_class.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertIn("xóa", res.json()["detail"].lower())

    def test_08_reject_soft_deleted_student(self):
        """Attendance submission for a soft-deleted student must return 400 Bad Request."""
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_deleted.id, "status": "present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertIn("xóa", res.json()["detail"].lower())

    def test_09_reject_outsider_student(self):
        """Attendance submission for a student not in the class/lesson must return 400 Bad Request."""
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_outsider.id, "status": "present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertIn("không thuộc", res.json()["detail"].lower())

    def test_10_get_lesson_attendance_excludes_soft_deleted_records(self):
        """GET /attendance/lesson/{id} excludes attendance records with deleted_at IS NOT NULL."""
        # Ensure student_4 has NO active attendance record first
        self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_4.id
        ).delete()
        self.db.commit()

        # Create an explicit soft-deleted attendance record for student_4
        att_soft_deleted = Attendance(
            lesson_id=self.lesson_today.id,
            student_id=self.student_4.id,
            status="absent",
            notes="Soft deleted attendance",
            deleted_at=datetime(2026, 9, 15, 10, 0, 0)
        )
        self.db.add(att_soft_deleted)
        self.db.commit()

        # Query GET /attendance/lesson/{id}
        res = self.client.get(f"/attendance/lesson/{self.lesson_today.id}")
        self.assertEqual(res.status_code, 200)
        data = res.json()

        # Verify student_4 is NOT returned with the soft-deleted record
        stu4_records = [r for r in data if r["student_id"] == self.student_4.id]
        self.assertEqual(len(stu4_records), 0)

        # Cleanup soft-deleted record
        self.db.delete(att_soft_deleted)
        self.db.commit()

    def test_11_get_lesson_attendance_excludes_trashed_student(self):
        """GET /attendance/lesson/{id} excludes attendance records of trashed students."""
        # Insert an attendance record for student_deleted (who has deleted_at set)
        att_trashed_stu = Attendance(
            lesson_id=self.lesson_today.id,
            student_id=self.student_deleted.id,
            status="present",
            notes="Should not appear",
            deleted_at=None
        )
        self.db.add(att_trashed_stu)
        self.db.commit()

        res = self.client.get(f"/attendance/lesson/{self.lesson_today.id}")
        self.assertEqual(res.status_code, 200)
        data = res.json()

        # Verify trashed student does not appear in active lesson attendance
        trashed_in_resp = [r for r in data if r["student_id"] == self.student_deleted.id]
        self.assertEqual(len(trashed_in_resp), 0)

        # Cleanup
        self.db.delete(att_trashed_stu)
        self.db.commit()

    def test_12_save_attendance_does_not_update_soft_deleted_record(self):
        """When an active record exists, saving attendance updates the active record without touching soft-deleted records."""
        # Create a soft-deleted record for student_1
        old_soft_deleted = Attendance(
            lesson_id=self.lesson_today.id,
            student_id=self.student_1.id,
            status="absent",
            notes="Old historical soft-deleted record",
            deleted_at=datetime(2026, 9, 10, 8, 0, 0)
        )
        self.db.add(old_soft_deleted)
        self.db.commit()
        self.db.refresh(old_soft_deleted)

        # Now update active attendance for student_1 to "present"
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present", "notes": "Active present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)

        # Check in DB:
        # 1. Active record is updated
        active_rec = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_1.id,
            Attendance.deleted_at.is_(None)
        ).first()
        self.assertIsNotNone(active_rec)
        self.assertEqual(active_rec.status, "present")
        self.assertEqual(active_rec.notes, "Active present")

        # 2. Soft-deleted record remains untouched
        self.db.refresh(old_soft_deleted)
        self.assertIsNotNone(old_soft_deleted.deleted_at)
        self.assertEqual(old_soft_deleted.status, "absent")
        self.assertEqual(old_soft_deleted.notes, "Old historical soft-deleted record")

        # Cleanup soft-deleted
        self.db.delete(old_soft_deleted)
        self.db.commit()

    def test_13_restore_soft_deleted_attendance_without_duplicates(self):
        """When only a soft-deleted attendance record exists, submitting attendance restores it as active without duplicates."""
        # Ensure student_4 has NO active attendance record
        self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_4.id
        ).delete()
        self.db.commit()

        # Create one soft-deleted record for student_4
        soft_del = Attendance(
            lesson_id=self.lesson_today.id,
            student_id=self.student_4.id,
            status="absent",
            notes="Trashed attendance",
            deleted_at=datetime(2026, 9, 12, 9, 0, 0)
        )
        self.db.add(soft_del)
        self.db.commit()

        # Submit bulk attendance marking student_4 as "present"
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_4.id, "status": "present", "notes": "Restored to present"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)

        # Verify only 1 record exists for student_4 in this lesson, and it is active
        all_records = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_4.id
        ).all()
        self.assertEqual(len(all_records), 1)
        self.assertIsNone(all_records[0].deleted_at)
        self.assertEqual(all_records[0].status, "present")
        self.assertEqual(all_records[0].notes, "Restored to present")

    def test_14_unmark_only_removes_active_attendance(self):
        """Submitting 'unmarked' only deletes the active attendance record, leaving soft-deleted intact."""
        # Create a soft-deleted record for student_2
        soft_del_s2 = Attendance(
            lesson_id=self.lesson_today.id,
            student_id=self.student_2.id,
            status="absent",
            notes="Historical soft-deleted s2",
            deleted_at=datetime(2026, 9, 1, 0, 0, 0)
        )
        self.db.add(soft_del_s2)
        self.db.commit()

        # Unmark student_2
        payload = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_2.id, "status": "unmarked"}
            ]
        }
        res = self.client.post("/attendance/bulk", json=payload)
        self.assertEqual(res.status_code, 200)

        # Active record must be gone
        active_rec = self.db.query(Attendance).filter(
            Attendance.lesson_id == self.lesson_today.id,
            Attendance.student_id == self.student_2.id,
            Attendance.deleted_at.is_(None)
        ).first()
        self.assertIsNone(active_rec)

        # Soft-deleted record must still exist
        self.db.refresh(soft_del_s2)
        self.assertIsNotNone(soft_del_s2.deleted_at)

        # Cleanup
        self.db.delete(soft_del_s2)
        self.db.commit()

    def test_15_filter_lessons_by_date_order_and_exclusions(self):
        """GET /lessons/?date=YYYY-MM-DD returns all active lessons for the date, sorted by start_time, excluding soft-deleted."""
        today_iso = date.today().isoformat()
        res = self.client.get(f"/lessons/?date={today_iso}")
        self.assertEqual(res.status_code, 200)
        data = res.json()

        # Check lessons belong to today
        today_ids = [l["id"] for l in data]
        self.assertIn(self.lesson_today.id, today_ids)
        self.assertIn(self.lesson_today_session2.id, today_ids)
        self.assertIn(self.lesson_cancelled.id, today_ids)

        # Soft-deleted lesson must NOT appear
        self.assertNotIn(self.lesson_today_deleted.id, today_ids)

        # Lesson of soft-deleted class must NOT appear
        self.assertNotIn(self.lesson_deleted_class.id, today_ids)

        # Future lesson must NOT appear
        self.assertNotIn(self.lesson_future.id, today_ids)

        # Lessons must be sorted by start_time ascending
        start_times = [l["start_time"] for l in data]
        self.assertEqual(start_times, sorted(start_times))

    def test_16_filter_lessons_by_date_no_lessons_returns_empty(self):
        """GET /lessons/?date=YYYY-MM-DD returns empty list when no lessons exist on that date."""
        res = self.client.get("/lessons/?date=2020-01-01")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data, [])

    def test_17_attendance_isolation_between_two_lessons_on_same_date(self):
        """Taking attendance for lesson 1 then lesson 2 keeps records completely isolated without mixing."""
        # 1. Lesson 1: Student 1 is present
        payload1 = {
            "lesson_id": self.lesson_today.id,
            "records": [
                {"student_id": self.student_1.id, "status": "present", "notes": "Present in session 1"}
            ]
        }
        res1 = self.client.post("/attendance/bulk", json=payload1)
        self.assertEqual(res1.status_code, 200)

        # 2. Lesson 2: Student 1 is absent
        payload2 = {
            "lesson_id": self.lesson_today_session2.id,
            "records": [
                {"student_id": self.student_1.id, "status": "absent", "notes": "Absent in session 2"}
            ]
        }
        res2 = self.client.post("/attendance/bulk", json=payload2)
        self.assertEqual(res2.status_code, 200)

        # 3. Query Lesson 1 attendance -> Student 1 must be present with session 1 note
        get1 = self.client.get(f"/attendance/lesson/{self.lesson_today.id}")
        self.assertEqual(get1.status_code, 200)
        data1 = get1.json()
        s1_in_l1 = next(r for r in data1 if r["student_id"] == self.student_1.id)
        self.assertEqual(s1_in_l1["status"], "present")
        self.assertEqual(s1_in_l1["notes"], "Present in session 1")

        # 4. Query Lesson 2 attendance -> Student 1 must be absent with session 2 note
        get2 = self.client.get(f"/attendance/lesson/{self.lesson_today_session2.id}")
        self.assertEqual(get2.status_code, 200)
        data2 = get2.json()
        s1_in_l2 = next(r for r in data2 if r["student_id"] == self.student_1.id)
        self.assertEqual(s1_in_l2["status"], "absent")
        self.assertEqual(s1_in_l2["notes"], "Absent in session 2")


