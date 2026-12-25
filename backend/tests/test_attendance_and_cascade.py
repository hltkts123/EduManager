import unittest
from datetime import date, datetime, timedelta, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from tests.helpers import get_auth_headers

class TestAttendanceAndCascade(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Create QA Class
        cls.test_class = Class_(
            code="QA_CLS_ATT",
            name="QA Attendance Class",
            default_fee=1000000
        )
        cls.db.add(cls.test_class)
        cls.db.commit()
        cls.db.refresh(cls.test_class)

        # Create QA Students
        cls.student_in_class = Student(
            code="QA_STU_ATT1",
            full_name="QA Student Attendance In Class",
            status="active"
        )
        cls.student_outsider = Student(
            code="QA_STU_ATT2",
            full_name="QA Student Attendance Outsider",
            status="active"
        )
        cls.student_cascade = Student(
            code="QA_STU_ATT3",
            full_name="QA Student Cascade Delete",
            status="active"
        )
        cls.db.add_all([cls.student_in_class, cls.student_outsider, cls.student_cascade])
        cls.db.commit()
        cls.db.refresh(cls.student_in_class)
        cls.db.refresh(cls.student_outsider)
        cls.db.refresh(cls.student_cascade)

        # Enroll student_in_class and student_cascade in class
        cls.db.add_all([
            StudentClass(student_id=cls.student_in_class.id, class_id=cls.test_class.id, status="active"),
            StudentClass(student_id=cls.student_cascade.id, class_id=cls.test_class.id, status="active"),
        ])
        cls.db.commit()

        # Create valid scheduled lesson
        cls.lesson_valid = Lesson(
            class_id=cls.test_class.id,
            date=date.today(),
            start_time=time(14, 0),
            end_time=time(15, 30),
            status="scheduled",
            notes="QA_LESSON_VALID"
        )
        # Create cancelled lesson
        cls.lesson_cancelled = Lesson(
            class_id=cls.test_class.id,
            date=date.today(),
            start_time=time(16, 0),
            end_time=time(17, 30),
            status="cancelled",
            notes="QA_LESSON_CANCELLED"
        )
        cls.db.add_all([cls.lesson_valid, cls.lesson_cancelled])
        cls.db.commit()
        cls.db.refresh(cls.lesson_valid)
        cls.db.refresh(cls.lesson_cancelled)

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            # Clean up all QA records
            db.query(TuitionPayment).filter(
                TuitionPayment.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("QA_%"))
                )
            ).delete(synchronize_session=False)

            db.query(TuitionInvoice).filter(
                TuitionInvoice.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("QA_%"))
                )
            ).delete(synchronize_session=False)

            db.query(Attendance).filter(
                Attendance.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("QA_%"))
                )
            ).delete(synchronize_session=False)

            db.query(LessonStudent).filter(
                LessonStudent.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("QA_%"))
                )
            ).delete(synchronize_session=False)

            db.query(StudentClass).filter(
                StudentClass.student_id.in_(
                    db.query(Student.id).filter(Student.code.like("QA_%"))
                )
            ).delete(synchronize_session=False)

            db.query(Lesson).filter(Lesson.class_id == cls.test_class.id).delete(synchronize_session=False)
            db.query(Class_).filter(Class_.id == cls.test_class.id).delete(synchronize_session=False)
            db.query(Student).filter(Student.code.like("QA_%")).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_valid_attendance_success(self):
        """Attendance submission succeeds for valid lesson and enrolled student."""
        res = self.client.post("/attendance/bulk", json={
            "lesson_id": self.lesson_valid.id,
            "records": [
                {"student_id": self.student_in_class.id, "status": "present", "notes": "On time"}
            ]
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["status"], "present")

    def test_02_attendance_for_cancelled_lesson_rejected(self):
        """Attendance submission for cancelled lesson must return 400 Bad Request."""
        res = self.client.post("/attendance/bulk", json={
            "lesson_id": self.lesson_cancelled.id,
            "records": [
                {"student_id": self.student_in_class.id, "status": "present"}
            ]
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("hủy", res.json()["detail"].lower())

    def test_03_attendance_for_outsider_student_rejected(self):
        """Attendance submission for student not in class/lesson must return 400 Bad Request."""
        res = self.client.post("/attendance/bulk", json={
            "lesson_id": self.lesson_valid.id,
            "records": [
                {"student_id": self.student_outsider.id, "status": "present"}
            ]
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn(str(self.student_outsider.id), res.json()["detail"])

    def test_04_cascade_soft_delete_student(self):
        """Soft deleting student must withdraw enrollments, soft-delete future lessons & unpaid invoices, keep past attendance."""
        db = SessionLocal()
        try:
            # 1. Add future lesson and enroll student_cascade
            future_date = date.today() + timedelta(days=7)
            future_lesson = Lesson(
                class_id=self.test_class.id,
                date=future_date,
                start_time=time(9, 0),
                end_time=time(10, 30),
                status="scheduled",
                notes="QA_FUTURE_LESSON"
            )
            db.add(future_lesson)
            db.commit()
            db.refresh(future_lesson)

            ls = LessonStudent(lesson_id=future_lesson.id, student_id=self.student_cascade.id)
            db.add(ls)

            # 2. Add unpaid and paid invoices
            inv_unpaid = TuitionInvoice(
                student_id=self.student_cascade.id,
                class_id=self.test_class.id,
                period="2026-09",
                base_amount=500000,
                total_due=500000,
                total_paid=0,
                remaining=500000,
                status="unpaid"
            )
            inv_paid = TuitionInvoice(
                student_id=self.student_cascade.id,
                class_id=self.test_class.id,
                period="2026-08",
                base_amount=500000,
                total_due=500000,
                total_paid=500000,
                remaining=0,
                status="paid"
            )
            # 3. Add past attendance record
            past_att = Attendance(
                lesson_id=self.lesson_valid.id,
                student_id=self.student_cascade.id,
                status="present"
            )
            db.add_all([inv_unpaid, inv_paid, past_att])
            db.commit()
            db.refresh(ls)
            db.refresh(inv_unpaid)
            db.refresh(inv_paid)
            db.refresh(past_att)
            inv_unpaid_id = inv_unpaid.id
            inv_paid_id = inv_paid.id
            ls_id = ls.id
            past_att_id = past_att.id

            # Call soft delete endpoint
            del_res = self.client.delete(f"/students/{self.student_cascade.id}")
            self.assertEqual(del_res.status_code, 200)

            # Verification in fresh session
            db.expire_all()
            # Student soft-deleted
            stu = db.query(Student).filter(Student.id == self.student_cascade.id).first()
            self.assertIsNotNone(stu.deleted_at)

            # Enrollment withdrawn
            sc = db.query(StudentClass).filter(
                StudentClass.student_id == self.student_cascade.id,
                StudentClass.class_id == self.test_class.id
            ).first()
            self.assertEqual(sc.status, "withdrawn")
            self.assertIsNotNone(sc.deleted_at)

            # Future lesson assignment soft-deleted
            ls_record = db.query(LessonStudent).filter(LessonStudent.id == ls_id).first()
            self.assertIsNotNone(ls_record.deleted_at)

            # Unpaid invoice soft-deleted
            unpaid_rec = db.query(TuitionInvoice).filter(TuitionInvoice.id == inv_unpaid_id).first()
            self.assertIsNotNone(unpaid_rec.deleted_at)

            # Paid invoice preserved (not soft-deleted)
            paid_rec = db.query(TuitionInvoice).filter(TuitionInvoice.id == inv_paid_id).first()
            self.assertIsNone(paid_rec.deleted_at)

            # Past attendance preserved
            att_rec = db.query(Attendance).filter(Attendance.id == past_att_id).first()
            self.assertIsNone(att_rec.deleted_at)

            # Test permanent delete from trash must be rejected (HTTP 400) due to protected history
            perm_res = self.client.delete(f"/trash/permanent/students/{self.student_cascade.id}")
            self.assertEqual(perm_res.status_code, 400)
            detail = perm_res.json().get("detail", "")
            self.assertTrue(
                any(term in detail for term in ["điểm danh", "học phí", "thanh toán"]),
                f"Lý do từ chối phải nêu lịch sử điểm danh hoặc học phí/thanh toán, nhận được: {detail}"
            )

            # Verification in fresh session: protected entities remain intact after rejection
            db.expire_all()
            # 1. Student is still in database
            self.assertIsNotNone(db.query(Student).filter(Student.id == self.student_cascade.id).first())
            # 2. Paid invoice is still present and active
            paid_rec = db.query(TuitionInvoice).filter(TuitionInvoice.id == inv_paid_id).first()
            self.assertIsNotNone(paid_rec)
            self.assertIsNone(paid_rec.deleted_at)
            # 3. Attendance history is still present and active
            att_rec = db.query(Attendance).filter(Attendance.id == past_att_id).first()
            self.assertIsNotNone(att_rec)
            self.assertIsNone(att_rec.deleted_at)
            # 4. Soft-deleted unpaid invoice retains its soft-deleted state
            unpaid_rec = db.query(TuitionInvoice).filter(TuitionInvoice.id == inv_unpaid_id).first()
            self.assertIsNotNone(unpaid_rec)
            self.assertIsNotNone(unpaid_rec.deleted_at)

            # Clean future lesson and temporary records created in this test
            db.query(Attendance).filter(Attendance.id == past_att_id).delete(synchronize_session=False)
            db.query(TuitionInvoice).filter(TuitionInvoice.id.in_([inv_unpaid_id, inv_paid_id])).delete(synchronize_session=False)
            db.query(LessonStudent).filter(LessonStudent.id == ls_id).delete(synchronize_session=False)
            db.query(Lesson).filter(Lesson.id == future_lesson.id).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_05_bulk_delete_cascade(self):
        """Bulk delete soft-deletes students and cascades to class enrollments."""
        db = SessionLocal()
        try:
            s1 = Student(code="QA_BULK1", full_name="QA Bulk 1", status="active")
            s2 = Student(code="QA_BULK2", full_name="QA Bulk 2", status="active")
            db.add_all([s1, s2])
            db.commit()
            db.refresh(s1)
            db.refresh(s2)

            db.add_all([
                StudentClass(student_id=s1.id, class_id=self.test_class.id, status="active"),
                StudentClass(student_id=s2.id, class_id=self.test_class.id, status="active")
            ])
            db.commit()

            res = self.client.post("/students/bulk-delete", json=[s1.id, s2.id])
            self.assertEqual(res.status_code, 200)

            db.expire_all()
            for s_id in [s1.id, s2.id]:
                st = db.query(Student).filter(Student.id == s_id).first()
                self.assertIsNotNone(st.deleted_at)
                sc = db.query(StudentClass).filter(StudentClass.student_id == s_id).first()
                self.assertEqual(sc.status, "withdrawn")
                self.assertIsNotNone(sc.deleted_at)

            # Permanent cleanup
            db.query(StudentClass).filter(StudentClass.student_id.in_([s1.id, s2.id])).delete(synchronize_session=False)
            db.query(Student).filter(Student.id.in_([s1.id, s2.id])).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

if __name__ == "__main__":
    unittest.main()
