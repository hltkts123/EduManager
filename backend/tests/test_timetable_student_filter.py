"""TASK-02: Bộ lọc học sinh trong Thời khóa biểu — kiểm thử backend GET /lessons?student_id=.

5 kịch bản theo đặc tả kế hoạch Mục 5.5.A: gán trực tiếp LessonStudent, ghi danh lớp,
cách ly ca học bù, loại học sinh đã rút khỏi lớp, và tương thích ngược khi không
truyền student_id. Chạy trên DB sandbox edumanager_pytest.db.
"""
import unittest
from datetime import date, time

from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from tests.helpers import get_auth_headers


class TestTimetableStudentFilter(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()
        cls.created_class_ids = []
        cls.created_student_ids = []
        cls.created_lesson_ids = []

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            lesson_ids = list(cls.created_lesson_ids)
            if lesson_ids:
                db.query(LessonStudent).filter(LessonStudent.lesson_id.in_(lesson_ids)).delete(synchronize_session=False)
                db.query(Lesson).filter(Lesson.id.in_(lesson_ids)).delete(synchronize_session=False)
            if cls.created_student_ids:
                db.query(StudentClass).filter(StudentClass.student_id.in_(cls.created_student_ids)).delete(synchronize_session=False)
                db.query(Student).filter(Student.id.in_(cls.created_student_ids)).delete(synchronize_session=False)
            if cls.created_class_ids:
                db.query(Class_).filter(Class_.id.in_(cls.created_class_ids)).delete(synchronize_session=False)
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
    def _make_class(cls, code: str) -> Class_:
        obj = Class_(code=code, name=f"QA TTB {code}", default_fee=100000, fee_type="per_session", status="active")
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_class_ids.append(obj.id)
        return obj

    @classmethod
    def _make_student(cls, code: str) -> Student:
        obj = Student(code=code, full_name=f"QA TTB Student {code}", status="active")
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_student_ids.append(obj.id)
        return obj

    @classmethod
    def _enroll(cls, student_id: int, class_id: int, status: str = "active") -> None:
        cls.db.add(StudentClass(student_id=student_id, class_id=class_id, status=status))
        cls.db.commit()

    @classmethod
    def _make_lesson(cls, class_id: int, day: int, makeup_for=None) -> Lesson:
        obj = Lesson(
            class_id=class_id,
            date=date(2026, 11, day),
            start_time=time(18, 0),
            end_time=time(19, 30),
            status="scheduled",
            makeup_for_lesson_id=makeup_for.id if makeup_for else None,
        )
        cls.db.add(obj)
        cls.db.commit()
        cls.db.refresh(obj)
        cls.created_lesson_ids.append(obj.id)
        return obj

    @classmethod
    def _assign(cls, lesson_id: int, student_id: int) -> None:
        cls.db.add(LessonStudent(lesson_id=lesson_id, student_id=student_id))
        cls.db.commit()

    def _get_lesson_ids(self, **params) -> set:
        res = self.client.get("/lessons", params=params)
        self.assertEqual(res.status_code, 200, res.text)
        return {item["id"] for item in res.json()}

    # ------------------------------------------------------------------
    # 5 kịch bản kiểm thử
    # ------------------------------------------------------------------
    def test_get_lessons_filter_by_student_direct_assignment(self):
        """Ca học gán trực tiếp qua LessonStudent được trả về cho học sinh đó."""
        cls_obj = self._make_class("QA_TTB_A")
        stu = self._make_student("QA_TTB_A_S1")
        # Học sinh KHÔNG ghi danh lớp -> chỉ khớp nhờ phân công trực tiếp
        lesson = self._make_lesson(cls_obj.id, 3)
        other = self._make_lesson(cls_obj.id, 4)
        self._assign(lesson.id, stu.id)

        result = self._get_lesson_ids(student_id=stu.id)

        self.assertIn(lesson.id, result)
        self.assertNotIn(other.id, result)

    def test_get_lessons_filter_by_student_class_enrollment(self):
        """Ca học thường của lớp được trả về nhờ ghi danh StudentClass active."""
        cls_obj = self._make_class("QA_TTB_B")
        stu = self._make_student("QA_TTB_B_S1")
        self._enroll(stu.id, cls_obj.id)
        lesson = self._make_lesson(cls_obj.id, 5)  # không có LessonStudent

        result = self._get_lesson_ids(student_id=stu.id)

        self.assertIn(lesson.id, result)

    def test_get_lessons_filter_makeup_lesson_isolation(self):
        """Ca học bù chỉ dành cho học sinh được chỉ định; bạn cùng lớp không thấy."""
        cls_obj = self._make_class("QA_TTB_C")
        stu_a = self._make_student("QA_TTB_C_S1")
        stu_b = self._make_student("QA_TTB_C_S2")
        self._enroll(stu_a.id, cls_obj.id)
        self._enroll(stu_b.id, cls_obj.id)

        original = self._make_lesson(cls_obj.id, 6)
        makeup = self._make_lesson(cls_obj.id, 20, makeup_for=original)
        self._assign(makeup.id, stu_a.id)  # ca bù chỉ dành cho A

        result_a = self._get_lesson_ids(student_id=stu_a.id)
        result_b = self._get_lesson_ids(student_id=stu_b.id)

        self.assertIn(makeup.id, result_a)
        self.assertNotIn(makeup.id, result_b)
        # Ca thường của lớp vẫn thấy với cả hai
        self.assertIn(original.id, result_a)
        self.assertIn(original.id, result_b)

    def test_get_lessons_filter_inactive_student_excluded(self):
        """Học sinh đã rút khỏi lớp (withdrawn) không thấy ca học của lớp đó."""
        cls_obj = self._make_class("QA_TTB_D")
        stu = self._make_student("QA_TTB_D_S1")
        self._enroll(stu.id, cls_obj.id, status="withdrawn")
        lesson = self._make_lesson(cls_obj.id, 7)

        result = self._get_lesson_ids(student_id=stu.id)

        self.assertNotIn(lesson.id, result)

    def test_get_lessons_no_student_filter_preserves_all(self):
        """Không truyền student_id: trả về đầy đủ ca học như cũ (tương thích ngược)."""
        cls_obj = self._make_class("QA_TTB_E")
        stu_a = self._make_student("QA_TTB_E_S1")
        stu_b = self._make_student("QA_TTB_E_S2")
        self._enroll(stu_a.id, cls_obj.id)
        self._enroll(stu_b.id, cls_obj.id)

        l1 = self._make_lesson(cls_obj.id, 8)
        l2 = self._make_lesson(cls_obj.id, 9)
        original = self._make_lesson(cls_obj.id, 10)
        makeup = self._make_lesson(cls_obj.id, 21, makeup_for=original)
        self._assign(makeup.id, stu_a.id)

        unfiltered = self._get_lesson_ids()
        mine = {l.id for l in (l1, l2, original, makeup)}
        self.assertTrue(mine.issubset(unfiltered))

        # Lọc theo lớp vẫn hoạt động bình thường cùng các tham số cũ
        by_class = self._get_lesson_ids(class_id=cls_obj.id)
        self.assertTrue(mine.issubset(by_class))


if __name__ == "__main__":
    unittest.main()
