from fastapi import APIRouter

from .tuition_shared import *  # noqa: F401,F403
from .tuition_shared import (
    _attendance_period_summary,
    _chunked_in_values,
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
    _to_money,
)
from ..utils.time import vn_today

router = APIRouter()


@router.get("/reminders", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def list_tuition_reminders(
    status: Optional[str] = None,
    channel: Optional[str] = None,
    db: Session = Depends(get_db),
):
    query = db.query(TuitionReminder, Student).outerjoin(
        Student,
        Student.id == TuitionReminder.student_id,
    ).filter(TuitionReminder.deleted_at.is_(None))
    if status:
        query = query.filter(TuitionReminder.status == status)
    if channel:
        query = query.filter(TuitionReminder.channel == channel)
    rows = query.order_by(TuitionReminder.scheduled_for.desc(), TuitionReminder.id.desc()).limit(500).all()
    return [{
        "id": row.id,
        "invoice_id": row.invoice_id,
        "student_id": row.student_id,
        "reminder_type": row.reminder_type,
        "channel": row.channel,
        "scheduled_for": row.scheduled_for,
        "recipient": row.recipient,
        "subject": row.subject,
        "message": row.message,
        "status": row.status,
        "sent_at": row.sent_at,
        "provider_message_id": row.provider_message_id,
        "delivered_at": row.delivered_at,
        "read_at": row.read_at,
        "error": row.error,
        "student_name": student.full_name if student else None,
    } for row, student in rows]


@router.post("/reminders/preview", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def preview_tuition_reminder_queue(
    as_of: Optional[date] = None,
    db: Session = Depends(get_db),
):
    reference_date = as_of or vn_today()
    return {
        "as_of": reference_date,
        "start_day": 20,
        "items": preview_tuition_reminders(db, reference_date),
    }


@router.post("/reminders/generate", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def generate_tuition_reminder_queue(
    as_of: Optional[date] = None,
    channels: str = Query("in_app"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    requested = [item.strip().lower() for item in channels.split(",") if item.strip()]
    if not requested:
        requested = ["in_app"]
    invalid = sorted(set(requested) - SUPPORTED_CHANNELS)
    if invalid:
        raise HTTPException(status_code=400, detail=f"Kênh không hỗ trợ: {', '.join(invalid)}")
    reference_date = as_of or vn_today()
    result = generate_tuition_reminders(db, reference_date, requested)
    record_audit_event(
        db=db,
        user=current_user,
        action="tuition.reminders_generate",
        entity_type="tuition_reminders",
        entity_id=None,
        summary=f"Tạo hàng đợi nhắc học phí ngày {reference_date.isoformat()}",
        metadata=result,
    )
    db.commit()
    return result


@router.get("/zalo/status", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_zalo_integration_status():
    """Expose only safe Zalo capability metadata; never return credentials."""
    return zalo_status()


def _mask_notification_recipient(value: str | None) -> str | None:
    if not value:
        return None
    if len(value) <= 4:
        return "*" * len(value)
    return f"{'*' * (len(value) - 4)}{value[-4:]}"


@router.post("/reminders/{id}/send", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def send_tuition_reminder(
    id: int,
    data: SendReminderRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Preview or send one queued Zalo tuition reminder.

    Real delivery is opt-in and requires a granted parent consent flag plus
    configured provider credentials. The default dry-run path never calls
    an external service, which keeps local and desktop environments safe.
    """
    reminder = db.query(TuitionReminder).filter(
        TuitionReminder.id == id,
        TuitionReminder.deleted_at.is_(None),
        TuitionReminder.channel == "zalo",
    ).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhắc học phí Zalo.")

    student = db.query(Student).filter(Student.id == reminder.student_id, Student.deleted_at.is_(None)).first()
    invoice = db.query(TuitionInvoice).filter(TuitionInvoice.id == reminder.invoice_id, TuitionInvoice.deleted_at.is_(None)).first()
    if not student or not invoice or float(invoice.remaining or 0) <= 0:
        raise HTTPException(status_code=409, detail="Khoản học phí không còn hợp lệ để gửi thông báo.")
    cls = db.query(Class_).filter(Class_.id == invoice.class_id, Class_.deleted_at.is_(None)).first()

    zalo_uid = (student.parent_zalo_uid or "").strip() or None
    phone = None if zalo_uid else ((student.parent_phone or "").strip() or None)
    consent = (student.parent_consent_status or "unknown").strip().lower()
    if consent != "granted":
        raise HTTPException(status_code=409, detail="Phụ huynh chưa được xác nhận đồng ý nhận thông báo Zalo.")
    if not zalo_uid and not phone:
        raise HTTPException(status_code=409, detail="Học sinh chưa có Zalo UID hoặc số điện thoại phụ huynh.")

    due_date = invoice.due_date or reminder_period_end(invoice.period)
    template_data = {
        "parent_name": student.parent_name or student.father_name or student.mother_name or "Anh/chị",
        "student_name": student.full_name,
        "student_code": student.code,
        "class_name": cls.name if cls else "",
        "period": invoice.period,
        "total_due": f"{float(invoice.total_due or 0):,.0f} đ",
        "total_paid": f"{float(invoice.total_paid or 0):,.0f} đ",
        "remaining": f"{float(invoice.remaining or 0):,.0f} đ",
        "due_date": due_date.isoformat() if due_date else "",
    }
    if data and data.dry_run:
        return {
            "ok": True,
            "status": "preview",
            "provider": "zalo",
            "recipient": _mask_notification_recipient(zalo_uid or phone),
            "recipient_type": "uid" if zalo_uid else "phone",
            "template_data": template_data,
            "message": reminder.message,
        }

    try:
        result = send_template_message(phone=phone, zalo_uid=zalo_uid, template_data=template_data)
    except ZaloProviderError as exc:
        reminder.status = "blocked" if not zalo_status()["configured"] else "failed"
        reminder.error = str(exc)
        db.commit()
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    reminder.status = "sent"
    reminder.sent_at = utc_now()
    reminder.provider_message_id = result.provider_message_id
    reminder.error = None
    record_audit_event(
        db=db,
        user=current_user,
        action="tuition.reminder_send",
        entity_type="tuition_reminder",
        entity_id=reminder.id,
        summary=f"Gửi nhắc học phí Zalo cho {student.code}",
        metadata={"provider": "zalo", "provider_message_id": result.provider_message_id},
    )
    db.commit()
    return {
        "ok": True,
        "status": reminder.status,
        "provider": "zalo",
        "provider_message_id": reminder.provider_message_id,
        "message": "Đã gửi thông báo Zalo.",
    }

@router.get("/debts", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_debts(
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    invoices = db.query(TuitionInvoice).join(
        Student, Student.id == TuitionInvoice.student_id
    ).join(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionInvoice.deleted_at.is_(None),
        TuitionInvoice.remaining > 0,
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
    ).order_by(TuitionInvoice.id.desc()).all()

    invoice_ids = [inv.id for inv in invoices]
    paid_by_invoice: dict[int, Decimal] = {}
    for chunk in _chunked_in_values(invoice_ids):
        rows = db.query(
            TuitionPayment.invoice_id,
            func.coalesce(func.sum(TuitionPayment.amount), 0),
        ).filter(
            TuitionPayment.invoice_id.in_(chunk),
            TuitionPayment.deleted_at.is_(None),
        ).group_by(TuitionPayment.invoice_id).all()
        for inv_id, paid_sum in rows:
            paid_by_invoice[inv_id] = _to_money(paid_sum)

    today = vn_today()
    computed_debts: list[tuple[TuitionInvoice, Decimal, Decimal, Optional[date], str]] = []

    for invoice in invoices:
        total_due = _to_money(invoice.total_due)
        total_paid = paid_by_invoice.get(invoice.id, Decimal("0.00"))
        remaining = (total_due - total_paid).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        if remaining <= Decimal("0.00"):
            continue
        try:
            _, period_end = _period_bounds(invoice.period)
        except (TypeError, ValueError):
            period_end = None
        effective_due_date = invoice.due_date or period_end
        if effective_due_date and effective_due_date < today:
            effective_status = "overdue"
        elif total_paid > Decimal("0.00"):
            effective_status = "partial"
        else:
            effective_status = "unpaid"

        computed_debts.append((invoice, total_paid, remaining, effective_due_date, effective_status))

    paged_debts = computed_debts[skip:skip + limit]
    paged_student_ids = {inv.student_id for inv, *_ in paged_debts}
    paged_class_ids = {inv.class_id for inv, *_ in paged_debts}

    students_by_id: dict[int, Student] = {}
    for chunk in _chunked_in_values(paged_student_ids):
        for student in db.query(Student).filter(Student.id.in_(chunk)).all():
            students_by_id[student.id] = student
    classes_by_id: dict[int, Class_] = {}
    for chunk in _chunked_in_values(paged_class_ids):
        for cls in db.query(Class_).filter(Class_.id.in_(chunk)).all():
            classes_by_id[cls.id] = cls

    debt_invoices = []
    for invoice, total_paid, remaining, effective_due_date, effective_status in paged_debts:
        student = students_by_id.get(invoice.student_id)
        cls = classes_by_id.get(invoice.class_id)
        debt_invoices.append({
            "id": invoice.id,
            "student_id": invoice.student_id,
            "class_id": invoice.class_id,
            "period": invoice.period,
            "base_amount": float(invoice.base_amount or 0),
            "discount": float(invoice.discount or 0),
            "surcharge": float(invoice.surcharge or 0),
            "total_due": float(invoice.total_due or 0),
            "total_paid": float(total_paid),
            "remaining": float(remaining),
            "due_date": effective_due_date,
            "status": effective_status,
            "notes": invoice.notes,
            "created_at": invoice.created_at,
            "updated_at": invoice.updated_at,
            "student_name": student.full_name if student else None,
            "student_code": student.code if student else None,
            "parent_phone": student.parent_phone if student else None,
            "class_name": cls.name if cls else None,
            "class_code": cls.code if cls else None,
        })
    return debt_invoices
