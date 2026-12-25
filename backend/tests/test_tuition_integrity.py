import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student
from app.models.class_ import Class_
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.models.lesson import LessonStudent
from tests.helpers import get_auth_headers

class TestTuitionIntegrity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Create QA Class
        c = Class_(code="QA_CLS_TUI", name="QA Tuition Test Class", default_fee=1000000)
        cls.db.add(c)
        cls.db.commit()
        cls.db.refresh(c)
        cls.class_id = c.id

        # Create QA Student A
        s1 = Student(code="QA_STU_TUI_A", full_name="QA Student Tuition A", status="active")
        # Create QA Student B
        s2 = Student(code="QA_STU_TUI_B", full_name="QA Student Tuition B", status="active")
        cls.db.add_all([s1, s2])
        cls.db.commit()
        cls.db.refresh(s1)
        cls.db.refresh(s2)
        cls.student_a_id = s1.id
        cls.student_b_id = s2.id

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            db.query(TuitionPayment).filter(
                TuitionPayment.student_id.in_([cls.student_a_id, cls.student_b_id])
            ).delete(synchronize_session=False)
            db.commit()

            db.query(TuitionInvoice).filter(
                TuitionInvoice.student_id.in_([cls.student_a_id, cls.student_b_id])
            ).delete(synchronize_session=False)
            db.commit()

            db.query(LessonStudent).filter(
                LessonStudent.student_id.in_([cls.student_a_id, cls.student_b_id])
            ).delete(synchronize_session=False)
            db.commit()

            db.query(Student).filter(
                Student.id.in_([cls.student_a_id, cls.student_b_id])
            ).delete(synchronize_session=False)
            db.commit()

            db.query(Class_).filter(Class_.id == cls.class_id).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_create_payment_calculates_correctly(self):
        """Single payment correctly updates total_paid, remaining, and status."""
        inv_res = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2026-09",
            "base_amount": 1000000,
            "notes": "QA_Test_01"
        })
        self.assertEqual(inv_res.status_code, 200)
        invoice_id = inv_res.json()["id"]

        # Partial payment 400,000
        p_res = self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_a_id,
            "amount": 400000,
            "method": "transfer"
        })
        self.assertEqual(p_res.status_code, 200)

        # Verify invoice state
        get_inv = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(get_inv["total_paid"], 400000)
        self.assertEqual(get_inv["remaining"], 600000)
        self.assertEqual(get_inv["status"], "partial")

        # Second payment completing invoice
        p_res2 = self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_a_id,
            "amount": 600000,
            "method": "cash"
        })
        self.assertEqual(p_res2.status_code, 200)

        get_inv2 = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(get_inv2["total_paid"], 1000000)
        self.assertEqual(get_inv2["remaining"], 0)
        self.assertEqual(get_inv2["status"], "paid")

    def test_02_overpayment_rejected(self):
        """Payment amount > remaining must be rejected with HTTP 400."""
        inv_res = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2026-10",
            "base_amount": 500000,
            "notes": "QA_Test_02"
        })
        self.assertEqual(inv_res.status_code, 200)
        invoice_id = inv_res.json()["id"]

        res = self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_a_id,
            "amount": 600000,
            "method": "transfer"
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("không được vượt quá", res.json()["detail"])

    def test_03_cross_student_payment_rejected(self):
        """Payment for Student A's invoice registered with Student B's ID must be rejected."""
        inv_res = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2026-11",
            "base_amount": 500000,
            "notes": "QA_Test_03"
        })
        self.assertEqual(inv_res.status_code, 200)
        invoice_id = inv_res.json()["id"]

        # Attempt to pay using student_b_id
        res = self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_b_id,
            "amount": 200000,
            "method": "transfer"
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("không khớp", res.json()["detail"])

    def test_04_corrupted_total_paid_auto_corrects(self):
        """If invoice denormalized fields were corrupted, new payment recalculates from actual payments."""
        inv_res = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2026-12",
            "base_amount": 800000,
            "notes": "QA_Test_04"
        })
        invoice_id = inv_res.json()["id"]

        # First valid payment of 200,000
        self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_a_id,
            "amount": 200000,
            "method": "transfer"
        })

        # Artificially corrupt total_paid in DB to 999,999
        db = SessionLocal()
        try:
            inv = db.query(TuitionInvoice).filter(TuitionInvoice.id == invoice_id).first()
            inv.total_paid = 999999
            inv.remaining = 0
            inv.status = "paid"
            db.commit()
        finally:
            db.close()

        # Add second payment of 300,000
        # The recalculation should compute total_paid from SUM(payments) = 200k + 300k = 500k,
        # remaining = 800k - 500k = 300k, status = "partial"
        p_res = self.client.post("/tuition/payments", json={
            "invoice_id": invoice_id,
            "student_id": self.student_a_id,
            "amount": 300000,
            "method": "transfer"
        })
        self.assertEqual(p_res.status_code, 200)

        get_inv = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(get_inv["total_paid"], 500000)
        self.assertEqual(get_inv["remaining"], 300000)
        self.assertEqual(get_inv["status"], "partial")

    def test_05_payment_failure_rolls_back(self):
        """Failure during payment creation rolls back both payment record and invoice totals."""
        from unittest.mock import patch
        inv_res = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2027-01",
            "base_amount": 500000,
            "notes": "QA_Test_Rollback"
        })
        self.assertEqual(inv_res.status_code, 200)
        invoice_id = inv_res.json()["id"]

        with patch("app.routes.tuition_payments.record_audit_event", side_effect=RuntimeError("Simulated audit failure")):
            res = self.client.post("/tuition/payments", json={
                "invoice_id": invoice_id,
                "student_id": self.student_a_id,
                "amount": 250000,
                "method": "transfer"
            })
            self.assertEqual(res.status_code, 500)

        # Verify database state after rollback
        get_inv = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(get_inv["total_paid"], 0.0)
        self.assertEqual(get_inv["remaining"], 500000.0)
        self.assertEqual(get_inv["status"], "unpaid")

        # Verify no payment row was committed
        payments = self.client.get(f"/tuition/payments?invoice_id={invoice_id}").json()
        self.assertEqual(len(payments), 0)

    def test_06_duplicate_invoice_creation_is_rejected_without_extra_invoice(self):
        """A repeated create request must not create a second active invoice."""
        payload = {
            "student_id": self.student_b_id,
            "class_id": self.class_id,
            "period": "2028-01",
            "base_amount": 300000,
            "notes": "QA_Test_Duplicate_Invoice",
        }

        first = self.client.post("/tuition/invoices", json=payload)
        self.assertEqual(first.status_code, 200)
        invoice_id = first.json()["id"]

        repeated = self.client.post("/tuition/invoices", json=payload)
        self.assertEqual(repeated.status_code, 409)
        self.assertIn("đã tồn tại", repeated.json()["detail"])

        active_count = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == self.student_b_id,
            TuitionInvoice.class_id == self.class_id,
            TuitionInvoice.period == "2028-01",
            TuitionInvoice.deleted_at.is_(None),
        ).count()
        self.assertEqual(active_count, 1)
        self.assertTrue(repeated.json()["detail"].endswith(f"#{invoice_id})."))

    def test_07_debt_endpoint_marks_past_due_invoice_as_overdue(self):
        """Debt status is derived from due date without changing payment state."""
        payload = {
            "student_id": self.student_b_id,
            "class_id": self.class_id,
            "period": "2026-09",
            "base_amount": 450000,
        }
        created = self.client.post("/tuition/invoices", json=payload)
        self.assertEqual(created.status_code, 200)
        invoice_id = created.json()["id"]

        debts = self.client.get("/tuition/debts")
        self.assertEqual(debts.status_code, 200)
        debt = next(item for item in debts.json() if item["id"] == invoice_id)
        self.assertEqual(debt["status"], "overdue")

        persisted = self.client.get(f"/tuition/invoices/{invoice_id}")
        self.assertEqual(persisted.status_code, 200)
        self.assertEqual(persisted.json()["status"], "unpaid")

    def test_08_consolidated_payment_recalculates_and_records_user(self):
        """Consolidated collection uses actual payments and assigns the collector."""
        created = self.client.post("/tuition/invoices", json={
            "student_id": self.student_b_id,
            "class_id": self.class_id,
            "period": "2028-02",
            "base_amount": 900000,
        })
        self.assertEqual(created.status_code, 200)
        invoice_id = created.json()["id"]

        # Simulate an old invoice whose cached totals are stale.
        inv = self.db.query(TuitionInvoice).filter(TuitionInvoice.id == invoice_id).first()
        inv.total_paid = 900000
        inv.remaining = 0
        inv.status = "paid"
        self.db.commit()

        paid = self.client.post("/tuition/payments/consolidated", json={
            "student_id": self.student_b_id,
            "invoice_id": invoice_id,
            "amount": 400000,
            "method": "transfer",
            "content": "QA consolidated payment",
        })
        self.assertEqual(paid.status_code, 200)
        self.assertEqual(paid.json()["payments_count"], 1)

        invoice = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(invoice["total_paid"], 400000)
        self.assertEqual(invoice["remaining"], 500000)
        self.assertEqual(invoice["status"], "partial")

        payments = self.client.get(f"/tuition/payments?invoice_id={invoice_id}").json()
        self.assertEqual(len(payments), 1)
        self.assertIsNotNone(payments[0]["recorded_by"])

    def test_09_consolidated_overpayment_is_atomic(self):
        """A consolidated overpayment must not create a partial payment."""
        created = self.client.post("/tuition/invoices", json={
            "student_id": self.student_b_id,
            "class_id": self.class_id,
            "period": "2028-03",
            "base_amount": 300000,
        })
        self.assertEqual(created.status_code, 200)
        invoice_id = created.json()["id"]

        rejected = self.client.post("/tuition/payments/consolidated", json={
            "student_id": self.student_b_id,
            "invoice_id": invoice_id,
            "amount": 300001,
            "method": "cash",
        })
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("vượt quá", rejected.json()["detail"])

        invoice = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(invoice["total_paid"], 0)
        self.assertEqual(invoice["remaining"], 300000)
        self.assertEqual(self.client.get(f"/tuition/payments?invoice_id={invoice_id}").json(), [])

    def test_10_concurrent_double_payment_prevented(self):
        """Two simultaneous full payments for the same invoice must yield 200 + 400 with 1 row."""
        import threading
        from concurrent.futures import ThreadPoolExecutor

        created = self.client.post("/tuition/invoices", json={
            "student_id": self.student_a_id,
            "class_id": self.class_id,
            "period": "2028-04",
            "base_amount": 500000,
        })
        self.assertEqual(created.status_code, 200, created.text)
        invoice_id = created.json()["id"]

        barrier = threading.Barrier(2)

        def submit_payment():
            thread_client = TestClient(app)
            headers = get_auth_headers("admin")
            barrier.wait(timeout=5)
            return thread_client.post(
                "/tuition/payments",
                headers=headers,
                json={
                    "invoice_id": invoice_id,
                    "student_id": self.student_a_id,
                    "amount": 500000,
                    "method": "transfer",
                },
            )

        with ThreadPoolExecutor(max_workers=2) as executor:
            responses = list(executor.map(lambda _: submit_payment(), range(2)))

        statuses = sorted(res.status_code for res in responses)
        self.assertEqual(statuses, [200, 400], [r.text for r in responses])

        payments = self.client.get(f"/tuition/payments?invoice_id={invoice_id}").json()
        self.assertEqual(len(payments), 1)
        invoice = self.client.get(f"/tuition/invoices/{invoice_id}").json()
        self.assertEqual(invoice["total_paid"], 500000)
        self.assertEqual(invoice["remaining"], 0)
        self.assertEqual(invoice["status"], "paid")

    def test_11_concurrent_mark_paid_intent_creates_single_payment(self):
        """Simultaneous mark-paid requests on one pending intent must create only 1 payment."""
        import threading
        from concurrent.futures import ThreadPoolExecutor
        from app.models.tuition import TuitionPaymentIntent

        created = self.client.post("/tuition/invoices", json={
            "student_id": self.student_b_id,
            "class_id": self.class_id,
            "period": "2028-05",
            "base_amount": 450000,
        })
        self.assertEqual(created.status_code, 200, created.text)
        invoice_id = created.json()["id"]

        intent_res = self.client.post("/tuition/payment-intents", json={
            "invoice_id": invoice_id,
            "amount": 450000,
            "provider": "test_gateway",
        })
        self.assertEqual(intent_res.status_code, 200, intent_res.text)
        token = intent_res.json()["token"]

        try:
            barrier = threading.Barrier(2)

            def submit_mark_paid(idx: int):
                thread_client = TestClient(app)
                headers = get_auth_headers("admin")
                barrier.wait(timeout=5)
                return thread_client.post(
                    f"/tuition/payment-intents/{token}/mark-paid",
                    headers=headers,
                    json={
                        "external_reference": f"RACE-REF-{idx}",
                        "confirmed_amount": 450000,
                    },
                )

            with ThreadPoolExecutor(max_workers=2) as executor:
                responses = list(executor.map(submit_mark_paid, [1, 2]))

            for res in responses:
                self.assertIn(res.status_code, (200, 400, 409), res.text)
            self.assertEqual(sum(1 for res in responses if res.status_code == 200), 2 if all(res.status_code == 200 for res in responses) else 1)

            payments = self.client.get(f"/tuition/payments?invoice_id={invoice_id}").json()
            self.assertEqual(len(payments), 1)
            invoice = self.client.get(f"/tuition/invoices/{invoice_id}").json()
            self.assertEqual(invoice["total_paid"], 450000)
            self.assertEqual(invoice["remaining"], 0)
        finally:
            db = SessionLocal()
            try:
                db.query(TuitionPaymentIntent).filter(TuitionPaymentIntent.invoice_id == invoice_id).delete(synchronize_session=False)
                db.commit()
            finally:
                db.close()

    def test_12_decimal_precision_and_unmasked_overpayment_remaining(self):
        """Decimal recalculation avoids float drift and exposes negative overpayment remaining."""
        from decimal import Decimal
        from app.routes.tuition_shared import _recalculate_invoice
        from app.utils.time import utc_now

        db = SessionLocal()
        inv = None
        try:
            inv = TuitionInvoice(
                student_id=self.student_a_id,
                class_id=self.class_id,
                period="2028-06",
                base_amount=Decimal("100000.00"),
                discount=Decimal("0.00"),
                surcharge=Decimal("0.00"),
                total_due=Decimal("100000.00"),
                total_paid=Decimal("0.00"),
                remaining=Decimal("100000.00"),
                status="unpaid",
            )
            db.add(inv)
            db.flush()
            now = utc_now()
            db.add_all([
                TuitionPayment(
                    invoice_id=inv.id,
                    student_id=self.student_a_id,
                    amount=Decimal("150000.10"),
                    payment_date=now,
                    method="transfer",
                ),
                TuitionPayment(
                    invoice_id=inv.id,
                    student_id=self.student_a_id,
                    amount=Decimal("149999.90"),
                    payment_date=now,
                    method="transfer",
                ),
            ])
            _recalculate_invoice(inv, db, allow_overpayment=True)
            self.assertEqual(Decimal(str(inv.total_paid)), Decimal("300000.00"))
            self.assertEqual(Decimal(str(inv.remaining)), Decimal("-200000.00"))
            self.assertEqual(inv.status, "paid")
            db.rollback()
        finally:
            db.close()
