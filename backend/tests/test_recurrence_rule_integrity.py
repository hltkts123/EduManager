import unittest
from datetime import date, timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.class_ import Class_
from tests.helpers import get_auth_headers

class TestRecurrenceRuleIntegrity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Create QA Class
        c = Class_(code="QA_CLS_REC", name="QA Recurrence Class", default_fee=500000)
        cls.db.add(c)
        cls.db.commit()
        cls.db.refresh(c)
        cls.class_id = c.id

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            # Delete lesson_students first
            db.query(LessonStudent).filter(
                LessonStudent.lesson_id.in_(
                    db.query(Lesson.id).filter(Lesson.class_id == cls.class_id)
                )
            ).delete(synchronize_session=False)
            db.commit()

            db.query(Lesson).filter(Lesson.class_id == cls.class_id).delete(synchronize_session=False)
            db.query(LessonSeries).filter(LessonSeries.class_id == cls.class_id).delete(synchronize_session=False)
            db.commit()

            db.query(Class_).filter(Class_.id == cls.class_id).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_create_recurring_series_stores_3_part_rule(self):
        """Creating recurring series must save 3-part recurrence_rule format: type:interval:days."""
        start = date.today() + timedelta(days=1)
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "08:00",
            "end_time": "09:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1, 3], # Mon, Wed
            "end_type": "count",
            "end_count": 4,
            "notes": "QA_REC_Create_Test"
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        series_id = data.get("series_id")
        self.assertIsNotNone(series_id)

        # Query all instances in series from DB
        db = SessionLocal()
        try:
            instances = db.query(Lesson).filter(
                Lesson.series_id == series_id,
                Lesson.deleted_at.is_(None)
            ).all()
            self.assertGreaterEqual(len(instances), 1)
            for inst in instances:
                self.assertIsNotNone(inst.recurrence_rule)
                parts = inst.recurrence_rule.split(":")
                self.assertEqual(len(parts), 3, f"Expected 3-part rule but got {inst.recurrence_rule}")
                self.assertEqual(parts[0], "weekly")
                self.assertEqual(parts[1], "1")
                self.assertEqual(parts[2], "1,3")
        finally:
            db.close()

    def test_02_update_all_series_preserves_type_and_interval(self):
        """Updating all_series pattern must preserve original recurrence_type and repeat_interval."""
        start = date.today() + timedelta(days=20)
        create_res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "10:00",
            "end_time": "11:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 2, # bi-weekly
            "repeat_days": [2],
            "end_type": "count",
            "end_count": 3,
            "notes": "QA_REC_Biweekly_Test"
        })
        self.assertEqual(create_res.status_code, 200)
        created_data = create_res.json()
        lesson_id = created_data["id"]
        series_id = created_data["series_id"]

        # Update all_series to change weekdays to [2, 4]
        update_res = self.client.put(f"/lessons/{lesson_id}", json={
            "update_scope": "all_series",
            "repeat_days": [2, 4],
            "notes": "QA_REC_Biweekly_Updated"
        })
        self.assertEqual(update_res.status_code, 200)

        db = SessionLocal()
        try:
            updated_instances = db.query(Lesson).filter(
                Lesson.series_id == series_id,
                Lesson.deleted_at.is_(None)
            ).all()
            for inst in updated_instances:
                parts = inst.recurrence_rule.split(":")
                self.assertEqual(len(parts), 3)
                self.assertEqual(parts[0], "weekly")
                self.assertEqual(parts[1], "2", "Original repeat_interval=2 must be preserved!")
                self.assertEqual(parts[2], "2,4")
        finally:
            db.close()
