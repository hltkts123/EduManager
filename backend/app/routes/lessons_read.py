from fastapi import APIRouter

from .lessons_shared import *  # noqa: F401,F403
from .lessons_shared import (
    _analyze_scope_impact,
    _build_lesson_response,
    _chunked,
    _compute_recurring_dates,
    _get_class_schedule_defaults,
    _get_effective_attendance_counts,
    _get_effective_present_counts,
    _get_lesson_series_record,
    _get_lesson_student_ids,
    _get_teacher_pay_rate,
    _is_lesson_protected,
    _save_lesson_students,
    is_lesson_roster_protected,
)
from ..services.access_scope import is_parent, require_student_link

router = APIRouter(prefix="/lessons", tags=["lessons"])


@router.post("/preview-recurring", response_model=LessonRecurringPreviewResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def preview_recurring_lessons(
    data: LessonRecurringPreviewRequest,
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem thời khóa biểu.")
    end_date = data.end_date or data.repeat_until
    end_count = data.end_count or data.repeat_count
    dates = _compute_recurring_dates(
        start_date=data.date,
        recurrence_type=data.recurrence_type,
        repeat_interval=data.repeat_interval,
        repeat_days=data.repeat_days,
        end_type=data.end_type,
        end_date=end_date,
        end_count=end_count
    )

    items = []
    time_str = f"{data.start_time.strftime('%H:%M')} - {data.end_time.strftime('%H:%M')}"
    for idx, d in enumerate(dates):
        items.append(LessonRecurringPreviewItem(
            occurrence_index=idx + 1,
            date=d.strftime("%d/%m/%Y"),
            weekday_name=WEEKDAY_NAMES_VI[d.weekday()],
            time_str=time_str
        ))

    return LessonRecurringPreviewResponse(
        total_occurrences=len(items),
        total_count=len(items),
        occurrences=items,
        preview_dates=[f"{item.weekday_name}, {item.date} ({item.time_str})" for item in items]
    )

@router.get("", response_model=List[LessonResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=List[LessonResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_lessons(
    date: Optional[date] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    class_id: Optional[int] = None,
    teacher_id: Optional[int] = None,
    student_id: Optional[int] = None,
    skip: int = Query(default=0, ge=0),
    limit: Optional[int] = Query(default=None, ge=1, le=5000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem thời khóa biểu.")

    parent_linked_student_id: Optional[int] = None
    if is_parent(current_user):
        parent_linked_student_id = require_student_link(current_user)
        if student_id is not None and student_id != parent_linked_student_id:
            raise HTTPException(
                status_code=403,
                detail="Phụ huynh chỉ được xem lịch học của học sinh được liên kết.",
            )
        student_id = parent_linked_student_id
    query = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None)
    )

    from sqlalchemy.orm import aliased
    OrigLesson = aliased(Lesson)
    query = query.filter(
        sa.or_(
            Lesson.makeup_for_lesson_id.is_(None),
            Lesson.makeup_for_lesson_id.in_(
                db.query(OrigLesson.id).filter(OrigLesson.deleted_at.is_(None))
            )
        )
    )

    if date:
        query = query.filter(Lesson.date == date)
    if start_date:
        query = query.filter(Lesson.date >= start_date)
    if end_date:
        query = query.filter(Lesson.date <= end_date)
    if class_id:
        query = query.filter(Lesson.class_id == class_id)
    if teacher_id:
        query = query.filter(Lesson.teacher_id == teacher_id)
    if student_id:
        # Optional server-side filter (e.g. a future student/parent portal):
        # a lesson belongs to the student when they are directly assigned via
        # LessonStudent, or when they are actively enrolled in the lesson's
        # class. Makeup lessons stay exclusive to their assigned students.
        student_class_ids = [
            r[0] for r in db.query(StudentClass.class_id).filter(
                StudentClass.student_id == student_id,
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None),
            ).all()
        ]
        query = query.filter(
            sa.or_(
                Lesson.id.in_(
                    db.query(LessonStudent.lesson_id).filter(
                        LessonStudent.student_id == student_id,
                        LessonStudent.deleted_at.is_(None),
                    )
                ),
                sa.and_(
                    Lesson.class_id.in_(student_class_ids),
                    Lesson.makeup_for_lesson_id.is_(None),
                ),
            )
        )

    query = teacher_lesson_filter(query, db, current_user)

    ordered_query = query.order_by(Lesson.date, Lesson.start_time, Lesson.id.asc())
    if skip:
        ordered_query = ordered_query.offset(skip)
    if limit is not None:
        ordered_query = ordered_query.limit(limit)
    lessons = ordered_query.all()
    
    # Preload student IDs for efficiency (excluding soft-deleted students, chunked for SQLite)
    lesson_ids = [l.id for l in lessons]
    ls_map: dict[int, list[int]] = {}
    if lesson_ids:
        for chunk in _chunked(lesson_ids):
            ls_rows = db.query(LessonStudent.lesson_id, LessonStudent.student_id).join(
                Student, Student.id == LessonStudent.student_id
            ).filter(
                LessonStudent.lesson_id.in_(chunk),
                LessonStudent.deleted_at.is_(None),
                Student.deleted_at.is_(None)
            ).all()
            for lid, sid in ls_rows:
                if lid not in ls_map:
                    ls_map[lid] = []
                if sid not in ls_map[lid]:
                    ls_map[lid].append(sid)

    # Preload attendance counts for efficiency (chunked for SQLite)
    att_counts: dict[int, int] = {}
    present_counts: dict[int, int] = {}
    if lesson_ids:
        for chunk in _chunked(lesson_ids):
            att_rows = db.query(
                Attendance.lesson_id,
                func.count(Attendance.id),
                func.sum(case((Attendance.status.in_(["present", "late"]), 1), else_=0)),
            ).filter(
                Attendance.lesson_id.in_(chunk),
                Attendance.deleted_at.is_(None)
            ).group_by(Attendance.lesson_id).all()
            for lid, count, present_cnt in att_rows:
                att_counts[lid] = count
                present_counts[lid] = int(present_cnt or 0)
    att_counts = _get_effective_attendance_counts(db, lesson_ids, att_counts)
    present_counts = _get_effective_present_counts(db, lesson_ids, present_counts)

    # Preload classes, teachers, and subjects
    class_ids = list(set([l.class_id for l in lessons if l.class_id]))
    classes_map = {}
    if class_ids:
        c_rows = db.query(Class_.id, Class_.name, Class_.code).filter(
            Class_.id.in_(class_ids),
            Class_.deleted_at.is_(None)
        ).all()
        for cid, cname, ccode in c_rows:
            classes_map[cid] = {"name": cname, "code": ccode}

    schedule_defaults_map: dict[int, tuple[Optional[int], Optional[int]]] = {
        cid: (None, None) for cid in class_ids
    }
    if class_ids:
        default_subject_by_class: dict[int, int] = {}
        for cid, sid in db.query(ClassSubject.class_id, Subject.id).join(
            Subject, ClassSubject.subject_id == Subject.id
        ).filter(
            ClassSubject.class_id.in_(class_ids),
            Subject.deleted_at.is_(None),
        ).order_by(ClassSubject.id.asc()).all():
            default_subject_by_class.setdefault(cid, sid)

        default_teacher_by_class: dict[int, int] = {}
        for cid, tid in db.query(ClassTeacher.class_id, Teacher.id).join(
            Teacher, ClassTeacher.teacher_id == Teacher.id
        ).filter(
            ClassTeacher.class_id.in_(class_ids),
            Teacher.deleted_at.is_(None),
        ).order_by(ClassTeacher.id.asc()).all():
            default_teacher_by_class.setdefault(cid, tid)

        for cid in class_ids:
            schedule_defaults_map[cid] = (
                default_subject_by_class.get(cid),
                default_teacher_by_class.get(cid),
            )

    # Batch preload LessonSeries records to avoid N+1 per-lesson queries
    series_pk_by_lesson_id: dict[int, int] = {}
    missing_series_uuids: set[str] = set()
    for l in lessons:
        if not l.series_id:
            continue
        if l.lesson_series_id is not None:
            series_pk_by_lesson_id[l.id] = l.lesson_series_id
        else:
            missing_series_uuids.add(l.series_id)

    fallback_pk_by_uuid: dict[str, int] = {}
    if missing_series_uuids:
        for s_uuid, s_pk in db.query(Lesson.series_id, Lesson.lesson_series_id).filter(
            Lesson.series_id.in_(missing_series_uuids),
            Lesson.deleted_at.is_(None),
            Lesson.lesson_series_id.isnot(None),
        ).order_by(Lesson.date.asc()).all():
            fallback_pk_by_uuid.setdefault(s_uuid, s_pk)
        for l in lessons:
            if l.series_id and l.id not in series_pk_by_lesson_id and l.series_id in fallback_pk_by_uuid:
                series_pk_by_lesson_id[l.id] = fallback_pk_by_uuid[l.series_id]

    all_series_pks = set(series_pk_by_lesson_id.values())
    series_records_by_pk: dict[int, LessonSeries] = {
        rec.id: rec
        for rec in db.query(LessonSeries).filter(LessonSeries.id.in_(all_series_pks)).all()
    } if all_series_pks else {}

    teacher_ids = list(set([
        (schedule_defaults_map.get(l.class_id, (None, l.teacher_id))[1] or l.teacher_id)
        for l in lessons
        if (schedule_defaults_map.get(l.class_id, (None, l.teacher_id))[1] or l.teacher_id)
    ]))
    teachers_map = {}
    if teacher_ids:
        t_rows = db.query(Teacher.id, Teacher.full_name).filter(
            Teacher.id.in_(teacher_ids),
            Teacher.deleted_at.is_(None)
        ).all()
        for tid, tname in t_rows:
            teachers_map[tid] = tname

    subject_ids = list(set([
        (schedule_defaults_map.get(l.class_id, (l.subject_id, None))[0] or l.subject_id)
        for l in lessons
        if (schedule_defaults_map.get(l.class_id, (l.subject_id, None))[0] or l.subject_id)
    ]))
    subjects_map = {}
    if subject_ids:
        s_rows = db.query(Subject.id, Subject.name).filter(
            Subject.id.in_(subject_ids),
            Subject.deleted_at.is_(None)
        ).all()
        for sid, sname in s_rows:
            subjects_map[sid] = sname

    results = []
    for l in lessons:
        sids = ls_map.get(l.id) or []
        if parent_linked_student_id is not None:
            sids = [sid for sid in sids if sid == parent_linked_student_id]
        resp = _build_lesson_response(
            l,
            db,
            sids=sids,
            att_count=att_counts.get(l.id, 0),
            present_count=present_counts.get(l.id, 0),
            class_info=classes_map.get(l.class_id),
            teacher_name=teachers_map.get(
                schedule_defaults_map.get(l.class_id, (None, l.teacher_id))[1] or l.teacher_id
            ),
            subject_name=subjects_map.get(
                schedule_defaults_map.get(l.class_id, (l.subject_id, None))[0] or l.subject_id
            ),
            schedule_defaults=schedule_defaults_map.get(l.class_id),
            series_record=series_records_by_pk.get(series_pk_by_lesson_id.get(l.id)),
            series_preloaded=True,
        )
        results.append(resp)

    return results

@router.get("/conflicts", dependencies=[Depends(role_checker(["admin", "staff", "teacher"])), Depends(permission_checker("VIEW_ACADEMIC"))])
def check_conflicts(
    date: Optional[date] = None,
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
    teacher_id: Optional[int] = None,
    class_id: Optional[int] = None,
    location: Optional[str] = None,
    student_ids: Optional[List[int]] = Query(default=None),
    exclude_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Advisory conflict scan for a proposed lesson.

    Overlapping lessons remain valid data because the timetable supports
    parallel groups and split rooms.  This endpoint therefore reports every
    collision by resource (teacher, class, or room) and never blocks a save.
    """
    criteria = {
        "date": date.isoformat() if date else None,
        "start_time": start_time,
        "end_time": end_time,
        "teacher_id": teacher_id,
        "class_id": class_id,
        "location": location,
        "student_ids": student_ids or [],
        "exclude_id": exclude_id,
    }
    if not date or not start_time or not end_time:
        return {"conflicts": [], "total": 0, "criteria": criteria, "message": "Cần ngày và khung giờ để kiểm tra trùng lịch."}
    try:
        proposed_start = time.fromisoformat(start_time.strip())
        proposed_end = time.fromisoformat(end_time.strip())
    except (AttributeError, ValueError):
        raise HTTPException(status_code=400, detail="Khung giờ không hợp lệ. Dùng định dạng HH:MM.")
    if proposed_end <= proposed_start:
        raise HTTPException(status_code=400, detail="Giờ kết thúc phải sau giờ bắt đầu.")
    proposed_student_ids = {student_id for student_id in (student_ids or []) if student_id > 0}
    if teacher_id is None and class_id is None and not (location and location.strip()) and not proposed_student_ids:
        return {"conflicts": [], "total": 0, "criteria": criteria, "message": "Chưa có giáo viên, lớp, phòng hoặc học sinh để đối chiếu."}

    candidates = db.query(Lesson).filter(
        Lesson.date == date,
        Lesson.deleted_at.is_(None),
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.start_time < proposed_end,
        Lesson.end_time > proposed_start,
    )
    if exclude_id is not None:
        candidates = candidates.filter(Lesson.id != exclude_id)
    candidates = teacher_lesson_filter(candidates, db, current_user)
    rows = candidates.order_by(Lesson.start_time.asc(), Lesson.id.asc()).all()
    roster_by_lesson: dict[int, set[int]] = {}
    if proposed_student_ids and rows:
        roster_rows = db.query(LessonStudent.lesson_id, LessonStudent.student_id).filter(
            LessonStudent.lesson_id.in_([row.id for row in rows]),
            LessonStudent.student_id.in_(proposed_student_ids),
            LessonStudent.deleted_at.is_(None),
        ).all()
        for lesson_id, student_id in roster_rows:
            roster_by_lesson.setdefault(lesson_id, set()).add(student_id)
    class_ids = {row.class_id for row in rows}
    teacher_ids = {row.teacher_id for row in rows if row.teacher_id is not None}
    classes = {item.id: item for item in db.query(Class_).filter(Class_.id.in_(class_ids)).all()} if class_ids else {}
    teachers = {item.id: item for item in db.query(Teacher).filter(Teacher.id.in_(teacher_ids)).all()} if teacher_ids else {}
    normalized_location = (location or "").strip().casefold()
    conflicts = []
    for row in rows:
        conflict_types = []
        if class_id is not None and row.class_id == class_id:
            conflict_types.append("class")
        if teacher_id is not None and row.teacher_id == teacher_id:
            conflict_types.append("teacher")
        if normalized_location and row.location and row.location.strip().casefold() == normalized_location:
            conflict_types.append("location")
        if roster_by_lesson.get(row.id):
            conflict_types.append("student")
        if not conflict_types:
            continue
        cls = classes.get(row.class_id)
        teacher = teachers.get(row.teacher_id)
        conflicts.append({
            "lesson_id": row.id,
            "date": row.date.isoformat(),
            "start_time": row.start_time.strftime("%H:%M"),
            "end_time": row.end_time.strftime("%H:%M"),
            "class_id": row.class_id,
            "class_name": cls.name if cls else None,
            "teacher_id": row.teacher_id,
            "teacher_name": teacher.full_name if teacher else None,
            "location": row.location,
            "status": row.status,
            "conflict_types": conflict_types,
            "message": f"Trùng {', '.join({'class': 'lớp', 'teacher': 'giáo viên', 'location': 'phòng', 'student': 'học sinh'}[item] for item in conflict_types)} với ca #{row.id}.",
        })
    return {"conflicts": conflicts, "total": len(conflicts), "criteria": criteria}

@router.post("/{id}/preview-scope", response_model=LessonScopePreviewResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def preview_lesson_scope(
    id: int,
    req: LessonScopePreviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem thời khóa biểu.")
    lesson = db.query(Lesson).filter(Lesson.id == id, Lesson.deleted_at.is_(None)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")
    ensure_teacher_lesson_access(db, current_user, lesson)
    impact = _analyze_scope_impact(
        lesson_id=id,
        scope=req.update_scope,
        repeat_days=req.repeat_days,
        db=db,
        start_time=req.start_time,
        end_time=req.end_time,
        teacher_id=req.teacher_id,
        class_id=req.class_id,
        update_date=req.date,
        recurrence_type=req.recurrence_type,
        repeat_interval=req.repeat_interval,
        recurrence_end_type=req.end_type,
        recurrence_end_date=req.repeat_until or req.recurrence_end_date,
        recurrence_end_count=req.end_count or req.repeat_count,
    )
    return LessonScopePreviewResponse(
        scope=impact["scope"],
        total_existing=impact["total_existing"],
        kept_count=len(impact["kept"]),
        added_count=len(impact["added_dates"]),
        removed_count=len(impact["removed"]),
        detached_count=len(impact["detached"]),
        has_conflicts=len(impact["conflicts"]) > 0,
        conflict_messages=impact["conflicts"]
    )

@router.get("/{id}/students", response_model=List[StudentResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_lesson_students(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem thời khóa biểu.")
    lesson = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.id == id,
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None)
    ).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")
    ensure_teacher_lesson_access(db, current_user, lesson)
    if lesson.makeup_for_lesson_id is not None:
        orig = db.query(Lesson).filter(Lesson.id == lesson.makeup_for_lesson_id, Lesson.deleted_at.is_(None)).first()
        if not orig:
            raise HTTPException(status_code=404, detail="Không tìm thấy ca học")

    sids = _get_lesson_student_ids(lesson, db)
    if is_parent(current_user):
        linked_student_id = require_student_link(current_user)
        sids = [sid for sid in sids if sid == linked_student_id]
    if not sids:
        return []

    students = db.query(Student).filter(
        Student.id.in_(sids),
        Student.deleted_at.is_(None)
    ).order_by(Student.code).all()

    return students

@router.get("/{id}", response_model=LessonResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_lesson(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="Kế toán không được xem thời khóa biểu.")
    lesson = db.query(Lesson).join(Class_, Class_.id == Lesson.class_id).filter(
        Lesson.id == id,
        Lesson.deleted_at.is_(None),
        Class_.deleted_at.is_(None)
    ).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca học")
    ensure_teacher_lesson_access(db, current_user, lesson)
    if lesson.makeup_for_lesson_id is not None:
        orig = db.query(Lesson).filter(Lesson.id == lesson.makeup_for_lesson_id, Lesson.deleted_at.is_(None)).first()
        if not orig:
            raise HTTPException(status_code=404, detail="Không tìm thấy ca học")

    redacted_sids = None
    if is_parent(current_user):
        linked_student_id = require_student_link(current_user)
        redacted_sids = [sid for sid in _get_lesson_student_ids(lesson, db) if sid == linked_student_id]
    return _build_lesson_response(lesson, db, sids=redacted_sids)
