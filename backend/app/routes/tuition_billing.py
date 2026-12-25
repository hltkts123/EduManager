from fastapi import APIRouter

from .tuition_shared import *  # noqa: F401,F403
from .tuition_shared import (
    BulkInvoicePaymentRequest,
    BulkPaymentRequest,
    BulkVoidPaymentRequest,
    Decimal,
    InvoiceUpdate,
    _acquire_payment_write_lock,
    _attendance_period_summary,
    _chunked_in_values,
    _enrich_invoices,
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
    _preload_invoice_charge_context,
    _recalculate_invoice,
    _template_payload,
    _to_money,
)
from ..services.tuition_calculator import (
    build_cutoff_notes,
    format_cutoff_suffix,
    parse_cutoff_tag,
    previous_period,
    _parse_id_list,
    _tag_float,
    _tag_int,
)

router = APIRouter()


def _validate_cutoff_day_or_400(cutoff_day) -> Optional[int]:
    """Accept None (standard mode) or an int cutoff day between 1 and 31."""
    if cutoff_day is None:
        return None
    if isinstance(cutoff_day, bool) or not isinstance(cutoff_day, int) or not (1 <= cutoff_day <= 31):
        raise HTTPException(status_code=400, detail="Ngày chốt học phí phải là số nguyên từ 1 đến 31.")
    return cutoff_day


def _cutoff_item_fields(meta: Optional[dict]) -> dict:
    """Bulk preview fields derived from a cutoff invoice tag (or none)."""
    if not meta:
        return {
            "actual_count": None,
            "projected_count": None,
            "deducted_count": None,
            "deduction_amount": 0.0,
            "billing_mode": "standard",
        }
    deduction_amount = _tag_float(meta, "deduct_amt")
    if deduction_amount is None:
        deduction_amount = 0.0
    return {
        "actual_count": _tag_int(meta, "actual", 0),
        "projected_count": _tag_int(meta, "proj", 0),
        "deducted_count": _tag_int(meta, "deduct", 0),
        "deduction_amount": deduction_amount,
        "billing_mode": "cutoff_20",
    }


@router.post("/period-data/preview", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def preview_period_data(
    data: PeriodDataRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền quản lý dữ liệu kỳ học.")
    return _period_data_summary(db, data.period)


@router.post("/period-data/archive", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def archive_period_data(
    data: PeriodDataRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền lưu trữ dữ liệu kỳ học.")
    if not data.include_tuition and not data.include_attendance:
        raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một loại dữ liệu cần lưu trữ.")
    if not data.confirm or data.confirmation.strip().upper() != "LƯU TRỮ KỲ HỌC":
        raise HTTPException(status_code=400, detail='Vui lòng nhập chính xác "LƯU TRỮ KỲ HỌC" để xác nhận.')

    try:
        start_date, end_date = _period_bounds(data.period)
        now = utc_now()
        archived = {"invoices": 0, "payments": 0, "attendance": 0}

        if data.include_tuition:
            invoice_ids = [invoice_id for (invoice_id,) in db.query(TuitionInvoice.id).filter(
                TuitionInvoice.period == data.period,
                TuitionInvoice.deleted_at.is_(None),
            ).all()]
            for chunk in _chunked_in_values(invoice_ids):
                archived["payments"] += db.query(TuitionPayment).filter(
                    TuitionPayment.invoice_id.in_(chunk),
                    TuitionPayment.deleted_at.is_(None),
                ).update({TuitionPayment.deleted_at: now}, synchronize_session=False)
                archived["invoices"] += db.query(TuitionInvoice).filter(
                    TuitionInvoice.id.in_(chunk),
                    TuitionInvoice.deleted_at.is_(None),
                ).update({TuitionInvoice.deleted_at: now}, synchronize_session=False)

        if data.include_attendance:
            attendance_ids = [attendance_id for (attendance_id,) in db.query(Attendance.id).join(
                Lesson, Lesson.id == Attendance.lesson_id
            ).filter(
                Attendance.deleted_at.is_(None),
                Lesson.deleted_at.is_(None),
                Lesson.date >= start_date,
                Lesson.date <= end_date,
            ).all()]
            for chunk in _chunked_in_values(attendance_ids):
                archived["attendance"] += db.query(Attendance).filter(
                    Attendance.id.in_(chunk),
                    Attendance.deleted_at.is_(None),
                ).update({Attendance.deleted_at: now}, synchronize_session=False)

        record_audit_event(
            db=db,
            user=current_user,
            action="admin.archive_period_data",
            entity_type="period",
            entity_id=None,
            summary=f"Lưu trữ dữ liệu kỳ học {data.period}",
            metadata={"period": data.period, "archived": archived},
        )
        db.commit()
        return {"ok": True, "message": f"Đã lưu trữ dữ liệu kỳ học {data.period}.", "archived": archived}
    except Exception as exc:
        db.rollback()
        logger.error(f"Lỗi lưu trữ dữ liệu kỳ học {data.period}: {exc}", exc_info=True)
        raise HTTPException(status_code=500, detail="Không thể lưu trữ dữ liệu kỳ học.")


@router.post("/period-data/restore", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def restore_period_data(
    data: PeriodDataRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền khôi phục dữ liệu kỳ học.")
    if not data.include_tuition and not data.include_attendance:
        raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một loại dữ liệu cần khôi phục.")
    if not data.confirm:
        raise HTTPException(status_code=400, detail="Vui lòng xác nhận khôi phục dữ liệu.")

    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        start_date, end_date = _period_bounds(data.period)
        restored = {"invoices": 0, "payments": 0, "attendance": 0}
        skipped = {"invoices": 0, "payments": 0, "attendance": 0}

        if data.include_tuition:
            active_invoice_keys = {
                (sid, cid)
                for sid, cid in db.query(TuitionInvoice.student_id, TuitionInvoice.class_id).filter(
                    TuitionInvoice.period == data.period,
                    TuitionInvoice.deleted_at.is_(None),
                ).all()
            }
            deleted_invoices = db.query(TuitionInvoice).filter(
                TuitionInvoice.period == data.period,
                TuitionInvoice.deleted_at.isnot(None),
            ).order_by(TuitionInvoice.id.desc()).all()

            candidate_sids = {inv.student_id for inv in deleted_invoices}
            candidate_cids = {inv.class_id for inv in deleted_invoices}
            active_student_ids: set[int] = set()
            for chunk in _chunked_in_values(candidate_sids):
                active_student_ids.update(
                    sid for (sid,) in db.query(Student.id).filter(
                        Student.id.in_(chunk),
                        Student.deleted_at.is_(None),
                    ).all()
                )
            active_class_ids: set[int] = set()
            for chunk in _chunked_in_values(candidate_cids):
                active_class_ids.update(
                    cid for (cid,) in db.query(Class_.id).filter(
                        Class_.id.in_(chunk),
                        Class_.deleted_at.is_(None),
                    ).all()
                )

            restorable_invoices: list[TuitionInvoice] = []
            seen_keys = set(active_invoice_keys)
            for inv in deleted_invoices:
                key = (inv.student_id, inv.class_id)
                if inv.student_id not in active_student_ids or inv.class_id not in active_class_ids or key in seen_keys:
                    skipped["invoices"] += 1
                    continue
                seen_keys.add(key)
                restorable_invoices.append(inv)

            if restorable_invoices:
                active_ext_refs = {
                    ref for (ref,) in db.query(TuitionPayment.external_reference).filter(
                        TuitionPayment.deleted_at.is_(None),
                        TuitionPayment.external_reference.isnot(None),
                    ).all()
                }
                restorable_by_id = {inv.id: inv for inv in restorable_invoices}
                archived_ts_by_inv = {inv.id: inv.deleted_at for inv in restorable_invoices}
                restorable_ids = list(restorable_by_id.keys())

                # Load deleted payments for restorable invoices in chunks and restore ONLY
                # payments archived together with their invoice (matching deleted_at timestamp),
                # never resurrecting payments explicitly voided before archival.
                candidate_payments: list[TuitionPayment] = []
                for chunk in _chunked_in_values(restorable_ids):
                    candidate_payments.extend(
                        db.query(TuitionPayment).filter(
                            TuitionPayment.invoice_id.in_(chunk),
                            TuitionPayment.deleted_at.isnot(None),
                        ).order_by(TuitionPayment.id.asc()).all()
                    )

                for inv in restorable_invoices:
                    inv.deleted_at = None
                    restored["invoices"] += 1

                for pay in candidate_payments:
                    inv_archived_at = archived_ts_by_inv.get(pay.invoice_id)
                    if inv_archived_at is None or pay.deleted_at != inv_archived_at:
                        skipped["payments"] += 1
                        continue
                    if pay.external_reference and pay.external_reference in active_ext_refs:
                        raise HTTPException(
                            status_code=409,
                            detail=f"Không thể khôi phục vì mã đối soát '{pay.external_reference}' đang được sử dụng bởi giao dịch khác.",
                        )
                    if pay.external_reference:
                        active_ext_refs.add(pay.external_reference)
                    pay.deleted_at = None
                    restored["payments"] += 1

                db.flush()
                for inv in restorable_invoices:
                    _recalculate_invoice(inv, db)

        if data.include_attendance:
            deleted_atts = db.query(Attendance).join(
                Lesson, Lesson.id == Attendance.lesson_id
            ).filter(
                Attendance.deleted_at.isnot(None),
                Lesson.date >= start_date,
                Lesson.date <= end_date,
            ).order_by(Attendance.id.desc()).all()

            att_lids = {att.lesson_id for att in deleted_atts}
            att_sids = {att.student_id for att in deleted_atts}
            active_lesson_ids: set[int] = set()
            for chunk in _chunked_in_values(att_lids):
                active_lesson_ids.update(
                    lid for (lid,) in db.query(Lesson.id).filter(
                        Lesson.id.in_(chunk),
                        Lesson.deleted_at.is_(None),
                    ).all()
                )
            active_att_student_ids: set[int] = set()
            for chunk in _chunked_in_values(att_sids):
                active_att_student_ids.update(
                    sid for (sid,) in db.query(Student.id).filter(
                        Student.id.in_(chunk),
                        Student.deleted_at.is_(None),
                    ).all()
                )
            active_att_keys: set[tuple[int, int]] = set()
            for chunk in _chunked_in_values(att_lids):
                active_att_keys.update(
                    (lid, sid)
                    for lid, sid in db.query(Attendance.lesson_id, Attendance.student_id).filter(
                        Attendance.lesson_id.in_(chunk),
                        Attendance.deleted_at.is_(None),
                    ).all()
                )

            restorable_att_ids: list[int] = []
            seen_att_keys = set(active_att_keys)
            for att in deleted_atts:
                key = (att.lesson_id, att.student_id)
                if (
                    att.lesson_id not in active_lesson_ids
                    or att.student_id not in active_att_student_ids
                    or key in seen_att_keys
                ):
                    skipped["attendance"] += 1
                    continue
                seen_att_keys.add(key)
                restorable_att_ids.append(att.id)

            for chunk in _chunked_in_values(restorable_att_ids):
                restored["attendance"] += db.query(Attendance).filter(
                    Attendance.id.in_(chunk),
                    Attendance.deleted_at.isnot(None),
                ).update({Attendance.deleted_at: None}, synchronize_session=False)

        record_audit_event(
            db=db,
            user=actor,
            action="admin.restore_period_data",
            entity_type="period",
            entity_id=None,
            summary=f"Khôi phục dữ liệu kỳ học {data.period}",
            metadata={"period": data.period, "restored": restored, "skipped": skipped},
        )
        db.commit()
        return {
            "ok": True,
            "message": f"Đã khôi phục dữ liệu kỳ học {data.period}.",
            "restored": restored,
            "skipped": skipped,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        logger.error(f"Lỗi khôi phục dữ liệu kỳ học {data.period}: {exc}", exc_info=True)
        raise HTTPException(status_code=500, detail="Không thể khôi phục dữ liệu kỳ học.")

@router.post("/invoices/preview-bulk", response_model=BulkPreviewResponse, dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def preview_bulk_invoices(data: BulkPreviewRequest, db: Session = Depends(get_db)):
    cutoff_day = _validate_cutoff_day_or_400(data.cutoff_day)
    if data.class_id:
        cls_check = db.query(Class_).filter(Class_.id == data.class_id, Class_.deleted_at.is_(None)).first()
        if not cls_check:
            raise HTTPException(status_code=404, detail="Không tìm thấy thông tin lớp học")
        if (data.base_amount is None or data.base_amount <= 0) and (cls_check.default_fee is None or cls_check.default_fee <= 0):
            raise HTTPException(
                status_code=400,
                detail=f"Lớp '{cls_check.name}' chưa có học phí mặc định và không có đơn giá được cung cấp. Vui lòng nhập mức học phí."
            )

    query = db.query(StudentClass, Student, Class_).join(
        Student, Student.id == StudentClass.student_id
    ).join(
        Class_, Class_.id == StudentClass.class_id
    ).filter(
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        StudentClass.deleted_at.is_(None),
        StudentClass.status == "active"
    )
    
    if data.class_id:
        query = query.filter(StudentClass.class_id == data.class_id)
        
    enrollments = query.order_by(Student.code, Class_.code).all()

    existing_query = db.query(TuitionInvoice).filter(
        TuitionInvoice.period == data.period,
        TuitionInvoice.deleted_at.is_(None),
    )
    if data.class_id:
        existing_query = existing_query.filter(TuitionInvoice.class_id == data.class_id)
    existing_by_key = {
        (inv.student_id, inv.class_id): inv
        for inv in existing_query.order_by(TuitionInvoice.id.asc()).all()
    }

    items = []
    new_count = 0
    existing_count = 0
    total_amount = 0.0

    for sc, st, cls in enrollments:
        if (data.base_amount is None or data.base_amount <= 0) and (cls.default_fee is None or cls.default_fee <= 0):
            if data.class_id is not None:
                raise HTTPException(
                    status_code=400,
                    detail=f"Lớp '{cls.name}' chưa có học phí mặc định và không có đơn giá được cung cấp. Vui lòng nhập mức học phí."
                )
            continue

        try:
            calc = calculate_student_tuition(db, st.id, cls, data.period, data.base_amount, cutoff_day=cutoff_day)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

        existing = existing_by_key.get((st.id, cls.id))

        if existing:
            existing_count += 1
            existing_fields = _cutoff_item_fields(parse_cutoff_tag(existing.notes))
            items.append(BulkPreviewItem(
                student_id=st.id,
                student_code=st.code,
                student_name=st.full_name,
                class_id=cls.id,
                class_code=cls.code,
                class_name=cls.name,
                fee_type=calc["fee_type"],
                unit_price=calc["unit_price"],
                chargeable_count=calc["chargeable_count"],
                calculated_amount=float(existing.total_due),
                calculation_basis=calc["calculation_basis"],
                exists=True,
                existing_invoice_id=existing.id,
                status="already_exists",
                **existing_fields
            ))
        else:
            new_count += 1
            total_amount += calc["calculated_amount"]
            items.append(BulkPreviewItem(
                student_id=st.id,
                student_code=st.code,
                student_name=st.full_name,
                class_id=cls.id,
                class_code=cls.code,
                class_name=cls.name,
                fee_type=calc["fee_type"],
                unit_price=calc["unit_price"],
                chargeable_count=calc["chargeable_count"],
                calculated_amount=calc["calculated_amount"],
                calculation_basis=calc["calculation_basis"],
                exists=False,
                existing_invoice_id=None,
                status="will_create",
                actual_count=calc.get("actual_count"),
                projected_count=calc.get("projected_count"),
                deducted_count=calc.get("deducted_count"),
                deduction_amount=float(calc.get("deduction_amount") or 0.0),
                billing_mode=calc.get("billing_mode") or "standard",
            ))
            
    return BulkPreviewResponse(
        period=data.period,
        total_enrollments=len(enrollments),
        new_invoices_count=new_count,
        existing_invoices_count=existing_count,
        total_projected_amount=total_amount,
        items=items
    )

@router.post("/invoices/bulk-create", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
@router.post("/bulk-create", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def bulk_create_invoices(
    data: InvoiceBulkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, period_end = _period_bounds(data.period)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Kỳ thu phí không hợp lệ. Vui lòng dùng định dạng YYYY-MM.")
    cutoff_day = _validate_cutoff_day_or_400(data.cutoff_day)
    effective_due_date = data.due_date or period_end

    if data.class_id:
        cls = db.query(Class_).filter(Class_.id == data.class_id, Class_.deleted_at.is_(None)).first()
        if not cls:
            raise HTTPException(status_code=404, detail="Không tìm thấy thông tin lớp học")
        if (data.base_amount is None or data.base_amount <= 0) and (cls.default_fee is None or cls.default_fee <= 0):
            raise HTTPException(
                status_code=400,
                detail=f"Lớp '{cls.name}' chưa có học phí mặc định và không có đơn giá được cung cấp. Vui lòng nhập mức học phí."
            )
        class_label = f"lớp {cls.name}"
    else:
        class_label = "tất cả các lớp"
        
    query = db.query(StudentClass, Student, Class_).join(
        Student, Student.id == StudentClass.student_id
    ).join(
        Class_, Class_.id == StudentClass.class_id
    ).filter(
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        StudentClass.deleted_at.is_(None),
        StudentClass.status == "active"
    )
    
    if data.class_id:
        query = query.filter(StudentClass.class_id == data.class_id)
        
    enrollments = query.all()
    if not enrollments:
        return {
            "message": f"Không có học sinh nào đang hoạt động trong {class_label} để lập hóa đơn",
            "count": 0,
            "created_count": 0,
            "already_exists": 0
        }
    
    count = 0
    already_exists = 0
    skipped_count = 0
    skipped_classes: list[str] = []
    skipped_class_set: set[str] = set()
    total_created_amount = Decimal("0.00")

    existing_query = db.query(TuitionInvoice.student_id, TuitionInvoice.class_id).filter(
        TuitionInvoice.period == data.period,
        TuitionInvoice.deleted_at.is_(None),
    )
    if data.class_id:
        existing_query = existing_query.filter(TuitionInvoice.class_id == data.class_id)
    existing_keys = {(sid, cid) for sid, cid in existing_query.all()}

    for sc, st, cls in enrollments:
        if (st.id, cls.id) not in existing_keys:
            if (data.base_amount is None or data.base_amount <= 0) and (cls.default_fee is None or cls.default_fee <= 0):
                if data.class_id is not None:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Lớp '{cls.name}' chưa có học phí mặc định và không có đơn giá được cung cấp. Vui lòng nhập mức học phí."
                    )
                skipped_count += 1
                if cls.name not in skipped_class_set:
                    skipped_class_set.add(cls.name)
                    skipped_classes.append(cls.name)
                continue

            try:
                calc = calculate_student_tuition(db, st.id, cls, data.period, data.base_amount, cutoff_day=cutoff_day)
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))

            fee = _to_money(calc["calculated_amount"])
            is_cutoff = cutoff_day is not None and calc.get("billing_mode") == "cutoff_20"
            if is_cutoff:
                discount = _to_money(calc.get("deduction_amount") or 0)
                total_due = max(Decimal("0.00"), fee - discount)
                suffix = (data.notes or "").strip() or format_cutoff_suffix(
                    calc, calc["fee_type"], previous_period(data.period)
                )
                invoice_notes = build_cutoff_notes(
                    cutoff=calc.get("cutoff_day") or cutoff_day,
                    actual=calc.get("actual_count") or 0,
                    projected=calc.get("projected_count") or 0,
                    deducted=calc.get("deducted_count") or 0,
                    deduct_amount=float(discount),
                    deducted_ids=calc.get("deducted_lesson_ids") or [],
                    projected_ids=calc.get("projected_lesson_ids") or [],
                    suffix=suffix,
                    unit_price=calc.get("unit_price"),
                )
            else:
                discount = Decimal("0.00")
                total_due = fee
                invoice_notes = data.notes

            initial_status = "paid" if total_due <= Decimal("0.00") else "unpaid"
            inv = TuitionInvoice(
                student_id=st.id,
                class_id=cls.id,
                period=data.period,
                base_amount=fee,
                discount=discount,
                surcharge=Decimal("0.00"),
                total_due=total_due,
                total_paid=Decimal("0.00"),
                remaining=total_due,
                due_date=effective_due_date,
                notes=invoice_notes,
                status=initial_status,
            )
            try:
                # Flush inside a savepoint so a concurrent request that won
                # the active-invoice unique index does not abort the whole
                # bulk operation.
                with db.begin_nested():
                    db.add(inv)
                    db.flush()
            except IntegrityError:
                raced_invoice = _get_active_invoice(db, st.id, cls.id, data.period)
                if raced_invoice:
                    already_exists += 1
                    existing_keys.add((st.id, cls.id))
                    continue
                raise HTTPException(
                    status_code=409,
                    detail=f"Không thể tạo hóa đơn cho {st.full_name}: dữ liệu đã thay đổi. Vui lòng thử lại.",
                )

            existing_keys.add((st.id, cls.id))
            count += 1
            total_created_amount += total_due
        else:
            already_exists += 1

    if count > 0:
        record_audit_event(
            db=db,
            user=current_user,
            action="tuition.invoice_bulk_create",
            entity_type="period",
            entity_id=data.class_id,
            summary=f"Tạo hàng loạt {count} hóa đơn kỳ {data.period} ({class_label})",
            metadata={
                "period": data.period,
                "class_id": data.class_id,
                "created_count": count,
                "already_exists": already_exists,
                "total_created_amount": float(total_created_amount),
            },
        )
    db.commit()

    total_created_float = float(total_created_amount)
    if count == 0 and already_exists > 0 and skipped_count == 0:
        return {
            "message": f"Tất cả {already_exists} học sinh trong {class_label} đã có hóa đơn cho kỳ {data.period}",
            "count": 0,
            "created_count": 0,
            "already_exists": already_exists,
            "skipped_count": 0,
            "skipped_classes": [],
            "total_created_amount": 0
        }

    msg = f"Đã tạo thành công {count} hóa đơn học phí kỳ {data.period} cho {class_label} (Tổng: {total_created_float:,.0f} đ)!"
    if already_exists > 0:
        msg += f" ({already_exists} học sinh đã có hóa đơn từ trước, đã bỏ qua trùng)"
    if skipped_count > 0:
        msg += f" (Bỏ qua {skipped_count} ghi danh từ lớp chưa có học phí mặc định: {', '.join(skipped_classes)})"

    return {
        "message": msg,
        "count": count,
        "created_count": count,
        "already_exists": already_exists,
        "skipped_count": skipped_count,
        "skipped_classes": skipped_classes,
        "total_created_amount": total_created_float,
    }


@router.post("/periods/sync", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def sync_tuition_period(
    period: str = Query(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    class_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Explicit write endpoint to recalculate/backfill tuition invoices for one period."""
    changed = sync_tuition_for_period(db, period, class_id)
    if changed:
        record_audit_event(
            db=db,
            user=current_user,
            action="tuition.period_sync",
            entity_type="period",
            entity_id=class_id,
            summary=f"Đồng bộ học phí kỳ {period}",
            metadata={"period": period, "class_id": class_id},
        )
        db.commit()
    return {"ok": True, "period": period, "class_id": class_id, "updated": bool(changed)}


@router.get("/students/summary", dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_students_tuition_summary(
    period: Optional[str] = None,
    class_id: Optional[int] = None,
    search: Optional[str] = None,
    status: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db)
):
    query = db.query(Student).filter(Student.deleted_at.is_(None))
    if search:
        s = f"%{search.strip()}%"
        query = query.filter(
            (Student.full_name.ilike(s)) |
            (Student.code.ilike(s)) |
            (Student.student_phone.ilike(s)) |
            (Student.parent_phone.ilike(s))
        )

    students = query.order_by(Student.code).all()
    all_classes = {c.id: c for c in db.query(Class_).filter(Class_.deleted_at.is_(None)).all()}

    student_ids = [st.id for st in students]
    sc_by_student: dict[int, list[StudentClass]] = {sid: [] for sid in student_ids}
    invoices_by_student: dict[int, list[TuitionInvoice]] = {sid: [] for sid in student_ids}
    all_matched_invoices: list[TuitionInvoice] = []

    for offset in range(0, len(student_ids), 500):
        chunk = student_ids[offset:offset + 500]
        for sc in db.query(StudentClass).filter(
            StudentClass.student_id.in_(chunk),
            StudentClass.status == "active",
            StudentClass.deleted_at.is_(None),
        ).all():
            sc_by_student.setdefault(sc.student_id, []).append(sc)

        inv_query = db.query(TuitionInvoice).filter(
            TuitionInvoice.student_id.in_(chunk),
            TuitionInvoice.deleted_at.is_(None),
        )
        if period:
            inv_query = inv_query.filter(TuitionInvoice.period == period)
        if class_id:
            inv_query = inv_query.filter(TuitionInvoice.class_id == class_id)
        for inv in inv_query.order_by(TuitionInvoice.period.desc(), TuitionInvoice.id.asc()).all():
            invoices_by_student.setdefault(inv.student_id, []).append(inv)
            all_matched_invoices.append(inv)

    # Deduplicate legacy duplicate active rows read-only (keep oldest id per student/class/period)
    deduped_invoices_for_context: list[TuitionInvoice] = []
    for sid, inv_list in invoices_by_student.items():
        seen_keys: set[tuple[int, int, str]] = set()
        deduped: list[TuitionInvoice] = []
        for inv in inv_list:
            key = (inv.student_id, inv.class_id, inv.period)
            if key in seen_keys:
                continue
            seen_keys.add(key)
            deduped.append(inv)
        invoices_by_student[sid] = deduped
        deduped_invoices_for_context.extend(deduped)

    charge_context = _preload_invoice_charge_context(db, deduped_invoices_for_context, all_classes)

    results = []
    for st in students:
        sc_list = sc_by_student.get(st.id, [])

        classes_enrolled = []
        enrolled_class_ids = set()
        for sc in sc_list:
            if sc.class_id in all_classes:
                c = all_classes[sc.class_id]
                classes_enrolled.append({
                    "id": c.id,
                    "code": c.code,
                    "name": c.name,
                    "fee": c.default_fee
                })
                enrolled_class_ids.add(c.id)

        invoices = invoices_by_student.get(st.id, [])

        if class_id and class_id not in enrolled_class_ids and not any(inv.class_id == class_id for inv in invoices):
            continue

        inv_details = []
        total_due = Decimal("0.00")
        total_paid = Decimal("0.00")
        total_remaining = Decimal("0.00")

        for inv in invoices:
            cls = all_classes.get(inv.class_id)
            cls_name = cls.name if cls else f"Lớp #{inv.class_id}"
            cls_code = cls.code if cls else f"LH{inv.class_id:03d}"
            inv_base = _to_money(inv.base_amount or 0)
            inv_discount = _to_money(inv.discount or 0)
            inv_surcharge = _to_money(inv.surcharge or 0)
            inv_due = _to_money(inv.total_due or 0)
            inv_paid = _to_money(inv.total_paid or 0)
            inv_remaining = _to_money(inv.remaining or 0)
            total_due += inv_due
            total_paid += inv_paid
            total_remaining += inv_remaining
            breakdown = _invoice_charge_details(db, inv, cls, preloaded_context=charge_context)

            inv_details.append({
                "id": inv.id,
                "class_id": inv.class_id,
                "class_code": cls_code,
                "class_name": cls_name,
                "period": inv.period,
                "base_amount": float(inv_base),
                "discount": float(inv_discount),
                "surcharge": float(inv_surcharge),
                "total_due": float(inv_due),
                "total_paid": float(inv_paid),
                "remaining": float(inv_remaining),
                "status": inv.status,
                "due_date": str(inv.due_date) if inv.due_date else None,
                "notes": inv.notes,
                "fee_type": breakdown["fee_type"],
                "unit_price": breakdown["unit_price"],
                "billing_note": breakdown["billing_note"],
                "charge_details": breakdown["charge_details"],
                "billing_mode": breakdown.get("billing_mode", "standard"),
                "actual_count": breakdown.get("actual_count"),
                "projected_count": breakdown.get("projected_count"),
                "deducted_count": breakdown.get("deducted_count"),
                "deduction_amount": breakdown.get("deduction_amount"),
            })

        if not inv_details:
            overall_status = "no_invoice"
        elif total_remaining <= Decimal("0.00"):
            overall_status = "paid"
        elif total_paid > Decimal("0.00"):
            overall_status = "partial"
        else:
            overall_status = "unpaid"

        if status and status != "all":
            if status != overall_status:
                continue

        results.append({
            "student_id": st.id,
            "student_code": st.code,
            "student_name": st.full_name,
            "grade": st.grade,
            "student_phone": st.student_phone or st.parent_phone or "",
            "parent_phone": st.parent_phone or "",
            "parent_name": st.parent_name or st.father_name or st.mother_name or "",
            "parent_consent_status": st.parent_consent_status or "unknown",
            "classes": classes_enrolled,
            "invoices": inv_details,
            "invoice_count": len(inv_details),
            "total_due": float(total_due),
            "total_paid": float(total_paid),
            "total_remaining": float(total_remaining),
            "overall_status": overall_status
        })

    return results[skip:skip + limit]

@router.post("/payments/consolidated", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_consolidated_payment(
    data: ConsolidatedPaymentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        st = db.query(Student).filter(Student.id == data.student_id, Student.deleted_at.is_(None)).first()
        if not st:
            raise HTTPException(status_code=404, detail="Không tìm thấy thông tin học sinh")

        if data.invoice_id:
            invoices = _lock_query_for_update(
                db.query(TuitionInvoice).filter(
                    TuitionInvoice.id == data.invoice_id,
                    TuitionInvoice.student_id == data.student_id,
                    TuitionInvoice.deleted_at.is_(None),
                ),
                db,
            ).all()
            if not invoices:
                invoice = db.query(TuitionInvoice).filter(
                    TuitionInvoice.id == data.invoice_id,
                    TuitionInvoice.deleted_at.is_(None),
                ).first()
                if invoice:
                    raise HTTPException(status_code=400, detail="Hóa đơn không thuộc học sinh được chọn")
                raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")
        else:
            inv_query = db.query(TuitionInvoice).filter(
                TuitionInvoice.student_id == data.student_id,
                TuitionInvoice.deleted_at.is_(None),
            )
            if data.period:
                inv_query = inv_query.filter(TuitionInvoice.period == data.period)
            invoices = _lock_query_for_update(
                inv_query.order_by(
                    case((TuitionInvoice.due_date.is_(None), 1), else_=0).asc(),
                    TuitionInvoice.due_date.asc(),
                    TuitionInvoice.id.asc(),
                ),
                db,
            ).all()

        # Rebuild denormalized totals from active payment rows before
        # allocating money. This prevents stale values from causing an
        # underpayment, overpayment, or wrong invoice status.
        synchronized_invoices = []
        for inv in invoices:
            db.refresh(inv)
            _recalculate_invoice(inv, db)
            if _to_money(inv.remaining) > Decimal("0.00"):
                synchronized_invoices.append(inv)

        if not synchronized_invoices:
            raise HTTPException(status_code=400, detail="Học sinh không có khoản nợ học phí nào cần thanh toán")

        invoices = synchronized_invoices
        requested_amount = _to_money(data.amount)
        total_debt = sum((_to_money(inv.remaining) for inv in invoices), Decimal("0.00"))
        if requested_amount > total_debt:
            raise HTTPException(
                status_code=400,
                detail=f"Số tiền thanh toán ({float(requested_amount):,.0f} đ) vượt quá tổng công nợ của học sinh ({float(total_debt):,.0f} đ)"
            )

        remaining_pay = requested_amount
        created_payments = []
        now = utc_now()

        for inv in invoices:
            if remaining_pay <= Decimal("0.00"):
                break
            inv_rem = _to_money(inv.remaining)
            pay_for_this = min(remaining_pay, inv_rem)
            if pay_for_this <= Decimal("0.00"):
                continue

            payment = TuitionPayment(
                invoice_id=inv.id,
                student_id=st.id,
                amount=pay_for_this,
                method=data.method,
                content=data.content or f"Thanh toán học phí {inv.period} lớp #{inv.class_id}",
                notes=data.notes,
                payment_date=now,
                recorded_by=actor_id,
            )
            db.add(payment)
            _recalculate_invoice(inv, db, allow_overpayment=False)
            _payment_metadata(payment)

            remaining_pay -= pay_for_this
            created_payments.append({
                "payment_id": payment.id,
                "receipt_number": payment.receipt_number,
                "invoice_id": inv.id,
                "period": inv.period,
                "paid_amount": float(pay_for_this),
                "new_remaining": float(_to_money(inv.remaining)),
                "status": inv.status
            })

        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment_consolidated",
            entity_type="student",
            entity_id=st.id,
            summary=f"Thu học phí tổng hợp {float(requested_amount):,.0f} đ cho {st.full_name}",
            metadata={
                "student_id": st.id,
                "amount": float(requested_amount),
                "method": data.method,
                "invoice_ids": [item["invoice_id"] for item in created_payments],
                "details": created_payments,
            },
        )
        db.commit()
        return {
            "message": f"Đã ghi nhận thanh toán {float(requested_amount):,.0f} đ thành công cho học sinh {st.full_name} ({st.code})",
            "payments_count": len(created_payments),
            "details": created_payments
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong tuition.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi ghi nhận thanh toán tổng hợp. Vui lòng thử lại sau.")


@router.post("/payments/bulk", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_bulk_payments(
    data: BulkPaymentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        unique_student_ids = list(dict.fromkeys(data.student_ids))
        now = utc_now()
        created_payments = []
        skipped = []
        paid_student_ids = set()
        total_collected = Decimal("0.00")

        for sid in unique_student_ids:
            st = db.query(Student).filter(Student.id == sid, Student.deleted_at.is_(None)).first()
            if not st:
                skipped.append({"student_id": sid, "reason": "Không tìm thấy học sinh"})
                continue

            invoices = _lock_query_for_update(
                db.query(TuitionInvoice).filter(
                    TuitionInvoice.student_id == sid,
                    TuitionInvoice.period == data.period,
                    TuitionInvoice.deleted_at.is_(None),
                ).order_by(
                    case((TuitionInvoice.due_date.is_(None), 1), else_=0).asc(),
                    TuitionInvoice.due_date.asc(),
                    TuitionInvoice.id.asc(),
                ),
                db,
            ).all()

            unpaid_invoices = []
            for inv in invoices:
                db.refresh(inv)
                _recalculate_invoice(inv, db)
                if _to_money(inv.remaining) > Decimal("0.00"):
                    unpaid_invoices.append(inv)

            if not unpaid_invoices:
                skipped.append({
                    "student_id": sid,
                    "student_name": st.full_name,
                    "reason": "Không còn nợ trong kỳ đã chọn",
                })
                continue

            for inv in unpaid_invoices:
                pay_for_this = _to_money(inv.remaining)
                if pay_for_this <= Decimal("0.00"):
                    continue
                payment = TuitionPayment(
                    invoice_id=inv.id,
                    student_id=st.id,
                    amount=pay_for_this,
                    method=data.method,
                    content=data.content or f"Thu học phí kỳ {data.period} - {st.full_name}",
                    notes=data.notes,
                    payment_date=now,
                    recorded_by=actor_id,
                )
                db.add(payment)
                _recalculate_invoice(inv, db, allow_overpayment=False)
                _payment_metadata(payment)

                paid_student_ids.add(st.id)
                total_collected += pay_for_this
                created_payments.append({
                    "payment_id": payment.id,
                    "receipt_number": payment.receipt_number,
                    "student_id": st.id,
                    "invoice_id": inv.id,
                    "period": inv.period,
                    "paid_amount": float(pay_for_this),
                    "new_remaining": float(_to_money(inv.remaining)),
                    "status": inv.status,
                })

        if not created_payments:
            db.rollback()
            raise HTTPException(status_code=400, detail="Không có học sinh nào còn nợ trong kỳ đã chọn")

        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment.bulk_create",
            entity_type="tuition_payment",
            summary=f"Thu học phí hàng loạt kỳ {data.period}: {len(paid_student_ids)} HS, {float(total_collected):,.0f} đ",
            metadata={
                "period": data.period,
                "method": data.method,
                "paid_students_count": len(paid_student_ids),
                "payments_count": len(created_payments),
                "total_amount": float(total_collected),
                "skipped_count": len(skipped),
            },
        )
        db.commit()
        return {
            "period": data.period,
            "paid_students_count": len(paid_student_ids),
            "payments_count": len(created_payments),
            "total_amount": float(total_collected),
            "skipped_count": len(skipped),
            "skipped": skipped,
            "details": created_payments,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi thu học phí hàng loạt: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi ghi nhận thu học phí hàng loạt. Vui lòng thử lại sau.")


@router.post("/payments/bulk-invoices", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_bulk_invoice_payments(
    data: BulkInvoicePaymentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        unique_invoice_ids = list(dict.fromkeys(data.invoice_ids))
        now = utc_now()
        created_payments = []
        skipped = []
        total_collected = Decimal("0.00")

        for inv_id in unique_invoice_ids:
            inv = _lock_query_for_update(
                db.query(TuitionInvoice).filter(
                    TuitionInvoice.id == inv_id,
                    TuitionInvoice.deleted_at.is_(None),
                ),
                db,
            ).first()
            if not inv:
                skipped.append({"invoice_id": inv_id, "reason": "Không tìm thấy hóa đơn"})
                continue

            db.refresh(inv)
            _recalculate_invoice(inv, db)
            pay_for_this = _to_money(inv.remaining)
            if pay_for_this <= Decimal("0.00"):
                skipped.append({"invoice_id": inv_id, "reason": "Hóa đơn đã thanh toán đủ"})
                continue

            st = db.query(Student).filter(Student.id == inv.student_id, Student.deleted_at.is_(None)).first()
            student_name = st.full_name if st else f"HS #{inv.student_id}"
            payment = TuitionPayment(
                invoice_id=inv.id,
                student_id=inv.student_id,
                amount=pay_for_this,
                method=data.method,
                content=data.content or f"Thu công nợ kỳ {inv.period} - {student_name}",
                notes=data.notes,
                payment_date=now,
                recorded_by=actor_id,
            )
            db.add(payment)
            _recalculate_invoice(inv, db, allow_overpayment=False)
            _payment_metadata(payment)

            total_collected += pay_for_this
            created_payments.append({
                "payment_id": payment.id,
                "receipt_number": payment.receipt_number,
                "invoice_id": inv.id,
                "student_id": inv.student_id,
                "period": inv.period,
                "paid_amount": float(pay_for_this),
                "new_remaining": float(_to_money(inv.remaining)),
                "status": inv.status,
            })

        if not created_payments:
            db.rollback()
            raise HTTPException(status_code=400, detail="Không có hóa đơn công nợ hợp lệ nào còn dư nợ.")

        record_audit_event(
            db=db,
            user=actor,
            action="tuition.bulk_invoice_payments",
            entity_type="tuition_payment",
            summary=f"Thu công nợ hàng loạt ({len(created_payments)} hóa đơn): {float(total_collected):,.0f} đ",
            metadata={
                "method": data.method,
                "paid_invoices_count": len(created_payments),
                "payments_count": len(created_payments),
                "total_amount": float(total_collected),
                "skipped_count": len(skipped),
            },
        )
        db.commit()
        return {
            "paid_invoices_count": len(created_payments),
            "payments_count": len(created_payments),
            "total_amount": float(total_collected),
            "skipped_count": len(skipped),
            "skipped": skipped,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi thu công nợ hàng loạt theo hóa đơn: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi ghi nhận thu công nợ hàng loạt. Vui lòng thử lại sau.")


@router.post("/payments/bulk-void", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def void_bulk_payments(
    data: BulkVoidPaymentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        unique_student_ids = list(dict.fromkeys(data.student_ids))
        now = utc_now()
        reason_text = (data.reason or "").strip() or None
        voided_payments = []
        skipped = []
        voided_student_ids = set()
        total_voided = Decimal("0.00")

        for sid in unique_student_ids:
            st = db.query(Student).filter(Student.id == sid, Student.deleted_at.is_(None)).first()
            if not st:
                skipped.append({"student_id": sid, "reason": "Không tìm thấy học sinh"})
                continue

            invoices = _lock_query_for_update(
                db.query(TuitionInvoice).filter(
                    TuitionInvoice.student_id == sid,
                    TuitionInvoice.period == data.period,
                    TuitionInvoice.deleted_at.is_(None),
                ),
                db,
            ).all()
            if not invoices:
                skipped.append({
                    "student_id": sid,
                    "student_name": st.full_name,
                    "reason": "Không có hóa đơn trong kỳ đã chọn",
                })
                continue

            inv_by_id = {inv.id: inv for inv in invoices}
            payments = _lock_query_for_update(
                db.query(TuitionPayment).filter(
                    TuitionPayment.invoice_id.in_(list(inv_by_id.keys())),
                    TuitionPayment.deleted_at.is_(None),
                ),
                db,
            ).all()

            if not payments:
                skipped.append({
                    "student_id": sid,
                    "student_name": st.full_name,
                    "reason": "Không có phiếu thu nào trong kỳ đã chọn",
                })
                continue

            payment_ids = [p.id for p in payments]
            db.query(TuitionPaymentIntent).filter(
                TuitionPaymentIntent.payment_id.in_(payment_ids),
                TuitionPaymentIntent.deleted_at.is_(None),
            ).update({TuitionPaymentIntent.status: "voided"}, synchronize_session=False)

            touched_invoice_ids = set()
            for payment in payments:
                payment.deleted_at = now
                amt = _to_money(payment.amount or 0)
                total_voided += amt
                voided_student_ids.add(st.id)
                touched_invoice_ids.add(payment.invoice_id)
                inv = inv_by_id.get(payment.invoice_id)
                voided_payments.append({
                    "payment_id": payment.id,
                    "receipt_number": payment.receipt_number,
                    "student_id": st.id,
                    "invoice_id": payment.invoice_id,
                    "period": inv.period if inv else data.period,
                    "amount": float(amt),
                })

            for inv_id in touched_invoice_ids:
                inv = inv_by_id.get(inv_id)
                if inv:
                    _recalculate_invoice(inv, db)

        if not voided_payments:
            db.rollback()
            raise HTTPException(status_code=400, detail="Không có phiếu thu hợp lệ nào trong kỳ đã chọn để hoàn thu")

        record_audit_event(
            db=db,
            user=actor,
            action="tuition.payment.bulk_void",
            entity_type="tuition_payment",
            summary=f"Hoàn thu kỳ {data.period}: {len(voided_student_ids)} HS, {float(total_voided):,.0f} đ",
            metadata={
                "period": data.period,
                "reason": reason_text,
                "voided_students_count": len(voided_student_ids),
                "voided_payments_count": len(voided_payments),
                "total_amount": float(total_voided),
                "skipped_count": len(skipped),
            },
        )
        db.commit()
        return {
            "period": data.period,
            "voided_students_count": len(voided_student_ids),
            "voided_payments_count": len(voided_payments),
            "total_amount": float(total_voided),
            "skipped_count": len(skipped),
            "skipped": skipped,
            "details": voided_payments,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi hoàn thu học phí hàng loạt: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Lỗi khi hoàn thu học phí. Vui lòng thử lại sau.")


@router.post("/invoices", response_model=InvoiceResponse, dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def create_invoice(
    invoice: InvoiceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, period_end = _period_bounds(invoice.period)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Kỳ thu phí không hợp lệ. Vui lòng dùng định dạng YYYY-MM.")
    cutoff_day = _validate_cutoff_day_or_400(invoice.cutoff_day)
    effective_due_date = invoice.due_date or period_end

    st = db.query(Student).filter(Student.id == invoice.student_id).first()
    if not st or st.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Không thể tạo hóa đơn học phí cho học sinh đã bị xóa hoặc không tồn tại.")

    cls = db.query(Class_).filter(Class_.id == invoice.class_id).first()
    if not cls or cls.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Không thể tạo hóa đơn học phí cho lớp học đã bị xóa hoặc không tồn tại.")

    existing = _get_active_invoice(db, invoice.student_id, invoice.class_id, invoice.period)
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Hóa đơn cho học sinh này và lớp học trong kỳ {invoice.period} đã tồn tại (HĐ #{existing.id}).",
        )

    if cutoff_day is not None and cls.fee_type in {"per_session", "per_period"}:
        # Cutoff mode: base_amount acts as the unit price override (same
        # semantics as bulk create); the engine computes the whole-month
        # base amount and the previous-period excused-absence deduction.
        try:
            calc = calculate_student_tuition(db, st.id, cls, invoice.period, invoice.base_amount, cutoff_day=cutoff_day)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
        base_amount = _to_money(calc["calculated_amount"])
        deduction_amt = _to_money(calc.get("deduction_amount") or 0)
        discount = deduction_amt + _to_money(invoice.discount or 0)
        surcharge = _to_money(invoice.surcharge or 0)
        total_due = max(Decimal("0.00"), base_amount - discount + surcharge)
        suffix = (invoice.notes or "").strip() or format_cutoff_suffix(
            calc, calc["fee_type"], previous_period(invoice.period)
        )
        invoice_notes = build_cutoff_notes(
            cutoff=calc.get("cutoff_day") or cutoff_day,
            actual=calc.get("actual_count") or 0,
            projected=calc.get("projected_count") or 0,
            deducted=calc.get("deducted_count") or 0,
            deduct_amount=float(deduction_amt),
            deducted_ids=calc.get("deducted_lesson_ids") or [],
            projected_ids=calc.get("projected_lesson_ids") or [],
            suffix=suffix,
            unit_price=calc.get("unit_price"),
        )
    else:
        base_amount = _to_money(invoice.base_amount)
        discount = _to_money(invoice.discount or 0)
        surcharge = _to_money(invoice.surcharge or 0)
        if discount > base_amount + surcharge:
            raise HTTPException(status_code=400, detail="Số tiền giảm giá không được vượt quá học phí cộng phụ phí")
        total_due = base_amount - discount + surcharge
        invoice_notes = invoice.notes

    initial_status = "paid" if total_due <= Decimal("0.00") else "unpaid"
    db_invoice = TuitionInvoice(
        student_id=invoice.student_id,
        class_id=invoice.class_id,
        period=invoice.period,
        base_amount=base_amount,
        discount=discount,
        surcharge=surcharge,
        total_due=total_due,
        total_paid=Decimal("0.00"),
        remaining=total_due,
        due_date=effective_due_date,
        notes=invoice_notes,
        status=initial_status,
    )
    try:
        with db.begin_nested():
            db.add(db_invoice)
            db.flush()
        record_audit_event(
            db=db,
            user=current_user,
            action="tuition.invoice_create",
            entity_type="invoice",
            entity_id=db_invoice.id,
            summary=f"Tạo hóa đơn #{db_invoice.id} kỳ {invoice.period} cho HS #{st.id}",
            metadata={
                "student_id": st.id,
                "class_id": cls.id,
                "period": invoice.period,
                "total_due": float(total_due),
            },
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _get_active_invoice(db, invoice.student_id, invoice.class_id, invoice.period)
        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"Hóa đơn cho học sinh này và lớp học trong kỳ {invoice.period} đã tồn tại (HĐ #{existing.id}).",
            )
        logger.exception("Không thể tạo hóa đơn do lỗi ràng buộc dữ liệu")
        raise HTTPException(status_code=409, detail="Không thể tạo hóa đơn do dữ liệu bị trùng hoặc không hợp lệ.")
    db.refresh(db_invoice)
    return _enrich_invoices(db, [db_invoice])[0]


@router.patch("/invoices/{id}", response_model=InvoiceResponse, dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def update_invoice(
    id: int,
    data: InvoiceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        inv = _lock_query_for_update(
            db.query(TuitionInvoice).filter(
                TuitionInvoice.id == id,
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not inv:
            raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")

        _recalculate_invoice(inv, db)
        current_paid = _to_money(inv.total_paid or 0)
        new_base = _to_money(data.base_amount) if data.base_amount is not None else _to_money(inv.base_amount or 0)
        new_discount = _to_money(data.discount) if data.discount is not None else _to_money(inv.discount or 0)
        new_surcharge = _to_money(data.surcharge) if data.surcharge is not None else _to_money(inv.surcharge or 0)

        if new_discount > new_base + new_surcharge:
            raise HTTPException(status_code=400, detail="Số tiền giảm giá không được vượt quá học phí cộng phụ phí")

        new_total_due = new_base - new_discount + new_surcharge
        if new_total_due < current_paid:
            raise HTTPException(
                status_code=400,
                detail=f"Tổng phải thu mới ({float(new_total_due):,.0f} đ) không được nhỏ hơn số tiền đã thanh toán ({float(current_paid):,.0f} đ)",
            )

        inv.base_amount = new_base
        inv.discount = new_discount
        inv.surcharge = new_surcharge
        inv.total_due = new_total_due
        if data.due_date is not None:
            inv.due_date = data.due_date
        if data.notes is not None:
            inv.notes = data.notes

        _recalculate_invoice(inv, db, allow_overpayment=False)
        record_audit_event(
            db=db,
            user=actor,
            action="tuition.invoice_update",
            entity_type="invoice",
            entity_id=inv.id,
            summary=f"Điều chỉnh hóa đơn #{inv.id} (Phải thu: {float(new_total_due):,.0f} đ)",
            metadata={
                "base_amount": float(new_base),
                "discount": float(new_discount),
                "surcharge": float(new_surcharge),
                "total_due": float(new_total_due),
            },
        )
        db.commit()
        db.refresh(inv)
        return _enrich_invoices(db, [inv])[0]
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        logger.error(f"Lỗi cập nhật hóa đơn #{id}: {exc}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Không thể cập nhật hóa đơn học phí.")


@router.get("/invoices/{id}", response_model=InvoiceResponse, dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_invoice(id: int, db: Session = Depends(get_db)):
    inv = db.query(TuitionInvoice).filter(TuitionInvoice.id == id, TuitionInvoice.deleted_at.is_(None)).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")
    try:
        _, period_end = _period_bounds(inv.period)
    except (TypeError, ValueError):
        period_end = None
    payload = _enrich_invoices(db, [inv])[0]
    if period_end and payload.due_date is None:
        payload = payload.model_copy(update={"due_date": period_end})
    return payload


@router.delete("/invoices/{id}", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def delete_invoice(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    actor_id = current_user.id
    try:
        _acquire_payment_write_lock(db)
        actor = db.get(User, actor_id) or current_user
        inv = _lock_query_for_update(
            db.query(TuitionInvoice).filter(
                TuitionInvoice.id == id,
                TuitionInvoice.deleted_at.is_(None),
            ),
            db,
        ).first()
        if not inv:
            raise HTTPException(status_code=404, detail="Hóa đơn học phí không tồn tại")

        active_payment_count = db.query(TuitionPayment.id).filter(
            TuitionPayment.invoice_id == id,
            TuitionPayment.deleted_at.is_(None),
        ).count()
        if active_payment_count > 0:
            raise HTTPException(
                status_code=409,
                detail="Không thể xóa hóa đơn đã phát sinh giao dịch thanh toán. Vui lòng hủy các giao dịch thanh toán trước.",
            )

        now = utc_now()
        db.query(TuitionPaymentIntent).filter(
            TuitionPaymentIntent.invoice_id == id,
            TuitionPaymentIntent.deleted_at.is_(None),
        ).update(
            {
                TuitionPaymentIntent.status: "cancelled",
                TuitionPaymentIntent.deleted_at: now,
            },
            synchronize_session=False,
        )
        db.query(TuitionReminder).filter(
            TuitionReminder.invoice_id == id,
            TuitionReminder.deleted_at.is_(None),
        ).update({TuitionReminder.deleted_at: now}, synchronize_session=False)

        inv.deleted_at = now
        record_audit_event(db, actor, 'tuition.invoice_delete', 'invoice', id, f'Xóa hóa đơn {id}')
        db.commit()
        return {"ok": True}
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        logger.error(f"Lỗi xóa hóa đơn #{id}: {exc}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Không thể xóa hóa đơn học phí.")


@router.get("/invoices", response_model=List[InvoiceResponse], dependencies=[Depends(permission_checker("VIEW_FINANCIAL"))])
def get_invoices(
    period: str | None = None,
    class_id: int | None = None,
    status: str | None = None,
    student_id: int | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db)
):
    query = db.query(TuitionInvoice).filter(TuitionInvoice.deleted_at.is_(None))
    if period:
        query = query.filter(TuitionInvoice.period == period)
    if class_id:
        query = query.filter(TuitionInvoice.class_id == class_id)
    if status and status != "all":
        query = query.filter(TuitionInvoice.status == status)
    if student_id:
        query = query.filter(TuitionInvoice.student_id == student_id)
    rows = query.order_by(TuitionInvoice.id.desc()).offset(skip).limit(limit).all()
    return _enrich_invoices(db, rows)
