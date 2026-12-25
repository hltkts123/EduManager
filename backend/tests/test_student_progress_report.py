import unittest
from datetime import date, datetime, time, timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.teacher import Teacher
from app.models.subject import Subject
from tests.helpers import get_auth_headers

client = TestClient(app)

class TestStudentProgressReport(unittest.TestCase):
    def setUp(self):
        self.db = SessionLocal()
        self.headers = get_auth_headers("admin")
        self.ts = int(datetime.now().timestamp() * 1000)

    def tearDown(self):
        self.db.close()

    def test_01_correct_student_and_metadata(self):
        st = Student(code=f"HS_RPT_{self.ts}_1", full_name="Nguyen Van A", grade=10, parent_phone="0901234567")
        c = Class_(code=f"CLS_RPT_{self.ts}_1", name="Toan 10")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        today = date.today()
        start = (today - timedelta(days=7)).strftime("%Y-%m-%d")
        end = today.strftime("%Y-%m-%d")

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={start}&end_date={end}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["student_id"], st.id)
        self.assertEqual(data["student_name"], "Nguyen Van A")
        self.assertEqual(data["student_code"], st.code)
        self.assertEqual(data["grade"], 10)
        self.assertEqual(data["parent_phone"], "0901234567")
        self.assertIn("Toan 10", data["classes"])

    def test_02_date_range_validation(self):
        st = Student(code=f"HS_RPT_{self.ts}_2", full_name="Student 2")
        self.db.add(st)
        self.db.commit()

        # start_date > end_date must return 400
        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date=2026-09-20&end_date=2026-09-10", headers=self.headers)
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Ngày bắt đầu phải nhỏ hơn hoặc bằng", resp.json()["detail"])

    def test_03_inclusive_boundary_dates(self):
        st = Student(code=f"HS_RPT_{self.ts}_3", full_name="Student 3")
        c = Class_(code=f"CLS_RPT_{self.ts}_3", name="Vat Ly 11")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d1 = date.today() - timedelta(days=10)
        d2 = date.today() - timedelta(days=5)

        # Lesson exactly on start_date
        l1 = Lesson(class_id=c.id, date=d1, start_time=time(8, 0), end_time=time(10, 0), status="completed")
        # Lesson exactly on end_date
        l2 = Lesson(class_id=c.id, date=d2, start_time=time(14, 0), end_time=time(16, 0), status="completed")
        # Lesson outside boundary (earlier)
        l3 = Lesson(class_id=c.id, date=d1 - timedelta(days=1), start_time=time(8, 0), end_time=time(10, 0), status="completed")
        # Lesson outside boundary (later)
        l4 = Lesson(class_id=c.id, date=d2 + timedelta(days=1), start_time=time(8, 0), end_time=time(10, 0), status="completed")

        self.db.add_all([l1, l2, l3, l4])
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={d1}&end_date={d2}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["attendance_summary"]["total_sessions"], 2)
        reported_dates = [s["date"] for s in data["sessions"]]
        self.assertIn(d1.isoformat(), reported_dates)
        self.assertIn(d2.isoformat(), reported_dates)

    def test_04_attendance_counts_and_rate(self):
        st = Student(code=f"HS_RPT_{self.ts}_4", full_name="Student 4")
        c = Class_(code=f"CLS_RPT_{self.ts}_4", name="Hoa Hoc 12")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d = date.today() - timedelta(days=4)
        l1 = Lesson(class_id=c.id, date=d, start_time=time(8, 0), end_time=time(10, 0), status="completed")
        l2 = Lesson(class_id=c.id, date=d + timedelta(days=1), start_time=time(8, 0), end_time=time(10, 0), status="completed")
        l3 = Lesson(class_id=c.id, date=d + timedelta(days=2), start_time=time(8, 0), end_time=time(10, 0), status="completed")
        l4 = Lesson(class_id=c.id, date=d + timedelta(days=3), start_time=time(8, 0), end_time=time(10, 0), status="completed")
        self.db.add_all([l1, l2, l3, l4])
        self.db.commit()

        # Attendance: 1 present, 1 late, 1 excused, 1 absent
        a1 = Attendance(lesson_id=l1.id, student_id=st.id, status="present", notes="Hoc tot")
        a2 = Attendance(lesson_id=l2.id, student_id=st.id, status="late", notes="Tre 15p")
        a3 = Attendance(lesson_id=l3.id, student_id=st.id, status="excused", notes="Benh")
        a4 = Attendance(lesson_id=l4.id, student_id=st.id, status="absent", notes="Ko phep")
        self.db.add_all([a1, a2, a3, a4])
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={d}&end_date={d + timedelta(days=3)}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        summary = resp.json()["attendance_summary"]
        self.assertEqual(summary["total_sessions"], 4)
        self.assertEqual(summary["recorded_sessions"], 4)
        self.assertEqual(summary["present"], 1)
        self.assertEqual(summary["late"], 1)
        self.assertEqual(summary["excused"], 1)
        self.assertEqual(summary["absent"], 1)
        # Attendance rate = (present + late) / 4 * 100 = 2/4 * 100 = 50.0%
        self.assertEqual(summary["attendance_rate"], 50.0)

    def test_04b_scheduled_lesson_with_attendance_is_reported(self):
        """Attendance is also evidence that a scheduled lesson took place."""
        st = Student(code=f"HS_RPT_{self.ts}_4B", full_name="Student 4B")
        c = Class_(code=f"CLS_RPT_{self.ts}_4B", name="English 10")
        self.db.add_all([st, c])
        self.db.commit()

        self.db.add(StudentClass(student_id=st.id, class_id=c.id, status="active"))
        self.db.commit()

        d = date.today() - timedelta(days=1)
        lesson = Lesson(
            class_id=c.id,
            date=d,
            start_time=time(9, 0),
            end_time=time(10, 0),
            status="scheduled",
        )
        self.db.add(lesson)
        self.db.commit()
        self.db.add(Attendance(lesson_id=lesson.id, student_id=st.id, status="present"))
        self.db.commit()

        resp = client.get(
            f"/reports/student-progress?student_id={st.id}&start_date={d}&end_date={d}",
            headers=self.headers,
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["attendance_summary"]["total_sessions"], 1)
        self.assertEqual(data["attendance_summary"]["recorded_sessions"], 1)
        self.assertEqual(data["attendance_summary"]["unrecorded_sessions"], 0)
        self.assertEqual(data["sessions"][0]["lesson_status"], "scheduled")

    def test_05_cancelled_excluded(self):
        st = Student(code=f"HS_RPT_{self.ts}_5", full_name="Student 5")
        c = Class_(code=f"CLS_RPT_{self.ts}_5", name="English")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d = date.today() - timedelta(days=2)
        l_cancelled = Lesson(class_id=c.id, date=d, start_time=time(9, 0), end_time=time(11, 0), status="cancelled")
        self.db.add(l_cancelled)
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={d}&end_date={d}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["attendance_summary"]["total_sessions"], 0)

    def test_06_rescheduled_excluded(self):
        st = Student(code=f"HS_RPT_{self.ts}_6", full_name="Student 6")
        c = Class_(code=f"CLS_RPT_{self.ts}_6", name="Biology")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d = date.today() - timedelta(days=2)
        l_rescheduled = Lesson(class_id=c.id, date=d, start_time=time(9, 0), end_time=time(11, 0), status="rescheduled")
        self.db.add(l_rescheduled)
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={d}&end_date={d}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["attendance_summary"]["total_sessions"], 0)

    def test_07_future_lesson_handling(self):
        st = Student(code=f"HS_RPT_{self.ts}_7", full_name="Student 7")
        c = Class_(code=f"CLS_RPT_{self.ts}_7", name="History")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d_future = date.today() + timedelta(days=3)
        l_future = Lesson(class_id=c.id, date=d_future, start_time=time(9, 0), end_time=time(11, 0), status="completed")
        self.db.add(l_future)
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={date.today()}&end_date={d_future}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        # Future lessons must NOT count
        self.assertEqual(resp.json()["attendance_summary"]["total_sessions"], 0)

    def test_08_two_students_isolated(self):
        st_a = Student(code=f"HS_RPT_{self.ts}_8A", full_name="Student A")
        st_b = Student(code=f"HS_RPT_{self.ts}_8B", full_name="Student B")
        c = Class_(code=f"CLS_RPT_{self.ts}_8", name="Geography")
        self.db.add_all([st_a, st_b, c])
        self.db.commit()

        self.db.add_all([
            StudentClass(student_id=st_a.id, class_id=c.id, status="active"),
            StudentClass(student_id=st_b.id, class_id=c.id, status="active"),
        ])
        self.db.commit()

        d = date.today() - timedelta(days=1)
        l = Lesson(class_id=c.id, date=d, start_time=time(9, 0), end_time=time(10, 0), status="completed")
        self.db.add(l)
        self.db.commit()

        # A is present, B is absent
        self.db.add_all([
            Attendance(lesson_id=l.id, student_id=st_a.id, status="present"),
            Attendance(lesson_id=l.id, student_id=st_b.id, status="absent"),
        ])
        self.db.commit()

        # Report for A
        resp_a = client.get(f"/reports/student-progress?student_id={st_a.id}&start_date={d}&end_date={d}", headers=self.headers)
        self.assertEqual(resp_a.status_code, 200)
        self.assertEqual(resp_a.json()["attendance_summary"]["present"], 1)
        self.assertEqual(resp_a.json()["attendance_summary"]["absent"], 0)

        # Report for B
        resp_b = client.get(f"/reports/student-progress?student_id={st_b.id}&start_date={d}&end_date={d}", headers=self.headers)
        self.assertEqual(resp_b.status_code, 200)
        self.assertEqual(resp_b.json()["attendance_summary"]["present"], 0)
        self.assertEqual(resp_b.json()["attendance_summary"]["absent"], 1)

    def test_09_no_duplicate_lessons(self):
        st = Student(code=f"HS_RPT_{self.ts}_9", full_name="Student 9")
        c = Class_(code=f"CLS_RPT_{self.ts}_9", name="Music")
        self.db.add_all([st, c])
        self.db.commit()

        sc = StudentClass(student_id=st.id, class_id=c.id, status="active")
        self.db.add(sc)
        self.db.commit()

        d = date.today() - timedelta(days=1)
        l = Lesson(class_id=c.id, date=d, start_time=time(9, 0), end_time=time(10, 0), status="completed")
        self.db.add(l)
        self.db.commit()

        # Student is enrolled in class AND also in LessonStudent
        ls = LessonStudent(lesson_id=l.id, student_id=st.id)
        self.db.add(ls)
        self.db.commit()

        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={d}&end_date={d}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        # Should count as 1 session, not 2
        self.assertEqual(resp.json()["attendance_summary"]["total_sessions"], 1)
        self.assertEqual(len(resp.json()["sessions"]), 1)

    def test_10_no_data_student(self):
        st = Student(code=f"HS_RPT_{self.ts}_10", full_name="Student No Data")
        self.db.add(st)
        self.db.commit()

        today = date.today().strftime("%Y-%m-%d")
        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={today}&end_date={today}", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["attendance_summary"]["total_sessions"], 0)
        self.assertIsNone(data["attendance_summary"]["attendance_rate"])
        self.assertEqual(len(data["sessions"]), 0)

    def test_11_authorized_role_accountant(self):
        st = Student(code=f"HS_RPT_{self.ts}_11", full_name="Student 11")
        self.db.add(st)
        self.db.commit()

        accountant_headers = get_auth_headers("accountant_test")
        today = date.today().strftime("%Y-%m-%d")
        resp = client.get(f"/reports/student-progress?student_id={st.id}&start_date={today}&end_date={today}", headers=accountant_headers)
        self.assertEqual(resp.status_code, 200)

    def test_12_unauthorized_role_and_unauthenticated(self):
        st = Student(code=f"HS_RPT_{self.ts}_12", full_name="Student 12")
        self.db.add(st)
        self.db.commit()

        today = date.today().strftime("%Y-%m-%d")

        # Unauthenticated request -> 401
        resp_anon = client.get(f"/reports/student-progress?student_id={st.id}&start_date={today}&end_date={today}")
        self.assertEqual(resp_anon.status_code, 401)

        # Teacher role -> 403
        teacher_headers = get_auth_headers("teacher_test")
        resp_tch = client.get(f"/reports/student-progress?student_id={st.id}&start_date={today}&end_date={today}", headers=teacher_headers)
        self.assertEqual(resp_tch.status_code, 403)

        # Staff role -> 403
        staff_headers = get_auth_headers("staff_test")
        resp_stf = client.get(f"/reports/student-progress?student_id={st.id}&start_date={today}&end_date={today}", headers=staff_headers)
        self.assertEqual(resp_stf.status_code, 403)

if __name__ == "__main__":
    unittest.main()
