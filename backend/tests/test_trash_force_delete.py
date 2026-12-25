import pytest
from datetime import datetime, date, time, timedelta, timezone
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher, TeacherSubject, TeacherGrade
from app.models.class_ import Class_, ClassGrade, ClassSubject, ClassTeacher
from app.models.subject import Subject, SubjectGrade
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment, TuitionPaymentIntent, TuitionReminder, TuitionNoticeHistory
from app.utils.time import utc_now
from app.models.audit import AuditLog
from tests.helpers import get_auth_headers


def test_force_delete_auth(client, db_session):
    """Requires admin permissions."""
    # Unauthenticated
    res = client.post("/trash/force-delete/preview/students", json=[1])
    assert res.status_code == 401

    res = client.post("/trash/force-delete/execute/students", json=[1])
    assert res.status_code == 401

    # Teacher role (forbidden)
    teacher_headers = get_auth_headers("teacher_test")
    res = client.post("/trash/force-delete/preview/students", json=[1], headers=teacher_headers)
    assert res.status_code == 403

    res = client.post("/trash/force-delete/execute/students", json=[1], headers=teacher_headers)
    assert res.status_code == 403


def test_force_delete_rejects_active_records(client, db_session):
    """Active records (deleted_at is None) must NEVER be force deleted."""
    admin_headers = get_auth_headers("admin")
    s_active = Student(full_name="Active Student Test", code="HS_ACT_FD", status="active", deleted_at=None)
    db_session.add(s_active)
    db_session.commit()
    db_session.refresh(s_active)

    # Preview rejects
    res = client.post("/trash/force-delete/preview/students", json=[s_active.id], headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["eligible_count"] == 0
    assert data["rejected_count"] == 1
    assert "chưa xóa mềm" in data["rejected_items"][0]["reason"]

    # Execute rejects
    res2 = client.post("/trash/force-delete/execute/students", json=[s_active.id], headers=admin_headers)
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["deleted_count"] == 0
    assert data2["rejected_count"] == 1
    assert "chưa xóa mềm" in data2["rejected_items"][0]["reason"]

    # Verify student is untouched
    assert db_session.query(Student).filter(Student.id == s_active.id).first() is not None


def test_force_delete_lesson_cascades_attendance(client, db_session):
    """Buổi học: xóa điểm danh và lesson_students liên quan trước rồi xóa buổi học."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # Create soft-deleted lesson with attendance and students
    c = Class_(code="C_FD_L", name="Class FD Lesson", status="active")
    s1 = Student(code="HS_L1", full_name="Student L1", status="active")
    s2 = Student(code="HS_L2", full_name="Student L2", status="active")
    db_session.add_all([c, s1, s2])
    db_session.flush()

    lesson = Lesson(
        class_id=c.id,
        date=date.today(),
        start_time=time(9, 0),
        end_time=time(10, 30),
        status="scheduled",
        deleted_at=now,
    )
    db_session.add(lesson)
    db_session.flush()

    att1 = Attendance(lesson_id=lesson.id, student_id=s1.id, status="present")
    att2 = Attendance(lesson_id=lesson.id, student_id=s2.id, status="absent")
    ls1 = LessonStudent(lesson_id=lesson.id, student_id=s1.id)
    ls2 = LessonStudent(lesson_id=lesson.id, student_id=s2.id)
    db_session.add_all([att1, att2, ls1, ls2])
    db_session.commit()

    # 1. Preview
    res = client.post("/trash/force-delete/preview/lessons", json=[lesson.id], headers=admin_headers)
    assert res.status_code == 200
    pdata = res.json()
    assert pdata["eligible_count"] == 1
    assert pdata["records_to_delete"]["total"] == 4  # 2 attendance + 2 lesson_students

    # 2. Execute Yes
    res2 = client.post("/trash/force-delete/execute/lessons", json=[lesson.id], headers=admin_headers)
    assert res2.status_code == 200
    edata = res2.json()
    assert edata["deleted_count"] == 1
    assert edata["deleted_ids"] == [lesson.id]

    # Verify no orphans and lesson deleted
    assert db_session.query(Lesson).filter(Lesson.id == lesson.id).first() is None
    assert db_session.query(Attendance).filter(Attendance.lesson_id == lesson.id).count() == 0
    assert db_session.query(LessonStudent).filter(LessonStudent.lesson_id == lesson.id).count() == 0

    # Verify audit log
    audit = db_session.query(AuditLog).filter(
        AuditLog.action == "trash.force_delete",
        AuditLog.entity_type == "lessons",
        AuditLog.entity_id == lesson.id
    ).first()
    assert audit is not None


def test_force_delete_teacher_unlinks_lessons_and_preserves_history(client, db_session):
    """Giáo viên: gỡ liên kết khỏi lớp và buổi học, giữ lại dữ liệu buổi học."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    teacher = Teacher(code="GV_FD1", full_name="Teacher Force Delete", status="active", deleted_at=now)
    c = Class_(code="C_FD_T", name="Class FD Teacher", status="active")
    sub = Subject(name="Toán FD", status="active")
    db_session.add_all([teacher, c, sub])
    db_session.flush()

    ct = ClassTeacher(class_id=c.id, teacher_id=teacher.id)
    ts = TeacherSubject(teacher_id=teacher.id, subject_id=sub.id)
    tg = TeacherGrade(teacher_id=teacher.id, grade=10)

    lesson1 = Lesson(class_id=c.id, teacher_id=teacher.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    lesson2 = Lesson(class_id=c.id, teacher_id=teacher.id, date=date.today(), start_time=time(14, 0), end_time=time(15, 0), status="scheduled")
    db_session.add_all([ct, ts, tg, lesson1, lesson2])
    db_session.commit()

    # Preview
    res = client.post("/trash/force-delete/preview/teachers", json=[teacher.id], headers=admin_headers)
    assert res.status_code == 200
    pdata = res.json()
    assert pdata["eligible_count"] == 1
    assert pdata["records_to_retain"]["total"] == 2  # 2 lessons retained
    assert pdata["records_to_delete"]["total"] == 3  # ct, ts, tg

    # Execute
    res2 = client.post("/trash/force-delete/execute/teachers", json=[teacher.id], headers=admin_headers)
    assert res2.status_code == 200
    edata = res2.json()
    assert edata["deleted_count"] == 1

    # Verify teacher deleted
    assert db_session.query(Teacher).filter(Teacher.id == teacher.id).first() is None
    # Verify lessons PRESERVED with teacher_id unlinked (None)
    db_session.expire_all()
    l1 = db_session.query(Lesson).filter(Lesson.id == lesson1.id).first()
    l2 = db_session.query(Lesson).filter(Lesson.id == lesson2.id).first()
    assert l1 is not None and l1.teacher_id is None
    assert l2 is not None and l2.teacher_id is None


def test_force_delete_class_refused_if_has_lessons_or_invoices(client, db_session):
    """Lớp học: Không xóa cưỡng bức nếu có lịch sử buổi học hoặc hóa đơn."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # Class with lesson
    c_with_lesson = Class_(code="C_BLOCKED_L", name="Class with Lesson", status="active", deleted_at=now)
    db_session.add(c_with_lesson)
    db_session.flush()

    lesson = Lesson(class_id=c_with_lesson.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    db_session.add(lesson)
    db_session.commit()

    # Class clean (only associations, no lesson/invoice)
    c_clean = Class_(code="C_CLEAN_FD", name="Class Clean", status="active", deleted_at=now)
    db_session.add(c_clean)
    db_session.flush()
    cg = ClassGrade(class_id=c_clean.id, grade=11)
    db_session.add(cg)
    db_session.commit()

    # Preview bulk
    res = client.post("/trash/force-delete/preview/classes", json=[c_with_lesson.id, c_clean.id], headers=admin_headers)
    assert res.status_code == 200
    pdata = res.json()
    assert pdata["total_selected"] == 2
    assert pdata["eligible_count"] == 1
    assert pdata["rejected_count"] == 1
    assert pdata["rejected_items"][0]["id"] == c_with_lesson.id
    assert "buổi học" in pdata["rejected_items"][0]["reason"]

    # Execute
    res2 = client.post("/trash/force-delete/execute/classes", json=[c_with_lesson.id, c_clean.id], headers=admin_headers)
    assert res2.status_code == 200
    edata = res2.json()
    assert edata["deleted_count"] == 1
    assert edata["deleted_ids"] == [c_clean.id]
    assert edata["rejected_count"] == 1
    assert edata["rejected_items"][0]["id"] == c_with_lesson.id

    # Verify c_with_lesson STILL EXISTS
    assert db_session.query(Class_).filter(Class_.id == c_with_lesson.id).first() is not None
    # Verify c_clean is deleted
    assert db_session.query(Class_).filter(Class_.id == c_clean.id).first() is None


def test_force_delete_student_cascades_safely_in_order(client, db_session):
    """Học sinh: Cascade xóa payment -> invoice -> attendance -> lesson_student -> student_class -> student."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    c = Class_(code="C_FD_S", name="Class FD Student", status="active")
    s = Student(code="HS_FD_FULL", full_name="Student With Full Records", status="active", deleted_at=now)
    db_session.add_all([c, s])
    db_session.flush()

    sc = StudentClass(student_id=s.id, class_id=c.id, status="active")
    l = Lesson(class_id=c.id, date=date.today(), start_time=time(10, 0), end_time=time(11, 0), status="scheduled")
    db_session.add_all([sc, l])
    db_session.flush()

    ls = LessonStudent(lesson_id=l.id, student_id=s.id)
    att = Attendance(lesson_id=l.id, student_id=s.id, status="present")
    inv = TuitionInvoice(student_id=s.id, class_id=c.id, period="2026-10", base_amount=500000, total_due=500000, total_paid=500000, remaining=0, status="paid")
    db_session.add_all([ls, att, inv])
    db_session.flush()

    pay = TuitionPayment(invoice_id=inv.id, student_id=s.id, amount=500000, payment_date=datetime.now(timezone.utc), method="transfer")
    db_session.add(pay)
    db_session.commit()

    # Preview
    res = client.post("/trash/force-delete/preview/students", json=[s.id], headers=admin_headers)
    assert res.status_code == 200
    pdata = res.json()
    assert pdata["eligible_count"] == 1
    assert pdata["records_to_delete"]["total"] == 5  # pay, inv, att, ls, sc

    # Execute
    res2 = client.post("/trash/force-delete/execute/students", json=[s.id], headers=admin_headers)
    assert res2.status_code == 200
    edata = res2.json()
    assert edata["deleted_count"] == 1
    assert edata["deleted_ids"] == [s.id]

    # Verify all child and parent records deleted cleanly
    assert db_session.query(Student).filter(Student.id == s.id).first() is None
    assert db_session.query(TuitionPayment).filter(TuitionPayment.student_id == s.id).count() == 0
    assert db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == s.id).count() == 0
    assert db_session.query(Attendance).filter(Attendance.student_id == s.id).count() == 0
    assert db_session.query(LessonStudent).filter(LessonStudent.student_id == s.id).count() == 0
    assert db_session.query(StudentClass).filter(StudentClass.student_id == s.id).count() == 0


def test_force_delete_subject_unlinks_lessons_and_preserves_history(client, db_session):
    """Môn học: gỡ liên kết khỏi lớp và buổi học, giữ lại dữ liệu buổi học."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    sub = Subject(name="Lý FD", status="active", deleted_at=now)
    c = Class_(code="C_FD_SUB", name="Class FD Sub", status="active")
    t = Teacher(code="GV_SUB", full_name="Teacher Sub", status="active")
    db_session.add_all([sub, c, t])
    db_session.flush()

    cs = ClassSubject(class_id=c.id, subject_id=sub.id)
    ts = TeacherSubject(teacher_id=t.id, subject_id=sub.id)
    sg = SubjectGrade(subject_id=sub.id, grade=12)
    lesson = Lesson(class_id=c.id, subject_id=sub.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    db_session.add_all([cs, ts, sg, lesson])
    db_session.commit()

    res = client.post("/trash/force-delete/execute/subjects", json=[sub.id], headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["deleted_count"] == 1

    # Verify subject deleted and lesson unlinked
    assert db_session.query(Subject).filter(Subject.id == sub.id).first() is None
    db_session.expire_all()
    l = db_session.query(Lesson).filter(Lesson.id == lesson.id).first()
    assert l is not None and l.subject_id is None


def test_force_delete_class_with_only_lesson_series_is_refused(client, db_session):
    """Lớp học chỉ có LessonSeries (chưa có Lesson nào): preview và execute đều phải từ chối kèm lý do chuỗi lịch lặp."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    # Class with LessonSeries but 0 lessons
    c_series_only = Class_(code="C_SERIES_ONLY", name="Class With Series Only", status="active", deleted_at=now)
    db_session.add(c_series_only)
    db_session.flush()

    series = LessonSeries(
        class_id=c_series_only.id,
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="active"
    )
    db_session.add(series)
    db_session.commit()

    # 1. Preview must refuse
    res = client.post("/trash/force-delete/preview/classes", json=[c_series_only.id], headers=admin_headers)
    assert res.status_code == 200
    pdata = res.json()
    assert pdata["eligible_count"] == 0
    assert pdata["rejected_count"] == 1
    assert "chuỗi lịch lặp" in pdata["rejected_items"][0]["reason"]

    # 2. Execute must refuse and rollback safely (no FK error)
    res2 = client.post("/trash/force-delete/execute/classes", json=[c_series_only.id], headers=admin_headers)
    assert res2.status_code == 200
    edata = res2.json()
    assert edata["deleted_count"] == 0
    assert edata["rejected_count"] == 1
    assert "chuỗi lịch lặp" in edata["rejected_items"][0]["reason"]

    # Verify class still exists
    assert db_session.query(Class_).filter(Class_.id == c_series_only.id).first() is not None


def test_permanent_delete_class_with_lesson_series_is_refused(client, db_session):
    """ensure_can_hard_delete_class từ chối lớp học có LessonSeries."""
    admin_headers = get_auth_headers("admin")
    now = datetime.now(timezone.utc)

    c = Class_(code="C_HARD_SERIES", name="Class Hard Series", status="active", deleted_at=now)
    db_session.add(c)
    db_session.flush()

    series = LessonSeries(
        class_id=c.id,
        start_time=time(14, 0),
        end_time=time(15, 30),
        status="active"
    )
    db_session.add(series)
    db_session.commit()

    resp = client.delete(f"/trash/permanent/classes/{c.id}", headers=admin_headers)
    assert resp.status_code == 400
    assert "chuỗi lịch lặp" in resp.json()["detail"]
    assert db_session.query(Class_).filter_by(id=c.id).first() is not None


def test_force_delete_student_cascades_intents_reminders_and_notice_history(client, db_session):
    """Học sinh: xóa cả payment intent, reminder và lịch sử thông báo trước payment/invoice/student."""
    admin_headers = get_auth_headers("admin")
    now = utc_now()

    cls = Class_(code="C_FD_EXT", name="Class FD Extended", status="active")
    student = Student(code="HS_FD_EXT", full_name="Student FD Extended", status="active", deleted_at=now)
    db_session.add_all([cls, student])
    db_session.flush()

    invoice = TuitionInvoice(
        student_id=student.id,
        class_id=cls.id,
        period="2026-10",
        base_amount=600000,
        total_due=600000,
        total_paid=600000,
        remaining=0,
        status="paid",
    )
    db_session.add(invoice)
    db_session.flush()

    payment = TuitionPayment(
        invoice_id=invoice.id,
        student_id=student.id,
        amount=600000,
        payment_date=now,
        method="transfer",
    )
    db_session.add(payment)
    db_session.flush()

    intent = TuitionPaymentIntent(
        invoice_id=invoice.id,
        student_id=student.id,
        amount=600000,
        token="INTENT_FD_EXT_01",
        status="paid",
        payment_id=payment.id,
    )
    reminder = TuitionReminder(
        invoice_id=invoice.id,
        student_id=student.id,
        reminder_type="due_soon",
        channel="in_app",
        scheduled_for=date(2026, 10, 25),
        subject="Nhắc học phí",
        message="Vui lòng thanh toán",
        dedupe_key="FD_EXT_REM_01",
    )
    notice = TuitionNoticeHistory(
        student_id=student.id,
        period="2026-10",
        content="Thông báo học phí",
    )
    db_session.add_all([intent, reminder, notice])
    db_session.commit()

    preview = client.post("/trash/force-delete/preview/students", json=[student.id], headers=admin_headers)
    assert preview.status_code == 200, preview.text
    pdata = preview.json()
    assert pdata["eligible_count"] == 1
    assert pdata["records_to_delete"]["total"] == 5

    execute = client.post("/trash/force-delete/execute/students", json=[student.id], headers=admin_headers)
    assert execute.status_code == 200, execute.text
    edata = execute.json()
    assert edata["deleted_count"] == 1
    assert edata["rejected_count"] == 0

    db_session.expire_all()
    assert db_session.query(Student).filter(Student.id == student.id).first() is None
    assert db_session.query(TuitionPaymentIntent).filter(TuitionPaymentIntent.student_id == student.id).count() == 0
    assert db_session.query(TuitionReminder).filter(TuitionReminder.student_id == student.id).count() == 0
    assert db_session.query(TuitionNoticeHistory).filter(TuitionNoticeHistory.student_id == student.id).count() == 0
    assert db_session.query(TuitionPayment).filter(TuitionPayment.student_id == student.id).count() == 0
    assert db_session.query(TuitionInvoice).filter(TuitionInvoice.student_id == student.id).count() == 0


def test_permanent_delete_subject_with_subject_grades_across_all_four_trash_flows(client, db_session):
    """Môn học có SubjectGrade: cả 4 luồng xóa vĩnh viễn trong /trash đều không bị FK 500."""
    admin_headers = get_auth_headers("admin")
    now = utc_now()
    old_deleted_at = now - timedelta(days=35)

    sub1 = Subject(name="Toán Perm Single", status="active", deleted_at=now)
    sub2 = Subject(name="Văn Perm Bulk", status="active", deleted_at=now)
    sub3 = Subject(name="Anh Perm All", status="active", deleted_at=now)
    sub4 = Subject(name="Sinh Perm Cleanup", status="active", deleted_at=old_deleted_at)
    db_session.add_all([sub1, sub2, sub3, sub4])
    db_session.flush()

    db_session.add_all([
        SubjectGrade(subject_id=sub1.id, grade=10),
        SubjectGrade(subject_id=sub2.id, grade=11),
        SubjectGrade(subject_id=sub3.id, grade=12),
        SubjectGrade(subject_id=sub4.id, grade=9),
    ])
    db_session.commit()

    # 1. Single permanent delete
    single_res = client.delete(f"/trash/permanent/subjects/{sub1.id}", headers=admin_headers)
    assert single_res.status_code == 200, single_res.text
    assert db_session.query(Subject).filter_by(id=sub1.id).first() is None
    assert db_session.query(SubjectGrade).filter_by(subject_id=sub1.id).count() == 0

    # 2. Bulk permanent delete
    bulk_res = client.post("/trash/permanent-bulk/subjects", json=[sub2.id], headers=admin_headers)
    assert bulk_res.status_code == 200, bulk_res.text
    assert bulk_res.json()["deleted_count"] == 1
    assert db_session.query(Subject).filter_by(id=sub2.id).first() is None
    assert db_session.query(SubjectGrade).filter_by(subject_id=sub2.id).count() == 0

    # 3. Retention cleanup (only sub4 > 30 days should be removed)
    cleanup_res = client.post("/trash/cleanup/execute", headers=admin_headers)
    assert cleanup_res.status_code == 200, cleanup_res.text
    assert db_session.query(Subject).filter_by(id=sub4.id).first() is None
    assert db_session.query(SubjectGrade).filter_by(subject_id=sub4.id).count() == 0
    assert db_session.query(Subject).filter_by(id=sub3.id).first() is not None

    # 4. Permanent delete all
    all_res = client.post("/trash/permanent-all/subjects", headers=admin_headers)
    assert all_res.status_code == 200, all_res.text
    assert all_res.json()["deleted_count"] == 1
    assert db_session.query(Subject).filter_by(id=sub3.id).first() is None
    assert db_session.query(SubjectGrade).filter_by(subject_id=sub3.id).count() == 0

