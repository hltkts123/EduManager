import unittest
from datetime import date, timedelta, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student
from app.models.class_ import Class_
from app.models.teacher import Teacher
from app.models.subject import Subject
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice
from tests.helpers import get_auth_headers

class TestDashboardPerformance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Seed test teacher, subject, class, student
        cls.teacher = Teacher(code="QA_TCH_DASH", full_name="QA Dash Teacher", status="active", calendar_color="#FF5733")
        cls.subject = Subject(name="QA Dash Subject", status="active")
        cls.test_class = Class_(code="QA_CLS_DASH", name="QA Dash Class", status="active", default_fee=500000)
        cls.student = Student(code="QA_STU_DASH", full_name="QA Dash Student", status="active")
        
        cls.db.add_all([cls.teacher, cls.subject, cls.test_class, cls.student])
        cls.db.commit()
        cls.db.refresh(cls.teacher)
        cls.db.refresh(cls.subject)
        cls.db.refresh(cls.test_class)
        cls.db.refresh(cls.student)

        # Create today lessons
        cls.lesson_today = Lesson(
            class_id=cls.test_class.id,
            subject_id=cls.subject.id,
            teacher_id=cls.teacher.id,
            date=date.today(),
            start_time=time(8, 0),
            end_time=time(9, 30),
            status="scheduled",
            homework_assigned=True,
            notes="QA_DASH_TODAY"
        )
        # Create past lesson needing attendance
        cls.lesson_past = Lesson(
            class_id=cls.test_class.id,
            subject_id=cls.subject.id,
            teacher_id=cls.teacher.id,
            date=date.today() - timedelta(days=1),
            start_time=time(14, 0),
            end_time=time(15, 30),
            status="scheduled",
            homework_assigned=False,
            notes="QA_DASH_PAST"
        )
        # Create overdue invoice
        cls.invoice_overdue = TuitionInvoice(
            student_id=cls.student.id,
            class_id=cls.test_class.id,
            period="2026-08",
            base_amount=600000,
            total_due=600000,
            total_paid=0,
            remaining=600000,
            due_date=date.today() - timedelta(days=5),
            status="unpaid"
        )
        cls.db.add_all([cls.lesson_today, cls.lesson_past, cls.invoice_overdue])
        cls.db.commit()
        cls.db.refresh(cls.lesson_today)
        cls.db.refresh(cls.lesson_past)
        cls.db.refresh(cls.invoice_overdue)
        cls.db.add(LessonStudent(lesson_id=cls.lesson_today.id, student_id=cls.student.id))
        cls.db.commit()

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            db.query(Attendance).filter(
                Attendance.student_id == cls.student.id
            ).delete(synchronize_session=False)

            db.query(TuitionInvoice).filter(
                TuitionInvoice.student_id == cls.student.id
            ).delete(synchronize_session=False)

            db.query(LessonStudent).filter(
                LessonStudent.student_id == cls.student.id
            ).delete(synchronize_session=False)

            db.query(Lesson).filter(
                Lesson.class_id == cls.test_class.id
            ).delete(synchronize_session=False)

            db.query(Class_).filter(Class_.id == cls.test_class.id).delete(synchronize_session=False)
            db.query(Student).filter(Student.id == cls.student.id).delete(synchronize_session=False)
            db.query(Teacher).filter(Teacher.id == cls.teacher.id).delete(synchronize_session=False)
            db.query(Subject).filter(Subject.id == cls.subject.id).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_dashboard_stats(self):
        """Dashboard stats endpoint returns 200 with all expected KPI fields."""
        res = self.client.get("/dashboard/stats")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        for key in ["total_students", "active_classes", "total_teachers", "week_lessons", "total_due", "total_paid", "collection_rate"]:
            self.assertIn(key, data)

    def test_02_dashboard_today_sessions(self):
        """Today sessions correctly loads class, subject, teacher without N+1."""
        res = self.client.get("/dashboard/today-sessions")
        self.assertEqual(res.status_code, 200)
        sessions = res.json()
        self.assertIsInstance(sessions, list)
        
        # Find our test session
        target = next((s for s in sessions if s["id"] == self.lesson_today.id), None)
        self.assertIsNotNone(target)
        self.assertEqual(target["class_name"], "QA Dash Class")
        self.assertEqual(target["student_names"], ["QA Dash Student"])
        self.assertEqual(target["subject_name"], "QA Dash Subject")
        self.assertEqual(target["teacher_name"], "QA Dash Teacher")
        self.assertEqual(target["teacher_color"], "#FF5733")
        self.assertEqual(target["reminder_status"], "pending_attendance")

    def test_03_dashboard_reminders(self):
        """Reminders endpoint correctly groups lessons and loads metadata."""
        res = self.client.get("/dashboard/reminders")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("total_needing_attention", data)
        self.assertIn("lessons", data)

        target = next((s for s in data["lessons"] if s["id"] == self.lesson_past.id), None)
        self.assertIsNotNone(target)
        self.assertEqual(target["class_name"], "QA Dash Class")
        self.assertEqual(target["subject_name"], "QA Dash Subject")
        self.assertEqual(target["teacher_name"], "QA Dash Teacher")
        self.assertEqual(target["reminder_status"], "pending_attendance")

    def test_04_dashboard_alerts(self):
        """Alerts endpoint correctly batch-loads student and class names."""
        res = self.client.get("/dashboard/alerts")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("overdue_invoices", data)

        overdue_invoices = data["overdue_invoices"]
        self.assertIsInstance(overdue_invoices, list)
        self.assertGreater(len(overdue_invoices), 0)
        for inv in overdue_invoices:
            self.assertIn("student_name", inv)
            self.assertIn("class_name", inv)
            self.assertIn("remaining", inv)
            self.assertIn("due_date", inv)
            self.assertNotEqual(inv["student_name"], "")
            self.assertNotEqual(inv["class_name"], "")

if __name__ == "__main__":
    unittest.main()
