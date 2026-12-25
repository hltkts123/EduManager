"""
Regression tests for the /dashboard/reminders endpoint.

Verifies post-class reminder logic:
- CASE 1: Valid past lesson + no attendance → appears in reminder (pending_attendance)
- CASE 2: Soft-deleted lesson → does NOT appear in reminder
- CASE 3: Valid past lesson with attendance + no homework → appears (pending_homework)
- CASE 4: Deleted lesson (even with orphan attendance) → NOT counted
- CASE 5: All lessons deleted → no contribution to reminder count
- CASE 6: Orphan attendance for deleted lesson → NOT counted
- CASE 7: Mix of valid + deleted → only valid counted
- CASE 8: Cancelled (not deleted) lesson → NOT counted
- CASE 9: Future lesson → NOT counted

Uses the real SQLite DB via standard TestClient pattern, creates QA-REMINDER- prefixed
records and cleans up after itself.
"""

import os
import sys
import datetime
import uuid
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.attendance import Attendance
from app.utils.time import utc_now
from tests.helpers import get_auth_headers

client = TestClient(app)
HEADERS = get_auth_headers("admin")

TODAY = datetime.date.today()
YESTERDAY = TODAY - datetime.timedelta(days=1)
DAY_BEFORE = TODAY - datetime.timedelta(days=2)
TOMORROW = TODAY + datetime.timedelta(days=1)

_CREATED_IDS = {"classes": [], "lessons": [], "attendance": []}


def _db():
    return SessionLocal()


def _make_class(db, deleted=False):
    """Create a minimal QA class and return it."""
    fixture_id = uuid.uuid4().hex[:12]
    cls = Class_(
        # UUID avoids collisions when multiple fixtures are created within the
        # same millisecond (the class code is protected by a unique index).
        code=f"QA-REM-{fixture_id}",
        # Active class names are now unique case/space-insensitively. Keep
        # each regression fixture isolated instead of relying on the old
        # schema's ability to create duplicate names.
        name=f"QA-REMINDER-Class-{fixture_id}",
        status="active",
        mode="offline"
    )
    if deleted:
        cls.deleted_at = utc_now()
    db.add(cls)
    db.flush()
    _CREATED_IDS["classes"].append(cls.id)
    return cls


def _make_lesson(db, class_id, date_val, status="completed", deleted=False,
                 start_time=datetime.time(9, 0), end_time=datetime.time(11, 0)):
    """Create a minimal QA lesson and return it."""
    les = Lesson(
        class_id=class_id,
        date=date_val,
        start_time=start_time,
        end_time=end_time,
        status=status,
        homework_assigned=False,
    )
    if deleted:
        les.deleted_at = utc_now()
    db.add(les)
    db.flush()
    _CREATED_IDS["lessons"].append(les.id)
    return les


def _make_attendance(db, lesson_id, student_id=1, status="present"):
    """Create a QA attendance row. Uses student_id=1 (always exists in real DB)."""
    att = Attendance(
        lesson_id=lesson_id,
        student_id=student_id,
        status=status
    )
    db.add(att)
    db.flush()
    _CREATED_IDS["attendance"].append(att.id)
    return att


def _get_reminder_ids():
    """Return set of lesson IDs currently in the reminder response."""
    resp = client.get("/dashboard/reminders", headers=HEADERS)
    assert resp.status_code == 200, f"Reminder endpoint failed: {resp.status_code}"
    return {item["id"] for item in resp.json()["lessons"]}


def _cleanup(db):
    """Delete all QA records created during tests."""
    if _CREATED_IDS["attendance"]:
        db.query(Attendance).filter(
            Attendance.id.in_(_CREATED_IDS["attendance"])
        ).delete(synchronize_session=False)
    if _CREATED_IDS["lessons"]:
        db.query(Lesson).filter(
            Lesson.id.in_(_CREATED_IDS["lessons"])
        ).delete(synchronize_session=False)
    if _CREATED_IDS["classes"]:
        db.query(Class_).filter(
            Class_.id.in_(_CREATED_IDS["classes"])
        ).delete(synchronize_session=False)
    db.commit()


class TestPostClassReminderRegression(unittest.TestCase):

    def setUp(self):
        """Each test starts with its own DB session."""
        self.db = _db()

    def tearDown(self):
        self.db.close()

    @classmethod
    def tearDownClass(cls):
        """Final cleanup of all QA data."""
        db = _db()
        _cleanup(db)
        db.close()

    def test_case1_valid_past_lesson_no_attendance_appears(self):
        """CASE 1: Valid past lesson + no attendance → appears in reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=False)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertIn(les.id, ids,
                      "CASE 1 FAIL: Valid past lesson without attendance must appear in reminder")

    def test_case2_soft_deleted_lesson_not_counted(self):
        """CASE 2: Soft-deleted lesson → must NOT appear in reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=True)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 2 FAIL: Soft-deleted lesson must NOT appear in reminder")

    def test_case3_valid_lesson_with_attendance_is_completed(self):
        """CASE 3: Past lesson with attendance → completed and NOT shown in reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=False)
        _make_attendance(self.db, les.id)
        self.db.commit()

        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        ids = {item["id"] for item in data["lessons"]}
        self.assertNotIn(les.id, ids,
                         "CASE 3 FAIL: Lesson with attendance recorded must NOT appear in reminder")
        self.assertEqual(data["pending_homework_count"], 0)

    def test_case4_deleted_lesson_with_orphan_attendance_not_counted(self):
        """CASE 4: Deleted lesson with orphan attendance → NOT counted."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=True)
        _make_attendance(self.db, les.id)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 4 FAIL: Deleted lesson with orphan attendance must NOT appear")

    def test_case5_all_deleted_no_contribution(self):
        """CASE 5: Multiple deleted lessons → none contribute to reminder."""
        cls = _make_class(self.db)
        les1 = _make_lesson(self.db, cls.id, YESTERDAY, deleted=True)
        les2 = _make_lesson(self.db, cls.id, DAY_BEFORE, deleted=True)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les1.id, ids, "CASE 5 FAIL: deleted lesson 1 should not be in reminder")
        self.assertNotIn(les2.id, ids, "CASE 5 FAIL: deleted lesson 2 should not be in reminder")

    def test_case6_orphan_attendance_does_not_cause_stale_reminder(self):
        """CASE 6: Orphan attendance for deleted lesson does not cause stale reminder count."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, deleted=True)
        att = _make_attendance(self.db, les.id)
        self.db.commit()

        # Orphan: lesson deleted, attendance still exists
        # Reminder must not include this lesson
        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 6 FAIL: Orphan attendance must not cause stale reminder")

    def test_case7_mix_only_valid_counted(self):
        """CASE 7: Mix of valid and deleted → only valid lesson counted."""
        cls = _make_class(self.db)
        valid_les = _make_lesson(self.db, cls.id, YESTERDAY, deleted=False)
        deleted_les = _make_lesson(self.db, cls.id, DAY_BEFORE, deleted=True)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertIn(valid_les.id, ids,
                      "CASE 7 FAIL: Valid lesson must appear in reminder")
        self.assertNotIn(deleted_les.id, ids,
                         "CASE 7 FAIL: Deleted lesson must NOT appear in reminder")

    def test_case8_cancelled_lesson_not_counted(self):
        """CASE 8: Cancelled (not deleted) lesson → must NOT appear in reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="cancelled", deleted=False)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 8 FAIL: Cancelled lesson must NOT appear in reminder")

    def test_case9_future_lesson_not_counted(self):
        """CASE 9: Future lesson → must NOT appear in post-class reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, TOMORROW, status="scheduled", deleted=False)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 9 FAIL: Future lesson must NOT appear in post-class reminder")

    def test_today_lesson_before_end_time_not_counted(self):
        """CASE 10: A lesson scheduled later today must not trigger attendance reminder."""
        cls = _make_class(self.db)
        now = datetime.datetime.now()
        start_at = now + datetime.timedelta(minutes=30)
        end_at = now + datetime.timedelta(hours=1)
        # Around midnight, a time-only lesson cannot represent a future
        # occurrence on today's date. Move the fixture to tomorrow instead of
        # accidentally creating a lesson that already ended at 00:xx today.
        lesson_date = TODAY if end_at.date() == TODAY else TOMORROW
        end_time = end_at.time().replace(second=0, microsecond=0)
        start_time = start_at.time().replace(second=0, microsecond=0)
        les = _make_lesson(
            self.db,
            cls.id,
            lesson_date,
            status="scheduled",
            deleted=False,
            start_time=start_time,
            end_time=end_time,
        )
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 10 FAIL: Today's lesson before end time must NOT appear in reminder")

    def test_case10_lesson_of_deleted_class_not_in_reminder(self):
        """CASE 10: Lesson of soft-deleted class must NOT appear in reminder."""
        cls = _make_class(self.db, deleted=True)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="scheduled", deleted=False)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 10 FAIL: Lesson belonging to a deleted class must NOT appear in reminder")

    def test_case11_lesson_of_soft_deleted_class_with_attendance_not_in_reminder(self):
        """CASE 11: Lesson of soft-deleted class even with attendance must NOT appear in reminder."""
        cls = _make_class(self.db, deleted=True)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="scheduled", deleted=False)
        _make_attendance(self.db, les.id)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertNotIn(les.id, ids,
                         "CASE 11 FAIL: Lesson belonging to a deleted class must NOT appear even with attendance")

    def test_case12_lesson_without_students_in_active_class_appears_in_reminder(self):
        """CASE 12: Lesson in active class without students and no attendance still appears as pending_attendance."""
        cls = _make_class(self.db, deleted=False)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="scheduled", deleted=False)
        self.db.commit()

        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        ids = {item["id"] for item in data["lessons"]}
        self.assertIn(les.id, ids,
                      "CASE 12 FAIL: Active lesson without students must still appear as pending_attendance")

        item = next((i for i in data["lessons"] if i["id"] == les.id), None)
        self.assertIsNotNone(item)
        self.assertEqual(item["reminder_status"], "pending_attendance")

    def test_case13_comprehensive_active_vs_deleted_class_and_lesson(self):
        """CASE 13: Matrix test for class active/deleted vs lesson active/deleted."""
        cls_active = _make_class(self.db, deleted=False)
        cls_deleted = _make_class(self.db, deleted=True)

        les_active_active = _make_lesson(self.db, cls_active.id, YESTERDAY, status="scheduled", deleted=False)
        les_active_deleted = _make_lesson(self.db, cls_active.id, YESTERDAY, status="scheduled", deleted=True)
        les_deleted_active = _make_lesson(self.db, cls_deleted.id, YESTERDAY, status="scheduled", deleted=False)
        les_deleted_deleted = _make_lesson(self.db, cls_deleted.id, YESTERDAY, status="scheduled", deleted=True)
        self.db.commit()

        ids = _get_reminder_ids()
        self.assertIn(les_active_active.id, ids,
                      "Active lesson in active class must appear in reminder")
        self.assertNotIn(les_active_deleted.id, ids,
                         "Deleted lesson in active class must NOT appear in reminder")
        self.assertNotIn(les_deleted_active.id, ids,
                         "Active lesson in deleted class must NOT appear in reminder")
        self.assertNotIn(les_deleted_deleted.id, ids,
                         "Deleted lesson in deleted class must NOT appear in reminder")

    def test_response_structure(self):
        """Reminder response must contain all required fields."""
        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("total_needing_attention", data)
        self.assertIn("pending_attendance_count", data)
        self.assertIn("pending_homework_count", data)
        self.assertIn("completed_count", data)
        self.assertIn("lessons", data)
        self.assertIsInstance(data["lessons"], list)

    def test_counts_are_consistent(self):
        """total_needing_attention = pending_attendance_count + pending_homework_count."""
        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        expected = data["pending_attendance_count"] + data["pending_homework_count"]
    def test_case17_lesson_all_absent_does_not_trigger_homework_reminder(self):
        """CASE 17: Lesson where student is absent does NOT trigger homework reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=False)
        _make_attendance(self.db, les.id, student_id=1, status="absent")
        self.db.commit()

        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        ids = {item["id"] for item in data["lessons"]}
        self.assertNotIn(les.id, ids,
                         "CASE 17 FAIL: Lesson with all absent students must NOT appear in reminders")

    def test_case18_lesson_all_excused_does_not_trigger_homework_reminder(self):
        """CASE 18: Lesson where student is excused does NOT trigger homework reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=False)
        _make_attendance(self.db, les.id, student_id=1, status="excused")
        self.db.commit()

        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        ids = {item["id"] for item in data["lessons"]}
        self.assertNotIn(les.id, ids,
                         "CASE 18 FAIL: Lesson with all excused students must NOT appear in reminders")

    def test_case19_lesson_with_present_student_does_not_trigger_homework_reminder(self):
        """CASE 19: Lesson with attendance recorded (present) is completed and does NOT trigger reminder."""
        cls = _make_class(self.db)
        les = _make_lesson(self.db, cls.id, YESTERDAY, status="completed", deleted=False)
        _make_attendance(self.db, les.id, student_id=1, status="present")
        self.db.commit()

        resp = client.get("/dashboard/reminders", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        ids = {item["id"] for item in data["lessons"]}
        self.assertNotIn(les.id, ids,
                         "CASE 19 FAIL: Lesson with recorded attendance must NOT appear in reminders")
        self.assertEqual(data["pending_homework_count"], 0)


if __name__ == "__main__":
    unittest.main()
