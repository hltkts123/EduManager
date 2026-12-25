from fastapi import APIRouter

from .lessons_shared import *  # noqa: F401,F403
from .lessons_shared import (
    _analyze_scope_impact,
    _build_lesson_response,
    _compute_recurring_dates,
    _get_class_schedule_defaults,
    _get_effective_attendance_counts,
    _get_lesson_series_record,
    _get_lesson_student_ids,
    _get_protected_lesson_ids,
    _get_teacher_pay_rate,
    _is_lesson_protected,
    _save_lesson_students,
    is_lesson_roster_protected,
)
from ..models.tuition import TuitionInvoice
from ..schemas.lesson import (
    LessonCancelDayRequest,
    LessonCancelDayUndoRequest,
    LessonCopyWeekRequest,
    LessonHomeworkUpdate,
    LessonSwapRequest,
)
from ..services.audit import record_audit_event
from ..services.tuition_calculator import (
    sync_student_tuition_invoice,
    sync_tuition_for_lesson,
)

router = APIRouter(prefix="/lessons", tags=["lessons"])


def _sync_tuition_for_affected_class_periods(
    db: Session,
    class_period_pairs: set[tuple[int, str]],
) -> None:
    """Re-sync active invoices in affected (class_id, period) pairs after bulk/recurring lesson changes."""
    if not class_period_pairs:
        return
    db.flush()
    for cid, period in sorted(class_period_pairs):
        if not cid or not period:
            continue
        student_ids = [
            row[0]
            for row in db.query(TuitionInvoice.student_id).filter(
                TuitionInvoice.class_id == cid,
                TuitionInvoice.period == period,
                TuitionInvoice.deleted_at.is_(None),
            ).distinct().all()
        ]
        for sid in student_ids:
            sync_student_tuition_invoice(db, sid, cid, period)


@router.post(
    "/{id}/sync-students-from-class",
    response_model=List[StudentResponse],
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def sync_lesson_students_from_class(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lesson = db.query(Lesson).filter(Lesson.id == id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")
    ensure_teacher_lesson_access(db, current_user, lesson)

    if lesson.makeup_for_lesson_id is not None:
        raise HTTPException(status_code=400, detail="Không thể đồng bộ sĩ số lớp vào buổi học bù.")

    cls = db.query(Class_).filter(Class_.id == lesson.class_id, Class_.deleted_at.is_(None)).first()
    if not cls:
        raise HTTPException(status_code=400, detail="Không thể đồng bộ học sinh cho buổi học thuộc lớp đã bị xóa mềm.")

    # Refuse if lesson is in the past (Vietnam timezone)
    if lesson.date < vn_today():
        raise HTTPException(status_code=400, detail="Không thể đồng bộ học sinh cho ca học trong quá khứ")

    # Refuse if protected
    if is_lesson_roster_protected(lesson.id, db):
        raise HTTPException(status_code=400, detail="Không thể đồng bộ vì ca học đã điểm danh")

    # Load active StudentClass members
    active_sids = [r[0] for r in db.query(StudentClass.student_id).join(
        Student, Student.id == StudentClass.student_id
    ).filter(
        StudentClass.class_id == lesson.class_id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
        Student.deleted_at.is_(None)
    ).all()]

    # Replace LessonStudent snapshot, ensuring uniqueness
    # Keep the Session identity map in sync before inserting the replacement
    # snapshot; otherwise SQLAlchemy can warn that a new row is replacing a
    # stale in-memory LessonStudent with the same primary key.
    db.query(LessonStudent).filter(LessonStudent.lesson_id == lesson.id).delete(synchronize_session="fetch")
    
    unique_sids = list(set(active_sids))
    for sid in unique_sids:
        db.add(LessonStudent(lesson_id=lesson.id, student_id=sid))
    
    lesson.updated_at = utc_now()
    db.commit()

    if not unique_sids:
        return []

    students = db.query(Student).filter(
        Student.id.in_(unique_sids),
        Student.deleted_at.is_(None)
    ).order_by(Student.code).all()

    return students

@router.post("", response_model=LessonResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
@router.post("/", response_model=LessonResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_lesson(
    lesson: LessonCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if lesson.end_time <= lesson.start_time:
        raise HTTPException(
            status_code=400,
            detail="Giờ kết thúc phải sau giờ bắt đầu (end_time > start_time)."
        )

    # Validate class, teacher, subject are not soft-deleted
    cls = db.query(Class_).filter(Class_.id == lesson.class_id).first()
    if not cls or cls.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Không thể tạo buổi học cho lớp đã bị xóa mềm.")

    # Subject and teacher are owned by the class. Keep the request fields only
    # as a legacy fallback for old classes that have not been configured yet.
    class_subject_id, class_teacher_id = _get_class_schedule_defaults(db, cls.id)
    if class_subject_id is not None:
        lesson.subject_id = class_subject_id
    if class_teacher_id is not None:
        lesson.teacher_id = class_teacher_id

    # Validate periods
    is_per_period = (cls.fee_type == "per_period")
    validated_periods = validate_periods_value(lesson.periods, is_required=is_per_period)

    if lesson.teacher_id:
        tch = db.query(Teacher).filter(Teacher.id == lesson.teacher_id).first()
        if not tch or tch.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể gán giáo viên đã bị xóa mềm vào buổi học.")

    if lesson.subject_id:
        sbj = db.query(Subject).filter(Subject.id == lesson.subject_id).first()
        if not sbj or sbj.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể gán môn học đã bị xóa mềm vào buổi học.")

    orig_lesson = None
    if lesson.makeup_for_lesson_id is not None:
        if lesson.is_recurring or (lesson.recurrence_type and lesson.recurrence_type != "none"):
            raise HTTPException(status_code=400, detail="Không thể tạo chuỗi lặp cho buổi học bù.")
        orig_lesson = db.query(Lesson).filter(Lesson.id == lesson.makeup_for_lesson_id).first()
        if not orig_lesson or orig_lesson.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không tìm thấy buổi học gốc để tạo buổi học bù hoặc buổi học gốc đã bị xóa.")
        if orig_lesson.class_id != lesson.class_id:
            raise HTTPException(status_code=400, detail="Buổi học bù phải thuộc cùng lớp với buổi học gốc.")
        if orig_lesson.makeup_for_lesson_id is not None:
            raise HTTPException(status_code=400, detail="Không thể tạo học bù cho một buổi học bù khác.")

    # Task P8-43: Resolve effective mode from request, original lesson (for makeup), or class mode
    effective_mode = lesson.mode
    if not effective_mode:
        if orig_lesson and orig_lesson.mode:
            effective_mode = orig_lesson.mode
        elif cls and cls.mode:
            cls_mode_norm = cls.mode.lower().strip()
            effective_mode = "online" if cls_mode_norm == "online" else "offline"
        else:
            effective_mode = "offline"

    if lesson.is_recurring and lesson.recurrence_type and lesson.recurrence_type != "none":
        if lesson.repeat_interval is not None and lesson.repeat_interval < 1:
            raise HTTPException(status_code=400, detail="Khoảng lặp phải lớn hơn hoặc bằng 1.")
        if lesson.recurrence_type == "weekly" and lesson.repeat_days is not None and len(lesson.repeat_days) == 0:
            raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lặp.")
        end_date = lesson.repeat_until or lesson.recurrence_end_date
        effective_end_type = lesson.end_type or "never"
        # Older clients sometimes sent the end date without the matching
        # end_type. A real date is unambiguously an until-date rule.
        if effective_end_type in (None, "never") and end_date is not None:
            effective_end_type = "until_date"
        if effective_end_type in ("until_date", "date"):
            if not end_date or end_date < lesson.date:
                raise HTTPException(status_code=400, detail="Ngày kết thúc lặp không được nhỏ hơn ngày của buổi học hiện tại.")
        end_count = (
            lesson.end_count or getattr(lesson, "repeat_count", None)
        ) if effective_end_type in ("after_count", "count") else None
        dates = _compute_recurring_dates(
            start_date=lesson.date,
            recurrence_type=lesson.recurrence_type,
            repeat_interval=lesson.repeat_interval,
            repeat_days=lesson.repeat_days,
            end_type=effective_end_type,
            end_date=end_date,
            end_count=end_count
        )
        series_id = str(uuid.uuid4())
        rule_str = f"{lesson.recurrence_type}:{lesson.repeat_interval}"
        
        if lesson.repeat_days:
            unique_days = sorted(set(lesson.repeat_days))
            rule_str += f":{','.join(map(str, unique_days))}"
        elif lesson.recurrence_type == "weekly":
            # If not explicitly provided, derive from start_date and persist it
            # Python weekday is 0=Mon ... 6=Sun
            # Canonical format expects 0=Sun, 1=Mon ... 6=Sat
            derived_day = (lesson.date.weekday() + 1) % 7
            rule_str += f":{derived_day}"
            
        first_lesson = None
        new_lesson_ids = []
        
        # Capture pay rate if creating as completed
        pay_rate_snapshot = None
        if lesson.status == "completed":
            pay_rate_snapshot = _get_teacher_pay_rate(db, lesson.teacher_id)

        # Create LessonSeries
        lesson_series = LessonSeries(
            class_id=lesson.class_id,
            subject_id=lesson.subject_id,
            teacher_id=lesson.teacher_id,
            start_time=lesson.start_time,
            end_time=lesson.end_time,
            recurrence_rule=rule_str,
            end_type=effective_end_type,
            end_count=end_count,
            end_date=end_date,
            status=lesson.status
        )
        db.add(lesson_series)
        db.flush()

        for d in dates:
            inst = Lesson(
                class_id=lesson.class_id,
                subject_id=lesson.subject_id,
                teacher_id=lesson.teacher_id,
                date=d,
                start_time=lesson.start_time,
                end_time=lesson.end_time,
                periods=validated_periods,
                recurrence_end_type=effective_end_type,
                recurrence_end_count=end_count,
                recurrence_end_date=end_date,
                mode=effective_mode,
                location=lesson.location,
                online_link=lesson.online_link,
                status=lesson.status,
                notes=lesson.notes,
                lesson_series_id=lesson_series.id,
                series_id=series_id,
                recurrence_rule=rule_str,
                teacher_pay_rate=pay_rate_snapshot if lesson.status == "completed" else None,
            )
            db.add(inst)
            db.flush()
            _save_lesson_students(inst.id, lesson.student_ids, lesson.class_id, db)
            new_lesson_ids.append(inst.id)
            if not first_lesson:
                first_lesson = inst

        if not first_lesson:
            raise HTTPException(
                status_code=400,
                detail="Tất cả các buổi trong chuỗi lặp đã tồn tại trên lịch của lớp này."
            )

        db.commit()
        db.refresh(first_lesson)
        for lid in new_lesson_ids:
            background_tasks.add_task(run_sync_task, lid, "create", current_user.id)
        return _build_lesson_response(first_lesson, db)

    # Chặn tạo buổi học bù trùng hoàn toàn cho cùng buổi gốc
    if lesson.makeup_for_lesson_id is not None:
        dup_makeup = db.query(Lesson).filter(
            Lesson.makeup_for_lesson_id == lesson.makeup_for_lesson_id,
            Lesson.deleted_at.is_(None),
            Lesson.date == lesson.date,
            Lesson.start_time == lesson.start_time,
            Lesson.end_time == lesson.end_time
        ).first()
        if dup_makeup:
            raise HTTPException(status_code=400, detail="Buổi học bù này đã tồn tại.")

    # Mặc định chọn học sinh từ buổi gốc nếu là học bù và không chỉ định student_ids
    target_student_ids = lesson.student_ids
    if lesson.makeup_for_lesson_id is not None and target_student_ids is None and orig_lesson:
        target_student_ids = _get_lesson_student_ids(orig_lesson, db)

    single_pay_rate = _get_teacher_pay_rate(db, lesson.teacher_id) if lesson.status == "completed" else None

    db_lesson = Lesson(
        class_id=lesson.class_id,
        subject_id=lesson.subject_id,
        teacher_id=lesson.teacher_id,
        date=lesson.date,
        start_time=lesson.start_time,
        end_time=lesson.end_time,
        periods=validated_periods,
        mode=effective_mode,
        location=lesson.location,
        online_link=lesson.online_link,
        status=lesson.status,
        notes=lesson.notes,
        homework_assigned=lesson.homework_assigned or False,
        homework_notes=lesson.homework_notes,
        makeup_for_lesson_id=lesson.makeup_for_lesson_id,
        teacher_pay_rate=single_pay_rate,
    )
    db.add(db_lesson)
    db.flush()
    _save_lesson_students(db_lesson.id, target_student_ids, lesson.class_id, db)
    db.commit()
    db.refresh(db_lesson)
    # Trigger Outlook sync (background, không block response)
    background_tasks.add_task(run_sync_task, db_lesson.id, "create", current_user.id)
    return _build_lesson_response(db_lesson, db)

@router.post("/recurring", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_recurring_lessons(
    lesson: LessonCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lesson.is_recurring = True
    if not lesson.recurrence_type or lesson.recurrence_type == "none":
        lesson.recurrence_type = "weekly"
    return create_lesson(lesson, background_tasks, db, current_user)

@router.patch(
    "/{id}/homework",
    response_model=LessonResponse,
    dependencies=[
        Depends(role_checker(["admin", "staff", "teacher"])),
        Depends(permission_checker("MANAGE_ATTENDANCE")),
    ],
)
def update_lesson_homework(
    id: int,
    data: LessonHomeworkUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Allow teachers/staff/admin with MANAGE_ATTENDANCE to record homework for a lesson."""
    lesson = db.query(Lesson).filter(Lesson.id == id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")
    ensure_teacher_lesson_access(db, current_user, lesson)

    cls = db.query(Class_).filter(Class_.id == lesson.class_id, Class_.deleted_at.is_(None)).first()
    if not cls:
        raise HTTPException(status_code=400, detail="Không thể cập nhật bài tập cho buổi học thuộc lớp đã bị xóa mềm.")
    if lesson.status in ("cancelled", "rescheduled"):
        raise HTTPException(status_code=400, detail="Không thể giao bài tập cho buổi học đã hủy hoặc đã dời lịch.")

    lesson.homework_assigned = bool(data.homework_assigned)
    lesson.homework_notes = data.homework_notes
    lesson.updated_at = utc_now()
    record_audit_event(
        db,
        current_user,
        action="lesson.homework_update",
        entity_type="lesson",
        entity_id=lesson.id,
        summary=f"Cập nhật bài tập buổi học #{lesson.id} (assigned={lesson.homework_assigned})",
        metadata={"homework_assigned": lesson.homework_assigned},
    )
    db.commit()
    db.refresh(lesson)
    return _build_lesson_response(lesson, db)


@router.put("/{id}", response_model=LessonResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def update_lesson(
    id: int,
    lesson: LessonUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db_lesson = db.query(Lesson).filter(Lesson.id == id, Lesson.deleted_at.is_(None)).first()
    if not db_lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")

    # Validate that current lesson does not belong to a soft-deleted class
    cur_cls = db.query(Class_).filter(Class_.id == db_lesson.class_id).first()
    if not cur_cls or cur_cls.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Không thể cập nhật buổi học thuộc lớp đã bị xóa mềm.")

    update_dict = lesson.model_dump(exclude_unset=True)
    scope = update_dict.pop("update_scope", "single")
    student_ids = update_dict.pop("student_ids", None)
    repeat_days = update_dict.pop("repeat_days", None)
    is_recurring = update_dict.pop("is_recurring", False)
    recurrence_type = update_dict.pop("recurrence_type", None)
    repeat_interval = update_dict.pop("repeat_interval", None)
    end_type = update_dict.pop("end_type", None)
    recurrence_end_date = update_dict.pop("recurrence_end_date", None)
    repeat_until = update_dict.pop("repeat_until", None)
    end_count = update_dict.pop("end_count", None)
    repeat_count = update_dict.pop("repeat_count", None)

    # Be tolerant of legacy/manual clients that provide a boundary but omit
    # the matching mode. This prevents an end date from being ignored and
    # leaves materialized occurrences beyond that date active.
    if end_type in (None, "never"):
        if repeat_until is not None or recurrence_end_date is not None:
            end_type = "until_date"
        elif end_count is not None or repeat_count is not None:
            end_type = "after_count"

    converting_to_recurring = (
        db_lesson.series_id is None
        and (is_recurring is True or (recurrence_type and recurrence_type != "none"))
    )
    if converting_to_recurring and db_lesson.makeup_for_lesson_id is not None:
        raise HTTPException(status_code=400, detail="Không thể chuyển buổi học bù thành chuỗi lịch lặp.")

    if update_dict.get("class_id"):
        new_c = db.query(Class_).filter(Class_.id == update_dict["class_id"]).first()
        if not new_c or new_c.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể chuyển buổi học sang lớp đã bị xóa mềm.")
        target_cls = new_c
    else:
        target_cls = cur_cls

    # Keep makeup lesson class integrity whenever class_id changes
    if target_cls.id != cur_cls.id:
        if db_lesson.makeup_for_lesson_id is not None:
            orig_for_mk = db.query(Lesson).filter(
                Lesson.id == db_lesson.makeup_for_lesson_id,
                Lesson.deleted_at.is_(None),
            ).first()
            if orig_for_mk and orig_for_mk.class_id != target_cls.id:
                raise HTTPException(
                    status_code=400,
                    detail="Không thể đổi lớp của buổi học bù khác với lớp của buổi học gốc.",
                )
        has_child_mk = db.query(Lesson.id).filter(
            Lesson.makeup_for_lesson_id == id,
            Lesson.deleted_at.is_(None),
        ).first()
        if has_child_mk:
            raise HTTPException(
                status_code=400,
                detail="Không thể đổi lớp vì buổi học đang có buổi học bù liên kết.",
            )

    is_per_period = (target_cls and target_cls.fee_type == "per_period")

    # A lesson cannot override the subject or teacher assigned to its class.
    # Keep legacy values only when an old class has no relation configured yet,
    # and preserve historical teacher attribution on already-completed lessons.
    class_subject_id, class_teacher_id = _get_class_schedule_defaults(db, target_cls.id)
    if class_subject_id is not None:
        update_dict["subject_id"] = class_subject_id
    else:
        update_dict.pop("subject_id", None)
    if db_lesson.status == "completed" and target_cls.id == db_lesson.class_id:
        update_dict.pop("teacher_id", None)
    elif class_teacher_id is not None:
        update_dict["teacher_id"] = class_teacher_id
    else:
        update_dict.pop("teacher_id", None)

    if "periods" in update_dict:
        update_dict["periods"] = validate_periods_value(update_dict["periods"], is_required=is_per_period)
    elif is_per_period:
        if db_lesson.periods is None or db_lesson.periods < 1:
            raise HTTPException(status_code=400, detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")

    if update_dict.get("teacher_id"):
        new_t = db.query(Teacher).filter(Teacher.id == update_dict["teacher_id"]).first()
        if not new_t or new_t.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể gán giáo viên đã bị xóa mềm vào buổi học.")
    if update_dict.get("subject_id"):
        new_s = db.query(Subject).filter(Subject.id == update_dict["subject_id"]).first()
        if not new_s or new_s.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không thể gán môn học đã bị xóa mềm vào buổi học.")

    if "makeup_for_lesson_id" in update_dict and update_dict["makeup_for_lesson_id"] is not None:
        target_mk_id = update_dict["makeup_for_lesson_id"]
        if target_mk_id == id:
            raise HTTPException(status_code=400, detail="Không thể tạo học bù cho chính buổi học này.")
        orig = db.query(Lesson).filter(Lesson.id == target_mk_id).first()
        if not orig or orig.deleted_at is not None:
            raise HTTPException(status_code=400, detail="Không tìm thấy buổi học gốc để tạo buổi học bù hoặc buổi học gốc đã bị xóa.")
        if orig.makeup_for_lesson_id is not None:
            raise HTTPException(status_code=400, detail="Không thể tạo học bù cho một buổi học bù khác.")
        if orig.class_id != target_cls.id:
            raise HTTPException(status_code=400, detail="Buổi học bù phải thuộc cùng lớp với buổi học gốc.")
        has_child = db.query(Lesson).filter(Lesson.makeup_for_lesson_id == id, Lesson.deleted_at.is_(None)).first()
        if has_child:
            raise HTTPException(status_code=400, detail="Không thể tạo học bù cho một buổi học bù khác.")

    # Check if student_ids actually changed
    if student_ids is not None:
        current_sids = [ls.student_id for ls in db.query(LessonStudent).filter(LessonStudent.lesson_id == id, LessonStudent.deleted_at.is_(None)).all()]
        if set(current_sids) == set(student_ids):
            student_ids = None

    # Protect the explicitly targeted lesson's roster
    if student_ids is not None:
        if is_lesson_roster_protected(id, db):
            raise HTTPException(status_code=400, detail="Không thể thay đổi danh sách học sinh do ca học đã được điểm danh")
            
        # Reject whole roster update if any target in scope is protected
        if db_lesson.series_id and scope in ("following", "all_series"):
            q = db.query(Lesson.id).filter(Lesson.series_id == db_lesson.series_id, Lesson.deleted_at.is_(None))
            if scope == "following":
                q = q.filter(Lesson.date >= db_lesson.date)
            target_lesson_ids = [r[0] for r in q.all()]
            
            protected_count = db.query(Attendance).filter(
                Attendance.lesson_id.in_(target_lesson_ids),
                Attendance.deleted_at.is_(None)
            ).count()
            
            if protected_count > 0:
                raise HTTPException(status_code=400, detail="Không thể áp dụng thay đổi danh sách học sinh cho chuỗi vì có ca học đã điểm danh")

    if repeat_days is not None and len(repeat_days) == 0:
        raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lớp.")

    if db_lesson.series_id and scope in ("following", "all_series"):
        if recurrence_type is not None and recurrence_type not in ("daily", "weekly", "monthly"):
            raise HTTPException(status_code=400, detail="Kiểu lặp không hợp lệ.")
        if repeat_interval is not None and repeat_interval < 1:
            raise HTTPException(status_code=400, detail="Khoảng lặp phải lớn hơn hoặc bằng 1.")
        if end_type in ("until_date", "date"):
            effective_end_date = repeat_until or recurrence_end_date
            effective_start_date = update_dict.get("date", db_lesson.date)
            if not effective_end_date or effective_end_date < effective_start_date:
                raise HTTPException(status_code=400, detail="Ngày kết thúc lặp không được nhỏ hơn ngày bắt đầu chu kỳ.")
        if end_type in ("after_count", "count"):
            effective_end_count = end_count or repeat_count
            if not effective_end_count or effective_end_count < 1:
                raise HTTPException(status_code=400, detail="Số lần lặp phải lớn hơn hoặc bằng 1.")

    pay_rate_snapshot = None
    if update_dict.get("status") == "completed":
        pay_rate_snapshot = _get_teacher_pay_rate(db, update_dict.get("teacher_id", db_lesson.teacher_id))

    # Determine Logical Bounds and Legacy Properties
    existing_parts = (db_lesson.recurrence_rule or "weekly:1").split(":")
    rec_type = existing_parts[0] if existing_parts else "weekly"
    try:
        rec_interval = int(existing_parts[1]) if len(existing_parts) > 1 else 1
    except Exception:
        rec_interval = 1
    
    new_rule = db_lesson.recurrence_rule
    if repeat_days is not None:
        new_rule = f"{rec_type}:{rec_interval}:{','.join(map(str, sorted(set(repeat_days))))}"

    now = utc_now()
    affected_ids = []
    final_target_lesson = None

    # Task P8-44: Convert single lesson to recurring series
    if converting_to_recurring:
        effective_recurrence_type = recurrence_type or "weekly"
        effective_repeat_interval = repeat_interval or 1
        effective_end_type = end_type or "never"
        if repeat_interval is not None and repeat_interval < 1:
            raise HTTPException(status_code=400, detail="Khoảng lặp phải lớn hơn hoặc bằng 1.")
        if effective_recurrence_type == "weekly" and (not repeat_days or len(repeat_days) == 0):
            raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lặp.")
        effective_end_date = repeat_until or recurrence_end_date
        if effective_end_type in ("until_date", "date"):
            if not effective_end_date or effective_end_date < db_lesson.date:
                raise HTTPException(status_code=400, detail="Ngày kết thúc lặp không được nhỏ hơn ngày của buổi học hiện tại.")
        effective_end_count = (
            end_count or repeat_count
        ) if effective_end_type in ("after_count", "count") else None

        effective_start = update_dict.get("start_time", db_lesson.start_time)
        effective_end = update_dict.get("end_time", db_lesson.end_time)
        if effective_start and effective_end and effective_end <= effective_start:
            raise HTTPException(status_code=400, detail="Giờ kết thúc phải sau giờ bắt đầu.")

        for k, v in update_dict.items():
            setattr(db_lesson, k, v)
        if student_ids is not None:
            _save_lesson_students(db_lesson.id, student_ids, db_lesson.class_id, db)

        dates = _compute_recurring_dates(
            start_date=db_lesson.date,
            recurrence_type=effective_recurrence_type,
            repeat_interval=effective_repeat_interval,
            repeat_days=repeat_days,
            end_type=effective_end_type,
            end_date=effective_end_date,
            end_count=effective_end_count
        )

        rule_str = f"{effective_recurrence_type}:{effective_repeat_interval}"
        if repeat_days:
            unique_days = sorted(set(repeat_days))
            rule_str += f":{','.join(map(str, unique_days))}"
        elif effective_recurrence_type == "weekly":
            derived_day = (db_lesson.date.weekday() + 1) % 7
            rule_str += f":{derived_day}"

        series_id = str(uuid.uuid4())
        lesson_series = LessonSeries(
            class_id=db_lesson.class_id,
            subject_id=db_lesson.subject_id,
            teacher_id=db_lesson.teacher_id,
            start_time=db_lesson.start_time,
            end_time=db_lesson.end_time,
            recurrence_rule=rule_str,
            end_type=effective_end_type,
            end_count=effective_end_count,
            end_date=effective_end_date,
            status=db_lesson.status
        )
        db.add(lesson_series)
        db.flush()

        db_lesson.series_id = series_id
        db_lesson.lesson_series_id = lesson_series.id
        db_lesson.recurrence_rule = rule_str
        db_lesson.recurrence_end_type = effective_end_type
        db_lesson.recurrence_end_count = effective_end_count
        db_lesson.recurrence_end_date = effective_end_date
        db_lesson.updated_at = now

        if student_ids is not None:
            current_sids = student_ids
        else:
            current_sids = [ls.student_id for ls in db.query(LessonStudent).filter(LessonStudent.lesson_id == db_lesson.id, LessonStudent.deleted_at.is_(None)).all()]

        target_ids = [db_lesson.id]
        for d in dates:
            if d <= db_lesson.date:
                continue
            new_inst = Lesson(
                class_id=db_lesson.class_id,
                subject_id=db_lesson.subject_id,
                teacher_id=db_lesson.teacher_id,
                date=d,
                start_time=db_lesson.start_time,
                end_time=db_lesson.end_time,
                periods=db_lesson.periods,
                recurrence_end_type=effective_end_type,
                recurrence_end_count=effective_end_count,
                recurrence_end_date=effective_end_date,
                mode=db_lesson.mode,
                location=db_lesson.location,
                online_link=db_lesson.online_link,
                status="scheduled",
                notes=db_lesson.notes,
                lesson_series_id=lesson_series.id,
                series_id=series_id,
                recurrence_rule=rule_str,
                teacher_pay_rate=None,
            )
            db.add(new_inst)
            db.flush()
            _save_lesson_students(new_inst.id, current_sids, db_lesson.class_id, db)
            target_ids.append(new_inst.id)

        try:
            db.commit()
        except Exception as e:
            db.rollback()
            raise e
        db.refresh(db_lesson)

        for tid in target_ids:
            background_tasks.add_task(run_sync_task, tid, "create" if tid != db_lesson.id else "update", current_user.id)
        return _build_lesson_response(db_lesson, db)

    # 1. RECURRING PATTERN EDIT (Weekdays / Recurrence Rule Changed)
    if db_lesson.series_id and scope in ("following", "all_series") and (
        repeat_days is not None
        or "date" in update_dict
        or recurrence_type is not None
        or repeat_interval is not None
        or end_type is not None
        or repeat_until is not None
        or recurrence_end_date is not None
        or end_count is not None
        or repeat_count is not None
    ):
        impact = _analyze_scope_impact(
            lesson_id=id,
            scope=scope,
            repeat_days=repeat_days,
            db=db,
            start_time=update_dict.get("start_time"),
            end_time=update_dict.get("end_time"),
            teacher_id=update_dict.get("teacher_id"),
            class_id=update_dict.get("class_id"),
            update_date=update_dict.get("date"),
            recurrence_type=recurrence_type,
            repeat_interval=repeat_interval,
            recurrence_end_type=end_type,
            recurrence_end_date=repeat_until or recurrence_end_date,
            recurrence_end_count=end_count or repeat_count,
        )
        new_series_id = None
        new_lesson_series = None
        if scope == "following":
            new_series_id = f"{db_lesson.series_id}_split_{uuid.uuid4().hex[:8]}"
            if db_lesson.lesson_series_id:
                new_lesson_series = LessonSeries(
                    class_id=update_dict.get("class_id", db_lesson.class_id),
                    subject_id=update_dict.get("subject_id", db_lesson.subject_id),
                    teacher_id=update_dict.get("teacher_id", db_lesson.teacher_id),
                    start_time=impact["effective_start_time"],
                    end_time=impact["effective_end_time"],
                    recurrence_rule=impact["new_rule"],
                    end_type=impact["end_type"],
                    end_count=impact["end_count"],
                    end_date=impact["end_date"],
                    status=update_dict.get("status", db_lesson.status)
                )
                db.add(new_lesson_series)
                db.flush()
        elif scope == "all_series":
            new_series_id = db_lesson.series_id
            if db_lesson.lesson_series_id:
                new_lesson_series = db.get(LessonSeries, db_lesson.lesson_series_id)
                if new_lesson_series:
                    new_lesson_series.recurrence_rule = impact["new_rule"]
                    new_lesson_series.end_type = impact["end_type"]
                    new_lesson_series.end_count = impact["end_count"]
                    new_lesson_series.end_date = impact["end_date"]
                    if "class_id" in update_dict:
                        new_lesson_series.class_id = update_dict["class_id"]
                    if "subject_id" in update_dict:
                        new_lesson_series.subject_id = update_dict["subject_id"]
                    if "teacher_id" in update_dict:
                        new_lesson_series.teacher_id = update_dict["teacher_id"]
                    if "start_time" in update_dict:
                        new_lesson_series.start_time = update_dict["start_time"]
                    if "end_time" in update_dict:
                        new_lesson_series.end_time = update_dict["end_time"]
                    if "status" in update_dict:
                        new_lesson_series.status = update_dict["status"]
                    db.flush()

        sync_actions: list[tuple[int, str]] = []
        protected_kept_ids = _get_protected_lesson_ids(db, impact["kept"])
        for tgt in impact["kept"]:
            if tgt.id in protected_kept_ids:
                if tgt.series_id == new_series_id:
                    tgt.recurrence_rule = impact["new_rule"]
                    tgt.recurrence_end_type = impact["end_type"]
                    tgt.recurrence_end_count = impact["end_count"]
                    tgt.recurrence_end_date = impact["end_date"]
                    if new_lesson_series:
                        tgt.lesson_series_id = new_lesson_series.id
            else:
                tgt.series_id = new_series_id
                tgt.recurrence_rule = impact["new_rule"]
                tgt.recurrence_end_type = impact["end_type"]
                tgt.recurrence_end_count = impact["end_count"]
                tgt.recurrence_end_date = impact["end_date"]
                if new_lesson_series:
                    tgt.lesson_series_id = new_lesson_series.id
                for k, v in update_dict.items():
                    if k != "date":
                        setattr(tgt, k, v)
                if tgt.status == "completed" and tgt.teacher_pay_rate is None:
                    tgt.teacher_pay_rate = pay_rate_snapshot
                tgt.updated_at = now
                if student_ids is not None:
                    _save_lesson_students(tgt.id, student_ids, tgt.class_id, db)

            sync_actions.append((tgt.id, "cancel" if tgt.status == "cancelled" else "update"))
            if not final_target_lesson or tgt.date == db_lesson.date:
                final_target_lesson = tgt

        for d in impact["added_dates"]:
            new_inst = Lesson(
                class_id=update_dict.get("class_id", db_lesson.class_id),
                subject_id=update_dict.get("subject_id", db_lesson.subject_id),
                teacher_id=update_dict.get("teacher_id", db_lesson.teacher_id),
                date=d,
                start_time=impact["effective_start_time"],
                end_time=impact["effective_end_time"],
                mode=update_dict.get("mode", db_lesson.mode),
                location=update_dict.get("location", db_lesson.location),
                online_link=update_dict.get("online_link", db_lesson.online_link),
                status=update_dict.get("status", "scheduled"),
                notes=update_dict.get("notes", db_lesson.notes),
                periods=update_dict.get("periods", db_lesson.periods),
                series_id=new_series_id,
                lesson_series_id=new_lesson_series.id if new_lesson_series else None,
                recurrence_rule=impact["new_rule"],
                recurrence_end_type=impact["end_type"],
                recurrence_end_count=impact["end_count"],
                recurrence_end_date=impact["end_date"],
                teacher_pay_rate=pay_rate_snapshot if update_dict.get("status") == "completed" else None,
            )
            db.add(new_inst)
            db.flush()
            s_ids = student_ids if student_ids is not None else _get_lesson_student_ids(db_lesson, db)
            _save_lesson_students(new_inst.id, s_ids, new_inst.class_id, db)
            if new_inst.status != "cancelled":
                sync_actions.append((new_inst.id, "create"))
            if not final_target_lesson:
                final_target_lesson = new_inst

        for tgt in impact["detached"]:
            tgt.series_id = None
            tgt.lesson_series_id = None
            tgt.updated_at = now
            sync_actions.append((tgt.id, "cancel" if tgt.status == "cancelled" else "update"))

        affected_tuition_pairs: set[tuple[int, str]] = set()
        for tgt in impact["removed"]:
            tgt.deleted_at = now
            if tgt.class_id and tgt.date:
                affected_tuition_pairs.add((tgt.class_id, tgt.date.strftime("%Y-%m")))
            sync_actions.append((tgt.id, "delete"))
        for tgt in impact["kept"]:
            if tgt.class_id and tgt.date:
                affected_tuition_pairs.add((tgt.class_id, tgt.date.strftime("%Y-%m")))
        for d in impact["added_dates"]:
            cid = update_dict.get("class_id", db_lesson.class_id)
            if cid and d:
                affected_tuition_pairs.add((cid, d.strftime("%Y-%m")))

        try:
            _sync_tuition_for_affected_class_periods(db, affected_tuition_pairs)
            db.commit()
        except Exception as e:
            db.rollback()
            raise e
            
        if not final_target_lesson:
            final_target_lesson = db.query(Lesson).filter(Lesson.series_id == new_series_id, Lesson.deleted_at.is_(None)).order_by(Lesson.date).first() or db_lesson
        db.refresh(final_target_lesson)

        for tid, action in sync_actions:
            background_tasks.add_task(run_sync_task, tid, action, current_user.id)

        return _build_lesson_response(final_target_lesson, db)

    # 2. STANDARD SCOPE TARGET DETERMINATION (Weekdays Unchanged, Dirty Fields Update)
    protected_target_ids: set[int] = set()
    if db_lesson.series_id and scope == "all_series":
        targets = db.query(Lesson).filter(
            Lesson.series_id == db_lesson.series_id,
            Lesson.deleted_at.is_(None)
        ).all()
        protected_target_ids = _get_protected_lesson_ids(db, targets)
        if db_lesson.lesson_series_id:
            ls = db.get(LessonSeries, db_lesson.lesson_series_id)
            if ls:
                if "class_id" in update_dict:
                    ls.class_id = update_dict["class_id"]
                if "subject_id" in update_dict:
                    ls.subject_id = update_dict["subject_id"]
                if "teacher_id" in update_dict:
                    ls.teacher_id = update_dict["teacher_id"]
                if "start_time" in update_dict:
                    ls.start_time = update_dict["start_time"]
                if "end_time" in update_dict:
                    ls.end_time = update_dict["end_time"]
                if "status" in update_dict:
                    ls.status = update_dict["status"]
                db.flush()

    elif db_lesson.series_id and scope == "following":
        targets = db.query(Lesson).filter(
            Lesson.series_id == db_lesson.series_id,
            Lesson.date >= db_lesson.date,
            Lesson.deleted_at.is_(None)
        ).all()
        protected_target_ids = _get_protected_lesson_ids(db, targets)

        new_series_id = f"{db_lesson.series_id}_split_{uuid.uuid4().hex[:8]}"
        new_lesson_series = None
        if db_lesson.lesson_series_id:
            new_lesson_series = LessonSeries(
                class_id=update_dict.get("class_id", db_lesson.class_id),
                subject_id=update_dict.get("subject_id", db_lesson.subject_id),
                teacher_id=update_dict.get("teacher_id", db_lesson.teacher_id),
                start_time=update_dict.get("start_time", db_lesson.start_time),
                end_time=update_dict.get("end_time", db_lesson.end_time),
                recurrence_rule=db_lesson.recurrence_rule,
                end_type=db_lesson.recurrence_end_type,
                end_count=db_lesson.recurrence_end_count,
                end_date=db_lesson.recurrence_end_date,
                status=update_dict.get("status", db_lesson.status)
            )
            db.add(new_lesson_series)
            db.flush()

        for t in targets:
            if t.id not in protected_target_ids:
                t.series_id = new_series_id
                if new_lesson_series:
                    t.lesson_series_id = new_lesson_series.id
    else:
        targets = [db_lesson]

    for target in targets:
        effective_start = update_dict.get("start_time", target.start_time)
        effective_end = update_dict.get("end_time", target.end_time)
        if effective_start and effective_end and effective_end <= effective_start:
            raise HTTPException(status_code=400, detail="Giờ kết thúc phải sau giờ bắt đầu.")

    # Preload teachers if snapshotting pay rate
    teacher_rate_map: dict[int, Optional[float]] = {}
    if update_dict.get("status") == "completed":
        t_ids = {
            update_dict.get("teacher_id", t.teacher_id)
            for t in targets
            if update_dict.get("teacher_id", t.teacher_id) is not None
        }
        if t_ids:
            teacher_rate_map = {
                tid: rate
                for tid, rate in db.query(Teacher.id, Teacher.hourly_rate).filter(Teacher.id.in_(t_ids)).all()
            }

    billing_fields_changed = any(k in update_dict for k in ("status", "periods", "date", "class_id"))
    tuition_sync_jobs: list[tuple[Lesson, int, str, list[int]]] = []
    target_ids = []
    for target in targets:
        if target.id != db_lesson.id and target.id in protected_target_ids:
            continue

        old_class_id = target.class_id
        old_period = target.date.strftime("%Y-%m") if target.date else ""

        for k, v in update_dict.items():
            if k == "date" and target.id != db_lesson.id:
                continue
            setattr(target, k, v)

        if update_dict.get("status") == "completed" and target.teacher_pay_rate is None and target.teacher_id:
            target.teacher_pay_rate = teacher_rate_map.get(target.teacher_id)

        target.updated_at = now
        if student_ids is not None:
            if target.id == db_lesson.id:
                _save_lesson_students(target.id, student_ids, target.class_id, db)
            elif not is_lesson_roster_protected(target.id, db):
                _save_lesson_students(target.id, student_ids, target.class_id, db)

        if billing_fields_changed:
            att_sids = [
                r[0]
                for r in db.query(Attendance.student_id).filter(
                    Attendance.lesson_id == target.id,
                    Attendance.deleted_at.is_(None),
                ).distinct().all()
            ]
            if att_sids:
                tuition_sync_jobs.append((target, old_class_id, old_period, att_sids))

        target_ids.append(target.id)

    new_status = update_dict.get("status")
    try:
        if tuition_sync_jobs:
            db.flush()
            for target_lesson, old_cid, old_per, att_sids in tuition_sync_jobs:
                sync_tuition_for_lesson(db, target_lesson, att_sids)
                new_per = target_lesson.date.strftime("%Y-%m") if target_lesson.date else ""
                if (old_cid != target_lesson.class_id or old_per != new_per) and old_per:
                    for sid in set(att_sids):
                        sync_student_tuition_invoice(db, sid, old_cid, old_per)
        db.commit()
    except Exception as e:
        db.rollback()
        raise e
        
    db.refresh(db_lesson)

    for tid in target_ids:
        sync_action = "cancel" if new_status == "cancelled" else "update"
        background_tasks.add_task(run_sync_task, tid, sync_action, current_user.id)

    return _build_lesson_response(db_lesson, db)

@router.delete("/{id}", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def delete_lesson(
    id: int,
    background_tasks: BackgroundTasks,
    delete_scope: str = "single",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if delete_scope not in ("single", "following", "all_series"):
        raise HTTPException(
            status_code=400,
            detail="Phạm vi xóa không hợp lệ. Chỉ chấp nhận: single, following, all_series.",
        )

    lesson = db.query(Lesson).filter(Lesson.id == id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")

    now = utc_now()
    deleted_ids: list[int] = []
    preserved_protected_count = 0

    if lesson.series_id and delete_scope in ("all_series", "following"):
        # If the explicitly clicked lesson has an active linked makeup, block first
        clicked_has_makeup = db.query(Lesson.id).filter(
            Lesson.makeup_for_lesson_id == lesson.id,
            Lesson.deleted_at.is_(None),
        ).first()
        if clicked_has_makeup:
            raise HTTPException(
                status_code=400,
                detail="Không thể xóa buổi học này vì đang có buổi học bù liên kết. Vui lòng xử lý buổi học bù trước.",
            )

        q = db.query(Lesson).filter(
            Lesson.series_id == lesson.series_id,
            Lesson.deleted_at.is_(None),
        )
        if delete_scope == "following":
            q = q.filter(Lesson.date >= lesson.date)
        candidates = q.all()
        protected_ids = _get_protected_lesson_ids(db, candidates)

        for cand in candidates:
            if cand.id in protected_ids:
                # Preserve protected historical/attended/makeup-linked lessons by detaching them
                cand.series_id = None
                cand.lesson_series_id = None
                cand.updated_at = now
                preserved_protected_count += 1
            else:
                cand.deleted_at = now
                cand.updated_at = now
                deleted_ids.append(cand.id)
    else:
        active_makeup = db.query(Lesson.id).filter(
            Lesson.makeup_for_lesson_id == lesson.id,
            Lesson.deleted_at.is_(None),
        ).first()
        if active_makeup:
            raise HTTPException(
                status_code=400,
                detail="Không thể xóa buổi học này vì đang có buổi học bù liên kết. Vui lòng xử lý buổi học bù trước.",
            )
        att_sids = [
            r[0]
            for r in db.query(Attendance.student_id).filter(
                Attendance.lesson_id == lesson.id,
                Attendance.deleted_at.is_(None),
            ).distinct().all()
        ]
        lesson.deleted_at = now
        lesson.updated_at = now
        deleted_ids = [lesson.id]
        if att_sids:
            db.flush()
            sync_tuition_for_lesson(db, lesson, att_sids)

    db.commit()

    # Trigger Outlook sync xóa event (background, không block)
    for lid in deleted_ids:
        background_tasks.add_task(run_sync_task, lid, "delete", current_user.id)

    return {
        "ok": True,
        "deleted_count": len(deleted_ids),
        "preserved_protected_count": preserved_protected_count,
    }

@router.patch("/bulk", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_update_lessons(
    data: LessonBulkUpdateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lesson_ids = list(dict.fromkeys(data.lesson_ids))
    changes = data.changes.model_dump(exclude_unset=True)
    if not lesson_ids or not changes:
        raise HTTPException(status_code=400, detail="Invalid payload")

    targets = db.query(Lesson).filter(Lesson.id.in_(lesson_ids), Lesson.deleted_at.is_(None)).all()

    # Reject lessons belonging to soft-deleted classes
    target_class_ids = {t.class_id for t in targets if t.class_id is not None}
    if target_class_ids:
        deleted_cls_ids = {
            r[0]
            for r in db.query(Class_.id).filter(
                Class_.id.in_(target_class_ids),
                Class_.deleted_at.isnot(None),
            ).all()
        }
        if deleted_cls_ids:
            raise HTTPException(
                status_code=400,
                detail="Không thể cập nhật hàng loạt buổi học thuộc lớp đã bị xóa mềm.",
            )

    protected_set = _get_protected_lesson_ids(db, targets)
    protected_ids = [t.id for t in targets if t.id in protected_set]
    if protected_ids:
        protected_labels = ", ".join(f"#{lid}" for lid in protected_ids)
        raise HTTPException(
            status_code=400,
            detail=f"Không thể cập nhật hàng loạt buổi học đã được bảo vệ (đã hoàn thành/điểm danh/giao bài/chốt lương): {protected_labels}.",
        )

    affected_ids = []

    # Validate relationship changes before mutating any lesson so the request
    # remains atomic when one of the selected IDs is invalid.
    if "teacher_id" in changes and changes["teacher_id"] is not None:
        teacher = db.query(Teacher).filter(
            Teacher.id == changes["teacher_id"],
            Teacher.deleted_at.is_(None),
        ).first()
        if not teacher:
            raise HTTPException(status_code=400, detail="Giáo viên được chọn không tồn tại hoặc đã bị xoá.")
    if "subject_id" in changes and changes["subject_id"] is not None:
        subject = db.query(Subject).filter(
            Subject.id == changes["subject_id"],
            Subject.deleted_at.is_(None),
        ).first()
        if not subject:
            raise HTTPException(status_code=400, detail="Môn học được chọn không tồn tại hoặc đã bị xoá.")

    # Check times independently per lesson without mutating shared change values.
    has_start = "start_time" in changes
    has_end = "end_time" in changes
    if has_start or has_end:
        for t in targets:
            effective_start = changes["start_time"] if has_start else t.start_time
            effective_end = changes["end_time"] if has_end else t.end_time
            if effective_start is None or effective_end is None or effective_end <= effective_start:
                raise HTTPException(
                    status_code=400,
                    detail=f"Buổi học #{t.id}: Giờ kết thúc phải sau giờ bắt đầu.",
                )

    teacher_rate_map: dict[int, Optional[float]] = {}
    if changes.get("status") == "completed":
        t_ids = {
            changes.get("teacher_id", t.teacher_id)
            for t in targets
            if changes.get("teacher_id", t.teacher_id) is not None
        }
        if t_ids:
            teacher_rate_map = {
                tid: rate
                for tid, rate in db.query(Teacher.id, Teacher.hourly_rate).filter(Teacher.id.in_(t_ids)).all()
            }

    now = utc_now()
    for tgt in targets:
        for k, v in changes.items():
            if k in ("status", "mode", "location", "teacher_id", "subject_id", "start_time", "end_time"):
                setattr(tgt, k, v)

        # Capture teacher pay rate when marked completed
        if changes.get("status") == "completed" and tgt.teacher_pay_rate is None and tgt.teacher_id:
            tgt.teacher_pay_rate = teacher_rate_map.get(tgt.teacher_id)

        tgt.updated_at = now
        affected_ids.append(tgt.id)

    if "status" in changes:
        affected_pairs = {
            (tgt.class_id, tgt.date.strftime("%Y-%m"))
            for tgt in targets
            if tgt.class_id and tgt.date
        }
        _sync_tuition_for_affected_class_periods(db, affected_pairs)

    db.commit()

    for tid in affected_ids:
        sync_action = "cancel" if changes.get("status") == "cancelled" else "update"
        background_tasks.add_task(run_sync_task, tid, sync_action, current_user.id)

    return {"ok": True, "updated": len(affected_ids)}

@router.post("/bulk-delete", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_delete_lessons(
    ids: List[int],
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách buổi học cần xóa không được để trống")
    active_lessons = db.query(Lesson).filter(
        Lesson.id.in_(unique_ids),
        Lesson.deleted_at.is_(None),
    ).all()
    active_ids = {l.id for l in active_lessons}
    missing_ids = [lesson_id for lesson_id in unique_ids if lesson_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy buổi học đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    active_makeup = db.query(Lesson.id).filter(
        Lesson.makeup_for_lesson_id.in_(unique_ids),
        Lesson.deleted_at.is_(None)
    ).first()
    if active_makeup:
        raise HTTPException(
            status_code=400,
            detail="Không thể xóa buổi học này vì đang có buổi học bù liên kết. Vui lòng xử lý buổi học bù trước."
        )

    protected_set = _get_protected_lesson_ids(db, active_lessons)
    protected_ids = [l.id for l in active_lessons if l.id in protected_set]
    if protected_ids:
        protected_labels = ", ".join(f"#{lid}" for lid in protected_ids)
        raise HTTPException(
            status_code=400,
            detail=f"Không thể xóa hàng loạt buổi học đã được bảo vệ (đã hoàn thành/điểm danh/giao bài/chốt lương): {protected_labels}.",
        )

    now = utc_now()
    affected_pairs = {
        (lesson.class_id, lesson.date.strftime("%Y-%m"))
        for lesson in active_lessons
        if lesson.class_id and lesson.date
    }
    db.query(Lesson).filter(Lesson.id.in_(unique_ids), Lesson.deleted_at.is_(None)).update(
        {"deleted_at": now, "updated_at": now},
        synchronize_session=False,
    )
    _sync_tuition_for_affected_class_periods(db, affected_pairs)
    db.commit()
    for lid in unique_ids:
        background_tasks.add_task(run_sync_task, lid, "delete", current_user.id)
    return {"ok": True, "count": len(unique_ids)}


@router.post(
    "/swap",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def swap_lessons(
    data: LessonSwapRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if data.lesson_a_id == data.lesson_b_id:
        raise HTTPException(status_code=400, detail="Không thể hoán đổi cùng một buổi học.")

    lesson_a = db.query(Lesson).filter(Lesson.id == data.lesson_a_id, Lesson.deleted_at.is_(None)).first()
    lesson_b = db.query(Lesson).filter(Lesson.id == data.lesson_b_id, Lesson.deleted_at.is_(None)).first()
    if not lesson_a or not lesson_b:
        raise HTTPException(status_code=404, detail="Không tìm thấy buổi học để hoán đổi.")

    def _collect_targets(anchor: Lesson) -> list[Lesson]:
        if data.scope == "single" or not anchor.series_id:
            if anchor.status == "completed" or _is_lesson_protected(anchor, db):
                return []
            return [anchor]

        q = db.query(Lesson).filter(
            Lesson.series_id == anchor.series_id,
            Lesson.deleted_at.is_(None),
        )
        if data.scope == "following":
            q = q.filter(Lesson.date >= anchor.date)
        series_lessons = q.order_by(Lesson.date.asc(), Lesson.start_time.asc()).all()
        protected_ids = _get_protected_lesson_ids(db, series_lessons)
        return [
            item
            for item in series_lessons
            if item.status != "completed" and item.id not in protected_ids
        ]

    targets_a = _collect_targets(lesson_a)
    targets_b = _collect_targets(lesson_b)
    if not targets_a or not targets_b:
        raise HTTPException(
            status_code=400,
            detail="Không thể hoán đổi ca học đã hoàn thành hoặc đã điểm danh.",
        )

    date_delta = lesson_b.date - lesson_a.date
    a_start, a_end = lesson_a.start_time, lesson_a.end_time
    b_start, b_end = lesson_b.start_time, lesson_b.end_time
    now = utc_now()
    affected_pairs: set[tuple[int, str]] = set()

    for la in targets_a:
        if la.class_id and la.date:
            affected_pairs.add((la.class_id, la.date.strftime("%Y-%m")))
        la.date = la.date + date_delta
        la.start_time = b_start
        la.end_time = b_end
        la.updated_at = now
        if la.class_id and la.date:
            affected_pairs.add((la.class_id, la.date.strftime("%Y-%m")))

    for lb in targets_b:
        if lb.class_id and lb.date:
            affected_pairs.add((lb.class_id, lb.date.strftime("%Y-%m")))
        lb.date = lb.date - date_delta
        lb.start_time = a_start
        lb.end_time = a_end
        lb.updated_at = now
        if lb.class_id and lb.date:
            affected_pairs.add((lb.class_id, lb.date.strftime("%Y-%m")))

    _sync_tuition_for_affected_class_periods(db, affected_pairs)
    record_audit_event(
        db=db,
        user=current_user,
        action="lesson.swap",
        entity_type="lesson",
        entity_id=lesson_a.id,
        summary=f"Hoán đổi lịch học #{lesson_a.id} ↔ #{lesson_b.id} ({data.scope}, {len(targets_a) + len(targets_b)} buổi)",
        metadata={
            "lesson_a_id": lesson_a.id,
            "lesson_b_id": lesson_b.id,
            "scope": data.scope,
            "swapped_count": len(targets_a) + len(targets_b),
        },
    )
    db.commit()
    db.refresh(lesson_a)
    db.refresh(lesson_b)
    return {
        "swapped_count": len(targets_a) + len(targets_b),
        "scope": data.scope,
        "lesson_a": _build_lesson_response(lesson_a, db),
        "lesson_b": _build_lesson_response(lesson_b, db),
    }


@router.post(
    "/cancel-day",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def cancel_lessons_for_day(
    data: LessonCancelDayRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Cancel all non-protected scheduled lessons on a holiday/off day, returning undo snapshots."""
    candidates = (
        db.query(Lesson)
        .join(Class_, Class_.id == Lesson.class_id)
        .filter(
            Lesson.date == data.date,
            Lesson.deleted_at.is_(None),
            Class_.deleted_at.is_(None),
            Lesson.status == "scheduled",
        )
        .order_by(Lesson.start_time.asc(), Lesson.id.asc())
        .all()
    )
    if not candidates:
        raise HTTPException(status_code=400, detail="Không có buổi học dự kiến nào trong ngày đã chọn.")

    protected_ids = _get_protected_lesson_ids(db, candidates)
    eligible = [item for item in candidates if item.id not in protected_ids]
    skipped_protected_count = len(candidates) - len(eligible)
    if not eligible:
        raise HTTPException(
            status_code=400,
            detail="Tất cả buổi học trong ngày đã được điểm danh/hoàn thành hoặc được bảo vệ nên không thể hủy.",
        )

    reason_text = (data.reason or "").strip()
    note_suffix = f"[Nghỉ lễ] {reason_text}" if reason_text else "[Nghỉ lễ]"
    now = utc_now()
    undo_snapshots: list[dict] = []
    affected_pairs: set[tuple[int, str]] = set()
    cancelled_ids: list[int] = []

    for item in eligible:
        undo_snapshots.append({
            "lesson_id": item.id,
            "previous_status": item.status,
            "previous_notes": item.notes,
        })
        item.status = "cancelled"
        item.notes = f"{item.notes} · {note_suffix}".strip(" ·") if item.notes else note_suffix
        item.updated_at = now
        cancelled_ids.append(item.id)
        if item.class_id and item.date:
            affected_pairs.add((item.class_id, item.date.strftime("%Y-%m")))

    _sync_tuition_for_affected_class_periods(db, affected_pairs)
    record_audit_event(
        db=db,
        user=current_user,
        action="lesson.cancel_day",
        entity_type="lesson",
        summary=f"Nghỉ lễ/Hủy ngày {data.date.isoformat()}: {len(eligible)} buổi"
        + (f" ({reason_text})" if reason_text else ""),
        metadata={
            "date": data.date.isoformat(),
            "reason": reason_text or None,
            "cancelled_count": len(eligible),
            "skipped_protected_count": skipped_protected_count,
        },
    )
    db.commit()

    for lid in cancelled_ids:
        background_tasks.add_task(run_sync_task, lid, "cancel", current_user.id)

    return {
        "date": data.date.isoformat(),
        "cancelled_count": len(eligible),
        "skipped_protected_count": skipped_protected_count,
        "undo_snapshots": undo_snapshots,
    }


@router.post(
    "/cancel-day/undo",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def undo_cancel_lessons_for_day(
    data: LessonCancelDayUndoRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Restore status and notes for lessons cancelled via POST /lessons/cancel-day."""
    snap_by_id = {snap.lesson_id: snap for snap in data.snapshots}
    lessons = (
        db.query(Lesson)
        .filter(Lesson.id.in_(list(snap_by_id.keys())), Lesson.deleted_at.is_(None))
        .all()
    )
    now = utc_now()
    affected_pairs: set[tuple[int, str]] = set()
    restored_ids: list[int] = []

    for lesson in lessons:
        snap = snap_by_id.get(lesson.id)
        if not snap:
            continue
        lesson.status = snap.previous_status
        lesson.notes = snap.previous_notes
        lesson.updated_at = now
        restored_ids.append(lesson.id)
        if lesson.class_id and lesson.date:
            affected_pairs.add((lesson.class_id, lesson.date.strftime("%Y-%m")))

    _sync_tuition_for_affected_class_periods(db, affected_pairs)
    record_audit_event(
        db=db,
        user=current_user,
        action="lesson.cancel_day_undo",
        entity_type="lesson",
        summary=f"Hoàn tác hủy ngày nghỉ lễ: {len(restored_ids)} buổi",
        metadata={"restored_count": len(restored_ids)},
    )
    db.commit()

    for lid in restored_ids:
        background_tasks.add_task(run_sync_task, lid, "update", current_user.id)

    return {"ok": True, "restored_count": len(restored_ids)}


def _evaluate_copy_week_plan(db: Session, data: LessonCopyWeekRequest) -> dict:
    """Compute source -> target week copy mapping and detect overlaps without mutating DB."""
    if data.source_week_start == data.target_week_start:
        raise HTTPException(status_code=400, detail="Tuần đích phải khác tuần nguồn.")

    source_end = data.source_week_start + timedelta(days=6)
    target_end = data.target_week_start + timedelta(days=6)
    delta = data.target_week_start - data.source_week_start

    src_q = (
        db.query(Lesson)
        .join(Class_, Class_.id == Lesson.class_id)
        .filter(
            Lesson.date >= data.source_week_start,
            Lesson.date <= source_end,
            Lesson.deleted_at.is_(None),
            Lesson.status.notin_(["cancelled", "rescheduled"]),
            Lesson.makeup_for_lesson_id.is_(None),
            Class_.deleted_at.is_(None),
            Class_.status == "active",
        )
    )
    if data.teacher_id is not None:
        src_q = src_q.filter(Lesson.teacher_id == data.teacher_id)
    if data.class_id is not None:
        src_q = src_q.filter(Lesson.class_id == data.class_id)

    source_lessons = src_q.order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()).all()
    if not source_lessons:
        return {
            "source_count": 0,
            "will_create_count": 0,
            "conflict_count": 0,
            "items": [],
            "source_lessons": [],
            "roster_by_lesson": {},
            "delta": delta,
        }

    src_ids = [item.id for item in source_lessons]
    roster_by_lesson: dict[int, list[int]] = {}
    for lid, sid in (
        db.query(LessonStudent.lesson_id, LessonStudent.student_id)
        .filter(LessonStudent.lesson_id.in_(src_ids), LessonStudent.deleted_at.is_(None))
        .all()
    ):
        roster_by_lesson.setdefault(lid, []).append(sid)

    existing_target_lessons = (
        db.query(Lesson)
        .filter(
            Lesson.date >= target_end - timedelta(days=6),
            Lesson.date <= target_end,
            Lesson.deleted_at.is_(None),
            Lesson.status.notin_(["cancelled", "rescheduled"]),
        )
        .all()
    )
    target_by_date: dict[date, list[Lesson]] = {}
    for row in existing_target_lessons:
        target_by_date.setdefault(row.date, []).append(row)

    all_class_ids = {item.class_id for item in source_lessons if item.class_id} | {
        row.class_id for row in existing_target_lessons if row.class_id
    }
    all_teacher_ids = {item.teacher_id for item in source_lessons if item.teacher_id} | {
        row.teacher_id for row in existing_target_lessons if row.teacher_id
    }
    classes_map = (
        {c.id: c.name for c in db.query(Class_).filter(Class_.id.in_(all_class_ids)).all()}
        if all_class_ids
        else {}
    )
    teachers_map = (
        {t.id: t.full_name for t in db.query(Teacher).filter(Teacher.id.in_(all_teacher_ids)).all()}
        if all_teacher_ids
        else {}
    )

    items: list[dict] = []
    will_create_count = 0
    conflict_count = 0

    for src in source_lessons:
        target_date = src.date + delta
        src_loc = (src.location or "").strip().casefold()
        is_src_online = (src.mode or "offline") == "online"
        conflict_reasons: list[str] = []

        for existing in target_by_date.get(target_date, []):
            if not (existing.start_time < src.end_time and existing.end_time > src.start_time):
                continue
            reasons_for_pair: list[str] = []
            if src.class_id and existing.class_id == src.class_id:
                reasons_for_pair.append("trùng lớp")
            if src.teacher_id and existing.teacher_id == src.teacher_id:
                reasons_for_pair.append("trùng GV")
            if (
                not is_src_online
                and (existing.mode or "offline") != "online"
                and src_loc
                and (existing.location or "").strip().casefold() == src_loc
            ):
                reasons_for_pair.append("trùng phòng")
            if reasons_for_pair:
                other_cls = classes_map.get(existing.class_id, f"#{existing.class_id}")
                conflict_reasons.append(
                    f"{', '.join(reasons_for_pair)} ({other_cls} {existing.start_time.strftime('%H:%M')}–{existing.end_time.strftime('%H:%M')})"
                )

        has_conflict = len(conflict_reasons) > 0
        if has_conflict:
            conflict_count += 1
        if not has_conflict or not data.skip_conflicts:
            will_create_count += 1

        items.append({
            "source_lesson_id": src.id,
            "source_date": src.date.isoformat(),
            "target_date": target_date.isoformat(),
            "start_time": src.start_time.strftime("%H:%M"),
            "end_time": src.end_time.strftime("%H:%M"),
            "class_id": src.class_id,
            "class_name": classes_map.get(src.class_id, f"Lớp #{src.class_id}"),
            "teacher_id": src.teacher_id,
            "teacher_name": teachers_map.get(src.teacher_id) if src.teacher_id else "Chưa phân công GV",
            "location": src.location,
            "mode": src.mode or "offline",
            "has_conflict": has_conflict,
            "conflict_message": "; ".join(conflict_reasons) if conflict_reasons else None,
        })

    return {
        "source_count": len(source_lessons),
        "will_create_count": will_create_count,
        "conflict_count": conflict_count,
        "items": items,
        "source_lessons": source_lessons,
        "roster_by_lesson": roster_by_lesson,
        "delta": delta,
    }


@router.post(
    "/copy-week/preview",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def preview_copy_week(
    data: LessonCopyWeekRequest,
    db: Session = Depends(get_db),
):
    plan = _evaluate_copy_week_plan(db, data)
    return {
        "source_count": plan["source_count"],
        "will_create_count": plan["will_create_count"],
        "conflict_count": plan["conflict_count"],
        "items": plan["items"],
    }


@router.post(
    "/copy-week",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def execute_copy_week(
    data: LessonCopyWeekRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    plan = _evaluate_copy_week_plan(db, data)
    if plan["source_count"] == 0:
        raise HTTPException(status_code=400, detail="Tuần nguồn không có buổi học hợp lệ để sao chép.")

    delta: timedelta = plan["delta"]
    roster_by_lesson: dict[int, list[int]] = plan["roster_by_lesson"]
    src_by_id = {item.id: item for item in plan["source_lessons"]}

    created_lessons: list[Lesson] = []
    skipped_conflict_count = 0
    affected_pairs: set[tuple[int, str]] = set()

    for entry in plan["items"]:
        if entry["has_conflict"] and data.skip_conflicts:
            skipped_conflict_count += 1
            continue
        src = src_by_id[entry["source_lesson_id"]]
        target_date = src.date + delta
        new_lesson = Lesson(
            class_id=src.class_id,
            subject_id=src.subject_id,
            teacher_id=src.teacher_id,
            date=target_date,
            start_time=src.start_time,
            end_time=src.end_time,
            periods=src.periods,
            mode=src.mode or "offline",
            location=src.location,
            online_link=src.online_link,
            status="scheduled",
            notes=src.notes,
            homework_assigned=False,
            homework_notes=None,
            series_id=None,
            lesson_series_id=None,
            makeup_for_lesson_id=None,
        )
        db.add(new_lesson)
        created_lessons.append((new_lesson, roster_by_lesson.get(src.id, [])))
        if src.class_id:
            affected_pairs.add((src.class_id, target_date.strftime("%Y-%m")))

    if not created_lessons:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Tất cả buổi học đều bị trùng lịch ở tuần đích nên không tạo buổi mới nào.",
        )

    db.flush()
    created_ids: list[int] = []
    for new_lesson, student_ids in created_lessons:
        if student_ids:
            _save_lesson_students(new_lesson.id, student_ids, new_lesson.class_id, db)
        created_ids.append(new_lesson.id)

    _sync_tuition_for_affected_class_periods(db, affected_pairs)
    record_audit_event(
        db=db,
        user=current_user,
        action="lesson.copy_week",
        entity_type="lesson",
        summary=(
            f"Sao chép lịch tuần {data.source_week_start.isoformat()} → {data.target_week_start.isoformat()}: "
            f"tạo {len(created_ids)} buổi, bỏ qua {skipped_conflict_count} buổi trùng"
        ),
        metadata={
            "source_week_start": data.source_week_start.isoformat(),
            "target_week_start": data.target_week_start.isoformat(),
            "created_count": len(created_ids),
            "skipped_conflict_count": skipped_conflict_count,
            "skip_conflicts": data.skip_conflicts,
        },
    )
    db.commit()

    for lid in created_ids:
        background_tasks.add_task(run_sync_task, lid, "create", current_user.id)

    return {
        "created_count": len(created_ids),
        "skipped_conflict_count": skipped_conflict_count,
        "created_ids": created_ids,
    }
