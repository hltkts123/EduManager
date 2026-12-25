import unittest
from datetime import date, time, datetime, timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_, ClassTeacher, ClassSubject
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from tests.helpers import get_auth_headers
from app.utils.time import utc_now

class TestTuitionFeeTypes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Track created IDs for teardown cleanup
        cls.created_class_ids = []
        cls.created_student_ids = []
        cls.created_lesson_ids = []

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            if cls.created_student_ids:
                db.query(TuitionPayment).filter(
                    TuitionPayment.student_id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

                db.query(TuitionInvoice).filter(
                    TuitionInvoice.student_id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

                db.query(Attendance).filter(
                    Attendance.student_id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

                db.query(LessonStudent).filter(
                    LessonStudent.student_id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

                db.query(StudentClass).filter(
                    StudentClass.student_id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

            if cls.created_lesson_ids:
                db.query(Attendance).filter(
                    Attendance.lesson_id.in_(cls.created_lesson_ids)
                ).delete(synchronize_session=False)

                db.query(LessonStudent).filter(
                    LessonStudent.lesson_id.in_(cls.created_lesson_ids)
                ).delete(synchronize_session=False)

                db.query(Lesson).filter(
                    Lesson.id.in_(cls.created_lesson_ids)
                ).delete(synchronize_session=False)

            if cls.created_student_ids:
                db.query(Student).filter(
                    Student.id.in_(cls.created_student_ids)
                ).delete(synchronize_session=False)

            if cls.created_class_ids:
                db.query(Attendance).filter(
                    Attendance.lesson_id.in_(
                        db.query(Lesson.id).filter(Lesson.class_id.in_(cls.created_class_ids))
                    )
                ).delete(synchronize_session=False)

                db.query(LessonStudent).filter(
                    LessonStudent.lesson_id.in_(
                        db.query(Lesson.id).filter(Lesson.class_id.in_(cls.created_class_ids))
                    )
                ).delete(synchronize_session=False)

                db.query(Lesson).filter(
                    Lesson.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(LessonSeries).filter(
                    LessonSeries.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(ClassTeacher).filter(
                    ClassTeacher.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(ClassSubject).filter(
                    ClassSubject.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(StudentClass).filter(
                    StudentClass.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(TuitionPayment).filter(
                    TuitionPayment.invoice_id.in_(
                        db.query(TuitionInvoice.id).filter(TuitionInvoice.class_id.in_(cls.created_class_ids))
                    )
                ).delete(synchronize_session=False)

                db.query(TuitionInvoice).filter(
                    TuitionInvoice.class_id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

                db.query(Class_).filter(
                    Class_.id.in_(cls.created_class_ids)
                ).delete(synchronize_session=False)

            db.commit()
        except Exception as e:
            db.rollback()
            raise e
        finally:
            db.close()

    def test_01_create_class_without_fee_rejected(self):
        """Form/API create class with no fee or non-positive fee must be rejected with 400."""
        res = self.client.post("/classes", json={
            "name": "QA_CLS_NO_FEE",
            "mode": "offline",
            "status": "active"
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # With positive fee succeeds
        res_ok = self.client.post("/classes", json={
            "name": "QA_CLS_WITH_FEE",
            "default_fee": 600000,
            "status": "active"
        })
        self.assertEqual(res_ok.status_code, 200)
        data = res_ok.json()
        self.created_class_ids.append(data["id"])
        self.assertEqual(data["default_fee"], 600000)

    def test_02_invoice_creation_rejects_missing_fee(self):
        """When class has no default fee and request has no base_amount, reject with 400."""
        # Create student and enroll in no-fee class
        cls_obj = Class_(code="QA_CLS_NOFEE_2", name="QA No Fee 2", default_fee=None, fee_type="monthly")
        stu_obj = Student(code="QA_STU_NOFEE_1", full_name="QA Student No Fee", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        sc = StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active")
        self.db.add(sc)
        self.db.commit()

        # Preview without fee should fail
        preview_res = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        })
        self.assertEqual(preview_res.status_code, 400)
        self.assertIn("chưa có học phí mặc định", preview_res.json()["detail"])

        # Bulk create without fee should fail
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        })
        self.assertEqual(create_res.status_code, 400)
        self.assertIn("chưa có học phí mặc định", create_res.json()["detail"])

    def test_03_monthly_fee_independent_of_attendance(self):
        """Monthly fee charges fixed amount regardless of attendance (0, 1, or many)."""
        cls_obj = Class_(code="QA_CLS_MONTHLY", name="QA Monthly Class", default_fee=1200000, fee_type="monthly")
        stu_obj = Student(code="QA_STU_M1", full_name="QA Student Monthly", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        self.db.add(StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active"))
        self.db.commit()

        # Preview
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(prev["new_invoices_count"], 1)
        item = prev["items"][0]
        self.assertEqual(item["fee_type"], "monthly")
        self.assertEqual(item["unit_price"], 1200000)
        self.assertEqual(item["chargeable_count"], 1)
        self.assertEqual(item["calculated_amount"], 1200000)

        # Create
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(create_res["created_count"], 1)

        inv = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu_obj.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertIsNotNone(inv)
        self.assertEqual(float(inv.base_amount), 1200000.0)
        self.assertEqual(float(inv.total_due), 1200000.0)

    def test_04_per_session_fee_rules(self):
        """Per session fee charges only present, late. Excludes absent, excused, makeup, unrecorded, cancelled, deleted."""
        cls_obj = Class_(code="QA_CLS_SESSION", name="QA Session Class", default_fee=200000, fee_type="per_session")
        stu_obj = Student(code="QA_STU_S1", full_name="QA Student Session", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        self.db.add(StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active"))
        self.db.commit()

        # Lessons in 2026-09
        # 1. present -> charge
        l1 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 2), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 2. late -> charge
        l2 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 5), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 3. makeup -> NO (makeup not implemented/charged in P8-36)
        l3 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 9), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 4. absent -> NO
        l4 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 12), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 5. excused -> NO
        l5 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 16), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 6. unrecorded -> NO
        l6 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 19), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 7. cancelled lesson -> NO
        l7 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 23), start_time=time(8, 0), end_time=time(9, 30), status="cancelled")
        # 8. deleted lesson -> NO
        l8 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 26), start_time=time(8, 0), end_time=time(9, 30), status="scheduled", deleted_at=utc_now())
        # 9. out of period (August) -> NO
        l9 = Lesson(class_id=cls_obj.id, date=date(2026, 8, 30), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # 10. rescheduled lesson with valid attendance -> charge
        l10 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 28), start_time=time(8, 0), end_time=time(9, 30), status="rescheduled")
        # 11. rescheduled lesson without attendance -> NO
        l11 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 29), start_time=time(8, 0), end_time=time(9, 30), status="rescheduled")

        self.db.add_all([l1, l2, l3, l4, l5, l6, l7, l8, l9, l10, l11])
        self.db.commit()
        for l in [l1, l2, l3, l4, l5, l6, l7, l8, l9, l10, l11]:
            self.db.refresh(l)
            self.created_lesson_ids.append(l.id)

        # Attendances
        a1 = Attendance(lesson_id=l1.id, student_id=stu_obj.id, status="present")
        a2 = Attendance(lesson_id=l2.id, student_id=stu_obj.id, status="late")
        a3 = Attendance(lesson_id=l3.id, student_id=stu_obj.id, status="makeup")
        a4 = Attendance(lesson_id=l4.id, student_id=stu_obj.id, status="absent")
        a5 = Attendance(lesson_id=l5.id, student_id=stu_obj.id, status="excused")
        # l6 has no attendance
        a7 = Attendance(lesson_id=l7.id, student_id=stu_obj.id, status="present")
        a8 = Attendance(lesson_id=l8.id, student_id=stu_obj.id, status="present")
        a9 = Attendance(lesson_id=l9.id, student_id=stu_obj.id, status="present")
        a10 = Attendance(lesson_id=l10.id, student_id=stu_obj.id, status="present")
        # Soft-deleted duplicate attendance row for l1 (must NOT be double-counted),
        # while an active duplicate is rejected by uq_attendance_active_lesson_student.
        a1_deleted_dup = Attendance(
            lesson_id=l1.id,
            student_id=stu_obj.id,
            status="present",
            deleted_at=utc_now(),
        )

        self.db.add_all([a1, a2, a3, a4, a5, a7, a8, a9, a10, a1_deleted_dup])
        self.db.commit()

        # Check preview
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        item = prev["items"][0]
        self.assertEqual(item["fee_type"], "per_session")
        self.assertEqual(item["unit_price"], 200000)
        self.assertEqual(item["chargeable_count"], 3)  # l1 (present), l2 (late), l10 (present)
        self.assertEqual(item["calculated_amount"], 600000)  # 3 * 200,000
        self.assertEqual(item["calculation_basis"], "3 buổi học (present/late)")

        # Bulk create
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(create_res["created_count"], 1)

        inv = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu_obj.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertIsNotNone(inv)
        self.assertEqual(float(inv.base_amount), 600000.0)

    def test_05_per_period_fee_rules(self):
        """Per period fee multiplies unit price by sum of lesson.periods (defaulting to 1 if empty or < 1)."""
        cls_obj = Class_(code="QA_CLS_PERIOD", name="QA Period Class", default_fee=100000, fee_type="per_period")
        stu_obj = Student(code="QA_STU_P1", full_name="QA Student Period", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        self.db.add(StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active"))
        self.db.commit()

        # Lessons in 2026-09
        # 1. periods=2, present -> 2 periods
        l1 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 3), start_time=time(14, 0), end_time=time(15, 30), periods=2, status="scheduled")
        # 2. periods=3, late -> 3 periods
        l2 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 7), start_time=time(14, 0), end_time=time(15, 30), periods=3, status="scheduled")
        # 3. periods=1, present -> 1 period
        l3 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 10), start_time=time(14, 0), end_time=time(15, 30), periods=1, status="scheduled")
        # 4. periods=1, late -> 1 period
        l4 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 14), start_time=time(14, 0), end_time=time(15, 30), periods=1, status="scheduled")
        # 5. periods=4, absent -> 0 periods (not counted)
        l5 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 17), start_time=time(14, 0), end_time=time(15, 30), periods=4, status="scheduled")
        # 6. periods=2, makeup -> 0 periods (makeup not charged)
        l6 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 21), start_time=time(14, 0), end_time=time(15, 30), periods=2, status="scheduled")

        self.db.add_all([l1, l2, l3, l4, l5, l6])
        self.db.commit()
        for l in [l1, l2, l3, l4, l5, l6]:
            self.db.refresh(l)
            self.created_lesson_ids.append(l.id)

        self.db.add_all([
            Attendance(lesson_id=l1.id, student_id=stu_obj.id, status="present"),
            Attendance(lesson_id=l2.id, student_id=stu_obj.id, status="late"),
            Attendance(lesson_id=l3.id, student_id=stu_obj.id, status="present"),
            Attendance(lesson_id=l4.id, student_id=stu_obj.id, status="late"),
            Attendance(lesson_id=l5.id, student_id=stu_obj.id, status="absent"),
            Attendance(lesson_id=l6.id, student_id=stu_obj.id, status="makeup"),
        ])
        self.db.commit()

        # Expected periods = 2 (l1) + 3 (l2) + 1 (l3) + 1 (l4) = 7 periods
        # Fee = 7 * 100,000 = 700,000
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        item = prev["items"][0]
        self.assertEqual(item["fee_type"], "per_period")
        self.assertEqual(item["unit_price"], 100000)
        self.assertEqual(item["chargeable_count"], 7)
        self.assertEqual(item["calculated_amount"], 700000)
        self.assertEqual(item["calculation_basis"], "7 tiết học")

        # Bulk create
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(create_res["created_count"], 1)

        inv = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu_obj.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertIsNotNone(inv)
        self.assertEqual(float(inv.base_amount), 700000.0)

        # Test duplicate avoidance: second call does not re-create or overwrite
        create_res2 = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(create_res2["created_count"], 0)
        self.assertEqual(create_res2["already_exists"], 1)

    def test_06_lesson_api_saves_and_updates_periods(self):
        """Lesson API accepts, saves, and updates periods field."""
        cls_obj = Class_(code="QA_CLS_LESSON", name="QA Lesson Class", default_fee=100000)
        self.db.add(cls_obj)
        self.db.commit()
        self.db.refresh(cls_obj)
        self.created_class_ids.append(cls_obj.id)

        # Create lesson with periods=3
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-09-20",
            "start_time": "10:00",
            "end_time": "11:30",
            "periods": 3
        })
        self.assertEqual(res.status_code, 200)
        lesson_data = res.json()
        self.created_lesson_ids.append(lesson_data["id"])

        db_l = self.db.query(Lesson).filter(Lesson.id == lesson_data["id"]).first()
        self.assertEqual(db_l.periods, 3)

        # Update lesson with periods=5
        put_res = self.client.put(f"/lessons/{lesson_data['id']}", json={
            "periods": 5
        })
        self.assertEqual(put_res.status_code, 200)

        self.db.refresh(db_l)
        self.assertEqual(db_l.periods, 5)

    def test_07_custom_base_amount_override(self):
        """Custom base_amount in preview/bulk-create overrides class default_fee."""
        cls_obj = Class_(code="QA_CLS_OVERRIDE", name="QA Override Class", default_fee=100000, fee_type="per_session")
        stu_obj = Student(code="QA_STU_O1", full_name="QA Student Override", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        self.db.add(StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active"))
        l1 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 15), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        self.db.add(l1)
        self.db.commit()
        self.db.refresh(l1)
        self.created_lesson_ids.append(l1.id)
        self.db.add(Attendance(lesson_id=l1.id, student_id=stu_obj.id, status="present"))
        self.db.commit()

        # Custom unit price 250,000 instead of default 100,000
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id,
            "base_amount": 250000
        }).json()
        item = prev["items"][0]
        self.assertEqual(item["unit_price"], 250000)
        self.assertEqual(item["calculated_amount"], 250000)

        # Bulk create with custom unit price
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id,
            "base_amount": 250000
        }).json()
        self.assertEqual(create_res["created_count"], 1)

        inv = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu_obj.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertEqual(float(inv.base_amount), 250000.0)

    def test_08_import_classes_without_fee_rejected(self):
        """Importing classes without fee or with non-positive fee must return HTTP 400."""
        res = self.client.post(
            "/import/classes",
            json={
                "rows": [
                    {"name": "QA Import Class No Fee", "mode": "offline", "status": "active", "default_fee": ""}
                ]
            }
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # With positive fee succeeds
        res_ok = self.client.post(
            "/import/classes",
            json={
                "rows": [
                    {"name": "QA Import Class With Fee", "mode": "offline", "status": "active", "default_fee": 450000}
                ]
            }
        )
        self.assertEqual(res_ok.status_code, 200)
        created = res_ok.json()["created_items"]
        self.assertTrue(len(created) > 0)
        imported_id = created[0]["id"]
        self.created_class_ids.append(imported_id)

        db_cls = self.db.query(Class_).filter(Class_.id == imported_id).first()
        self.assertIsNotNone(db_cls)
        self.assertEqual(float(db_cls.default_fee), 450000.0)

    def test_09_future_lesson_excluded_from_tuition(self):
        """Lessons in the future (lesson.date > today) are excluded from per_session/per_period fee calculation."""
        cls_obj = Class_(code="QA_CLS_FUTURE", name="QA Future Class", default_fee=150000, fee_type="per_session")
        stu_obj = Student(code="QA_STU_FUT1", full_name="QA Student Future", status="active")
        self.db.add_all([cls_obj, stu_obj])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.append(stu_obj.id)

        self.db.add(StudentClass(student_id=stu_obj.id, class_id=cls_obj.id, status="active"))
        self.db.commit()

        today = date.today()
        # Current month period
        cur_period = today.strftime("%Y-%m")

        # Past/today lesson (<= today)
        l_past = Lesson(class_id=cls_obj.id, date=today, start_time=time(9, 0), end_time=time(10, 30), status="scheduled")
        # Future lesson (> today) - safely pick date in future or next month
        # To test inside cur_period: if today is the last day of month, use next month for both
        if today.day == 28 and today.month == 2 or today.day >= 30:
            # Test in next month
            target_period = "2099-01"
            l_past.date = date(2099, 1, 1) # Still in future relative to today, so 0 count
            l_fut = Lesson(class_id=cls_obj.id, date=date(2099, 1, 15), start_time=time(9, 0), end_time=time(10, 30), status="scheduled")
        else:
            target_period = cur_period
            # l_past is today
            l_fut = Lesson(class_id=cls_obj.id, date=today + timedelta(days=1), start_time=time(9, 0), end_time=time(10, 30), status="scheduled")

        self.db.add_all([l_past, l_fut])
        self.db.commit()
        self.db.refresh(l_past)
        self.db.refresh(l_fut)
        self.created_lesson_ids.extend([l_past.id, l_fut.id])

        # Mark both as present
        a_past = Attendance(lesson_id=l_past.id, student_id=stu_obj.id, status="present")
        a_fut = Attendance(lesson_id=l_fut.id, student_id=stu_obj.id, status="present")
        self.db.add_all([a_past, a_fut])
        self.db.commit()

        # Preview: only past lesson should be counted
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": target_period,
            "class_id": cls_obj.id
        }).json()
        item = prev["items"][0]
        # If target_period is 2099, both are future so 0. If current period, l_past (today) is counted, l_fut is NOT counted.
        expected_count = 1 if l_past.date <= today else 0
        self.assertEqual(item["chargeable_count"], expected_count)
        self.assertEqual(item["calculated_amount"], expected_count * 150000)

    def test_10_soft_deleted_attendance_and_trashed_records_excluded(self):
        """Soft-deleted attendance records and soft-deleted lessons must not contribute to tuition."""
        cls_obj = Class_(code="QA_CLS_TRASH", name="QA Trash Class", default_fee=100000, fee_type="per_session")
        stu_obj1 = Student(code="QA_STU_TR1", full_name="QA Student Active", status="active")
        stu_obj2 = Student(code="QA_STU_TR2", full_name="QA Student Trashed", status="active", deleted_at=utc_now())
        self.db.add_all([cls_obj, stu_obj1, stu_obj2])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu_obj1)
        self.db.refresh(stu_obj2)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.extend([stu_obj1.id, stu_obj2.id])

        self.db.add_all([
            StudentClass(student_id=stu_obj1.id, class_id=cls_obj.id, status="active"),
            StudentClass(student_id=stu_obj2.id, class_id=cls_obj.id, status="active"),
        ])
        self.db.commit()

        # Lesson 1: Active lesson, active present attendance -> charge
        l1 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 1), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # Lesson 2: Active lesson, soft-deleted attendance -> NO charge
        l2 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 3), start_time=time(8, 0), end_time=time(9, 30), status="scheduled")
        # Lesson 3: Soft-deleted lesson, active attendance -> NO charge
        l3 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 5), start_time=time(8, 0), end_time=time(9, 30), status="scheduled", deleted_at=utc_now())
        # Lesson 4: Cancelled lesson -> NO charge
        l4 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 7), start_time=time(8, 0), end_time=time(9, 30), status="cancelled")

        self.db.add_all([l1, l2, l3, l4])
        self.db.commit()
        for l in [l1, l2, l3, l4]:
            self.db.refresh(l)
            self.created_lesson_ids.append(l.id)

        self.db.add_all([
            Attendance(lesson_id=l1.id, student_id=stu_obj1.id, status="present"),
            Attendance(lesson_id=l2.id, student_id=stu_obj1.id, status="present", deleted_at=utc_now()),
            Attendance(lesson_id=l3.id, student_id=stu_obj1.id, status="present"),
            Attendance(lesson_id=l4.id, student_id=stu_obj1.id, status="present"),
            # Attendance for trashed student
            Attendance(lesson_id=l1.id, student_id=stu_obj2.id, status="present"),
        ])
        self.db.commit()

        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()

        # Trashed student must be completely excluded from bulk preview
        self.assertEqual(len(prev["items"]), 1)
        item = prev["items"][0]
        self.assertEqual(item["student_id"], stu_obj1.id)
        # Only l1 counts
        self.assertEqual(item["chargeable_count"], 1)
        self.assertEqual(item["calculated_amount"], 100000)

    def test_11_preview_and_bulk_create_consistency(self):
        """Preview and bulk create must produce identical amounts and counts."""
        cls_obj = Class_(code="QA_CLS_CONSIST", name="QA Consistency Class", default_fee=80000, fee_type="per_period")
        stu1 = Student(code="QA_STU_C1", full_name="QA Student C1", status="active")
        stu2 = Student(code="QA_STU_C2", full_name="QA Student C2", status="active")
        self.db.add_all([cls_obj, stu1, stu2])
        self.db.commit()
        self.db.refresh(cls_obj)
        self.db.refresh(stu1)
        self.db.refresh(stu2)
        self.created_class_ids.append(cls_obj.id)
        self.created_student_ids.extend([stu1.id, stu2.id])

        self.db.add_all([
            StudentClass(student_id=stu1.id, class_id=cls_obj.id, status="active"),
            StudentClass(student_id=stu2.id, class_id=cls_obj.id, status="active"),
        ])
        self.db.commit()

        # Lesson 1: 2 periods
        l1 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 2), start_time=time(14, 0), end_time=time(15, 30), periods=2, status="scheduled")
        # Lesson 2: 3 periods
        l2 = Lesson(class_id=cls_obj.id, date=date(2026, 9, 9), start_time=time(14, 0), end_time=time(15, 30), periods=3, status="scheduled")
        self.db.add_all([l1, l2])
        self.db.commit()
        self.db.refresh(l1)
        self.db.refresh(l2)
        self.created_lesson_ids.extend([l1.id, l2.id])

        # Stu1: present (2 periods) + late (3 periods) = 5 periods * 80,000 = 400,000
        # Stu2: late (2 periods) + absent (0 periods) = 2 periods * 80,000 = 160,000
        self.db.add_all([
            Attendance(lesson_id=l1.id, student_id=stu1.id, status="present"),
            Attendance(lesson_id=l2.id, student_id=stu1.id, status="late"),
            Attendance(lesson_id=l1.id, student_id=stu2.id, status="late"),
            Attendance(lesson_id=l2.id, student_id=stu2.id, status="absent"),
        ])
        self.db.commit()

        # 1. Preview
        prev = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(prev["new_invoices_count"], 2)
        self.assertEqual(prev["total_projected_amount"], 560000)

        preview_map = {item["student_id"]: item for item in prev["items"]}
        self.assertEqual(preview_map[stu1.id]["calculated_amount"], 400000)
        self.assertEqual(preview_map[stu1.id]["chargeable_count"], 5)
        self.assertEqual(preview_map[stu2.id]["calculated_amount"], 160000)
        self.assertEqual(preview_map[stu2.id]["chargeable_count"], 2)

        # 2. Bulk Create
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        }).json()
        self.assertEqual(create_res["created_count"], 2)

        inv1 = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu1.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertIsNotNone(inv1)
        self.assertEqual(float(inv1.total_due), 400000.0)
        self.assertEqual(float(inv1.base_amount), 400000.0)

        inv2 = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu2.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == "2026-09"
        ).first()
        self.assertIsNotNone(inv2)
        self.assertEqual(float(inv2.total_due), 160000.0)
        self.assertEqual(float(inv2.base_amount), 160000.0)

    def test_12_per_period_mandatory_periods_validation(self):
        """P8-37: Comprehensive validation for lesson periods (periods >= 1 integer)."""
        cls_obj = Class_(code="QA_CLS_P37", name="QA P37 Per Period", default_fee=150000, fee_type="per_period")
        self.db.add(cls_obj)
        self.db.commit()
        self.db.refresh(cls_obj)
        self.created_class_ids.append(cls_obj.id)

        stu = Student(code="QA_STU_P37", full_name="QA P37 Student", status="active")
        self.db.add(stu)
        self.db.commit()
        self.db.refresh(stu)
        self.created_student_ids.append(stu.id)

        self.db.add(StudentClass(student_id=stu.id, class_id=cls_obj.id, status="active"))
        self.db.commit()

        # 1. Create lesson with periods = 1 -> 200 OK
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-05",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 1
        })
        self.assertEqual(res.status_code, 200)
        l1_id = res.json()["id"]
        self.created_lesson_ids.append(l1_id)
        self.assertEqual(res.json()["periods"], 1)

        # 2. Create lesson with periods > 1 (e.g. 3) -> 200 OK
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-06",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 3
        })
        self.assertEqual(res.status_code, 200)
        l2_id = res.json()["id"]
        self.created_lesson_ids.append(l2_id)
        self.assertEqual(res.json()["periods"], 3)

        # 3. Reject create lesson with periods empty/None for per_period class -> 400
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-07",
            "start_time": "08:00",
            "end_time": "09:30"
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 4. Reject create lesson with periods = 0 -> 400
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-07",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 0
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 5. Reject create lesson with periods < 0 -> 400
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-07",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": -2
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 6. Reject float periods -> 400
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-07",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 1.5
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 7. Reject non-numeric / invalid string periods -> 400
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-07",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": "abc"
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 8. Reject update lesson with invalid periods -> 400
        res = self.client.put(f"/lessons/{l1_id}", json={"periods": 0})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        res = self.client.put(f"/lessons/{l1_id}", json={"periods": -1})
        self.assertEqual(res.status_code, 400)

        res = self.client.put(f"/lessons/{l1_id}", json={"periods": 2.5})
        self.assertEqual(res.status_code, 400)

        # 9. Duplicating lesson retains valid periods
        dup_res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-08",
            "start_time": "08:00",
            "end_time": "09:30",
            "periods": 3
        })
        self.assertEqual(dup_res.status_code, 200)
        dup_id = dup_res.json()["id"]
        self.created_lesson_ids.append(dup_id)
        self.assertEqual(dup_res.json()["periods"], 3)

        # 10. Recurring lesson creation with valid periods -> all occurrences have periods
        res = self.client.post("/lessons", json={
            "class_id": cls_obj.id,
            "date": "2026-10-12",
            "start_time": "14:00",
            "end_time": "15:30",
            "periods": 2,
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1],
            "end_type": "after_count",
            "repeat_count": 3
        })
        self.assertEqual(res.status_code, 200)
        rec_data = res.json()
        if "occurrences" in rec_data:
            rec_ids = [o["id"] for o in rec_data["occurrences"]]
        else:
            rec_ids = [rec_data["id"]]
        self.created_lesson_ids.extend(rec_ids)
        for r_id in rec_ids:
            db_rec = self.db.query(Lesson).filter(Lesson.id == r_id).first()
            self.assertEqual(db_rec.periods, 2)

        # 11. Import lessons validation for per_period class
        # Row 1 valid, Row 2 invalid periods=0 -> 400 with line number
        res = self.client.post("/import/lessons", json={
            "rows": [
                {"class_id": cls_obj.id, "date": "2026-10-20", "start_time": "08:00", "end_time": "09:30", "periods": 2},
                {"class_id": cls_obj.id, "date": "2026-10-21", "start_time": "08:00", "end_time": "09:30", "periods": 0},
            ]
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Dòng 2: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # Row missing periods for per_period class
        res = self.client.post("/import/lessons", json={
            "rows": [
                {"class_id": cls_obj.id, "date": "2026-10-22", "start_time": "08:00", "end_time": "09:30"},
            ]
        })
        self.assertEqual(res.status_code, 400)
        self.assertIn("Dòng 1: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.", res.json()["detail"])

        # 12. Historical invalid lesson in database blocks tuition Preview and Bulk Create with identical clear error
        # Inject an invalid lesson directly into DB to simulate legacy/corrupted data
        bad_lesson = Lesson(
            class_id=cls_obj.id,
            date=date(2026, 9, 25),
            start_time=time(10, 0),
            end_time=time(11, 30),
            periods=None,  # Invalid!
            status="scheduled"
        )
        self.db.add(bad_lesson)
        self.db.commit()
        self.db.refresh(bad_lesson)
        self.created_lesson_ids.append(bad_lesson.id)

        # Mark student present for this bad lesson
        self.db.add(Attendance(lesson_id=bad_lesson.id, student_id=stu.id, status="present"))
        self.db.commit()

        # Preview blocked
        prev_res = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        })
        self.assertEqual(prev_res.status_code, 400)
        prev_detail = prev_res.json()["detail"]
        self.assertIn("Không thể tính học phí theo tiết", prev_detail)
        self.assertIn("chưa có số tiết hợp lệ (periods=trống)", prev_detail)
        self.assertIn(f"ID: {bad_lesson.id}", prev_detail)

        # Bulk create blocked with exact same error detail
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": "2026-09",
            "class_id": cls_obj.id
        })
        self.assertEqual(create_res.status_code, 400)
        create_detail = create_res.json()["detail"]
        self.assertEqual(prev_detail, create_detail)

    def test_13_periods_serialization_preserves_null_and_zero(self):
        """P8-37.1: API reading lesson preserves periods=NULL as null, and periods=0 as 0 without defaulting to 1."""
        cls_obj = Class_(code="QA_CLS_SERIAL", name="QA Serialization Class", default_fee=120000, fee_type="monthly")
        self.db.add(cls_obj)
        self.db.commit()
        self.db.refresh(cls_obj)
        self.created_class_ids.append(cls_obj.id)

        # 1. Lesson with periods = None
        l_null = Lesson(
            class_id=cls_obj.id,
            date=date(2026, 10, 1),
            start_time=time(8, 0),
            end_time=time(9, 30),
            periods=None,
            status="scheduled"
        )
        # 2. Lesson with periods = 0 (legacy or direct DB value)
        l_zero = Lesson(
            class_id=cls_obj.id,
            date=date(2026, 10, 2),
            start_time=time(10, 0),
            end_time=time(11, 30),
            periods=0,
            status="scheduled"
        )
        self.db.add_all([l_null, l_zero])
        self.db.commit()
        self.db.refresh(l_null)
        self.db.refresh(l_zero)
        self.created_lesson_ids.extend([l_null.id, l_zero.id])

        # Test GET /lessons/{id} for NULL
        res_null = self.client.get(f"/lessons/{l_null.id}")
        self.assertEqual(res_null.status_code, 200)
        self.assertIsNone(res_null.json()["periods"])

        # Test GET /lessons/{id} for 0
        res_zero = self.client.get(f"/lessons/{l_zero.id}")
        self.assertEqual(res_zero.status_code, 200)
        self.assertEqual(res_zero.json()["periods"], 0)

        # Test GET /lessons list endpoint
        res_list = self.client.get(f"/lessons?class_id={cls_obj.id}")
        self.assertEqual(res_list.status_code, 200)
        items_by_id = {item["id"]: item for item in res_list.json()}
        self.assertIsNone(items_by_id[l_null.id]["periods"])
        self.assertEqual(items_by_id[l_zero.id]["periods"], 0)

if __name__ == "__main__":
    unittest.main()
