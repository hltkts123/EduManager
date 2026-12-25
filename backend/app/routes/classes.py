from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from typing import List, Optional
from ..database import get_db
from ..models.class_ import Class_, ClassGrade, ClassSubject, ClassTeacher
from ..schemas.class_ import (
    ClassAddStudentRequest,
    ClassCloneRequest,
    ClassCreate,
    ClassResponse,
    ClassSummaryResponse,
    ClassUpdate,
)
from ..schemas.student import StudentResponse
from ..schemas.attendance import AttendanceStats
from ..schemas.common import PaginatedResponse
from ..utils.code_generator import allocate_unique_code, gen_class_code
from ..utils.search import parse_csv_ints, parse_csv_values, vn_ilike
from datetime import datetime
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.audit import record_audit_event
from sqlalchemy.exc import IntegrityError
from ..middleware.auth import role_checker
from ..utils.time import utc_now, vn_today
from ..services.access_scope import (
    class_scope_filter,
    ensure_include_deleted_access,
    ensure_teacher_class_access,
    is_parent,
    require_student_link,
    teacher_lesson_filter,
)
from ..services.attendance_stats import get_attendance_stats as build_attendance_stats
from ..services.permissions import permission_checker

router = APIRouter(prefix="/classes", tags=["classes"])


def find_active_class_with_name(db: Session, name: str, exclude_id: Optional[int] = None):
    """Find an active class with the same name, ignoring surrounding spaces/case."""
    query = db.query(Class_).filter(
        Class_.deleted_at.is_(None),
        func.lower(func.trim(Class_.name)) == name.strip().lower(),
    )
    if exclude_id is not None:
        query = query.filter(Class_.id != exclude_id)
    return query.first()


def count_active_class_students(db: Session, class_id: int) -> int:
    from ..models.student import Student, StudentClass

    return (
        db.query(StudentClass.student_id)
        .join(Student, Student.id == StudentClass.student_id)
        .filter(
            StudentClass.class_id == class_id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Student.deleted_at.is_(None),
        )
        .count()
    )


def enforce_class_capacity(
    cls: Class_,
    current_count: int,
    projected_count: int,
    force_over_capacity: bool = False,
) -> Optional[str]:
    """Soft-capacity guard: raise HTTP 409 CLASS_AT_CAPACITY unless force_over_capacity=True."""
    if cls.max_students is None or projected_count <= cls.max_students:
        return None
    warning_msg = (
        f'Lớp "{cls.name}" đã đạt sĩ số tối đa ({current_count}/{cls.max_students}; '
        f'sau thao tác: {projected_count}/{cls.max_students}).'
    )
    if not force_over_capacity:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "CLASS_AT_CAPACITY",
                "message": f"{warning_msg} Xác nhận để vẫn ghi danh vượt sĩ số?",
                "class_id": cls.id,
                "class_name": cls.name,
                "current_count": current_count,
                "max_students": cls.max_students,
                "projected_count": projected_count,
            },
        )
    return warning_msg


def _generate_clone_class_name(db: Session, source_name: str, requested_name: Optional[str] = None) -> str:
    if requested_name and requested_name.strip():
        candidate = requested_name.strip()
        if find_active_class_with_name(db, candidate):
            raise HTTPException(
                status_code=400,
                detail=f'Tên lớp học "{candidate}" đã tồn tại. Vui lòng chọn tên khác.',
            )
        return candidate
    base = f"{source_name.strip()} (Bản sao)"
    if not find_active_class_with_name(db, base):
        return base
    for idx in range(2, 100):
        candidate = f"{source_name.strip()} (Bản sao {idx})"
        if not find_active_class_with_name(db, candidate):
            return candidate
    raise HTTPException(status_code=409, detail="Không thể tự sinh tên bản sao lớp học duy nhất.")

def populate_class_relations(cls: Class_, db: Session):
    from ..models.student import StudentClass, Student
    from ..models.teacher import Teacher
    from ..models.subject import Subject

    cls.subject_ids = [
        cs.subject_id for cs in db.query(ClassSubject).join(
            Subject, Subject.id == ClassSubject.subject_id
        ).filter(
            ClassSubject.class_id == cls.id,
            Subject.deleted_at.is_(None)
        ).all()
    ]
    cls.teacher_ids = [
        ct.teacher_id for ct in db.query(ClassTeacher).join(
            Teacher, Teacher.id == ClassTeacher.teacher_id
        ).filter(
            ClassTeacher.class_id == cls.id,
            Teacher.deleted_at.is_(None)
        ).all()
    ]
    
    student_rows = db.query(StudentClass.student_id, Student.grade).join(
        Student, Student.id == StudentClass.student_id
    ).filter(
        StudentClass.class_id == cls.id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
        Student.deleted_at.is_(None),
    ).all()
    cls.student_ids = [row[0] for row in student_rows]
    cls.student_count = len(cls.student_ids)

    # Derive grades from assigned students (ignore nulls, deduplicate, sort ascending)
    cls.grades = sorted({row[1] for row in student_rows if row[1] is not None})

    return cls


def populate_classes_relations_batch(classes: List[Class_], db: Session) -> List[Class_]:
    """Batch-load subject_ids, teacher_ids, student_ids, student_count, and grades for a list of classes."""
    if not classes:
        return classes

    from ..models.student import StudentClass, Student
    from ..models.teacher import Teacher
    from ..models.subject import Subject

    class_ids = [c.id for c in classes]
    subject_map: dict[int, list[int]] = {cid: [] for cid in class_ids}
    teacher_map: dict[int, list[int]] = {cid: [] for cid in class_ids}
    student_map: dict[int, list[int]] = {cid: [] for cid in class_ids}
    grade_map: dict[int, set[int]] = {cid: set() for cid in class_ids}

    for cid, sid in db.query(ClassSubject.class_id, ClassSubject.subject_id).join(
        Subject, Subject.id == ClassSubject.subject_id
    ).filter(
        ClassSubject.class_id.in_(class_ids),
        Subject.deleted_at.is_(None),
    ).all():
        subject_map[cid].append(sid)

    for cid, tid in db.query(ClassTeacher.class_id, ClassTeacher.teacher_id).join(
        Teacher, Teacher.id == ClassTeacher.teacher_id
    ).filter(
        ClassTeacher.class_id.in_(class_ids),
        Teacher.deleted_at.is_(None),
    ).all():
        teacher_map[cid].append(tid)

    for cid, st_id, st_grade in db.query(
        StudentClass.class_id, StudentClass.student_id, Student.grade
    ).join(
        Student, Student.id == StudentClass.student_id
    ).filter(
        StudentClass.class_id.in_(class_ids),
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
        Student.deleted_at.is_(None),
    ).all():
        student_map[cid].append(st_id)
        if st_grade is not None:
            grade_map[cid].add(st_grade)

    for cls in classes:
        cls.subject_ids = subject_map.get(cls.id, [])
        cls.teacher_ids = teacher_map.get(cls.id, [])
        sids = student_map.get(cls.id, [])
        cls.student_ids = sids
        cls.student_count = len(sids)
        cls.grades = sorted(grade_map.get(cls.id, set()))

    return classes

@router.get("/summary", response_model=ClassSummaryResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_classes_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import Student, StudentClass

    base_q = class_scope_filter(db.query(Class_), db, current_user).filter(Class_.deleted_at.is_(None))
    class_rows = base_q.with_entities(Class_.id, Class_.status, Class_.max_students).all()
    if not class_rows:
        return ClassSummaryResponse()

    class_ids = [row[0] for row in class_rows]
    count_rows = (
        db.query(StudentClass.class_id, func.count(StudentClass.student_id))
        .join(Student, Student.id == StudentClass.student_id)
        .filter(
            StudentClass.class_id.in_(class_ids),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
            Student.deleted_at.is_(None),
        )
        .group_by(StudentClass.class_id)
        .all()
    )
    count_map = {cid: int(cnt) for cid, cnt in count_rows}

    active = paused = ended = archived = full_classes = total_enrollments = 0
    for cid, status_val, max_students in class_rows:
        st_count = count_map.get(cid, 0)
        total_enrollments += st_count
        if status_val == "active":
            active += 1
        elif status_val == "paused":
            paused += 1
        elif status_val == "ended":
            ended += 1
        elif status_val == "archived":
            archived += 1
        if max_students is not None and status_val == "active" and st_count >= max_students:
            full_classes += 1

    return ClassSummaryResponse(
        total=len(class_rows),
        active=active,
        paused=paused,
        ended=ended,
        archived=archived,
        full_classes=full_classes,
        total_active_enrollments=total_enrollments,
    )


@router.get("", response_model=PaginatedResponse[ClassResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=PaginatedResponse[ClassResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_classes(
    skip: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=10000),
    search: Optional[str] = None,
    status: Optional[str] = None,
    statuses: Optional[str] = None,
    mode: Optional[str] = None,
    modes: Optional[str] = None,
    teacher_ids: Optional[str] = None,
    subject_ids: Optional[str] = None,
    grades: Optional[str] = None,
    capacity_state: Optional[str] = None,
    sort_by: Optional[str] = None,
    sort_order: Optional[str] = "asc",
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import Student, StudentClass

    ensure_include_deleted_access(current_user, include_deleted)
    limit = min(limit, 1000)
    query = db.query(Class_)
    query = class_scope_filter(query, db, current_user)
    if not include_deleted:
        query = query.filter(Class_.deleted_at.is_(None))
    status_list = parse_csv_values(statuses)
    if status_list:
        query = query.filter(Class_.status.in_(status_list))
    elif status and status != "all":
        query = query.filter(Class_.status == status)
    mode_list = parse_csv_values(modes)
    if mode_list:
        query = query.filter(Class_.mode.in_(mode_list))
    elif mode and mode != "all":
        query = query.filter(Class_.mode == mode)

    teacher_id_list = parse_csv_ints(teacher_ids)
    if teacher_id_list:
        query = query.filter(
            Class_.id.in_(db.query(ClassTeacher.class_id).filter(ClassTeacher.teacher_id.in_(teacher_id_list)))
        )

    subject_id_list = parse_csv_ints(subject_ids)
    if subject_id_list:
        query = query.filter(
            Class_.id.in_(db.query(ClassSubject.class_id).filter(ClassSubject.subject_id.in_(subject_id_list)))
        )

    grade_list = parse_csv_ints(grades)
    if grade_list:
        grade_class_ids = (
            db.query(StudentClass.class_id)
            .join(Student, Student.id == StudentClass.student_id)
            .filter(
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None),
                Student.deleted_at.is_(None),
                Student.grade.in_(grade_list),
            )
        )
        query = query.filter(Class_.id.in_(grade_class_ids))

    if capacity_state in {"full", "available"}:
        active_counts_sq = (
            db.query(
                StudentClass.class_id.label("cid"),
                func.count(StudentClass.student_id).label("cnt"),
            )
            .join(Student, Student.id == StudentClass.student_id)
            .filter(
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None),
                Student.deleted_at.is_(None),
            )
            .group_by(StudentClass.class_id)
            .subquery()
        )
        query = query.outerjoin(active_counts_sq, active_counts_sq.c.cid == Class_.id)
        if capacity_state == "full":
            query = query.filter(
                Class_.max_students.is_not(None),
                func.coalesce(active_counts_sq.c.cnt, 0) >= Class_.max_students,
            )
        else:
            query = query.filter(
                or_(
                    Class_.max_students.is_(None),
                    func.coalesce(active_counts_sq.c.cnt, 0) < Class_.max_students,
                )
            )

    if search and search.strip():
        cleaned_search = search.strip()
        query = query.filter(
            or_(
                vn_ilike(Class_.name, cleaned_search, db),
                vn_ilike(Class_.code, cleaned_search, db),
                vn_ilike(Class_.location, cleaned_search, db),
            )
        )
    total = query.count()
    field_map = {
        "code": Class_.code,
        "name": Class_.name,
        "status": Class_.status,
        "mode": Class_.mode,
        "default_fee": Class_.default_fee,
        "max_students": Class_.max_students,
        "created_at": Class_.created_at,
        "id": Class_.id,
    }
    col = field_map.get(sort_by or "")
    if col is not None:
        if sort_order == "desc":
            query = query.order_by(col.desc().nullslast(), Class_.id.asc())
        else:
            query = query.order_by(col.asc().nullslast(), Class_.id.asc())
    else:
        query = query.order_by(Class_.id.asc())
    classes = query.offset(skip).limit(limit).all()
    populate_classes_relations_batch(classes, db)
    pages = (total + limit - 1) // limit if limit > 0 else 1
    return {
        "data": classes,
        "pagination": {"total": total, "page": skip // limit + 1 if limit > 0 else 1, "size": limit, "pages": pages}
    }

def validate_class_relations(db: Session, teacher_ids: Optional[List[int]], student_ids: Optional[List[int]], subject_ids: Optional[List[int]]):
    if teacher_ids:
        from ..models.teacher import Teacher
        teachers = db.query(Teacher).filter(Teacher.id.in_(teacher_ids)).all()
        found_ids = {t.id for t in teachers}
        missing_ids = [tid for tid in teacher_ids if tid not in found_ids]
        if missing_ids:
            raise HTTPException(status_code=400, detail=f"Giáo viên với ID {', '.join(map(str, missing_ids))} không tồn tại trong hệ thống")
        deleted_teachers = [t for t in teachers if t.deleted_at is not None]
        if deleted_teachers:
            deleted_names = [f"{t.full_name} (ID: {t.id})" for t in deleted_teachers]
            raise HTTPException(status_code=400, detail=f"Giáo viên {', '.join(deleted_names)} đã bị xoá khỏi hệ thống")

    if student_ids:
        from ..models.student import Student
        students = db.query(Student).filter(Student.id.in_(student_ids)).all()
        found_sids = {s.id for s in students}
        missing_sids = [sid for sid in student_ids if sid not in found_sids]
        if missing_sids:
            raise HTTPException(status_code=400, detail=f"Học sinh với ID {', '.join(map(str, missing_sids))} không tồn tại trong hệ thống")
        deleted_students = [s for s in students if s.deleted_at is not None]
        if deleted_students:
            deleted_names = [f"{s.full_name} (ID: {s.id})" for s in deleted_students]
            raise HTTPException(status_code=400, detail=f"Học sinh {', '.join(deleted_names)} đã bị xoá khỏi hệ thống")

    if subject_ids:
        from ..models.subject import Subject
        subjects = db.query(Subject).filter(Subject.id.in_(subject_ids)).all()
        found_subs = {s.id for s in subjects}
        missing_subs = [sid for sid in subject_ids if sid not in found_subs]
        if missing_subs:
            raise HTTPException(status_code=400, detail=f"Môn học với ID {', '.join(map(str, missing_subs))} không tồn tại trong hệ thống")
        deleted_subjects = [s for s in subjects if s.deleted_at is not None]
        if deleted_subjects:
            deleted_names = [f"{s.name} (ID: {s.id})" for s in deleted_subjects]
            raise HTTPException(status_code=400, detail=f"Môn học {', '.join(deleted_names)} đã bị xoá khỏi hệ thống")

@router.post("", response_model=ClassResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
@router.post("/", response_model=ClassResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def create_class(class_data: ClassCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if not class_data.name or not class_data.name.strip():
        raise HTTPException(status_code=400, detail="Tên lớp học không được để trống")
    class_name = class_data.name.strip()
    if find_active_class_with_name(db, class_name):
        raise HTTPException(
            status_code=400,
            detail=f'Tên lớp học "{class_name}" đã tồn tại. Vui lòng chọn tên khác.',
        )
    if class_data.default_fee is None:
        raise HTTPException(status_code=400, detail="Học phí mặc định không được để trống")
    if class_data.default_fee <= 0:
        raise HTTPException(status_code=400, detail="Học phí mặc định phải lớn hơn 0")
    if class_data.expected_sessions_month is not None and class_data.expected_sessions_month < 0:
        raise HTTPException(status_code=400, detail="Số buổi học/tháng không được là số âm")

    unique_subject_ids = list(dict.fromkeys(class_data.subject_ids or []))
    unique_teacher_ids = list(dict.fromkeys(class_data.teacher_ids or []))
    unique_student_ids = list(dict.fromkeys(class_data.student_ids or []))
    validate_class_relations(db, unique_teacher_ids, unique_student_ids, unique_subject_ids)
    if (
        class_data.max_students is not None
        and len(unique_student_ids) > class_data.max_students
        and not class_data.force_over_capacity
    ):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "CLASS_AT_CAPACITY",
                "message": (
                    f'Số học sinh chọn ({len(unique_student_ids)}) vượt quá sĩ số tối đa '
                    f'({class_data.max_students}) của lớp "{class_name}". Xác nhận để vẫn tạo lớp vượt sĩ số?'
                ),
                "class_name": class_name,
                "current_count": 0,
                "max_students": class_data.max_students,
                "projected_count": len(unique_student_ids),
            },
        )

    mode = str(class_data.mode or "online").strip() or "online"
    fee_type = str(class_data.fee_type or "per_session").strip() or "per_session"
    location = str(class_data.location or "").strip() or None

    last_error: Optional[IntegrityError] = None
    for attempt in range(5):
        code = allocate_unique_code(db, Class_, gen_class_code, attempt_offset=attempt)
        db_class = Class_(
            code=code,
            name=class_name,
            mode=mode,
            status=class_data.status,
            default_fee=class_data.default_fee,
            fee_type=fee_type,
            expected_sessions_month=class_data.expected_sessions_month,
            max_students=class_data.max_students,
            start_date=class_data.start_date,
            end_date=class_data.end_date,
            location=location,
            online_link=class_data.online_link,
            notes=class_data.notes,
        )
        now = utc_now()
        db.add(db_class)
        try:
            db.flush()
            for sub_id in unique_subject_ids:
                db.add(ClassSubject(class_id=db_class.id, subject_id=sub_id))
            for teacher_id in unique_teacher_ids:
                db.add(ClassTeacher(class_id=db_class.id, teacher_id=teacher_id))
            if unique_student_ids:
                from ..models.student import StudentClass
                for sid in unique_student_ids:
                    db.add(StudentClass(class_id=db_class.id, student_id=sid, status="active", joined_at=now))
            db.flush()
            record_audit_event(db, current_user, 'class.create', 'class', db_class.id, f'Tạo lớp học {db_class.code}', {'name': db_class.name})
            db.commit()
            db.refresh(db_class)
            populate_class_relations(db_class, db)
            return db_class
        except IntegrityError as exc:
            db.rollback()
            last_error = exc
            # The database index handles the small race between the pre-check and
            # INSERT. Convert duplicate active class name immediately to HTTP 409.
            if find_active_class_with_name(db, class_name):
                raise HTTPException(
                    status_code=409,
                    detail=f'Tên lớp học "{class_name}" đã tồn tại. Vui lòng chọn tên khác.',
                )
            # Retry automatically if a concurrent request claimed the generated class code.
            if db.query(Class_.id).filter(Class_.code == code).first() is not None:
                continue
            raise HTTPException(status_code=409, detail="Không thể tạo lớp học do dữ liệu bị trùng hoặc không hợp lệ.")
    raise HTTPException(status_code=409, detail="Không thể sinh mã lớp học duy nhất, vui lòng thử lại.") from last_error

@router.get("/{id}", response_model=ClassResponse, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_class(
    id: int,
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_include_deleted_access(current_user, include_deleted)
    ensure_teacher_class_access(db, current_user, id)
    query = db.query(Class_).filter(Class_.id == id)
    if not include_deleted:
        query = query.filter(Class_.deleted_at.is_(None))
    db_class = query.first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học yêu cầu (ID không tồn tại hoặc đã bị xoá)")
    populate_class_relations(db_class, db)
    return db_class

@router.put("/{id}", response_model=ClassResponse, dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def update_class(id: int, class_data: ClassUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_class = db.query(Class_).filter(Class_.id == id, Class_.deleted_at.is_(None)).first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học yêu cầu (ID không tồn tại hoặc đã bị xoá)")
    
    if class_data.name is not None and not class_data.name.strip():
        raise HTTPException(status_code=400, detail="Tên lớp học không được để trống")

    if class_data.name is not None:
        class_name = class_data.name.strip()
        if find_active_class_with_name(db, class_name, exclude_id=id):
            raise HTTPException(
                status_code=400,
                detail=f'Tên lớp học "{class_name}" đã tồn tại. Vui lòng chọn tên khác.',
            )

    if class_data.default_fee is not None and class_data.default_fee <= 0:
        raise HTTPException(status_code=400, detail="Học phí mặc định phải lớn hơn 0")

    if class_data.expected_sessions_month is not None and class_data.expected_sessions_month < 0:
        raise HTTPException(status_code=400, detail="Số buổi học/tháng không được là số âm")

    unique_teacher_ids = list(dict.fromkeys(class_data.teacher_ids)) if class_data.teacher_ids is not None else None
    unique_student_ids = list(dict.fromkeys(class_data.student_ids)) if class_data.student_ids is not None else None
    unique_subject_ids = list(dict.fromkeys(class_data.subject_ids)) if class_data.subject_ids is not None else None
    validate_class_relations(db, unique_teacher_ids, unique_student_ids, unique_subject_ids)

    update_data = class_data.model_dump(exclude_unset=True)
    if "name" in update_data:
        if update_data["name"] is None or not str(update_data["name"]).strip():
            raise HTTPException(status_code=400, detail="Tên lớp học không được để trống")
        update_data["name"] = str(update_data["name"]).strip()
    effective_start = update_data["start_date"] if "start_date" in update_data else db_class.start_date
    effective_end = update_data["end_date"] if "end_date" in update_data else db_class.end_date
    if effective_start and effective_end and effective_end < effective_start:
        raise HTTPException(status_code=400, detail="Ngày kết thúc không được nhỏ hơn ngày bắt đầu")

    if "default_fee" in update_data:
        fee_val = update_data["default_fee"]
        if fee_val is None:
            raise HTTPException(status_code=400, detail="Học phí mặc định không được để trống")
        if fee_val <= 0:
            raise HTTPException(status_code=400, detail="Học phí mặc định phải lớn hơn 0")
    update_data.pop("grades", None)
    update_data.pop("subject_ids", None)
    update_data.pop("teacher_ids", None)
    update_data.pop("student_ids", None)
    update_data.pop("force_over_capacity", None)
    subject_ids = unique_subject_ids
    teacher_ids = unique_teacher_ids
    student_ids = unique_student_ids

    effective_max_students = update_data["max_students"] if "max_students" in update_data else db_class.max_students
    if student_ids is not None and effective_max_students is not None and len(student_ids) > effective_max_students:
        current_active_count = count_active_class_students(db, id)
        # Only warn when adding students past capacity (or explicitly exceeding on student list update)
        if len(student_ids) > current_active_count and not class_data.force_over_capacity:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "CLASS_AT_CAPACITY",
                    "message": (
                        f'Số học sinh chọn ({len(student_ids)}) vượt quá sĩ số tối đa '
                        f'({effective_max_students}) của lớp "{db_class.name}". Xác nhận để vẫn lưu vượt sĩ số?'
                    ),
                    "class_id": db_class.id,
                    "class_name": db_class.name,
                    "current_count": current_active_count,
                    "max_students": effective_max_students,
                    "projected_count": len(student_ids),
                },
            )

    has_changes = False
    for key, value in update_data.items():
        if getattr(db_class, key) != value:
            has_changes = True
            setattr(db_class, key, value)
    
    if subject_ids is not None:
        current_subs = sorted([cs.subject_id for cs in db.query(ClassSubject).filter(ClassSubject.class_id == id).all()])
        if current_subs != sorted(subject_ids):
            has_changes = True
            db.query(ClassSubject).filter(ClassSubject.class_id == id).delete()
            for sub_id in subject_ids:
                db.add(ClassSubject(class_id=id, subject_id=sub_id))

    if teacher_ids is not None:
        current_teachers = sorted([ct.teacher_id for ct in db.query(ClassTeacher).filter(ClassTeacher.class_id == id).all()])
        if current_teachers != sorted(teacher_ids):
            has_changes = True
            db.query(ClassTeacher).filter(ClassTeacher.class_id == id).delete()
            for teacher_id in teacher_ids:
                db.add(ClassTeacher(class_id=id, teacher_id=teacher_id))

    if student_ids is not None:
        from ..models.student import StudentClass
        now = utc_now()
        existing_active = db.query(StudentClass).filter(
            StudentClass.class_id == id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None)
        ).all()
        current_sids = sorted([sc.student_id for sc in existing_active])
        if current_sids != sorted(student_ids):
            has_changes = True
            all_sc = db.query(StudentClass).filter(StudentClass.class_id == id).all()
            existing_map = {sc.student_id: sc for sc in all_sc}
            new_sids = set(student_ids)

            for sid, sc in existing_map.items():
                if sid not in new_sids:
                    if sc.status == "active" or sc.deleted_at is None:
                        sc.status = "inactive"
                        sc.deleted_at = now
                        sc.left_at = now
                else:
                    sc.status = "active"
                    sc.deleted_at = None
                    sc.left_at = None

            for sid in new_sids:
                if sid not in existing_map:
                    db.add(StudentClass(class_id=id, student_id=sid, status="active", joined_at=now))

    if has_changes:
        db_class.updated_at = utc_now()

    record_audit_event(db, current_user, 'class.update', 'class', db_class.id, f'Cập nhật lớp học {db_class.code}', {'name': db_class.name})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if "name" in update_data and find_active_class_with_name(db, update_data["name"], exclude_id=id):
            raise HTTPException(
                status_code=409,
                detail=f'Tên lớp học "{update_data["name"]}" đã tồn tại. Vui lòng chọn tên khác.',
            )
        raise HTTPException(status_code=409, detail="Không thể cập nhật lớp học do dữ liệu bị trùng hoặc không hợp lệ.")
    db.refresh(db_class)
    populate_class_relations(db_class, db)
    return db_class

def _cascade_soft_delete_classes(ids: List[int], db: Session, now: datetime) -> dict[str, int]:
    if not ids:
        return {"affected_memberships": 0, "affected_future_lessons": 0}
    from ..models.attendance import Attendance
    from ..models.lesson import Lesson, LessonStudent
    from ..models.student import StudentClass

    # 1. Soft-delete classes
    db.query(Class_).filter(Class_.id.in_(ids), Class_.deleted_at.is_(None)).update(
        {"deleted_at": now, "updated_at": now},
        synchronize_session=False,
    )

    # 2. Deactivate active class memberships (preserve historical rows)
    affected_memberships = (
        db.query(StudentClass)
        .filter(
            StudentClass.class_id.in_(ids),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        )
        .update(
            {"status": "inactive", "left_at": now, "deleted_at": now},
            synchronize_session=False,
        )
    )

    # 3. Soft-delete & cancel unprotected future lessons (date >= vn_today, no active Attendance)
    today = vn_today()
    protected_lesson_ids_subquery = db.query(Attendance.lesson_id).filter(
        Attendance.deleted_at.is_(None)
    )
    unprotected_future_lesson_ids = [
        row[0]
        for row in db.query(Lesson.id)
        .filter(
            Lesson.class_id.in_(ids),
            Lesson.date >= today,
            Lesson.deleted_at.is_(None),
            ~Lesson.id.in_(protected_lesson_ids_subquery),
        )
        .all()
    ]
    affected_future_lessons = 0
    if unprotected_future_lesson_ids:
        affected_future_lessons = (
            db.query(Lesson)
            .filter(
                Lesson.id.in_(unprotected_future_lesson_ids),
                Lesson.deleted_at.is_(None),
            )
            .update(
                {"status": "cancelled", "deleted_at": now, "updated_at": now},
                synchronize_session=False,
            )
        )
        db.query(LessonStudent).filter(
            LessonStudent.lesson_id.in_(unprotected_future_lesson_ids),
            LessonStudent.deleted_at.is_(None),
        ).update({"deleted_at": now}, synchronize_session=False)

    return {
        "affected_memberships": affected_memberships,
        "affected_future_lessons": affected_future_lessons,
    }


@router.delete("/{id}", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def delete_class(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_class = db.query(Class_).filter(Class_.id == id, Class_.deleted_at.is_(None)).first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Class not found")
    try:
        now = utc_now()
        stats = _cascade_soft_delete_classes([id], db, now)
        record_audit_event(db, current_user, 'class.delete', 'class', id, f'Xóa lớp học {db_class.code}', stats)
        db.commit()
        return {"ok": True, **stats}
    except Exception:
        db.rollback()
        raise

@router.post("/bulk-delete", dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_delete_classes(ids: List[int], db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Danh sách lớp học cần xóa không được để trống")
    active_ids = {
        row[0]
        for row in db.query(Class_.id).filter(
            Class_.id.in_(unique_ids),
            Class_.deleted_at.is_(None),
        ).all()
    }
    missing_ids = [class_id for class_id in unique_ids if class_id not in active_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy lớp học đang hoạt động với ID: {', '.join(map(str, missing_ids))}",
        )
    try:
        now = utc_now()
        stats = _cascade_soft_delete_classes(unique_ids, db, now)
        record_audit_event(
            db,
            current_user,
            'class.bulk_delete',
            'class',
            None,
            f'Xóa nhiều lớp học: {len(unique_ids)}',
            {'ids': unique_ids, **stats},
        )
        db.commit()
        return {"ok": True, "count": len(unique_ids), **stats}
    except Exception:
        db.rollback()
        raise

@router.post("/restore/{id}", dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_TRASH"))])
def restore_class(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_class = db.query(Class_).filter(Class_.id == id).first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Class not found")
    duplicate = find_active_class_with_name(db, db_class.name, exclude_id=id)
    if duplicate:
        raise HTTPException(
            status_code=409,
            detail=f'Không thể khôi phục lớp "{db_class.name}" vì tên này đang được sử dụng bởi lớp {duplicate.code}.',
        )
    db_class.deleted_at = None
    record_audit_event(db, current_user, 'class.restore', 'class', id, f'Khôi phục lớp học {db_class.code}')
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f'Không thể khôi phục lớp "{db_class.name}" vì tên lớp vừa bị trùng.',
        )
    return {"ok": True}

@router.get("/{id}/students", response_model=List[StudentResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_class_students(
    id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    include_deleted: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_include_deleted_access(current_user, include_deleted)
    ensure_teacher_class_access(db, current_user, id)
    from ..models.student import StudentClass, Student
    query = db.query(Student).join(
        StudentClass, StudentClass.student_id == Student.id
    ).filter(
        StudentClass.class_id == id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None)
    )
    if is_parent(current_user):
        query = query.filter(Student.id == require_student_link(current_user))
    if not include_deleted:
        query = query.filter(Student.deleted_at.is_(None))
    return query.order_by(Student.id.asc()).offset(skip).limit(limit).all()

@router.get("/{id}/lessons", dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_class_lessons(
    id: int,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_teacher_class_access(db, current_user, id)
    from ..models.lesson import Lesson
    query = db.query(Lesson).filter(Lesson.class_id == id, Lesson.deleted_at.is_(None))
    lessons = (
        teacher_lesson_filter(query, db, current_user)
        .order_by(Lesson.date.desc(), Lesson.start_time.asc(), Lesson.id.asc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    return lessons

@router.get("/{id}/attendance-stats", response_model=AttendanceStats, dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_class_attendance_stats(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_teacher_class_access(db, current_user, id)
    return build_attendance_stats(db, current_user, class_id=id)


@router.post(
    "/{id}/students/{student_id}",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def add_student_to_class(
    id: int,
    student_id: int,
    force_over_capacity: bool = Query(False),
    body: Optional[ClassAddStudentRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import Student, StudentClass

    db_class = db.query(Class_).filter(Class_.id == id, Class_.deleted_at.is_(None)).first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học đang hoạt động.")
    student = db.query(Student).filter(Student.id == student_id, Student.deleted_at.is_(None)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh đang hoạt động.")

    existing = (
        db.query(StudentClass)
        .filter(StudentClass.class_id == id, StudentClass.student_id == student_id)
        .first()
    )
    if existing and existing.status == "active" and existing.deleted_at is None:
        return {"ok": True, "already_enrolled": True, "over_capacity_warning": None}

    force = bool(force_over_capacity or (body and body.force_over_capacity))
    current_count = count_active_class_students(db, id)
    over_capacity_warning = enforce_class_capacity(
        db_class,
        current_count=current_count,
        projected_count=current_count + 1,
        force_over_capacity=force,
    )

    now = utc_now()
    if existing:
        existing.status = "active"
        existing.deleted_at = None
        existing.joined_at = now
        existing.left_at = None
    else:
        db.add(StudentClass(class_id=id, student_id=student_id, status="active", joined_at=now))
    record_audit_event(
        db,
        current_user,
        "class.add_student",
        "class",
        id,
        f"Ghi danh học sinh {student.code} vào lớp {db_class.code}",
        {"student_id": student_id, "force_over_capacity": force},
    )
    db.commit()
    return {"ok": True, "already_enrolled": False, "over_capacity_warning": over_capacity_warning}


@router.delete(
    "/{id}/students/{student_id}",
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def remove_student_from_class(
    id: int,
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import StudentClass

    db_class = db.query(Class_).filter(Class_.id == id, Class_.deleted_at.is_(None)).first()
    if not db_class:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học đang hoạt động.")
    membership = (
        db.query(StudentClass)
        .filter(
            StudentClass.class_id == id,
            StudentClass.student_id == student_id,
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        )
        .first()
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Học sinh hiện không thuộc lớp này.")

    now = utc_now()
    membership.status = "inactive"
    membership.left_at = now
    record_audit_event(
        db,
        current_user,
        "class.remove_student",
        "class",
        id,
        f"Rút học sinh #{student_id} khỏi lớp {db_class.code}",
        {"student_id": student_id},
    )
    db.commit()
    return {"ok": True}


@router.post(
    "/{id}/clone",
    response_model=ClassResponse,
    dependencies=[Depends(role_checker(["admin", "staff"])), Depends(permission_checker("MANAGE_ACADEMIC"))],
)
def clone_class(
    id: int,
    req: Optional[ClassCloneRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from ..models.student import Student, StudentClass

    source = db.query(Class_).filter(Class_.id == id, Class_.deleted_at.is_(None)).first()
    if not source:
        raise HTTPException(status_code=404, detail="Không tìm thấy lớp học gốc để nhân bản.")

    clone_req = req or ClassCloneRequest()
    clone_name = _generate_clone_class_name(db, source.name, clone_req.name)
    populate_class_relations(source, db)

    last_error: Optional[IntegrityError] = None
    for attempt in range(5):
        code = allocate_unique_code(db, Class_, gen_class_code, attempt_offset=attempt)
        cloned = Class_(
            code=code,
            name=clone_name,
            mode=source.mode,
            status="active",
            default_fee=source.default_fee,
            fee_type=source.fee_type,
            expected_sessions_month=source.expected_sessions_month,
            max_students=source.max_students,
            start_date=source.start_date,
            end_date=source.end_date,
            location=source.location,
            online_link=source.online_link,
            notes=source.notes,
        )
        now = utc_now()
        db.add(cloned)
        try:
            db.flush()
            for sub_id in dict.fromkeys(source.subject_ids or []):
                db.add(ClassSubject(class_id=cloned.id, subject_id=sub_id))
            for teacher_id in dict.fromkeys(source.teacher_ids or []):
                db.add(ClassTeacher(class_id=cloned.id, teacher_id=teacher_id))
            if clone_req.copy_students:
                active_student_ids = [
                    row[0]
                    for row in db.query(StudentClass.student_id)
                    .join(Student, Student.id == StudentClass.student_id)
                    .filter(
                        StudentClass.class_id == source.id,
                        StudentClass.status == "active",
                        StudentClass.deleted_at.is_(None),
                        Student.deleted_at.is_(None),
                    )
                    .all()
                ]
                for sid in dict.fromkeys(active_student_ids):
                    db.add(StudentClass(class_id=cloned.id, student_id=sid, status="active", joined_at=now))
            db.flush()
            record_audit_event(
                db,
                current_user,
                "class.clone",
                "class",
                cloned.id,
                f"Nhân bản lớp {source.code} thành {cloned.code}",
                {"source_class_id": source.id, "copy_students": clone_req.copy_students},
            )
            db.commit()
            db.refresh(cloned)
            populate_class_relations(cloned, db)
            return cloned
        except IntegrityError as exc:
            db.rollback()
            last_error = exc
            if find_active_class_with_name(db, clone_name):
                raise HTTPException(
                    status_code=409,
                    detail=f'Tên lớp học "{clone_name}" đã tồn tại. Vui lòng chọn tên khác.',
                )
            if db.query(Class_.id).filter(Class_.code == code).first() is not None:
                continue
            raise HTTPException(status_code=409, detail="Không thể nhân bản lớp học do dữ liệu bị trùng.")
    raise HTTPException(status_code=409, detail="Không thể sinh mã lớp học duy nhất, vui lòng thử lại.") from last_error

from pydantic import BaseModel
class BulkArchiveRequest(BaseModel):
    class_ids: List[int]

class BulkArchivePreview(BaseModel):
    selected_classes: int
    affected_memberships: int
    affected_future_lessons: int

@router.post("/bulk-archive/preview", response_model=BulkArchivePreview, dependencies=[Depends(permission_checker("MANAGE_ACADEMIC"))])
def preview_bulk_archive(req: BulkArchiveRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role != 'admin':
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xem trước lưu trữ lớp học")
        
    from ..models.student import StudentClass
    from ..models.lesson import Lesson
    from datetime import date
    
    requested_ids = set(req.class_ids)
    if not requested_ids:
        return {"selected_classes": 0, "affected_memberships": 0, "affected_future_lessons": 0}

    found_classes = db.query(Class_).filter(
        Class_.id.in_(requested_ids), 
        Class_.deleted_at.is_(None)
    ).all()
    
    if len(found_classes) != len(requested_ids):
        raise HTTPException(status_code=400, detail="Một số lớp học không tồn tại hoặc đã bị xóa.")
        
    already_archived_count = sum(1 for c in found_classes if c.status == 'archived')
    
    if already_archived_count == len(requested_ids):
        return {"selected_classes": 0, "affected_memberships": 0, "affected_future_lessons": 0}
        
    if already_archived_count > 0:
        raise HTTPException(status_code=400, detail="Yêu cầu chứa cả lớp đang hoạt động và lớp đã lưu trữ. Vui lòng kiểm tra lại.")
    
    valid_ids = [c.id for c in found_classes]
    
    affected_memberships = db.query(StudentClass).filter(
        StudentClass.class_id.in_(valid_ids),
        StudentClass.status == 'active',
        StudentClass.deleted_at.is_(None)
    ).count()

    today = vn_today()
    affected_future_lessons = db.query(Lesson).filter(
        Lesson.class_id.in_(valid_ids),
        Lesson.status == 'scheduled',
        Lesson.date >= today,
        Lesson.deleted_at.is_(None)
    ).count()

    return {
        "selected_classes": len(valid_ids),
        "affected_memberships": affected_memberships,
        "affected_future_lessons": affected_future_lessons
    }

@router.post("/bulk-archive", dependencies=[Depends(permission_checker("MANAGE_ACADEMIC"))])
def bulk_archive_classes(req: BulkArchiveRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role != 'admin':
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền lưu trữ lớp học hàng loạt")

    from ..models.student import StudentClass
    from ..models.lesson import Lesson
    from datetime import date, datetime
    
    requested_ids = set(req.class_ids)
    if not requested_ids:
        return {"ok": True, "archived_count": 0, "message": "Không có ID nào được gửi."}

    found_classes = db.query(Class_).filter(
        Class_.id.in_(requested_ids), 
        Class_.deleted_at.is_(None)
    ).all()
    
    if len(found_classes) != len(requested_ids):
        raise HTTPException(status_code=400, detail="Một số lớp học không tồn tại hoặc đã bị xóa.")
        
    already_archived_count = sum(1 for c in found_classes if c.status == 'archived')
    
    if already_archived_count == len(requested_ids):
        return {
            "ok": True,
            "archived_count": 0,
            "already_archived_count": already_archived_count,
            "message": "Các lớp đã được lưu trữ trước đó."
        }
        
    if already_archived_count > 0:
        raise HTTPException(status_code=400, detail="Yêu cầu chứa cả lớp đang hoạt động và lớp đã lưu trữ. Vui lòng kiểm tra lại.")
    
    valid_ids = [c.id for c in found_classes]

    affected_memberships = 0
    affected_future_lessons = 0
    today = vn_today()
    now_ts = utc_now()

    try:
        # 1. Archive classes
        db.query(Class_).filter(Class_.id.in_(valid_ids)).update(
            {"status": "archived", "updated_at": now_ts}, 
            synchronize_session=False
        )
        
        # 2. Complete active memberships
        memberships = db.query(StudentClass).filter(
            StudentClass.class_id.in_(valid_ids),
            StudentClass.status == 'active',
            StudentClass.deleted_at.is_(None)
        ).all()
        for m in memberships:
            m.status = 'completed'
            m.left_at = now_ts
            affected_memberships += 1

        # 3. Cancel future lessons
        lessons = db.query(Lesson).filter(
            Lesson.class_id.in_(valid_ids),
            Lesson.status == 'scheduled',
            Lesson.date >= today,
            Lesson.deleted_at.is_(None)
        ).all()
        for l in lessons:
            l.status = 'cancelled'
            l.updated_at = now_ts
            affected_future_lessons += 1
            
        db.flush()
        record_audit_event(
            db, current_user, 'class.bulk_archive', 'class', None, 
            f'Lưu trữ {len(valid_ids)} lớp học', 
            {
                'class_ids': valid_ids, 
                'affected_memberships': affected_memberships, 
                'affected_future_lessons': affected_future_lessons
            }
        )
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi hệ thống khi lưu trữ, đã hoàn tác toàn bộ dữ liệu.")
        
    return {"ok": True, "archived_count": len(valid_ids)}
