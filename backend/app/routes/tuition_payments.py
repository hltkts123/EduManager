from fastapi import APIRouter

from .settings import get_organization_settings_dict
from .tuition_shared import *  # noqa: F401,F403
from .tuition_shared import (
    Decimal,
    _acquire_payment_write_lock,
    _attendance_period_summary,
    _enrich_payments,
    _ensure_external_reference_available,
    _get_active_invoice,
    _invoice_charge_details,
    _lock_query_for_update,
    _mask_notification_recipient,
    _notice_payload,
    _payment_intent_payload,
    _payment_metadata,
    _payment_payload,
    _payment_receipt,
    _period_bounds,
    _period_data_summary,
    _recalculate_invoice,
    _receipt_number_value,
    _template_payload,
    _to_money,
    utc_to_vn,
)

router = APIRouter()


@router.delete("/payments/{id}", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def delete_payment(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        db_payment = _lock_query_for_update(
            db.query(TuitionPayment).filter(
                TuitionPayment.id == id,
                TuitionPayment.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not db_payment:
            raise HTTPException(status_code=404, detail="Giao dịch thanh toán không tồn tại")

        db_payment.deleted_at = utc_now()

        # Void any payment intent linked to this deleted payment so replay cannot return a soft-deleted row
        db.query(TuitionPaymentIntent).filter(
            TuitionPaymentIntent.payment_id == db_payment.id,
            TuitionPaymentIntent.deleted_at.is_(None),
        ).update({TuitionPaymentIntent.status: "voided"}, synchronize_session=False)

        # Recalculate invoice after payment deletion
        inv = _lock_query_for_update(
            db.query(TuitionInvoice).filter(TuitionInvoice.id == db_payment.invoice_id),
            db,
        ).first()
        if inv:
            _recalculate_invoice(inv, db)

        record_audit_event(
            db,
            actor,
            'tuition.payment_delete',
            'payment',
            id,
            f'Xóa thanh toán {db_payment.amount}',
            {"invoice_id": db_payment.invoice_id, "amount": float(_to_money(db_payment.amount or 0))},
        )
        db.commit()
        return {"ok": True}
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        logger.error(f"Lỗi xóa giao dịch thanh toán #{id}: {exc}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Không thể xóa giao dịch thanh toán.")


@router.get("/payments", response_model=List[PaymentResponse], dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_payments(
    invoice_id: int | None = None,
    student_id: int | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db)
):
    query = db.query(TuitionPayment).join(
        TuitionInvoice, TuitionInvoice.id == TuitionPayment.invoice_id
    ).filter(
        TuitionPayment.deleted_at.is_(None),
        TuitionInvoice.deleted_at.is_(None),
    )
    if invoice_id:
        query = query.filter(TuitionPayment.invoice_id == invoice_id)
    if student_id:
        query = query.filter(TuitionPayment.student_id == student_id)
    rows = query.order_by(TuitionPayment.payment_date.desc(), TuitionPayment.id.desc()).offset(skip).limit(limit).all()
    return _enrich_payments(db, rows)


@router.get("/payments/reconciliation", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_payment_reconciliation(
    status: Optional[str] = None,
    provider: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    """Return the payment ledger with reconciliation totals for finance staff."""
    query = db.query(TuitionPayment).join(
        TuitionInvoice, TuitionInvoice.id == TuitionPayment.invoice_id
    ).filter(
        TuitionPayment.deleted_at.is_(None),
        TuitionInvoice.deleted_at.is_(None),
    )
    if status:
        query = query.filter(TuitionPayment.reconciliation_status == status)
    if provider:
        query = query.filter(TuitionPayment.provider == provider)

    total_count = query.count()
    total_amount = _to_money(
        query.with_entities(func.coalesce(func.sum(TuitionPayment.amount), 0)).scalar() or 0
    )
    reconciled_count = query.filter(TuitionPayment.reconciliation_status == "reconciled").count()
    pending_count = query.filter(TuitionPayment.reconciliation_status.in_(["pending", "manual"])).count()

    payments = query.order_by(
        TuitionPayment.payment_date.desc(), TuitionPayment.id.desc()
    ).offset(skip).limit(limit).all()
    totals = {
        "count": total_count,
        "amount": float(total_amount),
        "reconciled_count": reconciled_count,
        "pending_count": pending_count,
    }
    return {"data": _enrich_payments(db, payments), "totals": totals}


@router.post("/payments/reconcile", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def reconcile_payment(
    data: PaymentReconcileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        payment = _lock_query_for_update(
            db.query(TuitionPayment).join(
                TuitionInvoice, TuitionInvoice.id == TuitionPayment.invoice_id
            ).filter(
                TuitionPayment.id == data.payment_id,
                TuitionPayment.deleted_at.is_(None),
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not payment:
            raise HTTPException(status_code=404, detail="Giao dịch thanh toán không tồn tại")
        if data.confirmed_amount is not None and _to_money(data.confirmed_amount) != _to_money(payment.amount):
            raise HTTPException(status_code=400, detail="Số tiền đối soát không khớp với giao dịch đã ghi nhận")
        external_reference = data.external_reference.strip()
        if not external_reference:
            raise HTTPException(status_code=400, detail="Mã giao dịch đối soát không được để trống")
        _ensure_external_reference_available(db, external_reference, excluding_payment_id=payment.id)

        _payment_metadata(payment)
        payment.external_reference = external_reference
        payment.provider = (data.provider or payment.provider or payment.method).strip()
        payment.reconciliation_status = "reconciled"
        payment.reconciled_at = utc_now()
        db.flush()
        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment_reconcile",
            entity_type="payment",
            entity_id=payment.id,
            summary=f"Đối soát khoản thu {payment.receipt_number}",
            metadata={"external_reference": payment.external_reference, "provider": payment.provider},
        )
        db.commit()
        db.refresh(payment)
        return _enrich_payments(db, [payment])[0]
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Mã giao dịch ngoài đã được đối soát cho một khoản thu khác")
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        logger.error(f"Lỗi đối soát thanh toán #{data.payment_id}: {exc}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Không thể đối soát giao dịch thanh toán.")


@router.get("/payments/{id}/receipt", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_payment_receipt(id: int, db: Session = Depends(get_db)):
    payment = db.query(TuitionPayment).filter(
        TuitionPayment.id == id,
        TuitionPayment.deleted_at.is_(None),
    ).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Giao dịch thanh toán không tồn tại")
    invoice = db.query(TuitionInvoice).filter(
        TuitionInvoice.id == payment.invoice_id,
        TuitionInvoice.deleted_at.is_(None),
    ).first()
    student = db.query(Student).filter(Student.id == payment.student_id).first()
    cls = db.query(Class_).filter(Class_.id == invoice.class_id).first() if invoice else None
    if not invoice or not student:
        raise HTTPException(status_code=409, detail="Không đủ dữ liệu để lập biên lai")
    org = get_organization_settings_dict(db)
    return _payment_receipt(payment, invoice, student, cls, organization=org)


@router.get("/payments/{id}/receipt/html", response_class=HTMLResponse, dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_payment_receipt_html(id: int, db: Session = Depends(get_db)):
    """Return a standalone printable receipt that can be saved as PDF."""
    payment = db.query(TuitionPayment).filter(
        TuitionPayment.id == id,
        TuitionPayment.deleted_at.is_(None),
    ).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Giao dịch thanh toán không tồn tại")
    invoice = db.query(TuitionInvoice).filter(
        TuitionInvoice.id == payment.invoice_id,
        TuitionInvoice.deleted_at.is_(None),
    ).first()
    student = db.query(Student).filter(Student.id == payment.student_id).first()
    cls = db.query(Class_).filter(Class_.id == invoice.class_id).first() if invoice else None
    if not invoice or not student:
        raise HTTPException(status_code=409, detail="Không đủ dữ liệu để lập biên lai")

    org = get_organization_settings_dict(db)
    center_name = escape(str(org.get("center_name") or "EduManager"))
    org_meta_parts = []
    if org.get("hotline"):
        org_meta_parts.append(f"ĐT: {escape(str(org['hotline']))}")
    if org.get("address"):
        org_meta_parts.append(escape(str(org["address"])))
    org_meta_html = (
        f'<div class="org-meta">{" · ".join(org_meta_parts)}</div>'
        if org_meta_parts
        else ""
    )
    bank_rows_html = ""
    if org.get("bank_account_number"):
        bank_parts = [f"STK: {escape(str(org['bank_account_number']))}"]
        if org.get("bank_name"):
            bank_parts.append(escape(str(org["bank_name"])))
        if org.get("bank_account_holder"):
            bank_parts.append(escape(str(org["bank_account_holder"])))
        bank_rows_html = f'<div class="row"><span class="label">Tài khoản trung tâm</span><span class="value">{" · ".join(bank_parts)}</span></div>'
    method_map = {
        "cash": "Tiền mặt",
        "transfer": "Chuyển khoản",
        "momo": "Ví điện tử / QR Code",
        "online": "Thanh toán online",
        "other": "Khác",
    }
    amount = f"{float(payment.amount or 0):,.0f}".replace(",", ".")
    payment_date = utc_to_vn(payment.payment_date).strftime("%d/%m/%Y %H:%M") if payment.payment_date else "-"
    receipt_number = escape(str(_receipt_number_value(payment)))
    student_name = escape(student.full_name or "Học sinh")
    student_code = escape(student.code or "")
    class_name = escape(cls.name if cls else "")
    period = escape(invoice.period or "")
    method = escape(method_map.get(payment.method, payment.method or "Khác"))
    content = escape(payment.content or "-")
    reconciliation = "Đã đối soát" if payment.reconciliation_status == "reconciled" else "Chờ đối soát"

    document = f"""<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>Biên lai {receipt_number}</title>
<style>
@page {{ size: A5; margin: 16mm; }}
body {{ font-family: Arial, sans-serif; color: #172033; margin: 0; }}
.receipt {{ max-width: 620px; margin: 0 auto; }}
h1, h2 {{ text-align: center; margin: 0; }} h1 {{ font-size: 22px; }} h2 {{ font-size: 19px; margin-top: 24px; }}
.org-meta {{ text-align: center; color: #475467; font-size: 12px; margin-top: 6px; }}
.code {{ text-align: center; color: #667085; margin: 10px 0 28px; font-family: monospace; }}
.row {{ display: flex; justify-content: space-between; gap: 24px; border-bottom: 1px solid #e7ebf2; padding: 10px 0; }}
.label {{ color: #667085; }} .value {{ font-weight: 700; text-align: right; }}
.total {{ font-size: 19px; color: #087443; }} .note {{ margin-top: 30px; text-align: center; color: #667085; font-size: 12px; }}
@media print {{ .receipt {{ max-width: none; }} }}
</style></head><body><main class="receipt">
<h1>{center_name}</h1>{org_meta_html}<h2>BIÊN LAI THU HỌC PHÍ</h2><div class="code">Mã: {receipt_number}</div>
<div class="row"><span class="label">Học sinh</span><span class="value">{student_name} ({student_code})</span></div>
<div class="row"><span class="label">Lớp / kỳ</span><span class="value">{class_name} · {period}</span></div>
<div class="row"><span class="label">Số tiền thu</span><span class="value total">{amount} đ</span></div>
<div class="row"><span class="label">Phương thức</span><span class="value">{method}</span></div>
<div class="row"><span class="label">Ngày thanh toán</span><span class="value">{payment_date}</span></div>
<div class="row"><span class="label">Trạng thái đối soát</span><span class="value">{reconciliation}</span></div>
<div class="row"><span class="label">Nội dung</span><span class="value">{content}</span></div>
{bank_rows_html}
<p class="note">Lưu hành nội bộ. Cảm ơn bạn đã đồng hành cùng trung tâm!</p>
</main></body></html>"""
    return HTMLResponse(
        content=document,
        headers={"Content-Disposition": f'inline; filename="bien-lai-{payment.id}.html"'},
    )

@router.post("/payment-intents", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_payment_intent(
    data: PaymentIntentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        invoice = _lock_query_for_update(
            db.query(TuitionInvoice).filter(
                TuitionInvoice.id == data.invoice_id,
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")
        _recalculate_invoice(invoice, db)
        intent_amount = _to_money(data.amount)
        if intent_amount > _to_money(invoice.remaining):
            raise HTTPException(status_code=400, detail="Số tiền tạo yêu cầu vượt quá công nợ còn lại")
        student = db.query(Student).filter(Student.id == invoice.student_id, Student.deleted_at.is_(None)).first()
        if not student:
            raise HTTPException(status_code=404, detail="Học sinh không tồn tại")
        intent = TuitionPaymentIntent(
            invoice_id=invoice.id,
            student_id=student.id,
            amount=intent_amount,
            provider=data.provider.strip(),
            token=secrets.token_urlsafe(24),
            status="pending",
            expires_at=utc_now() + timedelta(minutes=data.expires_in_minutes),
            created_by=actor_id,
        )
        db.add(intent)
        db.flush()
        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment_intent_create",
            entity_type="payment_intent",
            entity_id=intent.id,
            summary=f"Tạo yêu cầu thanh toán {float(intent_amount):,.0f} đ cho HĐ #{invoice.id}",
            metadata={"invoice_id": invoice.id, "amount": float(intent_amount), "provider": intent.provider},
        )
        db.commit()
        db.refresh(intent)
        return _payment_intent_payload(intent, invoice, student)
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        logger.error(f"Lỗi tạo yêu cầu thanh toán cho HĐ #{data.invoice_id}: {exc}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Không thể tạo yêu cầu thanh toán.")


@router.get("/payment-intents/{token}")
def get_payment_intent(token: str, db: Session = Depends(get_db)):
    intent = db.query(TuitionPaymentIntent).filter(
        TuitionPaymentIntent.token == token,
        TuitionPaymentIntent.deleted_at.is_(None),
    ).first()
    if not intent:
        raise HTTPException(status_code=404, detail="Yêu cầu thanh toán không tồn tại")
    invoice = db.query(TuitionInvoice).filter(
        TuitionInvoice.id == intent.invoice_id,
        TuitionInvoice.deleted_at.is_(None),
    ).first()
    student = db.query(Student).filter(Student.id == intent.student_id).first()
    if not invoice or not student:
        raise HTTPException(status_code=409, detail="Yêu cầu thanh toán thiếu dữ liệu hóa đơn")
    return _payment_intent_payload(intent, invoice, student)


@router.post("/payment-intents/{token}/mark-paid", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def mark_payment_intent_paid(
    token: str,
    data: PaymentIntentMarkPaidRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        intent = _lock_query_for_update(
            db.query(TuitionPaymentIntent).filter(
                TuitionPaymentIntent.token == token,
                TuitionPaymentIntent.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not intent:
            raise HTTPException(status_code=404, detail="Yêu cầu thanh toán không tồn tại")
        if intent.status == "paid" and intent.payment_id:
            payment = db.query(TuitionPayment).filter(
                TuitionPayment.id == intent.payment_id,
                TuitionPayment.deleted_at.is_(None),
            ).first()
            if payment:
                return _enrich_payments(db, [payment])[0]
            raise HTTPException(status_code=409, detail="Giao dịch thanh toán gắn với yêu cầu này đã bị hủy")
        if intent.status != "pending":
            raise HTTPException(status_code=400, detail=f"Yêu cầu thanh toán đang ở trạng thái {intent.status}")
        if intent.expires_at and intent.expires_at < utc_now():
            intent.status = "expired"
            db.commit()
            raise HTTPException(status_code=400, detail="Yêu cầu thanh toán đã hết hạn")
        intent_amount = _to_money(intent.amount)
        if data.confirmed_amount is not None and _to_money(data.confirmed_amount) != intent_amount:
            raise HTTPException(status_code=400, detail="Số tiền thanh toán không khớp yêu cầu")

        claimed = db.query(TuitionPaymentIntent).filter(
            TuitionPaymentIntent.id == intent.id,
            TuitionPaymentIntent.status == "pending",
        ).update({"status": "processing"}, synchronize_session=False)
        if claimed != 1:
            raise HTTPException(status_code=409, detail="Yêu cầu thanh toán đang được xử lý hoặc đã hoàn tất")

        invoice = _lock_query_for_update(
            db.query(TuitionInvoice).filter(
                TuitionInvoice.id == intent.invoice_id,
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")
        _recalculate_invoice(invoice, db)
        if intent_amount > _to_money(invoice.remaining):
            raise HTTPException(status_code=400, detail="Công nợ đã thay đổi, số tiền thanh toán vượt quá phần còn lại")
        external_reference = data.external_reference.strip()
        if not external_reference:
            raise HTTPException(status_code=400, detail="Mã giao dịch đối soát không được để trống")
        _ensure_external_reference_available(db, external_reference)
        payment = TuitionPayment(
            invoice_id=invoice.id,
            student_id=intent.student_id,
            amount=intent_amount,
            method="online",
            content=f"Thanh toán online kỳ {invoice.period}",
            payment_date=utc_now(),
            recorded_by=actor_id,
            external_reference=external_reference,
            provider=intent.provider,
            reconciliation_status="reconciled",
            reconciled_at=utc_now(),
        )
        db.add(payment)
        db.flush()
        _payment_metadata(payment)
        _recalculate_invoice(invoice, db, allow_overpayment=False)
        intent.status = "paid"
        intent.external_reference = external_reference
        intent.payment_id = payment.id
        intent.paid_at = utc_now()
        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment_intent_paid",
            entity_type="payment",
            entity_id=payment.id,
            summary=f"Xác nhận thanh toán online {float(intent_amount):,.0f} đ cho HĐ #{invoice.id}",
            metadata={"intent_id": intent.id, "external_reference": external_reference, "provider": intent.provider},
        )
        db.commit()
        db.refresh(payment)
        return _enrich_payments(db, [payment])[0]
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Mã giao dịch ngoài đã được đối soát cho một khoản thu khác")
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong tuition.py (mark_payment_intent_paid): {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi xác nhận thanh toán trực tuyến. Vui lòng thử lại sau.")

@router.post("/payments", response_model=PaymentResponse, dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_payment(payment: PaymentCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        inv = _lock_query_for_update(
            db.query(TuitionInvoice).filter(
                TuitionInvoice.id == payment.invoice_id,
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not inv:
            raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")

        db.refresh(inv)
        _recalculate_invoice(inv, db)

        # Cross-student payment protection
        if payment.student_id != inv.student_id:
            raise HTTPException(status_code=400, detail="Mã học sinh không khớp với thông tin trên hóa đơn")

        st = db.query(Student).filter(Student.id == payment.student_id, Student.deleted_at.is_(None)).first()
        if not st:
            raise HTTPException(status_code=404, detail="Học sinh không tồn tại")

        payment_amount = _to_money(payment.amount)
        inv_remaining = _to_money(inv.remaining)

        if payment_amount <= Decimal("0.00"):
            raise HTTPException(status_code=400, detail="Số tiền thanh toán phải lớn hơn 0")

        if inv_remaining <= Decimal("0.00"):
            raise HTTPException(status_code=400, detail="Hóa đơn này đã được thanh toán hoàn tất")

        if payment_amount > inv_remaining:
            raise HTTPException(
                status_code=400,
                detail=f"Số tiền thanh toán ({float(payment_amount):,.0f} đ) không được vượt quá số tiền còn nợ ({float(inv_remaining):,.0f} đ)"
            )

        db_payment = TuitionPayment(
            invoice_id=payment.invoice_id,
            student_id=payment.student_id,
            amount=payment_amount,
            method=payment.method,
            content=payment.content,
            notes=payment.notes,
            payment_date=utc_now(),
            recorded_by=actor_id,
        )
        db.add(db_payment)

        _recalculate_invoice(inv, db, allow_overpayment=False)

        db.flush()
        _payment_metadata(db_payment)
        db.flush()
        db.refresh(db_payment)
        record_audit_event(db, actor, 'tuition.payment_create', 'payment', db_payment.id, f'Tạo thanh toán {db_payment.amount} cho hóa đơn {inv.id}', {'amount': str(db_payment.amount)})
        db.commit()
        return _enrich_payments(db, [db_payment])[0]
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong tuition.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi ghi nhận thanh toán. Vui lòng thử lại sau.")
