import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from tests.helpers import get_test_token, get_auth_headers

class TestSecurityRBAC(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        # Create a teacher token using the helper (which seeds a teacher user if missing)
        cls.teacher_token = get_test_token("teacher_test")
        cls.teacher_headers = {"Authorization": f"Bearer {cls.teacher_token}"}
        
    def test_01_teacher_cannot_access_trash(self):
        res = self.client.get("/trash/", headers=self.teacher_headers)
        self.assertEqual(res.status_code, 403, f"Teacher should not access trash. Got {res.status_code}")

    def test_02_teacher_cannot_access_imports(self):
        res = self.client.post("/import/students", json={"data":[]}, headers=self.teacher_headers)
        self.assertEqual(res.status_code, 403, f"Teacher should not access imports. Got {res.status_code}")

    def test_03_teacher_cannot_create_tuition(self):
        res = self.client.post("/tuition/invoices", json={"student_id": 1, "class_id": 1, "period": "2026-09"}, headers=self.teacher_headers)
        self.assertEqual(res.status_code, 403, f"Teacher should not create tuition. Got {res.status_code}")

    def test_04_security_headers_present(self):
        res = self.client.get("/docs")
        self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(res.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")

if __name__ == "__main__":
    unittest.main()
