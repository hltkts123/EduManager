from datetime import date, datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.logger import get_logger
from ..database import get_db
from ..middleware.auth import get_current_user, role_checker
from ..models.attendance import Attendance
from ..models.class_ import Class_
from ..models.lesson import Lesson, LessonStudent
from ..models.student import Student, StudentClass
from ..models.tuition import TuitionInvoice
from ..models.user import User
from ..schemas.attendance import (
    AttendanceBulkBacklogRequest,
    AttendanceBulkCreate,
    AttendanceBulkDayRequest,
    AttendanceBulkDayUndoRequest,
    AttendanceCreate,
    AttendanceLockStatusResponse,
    AttendanceResponse,
    AttendanceStats,
)
from ..services.access_scope import (
    ensure_teacher_class_access,
    ensure_teacher_lesson_access,
    ensure_teacher_student_access,
    is_parent,
    require_student_link,
    teacher_lesson_filter,
)
from ..services.attendance_backlog import get_pending_attendance_lessons
from ..services.attendance_stats import get_attendance_stats as build_attendance_stats
from ..services.audit import record_audit_event
from ..services.permissions import permission_checker
from ..services.tuition_calculator import sync_tuition_for_lesson
from ..utils.time import utc_now, vn_now, vn_today

logger = get_logger(__name__)

router = APIRouter(prefix="/attendance", tags=["attendance"])

_ALLOWED_STATUSES = {"present", "late", "absent", "excused", "unmarked"}


def _parse_lesson_date(lesson: Lesson) -> date:
    if isinstance(lesson.date, str):
        return datetime.strptime(lesson.date, "%Y-%m-%d").date()
    return lesson.date


def _check_paid_invoices_for_lesson(
    db: Session,
    lesson: Lesson,
    student_ids: list[int] | None = None,
) -> tuple[str, int]:
    """Return `(period, paid_invoice_count)` for active invoices matching this lesson's class & month."""
    lesson_date = _parse_lesson_date(lesson)
    period = lesson_date.strftime("%Y-%m")
    q = db.query(TuitionInvoice.id).filter(
        TuitionInvoice.class_id == lesson.class_id,
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
        TuitionInvoice.total_paid > 0,
    )
    if student_ids:
        q = q.filter(TuitionInvoice.student_id.in_(student_ids))
    return period, q.count()


def _get_valid_lesson_student_ids(db: Session, lesson: Lesson) -> list[int]:
    """Return ordered list of valid active student IDs enrolled in this lesson."""
    custom_student_ids = [
        r[0]
        for r in db.query(LessonStudent.student_id)
        .join(Student, Student.id == LessonStudent.student_id)
        .filter(
            LessonStudent.lesson_id == lesson.id,
            LessonStudent.deleted_at.is_(None),
            Student.deleted_at.is_(None),
        )
        .all()
    ]
    if lesson.makeup_for_lesson_id is not None:
        return list(dict.fromkeys(custom_student_ids))

    class_student_ids = [
        r[0]
        for r in db.query(StudentClass.student_id)
        .join(Student, Student.id == StudentClass.student_id)
        .filter(
            StudentClass.class_id == lesson.class_id,
            StudentClass.deleted_at.is_(None),
            StudentClass.status == "active",
            Student.deleted_at.is_(None),
        )
        .all()
    ]
    return list(dict.fromkeys([*custom_student_ids, *class_student_ids]))


def _upsert_lesson_attendance_records(
    db: Session,
    lesson: Lesson,
    records: list[AttendanceCreate],
) -> tuple[list[Attendance], list[int]]:
    """Apply validated attendance records for `lesson` and sync variable tuition (without commit)."""
    unique_records = {record.student_id: record for record in records}
    submitted_student_ids = list(unique_records.keys())
    if not submitted_student_ids:
        return [], []

    existing_active_by_sid: dict[int, list[Attendance]] = {}
    existing_deleted_by_sid: dict[int, list[Attendance]] = {}
    existing_rows = (
        db.query(Attendance)
        .filter(
            Attendance.lesson_id == lesson.id,
            Attendance.student_id.in_(submitted_student_ids),
        )
        .order_by(Attendance.id.asc())
        .all()
    )
    for row in existing_rows:
        if row.deleted_at is None:
            existing_active_by_sid.setdefault(row.student_id, []).append(row)
        else:
            existing_deleted_by_sid.setdefault(row.student_id, []).append(row)

    results: list[Attendance] = []
    for record in unique_records.values():
        if record.status not in _ALLOWED_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Trạng thái điểm danh '{record.status}' không hợp lệ hoặc chưa được hỗ trợ.",
            )

        active_records = existing_active_by_sid.get(record.student_id, [])
        if record.status in ["unmarked", None, ""]:
            if active_records:
                for att in active_records:
                    db.delete(att)
            continue

        if active_records:
            att = active_records[0]
            att.status = record.status
            att.notes = record.notes
            for extra in active_records[1:]:
                db.delete(extra)
            results.append(att)
        else:
            soft_deleted_records = existing_deleted_by_sid.get(record.student_id, [])
            try:
                with db.begin_nested():
                    if soft_deleted_records:
                        att = soft_deleted_records[0]
                        att.deleted_at = None
                        att.status = record.status
                        att.notes = record.notes
                        for extra in soft_deleted_records[1:]:
                            db.delete(extra)
                    else:
                        att = Attendance(
                            lesson_id=lesson.id,
                            student_id=record.student_id,
                            status=record.status,
                            notes=record.notes,
                        )
                        db.add(att)
                    db.flush()
            except IntegrityError:
                att = (
                    db.query(Attendance)
                    .filter(
                        Attendance.lesson_id == lesson.id,
                        Attendance.student_id == record.student_id,
                        Attendance.deleted_at.is_(None),
                    )
                    .order_by(Attendance.id.desc())
                    .first()
                )
                if not att:
                    raise
                att.status = record.status
                att.notes = record.notes
                db.flush()
            results.append(att)

    # Attendance is the source of truth for variable tuition. Recalculate
    # the affected students' invoices before committing both changes.
    db.flush()
    sync_tuition_for_lesson(db, lesson, submitted_student_ids)
    return results, submitted_student_ids


@router.get(
    "/lesson/{lesson_id}/lock-status",
    response_model=AttendanceLockStatusResponse,
    dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))],
)
def get_lesson_attendance_lock_status(
    lesson_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem điểm danh.")
    lesson = db.query(Lesson).filter(Lesson.id == lesson_id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy buổi học")
    ensure_teacher_lesson_access(db, current_user, lesson)

    period, paid_count = _check_paid_invoices_for_lesson(db, lesson)
    has_paid = paid_count > 0
    can_edit = (not has_paid) or (current_user.role == "admin")
    warning_message = None
    if has_paid:
        warning_message = (
            f"Kỳ {period} đã có {paid_count} hóa đơn thu học phí. Hãy kiểm tra lại học phí/lương sau khi sửa."
            if can_edit
            else f"Kỳ {period} đã ghi nhận thu học phí ({paid_count} hóa đơn). Chỉ Quản trị viên mới được sửa điểm danh."
        )

    return AttendanceLockStatusResponse(
        lesson_id=lesson.id,
        period=period,
        has_paid_invoices=has_paid,
        paid_invoice_count=paid_count,
        can_edit=can_edit,
        warning_message=warning_message,
    )


@router.post(
    "/bulk",
    response_model=List[AttendanceResponse],
    dependencies=[Depends(role_checker(["admin", "staff", "teacher"])), Depends(permission_checker("MANAGE_ATTENDANCE"))],
)
def bulk_create_attendance(
    data: AttendanceBulkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        lesson = db.query(Lesson).filter(Lesson.id == data.lesson_id).first()
        if not lesson:
            raise HTTPException(status_code=404, detail="Không tìm thấy buổi học")
        ensure_teacher_lesson_access(db, current_user, lesson)
        if lesson.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể tạo điểm danh cho buổi học đã bị xóa mềm.")

        if lesson.makeup_for_lesson_id is not None:
            orig = db.query(Lesson).filter(
                Lesson.id == lesson.makeup_for_lesson_id,
                Lesson.deleted_at.is_(None),
            ).first()
            if not orig:
                raise HTTPException(status_code=400, detail="Không thể điểm danh cho buổi học bù có buổi học gốc đã bị xóa.")

        cls = db.query(Class_).filter(Class_.id == lesson.class_id).first()
        if not cls or cls.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể tạo điểm danh cho buổi học thuộc lớp đã bị xóa mềm.")

        if lesson.status == "cancelled":
            raise HTTPException(status_code=400, detail="Không thể điểm danh cho ca học đã bị hủy")
        if lesson.status == "rescheduled":
            raise HTTPException(status_code=400, detail="Không thể điểm danh cho ca học đã được dời lịch")

        today = vn_today()
        lesson_date = _parse_lesson_date(lesson)
        if lesson_date > today:
            raise HTTPException(status_code=400, detail="Không thể điểm danh cho ca học trong tương lai")

        unique_records = {record.student_id: record for record in data.records}
        submitted_student_ids = list(unique_records.keys())

        if submitted_student_ids:
            deleted_students = db.query(Student.id).filter(
                Student.id.in_(submitted_student_ids),
                Student.deleted_at.isnot(None),
            ).all()
            if deleted_students:
                deleted_ids = [s[0] for s in deleted_students]
                raise HTTPException(
                    status_code=400,
                    detail=f"Không thể điểm danh cho học sinh đã bị xóa mềm: {deleted_ids}",
                )

        valid_student_ids = set(_get_valid_lesson_student_ids(db, lesson))
        invalid_ids = [sid for sid in submitted_student_ids if sid not in valid_student_ids]
        if invalid_ids:
            raise HTTPException(
                status_code=400,
                detail=f"Các học sinh sau không thuộc ca học này: {invalid_ids}",
            )

        period, paid_count = _check_paid_invoices_for_lesson(
            db, lesson, submitted_student_ids if submitted_student_ids else None
        )
        if paid_count > 0 and current_user.role != "admin":
            raise HTTPException(
                status_code=403,
                detail=f"Buổi học thuộc kỳ {period} đã ghi nhận thu học phí. Chỉ Quản trị viên mới được phép chỉnh sửa điểm danh.",
            )

        results, _ = _upsert_lesson_attendance_records(db, lesson, list(unique_records.values()))

        marked_count = sum(1 for r in unique_records.values() if r.status not in ["unmarked", None, ""])
        record_audit_event(
            db=db,
            user=current_user,
            action="attendance.bulk_save",
            entity_type="lesson",
            entity_id=lesson.id,
            summary=f"Lưu điểm danh buổi #{lesson.id} ngày {lesson_date.isoformat()} ({marked_count}/{len(unique_records)} HS)",
            metadata={
                "lesson_id": lesson.id,
                "class_id": lesson.class_id,
                "date": lesson_date.isoformat(),
                "records_count": len(unique_records),
                "marked_count": marked_count,
                "paid_period_override": paid_count > 0,
            },
        )
        db.commit()
        for r in results:
            db.refresh(r)
        return results
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong attendance.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi lưu thông tin điểm danh. Vui lòng thử lại sau.")


@router.post(
    "/bulk-day",
    dependencies=[Depends(role_checker(["admin", "staff", "teacher"])), Depends(permission_checker("MANAGE_ATTENDANCE"))],
)
def bulk_day_attendance(
    data: AttendanceBulkDayRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Atomic batch attendance (`mark_present`) or homework (`assign_homework`) for all eligible lessons on `data.date`."""
    try:
        if data.date > vn_today():
            raise HTTPException(status_code=400, detail="Không thể thao tác điểm danh cho ngày trong tương lai.")

        q = (
            db.query(Lesson)
            .join(Class_, Class_.id == Lesson.class_id)
            .filter(
                Lesson.date == data.date,
                Lesson.deleted_at.is_(None),
                Class_.deleted_at.is_(None),
                Lesson.status.notin_(["cancelled", "rescheduled"]),
            )
        )
        q = teacher_lesson_filter(q, db, current_user)

        lessons = q.order_by(Lesson.start_time.asc(), Lesson.id.asc()).all()
        if not lessons:
            raise HTTPException(status_code=400, detail="Không có buổi học hợp lệ trong ngày đã chọn.")

        updated_lessons_count = 0
        updated_students_count = 0
        skipped_lessons_count = 0
        undo_snapshots: list[dict] = []
        now = utc_now()

        for lesson in lessons:
            if lesson.makeup_for_lesson_id is not None:
                orig = db.query(Lesson.id).filter(
                    Lesson.id == lesson.makeup_for_lesson_id,
                    Lesson.deleted_at.is_(None),
                ).first()
                if not orig:
                    skipped_lessons_count += 1
                    continue

            _, paid_count = _check_paid_invoices_for_lesson(db, lesson)
            if paid_count > 0 and current_user.role != "admin":
                skipped_lessons_count += 1
                continue

            existing_rows = (
                db.query(Attendance)
                .filter(Attendance.lesson_id == lesson.id, Attendance.deleted_at.is_(None))
                .all()
            )
            existing_by_sid = {row.student_id: row for row in existing_rows}

            if data.action == "mark_present":
                valid_sids = _get_valid_lesson_student_ids(db, lesson)
                to_mark = [
                    sid
                    for sid in valid_sids
                    if sid not in existing_by_sid or existing_by_sid[sid].status in (None, "", "unmarked")
                ]
                if not to_mark:
                    skipped_lessons_count += 1
                    continue

                snapshot_records = [
                    {
                        "student_id": sid,
                        "status": existing_by_sid[sid].status if sid in existing_by_sid else "unmarked",
                        "notes": existing_by_sid[sid].notes if sid in existing_by_sid else "",
                    }
                    for sid in to_mark
                ]
                new_records = [
                    AttendanceCreate(
                        student_id=sid,
                        status="present",
                        notes=existing_by_sid[sid].notes if sid in existing_by_sid else "",
                    )
                    for sid in to_mark
                ]
                _upsert_lesson_attendance_records(db, lesson, new_records)
                updated_lessons_count += 1
                updated_students_count += len(to_mark)
                undo_snapshots.append({"lesson_id": lesson.id, "records": snapshot_records})
            else:
                # assign_homework: skip lessons where everyone marked is absent/excused (100% absent)
                marked_rows = [r for r in existing_rows if r.status and r.status != "unmarked"]
                present_or_late = [r for r in marked_rows if r.status in ("present", "late")]
                if marked_rows and not present_or_late:
                    skipped_lessons_count += 1
                    continue
                if lesson.homework_assigned:
                    skipped_lessons_count += 1
                    continue

                undo_snapshots.append({
                    "lesson_id": lesson.id,
                    "homework_assigned": bool(lesson.homework_assigned),
                    "homework_notes": lesson.homework_notes,
                })
                lesson.homework_assigned = True
                lesson.updated_at = now
                updated_lessons_count += 1

        if updated_lessons_count == 0:
            db.rollback()
            detail = (
                "Tất cả học sinh trong ngày đã được điểm danh hoặc không có ca hợp lệ."
                if data.action == "mark_present"
                else "Không có buổi học cần giao bài (đã bỏ qua buổi đã giao hoặc vắng 100%)."
            )
            raise HTTPException(status_code=400, detail=detail)

        record_audit_event(
            db=db,
            user=current_user,
            action=f"attendance.bulk_day.{data.action}",
            entity_type="attendance",
            summary=f"Thao tác cả ngày {data.date.isoformat()} ({data.action}): {updated_lessons_count} buổi",
            metadata={
                "date": data.date.isoformat(),
                "action": data.action,
                "updated_lessons_count": updated_lessons_count,
                "updated_students_count": updated_students_count,
                "skipped_lessons_count": skipped_lessons_count,
            },
        )
        db.commit()
        return {
            "action": data.action,
            "date": data.date.isoformat(),
            "updated_lessons_count": updated_lessons_count,
            "updated_students_count": updated_students_count,
            "skipped_lessons_count": skipped_lessons_count,
            "undo_snapshots": undo_snapshots,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi bulk_day_attendance: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi xử lý điểm danh hàng loạt cả ngày.")


@router.post(
    "/bulk-day/undo",
    dependencies=[Depends(role_checker(["admin", "staff", "teacher"])), Depends(permission_checker("MANAGE_ATTENDANCE"))],
)
def undo_bulk_day_attendance(
    data: AttendanceBulkDayUndoRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Restore pre-batch attendance or homework states from `undo_snapshots`."""
    try:
        restored_count = 0
        now = utc_now()
        for snap in data.snapshots:
            lesson = db.query(Lesson).filter(Lesson.id == snap.lesson_id, Lesson.deleted_at.is_(None)).first()
            if not lesson:
                continue
            ensure_teacher_lesson_access(db, current_user, lesson)
            _, paid_count = _check_paid_invoices_for_lesson(db, lesson)
            if paid_count > 0 and current_user.role != "admin":
                raise HTTPException(
                    status_code=403,
                    detail="Không thể hoàn tác buổi học thuộc kỳ đã thu học phí với quyền hiện tại.",
                )

            if data.action == "mark_present" and snap.records:
                _upsert_lesson_attendance_records(db, lesson, snap.records)
                restored_count += 1
            elif data.action == "assign_homework" and snap.homework_assigned is not None:
                lesson.homework_assigned = bool(snap.homework_assigned)
                if snap.homework_notes is not None:
                    lesson.homework_notes = snap.homework_notes
                lesson.updated_at = now
                restored_count += 1

        record_audit_event(
            db=db,
            user=current_user,
            action=f"attendance.bulk_day_undo.{data.action}",
            entity_type="attendance",
            summary=f"Hoàn tác thao tác cả ngày ({data.action}): {restored_count} buổi",
            metadata={"action": data.action, "restored_lessons_count": restored_count},
        )
        db.commit()
        return {"ok": True, "restored_lessons_count": restored_count}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi undo_bulk_day_attendance: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi hoàn tác thao tác hàng loạt.")


@router.get(
    "/backlog",
    dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))],
)
def get_attendance_backlog(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return summary and date breakdown of ended lessons still missing attendance."""
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem điểm danh.")
    pending_items = get_pending_attendance_lessons(db, current_user, vn_now())
    if not pending_items:
        return {
            "total_lessons": 0,
            "total_days": 0,
            "oldest_date": None,
            "newest_date": None,
            "dates": [],
        }
    date_counts: dict[date, int] = {}
    for item in pending_items:
        date_counts[item.lesson.date] = date_counts.get(item.lesson.date, 0) + 1
    ordered_dates = sorted(date_counts.keys(), reverse=True)
    return {
        "total_lessons": len(pending_items),
        "total_days": len(ordered_dates),
        "oldest_date": ordered_dates[-1].isoformat(),
        "newest_date": ordered_dates[0].isoformat(),
        "dates": [
            {"date": d.isoformat(), "lesson_count": date_counts[d]}
            for d in ordered_dates
        ],
    }


@router.post(
    "/bulk-backlog",
    dependencies=[Depends(role_checker(["admin", "staff", "teacher"])), Depends(permission_checker("MANAGE_ATTENDANCE"))],
)
def bulk_backlog_attendance(
    data: AttendanceBulkBacklogRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Atomically mark unmarked students as present across pending ended lessons."""
    try:
        today = vn_today()
        if data.date_to is not None and data.date_to > today:
            raise HTTPException(status_code=400, detail="Không thể thao tác điểm danh cho ngày trong tương lai.")
        if data.date_from is not None and data.date_to is not None and data.date_from > data.date_to:
            raise HTTPException(status_code=400, detail="Khoảng ngày xử lý không hợp lệ.")

        pending_items = get_pending_attendance_lessons(
            db,
            current_user,
            vn_now(),
            date_from=data.date_from,
            date_to=data.date_to,
        )
        if not pending_items:
            raise HTTPException(status_code=400, detail="Không có buổi học tồn đọng nào cần điểm danh.")

        updated_lessons_count = 0
        updated_students_count = 0
        skipped_lessons_count = 0
        undo_snapshots: list[dict] = []
        touched_dates: list[date] = []

        for item in reversed(pending_items):
            lesson = item.lesson
            _, paid_count = _check_paid_invoices_for_lesson(db, lesson)
            if paid_count > 0 and current_user.role != "admin":
                skipped_lessons_count += 1
                continue

            existing_rows = (
                db.query(Attendance)
                .filter(
                    Attendance.lesson_id == lesson.id,
                    Attendance.deleted_at.is_(None),
                    Attendance.student_id.in_(item.unmarked_student_ids),
                )
                .all()
            )
            existing_by_sid = {row.student_id: row for row in existing_rows}

            snapshot_records = [
                {
                    "student_id": sid,
                    "status": existing_by_sid[sid].status if sid in existing_by_sid else "unmarked",
                    "notes": existing_by_sid[sid].notes if sid in existing_by_sid else "",
                }
                for sid in item.unmarked_student_ids
            ]
            new_records = [
                AttendanceCreate(
                    student_id=sid,
                    status="present",
                    notes=existing_by_sid[sid].notes if sid in existing_by_sid else "",
                )
                for sid in item.unmarked_student_ids
            ]
            _upsert_lesson_attendance_records(db, lesson, new_records)
            updated_lessons_count += 1
            updated_students_count += len(item.unmarked_student_ids)
            touched_dates.append(lesson.date)
            undo_snapshots.append({"lesson_id": lesson.id, "records": snapshot_records})

        if updated_lessons_count == 0:
            db.rollback()
            raise HTTPException(
                status_code=400,
                detail="Không thể xử lý các buổi tồn đọng vì đều thuộc kỳ đã thu học phí (cần quyền Quản trị viên).",
            )

        actual_from = min(touched_dates).isoformat()
        actual_to = max(touched_dates).isoformat()
        record_audit_event(
            db=db,
            user=current_user,
            action="attendance.bulk_backlog.mark_present",
            entity_type="attendance",
            summary=f"Điểm danh Có mặt hàng loạt tồn đọng ({actual_from} – {actual_to}): {updated_lessons_count} buổi, {updated_students_count} lượt HS",
            metadata={
                "action": data.action,
                "date_from": actual_from,
                "date_to": actual_to,
                "updated_lessons_count": updated_lessons_count,
                "updated_students_count": updated_students_count,
                "skipped_lessons_count": skipped_lessons_count,
            },
        )
        db.commit()
        return {
            "action": data.action,
            "updated_lessons_count": updated_lessons_count,
            "updated_students_count": updated_students_count,
            "skipped_lessons_count": skipped_lessons_count,
            "date_from": actual_from,
            "date_to": actual_to,
            "undo_snapshots": undo_snapshots,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi bulk_backlog_attendance: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi xử lý điểm danh tồn đọng hàng loạt.")


@router.get(
    "/lesson/{lesson_id}",
    response_model=List[AttendanceResponse],
    dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))],
)
def get_lesson_attendance(
    lesson_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem điểm danh.")
    lesson = db.query(Lesson).filter(Lesson.id == lesson_id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        return []
    ensure_teacher_lesson_access(db, current_user, lesson)
    if lesson.makeup_for_lesson_id is not None:
        orig = db.query(Lesson).filter(
            Lesson.id == lesson.makeup_for_lesson_id,
            Lesson.deleted_at.is_(None),
        ).first()
        if not orig:
            return []

    query = (
        db.query(Attendance)
        .join(Lesson, Lesson.id == Attendance.lesson_id)
        .join(Class_, Class_.id == Lesson.class_id)
        .join(Student, Student.id == Attendance.student_id)
        .filter(
            Attendance.lesson_id == lesson_id,
            Attendance.deleted_at.is_(None),
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
            Student.deleted_at.is_(None),
        )
    )
    if is_parent(current_user):
        linked_student_id = require_student_link(current_user)
        query = query.filter(Attendance.student_id == linked_student_id)
    return query.order_by(Attendance.id.asc()).all()


@router.get("/stats", response_model=AttendanceStats, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_attendance_stats(
    student_id: int | None = None,
    class_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem điểm danh.")
    if student_id is not None:
        ensure_teacher_student_access(db, current_user, student_id)
    if class_id is not None:
        ensure_teacher_class_access(db, current_user, class_id)
    return build_attendance_stats(db, current_user, student_id=student_id, class_id=class_id)
