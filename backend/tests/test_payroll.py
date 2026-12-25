import unittest
import json
from datetime import date, datetime, time, timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.teacher import Teacher
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.user import User
from tests.helpers import get_auth_headers

client = TestClient(app)

class TestPayroll(unittest.TestCase):
    def setUp(self):
        self.db = SessionLocal()
        self.headers = get_auth_headers("admin")

    def tearDown(self):
        self.db.close()

    def test_payroll_summary(self):
        timestamp = int(datetime.now().timestamp())
        teacher1 = Teacher(code=f"GV991_{timestamp}", full_name="John Doe", hourly_rate=100.0)
        teacher2 = Teacher(code=f"GV992_{timestamp}", full_name="Jane Doe", hourly_rate=200.0)
        self.db.add(teacher1)
        self.db.add(teacher2)
        self.db.commit()
        
        c = Class_(code=f"C99_{timestamp}", name="Math")
        self.db.add(c)
        self.db.commit()
        
        today = date.today()
        yesterday = today - timedelta(days=1)
        tomorrow = today + timedelta(days=1)

        # 1. Eligible lesson (yesterday) - Teacher 1 (1 hour)
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=yesterday, start_time=time(9,0), end_time=time(10,0), status="completed"))
        # 2. Eligible lesson (today) - Teacher 1 (2 hours), we will mark it completed and test snapshot
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=today, start_time=time(14,0), end_time=time(16,0), status="completed", teacher_pay_rate=150.0))
        # 3. Future lesson (tomorrow) - Teacher 1 (should not count even if completed, though unlikely)
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=tomorrow, start_time=time(9,0), end_time=time(10,0), status="completed"))
        # 4. Cancelled lesson (today) - Teacher 1 (should not count)
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=today, start_time=time(10,0), end_time=time(11,0), status="cancelled"))
        # 4b. Scheduled lesson (past) - Teacher 1 (should not count because unconfirmed)
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=yesterday, start_time=time(15,0), end_time=time(16,0), status="scheduled"))
        # 4c. Rescheduled lesson (past) - Teacher 1 (should not count because it's the original that didn't happen)
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher1.id, date=yesterday, start_time=time(17,0), end_time=time(18,0), status="rescheduled"))
        
        # 5. Teacher 2 eligible (yesterday) - 1.5 hours
        self.db.add(Lesson(class_id=c.id, teacher_id=teacher2.id, date=yesterday, start_time=time(10,0), end_time=time(11,30), status="completed"))
        
        self.db.commit()

        start = (today - timedelta(days=7)).strftime("%Y-%m-%d")
        end = today.strftime("%Y-%m-%d")
        
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={end}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        
        self.assertEqual(data["start_date"], start)
        self.assertEqual(data["end_date"], end)
        
        summaries = data["summaries"]
        self.assertTrue(len(summaries) >= 2)
        
        t1_sum = next(s for s in summaries if s["teacher_id"] == teacher1.id)
        self.assertEqual(t1_sum["session_count"], 2) # yesterday and today (only completed)
        self.assertEqual(t1_sum["total_minutes"], 180) # 1h + 2h
        # First lesson uses fallback rate 100 (1h = 100)
        # Second lesson uses snapshot rate 150 (2h = 300)
        # Total = 400
        self.assertEqual(t1_sum["total_pay"], 400) 
        
        t2_sum = next(s for s in summaries if s["teacher_id"] == teacher2.id)
        self.assertEqual(t2_sum["session_count"], 1)
        self.assertEqual(t2_sum["total_minutes"], 90) # 1.5h
        self.assertEqual(t2_sum["total_pay"], 300) # 1.5 hours * 200

    def test_historical_rate_stability(self):
        # 1. Teacher rate = A
        timestamp = int(datetime.now().timestamp())
        t = Teacher(code=f"GV993_{timestamp}", full_name="Bob", hourly_rate=200.0)
        self.db.add(t)
        self.db.commit()
        
        c = Class_(code=f"C98_{timestamp}", name="Physics")
        self.db.add(c)
        self.db.commit()
        
        # 2. Create/complete eligible lesson under rate A (simulated by having the snapshot applied)
        today = date.today()
        l = Lesson(class_id=c.id, teacher_id=t.id, date=today, start_time=time(9,0), end_time=time(10,0), status="completed", teacher_pay_rate=200.0)
        self.db.add(l)
        self.db.commit()
        
        # 3. Calculate payroll
        start = today.strftime("%Y-%m-%d")
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id={t.id}", headers=self.headers)
        self.assertEqual(resp.json()["summaries"][0]["total_pay"], 200.0)
        
        # 4. Change Teacher.hourly_rate to B
        t.hourly_rate = 300.0
        self.db.commit()
        
        # 5. Calculate same historical payroll again
        resp2 = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id={t.id}", headers=self.headers)
        # Should still be 200 based on snapshot
        self.assertEqual(resp2.json()["summaries"][0]["total_pay"], 200.0)

    def test_decimal_rounding_vnd(self):
        # We need cases where (minutes / 60) * rate yields .4, .5, .6
        timestamp = int(datetime.now().timestamp())
        t = Teacher(code=f"GV994_{timestamp}", full_name="Rounding", hourly_rate=100.0)
        self.db.add(t)
        self.db.commit()
        
        c = Class_(code=f"C97_{timestamp}", name="Chem")
        self.db.add(c)
        self.db.commit()

        today = date.today()
        # Case 1: 100 VND/hour * 15 minutes (0.25 hour) = 25.0
        # Case 2: 100 VND/hour * 34 minutes = 56.666... -> rounds to 57
        # Case 3: 100 VND/hour * 32 minutes = 53.333... -> rounds to 53
        # Let's use specific rates to test exact boundaries.
        # Rate = 10, minutes = 2 (2/60 * 10 = 0.333 -> 0)
        # Rate = 60, minutes = 1 => 1
        # To get exactly X.4, X.5, X.6:
        # Rate = 60, duration = 1 min => 1.0
        # Let's use rate = 600, then 1 min = 10.
        # Let's use rate = 60. Then every minute = 1.
        # How about rate = 100? 1 minute = 1.666... -> 2.
        # Wait, let's explicitly test .4, .5, .6.
        # 24 minutes at rate 1? 24/60 * 1 = 0.4 -> 0.
        # 30 minutes at rate 1? 30/60 * 1 = 0.5 -> 1.
        # 36 minutes at rate 1? 36/60 * 1 = 0.6 -> 1.
        t.hourly_rate = 1.0
        self.db.commit()

        # 24 mins -> 0.4
        l1 = Lesson(class_id=c.id, teacher_id=t.id, date=today, start_time=time(9,0), end_time=time(9,24), status="completed", teacher_pay_rate=1.0)
        # 30 mins -> 0.5
        l2 = Lesson(class_id=c.id, teacher_id=t.id, date=today, start_time=time(10,0), end_time=time(10,30), status="completed", teacher_pay_rate=1.0)
        # 36 mins -> 0.6
        l3 = Lesson(class_id=c.id, teacher_id=t.id, date=today, start_time=time(11,0), end_time=time(11,36), status="completed", teacher_pay_rate=1.0)
        
        self.db.add_all([l1, l2, l3])
        self.db.commit()

        start = today.strftime("%Y-%m-%d")
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id={t.id}", headers=self.headers)
        # Total minutes = 24 + 30 + 36 = 90 mins -> 1.5 hours * 1.0 = 1.5 -> rounded to 2.
        # Wait, the aggregation aggregates minutes first!
        # "teacher_stats[t_id]["total_minutes"] += minutes"
        # 90 / 60 * 1 = 1.5 -> rounds to 2
        self.assertEqual(resp.json()["summaries"][0]["total_pay"], 2)

    def test_null_rate_behavior(self):
        # Teacher with no rate
        timestamp = int(datetime.now().timestamp())
        t = Teacher(code=f"GV_NULL_{timestamp}", full_name="Null Rate Teacher")
        self.db.add(t)
        self.db.commit()
        
        c = Class_(code=f"C96_{timestamp}", name="Art")
        self.db.add(c)
        self.db.commit()

        today = date.today()
        # Create completed lesson, snapshot will be None because Teacher.hourly_rate is None
        l1 = Lesson(class_id=c.id, teacher_id=t.id, date=today, start_time=time(9,0), end_time=time(10,0), status="completed")
        self.db.add(l1)
        self.db.commit()

        start = today.strftime("%Y-%m-%d")
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id={t.id}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        summaries = resp.json()["summaries"]
        self.assertEqual(len(summaries), 1)
        # Should gracefully output 0 pay
        self.assertEqual(summaries[0]["total_pay"], 0)
        self.assertIsNone(summaries[0]["current_hourly_rate"])

    def test_payroll_no_sessions(self):
        start = date.today().strftime("%Y-%m-%d")
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        # We can't guarantee 0 summaries globally, but let's test specific isolated date range if we want, or just accept there might be data.
        # Let's filter by a non-existent teacher to ensure 0 summaries
        resp = client.get(f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id=999999", headers=self.headers)
        self.assertEqual(len(resp.json()["summaries"]), 0)

    def test_payroll_unauthorized(self):
        resp = client.get(f"/teachers/payroll/summary?start_date=2024-01-01&end_date=2024-01-31")
        self.assertEqual(resp.status_code, 401)
        
        teacher_headers = get_auth_headers("teacher")
        resp = client.get(f"/teachers/payroll/summary?start_date=2024-01-01&end_date=2024-01-31", headers=teacher_headers)
        self.assertIn(resp.status_code, [401, 403])
        
        staff_headers = get_auth_headers("staff")
        resp = client.get(f"/teachers/payroll/summary?start_date=2024-01-01&end_date=2024-01-31", headers=staff_headers)
        self.assertIn(resp.status_code, [401, 403])

    def test_accountant_can_access_payroll(self):
        start = date.today().strftime("%Y-%m-%d")
        resp = client.get(
            f"/teachers/payroll/summary?start_date={start}&end_date={start}",
            headers=get_auth_headers("accountant_test"),
        )
        self.assertEqual(resp.status_code, 200)

    def test_teacher_financial_scope_is_limited_to_linked_teacher(self):
        timestamp = int(datetime.now().timestamp())
        linked_teacher = self.db.query(Teacher).filter(Teacher.id == 1).one()
        other_teacher = Teacher(code=f"GV_SCOPE_{timestamp}", full_name="Other Scope Teacher", hourly_rate=200.0)
        payroll_class = Class_(code=f"C_SCOPE_{timestamp}", name="Payroll Scope Class")
        self.db.add_all([other_teacher, payroll_class])
        self.db.flush()

        today = date.today()
        self.db.add_all([
            Lesson(
                class_id=payroll_class.id,
                teacher_id=linked_teacher.id,
                date=today,
                start_time=time(9, 0),
                end_time=time(10, 0),
                status="completed",
            ),
            Lesson(
                class_id=payroll_class.id,
                teacher_id=other_teacher.id,
                date=today,
                start_time=time(10, 0),
                end_time=time(11, 0),
                status="completed",
            ),
        ])
        teacher_user = self.db.query(User).filter(User.username == "teacher_test").one()
        teacher_user.permissions_json = json.dumps([
            "VIEW_DASHBOARD",
            "VIEW_ACADEMIC",
            "MANAGE_ATTENDANCE",
            "VIEW_FINANCIAL",
        ])
        self.db.commit()

        start = today.strftime("%Y-%m-%d")
        teacher_headers = get_auth_headers("teacher_test")
        scoped_response = client.get(
            f"/teachers/payroll/summary?start_date={start}&end_date={start}",
            headers=teacher_headers,
        )
        self.assertEqual(scoped_response.status_code, 200)
        self.assertEqual(
            {item["teacher_id"] for item in scoped_response.json()["summaries"]},
            {linked_teacher.id},
        )

        cross_scope_response = client.get(
            f"/teachers/payroll/summary?start_date={start}&end_date={start}&teacher_id={other_teacher.id}",
            headers=teacher_headers,
        )
        self.assertEqual(cross_scope_response.status_code, 403)
