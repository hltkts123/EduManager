import logging
from datetime import datetime, timedelta, timezone
from ..services.audit import record_audit_event
from ..middleware.auth import get_current_user
from ..models.user import User
from fastapi import APIRouter, Depends, HTTPException, Body, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import List, Union, Dict, Any, Optional
from pydantic import BaseModel, Field
from ..database import get_db
from ..models.teacher import Teacher, TeacherSubject, TeacherGrade
from ..models.student import Student, StudentClass
from ..models.class_ import Class_, ClassGrade, ClassSubject, ClassTeacher
from ..models.subject import Subject, SubjectGrade
from ..models.lesson import Lesson, LessonStudent
from ..models.attendance import Attendance
from ..models.tuition import TuitionInvoice, TuitionPayment
from ..utils.delete_policy import (
    ensure_can_hard_delete_student,
    ensure_can_hard_delete_class,
    ensure_can_hard_delete_teacher,
    ensure_can_hard_delete_subject,
    ensure_can_hard_delete_lesson,
    check_can_hard_delete_item,
    analyze_force_delete_item,
    execute_force_delete_item,
    FORCE_DELETE_LABELS,
)
from ..utils.time import utc_now
from ..services.permissions import permission_checker

router = APIRouter(prefix="/trash", tags=["trash"])

MODULE_MAP = {
    "teachers": Teacher,
    "students": Student,
    "classes": Class_,
    "subjects": Subject,
    "lessons": Lesson,
}

MODULE_NAMES = {
    "teachers": "giáo viên",
    "students": "học sinh",
    "classes": "lớp học",
    "subjects": "môn học",
    "lessons": "buổi học",
}

logger = logging.getLogger(__name__)
MAX_BULK_DELETE_IDS = 2000


class BulkDeletePayload(BaseModel):
    ids: List[int] = Field(..., max_length=MAX_BULK_DELETE_IDS)


def _chunked(values: List[int], chunk_size: int = 450):
    for i in range(0, len(values), chunk_size):
        yield values[i : i + chunk_size]


def _extract_ids(payload: Any) -> List[int]:
    if isinstance(payload, list):
        raw = payload
    elif isinstance(payload, dict):
        raw = payload.get("ids", [])
        if not isinstance(raw, list):
            raise HTTPException(status_code=400, detail="Danh sách ID không hợp lệ.")
    elif hasattr(payload, "ids"):
        raw = payload.ids
    else:
        return []

    if len(raw) > MAX_BULK_DELETE_IDS:
        raise HTTPException(
            status_code=400,
            detail=f"Mỗi lần chỉ hỗ trợ tối đa {MAX_BULK_DELETE_IDS} bản ghi.",
        )

    parsed: List[int] = []
    for x in raw:
        if isinstance(x, bool):
            raise HTTPException(status_code=400, detail="ID bản ghi phải là số nguyên hợp lệ.")
        try:
            parsed.append(int(x))
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"ID bản ghi không hợp lệ: {x!r}") from exc
    return parsed


@router.get("/", dependencies=[Depends(permission_checker("VIEW_TRASH"))])
def get_trash(
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    teachers = db.query(Teacher).filter(Teacher.deleted_at.isnot(None)).order_by(Teacher.deleted_at.desc()).offset(skip).limit(limit).all()
    students = db.query(Student).filter(Student.deleted_at.isnot(None)).order_by(Student.deleted_at.desc()).offset(skip).limit(limit).all()
    classes = db.query(Class_).filter(Class_.deleted_at.isnot(None)).order_by(Class_.deleted_at.desc()).offset(skip).limit(limit).all()
    subjects = db.query(Subject).filter(Subject.deleted_at.isnot(None)).order_by(Subject.deleted_at.desc()).offset(skip).limit(limit).all()
    lessons = db.query(Lesson).filter(Lesson.deleted_at.isnot(None)).order_by(Lesson.deleted_at.desc()).offset(skip).limit(limit).all()
    
    return {
        "teachers": teachers,
        "students": students,
        "classes": classes,
        "subjects": subjects,
        "lessons": lessons,
    }


@router.post("/restore/{module}/{id}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def restore_trash(module: str, id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền khôi phục dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")
    item = db.query(model).filter(model.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Không tìm thấy mục cần khôi phục")
    if item.deleted_at is None:
        raise HTTPException(status_code=400, detail="Bản ghi này hiện đang hoạt động (không nằm trong Thùng rác).")

    if module == "lessons":
        parent_class = db.query(Class_).filter(Class_.id == item.class_id).first()
        if not parent_class or parent_class.deleted_at is not None:
            raise HTTPException(
                status_code=400,
                detail="Không thể khôi phục buổi học khi lớp học cha đang nằm trong Thùng rác hoặc không tồn tại. Vui lòng khôi phục lớp học trước.",
            )
        if getattr(item, "makeup_for_lesson_id", None) is not None:
            original = db.query(Lesson).filter(Lesson.id == item.makeup_for_lesson_id).first()
            if not original:
                raise HTTPException(
                    status_code=400,
                    detail="Không thể khôi phục buổi học bù vì buổi học gốc không còn tồn tại."
                )
            if original.deleted_at is not None:
                raise HTTPException(
                    status_code=400,
                    detail="Không thể khôi phục buổi học bù khi buổi học gốc đang trong Thùng rác. Vui lòng khôi phục buổi học gốc trước."
                )

    if module == "classes":
        from .classes import find_active_class_with_name

        duplicate = find_active_class_with_name(db, item.name, exclude_id=id)
        if duplicate:
            raise HTTPException(
                status_code=409,
                detail=f'Không thể khôi phục lớp "{item.name}" vì tên này đang được sử dụng bởi lớp {duplicate.code}.',
            )
    elif module == "subjects":
        from sqlalchemy import func

        duplicate_subject = db.query(Subject).filter(
            func.lower(func.trim(Subject.name)) == item.name.strip().lower(),
            Subject.id != id,
            Subject.deleted_at.is_(None),
        ).first()
        if duplicate_subject:
            raise HTTPException(
                status_code=409,
                detail=f'Không thể khôi phục môn học "{item.name}" vì tên này đang được sử dụng.',
            )

    item.deleted_at = None
    record_audit_event(
        db,
        current_user,
        "trash.restore",
        module,
        id,
        f"Khôi phục {MODULE_NAMES.get(module, module)} #{id} từ Thùng rác",
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Không thể khôi phục mục này do xung đột dữ liệu đang hoạt động.",
        )
    return {"ok": True, "message": "Khôi phục thành công"}


@router.delete("/permanent/{module}/{id}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def permanent_delete(module: str, id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xóa vĩnh viễn dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")
    item = db.query(model).filter(model.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Không tìm thấy mục cần xóa")

    if item.deleted_at is None:
        raise HTTPException(status_code=400, detail="Không thể xóa vĩnh viễn bản ghi đang hoạt động (chưa xóa mềm).")

    if module == "students":
        ensure_can_hard_delete_student(db, id)
        db.query(StudentClass).filter(StudentClass.student_id == id).delete(synchronize_session=False)
    elif module == "teachers":
        ensure_can_hard_delete_teacher(db, id)
        db.query(TeacherSubject).filter(TeacherSubject.teacher_id == id).delete(synchronize_session=False)
        db.query(TeacherGrade).filter(TeacherGrade.teacher_id == id).delete(synchronize_session=False)
    elif module == "classes":
        ensure_can_hard_delete_class(db, id)
        db.query(ClassGrade).filter(ClassGrade.class_id == id).delete(synchronize_session=False)
        db.query(ClassSubject).filter(ClassSubject.class_id == id).delete(synchronize_session=False)
        db.query(ClassTeacher).filter(ClassTeacher.class_id == id).delete(synchronize_session=False)
        db.query(StudentClass).filter(StudentClass.class_id == id).delete(synchronize_session=False)
    elif module == "subjects":
        ensure_can_hard_delete_subject(db, id)
        db.query(TeacherSubject).filter(TeacherSubject.subject_id == id).delete(synchronize_session=False)
        db.query(SubjectGrade).filter(SubjectGrade.subject_id == id).delete(synchronize_session=False)
    elif module == "lessons":
        ensure_can_hard_delete_lesson(db, id)
        db.query(LessonStudent).filter(LessonStudent.lesson_id == id).delete(synchronize_session=False)

    record_audit_event(db, current_user, 'trash.permanent_delete', module, id, f'Xóa vĩnh viễn {module} id {id}')
    try:
        db.delete(item)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Không thể xóa vĩnh viễn bản ghi do còn dữ liệu ràng buộc liên quan. Vui lòng dùng xóa cưỡng bức hoặc xử lý bản ghi phụ thuộc trước.",
        )
    return {"ok": True, "message": "Đã xóa vĩnh viễn"}


@router.post("/permanent-bulk/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.post("/bulk-permanent/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.delete("/permanent-bulk/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.delete("/bulk-permanent/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def bulk_permanent_delete(
    module: str,
    payload: Union[List[int], BulkDeletePayload, Dict[str, Any]] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xóa vĩnh viễn dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")

    raw_ids = _extract_ids(payload)
    if not raw_ids:
        raise HTTPException(status_code=400, detail="Danh sách ID xóa không được để trống.")

    # Deduplicate IDs preserving order
    unique_ids = list(dict.fromkeys(raw_ids))

    existing_ids: set[int] = set()
    for chunk in _chunked(unique_ids):
        existing_ids.update(
            row[0] for row in db.query(model.id).filter(model.id.in_(chunk)).all()
        )
    missing_ids = [item_id for item_id in unique_ids if item_id not in existing_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy bản ghi cần xóa: {', '.join(map(str, missing_ids[:20]))}",
        )

    deleted_ids = []
    rejected_items = []

    try:
        for item_id in unique_ids:
            sp = db.begin_nested()
            try:
                item = db.query(model).filter(model.id == item_id).first()
                if not item:
                    sp.rollback()
                    rejected_items.append({
                        "id": item_id,
                        "code": None,
                        "name": f"ID {item_id}",
                        "reason": "Không tìm thấy mục cần xóa"
                    })
                    continue

                item_code = getattr(item, "code", None)
                item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))

                # Only allow deleting soft-deleted items (deleted_at IS NOT NULL)
                if item.deleted_at is None:
                    sp.rollback()
                    rejected_items.append({
                        "id": item_id,
                        "code": item_code,
                        "name": item_name,
                        "reason": "Không thể xóa vĩnh viễn bản ghi đang hoạt động (chưa xóa mềm)."
                    })
                    continue

                # Check constraint rules
                can_delete, reason = check_can_hard_delete_item(db, module, item_id)
                if not can_delete:
                    sp.rollback()
                    rejected_items.append({
                        "id": item_id,
                        "code": item_code,
                        "name": item_name,
                        "reason": reason or "Không thể xóa do có dữ liệu liên quan."
                    })
                    continue

                # Cascade association cleanup
                if module == "students":
                    db.query(StudentClass).filter(StudentClass.student_id == item_id).delete(synchronize_session=False)
                elif module == "teachers":
                    db.query(TeacherSubject).filter(TeacherSubject.teacher_id == item_id).delete(synchronize_session=False)
                    db.query(TeacherGrade).filter(TeacherGrade.teacher_id == item_id).delete(synchronize_session=False)
                elif module == "classes":
                    db.query(ClassGrade).filter(ClassGrade.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassSubject).filter(ClassSubject.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassTeacher).filter(ClassTeacher.class_id == item_id).delete(synchronize_session=False)
                    db.query(StudentClass).filter(StudentClass.class_id == item_id).delete(synchronize_session=False)
                elif module == "subjects":
                    db.query(TeacherSubject).filter(TeacherSubject.subject_id == item_id).delete(synchronize_session=False)
                    db.query(SubjectGrade).filter(SubjectGrade.subject_id == item_id).delete(synchronize_session=False)
                elif module == "lessons":
                    db.query(LessonStudent).filter(LessonStudent.lesson_id == item_id).delete(synchronize_session=False)

                db.delete(item)
                sp.commit()
                deleted_ids.append(item_id)
            except IntegrityError:
                sp.rollback()
                rejected_items.append({
                    "id": item_id,
                    "code": getattr(item, "code", None) if "item" in locals() and item else None,
                    "name": getattr(item, "name", getattr(item, "full_name", f"ID {item_id}")) if "item" in locals() and item else f"ID {item_id}",
                    "reason": "Không thể xóa do có dữ liệu ràng buộc liên quan."
                })

        if deleted_ids:
            record_audit_event(
                db,
                current_user,
                "trash.bulk_permanent_delete",
                module,
                None,
                f"Xóa vĩnh viễn {len(deleted_ids)} {MODULE_NAMES.get(module, module)}",
                {"deleted_ids": deleted_ids, "rejected_ids": [r["id"] for r in rejected_items]}
            )
            db.commit()

    except Exception:
        logger.error("Lỗi khi xóa vĩnh viễn hàng loạt", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi khi xóa vĩnh viễn hàng loạt. Vui lòng thử lại sau.")

    mod_name = MODULE_NAMES.get(module, module)
    if deleted_ids and not rejected_items:
        msg = f"Đã xóa vĩnh viễn {len(deleted_ids)} {mod_name} thành công."
    elif deleted_ids and rejected_items:
        msg = f"Đã xóa vĩnh viễn {len(deleted_ids)} {mod_name}. {len(rejected_items)} mục bị từ chối do có dữ liệu liên quan."
    else:
        msg = f"Không thể xóa vĩnh viễn {len(rejected_items)} {mod_name} do có dữ liệu ràng buộc liên quan."

    return {
        "ok": len(deleted_ids) > 0 or len(rejected_items) == 0,
        "deleted_count": len(deleted_ids),
        "deleted_ids": deleted_ids,
        "rejected_count": len(rejected_items),
        "rejected_items": rejected_items,
        "message": msg,
    }


@router.post("/permanent-all/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.post("/all-permanent/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.delete("/permanent-all/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.delete("/all-permanent/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def permanent_delete_all(
    module: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xóa vĩnh viễn dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")

    # Query all soft-deleted records of this module
    trashed_items = db.query(model).filter(model.deleted_at.isnot(None)).all()
    if not trashed_items:
        return {
            "ok": True,
            "deleted_count": 0,
            "deleted_ids": [],
            "rejected_count": 0,
            "rejected_items": [],
            "message": f"Không có {MODULE_NAMES.get(module, module)} nào trong thùng rác.",
        }

    deleted_ids = []
    rejected_items = []

    try:
        for item in trashed_items:
            item_id = item.id
            item_code = getattr(item, "code", None)
            item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))

            sp = db.begin_nested()
            try:
                # Check constraint rules
                can_delete, reason = check_can_hard_delete_item(db, module, item_id)
                if not can_delete:
                    sp.rollback()
                    rejected_items.append({
                        "id": item_id,
                        "code": item_code,
                        "name": item_name,
                        "reason": reason or "Không thể xóa do có dữ liệu liên quan."
                    })
                    continue

                # Cascade association cleanup
                if module == "students":
                    db.query(StudentClass).filter(StudentClass.student_id == item_id).delete(synchronize_session=False)
                elif module == "teachers":
                    db.query(TeacherSubject).filter(TeacherSubject.teacher_id == item_id).delete(synchronize_session=False)
                    db.query(TeacherGrade).filter(TeacherGrade.teacher_id == item_id).delete(synchronize_session=False)
                elif module == "classes":
                    db.query(ClassGrade).filter(ClassGrade.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassSubject).filter(ClassSubject.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassTeacher).filter(ClassTeacher.class_id == item_id).delete(synchronize_session=False)
                    db.query(StudentClass).filter(StudentClass.class_id == item_id).delete(synchronize_session=False)
                elif module == "subjects":
                    db.query(TeacherSubject).filter(TeacherSubject.subject_id == item_id).delete(synchronize_session=False)
                    db.query(SubjectGrade).filter(SubjectGrade.subject_id == item_id).delete(synchronize_session=False)
                elif module == "lessons":
                    db.query(LessonStudent).filter(LessonStudent.lesson_id == item_id).delete(synchronize_session=False)

                db.delete(item)
                sp.commit()
                deleted_ids.append(item_id)
            except IntegrityError:
                sp.rollback()
                rejected_items.append({
                    "id": item_id,
                    "code": item_code,
                    "name": item_name,
                    "reason": "Không thể xóa do có dữ liệu ràng buộc liên quan."
                })

        if deleted_ids:
            record_audit_event(
                db,
                current_user,
                "trash.permanent_all",
                module,
                None,
                f"Xóa vĩnh viễn tất cả {len(deleted_ids)} {MODULE_NAMES.get(module, module)} trong thùng rác",
                {"deleted_ids": deleted_ids, "rejected_ids": [r["id"] for r in rejected_items]}
            )
            db.commit()

    except Exception:
        logger.error("Lỗi khi xóa vĩnh viễn tất cả", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi khi xóa vĩnh viễn tất cả. Vui lòng thử lại sau.")

    mod_name = MODULE_NAMES.get(module, module)
    if deleted_ids and not rejected_items:
        msg = f"Đã xóa vĩnh viễn tất cả {len(deleted_ids)} {mod_name} trong thùng rác thành công."
    elif deleted_ids and rejected_items:
        msg = f"Đã xóa vĩnh viễn {len(deleted_ids)} {mod_name}. {len(rejected_items)} mục bị từ chối do có dữ liệu liên quan."
    else:
        msg = f"Không thể xóa vĩnh viễn {len(rejected_items)} {mod_name} do tất cả đều có dữ liệu ràng buộc liên quan."

    return {
        "ok": len(deleted_ids) > 0 or len(rejected_items) == 0,
        "deleted_count": len(deleted_ids),
        "deleted_ids": deleted_ids,
        "rejected_count": len(rejected_items),
        "rejected_items": rejected_items,
        "message": msg,
    }


@router.post("/force-delete/preview/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def preview_force_delete(
    module: str,
    payload: Union[List[int], BulkDeletePayload, Dict[str, Any]] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Dry-run preview of safe force deletion.
    Calculates affected related records (to be deleted or unlinked) and identifies blocked records.
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xóa cưỡng bức dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")

    raw_ids = _extract_ids(payload)
    if not raw_ids:
        raise HTTPException(status_code=400, detail="Danh sách ID xóa không được để trống.")

    unique_ids = list(dict.fromkeys(raw_ids))
    eligible_items = []
    rejected_items = []
    total_delete_map: Dict[str, int] = {}
    total_retain_map: Dict[str, int] = {}

    for item_id in unique_ids:
        can_delete, reason, to_delete, to_retain, item = analyze_force_delete_item(db, module, item_id)
        if not item:
            rejected_items.append({
                "id": item_id,
                "code": None,
                "name": f"ID {item_id}",
                "reason": reason or "Không tìm thấy mục cần xóa",
            })
            continue

        item_code = getattr(item, "code", None)
        item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))

        if not can_delete:
            rejected_items.append({
                "id": item_id,
                "code": item_code,
                "name": item_name,
                "reason": reason or "Không thể xóa an toàn",
            })
            continue

        eligible_items.append({
            "id": item_id,
            "code": item_code,
            "name": item_name,
            "to_delete": to_delete,
            "to_retain": to_retain,
        })

        for k, v in to_delete.items():
            total_delete_map[k] = total_delete_map.get(k, 0) + v
        for k, v in to_retain.items():
            total_retain_map[k] = total_retain_map.get(k, 0) + v

    delete_details = [
        {"type": k, "label": FORCE_DELETE_LABELS.get(k, k), "count": v}
        for k, v in total_delete_map.items()
        if v > 0
    ]
    retain_details = [
        {"type": k, "label": FORCE_DELETE_LABELS.get(k, k), "count": v}
        for k, v in total_retain_map.items()
        if v > 0
    ]

    return {
        "module": module,
        "total_selected": len(unique_ids),
        "eligible_count": len(eligible_items),
        "rejected_count": len(rejected_items),
        "eligible_items": eligible_items,
        "rejected_items": rejected_items,
        "records_to_delete": {
            "total": sum(total_delete_map.values()),
            "details": delete_details,
        },
        "records_to_retain": {
            "total": sum(total_retain_map.values()),
            "details": retain_details,
        },
    }


@router.post("/force-delete/execute/{module}", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def execute_force_delete(
    module: str,
    payload: Union[List[int], BulkDeletePayload, Dict[str, Any]] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Executes safe force delete in transaction with per-record savepoints.
    Foreign key checks remain fully intact.
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xóa cưỡng bức dữ liệu.")

    model = MODULE_MAP.get(module)
    if not model:
        raise HTTPException(status_code=400, detail=f"Phân hệ không hợp lệ: {module}")

    raw_ids = _extract_ids(payload)
    if not raw_ids:
        raise HTTPException(status_code=400, detail="Danh sách ID xóa không được để trống.")

    unique_ids = list(dict.fromkeys(raw_ids))
    existing_ids: set[int] = set()
    for chunk in _chunked(unique_ids):
        existing_ids.update(
            row[0] for row in db.query(model.id).filter(model.id.in_(chunk)).all()
        )
    missing_ids = [item_id for item_id in unique_ids if item_id not in existing_ids]
    if missing_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy bản ghi cần xóa cưỡng bức: {', '.join(map(str, missing_ids[:20]))}",
        )
    deleted_ids = []
    rejected_items = []
    deleted_details = []

    for item_id in unique_ids:
        # Transaction savepoint per item for granular rollback and error isolation
        sp = db.begin_nested()
        try:
            # 1. Re-check constraints inside the transaction
            can_delete, reason, to_delete, to_retain, item = analyze_force_delete_item(db, module, item_id)
            if not item:
                sp.rollback()
                rejected_items.append({
                    "id": item_id,
                    "code": None,
                    "name": f"ID {item_id}",
                    "reason": reason or "Không tìm thấy mục cần xóa",
                })
                record_audit_event(
                    db,
                    current_user,
                    "trash.force_delete",
                    module,
                    item_id,
                    f"Từ chối xóa cưỡng bức {module} #{item_id}: {reason}",
                    {"status": "rejected", "reason": reason},
                )
                continue

            item_code = getattr(item, "code", None)
            item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))

            if not can_delete:
                sp.rollback()
                rejected_items.append({
                    "id": item_id,
                    "code": item_code,
                    "name": item_name,
                    "reason": reason or "Không thể xóa cưỡng bức an toàn.",
                })
                record_audit_event(
                    db,
                    current_user,
                    "trash.force_delete",
                    module,
                    item_id,
                    f"Từ chối xóa cưỡng bức {module} {item_name} ({item_code or item_id}): {reason}",
                    {"status": "rejected", "reason": reason},
                )
                continue

            # 2. Execute deletion
            ok, err, actual_del, actual_ret = execute_force_delete_item(db, module, item_id)
            if not ok:
                sp.rollback()
                rejected_items.append({
                    "id": item_id,
                    "code": item_code,
                    "name": item_name,
                    "reason": err or "Lỗi khi xóa cưỡng bức bản ghi.",
                })
                record_audit_event(
                    db,
                    current_user,
                    "trash.force_delete",
                    module,
                    item_id,
                    f"Lỗi xóa cưỡng bức {module} {item_name}: {err}",
                    {"status": "error", "reason": err},
                )
                continue

            # 3. Audit log for success
            record_audit_event(
                db,
                current_user,
                "trash.force_delete",
                module,
                item_id,
                f"Xóa cưỡng bức thành công {module} {item_name} ({item_code or item_id})",
                {
                    "status": "success",
                    "deleted_related": actual_del,
                    "retained_related": actual_ret,
                },
            )
            sp.commit()
            deleted_ids.append(item_id)
            deleted_details.append({
                "id": item_id,
                "name": item_name,
                "code": item_code,
                "status": "success",
                "deleted_related": actual_del,
                "retained_related": actual_ret,
            })
        except Exception:
            logger.error("Ngoại lệ khi xóa cưỡng bức %s #%s", module, item_id, exc_info=True)
            sp.rollback()
            rejected_items.append({
                "id": item_id,
                "name": f"ID {item_id}",
                "code": None,
                "reason": "Lỗi ràng buộc cơ sở dữ liệu khi xóa cưỡng bức bản ghi.",
            })
            record_audit_event(
                db,
                current_user,
                "trash.force_delete",
                module,
                item_id,
                f"Ngoại lệ khi xóa cưỡng bức {module} #{item_id}",
                {"status": "error", "reason": "database_constraint_error"},
            )

    db.commit()

    mod_name = MODULE_NAMES.get(module, module)
    if deleted_ids and not rejected_items:
        msg = f"Đã xóa cưỡng bức an toàn {len(deleted_ids)} {mod_name} thành công."
    elif deleted_ids and rejected_items:
        msg = f"Đã xóa cưỡng bức {len(deleted_ids)} {mod_name}. {len(rejected_items)} mục bị từ chối do ràng buộc an toàn."
    else:
        msg = f"Không thể xóa cưỡng bức {len(rejected_items)} {mod_name} do không đáp ứng điều kiện an toàn."

    return {
        "ok": len(deleted_ids) > 0 or len(rejected_items) == 0,
        "deleted_count": len(deleted_ids),
        "deleted_ids": deleted_ids,
        "rejected_count": len(rejected_items),
        "rejected_items": rejected_items,
        "deleted_details": deleted_details,
        "message": msg,
    }


# Child entities (lessons) MUST be cleaned before parents (students/teachers/subjects/classes)
# so parent records whose child lessons are also eligible for cleanup succeed on the first run.
CLEANUP_ORDER = [
    ("lessons", Lesson),
    ("students", Student),
    ("teachers", Teacher),
    ("subjects", Subject),
    ("classes", Class_),
]


DEFAULT_RETENTION_DAYS = 30


def _is_older_than_retention(dt: Any, days: int = DEFAULT_RETENTION_DAYS) -> bool:
    if not dt:
        return False
    if isinstance(dt, str):
        try:
            dt = datetime.fromisoformat(dt.replace("Z", "+00:00"))
        except Exception:
            return False
    now_utc = datetime.now(timezone.utc)
    if hasattr(dt, "tzinfo") and dt.tzinfo is not None:
        cutoff = now_utc - timedelta(days=days)
        return dt <= cutoff
    else:
        cutoff = utc_now() - timedelta(days=days)
        return dt <= cutoff


@router.get("/cleanup/preview", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.post("/cleanup/preview", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def preview_retention_cleanup(
    days: Optional[int] = Query(None),
    body: Optional[Dict[str, Any]] = Body(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Preview safe cleanup of soft-deleted items older than 30 days.
    Retention period is strictly locked to 30 days.
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền xem trước dọn dẹp Thùng rác.")

    requested_days = days
    if requested_days is None and body and isinstance(body, dict) and "days" in body:
        requested_days = body.get("days")

    if requested_days is not None and requested_days != DEFAULT_RETENTION_DAYS:
        raise HTTPException(
            status_code=400,
            detail=f"Thời hạn dọn dẹp Thùng rác được cố định ở {DEFAULT_RETENTION_DAYS} ngày. Không cho phép truyền {requested_days} ngày."
        )

    retention_days = DEFAULT_RETENTION_DAYS
    cutoff = utc_now() - timedelta(days=retention_days)
    total_scanned = 0
    eligible_items = []
    rejected_items = []
    eligible_by_module = {k: 0 for k, _ in CLEANUP_ORDER}
    rejected_by_module = {k: 0 for k, _ in CLEANUP_ORDER}

    for module, model in CLEANUP_ORDER:
        trashed_items = db.query(model).filter(model.deleted_at.isnot(None), model.deleted_at <= cutoff).all()
        trashed_items = [it for it in trashed_items if _is_older_than_retention(it.deleted_at, retention_days)]

        for item in trashed_items:
            total_scanned += 1
            item_id = item.id
            item_code = getattr(item, "code", None)
            item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))
            del_at = item.deleted_at.isoformat() if hasattr(item.deleted_at, "isoformat") else str(item.deleted_at)

            can_delete, reason = check_can_hard_delete_item(db, module, item_id)
            if can_delete:
                eligible_by_module[module] += 1
                eligible_items.append({
                    "id": item_id,
                    "module": module,
                    "module_label": MODULE_NAMES.get(module, module),
                    "code": item_code,
                    "name": item_name,
                    "deleted_at": del_at,
                })
            else:
                rejected_by_module[module] += 1
                rejected_items.append({
                    "id": item_id,
                    "module": module,
                    "module_label": MODULE_NAMES.get(module, module),
                    "code": item_code,
                    "name": item_name,
                    "deleted_at": del_at,
                    "reason": reason or "Không thể xóa do có dữ liệu ràng buộc.",
                })

    return {
        "retention_days": retention_days,
        "cutoff_date": cutoff.isoformat(),
        "total_scanned": total_scanned,
        "eligible_count": len(eligible_items),
        "rejected_count": len(rejected_items),
        "eligible_by_module": eligible_by_module,
        "rejected_by_module": rejected_by_module,
        "eligible_items": eligible_items,
        "rejected_items": rejected_items,
    }


@router.post("/cleanup/execute", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
@router.post("/cleanup", dependencies=[Depends(permission_checker("MANAGE_TRASH"))])
def execute_retention_cleanup(
    days: Optional[int] = Query(None),
    body: Optional[Dict[str, Any]] = Body(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Safely executes permanent deletion of soft-deleted items older than 30 days.
    Retention period is strictly locked to 30 days.
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền dọn dẹp Thùng rác.")

    requested_days = days
    if requested_days is None and body and isinstance(body, dict) and "days" in body:
        requested_days = body.get("days")

    if requested_days is not None and requested_days != DEFAULT_RETENTION_DAYS:
        raise HTTPException(
            status_code=400,
            detail=f"Thời hạn dọn dẹp Thùng rác được cố định ở {DEFAULT_RETENTION_DAYS} ngày. Không cho phép truyền {requested_days} ngày."
        )

    retention_days = DEFAULT_RETENTION_DAYS
    cutoff = utc_now() - timedelta(days=retention_days)
    deleted_items = []
    rejected_items = []
    deleted_by_module = {k: 0 for k, _ in CLEANUP_ORDER}
    rejected_by_module = {k: 0 for k, _ in CLEANUP_ORDER}

    try:
        for module, model in CLEANUP_ORDER:
            trashed_items = db.query(model).filter(model.deleted_at.isnot(None), model.deleted_at <= cutoff).all()
            trashed_items = [it for it in trashed_items if _is_older_than_retention(it.deleted_at, retention_days)]

            for item in trashed_items:
                item_id = item.id
                item_code = getattr(item, "code", None)
                item_name = getattr(item, "name", getattr(item, "full_name", f"ID {item_id}"))
                del_at = item.deleted_at.isoformat() if hasattr(item.deleted_at, "isoformat") else str(item.deleted_at)

                can_delete, reason = check_can_hard_delete_item(db, module, item_id)
                if not can_delete:
                    rejected_by_module[module] += 1
                    rejected_items.append({
                        "id": item_id,
                        "module": module,
                        "module_label": MODULE_NAMES.get(module, module),
                        "code": item_code,
                        "name": item_name,
                        "deleted_at": del_at,
                        "reason": reason or "Không thể xóa do có dữ liệu ràng buộc.",
                    })
                    continue

                if module == "students":
                    db.query(StudentClass).filter(StudentClass.student_id == item_id).delete(synchronize_session=False)
                elif module == "teachers":
                    db.query(TeacherSubject).filter(TeacherSubject.teacher_id == item_id).delete(synchronize_session=False)
                    db.query(TeacherGrade).filter(TeacherGrade.teacher_id == item_id).delete(synchronize_session=False)
                elif module == "classes":
                    db.query(ClassGrade).filter(ClassGrade.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassSubject).filter(ClassSubject.class_id == item_id).delete(synchronize_session=False)
                    db.query(ClassTeacher).filter(ClassTeacher.class_id == item_id).delete(synchronize_session=False)
                    db.query(StudentClass).filter(StudentClass.class_id == item_id).delete(synchronize_session=False)
                elif module == "subjects":
                    db.query(TeacherSubject).filter(TeacherSubject.subject_id == item_id).delete(synchronize_session=False)
                    db.query(SubjectGrade).filter(SubjectGrade.subject_id == item_id).delete(synchronize_session=False)
                elif module == "lessons":
                    db.query(LessonStudent).filter(LessonStudent.lesson_id == item_id).delete(synchronize_session=False)

                db.delete(item)
                db.flush()
                deleted_by_module[module] += 1
                deleted_items.append({
                    "id": item_id,
                    "module": module,
                    "module_label": MODULE_NAMES.get(module, module),
                    "code": item_code,
                    "name": item_name,
                    "deleted_at": del_at,
                })

        if deleted_items:
            record_audit_event(
                db,
                current_user,
                "trash.retention_cleanup",
                "all",
                None,
                f"Dọn dẹp Thùng rác an toàn (>{retention_days} ngày): đã xóa {len(deleted_items)}, giữ lại {len(rejected_items)}",
                {
                    "retention_days": retention_days,
                    "deleted_count": len(deleted_items),
                    "rejected_count": len(rejected_items),
                    "deleted_by_module": deleted_by_module,
                    "rejected_by_module": rejected_by_module,
                    "deleted_ids": [d["id"] for d in deleted_items],
                    "rejected_ids": [r["id"] for r in rejected_items],
                },
            )
        db.commit()

    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi khi dọn dẹp Thùng rác. Vui lòng thử lại sau.")

    if deleted_items and not rejected_items:
        msg = f"Đã dọn dẹp vĩnh viễn {len(deleted_items)} bản ghi quá {retention_days} ngày thành công."
    elif deleted_items and rejected_items:
        msg = f"Đã dọn dẹp {len(deleted_items)} bản ghi quá {retention_days} ngày. Giữ lại {len(rejected_items)} bản ghi do có ràng buộc bảo vệ dữ liệu."
    elif not deleted_items and rejected_items:
        msg = f"Không có bản ghi nào được xóa. {len(rejected_items)} bản ghi quá {retention_days} ngày đều có dữ liệu ràng buộc cần bảo vệ."
    else:
        msg = f"Không có bản ghi nào trong thùng rác quá {retention_days} ngày cần dọn dẹp."

    return {
        "ok": len(deleted_items) > 0 or len(rejected_items) == 0,
        "retention_days": retention_days,
        "cutoff_date": cutoff.isoformat(),
        "deleted_count": len(deleted_items),
        "rejected_count": len(rejected_items),
        "deleted_by_module": deleted_by_module,
        "rejected_by_module": rejected_by_module,
        "deleted_items": deleted_items,
        "rejected_items": rejected_items,
        "message": msg,
    }



