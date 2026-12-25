import unittest
from datetime import datetime, timedelta, date, time
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.user import User
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher, TeacherSubject, TeacherGrade
from app.models.class_ import Class_, ClassTeacher, ClassSubject, ClassGrade
from app.models.subject import Subject, SubjectGrade
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.middleware.auth import create_access_token

client = TestClient(app)

class TestEduManagerQA(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = SessionLocal()
        cls.admin_token = create_access_token({"sub": "admin"})
        cls.headers = {"Authorization": f"Bearer {cls.admin_token}"}
        client.headers.update(cls.headers)

        # Create active test class
        c_res = client.post("/classes", json={"name": "QA_Retest_Class_General", "default_fee": 500000})
        cls.test_class_id = c_res.json()["id"]

        # Create active student in test class
        s_res = client.post("/students", json={
            "full_name": "QA_Retest_Student_InClass",
            "class_ids": [cls.test_class_id],
            "notes": "QA_Retest_"
        })
        cls.test_student_id = s_res.json()["id"]

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            student_ids = [s.id for s in db.query(Student.id).filter(
                (Student.notes.like("%QA_Retest_%")) | (Student.full_name.like("%QA_Retest_%"))
            ).all()]
            class_ids = [c.id for c in db.query(Class_.id).filter(
                Class_.name.like("%QA_Retest_%")
            ).all()]
            teacher_ids = [t.id for t in db.query(Teacher.id).filter(
                Teacher.full_name.like("%QA_Retest_%")
            ).all()]
            subject_ids = [s.id for s in db.query(Subject.id).filter(
                Subject.name.like("%QA_Retest_%")
            ).all()]

            inv_ids = [i.id for i in db.query(TuitionInvoice.id).filter(
                (TuitionInvoice.notes.like("%QA_Retest_%")) | 
                (TuitionInvoice.student_id.in_(student_ids)) | 
                (TuitionInvoice.class_id.in_(class_ids))
            ).all()]

            db.query(TuitionPayment).filter(
                (TuitionPayment.content.like("%QA_Retest_%")) | 
                (TuitionPayment.notes.like("%QA_Retest_%")) |
                (TuitionPayment.invoice_id.in_(inv_ids)) | 
                (TuitionPayment.student_id.in_(student_ids))
            ).delete(synchronize_session=False)

            db.query(TuitionInvoice).filter(TuitionInvoice.id.in_(inv_ids)).delete(synchronize_session=False)
            db.query(Attendance).filter(Attendance.student_id.in_(student_ids)).delete(synchronize_session=False)
            db.query(LessonStudent).filter(LessonStudent.student_id.in_(student_ids)).delete(synchronize_session=False)
            db.query(StudentClass).filter(
                (StudentClass.student_id.in_(student_ids)) | (StudentClass.class_id.in_(class_ids))
            ).delete(synchronize_session=False)

            db.query(Lesson).filter(
                (Lesson.class_id.in_(class_ids)) | (Lesson.teacher_id.in_(teacher_ids)) | (Lesson.subject_id.in_(subject_ids))
            ).delete(synchronize_session=False)

            db.query(TeacherSubject).filter(
                (TeacherSubject.teacher_id.in_(teacher_ids)) | (TeacherSubject.subject_id.in_(subject_ids))
            ).delete(synchronize_session=False)
            db.query(TeacherGrade).filter(TeacherGrade.teacher_id.in_(teacher_ids)).delete(synchronize_session=False)
            db.query(SubjectGrade).filter(SubjectGrade.subject_id.in_(subject_ids)).delete(synchronize_session=False)

            db.query(ClassTeacher).filter(
                (ClassTeacher.class_id.in_(class_ids)) | (ClassTeacher.teacher_id.in_(teacher_ids))
            ).delete(synchronize_session=False)
            db.query(ClassSubject).filter(
                (ClassSubject.class_id.in_(class_ids)) | (ClassSubject.subject_id.in_(subject_ids))
            ).delete(synchronize_session=False)
            db.query(ClassGrade).filter(ClassGrade.class_id.in_(class_ids)).delete(synchronize_session=False)

            db.query(Student).filter(Student.id.in_(student_ids)).delete(synchronize_session=False)
            db.query(Class_).filter(Class_.id.in_(class_ids)).delete(synchronize_session=False)
            db.query(Teacher).filter(Teacher.id.in_(teacher_ids)).delete(synchronize_session=False)
            db.query(Subject).filter(Subject.id.in_(subject_ids)).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    # ==================== BUG-001: Bulk tuition creation ====================
    def test_bug001_bulk_tuition_creation(self):
        # 1. Reject <= 0 base_amount (Pydantic validator raises 422)
        res = client.post("/tuition/bulk-create", json={
            "class_id": self.test_class_id,
            "period": "2026-10",
            "base_amount": -50000,
            "due_date": "2026-10-15"
        })
        self.assertEqual(res.status_code, 422)

        # 2. Reject non-existent class (returns 404)
        res = client.post("/tuition/bulk-create", json={
            "class_id": 999999,
            "period": "2026-10",
            "base_amount": 500000,
            "due_date": "2026-10-15"
        })
        self.assertEqual(res.status_code, 404)

        # 3. Create bulk tuition successfully with valid base_amount
        res = client.post("/tuition/bulk-create", json={
            "class_id": self.test_class_id,
            "period": "2026-11",
            "base_amount": 600000,
            "due_date": "2026-11-20",
            "notes": "QA_Retest_"
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("count", data)
        self.assertIn("message", data)

    # ==================== BUG-002: Student-Class relationship preservation ====================
    def test_bug002_student_class_link_preserved(self):
        st_res = client.post("/students", json={
            "full_name": "QA_Retest_Student_002",
            "gender": "male",
            "grade": 10,
            "status": "active",
            "class_ids": [self.test_class_id],
            "notes": "QA_Retest_init"
        })
        self.assertEqual(st_res.status_code, 200)
        st_id = st_res.json()["id"]

        cls_res = client.get(f"/students/{st_id}/classes")
        self.assertEqual(cls_res.status_code, 200)
        cls_ids = [c["id"] for c in cls_res.json()]
        self.assertIn(self.test_class_id, cls_ids)

        # Update only scalar field (notes) without specifying class_ids
        up_res = client.put(f"/students/{st_id}", json={
            "notes": "QA_Retest_updated_scalar"
        })
        self.assertEqual(up_res.status_code, 200)

        cls_res2 = client.get(f"/students/{st_id}/classes")
        cls_ids2 = [c["id"] for c in cls_res2.json()]
        self.assertIn(self.test_class_id, cls_ids2, "Class link was lost on scalar update!")

    # ==================== BUG-003: Subject soft delete & Trash ====================
    def test_bug003_subject_trash_and_restore(self):
        unique_name = f"QA_Retest_Subj_{int(datetime.now().timestamp() * 1000)}"
        sbj_res = client.post("/subjects", json={
            "name": unique_name,
            "notes": "QA_Retest_"
        })
        self.assertEqual(sbj_res.status_code, 200)
        sbj_id = sbj_res.json()["id"]

        del_res = client.delete(f"/subjects/{sbj_id}")
        self.assertEqual(del_res.status_code, 200)

        trash_res = client.get("/trash")
        self.assertEqual(trash_res.status_code, 200)
        trash_data = trash_res.json()
        subject_ids_in_trash = [s["id"] for s in trash_data.get("subjects", [])]
        self.assertIn(sbj_id, subject_ids_in_trash)

        restore_res = client.post(f"/trash/restore/subjects/{sbj_id}")
        self.assertEqual(restore_res.status_code, 200)

        active_res = client.get(f"/subjects/{sbj_id}")
        self.assertEqual(active_res.status_code, 200)
        self.assertIsNone(active_res.json().get("deleted_at"))

    # ==================== BUG-004: Class negative fee validation ====================
    def test_bug004_class_negative_fee(self):
        res = client.post("/classes", json={
            "name": "QA_Retest_Class_NegFee",
            "default_fee": -50000
        })
        self.assertEqual(res.status_code, 400)

    # ==================== BUG-005: Phone number validation ====================
    def test_bug005_phone_validation(self):
        res = client.post("/students", json={
            "full_name": "QA_Retest_BadPhone",
            "student_phone": "0912abc345"
        })
        self.assertEqual(res.status_code, 422)

        res2 = client.post("/teachers", json={
            "full_name": "QA_Retest_BadPhoneTeacher",
            "phone": "-123456789"
        })
        self.assertEqual(res2.status_code, 422)

    # ==================== BUG-006: Duplicate subject name rejection ====================
    def test_bug006_duplicate_subject(self):
        u_name = f"QA_Retest_Unique_{int(datetime.now().timestamp() * 1000)}"
        client.post("/subjects", json={"name": u_name, "notes": "QA_Retest_"})
        res = client.post("/subjects", json={"name": u_name.lower(), "notes": "QA_Retest_"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("đã tồn tại", res.json()["detail"].lower())

    # ==================== BUG-007: Soft delete historical preservation ====================
    def test_bug007_soft_deleted_entity_lookup(self):
        st_res = client.post("/students", json={"full_name": "QA_Retest_HistoryStudent", "notes": "QA_Retest_"})
        st_id = st_res.json()["id"]
        client.delete(f"/students/{st_id}")

        list_normal = client.get("/students", params={"limit": 9999}).json()["data"]
        self.assertNotIn(st_id, [s["id"] for s in list_normal])

        list_all = client.get("/students", params={"limit": 9999, "include_deleted": True}).json()["data"]
        deleted_st = next((s for s in list_all if s["id"] == st_id), None)
        self.assertIsNotNone(deleted_st)
        self.assertIsNotNone(deleted_st.get("deleted_at"))

    # ==================== AREA 1: Authentication ====================
    def test_auth_login_success(self):
        res = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(res.status_code, 200)
        self.assertIn("access_token", res.json())
        self.assertEqual(res.json()["user"]["role"], "admin")

    def test_auth_login_roles_success(self):
        for role_user in ["teacher_test", "accountant_test", "staff_test"]:
            res = client.post("/auth/login", json={"username": role_user, "password": "testpassword123"})
            self.assertEqual(res.status_code, 200, f"Failed login for {role_user}")

    def test_auth_login_wrong_password(self):
        res = client.post("/auth/login", json={"username": "admin", "password": "wrongpass"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("không đúng", res.json()["detail"].lower())

    def test_auth_disabled_account(self):
        res = client.post("/auth/login", json={"username": "disabled_test", "password": "testpassword123"})
        self.assertEqual(res.status_code, 403)
        self.assertIn("vô hiệu hóa", res.json()["detail"].lower())

    def test_auth_expired_token(self):
        expired_token = create_access_token({"sub": "admin"}, expires_delta=timedelta(seconds=-10))
        res = client.get("/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
        self.assertEqual(res.status_code, 401)

    # ==================== AREA 4: Finance & Payment chain ====================
    def test_payment_full_chain(self):
        st = client.post("/students", json={"full_name": "QA_Retest_FinanceStudent", "notes": "QA_Retest_"}).json()
        st_id = st["id"]

        inv = client.post("/tuition/invoices", json={
            "student_id": st_id,
            "class_id": self.test_class_id,
            "period": "2026-12",
            "base_amount": 1000000,
            "due_date": "2026-12-25",
            "notes": "QA_Retest_"
        }).json()
        inv_id = inv["id"]
        self.assertEqual(inv["total_due"], 1000000)
        self.assertEqual(inv["remaining"], 1000000)
        self.assertEqual(inv["status"], "unpaid")

        # Negative payment rejection (Pydantic gt=0 gives 422)
        p_neg = client.post("/tuition/payments", json={
            "invoice_id": inv_id,
            "student_id": st_id,
            "amount": -50000,
            "method": "transfer",
            "content": "QA_Retest_Neg"
        })
        self.assertIn(p_neg.status_code, [400, 422])

        # Exceeding remaining amount rejection
        p_over = client.post("/tuition/payments", json={
            "invoice_id": inv_id,
            "student_id": st_id,
            "amount": 1500000,
            "method": "transfer",
            "content": "QA_Retest_Over"
        })
        self.assertEqual(p_over.status_code, 400)
        self.assertIn("vượt quá", p_over.json()["detail"].lower())

        # Partial payment: 400,000
        p1 = client.post("/tuition/payments", json={
            "invoice_id": inv_id,
            "student_id": st_id,
            "amount": 400000,
            "method": "transfer",
            "content": "QA_Retest_Payment1",
            "notes": "QA_Retest_"
        })
        self.assertEqual(p1.status_code, 200)

        inv_check1 = client.get(f"/tuition/invoices/{inv_id}").json()
        self.assertEqual(inv_check1["total_paid"], 400000)
        self.assertEqual(inv_check1["remaining"], 600000)
        self.assertEqual(inv_check1["status"], "partial")

        # Full payment of remainder: 600,000
        p2 = client.post("/tuition/payments", json={
            "invoice_id": inv_id,
            "student_id": st_id,
            "amount": 600000,
            "method": "cash",
            "content": "QA_Retest_Payment2",
            "notes": "QA_Retest_"
        })
        self.assertEqual(p2.status_code, 200)

        inv_check2 = client.get(f"/tuition/invoices/{inv_id}").json()
        self.assertEqual(inv_check2["total_paid"], 1000000)
        self.assertEqual(inv_check2["remaining"], 0)
        self.assertEqual(inv_check2["status"], "paid")

    # ==================== AREA 5: Trash E2E ====================
    def test_trash_e2e_student_class_teacher(self):
        # 1. Student
        s = client.post("/students", json={"full_name": "QA_Retest_Trash_S", "notes": "QA_Retest_"}).json()
        client.delete(f"/students/{s['id']}")
        res_r_s = client.post(f"/trash/restore/students/{s['id']}")
        self.assertEqual(res_r_s.status_code, 200)

        # 2. Class
        c = client.post("/classes", json={"name": "QA_Retest_Trash_C", "default_fee": 500000}).json()
        client.delete(f"/classes/{c['id']}")
        res_r_c = client.post(f"/trash/restore/classes/{c['id']}")
        self.assertEqual(res_r_c.status_code, 200)

        # 3. Teacher
        t = client.post("/teachers", json={"full_name": "QA_Retest_Trash_T"}).json()
        client.delete(f"/teachers/{t['id']}")
        res_r_t = client.post(f"/trash/restore/teachers/{t['id']}")
        self.assertEqual(res_r_t.status_code, 200)

    # ==================== AREA 6: Timetable validation ====================
    def test_timetable_end_before_start(self):
        res = client.post("/lessons", json={
            "class_id": self.test_class_id,
            "date": "2026-10-01",
            "start_time": "10:00:00",
            "end_time": "08:00:00",
            "periods": 2
        })
        # Check that invalid time order returns 400 or 422 (never 200)
        self.assertIn(res.status_code, [400, 422])

if __name__ == "__main__":
    unittest.main()
