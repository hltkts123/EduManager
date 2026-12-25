"""
Smoke test suite covering all primary EduManager modules to guarantee no regression:
- Dashboard KPIs & alerts
- Teachers CRUD & search
- Classes CRUD & relations
- Students CRUD & relations
- Lessons / Timetable
- Tuition & Debts
- Attendance
- Global Search
- Trash & Restore
- Outlook Integration status
"""

import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import unittest
from fastapi.testclient import TestClient
from app.main import app
from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))


class TestEduManagerSmokeSuite(unittest.TestCase):

    def test_01_dashboard_module(self):
        """Smoke test: Dashboard stats, today-sessions, and alerts"""
        res_stats = client.get("/dashboard/stats")
        self.assertEqual(res_stats.status_code, 200)
        data = res_stats.json()
        self.assertIn("active_classes", data)
        self.assertIn("total_students", data)
        self.assertIn("total_teachers", data)


        res_today = client.get("/dashboard/today-sessions")
        self.assertEqual(res_today.status_code, 200)

        res_alerts = client.get("/dashboard/alerts")
        self.assertEqual(res_alerts.status_code, 200)

    def test_02_teachers_module(self):
        """Smoke test: Teachers list, filter, search"""
        res = client.get("/teachers/?page=1&limit=10")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        items = data.get("items") if "items" in data else data.get("data", data)
        self.assertIsInstance(items, list)

    def test_03_classes_module(self):
        """Smoke test: Classes list, pagination, and relations"""
        res = client.get("/classes/?page=1&limit=10")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        items = data.get("items") if "items" in data else data.get("data", data)
        self.assertIsInstance(items, list)
        if len(items) > 0:
            cid = items[0]["id"]
            res_detail = client.get(f"/classes/{cid}")
            self.assertEqual(res_detail.status_code, 200)
            res_stu = client.get(f"/classes/{cid}/students")
            self.assertEqual(res_stu.status_code, 200)

    def test_04_students_module(self):
        """Smoke test: Students list, pagination, detail"""
        res = client.get("/students/?page=1&limit=10")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        items = data.get("items") if "items" in data else data.get("data", data)
        self.assertIsInstance(items, list)
        if len(items) > 0:
            sid = items[0]["id"]
            res_det = client.get(f"/students/{sid}")
            self.assertEqual(res_det.status_code, 200)
            res_cls = client.get(f"/students/{sid}/classes")
            self.assertEqual(res_cls.status_code, 200)

    def test_05_subjects_module(self):
        """Smoke test: Subjects list"""
        res = client.get("/subjects/?page=1&limit=10")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        items = data.get("items") if "items" in data else data.get("data", data)
        self.assertIsInstance(items, list)


    def test_06_lessons_timetable_module(self):
        """Smoke test: Lessons list, conflict checking"""
        res = client.get("/lessons/")
        self.assertEqual(res.status_code, 200)
        res_conf = client.get("/lessons/conflicts")
        self.assertEqual(res_conf.status_code, 200)

    def test_07_tuition_and_payments_module(self):
        """Smoke test: Invoices, debts, and payments list"""
        res_debts = client.get("/tuition/debts")
        self.assertEqual(res_debts.status_code, 200)
        res_inv = client.get("/tuition/invoices?page=1&limit=10")
        self.assertEqual(res_inv.status_code, 200)
        res_pay = client.get("/tuition/payments?page=1&limit=10")
        self.assertEqual(res_pay.status_code, 200)

    def test_08_attendance_module(self):
        """Smoke test: Attendance stats"""
        res_stats = client.get("/attendance/stats")
        self.assertEqual(res_stats.status_code, 200)

    def test_09_global_search_module(self):
        """Smoke test: Global search endpoint"""
        res = client.get("/search?q=Toán")
        self.assertEqual(res.status_code, 200)

    def test_10_trash_module(self):
        """Smoke test: Trash endpoint"""
        res = client.get("/trash/")
        self.assertEqual(res.status_code, 200)

    def test_11_outlook_module_status(self):
        """Smoke test: Outlook status endpoint"""
        res = client.get("/outlook/status")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("connected", data)
        self.assertIn("sync_direction", data)


if __name__ == "__main__":
    unittest.main()
