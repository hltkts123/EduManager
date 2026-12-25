from datetime import date, time

from app.models.attendance import Attendance
from app.models.lesson import Lesson
from tests.helpers import get_auth_headers


def test_student_and_class_attendance_stats_share_the_same_calculation(client, db_session):
    lesson = Lesson(
        class_id=1,
        subject_id=1,
        teacher_id=1,
        date=date(2026, 10, 13),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="completed",
    )
    db_session.add(lesson)
    db_session.flush()
    db_session.add(Attendance(lesson_id=lesson.id, student_id=1, status="late"))
    db_session.commit()

    headers = get_auth_headers("admin")
    student_stats = client.get("/students/1/attendance-stats", headers=headers)
    class_stats = client.get("/classes/1/attendance-stats", headers=headers)
    global_stats = client.get("/attendance/stats?student_id=1", headers=headers)

    assert student_stats.status_code == 200
    assert class_stats.status_code == 200
    assert global_stats.status_code == 200
    assert student_stats.json() == {"present": 0, "absent": 0, "excused": 0, "late": 1, "makeup": 0}
    assert class_stats.json() == student_stats.json()
    assert global_stats.json() == student_stats.json()
