from fastapi import APIRouter

from .tuition_shared import *  # noqa: F401,F403
from .tuition_shared import (
    _attendance_period_summary,
    _ensure_external_reference_available,
    _get_active_invoice,
    _invoice_charge_details,
    _mask_notification_recipient,
    _notice_payload,
    _payment_intent_payload,
    _payment_metadata,
    _payment_payload,
    _payment_receipt,
    _period_bounds,
    _period_data_summary,
    _recalculate_invoice,
    _template_payload,
)

router = APIRouter()


@router.get("/message-templates", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def list_message_templates(db: Session = Depends(get_db)):
    items = db.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.deleted_at.is_(None),
        TuitionMessageTemplate.is_active.is_(True),
    ).order_by(TuitionMessageTemplate.is_default.desc(), TuitionMessageTemplate.name.asc(), TuitionMessageTemplate.id.asc()).all()

    from ..services.tuition_messages import DEFAULT_TUITION_TEMPLATES

    existing_categories = {item.category for item in items}
    payload = [_template_payload(item) for item in items]
    now = utc_now()
    for idx, tpl in enumerate(DEFAULT_TUITION_TEMPLATES):
        if tpl["category"] in existing_categories:
            continue
        payload.append({
            "id": -(idx + 1),
            "name": tpl["name"],
            "category": tpl["category"],
            "content": tpl["content"],
            "is_default": True,
            "is_active": True,
            "created_at": now,
            "updated_at": now,
        })
    return payload


@router.post("/message-templates", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_message_template(
    data: MessageTemplateCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unknown = validate_template_content(data.content)
    if unknown:
        raise HTTPException(status_code=422, detail=f"Biến mẫu không được hỗ trợ: {', '.join(unknown)}")
    if data.is_default:
        db.query(TuitionMessageTemplate).filter(
            TuitionMessageTemplate.category == data.category,
            TuitionMessageTemplate.deleted_at.is_(None),
        ).update({"is_default": False}, synchronize_session=False)
    template = TuitionMessageTemplate(
        name=data.name.strip(),
        category=data.category.strip(),
        content=data.content,
        is_default=data.is_default,
        is_active=True,
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(template)
    db.flush()
    record_audit_event(db, current_user, "tuition.message_template_create", "tuition_message_template", template.id, f"Tạo mẫu tin {template.name}")
    db.commit()
    db.refresh(template)
    return _template_payload(template)


@router.put("/message-templates/{template_id}", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def update_message_template(
    template_id: int,
    data: MessageTemplateUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    template = db.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.id == template_id,
        TuitionMessageTemplate.deleted_at.is_(None),
    ).first()
    if not template:
        raise HTTPException(status_code=404, detail="Không tìm thấy mẫu tin học phí.")
    if data.content is not None:
        unknown = validate_template_content(data.content)
        if unknown:
            raise HTTPException(status_code=422, detail=f"Biến mẫu không được hỗ trợ: {', '.join(unknown)}")
    next_category = data.category or template.category
    if data.is_default:
        db.query(TuitionMessageTemplate).filter(
            TuitionMessageTemplate.id != template.id,
            TuitionMessageTemplate.category == next_category,
            TuitionMessageTemplate.deleted_at.is_(None),
        ).update({"is_default": False}, synchronize_session=False)
    for field in ("name", "category", "content", "is_default", "is_active"):
        value = getattr(data, field)
        if value is not None:
            setattr(template, field, value.strip() if isinstance(value, str) else value)
    template.updated_by = current_user.id
    record_audit_event(db, current_user, "tuition.message_template_update", "tuition_message_template", template.id, f"Cập nhật mẫu tin {template.name}")
    db.commit()
    db.refresh(template)
    return _template_payload(template)


@router.delete("/message-templates/{template_id}", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def delete_message_template(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    template = db.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.id == template_id,
        TuitionMessageTemplate.deleted_at.is_(None),
    ).first()
    if not template:
        raise HTTPException(status_code=404, detail="Không tìm thấy mẫu tin học phí.")
    if template.is_default:
        raise HTTPException(status_code=409, detail="Không thể xóa mẫu mặc định; hãy tắt hoặc tạo mẫu khác thay thế.")
    template.deleted_at = utc_now()
    template.is_active = False
    record_audit_event(db, current_user, "tuition.message_template_delete", "tuition_message_template", template.id, f"Xóa mẫu tin {template.name}")
    db.commit()
    return {"ok": True}


@router.post("/message-templates/restore-defaults", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def restore_default_message_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Re-enable existing defaults without overwriting customized content.
    ensure_default_templates(db)
    db.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.is_default.is_(True),
        TuitionMessageTemplate.deleted_at.is_(None),
    ).update({"is_active": True, "updated_by": current_user.id}, synchronize_session=False)
    record_audit_event(db, current_user, "tuition.message_templates_restore_defaults", "tuition_message_templates", None, "Khôi phục mẫu tin mặc định")
    db.commit()
    return {"ok": True, "items": list_message_templates(db)}


def _create_notice_history(
    data: NoticeHistoryCreate,
    db: Session,
    current_user: User,
    *,
    students_by_id: Optional[dict[int, Student]] = None,
    active_template_ids: Optional[set[int]] = None,
) -> TuitionNoticeHistory:
    if data.status not in NOTICE_STATUSES:
        raise HTTPException(status_code=422, detail="Trạng thái báo phí không hợp lệ.")
    if students_by_id is not None:
        student = students_by_id.get(data.student_id)
    else:
        student = db.query(Student).filter(Student.id == data.student_id, Student.deleted_at.is_(None)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh đang hoạt động.")
    if data.template_id is not None:
        if active_template_ids is not None:
            template_ok = data.template_id in active_template_ids
        else:
            template_ok = db.query(TuitionMessageTemplate.id).filter(
                TuitionMessageTemplate.id == data.template_id,
                TuitionMessageTemplate.deleted_at.is_(None),
                TuitionMessageTemplate.is_active.is_(True),
            ).first() is not None
        if not template_ok:
            raise HTTPException(status_code=404, detail="Không tìm thấy mẫu tin đang hoạt động.")
    now = utc_now()
    notice = TuitionNoticeHistory(
        student_id=student.id,
        period=data.period,
        template_id=data.template_id,
        created_by=current_user.id,
        student_code_snapshot=student.code or "",
        student_name_snapshot=student.full_name or "",
        parent_name_snapshot=student.parent_name or student.father_name or student.mother_name,
        content=data.content,
        status=data.status,
        note=data.note,
        copied_at=now if data.status in {"copied", "sent_manual", "paid"} else None,
        sent_manually_at=now if data.status in {"sent_manual", "paid"} else None,
        paid_at=now if data.status == "paid" else None,
    )
    db.add(notice)
    if students_by_id is None:
        db.flush()
    return notice


@router.post("/notices/history", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_notice_history(
    data: NoticeHistoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notice = _create_notice_history(data, db, current_user)
    record_audit_event(db, current_user, "tuition.notice_history_create", "tuition_notice", notice.id, f"Lưu báo phí thủ công cho {notice.student_name_snapshot}", {"period": notice.period, "status": notice.status})
    db.commit()
    db.refresh(notice)
    return _notice_payload(notice)


@router.post("/notices/history/bulk", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_notice_history_bulk(
    data: NoticeHistoryBulkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    student_ids = {item.student_id for item in data.items}
    template_ids = {item.template_id for item in data.items if item.template_id is not None}
    students_by_id = {
        st.id: st
        for st in db.query(Student).filter(Student.id.in_(student_ids), Student.deleted_at.is_(None)).all()
    } if student_ids else {}
    active_template_ids = {
        row[0]
        for row in db.query(TuitionMessageTemplate.id).filter(
            TuitionMessageTemplate.id.in_(template_ids),
            TuitionMessageTemplate.deleted_at.is_(None),
            TuitionMessageTemplate.is_active.is_(True),
        ).all()
    } if template_ids else set()

    notices = [
        _create_notice_history(
            item,
            db,
            current_user,
            students_by_id=students_by_id,
            active_template_ids=active_template_ids,
        )
        for item in data.items
    ]
    db.flush()
    record_audit_event(db, current_user, "tuition.notice_history_bulk_create", "tuition_notice", None, f"Lưu {len(notices)} báo phí thủ công", {"count": len(notices)})
    db.commit()
    return {"count": len(notices), "items": [_notice_payload(item) for item in notices]}


@router.get("/notices/history", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def list_notice_history(
    period: Optional[str] = None,
    student_id: Optional[int] = None,
    status: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(TuitionNoticeHistory).filter(TuitionNoticeHistory.deleted_at.is_(None))
    if period:
        query = query.filter(TuitionNoticeHistory.period == period)
    if student_id:
        query = query.filter(TuitionNoticeHistory.student_id == student_id)
    if status:
        if status not in NOTICE_STATUSES:
            raise HTTPException(status_code=422, detail="Trạng thái báo phí không hợp lệ.")
        query = query.filter(TuitionNoticeHistory.status == status)
    return [_notice_payload(item) for item in query.order_by(TuitionNoticeHistory.created_at.desc(), TuitionNoticeHistory.id.desc()).limit(limit).all()]


@router.patch("/notices/history/{notice_id}", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def update_notice_history(
    notice_id: int,
    data: NoticeHistoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notice = db.query(TuitionNoticeHistory).filter(
        TuitionNoticeHistory.id == notice_id,
        TuitionNoticeHistory.deleted_at.is_(None),
    ).first()
    if not notice:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch sử báo phí.")
    if data.status is not None:
        if data.status not in NOTICE_STATUSES:
            raise HTTPException(status_code=422, detail="Trạng thái báo phí không hợp lệ.")
        notice.status = data.status
        now = utc_now()
        if data.status in {"copied", "sent_manual", "paid"} and not notice.copied_at:
            notice.copied_at = now
        if data.status in {"sent_manual", "paid"} and not notice.sent_manually_at:
            notice.sent_manually_at = now
        if data.status == "paid" and not notice.paid_at:
            notice.paid_at = now
    if data.content is not None:
        notice.content = data.content
    if data.note is not None:
        notice.note = data.note
    record_audit_event(db, current_user, "tuition.notice_history_update", "tuition_notice", notice.id, f"Cập nhật trạng thái báo phí {notice.id}", {"status": notice.status})
    db.commit()
    db.refresh(notice)
    return _notice_payload(notice)
