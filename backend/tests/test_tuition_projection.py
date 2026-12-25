"""TASK-01: Chốt học phí ngày 20 — bộ kiểm thử chiếu dự tính & khấu trừ.

12 kịch bản kiểm tra engine 3 giai đoạn (Actual / Projected / Deduction),
cơ chế chống ghi đè [CHOT_NGAY_20] và API preview/bulk-create.

Các ngày trong tháng được chọn trong khoảng an toàn (01-20 cho buổi thực tế,
21-28 cho buổi dự kiến, 25-26 cho tháng trước) nên test chạy đúng ở bất kỳ
ngày nào trong tháng và với tháng 28 ngày.
"""
import unittest
from datetime import date, time, timedelta
import calendar

from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app.services.tuition_calculator import (
    build_cutoff_notes,
    calculate_student_tuition,
    previous_period,
    sync_student_tuition_invoice,
    sync_tuition_for_period,
)
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from tests.helpers import get_auth_headers
from app.utils.time import utc_now


def _current_period() -> str:
    today = date.today()
    return f"{today.year}-{today.month:02d}"


class TestTuitionProjectionCutoff20(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()
        cls.period = _current_period()
        cls.prev_period = previous_period(cls.period)
        cls.prev_year, cls.prev_month = (int(p) for p in cls.prev_period.split("-"))
        cls.created_class_ids = []
        cls.created_student_ids = []
        cls.created_lesson_ids = []

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            lesson_ids = list(cls.created_lesson_ids)
            class_ids = list(cls.created_class_ids)
            student_ids = list(cls.created_student_ids)

            db.query(TuitionPayment).filter(
                (TuitionPayment.student_id.in_(student_ids))
                | (TuitionPayment.invoice_id.in_(
                    db.query(TuitionInvoice.id).filter(
                        (TuitionInvoice.student_id.in_(student_ids))
                        | (TuitionInvoice.class_id.in_(class_ids))
                    )
                ))
            ).delete(synchronize_session=False)
            db.query(TuitionInvoice).filter(
                (TuitionInvoice.student_id.in_(student_ids))
                | (TuitionInvoice.class_id.in_(class_ids))
            ).delete(synchronize_session=False)

            lesson_scope = Lesson.id.in_(lesson_ids) | Lesson.class_id.in_(class_ids)
            scoped_lesson_ids = [row[0] for row in db.query(Lesson.id).filter(lesson_scope).all()]
            if scoped_lesson_ids:
                db.query(Attendance).filter(Attendance.lesson_id.in_(scoped_lesson_ids)).delete(synchronize_session=False)
                db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(scoped_lesson_ids)).delete(synchronize_session=False)
            db.query(Lesson).filter(lesson_scope).delete(synchronize_session=False)

            db.query(StudentClass).filter(
                (StudentClass.student_id.in_(student_ids))
                | (StudentClass.class_id.in_(class_ids))
            ).delete(synchronize_session=False)
            if student_ids:
                db.query(Student).filter(Student.id.in_(student_ids)).delete(synchronize_session=False)
            if class_ids:
                db.query(Class_).filter(Class_.id.in_(class_ids)).delete(synchronize_session=False)

            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Data helpers
    # ------------------------------------------------------------------
    @classmethod
    def _make_class(cls, code: str, fee: float = 100000, fee_type: str = "per_session") -> Class_:
        obj = Class_(
            code=code,
            name=f"QA Projection {code}",
            default_fee=fee,
            fee_type=fee_type,
            status="active",
        )
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_class_ids.append(obj.id)
        return obj

    @classmethod
    def _make_student(cls, code: str, name: str) -> Student:
        obj = Student(code=code, full_name=name, status="active")
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_student_ids.append(obj.id)
        return obj

    @classmethod
    def _enroll(cls, student_id: int, class_id: int) -> None:
        cls.db.add(StudentClass(student_id=student_id, class_id=class_id, status="active"))
        cls.db.commit()

    @classmethod
    def _make_lesson(cls, class_id: int, day: int, status: str = "scheduled", periods=None,
                     makeup_for=None, deleted=False):
        """Lesson in the current period; day must be <= 28 to stay month-safe."""
        return cls._make_lesson_on(class_id, date.today().year, date.today().month, day,
                                   status=status, periods=periods, makeup_for=makeup_for, deleted=deleted)

    @classmethod
    def _make_lesson_on(cls, class_id: int, year: int, month: int, day: int, status: str = "scheduled",
                        periods=None, makeup_for=None, deleted=False) -> Lesson:
        obj = Lesson(
            class_id=class_id,
            date=date(year, month, day),
            start_time=time(18, 0),
            end_time=time(19, 30),
            status=status,
            periods=periods,
            makeup_for_lesson_id=makeup_for,
            deleted_at=utc_now() if deleted else None,
        )
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_lesson_ids.append(obj.id)
        return obj

    @classmethod
    def _attend(cls, lesson_id: int, student_id: int, status: str) -> Attendance:
        obj = Attendance(lesson_id=lesson_id, student_id=student_id, status=status)
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        return obj

    @classmethod
    def _make_prev_cutoff_invoice(cls, student_id: int, class_id: int, projected_ids, base_amount: float = 300000) -> TuitionInvoice:
        """Active invoice for the previous period, tagged as a cutoff invoice."""
        notes = build_cutoff_notes(
            cutoff=20,
            actual=2,
            projected=len(projected_ids),
            deducted=0,
            deduct_amount=0.0,
            deducted_ids=[],
            projected_ids=projected_ids,
            suffix="Tự động chốt ngày 20",
        )
        obj = TuitionInvoice(
            student_id=student_id,
            class_id=class_id,
            period=cls.prev_period,
            base_amount=base_amount,
            discount=0.0,
            surcharge=0.0,
            total_due=base_amount,
            total_paid=base_amount,
            remaining=0.0,
            due_date=None,
            notes=notes,
            status="paid",
        )
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        return obj

    # ------------------------------------------------------------------
    # 12 kịch bản kiểm thử
    # ------------------------------------------------------------------
    def test_01_actual_sessions_cutoff_day_20(self):
        """Phase 1: chỉ đếm present/late trong 01->20; vắng & chưa điểm danh = 0."""
        cls_obj = self._make_class("QA_PRJ_A", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_A_S1", "QA Projection Student A")
        self._enroll(stu.id, cls_obj.id)

        l_present = self._make_lesson(cls_obj.id, 2)
        l_late = self._make_lesson(cls_obj.id, 5)
        l_absent = self._make_lesson(cls_obj.id, 9)
        l_excused = self._make_lesson(cls_obj.id, 12)
        l_unmarked = self._make_lesson(cls_obj.id, 16)
        self._attend(l_present.id, stu.id, "present")
        self._attend(l_late.id, stu.id, "late")
        self._attend(l_absent.id, stu.id, "absent")
        self._attend(l_excused.id, stu.id, "excused")

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["billing_mode"], "cutoff_20")
        self.assertEqual(calc["actual_count"], 2)
        self.assertEqual(calc["projected_count"], 0)
        self.assertEqual(calc["chargeable_count"], 2)
        self.assertEqual(calc["calculated_amount"], 200000.0)
        self.assertEqual(calc["actual_amount"], 200000.0)

    def test_02_projected_sessions_future_schedule(self):
        """Phase 2: buổi 21->cuối tháng được dự tính theo TKB qua ghi danh active."""
        cls_obj = self._make_class("QA_PRJ_B", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_B_S1", "QA Projection Student B")
        self._enroll(stu.id, cls_obj.id)

        self._make_lesson(cls_obj.id, 22)
        self._make_lesson(cls_obj.id, 25)
        self._make_lesson(cls_obj.id, 28)

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["actual_count"], 0)
        self.assertEqual(calc["projected_count"], 3)
        self.assertEqual(calc["projected_amount"], 300000.0)
        self.assertEqual(calc["calculated_amount"], 300000.0)
        self.assertEqual(len(calc["projected_lesson_ids"]), 3)

    def test_03_cancelled_lesson_excluded_from_projection(self):
        """Buổi bị huỷ hoặc đã xoá tuyệt đối không nằm trong phần dự tính."""
        cls_obj = self._make_class("QA_PRJ_C", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_C_S1", "QA Projection Student C")
        self._enroll(stu.id, cls_obj.id)

        self._make_lesson(cls_obj.id, 22)
        self._make_lesson(cls_obj.id, 23, status="cancelled")
        self._make_lesson(cls_obj.id, 24, deleted=True)

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["projected_count"], 1)
        self.assertEqual(calc["projected_amount"], 100000.0)

    def test_04_makeup_lesson_projection_for_custom_student(self):
        """Buổi học bù chỉ dự tính cho học sinh có tên trong LessonStudent."""
        cls_obj = self._make_class("QA_PRJ_D", fee=100000, fee_type="per_session")
        stu_a = self._make_student("QA_PRJ_D_S1", "QA Projection Student D1")
        stu_b = self._make_student("QA_PRJ_D_S2", "QA Projection Student D2")
        self._enroll(stu_a.id, cls_obj.id)
        self._enroll(stu_b.id, cls_obj.id)

        original = self._make_lesson(cls_obj.id, 5)
        makeup = self._make_lesson(cls_obj.id, 23, makeup_for=original.id)
        # Roster của buổi bù chỉ chứa học sinh A
        self.db.add(LessonStudent(lesson_id=makeup.id, student_id=stu_a.id))
        self.db.commit()
        # Buổi thường không có roster -> tính cho cả 2 qua ghi danh lớp
        self._make_lesson(cls_obj.id, 25)

        calc_a = calculate_student_tuition(self.db, stu_a.id, cls_obj, self.period, cutoff_day=20)
        calc_b = calculate_student_tuition(self.db, stu_b.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc_a["projected_count"], 2)
        self.assertEqual(calc_b["projected_count"], 1)
        self.assertNotIn(makeup.id, calc_b["projected_lesson_ids"])
        self.assertIn(makeup.id, calc_a["projected_lesson_ids"])

    def test_05_premarked_absence_in_projection_window(self):
        """Buổi tương lai đã xin phép trước (excused/absent) không bị tính tiền dự kiến."""
        cls_obj = self._make_class("QA_PRJ_E", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_E_S1", "QA Projection Student E")
        self._enroll(stu.id, cls_obj.id)

        l_ok = self._make_lesson(cls_obj.id, 22)
        l_excused = self._make_lesson(cls_obj.id, 24)
        l_absent = self._make_lesson(cls_obj.id, 26)
        self._attend(l_excused.id, stu.id, "excused")
        self._attend(l_absent.id, stu.id, "absent")

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["projected_count"], 1)
        self.assertEqual(calc["projected_lesson_ids"], [l_ok.id])

    def test_06_excused_absence_deduction_from_previous_month(self):
        """Phase 3: vắng có phép trong phần dự kiến tháng trước -> khoản khấu trừ."""
        cls_obj = self._make_class("QA_PRJ_F", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_F_S1", "QA Projection Student F")
        self._enroll(stu.id, cls_obj.id)

        prev_excused = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25)
        prev_billed = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 26)
        self._attend(prev_excused.id, stu.id, "excused")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_excused.id, prev_billed.id])

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["deducted_count"], 1)
        self.assertEqual(calc["deduction_amount"], 100000.0)
        self.assertEqual(calc["deducted_lesson_ids"], [prev_excused.id])

    def test_07_unexcused_absence_not_deducted(self):
        """Vắng không phép không được khấu trừ; vắng có phép nhưng tháng trước không
        chốt dự kiến (hóa đơn thường) cũng không được khấu trừ."""
        # (a) vắng không phép trong vùng dự kiến đã chốt
        cls_obj = self._make_class("QA_PRJ_G", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_G_S1", "QA Projection Student G")
        self._enroll(stu.id, cls_obj.id)
        prev_absent = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25)
        prev_absent2 = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 26)
        self._attend(prev_absent.id, stu.id, "absent")
        self._attend(prev_absent2.id, stu.id, "absent")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_absent.id, prev_absent2.id])

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)
        self.assertEqual(calc["deducted_count"], 0)
        self.assertEqual(calc["deduction_amount"], 0.0)

        # (b) vắng có phép nhưng kỳ trước là hóa đơn thường (không có tag chốt)
        cls_obj2 = self._make_class("QA_PRJ_G2", fee=100000, fee_type="per_session")
        stu2 = self._make_student("QA_PRJ_G2_S1", "QA Projection Student G2")
        self._enroll(stu2.id, cls_obj2.id)
        prev_excused = self._make_lesson_on(cls_obj2.id, self.prev_year, self.prev_month, 25)
        self._attend(prev_excused.id, stu2.id, "excused")
        self.db.add(TuitionInvoice(
            student_id=stu2.id,
            class_id=cls_obj2.id,
            period=self.prev_period,
            base_amount=200000,
            discount=0.0,
            surcharge=0.0,
            total_due=200000,
            total_paid=200000,
            remaining=0.0,
            due_date=None,
            notes="Hóa đơn thường theo điểm danh",
            status="paid",
        ))
        self.db.commit()

        calc2 = calculate_student_tuition(self.db, stu2.id, cls_obj2, self.period, cutoff_day=20)
        self.assertEqual(calc2["deducted_count"], 0)

    def test_08_no_double_deduction(self):
        """Buổi đã được khấu trừ một lần không bị khấu trừ lần 2 khi tính lại."""
        cls_obj = self._make_class("QA_PRJ_H", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_H_S1", "QA Projection Student H")
        self._enroll(stu.id, cls_obj.id)

        prev_excused = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25)
        self._attend(prev_excused.id, stu.id, "excused")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_excused.id])
        # Buổi đã học trong tháng để sync có cặp (student, class) làm việc
        l_attended = self._make_lesson(cls_obj.id, 1)
        self._attend(l_attended.id, stu.id, "present")

        res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": self.period,
            "class_id": cls_obj.id,
            "cutoff_day": 20,
        })
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["created_count"], 1)

        invoice = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == self.period,
            TuitionInvoice.deleted_at.is_(None),
        ).first()
        self.assertIsNotNone(invoice)
        self.assertEqual(float(invoice.discount), 100000.0)
        self.assertIn("[CHOT_NGAY_20:", invoice.notes)
        self.assertIn(f"deducted_ids={prev_excused.id}", invoice.notes)

        # Tính lại bằng engine trực tiếp: buổi đã khấu trừ phải bị loại
        calc_again = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)
        self.assertEqual(calc_again["deducted_count"], 0)
        self.assertEqual(calc_again["deduction_amount"], 0.0)

        # Chạy đồng bộ lại: hóa đơn vẫn giữ nguyên khoản khấu trừ đã cấp
        updated = sync_student_tuition_invoice(self.db, stu.id, cls_obj.id, self.period)
        self.assertIsNotNone(updated)
        self.assertEqual(float(updated.discount), 100000.0)
        self.assertIn(f"deducted_ids={prev_excused.id}", updated.notes)
        self.assertIn("deduct_amt=100000.0", updated.notes)

    def test_09_per_period_fee_type_projection_and_deduction(self):
        """Lớp theo tiết: đếm tiết cho cả 3 giai đoạn và đơn giá theo tiết."""
        cls_obj = self._make_class("QA_PRJ_I", fee=50000, fee_type="per_period")
        stu = self._make_student("QA_PRJ_I_S1", "QA Projection Student I")
        self._enroll(stu.id, cls_obj.id)

        l1 = self._make_lesson(cls_obj.id, 2, periods=2)
        l2 = self._make_lesson(cls_obj.id, 5, periods=1)
        self._attend(l1.id, stu.id, "present")
        self._attend(l2.id, stu.id, "late")

        self._make_lesson(cls_obj.id, 22, periods=2)
        self._make_lesson(cls_obj.id, 25, periods=1)

        prev_excused = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25, periods=2)
        self._attend(prev_excused.id, stu.id, "excused")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_excused.id], base_amount=100000)

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["fee_type"], "per_period")
        self.assertEqual(calc["actual_count"], 3)
        self.assertEqual(calc["projected_count"], 3)
        self.assertEqual(calc["deducted_count"], 2)
        self.assertEqual(calc["actual_amount"], 150000.0)
        self.assertEqual(calc["projected_amount"], 150000.0)
        self.assertEqual(calc["deduction_amount"], 100000.0)
        self.assertEqual(calc["chargeable_count"], 6)
        self.assertEqual(calc["calculated_amount"], 300000.0)

    def test_10_monthly_fixed_fee_type_compatibility(self):
        """Lớp theo tháng giữ nguyên phí cố định, không bị ảnh hưởng bởi cutoff."""
        cls_obj = self._make_class("QA_PRJ_J", fee=1200000, fee_type="monthly")
        stu = self._make_student("QA_PRJ_J_S1", "QA Projection Student J")
        self._enroll(stu.id, cls_obj.id)
        self._make_lesson(cls_obj.id, 22)

        calc = calculate_student_tuition(self.db, stu.id, cls_obj, self.period, cutoff_day=20)

        self.assertEqual(calc["fee_type"], "monthly")
        self.assertEqual(calc["chargeable_count"], 1)
        self.assertEqual(calc["calculated_amount"], 1200000.0)
        self.assertIsNone(calc.get("billing_mode"))
        self.assertIsNone(calc.get("projected_count"))

    def test_11_sync_invoice_preserves_projection_notes(self):
        """sync_tuition_for_period không được xoá dữ liệu dự kiến của hóa đơn chốt."""
        cls_obj = self._make_class("QA_PRJ_K", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_K_S1", "QA Projection Student K")
        self._enroll(stu.id, cls_obj.id)

        prev_excused = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25)
        self._attend(prev_excused.id, stu.id, "excused")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_excused.id])

        l_attended = self._make_lesson(cls_obj.id, 1)
        self._attend(l_attended.id, stu.id, "present")
        l_future = self._make_lesson(cls_obj.id, 22)

        res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": self.period,
            "class_id": cls_obj.id,
            "cutoff_day": 20,
        })
        self.assertEqual(res.status_code, 200, res.text)

        invoice = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == self.period,
            TuitionInvoice.deleted_at.is_(None),
        ).first()
        self.assertIsNotNone(invoice)
        base_before = float(invoice.base_amount)
        discount_before = float(invoice.discount)

        sync_tuition_for_period(self.db, self.period, class_id=cls_obj.id)
        self.db.refresh(invoice)

        self.assertIsNone(invoice.deleted_at)
        self.assertIn("[CHOT_NGAY_20:", invoice.notes)
        self.assertIn("cutoff=20", invoice.notes)
        self.assertEqual(float(invoice.base_amount), base_before)
        self.assertEqual(float(invoice.discount), discount_before)
        self.assertIn(f"proj_ids={l_future.id}", invoice.notes)
        self.assertIn(f"deducted_ids={prev_excused.id}", invoice.notes)

    def test_12_bulk_preview_and_bulk_create_projection_api(self):
        """Toàn trình API: preview-bulk & bulk-create với cutoff_day=20."""
        cls_obj = self._make_class("QA_PRJ_L", fee=100000, fee_type="per_session")
        stu = self._make_student("QA_PRJ_L_S1", "QA Projection Student L")
        self._enroll(stu.id, cls_obj.id)

        l1 = self._make_lesson(cls_obj.id, 1)
        l2 = self._make_lesson(cls_obj.id, 2)
        self._attend(l1.id, stu.id, "present")
        self._attend(l2.id, stu.id, "late")
        l3 = self._make_lesson(cls_obj.id, 22)
        l4 = self._make_lesson(cls_obj.id, 25)
        l5 = self._make_lesson(cls_obj.id, 28)

        prev_excused = self._make_lesson_on(cls_obj.id, self.prev_year, self.prev_month, 25)
        self._attend(prev_excused.id, stu.id, "excused")
        self._make_prev_cutoff_invoice(stu.id, cls_obj.id, [prev_excused.id])

        # --- Preview ---
        preview_res = self.client.post("/tuition/invoices/preview-bulk", json={
            "period": self.period,
            "class_id": cls_obj.id,
            "cutoff_day": 20,
        })
        self.assertEqual(preview_res.status_code, 200, preview_res.text)
        items = [it for it in preview_res.json()["items"] if it["student_id"] == stu.id]
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["billing_mode"], "cutoff_20")
        self.assertEqual(item["actual_count"], 2)
        self.assertEqual(item["projected_count"], 3)
        self.assertEqual(item["deducted_count"], 1)
        self.assertEqual(item["deduction_amount"], 100000.0)
        self.assertEqual(item["chargeable_count"], 5)
        self.assertEqual(item["calculated_amount"], 500000.0)

        # --- Bulk create ---
        create_res = self.client.post("/tuition/invoices/bulk-create", json={
            "period": self.period,
            "class_id": cls_obj.id,
            "cutoff_day": 20,
        })
        self.assertEqual(create_res.status_code, 200, create_res.text)
        self.assertEqual(create_res.json()["created_count"], 1)

        invoice = self.db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id == stu.id,
            TuitionInvoice.class_id == cls_obj.id,
            TuitionInvoice.period == self.period,
            TuitionInvoice.deleted_at.is_(None),
        ).first()
        self.assertIsNotNone(invoice)
        self.assertEqual(float(invoice.base_amount), 500000.0)
        self.assertEqual(float(invoice.discount), 100000.0)
        self.assertEqual(float(invoice.total_due), 400000.0)
        self.assertIn("[CHOT_NGAY_20:", invoice.notes)
        self.assertIn("actual=2", invoice.notes)
        self.assertIn("proj=3", invoice.notes)
        self.assertIn("deduct=1", invoice.notes)
        self.assertIn("deduct_amt=100000.0", invoice.notes)
        self.assertIn(f"deducted_ids={prev_excused.id}", invoice.notes)
        for lesson_id in (l3.id, l4.id, l5.id):
            self.assertIn(str(lesson_id), invoice.notes.split("proj_ids=")[1].split("]")[0])

        # --- Chi tiết hóa đơn qua students/summary: 3 nhóm breakdown ---
        summary_res = self.client.get(
            "/tuition/students/summary",
            params={"period": self.period, "class_id": cls_obj.id},
        )
        self.assertEqual(summary_res.status_code, 200, summary_res.text)
        summaries = [s for s in summary_res.json() if s["student_id"] == stu.id]
        self.assertEqual(len(summaries), 1)
        inv_detail = summaries[0]["invoices"][0]
        self.assertEqual(inv_detail["billing_mode"], "cutoff_20")
        self.assertEqual(inv_detail["actual_count"], 2)
        self.assertEqual(inv_detail["projected_count"], 3)
        self.assertEqual(inv_detail["deducted_count"], 1)
        categories = {d["category"] for d in inv_detail["charge_details"]}
        self.assertEqual(categories, {"actual", "projected", "deduction"})
        projected_rows = [d for d in inv_detail["charge_details"] if d["category"] == "projected"]
        self.assertTrue(all(d["note"] == "Dự kiến theo TKB" for d in projected_rows))
        deduction_rows = [d for d in inv_detail["charge_details"] if d["category"] == "deduction"]
        self.assertEqual(len(deduction_rows), 1)
        self.assertEqual(deduction_rows[0]["amount"], -100000.0)
        self.assertIn("Khấu trừ vắng có phép", deduction_rows[0]["note"])


if __name__ == "__main__":
    unittest.main()
