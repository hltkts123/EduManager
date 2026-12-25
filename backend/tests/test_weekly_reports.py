"""TASK-03: Báo cáo tổng hợp theo tuần — kiểm thử backend.

7 kịch bản theo đặc tả kế hoạch Mục 5.5.A: KPI trung tâm, phân tích theo lớp,
ranh giới Thứ Hai → Chủ Nhật, chi tiết học sinh, cách ly ca học bù, học sinh
đã xóa/thôi học, và phân quyền giáo viên. Endpoint nhận trực tiếp start_date/
end_date nên test dùng tuần động tính từ hôm nay, không phụ thuộc ngày chạy.
"""
import unittest
from datetime import date, time, timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_, ClassSubject, ClassTeacher
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.subject import Subject
from app.models.teacher import Teacher
from tests.helpers import get_auth_headers
from app.routes.reports import WEEKDAY_NAMES_VI
from app.utils.time import utc_now


class TestWeeklyReports(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()
        # Tuần hiện tại: Thứ Hai → Chủ Nhật
        today = date.today()
        cls.monday = today - timedelta(days=today.weekday())
        cls.wednesday = cls.monday + timedelta(days=2)
        cls.saturday = cls.monday + timedelta(days=5)
        cls.sunday = cls.monday + timedelta(days=6)
        cls.before_week = cls.monday - timedelta(days=1)
        cls.after_week = cls.sunday + timedelta(days=1)
        cls.created_class_ids = []
        cls.created_student_ids = []
        cls.created_lesson_ids = []
        cls.created_subject_ids = []
        cls.created_teacher_ids = []

    @classmethod
    def setUp(cls):
        # Endpoint tổng hợp đếm trên TOÀN BỘ dữ liệu nên mỗi test cần nền dữ liệu sạch.
        cls._cleanup_tracked()

    @classmethod
    def tearDownClass(cls):
        cls._cleanup_tracked()
        cls.db.close()

    @classmethod
    def _cleanup_tracked(cls):
        db = cls.db
        try:
            lesson_ids = list(cls.created_lesson_ids)
            class_ids = list(cls.created_class_ids)
            student_ids = list(cls.created_student_ids)
            if lesson_ids:
                db.query(Attendance).filter(Attendance.lesson_id.in_(lesson_ids)).delete(synchronize_session=False)
                db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(lesson_ids)).delete(synchronize_session=False)
            db.query(Lesson).filter(
                Lesson.id.in_(lesson_ids) | Lesson.class_id.in_(class_ids)
            ).delete(synchronize_session=False)
            db.query(StudentClass).filter(
                (StudentClass.student_id.in_(student_ids)) | (StudentClass.class_id.in_(class_ids))
            ).delete(synchronize_session=False)
            db.query(ClassSubject).filter(ClassSubject.class_id.in_(class_ids)).delete(synchronize_session=False)
            db.query(ClassTeacher).filter(ClassTeacher.class_id.in_(class_ids)).delete(synchronize_session=False)
            if student_ids:
                db.query(Student).filter(Student.id.in_(student_ids)).delete(synchronize_session=False)
            if class_ids:
                db.query(Class_).filter(Class_.id.in_(class_ids)).delete(synchronize_session=False)
            if cls.created_subject_ids:
                db.query(Subject).filter(Subject.id.in_(cls.created_subject_ids)).delete(synchronize_session=False)
            if cls.created_teacher_ids:
                db.query(Teacher).filter(Teacher.id.in_(cls.created_teacher_ids)).delete(synchronize_session=False)
            db.commit()
            db.expunge_all()
            cls.created_class_ids.clear()
            cls.created_student_ids.clear()
            cls.created_lesson_ids.clear()
            cls.created_subject_ids.clear()
            cls.created_teacher_ids.clear()
        except Exception:
            db.rollback()
            raise

    # ------------------------------------------------------------------
    # Data helpers
    # ------------------------------------------------------------------
    @classmethod
    def _make_class(cls, code: str, fee: float = 100000) -> Class_:
        obj = Class_(code=code, name=f"QA Weekly {code}", default_fee=fee, fee_type="per_session", status="active")
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_class_ids.append(obj.id)
        return obj

    @classmethod
    def _make_student(cls, code: str, deleted_at=None, status: str = "active") -> Student:
        obj = Student(code=code, full_name=f"QA Weekly {code}", status=status, deleted_at=deleted_at,
                      parent_name=f"PH {code}")
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        if deleted_at is None:
            cls.created_student_ids.append(obj.id)
        return obj

    @classmethod
    def _enroll(cls, student_id: int, class_id: int, status: str = "active") -> None:
        cls.db.add(StudentClass(student_id=student_id, class_id=class_id, status=status))
        cls.db.commit()

    @classmethod
    def _make_lesson(cls, class_id: int, day: date, status: str = "scheduled", makeup_for=None,
                     homework=False, homework_notes=None, notes=None, teacher_id=None) -> Lesson:
        obj = Lesson(
            class_id=class_id,
            date=day,
            start_time=time(18, 0),
            end_time=time(19, 30),
            status=status,
            makeup_for_lesson_id=makeup_for.id if makeup_for else None,
            homework_assigned=homework,
            homework_notes=homework_notes,
            notes=notes,
            teacher_id=teacher_id,
        )
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_lesson_ids.append(obj.id)
        return obj

    @classmethod
    def _attend(cls, lesson_id: int, student_id: int, status: str, notes: str = None) -> Attendance:
        obj = Attendance(lesson_id=lesson_id, student_id=student_id, status=status, notes=notes)
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        return obj

    # ------------------------------------------------------------------
    # 7 kịch bản kiểm thử
    # ------------------------------------------------------------------
    def test_weekly_center_report_kpis(self):
        """KPI trung tâm: tổng ca, hoàn thành/dự kiến/hủy, chuyên cần, BTVN, lượt học."""
        cls_obj = self._make_class("QA_WR_K")
        stu_a = self._make_student("QA_WR_K_S1")
        stu_b = self._make_student("QA_WR_K_S2")
        self._enroll(stu_a.id, cls_obj.id)
        self._enroll(stu_b.id, cls_obj.id)

        l1 = self._make_lesson(cls_obj.id, self.monday, status="completed")
        l2 = self._make_lesson(cls_obj.id, self.wednesday, status="completed", homework=True, homework_notes="Làm bài 1-5")
        l3 = self._make_lesson(cls_obj.id, self.sunday, status="scheduled")
        l4 = self._make_lesson(cls_obj.id, self.saturday, status="cancelled")
        self._attend(l1.id, stu_a.id, "present")
        self._attend(l1.id, stu_b.id, "present")
        self._attend(l2.id, stu_a.id, "late")
        self._attend(l2.id, stu_b.id, "excused")
        self._attend(l3.id, stu_b.id, "absent")

        res = self.client.get("/reports/weekly/center", params={
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()

        self.assertEqual(data["total_lessons"], 4)
        self.assertEqual(data["completed_lessons"], 2)
        self.assertEqual(data["scheduled_lessons"], 1)
        self.assertEqual(data["cancelled_lessons"], 1)
        self.assertEqual(data["homework_assigned_count"], 1)
        self.assertEqual(data["total_student_sessions"], 3)

        overview = data["attendance_overview"]
        self.assertEqual(overview["total_records"], 5)
        self.assertEqual(overview["present"], 2)
        self.assertEqual(overview["late"], 1)
        self.assertEqual(overview["excused"], 1)
        self.assertEqual(overview["absent"], 1)
        self.assertEqual(overview["attendance_rate"], 60.0)

    def test_weekly_center_report_class_breakdown(self):
        """Phân tích theo từng lớp: số ca, sĩ số, chuyên cần, môn/giáo viên hiển thị."""
        subject = Subject(name="QA Weekly Subject", status="active")
        teacher = Teacher(full_name="QA Weekly Teacher", code="QA_WR_T1", status="active", teaching_mode="both")
        self.db.add_all([subject, teacher])
        self.db.commit()
        self.db.refresh(subject)
        self.db.refresh(teacher)
        self.created_subject_ids.append(subject.id)
        self.created_teacher_ids.append(teacher.id)

        c1 = self._make_class("QA_WR_B1")
        c2 = self._make_class("QA_WR_B2")
        self.db.add_all([
            ClassSubject(class_id=c1.id, subject_id=subject.id),
            ClassTeacher(class_id=c1.id, teacher_id=teacher.id),
        ])
        self.db.commit()

        stu1 = self._make_student("QA_WR_B_S1")
        stu2 = self._make_student("QA_WR_B_S2")
        stu3 = self._make_student("QA_WR_B_S3")
        self._enroll(stu1.id, c1.id)
        self._enroll(stu2.id, c1.id)
        self._enroll(stu3.id, c2.id)

        c1_l1 = self._make_lesson(c1.id, self.monday, status="completed")
        c1_l2 = self._make_lesson(c1.id, self.wednesday, status="completed")
        c2_l1 = self._make_lesson(c2.id, self.monday, status="completed")
        self._attend(c1_l1.id, stu1.id, "present")
        self._attend(c1_l1.id, stu2.id, "absent")
        self._attend(c1_l2.id, stu1.id, "present")
        self._attend(c2_l1.id, stu3.id, "late")

        res = self.client.get("/reports/weekly/center", params={
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res.status_code, 200, res.text)
        breakdown = {item["class_id"]: item for item in res.json()["classes_breakdown"]}

        self.assertIn(c1.id, breakdown)
        self.assertIn(c2.id, breakdown)
        item1 = breakdown[c1.id]
        self.assertEqual(item1["total_lessons"], 2)
        self.assertEqual(item1["completed_lessons"], 2)
        self.assertEqual(item1["student_count"], 2)
        self.assertEqual(item1["attendance"]["total_records"], 3)
        self.assertEqual(item1["attendance"]["present"], 2)
        self.assertEqual(item1["attendance"]["absent"], 1)
        self.assertEqual(item1["subject_name"], "QA Weekly Subject")
        self.assertEqual(item1["teacher_name"], "QA Weekly Teacher")

        item2 = breakdown[c2.id]
        self.assertEqual(item2["total_lessons"], 1)
        self.assertEqual(item2["student_count"], 1)
        self.assertEqual(item2["attendance"]["late"], 1)

    def test_weekly_center_report_date_boundary(self):
        """Buổi trước Thứ Hai hoặc sau Chủ Nhật không bị tính lẫn vào tuần."""
        cls_obj = self._make_class("QA_WR_D")
        l_prev = self._make_lesson(cls_obj.id, self.before_week, status="completed")
        l_mon = self._make_lesson(cls_obj.id, self.monday, status="completed")
        l_sun = self._make_lesson(cls_obj.id, self.sunday, status="completed")
        l_next = self._make_lesson(cls_obj.id, self.after_week, status="completed")

        res = self.client.get("/reports/weekly/center", params={
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        breakdown_ids = {item["class_id"] for item in data["classes_breakdown"]}

        self.assertEqual(data["total_lessons"], 2)
        self.assertEqual(data["completed_lessons"], 2)
        self.assertIn(cls_obj.id, breakdown_ids)
        breakdown = next(i for i in data["classes_breakdown"] if i["class_id"] == cls_obj.id)
        self.assertEqual(breakdown["total_lessons"], 2)

    def test_weekly_student_report_details(self):
        """Chi tiết ca học của học sinh: thứ, giờ, điểm danh, BTVN, nhận xét."""
        cls_obj = self._make_class("QA_WR_S")
        stu = self._make_student("QA_WR_S_S1")
        self._enroll(stu.id, cls_obj.id)

        l1 = self._make_lesson(cls_obj.id, self.monday, status="completed", homework=True,
                               homework_notes="Hoàn thành tốt bài đại số", notes="Con tiếp thu nhanh")
        l2 = self._make_lesson(cls_obj.id, self.wednesday, status="completed", notes="Cần rèn thêm từ vựng")
        self._attend(l1.id, stu.id, "present", notes="Đi học đầy đủ")
        self._attend(l2.id, stu.id, "absent")

        res = self.client.get("/reports/weekly/student", params={
            "student_id": stu.id,
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()

        self.assertEqual(data["student_id"], stu.id)
        self.assertEqual(data["student_name"], stu.full_name)
        self.assertIn("Tuần", data["week_label"])
        self.assertEqual(len(data["sessions"]), 2)

        first, second = data["sessions"]
        self.assertEqual(first["lesson_id"], l1.id)
        self.assertEqual(first["day_of_week"], WEEKDAY_NAMES_VI[self.monday.weekday()])
        self.assertEqual(first["time_str"], "18:00 - 19:30")
        self.assertEqual(first["attendance_status"], "present")
        self.assertEqual(first["attendance_notes"], "Đi học đầy đủ")
        self.assertTrue(first["homework_assigned"])
        self.assertEqual(first["homework_notes"], "Hoàn thành tốt bài đại số")
        self.assertEqual(first["lesson_notes"], "Con tiếp thu nhanh")
        self.assertFalse(first["is_makeup"])

        self.assertEqual(second["attendance_status"], "absent")
        self.assertFalse(second["homework_assigned"])
        self.assertEqual(second["lesson_notes"], "Cần rèn thêm từ vựng")

        summary = data["attendance_summary"]
        self.assertEqual(summary["total_records"], 2)
        self.assertEqual(summary["present"], 1)
        self.assertEqual(summary["absent"], 1)
        self.assertEqual(summary["attendance_rate"], 50.0)
        self.assertEqual(data["homework_assigned_count"], 1)
        self.assertEqual(data["parent_name"], f"PH {stu.code}")

    def test_weekly_student_report_makeup_isolation(self):
        """Ca học bù của học sinh A không xuất hiện trong báo cáo tuần của học sinh B."""
        cls_obj = self._make_class("QA_WR_M")
        stu_a = self._make_student("QA_WR_M_S1")
        stu_b = self._make_student("QA_WR_M_S2")
        self._enroll(stu_a.id, cls_obj.id)
        self._enroll(stu_b.id, cls_obj.id)

        original = self._make_lesson(cls_obj.id, self.monday, status="completed")
        makeup = self._make_lesson(cls_obj.id, self.wednesday, status="completed", makeup_for=original)
        self.db.add(LessonStudent(lesson_id=makeup.id, student_id=stu_a.id))
        self.db.commit()
        self._attend(makeup.id, stu_a.id, "present")

        res_a = self.client.get("/reports/weekly/student", params={
            "student_id": stu_a.id,
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res_a.status_code, 200, res_a.text)
        ids_a = {item["lesson_id"] for item in res_a.json()["sessions"]}
        self.assertIn(makeup.id, ids_a)
        self.assertIn(original.id, ids_a)

        res_b = self.client.get("/reports/weekly/student", params={
            "student_id": stu_b.id,
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res_b.status_code, 200, res_b.text)
        ids_b = {item["lesson_id"] for item in res_b.json()["sessions"]}
        self.assertNotIn(makeup.id, ids_b)
        self.assertIn(original.id, ids_b)

    def test_weekly_student_report_inactive_or_deleted_student(self):
        """Học sinh bị xóa mềm -> 404; học sinh thôi học (chưa xóa) vẫn trả báo cáo đúng dữ liệu."""
        cls_obj = self._make_class("QA_WR_I")
        deleted_stu = self._make_student("QA_WR_I_S1", deleted_at=utc_now())
        inactive_stu = self._make_student("QA_WR_I_S2", status="inactive")
        self._enroll(inactive_stu.id, cls_obj.id)
        lesson = self._make_lesson(cls_obj.id, self.monday, status="completed")
        self._attend(lesson.id, inactive_stu.id, "present")

        res_deleted = self.client.get("/reports/weekly/student", params={
            "student_id": deleted_stu.id,
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res_deleted.status_code, 404)

        res_inactive = self.client.get("/reports/weekly/student", params={
            "student_id": inactive_stu.id,
            "start_date": self.monday.isoformat(),
            "end_date": self.sunday.isoformat(),
        })
        self.assertEqual(res_inactive.status_code, 200, res_inactive.text)
        data = res_inactive.json()
        self.assertEqual(len(data["sessions"]), 1)
        self.assertEqual(data["sessions"][0]["attendance_status"], "present")

    def test_weekly_reports_permission_scope(self):
        """Giáo viên mặc định (VIEW_ACADEMIC) chỉ thấy ca/lớp được phân công; staff vào được báo cáo tuần; accountant/parent bị chặn."""
        from app.models.user import User
        from app.middleware.auth import get_password_hash

        my_class = self._make_class("QA_WR_P1")
        other_class = self._make_class("QA_WR_P2")
        my_stu = self._make_student("QA_WR_P_S1")
        other_stu = self._make_student("QA_WR_P_S2")
        self._enroll(my_stu.id, my_class.id)
        self._enroll(other_stu.id, other_class.id)
        # Ca học của giáo viên 1 (teacher_test có teacher_id=1)
        my_lesson = self._make_lesson(my_class.id, self.monday, status="completed", teacher_id=1)
        # Ca học lớp khác không phân công cho giáo viên 1
        other_lesson = self._make_lesson(other_class.id, self.monday, status="completed", teacher_id=None)

        teacher_client = TestClient(app)
        teacher_client.headers.update(get_auth_headers("teacher_test"))

        staff_user = User(
            username="qa_weekly_staff",
            email="qa_weekly_staff@example.com",
            full_name="QA Weekly Staff",
            role="staff",
            is_active=True,
            password_hash=get_password_hash("Password123!"),
        )
        parent_user = User(
            username="qa_weekly_parent",
            email="qa_weekly_parent@example.com",
            full_name="QA Weekly Parent",
            role="parent",
            student_id=my_stu.id,
            is_active=True,
            password_hash=get_password_hash("Password123!"),
        )
        self.db.add_all([staff_user, parent_user])
        self.db.commit()

        try:
            # Teacher uses default VIEW_ACADEMIC without VIEW_FINANCIAL
            res_center = teacher_client.get("/reports/weekly/center", params={
                "start_date": self.monday.isoformat(),
                "end_date": self.sunday.isoformat(),
            })
            self.assertEqual(res_center.status_code, 200, res_center.text)
            data = res_center.json()
            breakdown_ids = {item["class_id"] for item in data["classes_breakdown"]}
            self.assertIn(my_class.id, breakdown_ids)
            self.assertNotIn(other_class.id, breakdown_ids)
            self.assertEqual(data["total_lessons"], 1)

            res_students = teacher_client.get("/reports/students")
            self.assertEqual(res_students.status_code, 200, res_students.text)
            self.assertEqual({item["id"] for item in res_students.json()["data"]}, {my_stu.id})

            res_forbidden = teacher_client.get("/reports/weekly/student", params={
                "student_id": other_stu.id,
                "start_date": self.monday.isoformat(),
                "end_date": self.sunday.isoformat(),
            })
            self.assertEqual(res_forbidden.status_code, 403)

            res_allowed = teacher_client.get("/reports/weekly/student", params={
                "student_id": my_stu.id,
                "start_date": self.monday.isoformat(),
                "end_date": self.sunday.isoformat(),
            })
            self.assertEqual(res_allowed.status_code, 200, res_allowed.text)
            ids = {item["lesson_id"] for item in res_allowed.json()["sessions"]}
            self.assertIn(my_lesson.id, ids)
            self.assertNotIn(other_lesson.id, ids)

            # Staff can access weekly center/student reports and student selector, but not financial summary
            staff_client = TestClient(app)
            staff_client.headers.update(get_auth_headers("qa_weekly_staff"))
            self.assertEqual(
                staff_client.get("/reports/weekly/center", params={"start_date": self.monday.isoformat(), "end_date": self.sunday.isoformat()}).status_code,
                200,
            )
            self.assertEqual(
                staff_client.get("/reports/weekly/student", params={"student_id": my_stu.id, "start_date": self.monday.isoformat(), "end_date": self.sunday.isoformat()}).status_code,
                200,
            )
            self.assertEqual(staff_client.get("/reports/students").status_code, 200)
            self.assertEqual(
                staff_client.get("/reports/finance-summary", params={"start_date": self.monday.isoformat(), "end_date": self.sunday.isoformat()}).status_code,
                403,
            )

            # Accountant and parent cannot access weekly reports
            for blocked_username in ("accountant_test", "qa_weekly_parent"):
                blocked_client = TestClient(app)
                blocked_client.headers.update(get_auth_headers(blocked_username))
                self.assertEqual(
                    blocked_client.get("/reports/weekly/center", params={"start_date": self.monday.isoformat(), "end_date": self.sunday.isoformat()}).status_code,
                    403,
                )
                self.assertEqual(
                    blocked_client.get("/reports/weekly/student", params={"student_id": my_stu.id, "start_date": self.monday.isoformat(), "end_date": self.sunday.isoformat()}).status_code,
                    403,
                )
        finally:
            self.db.query(User).filter(User.username.in_(["qa_weekly_staff", "qa_weekly_parent"])).delete(synchronize_session=False)
            self.db.commit()


if __name__ == "__main__":
    unittest.main()
