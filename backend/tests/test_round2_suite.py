import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.models.lesson import Lesson
from datetime import date, time

from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))

class TestRound2Bugs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db = SessionLocal()
        try:
            # Create a test student
            st = db.query(Student).filter(Student.code == "HS_TEST_R2").first()
            if not st:
                st = Student(
                    code="HS_TEST_R2",
                    full_name="Nguyễn Văn Test Multi-Class",
                    student_phone="0911222333",
                    status="active"
                )
                db.add(st)
                db.commit()
                db.refresh(st)
            else:
                st.deleted_at = None
                st.status = "active"
                db.commit()
            cls.test_student_id = st.id

            # Create 2 test classes
            c1 = db.query(Class_).filter(Class_.code == "LH_TEST_R2_1").first()
            if not c1:
                c1 = Class_(
                    code="LH_TEST_R2_1",
                    name="Lớp Toán 10 Test",
                    default_fee=600000.0,
                    fee_type="monthly",
                    status="active"
                )
                db.add(c1)
                db.commit()
                db.refresh(c1)
            else:
                c1.deleted_at = None
                c1.status = "active"
                db.commit()
            cls.class1_id = c1.id

            c2 = db.query(Class_).filter(Class_.code == "LH_TEST_R2_2").first()
            if not c2:
                c2 = Class_(
                    code="LH_TEST_R2_2",
                    name="Lớp Lý 10 Test",
                    default_fee=550000.0,
                    fee_type="monthly",
                    status="active"
                )
                db.add(c2)
                db.commit()
                db.refresh(c2)
            else:
                c2.deleted_at = None
                c2.status = "active"
                db.commit()
            cls.class2_id = c2.id

            # Enroll student in both classes
            for cid in [cls.class1_id, cls.class2_id]:
                sc = db.query(StudentClass).filter(
                    StudentClass.student_id == cls.test_student_id,
                    StudentClass.class_id == cid
                ).first()
                if not sc:
                    sc = StudentClass(
                        student_id=cls.test_student_id,
                        class_id=cid,
                        status="active"
                    )
                    db.add(sc)
                else:
                    sc.status = "active"
            db.commit()

            # Clean up prior test payments and invoices for period 2026-11
            test_inv_ids = [inv.id for inv in db.query(TuitionInvoice).filter(
                TuitionInvoice.student_id == cls.test_student_id,
                TuitionInvoice.period == "2026-11"
            ).all()]
            if test_inv_ids:
                db.query(TuitionPayment).filter(TuitionPayment.invoice_id.in_(test_inv_ids)).delete(synchronize_session=False)
                db.query(TuitionInvoice).filter(TuitionInvoice.id.in_(test_inv_ids)).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_tuition_preview_bulk(self):
        """Test BUG-TUITION-001: Preview bulk invoices calculation & duplicate check"""
        res = client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-11",
            "class_id": self.class1_id,
            "base_amount": 600000.0
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("items", data)
        self.assertIn("total_enrollments", data)
        self.assertTrue(data["total_enrollments"] >= 1)

    def test_tuition_bulk_create_and_duplicate_prevention(self):
        """Test BUG-TUITION-001: Bulk create and re-run does not create duplicates"""
        # First creation
        res1 = client.post("/tuition/invoices/bulk-create", json={
            "class_id": self.class1_id,
            "period": "2026-11",
            "base_amount": 600000.0
        })
        self.assertEqual(res1.status_code, 200)

        # Second creation for the exact same period and class -> must skip duplicate
        res2 = client.post("/tuition/invoices/bulk-create", json={
            "class_id": self.class1_id,
            "period": "2026-11",
            "base_amount": 600000.0
        })
        self.assertEqual(res2.status_code, 200)
        data2 = res2.json()
        self.assertEqual(data2["created_count"], 0)
        self.assertTrue(data2["already_exists"] >= 1)

    def test_tuition_students_summary_multi_class(self):
        """Test BUG-TUITION-001: Consolidated student summary lists multiple enrolled classes"""
        # Create invoice for first class
        client.post("/tuition/invoices/bulk-create", json={
            "class_id": self.class1_id,
            "period": "2026-11",
            "base_amount": 600000.0
        })
        
        # Create invoice for second class too
        client.post("/tuition/invoices/bulk-create", json={
            "class_id": self.class2_id,
            "period": "2026-11",
            "base_amount": 550000.0
        })

        res = client.get("/tuition/students/summary?period=2026-11&search=Test%20Multi-Class")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(len(data) >= 1)
        st_data = data[0]
        self.assertEqual(st_data["student_id"], self.test_student_id)
        self.assertTrue(len(st_data["classes"]) >= 2)
        self.assertTrue(st_data["total_due"] >= 1150000.0)

    def test_tuition_consolidated_payment(self):
        """Test BUG-TUITION-001: Consolidated payment automatically reduces total student debt"""
        res = client.post("/tuition/payments/consolidated", json={
            "student_id": self.test_student_id,
            "amount": 500000.0,
            "method": "transfer",
            "content": "Thanh toán học phí đợt 1"
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["payments_count"] >= 1)

    def test_outlook_status_and_sync(self):
        """Test BUG-OUTLOOK-001: Outlook status and sync reconciliation details"""
        from unittest.mock import patch, AsyncMock
        from app.config import settings
        from app.services.outlook_token import OutlookTokenService

        db = SessionLocal()
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            settings.MICROSOFT_CLIENT_ID = "mock_client_id"
            settings.MICROSOFT_CLIENT_SECRET = "mock_secret"

            OutlookTokenService.save_token(
                user_id=1,
                token_response={"access_token": "mock_access_token", "expires_in": 3600},
                microsoft_email="teacher.demo@example.com",
                microsoft_account_id="ms_acc_001",
                db=db
            )
            OutlookTokenService.update_calendar(
                user_id=1,
                calendar_id="mock_cal_id",
                calendar_name="Lịch dạy chính",
                db=db
            )

            # Status endpoint
            res_stat = client.get("/outlook/status")
            self.assertEqual(res_stat.status_code, 200)
            stat = res_stat.json()
            self.assertTrue(stat["connected"])
            self.assertIn("teacher.demo@example.com", stat["account_email"])

            # Mock Graph API for sync
            with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create, \
                 patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_update:
                mock_create.return_value = "ms_real_evt_123"
                mock_update.return_value = True

                # Sync endpoint returns structured counts and details
                res_sync = client.post("/outlook/sync?start_date=2026-09-01&end_date=2026-09-30")
                self.assertEqual(res_sync.status_code, 200)
                sync_data = res_sync.json()
                self.assertIn("created_count", sync_data)
                self.assertIn("updated_count", sync_data)
                self.assertIn("skipped_count", sync_data)
                self.assertIn("failed_count", sync_data)
                self.assertIn("details", sync_data)
        finally:
            OutlookTokenService.revoke(user_id=1, db=db)
            settings.MICROSOFT_CLIENT_ID = orig_cid
            settings.MICROSOFT_CLIENT_SECRET = orig_sec
            db.close()


if __name__ == "__main__":
    unittest.main()
