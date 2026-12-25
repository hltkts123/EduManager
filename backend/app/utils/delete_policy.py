from typing import Any
from sqlalchemy import or_
from sqlalchemy.orm import Session
from fastapi import HTTPException
from ..models.student import Student, StudentClass
from ..models.class_ import Class_
from ..models.lesson import Lesson, LessonStudent
from ..models.attendance import Attendance
from ..models.user import User
from ..models.tuition import (
    TuitionInvoice,
    TuitionPayment,
    TuitionPaymentIntent,
    TuitionReminder,
    TuitionNoticeHistory,
)


def _chunked(values: list[int], chunk_size: int = 450):
    for i in range(0, len(values), chunk_size):
        yield values[i : i + chunk_size]


def ensure_can_hard_delete_student(db: Session, student_id: int):
    """
    Refuse hard delete if Student is referenced by historical protected records:
    - Linked User accounts
    - Attendance
    - TuitionInvoice or TuitionPayment
    - LessonStudent / StudentClass
    """
    linked_users = db.query(User.username).filter(User.student_id == student_id).all()
    if linked_users:
        usernames = ", ".join(row[0] for row in linked_users)
        raise HTTPException(
            status_code=400,
            detail=f"Không thể xóa vĩnh viễn học sinh đang liên kết tài khoản phụ huynh ({usernames}). Vui lòng gỡ liên kết hoặc dùng xóa cưỡng bức.",
        )

    has_attendance = db.query(Attendance).filter_by(student_id=student_id).first() is not None
    if has_attendance:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn học sinh đã có lịch sử điểm danh.")
        
    has_invoice = db.query(TuitionInvoice).filter_by(student_id=student_id).first() is not None
    has_payment = db.query(TuitionPayment).filter_by(student_id=student_id).first() is not None
    has_payment_intent = db.query(TuitionPaymentIntent).filter_by(student_id=student_id).first() is not None
    has_reminder = db.query(TuitionReminder).filter_by(student_id=student_id).first() is not None
    has_notice = db.query(TuitionNoticeHistory).filter_by(student_id=student_id).first() is not None
    if has_invoice or has_payment or has_payment_intent or has_reminder or has_notice:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn học sinh đã có lịch sử học phí/thanh toán.")
        
    has_lesson_student = db.query(LessonStudent).filter_by(student_id=student_id).first() is not None
    if has_lesson_student:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn học sinh đã được xếp lịch học (có bản ghi LessonStudent).")
        
    has_student_class = db.query(StudentClass).filter_by(student_id=student_id).first() is not None
    if has_student_class:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn học sinh đã có lịch sử ghi danh lớp học (StudentClass).")
        
def ensure_can_hard_delete_class(db: Session, class_id: int):
    """
    Refuse hard delete if Class is referenced by historical records:
    - Lessons (any lessons at all mean schedule history exists)
    - TuitionInvoice or TuitionPayment
    - StudentClass (any enrollment history)
    """
    has_lesson = db.query(Lesson).filter_by(class_id=class_id).first() is not None
    if has_lesson:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn lớp học đã có lịch sử buổi học.")

    from ..models.lesson import LessonSeries
    has_series = db.query(LessonSeries).filter_by(class_id=class_id).first() is not None
    if has_series:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn lớp học đã có chuỗi lịch lặp (LessonSeries).")
        
    has_invoice = db.query(TuitionInvoice).filter_by(class_id=class_id).first() is not None
    if has_invoice:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn lớp học đã có lịch sử học phí.")
        
    has_student_class = db.query(StudentClass).filter_by(class_id=class_id).first() is not None
    if has_student_class:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn lớp học đã có lịch sử học viên (StudentClass).")


def ensure_can_hard_delete_teacher(db: Session, teacher_id: int):
    """Refuse hard delete if Teacher is referenced by users, lessons, series, or classes."""
    from ..models.class_ import ClassTeacher
    from ..models.lesson import LessonSeries

    linked_users = db.query(User.username).filter(User.teacher_id == teacher_id).all()
    if linked_users:
        usernames = ", ".join(row[0] for row in linked_users)
        raise HTTPException(
            status_code=400,
            detail=f"Không thể xóa vĩnh viễn giáo viên đang liên kết tài khoản đăng nhập ({usernames}). Vui lòng gỡ liên kết hoặc dùng xóa cưỡng bức.",
        )

    has_lesson = db.query(Lesson).filter_by(teacher_id=teacher_id).first() is not None
    if has_lesson:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn giáo viên đã có lịch sử buổi học.")
    has_series = db.query(LessonSeries).filter_by(teacher_id=teacher_id).first() is not None
    if has_series:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn giáo viên đã có chuỗi lịch lặp (LessonSeries).")
    has_class = db.query(ClassTeacher).filter_by(teacher_id=teacher_id).first() is not None
    if has_class:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn giáo viên đang được phân công lớp học.")


def ensure_can_hard_delete_subject(db: Session, subject_id: int):
    """Refuse hard delete if Subject is referenced by lessons, series, or classes."""
    from ..models.class_ import ClassSubject
    from ..models.lesson import LessonSeries
    has_lesson = db.query(Lesson).filter_by(subject_id=subject_id).first() is not None
    if has_lesson:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn môn học đã có lịch sử buổi học.")
    has_series = db.query(LessonSeries).filter_by(subject_id=subject_id).first() is not None
    if has_series:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn môn học đã có chuỗi lịch lặp (LessonSeries).")
    has_class = db.query(ClassSubject).filter_by(subject_id=subject_id).first() is not None
    if has_class:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn môn học đang được gán cho lớp học.")


def ensure_can_hard_delete_lesson(db: Session, lesson_id: int):
    """Refuse hard delete if Lesson has Attendance or ANY referencing makeup lessons (active or soft-deleted)."""
    referencing_makeup = db.query(Lesson).filter(
        Lesson.makeup_for_lesson_id == lesson_id,
    ).first()
    if referencing_makeup:
        raise HTTPException(
            status_code=400,
            detail="Không thể xóa buổi học này vì đang có buổi học bù liên kết (bao gồm cả trong Thùng rác). Vui lòng xử lý buổi học bù trước hoặc dùng xóa cưỡng bức."
        )

    has_attendance = db.query(Attendance).filter_by(lesson_id=lesson_id).first() is not None
    if has_attendance:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn buổi học đã có lịch sử điểm danh.")


def check_can_hard_delete_item(db: Session, module: str, item_id: int) -> tuple[bool, str | None]:
    """
    Returns (True, None) if item can be hard deleted,
    or (False, reason) if it is blocked by constraints.
    """
    try:
        if module == "students":
            ensure_can_hard_delete_student(db, item_id)
        elif module == "classes":
            ensure_can_hard_delete_class(db, item_id)
        elif module == "teachers":
            ensure_can_hard_delete_teacher(db, item_id)
        elif module == "subjects":
            ensure_can_hard_delete_subject(db, item_id)
        elif module == "lessons":
            ensure_can_hard_delete_lesson(db, item_id)
        return True, None
    except HTTPException as e:
        return False, str(e.detail)


FORCE_DELETE_LABELS = {
    "attendance": "Lịch sử điểm danh",
    "lesson_students": "Danh sách học sinh ca học",
    "payments": "Giao dịch thanh toán học phí",
    "payment_intents": "Yêu cầu thanh toán học phí",
    "tuition_reminders": "Nhắc nợ học phí",
    "tuition_notices": "Lịch sử thông báo học phí",
    "invoices": "Hóa đơn học phí",
    "student_classes": "Ghi danh lớp học",
    "class_teachers": "Phân công giáo viên vào lớp",
    "class_subjects": "Gán môn học vào lớp",
    "class_grades": "Khối lớp học",
    "teacher_subjects": "Chuyên môn giảng dạy",
    "teacher_grades": "Khối phân công giáo viên",
    "subject_grades": "Khối phân công môn học",
    "retained_lessons": "Buổi học được giữ lại (gỡ liên kết)",
    "retained_series": "Chuỗi lịch lặp được giữ lại (gỡ liên kết)",
    "retained_makeup_lessons": "Buổi học bù được giữ lại (gỡ liên kết buổi gốc)",
    "retained_users": "Tài khoản người dùng được giữ lại (gỡ liên kết hồ sơ)",
}


def analyze_force_delete_item(
    db: Session, module: str, item_id: int
) -> tuple[bool, str | None, dict[str, int], dict[str, int], Any]:
    """
    Analyzes whether an item can be safely force deleted without disabling foreign keys.
    Returns: (can_delete: bool, reason: str | None, to_delete: dict, to_retain: dict, item: Any)
    """
    from ..models.teacher import Teacher, TeacherSubject, TeacherGrade
    from ..models.subject import Subject, SubjectGrade
    from ..models.class_ import ClassGrade, ClassSubject, ClassTeacher
    from ..models.lesson import LessonSeries

    model_map = {
        "students": Student,
        "classes": Class_,
        "teachers": Teacher,
        "subjects": Subject,
        "lessons": Lesson,
    }

    model = model_map.get(module)
    if not model:
        return False, f"Phân hệ không hợp lệ: {module}", {}, {}, None

    item = db.query(model).filter(model.id == item_id).first()
    if not item:
        return False, "Không tìm thấy mục cần xóa", {}, {}, None

    if item.deleted_at is None:
        return False, "Không thể xóa cưỡng bức bản ghi đang hoạt động (chưa xóa mềm).", {}, {}, item

    to_delete = {}
    to_retain = {}

    if module == "lessons":
        att_count = db.query(Attendance).filter(Attendance.lesson_id == item_id).count()
        ls_count = db.query(LessonStudent).filter(LessonStudent.lesson_id == item_id).count()
        makeup_count = db.query(Lesson).filter(Lesson.makeup_for_lesson_id == item_id).count()
        to_delete["attendance"] = att_count
        to_delete["lesson_students"] = ls_count
        to_retain["retained_makeup_lessons"] = makeup_count
        return True, None, to_delete, to_retain, item

    elif module == "teachers":
        retained_lessons = db.query(Lesson).filter(Lesson.teacher_id == item_id).count()
        retained_series = db.query(LessonSeries).filter(LessonSeries.teacher_id == item_id).count()
        retained_users = db.query(User).filter(User.teacher_id == item_id).count()
        ct_count = db.query(ClassTeacher).filter(ClassTeacher.teacher_id == item_id).count()
        ts_count = db.query(TeacherSubject).filter(TeacherSubject.teacher_id == item_id).count()
        tg_count = db.query(TeacherGrade).filter(TeacherGrade.teacher_id == item_id).count()

        to_delete["class_teachers"] = ct_count
        to_delete["teacher_subjects"] = ts_count
        to_delete["teacher_grades"] = tg_count
        to_retain["retained_lessons"] = retained_lessons
        to_retain["retained_series"] = retained_series
        to_retain["retained_users"] = retained_users
        return True, None, to_delete, to_retain, item

    elif module == "subjects":
        retained_lessons = db.query(Lesson).filter(Lesson.subject_id == item_id).count()
        retained_series = db.query(LessonSeries).filter(LessonSeries.subject_id == item_id).count()
        cs_count = db.query(ClassSubject).filter(ClassSubject.subject_id == item_id).count()
        ts_count = db.query(TeacherSubject).filter(TeacherSubject.subject_id == item_id).count()
        sg_count = db.query(SubjectGrade).filter(SubjectGrade.subject_id == item_id).count()

        to_delete["class_subjects"] = cs_count
        to_delete["teacher_subjects"] = ts_count
        to_delete["subject_grades"] = sg_count
        to_retain["retained_lessons"] = retained_lessons
        to_retain["retained_series"] = retained_series
        return True, None, to_delete, to_retain, item

    elif module == "classes":
        # Policy: Refuse if class has historical lessons, recurring series, or invoices
        lesson_count = db.query(Lesson).filter(Lesson.class_id == item_id).count()
        series_count = db.query(LessonSeries).filter(LessonSeries.class_id == item_id).count()
        invoice_count = db.query(TuitionInvoice).filter(TuitionInvoice.class_id == item_id).count()
        if lesson_count > 0 or series_count > 0 or invoice_count > 0:
            reasons = []
            if lesson_count > 0:
                reasons.append(f"{lesson_count} buổi học")
            if series_count > 0:
                reasons.append(f"{series_count} chuỗi lịch lặp")
            if invoice_count > 0:
                reasons.append(f"{invoice_count} hóa đơn học phí")
            return False, f"Không thể xóa cưỡng bức lớp học đã có lịch sử {' và '.join(reasons)}.", {}, {}, item

        sc_count = db.query(StudentClass).filter(StudentClass.class_id == item_id).count()
        ct_count = db.query(ClassTeacher).filter(ClassTeacher.class_id == item_id).count()
        cs_count = db.query(ClassSubject).filter(ClassSubject.class_id == item_id).count()
        cg_count = db.query(ClassGrade).filter(ClassGrade.class_id == item_id).count()

        to_delete["student_classes"] = sc_count
        to_delete["class_teachers"] = ct_count
        to_delete["class_subjects"] = cs_count
        to_delete["class_grades"] = cg_count
        return True, None, to_delete, to_retain, item

    elif module == "students":
        invoice_ids = [row[0] for row in db.query(TuitionInvoice.id).filter(TuitionInvoice.student_id == item_id).all()]

        pay_ids = {row[0] for row in db.query(TuitionPayment.id).filter(TuitionPayment.student_id == item_id).all()}
        intent_ids = {row[0] for row in db.query(TuitionPaymentIntent.id).filter(TuitionPaymentIntent.student_id == item_id).all()}
        reminder_ids = {row[0] for row in db.query(TuitionReminder.id).filter(TuitionReminder.student_id == item_id).all()}
        for chunk in _chunked(invoice_ids):
            pay_ids.update(row[0] for row in db.query(TuitionPayment.id).filter(TuitionPayment.invoice_id.in_(chunk)).all())
            intent_ids.update(row[0] for row in db.query(TuitionPaymentIntent.id).filter(TuitionPaymentIntent.invoice_id.in_(chunk)).all())
            reminder_ids.update(row[0] for row in db.query(TuitionReminder.id).filter(TuitionReminder.invoice_id.in_(chunk)).all())

        att_count = db.query(Attendance).filter(Attendance.student_id == item_id).count()
        notice_count = db.query(TuitionNoticeHistory).filter(TuitionNoticeHistory.student_id == item_id).count()
        inv_count = len(invoice_ids)
        sc_count = db.query(StudentClass).filter(StudentClass.student_id == item_id).count()
        ls_count = db.query(LessonStudent).filter(LessonStudent.student_id == item_id).count()
        retained_users = db.query(User).filter(User.student_id == item_id).count()

        to_delete["attendance"] = att_count
        to_delete["payment_intents"] = len(intent_ids)
        to_delete["tuition_reminders"] = len(reminder_ids)
        to_delete["tuition_notices"] = notice_count
        to_delete["payments"] = len(pay_ids)
        to_delete["invoices"] = inv_count
        to_delete["student_classes"] = sc_count
        to_delete["lesson_students"] = ls_count
        to_retain["retained_users"] = retained_users
        return True, None, to_delete, to_retain, item

    return False, f"Phân hệ không hỗ trợ xóa cưỡng bức: {module}", {}, {}, item


def execute_force_delete_item(
    db: Session, module: str, item_id: int
) -> tuple[bool, str | None, dict[str, int], dict[str, int]]:
    """
    Executes safe cascade deletion or unlinking in strict order respecting foreign keys.
    Must be called inside a transaction.
    """
    from ..models.teacher import Teacher, TeacherSubject, TeacherGrade
    from ..models.subject import Subject, SubjectGrade
    from ..models.class_ import ClassGrade, ClassSubject, ClassTeacher
    from ..models.lesson import LessonSeries

    model_map = {
        "students": Student,
        "classes": Class_,
        "teachers": Teacher,
        "subjects": Subject,
        "lessons": Lesson,
    }
    model = model_map.get(module)
    if not model:
        return False, f"Phân hệ không hợp lệ: {module}", {}, {}

    item = db.query(model).filter(model.id == item_id).first()
    if not item:
        return False, "Không tìm thấy mục cần xóa", {}, {}

    if item.deleted_at is None:
        return False, "Không thể xóa cưỡng bức bản ghi đang hoạt động (chưa xóa mềm).", {}, {}

    deleted_counts = {}
    retained_counts = {}

    if module == "lessons":
        # 1. Unlink referencing makeup lessons (both active and soft-deleted) to preserve FK integrity
        mk = db.query(Lesson).filter(Lesson.makeup_for_lesson_id == item_id).update(
            {Lesson.makeup_for_lesson_id: None},
            synchronize_session=False,
        )
        retained_counts["retained_makeup_lessons"] = mk
        # 2. Delete Attendance
        att = db.query(Attendance).filter(Attendance.lesson_id == item_id).delete(synchronize_session=False)
        # 3. Delete LessonStudent
        ls = db.query(LessonStudent).filter(LessonStudent.lesson_id == item_id).delete(synchronize_session=False)
        deleted_counts["attendance"] = att
        deleted_counts["lesson_students"] = ls
        # 4. Delete Lesson
        db.delete(item)
        return True, None, deleted_counts, retained_counts

    elif module == "teachers":
        # 1. Unlink Users, Lessons & Series (preserve accounts and lesson history)
        u_cnt = db.query(User).filter(User.teacher_id == item_id).update({User.teacher_id: None}, synchronize_session=False)
        l_cnt = db.query(Lesson).filter(Lesson.teacher_id == item_id).update({Lesson.teacher_id: None}, synchronize_session=False)
        ls_cnt = db.query(LessonSeries).filter(LessonSeries.teacher_id == item_id).update({LessonSeries.teacher_id: None}, synchronize_session=False)
        retained_counts["retained_users"] = u_cnt
        retained_counts["retained_lessons"] = l_cnt
        retained_counts["retained_series"] = ls_cnt

        # 2. Delete associations
        ct = db.query(ClassTeacher).filter(ClassTeacher.teacher_id == item_id).delete(synchronize_session=False)
        ts = db.query(TeacherSubject).filter(TeacherSubject.teacher_id == item_id).delete(synchronize_session=False)
        tg = db.query(TeacherGrade).filter(TeacherGrade.teacher_id == item_id).delete(synchronize_session=False)
        deleted_counts["class_teachers"] = ct
        deleted_counts["teacher_subjects"] = ts
        deleted_counts["teacher_grades"] = tg

        # 3. Delete Teacher
        db.delete(item)
        return True, None, deleted_counts, retained_counts

    elif module == "subjects":
        # 1. Unlink Lessons (preserve lesson history)
        l_cnt = db.query(Lesson).filter(Lesson.subject_id == item_id).update({Lesson.subject_id: None}, synchronize_session=False)
        ls_cnt = db.query(LessonSeries).filter(LessonSeries.subject_id == item_id).update({LessonSeries.subject_id: None}, synchronize_session=False)
        retained_counts["retained_lessons"] = l_cnt
        retained_counts["retained_series"] = ls_cnt

        # 2. Delete associations
        cs = db.query(ClassSubject).filter(ClassSubject.subject_id == item_id).delete(synchronize_session=False)
        ts = db.query(TeacherSubject).filter(TeacherSubject.subject_id == item_id).delete(synchronize_session=False)
        sg = db.query(SubjectGrade).filter(SubjectGrade.subject_id == item_id).delete(synchronize_session=False)
        deleted_counts["class_subjects"] = cs
        deleted_counts["teacher_subjects"] = ts
        deleted_counts["subject_grades"] = sg

        # 3. Delete Subject
        db.delete(item)
        return True, None, deleted_counts, retained_counts

    elif module == "classes":
        # Verify no lessons, recurring series, or invoices exist
        has_l = db.query(Lesson).filter(Lesson.class_id == item_id).first() is not None
        has_series = db.query(LessonSeries).filter(LessonSeries.class_id == item_id).first() is not None
        has_inv = db.query(TuitionInvoice).filter(TuitionInvoice.class_id == item_id).first() is not None
        if has_l or has_series or has_inv:
            return False, "Không thể xóa cưỡng bức lớp học đã có lịch sử buổi học, chuỗi lịch lặp hoặc hóa đơn.", {}, {}

        sc = db.query(StudentClass).filter(StudentClass.class_id == item_id).delete(synchronize_session=False)
        ct = db.query(ClassTeacher).filter(ClassTeacher.class_id == item_id).delete(synchronize_session=False)
        cs = db.query(ClassSubject).filter(ClassSubject.class_id == item_id).delete(synchronize_session=False)
        cg = db.query(ClassGrade).filter(ClassGrade.class_id == item_id).delete(synchronize_session=False)
        deleted_counts["student_classes"] = sc
        deleted_counts["class_teachers"] = ct
        deleted_counts["class_subjects"] = cs
        deleted_counts["class_grades"] = cg

        db.delete(item)
        return True, None, deleted_counts, retained_counts

    elif module == "students":
        invoice_ids = [row[0] for row in db.query(TuitionInvoice.id).filter(TuitionInvoice.student_id == item_id).all()]

        # 0. Unlink parent User accounts so SQLite never retains dangling student_id references
        u_cnt = db.query(User).filter(User.student_id == item_id).update({User.student_id: None}, synchronize_session=False)
        retained_counts["retained_users"] = u_cnt

        # 1. Delete TuitionPaymentIntent, TuitionReminder, and TuitionNoticeHistory first (chunked for SQLite)
        pi = db.query(TuitionPaymentIntent).filter(TuitionPaymentIntent.student_id == item_id).delete(synchronize_session=False)
        tr = db.query(TuitionReminder).filter(TuitionReminder.student_id == item_id).delete(synchronize_session=False)
        for chunk in _chunked(invoice_ids):
            pi += db.query(TuitionPaymentIntent).filter(TuitionPaymentIntent.invoice_id.in_(chunk)).delete(synchronize_session=False)
            tr += db.query(TuitionReminder).filter(TuitionReminder.invoice_id.in_(chunk)).delete(synchronize_session=False)
        tn = db.query(TuitionNoticeHistory).filter(TuitionNoticeHistory.student_id == item_id).delete(synchronize_session=False)

        # 2. Delete TuitionPayment (chunked)
        pay = db.query(TuitionPayment).filter(TuitionPayment.student_id == item_id).delete(synchronize_session=False)
        for chunk in _chunked(invoice_ids):
            pay += db.query(TuitionPayment).filter(TuitionPayment.invoice_id.in_(chunk)).delete(synchronize_session=False)

        # 3. Delete TuitionInvoice
        inv = db.query(TuitionInvoice).filter(TuitionInvoice.student_id == item_id).delete(synchronize_session=False)
        # 4. Delete Attendance
        att = db.query(Attendance).filter(Attendance.student_id == item_id).delete(synchronize_session=False)
        # 5. Delete LessonStudent
        ls = db.query(LessonStudent).filter(LessonStudent.student_id == item_id).delete(synchronize_session=False)
        # 6. Delete StudentClass
        sc = db.query(StudentClass).filter(StudentClass.student_id == item_id).delete(synchronize_session=False)

        deleted_counts["payment_intents"] = pi
        deleted_counts["tuition_reminders"] = tr
        deleted_counts["tuition_notices"] = tn
        deleted_counts["payments"] = pay
        deleted_counts["invoices"] = inv
        deleted_counts["attendance"] = att
        deleted_counts["lesson_students"] = ls
        deleted_counts["student_classes"] = sc

        # 7. Delete Student
        db.delete(item)
        return True, None, deleted_counts, retained_counts

    return False, f"Phân hệ không hợp lệ: {module}", {}, {}
