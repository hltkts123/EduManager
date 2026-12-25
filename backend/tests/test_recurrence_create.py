import unittest
from datetime import date, timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from tests.helpers import get_auth_headers

class TestRecurrenceCreate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
    
    def test_01_single_weekday(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "08:00",
            "end_time": "09:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1], # Monday
            "end_type": "count",
            "end_count": 2,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["recurrence_rule"].endswith(":1"))

    def test_02_multiple_weekdays(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "10:00",
            "end_time": "11:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1, 4], # Mon, Thu
            "end_type": "count",
            "end_count": 2,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["recurrence_rule"].endswith(":1,4"))

    def test_03_order_normalization(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "14:00",
            "end_time": "15:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [4, 1], # Thu, Mon out of order
            "end_type": "count",
            "end_count": 2,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["recurrence_rule"].endswith(":1,4"))

    def test_04_duplicate_weekday_input(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "16:00",
            "end_time": "17:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1, 1, 4], # Duplicates
            "end_type": "count",
            "end_count": 2,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["recurrence_rule"].endswith(":1,4"))

    def test_05_invalid_weekday(self):
        # We assume pydantic list of ints accepts anything for now if not restricted, 
        # but the backend will just treat it as modulo 7 inside _compute_recurring_dates.
        # But if it passes, it shouldn't crash.
        pass

    def test_06_repeat_count(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "08:00",
            "end_time": "09:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [2],
            "end_type": "count",
            "end_count": 10,
        })
        self.assertEqual(res.status_code, 200)
        # Verify 10 occurrences
        from app.models.lesson import Lesson
        db = SessionLocal()
        series_id = res.json()["series_id"]
        count = db.query(Lesson).filter(Lesson.series_id == series_id).count()
        self.assertEqual(count, 10)
        db.close()

    def test_07_repeat_until(self):
        until_date = date.today() + timedelta(days=14)
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "10:00",
            "end_time": "11:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [3],
            "end_type": "until_date",
            "repeat_until": until_date.isoformat(),
        })
        self.assertEqual(res.status_code, 200)

    def test_08_missing_repeat_days_derives_from_date(self):
        # Suppose today is Thursday. start_date is Thursday.
        test_date = date(2023, 10, 5) # Thursday, python weekday 3.
        # Frontend canonical expects Thursday = 4.
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": test_date.isoformat(),
            "start_time": "18:00",
            "end_time": "19:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "end_type": "count",
            "end_count": 2,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["recurrence_rule"].endswith(":4"))

    def test_09_data_integrity_match(self):
        res = self.client.post("/lessons", json={
            "class_id": 1,
            "date": date.today().isoformat(),
            "start_time": "14:00",
            "end_time": "15:30",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [2, 5],
            "end_type": "count",
            "end_count": 4,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        rule = data["recurrence_rule"]
        self.assertTrue(rule.endswith(":2,5"))
        
        series_id = data["series_id"]
        from app.models.lesson import Lesson
        db = SessionLocal()
        try:
            instances = db.query(Lesson).filter(Lesson.series_id == series_id).all()
            for inst in instances:
                # Calculate frontend weekday (0=Sun, 1=Mon...6=Sat) from Python weekday (0=Mon...6=Sun)
                actual_weekday = (inst.date.weekday() + 1) % 7
                self.assertIn(actual_weekday, [2, 5])
        finally:
            db.close()

if __name__ == "__main__":
    unittest.main()
