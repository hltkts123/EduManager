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

from ..services.permissions import effective_permissions

router = APIRouter()


@router.get("/reset-data/preview")
@router.post("/reset-data/preview")
def preview_reset_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Preview safe reset of tuition payments, tuition invoices, and attendance records.
    Only accessible by administrator with VIEW_FINANCIAL.
    """
    if current_user.role != "admin" or "VIEW_FINANCIAL" not in effective_permissions(current_user):
        raise HTTPException(
            status_code=403,
            detail="Chỉ quản trị viên có quyền tài chính mới được xem trước xóa dữ liệu học phí và điểm danh."
        )

    payments_count = db.query(func.count(TuitionPayment.id)).scalar() or 0
    total_paid_amount = float(db.query(func.coalesce(func.sum(TuitionPayment.amount), 0)).scalar() or 0)

    invoices_count = db.query(func.count(TuitionInvoice.id)).scalar() or 0
    total_due_amount = float(db.query(func.coalesce(func.sum(TuitionInvoice.total_due), 0)).scalar() or 0)
    total_remaining_amount = float(db.query(func.coalesce(func.sum(TuitionInvoice.remaining), 0)).scalar() or 0)

    attendance_count = db.query(func.count(Attendance.id)).scalar() or 0
    status_counts = db.query(Attendance.status, func.count(Attendance.id)).group_by(Attendance.status).all()
    attendance_by_status = {
        "present": 0,
        "absent": 0,
        "excused": 0,
        "late": 0,
        "makeup": 0,
    }
    for st, cnt in status_counts:
        if st:
            attendance_by_status[st] = cnt

    return {
        "payments_count": payments_count,
        "total_paid_amount": total_paid_amount,
        "invoices_count": invoices_count,
        "total_due_amount": total_due_amount,
        "total_remaining_amount": total_remaining_amount,
        "attendance_count": attendance_count,
        "attendance_by_status": attendance_by_status,
    }


@router.post("/reset-data/execute", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
@router.post("/reset-data", dependencies=[Depends(permission_checker("MANAGE_TUITION"))])
def execute_reset_data(
    payload: Optional[ResetDataRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Permanently deletes all tuition payments, tuition invoices, and attendance records in a single transaction.
    Core operational data (students, classes, teachers, subjects, lessons, series) are fully preserved.
    Records comprehensive audit log.
    Only accessible by administrator.
    """
    if current_user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Chỉ quản trị viên mới có quyền thực hiện thao tác xóa dữ liệu học phí và điểm danh."
        )

    if not payload or not payload.confirm:
        raise HTTPException(
            status_code=400,
            detail="Yêu cầu xác nhận (confirm=true) để thực hiện thao tác xóa dữ liệu."
        )

    try:
        # 1. Pre-calculate statistics before deletion for accurate audit logging
        payments_count = db.query(func.count(TuitionPayment.id)).scalar() or 0
        total_paid_amount = float(db.query(func.coalesce(func.sum(TuitionPayment.amount), 0)).scalar() or 0)

        invoices_count = db.query(func.count(TuitionInvoice.id)).scalar() or 0
        total_due_amount = float(db.query(func.coalesce(func.sum(TuitionInvoice.total_due), 0)).scalar() or 0)
        total_remaining_amount = float(db.query(func.coalesce(func.sum(TuitionInvoice.remaining), 0)).scalar() or 0)

        attendance_count = db.query(func.count(Attendance.id)).scalar() or 0
        status_counts = db.query(Attendance.status, func.count(Attendance.id)).group_by(Attendance.status).all()
        attendance_by_status = {
            "present": 0,
            "absent": 0,
            "excused": 0,
            "late": 0,
            "makeup": 0,
        }
        for st, cnt in status_counts:
            if st:
                attendance_by_status[st] = cnt

        # 2. Delete child records first to satisfy foreign key constraints
        db.query(TuitionPaymentIntent).delete(synchronize_session=False)
        db.query(TuitionReminder).delete(synchronize_session=False)
        db.query(TuitionPayment).delete(synchronize_session=False)
        db.query(TuitionInvoice).delete(synchronize_session=False)
        db.query(Attendance).delete(synchronize_session=False)

        # 3. Record AuditLog in the same transaction
        summary = (
            f"Reset dữ liệu học phí và điểm danh: {payments_count} giao dịch thanh toán "
            f"({total_paid_amount:,.0f} đ), {invoices_count} hóa đơn ({total_due_amount:,.0f} đ), "
            f"{attendance_count} lượt điểm danh."
        )
        metadata = {
            "performed_by": current_user.username,
            "role": current_user.role,
            "timestamp": utc_now().isoformat(),
            "payments": {
                "count": payments_count,
                "total_amount": total_paid_amount,
            },
            "invoices": {
                "count": invoices_count,
                "total_due_amount": total_due_amount,
                "total_remaining_amount": total_remaining_amount,
            },
            "attendance": {
                "count": attendance_count,
                "by_status": attendance_by_status,
            },
        }
        record_audit_event(
            db=db,
            user=current_user,
            action="admin.reset_tuition_attendance",
            entity_type="system",
            entity_id=None,
            summary=summary,
            metadata=metadata,
        )

        db.commit()

        logger.info(
            f"Admin '{current_user.username}' successfully reset tuition and attendance data: "
            f"{payments_count} payments ({total_paid_amount} đ), "
            f"{invoices_count} invoices ({total_due_amount} đ), "
            f"{attendance_count} attendance records."
        )

        return {
            "ok": True,
            "message": "Đã xóa toàn bộ dữ liệu công nợ, thanh toán và điểm danh thành công.",
            "deleted_payments": {
                "count": payments_count,
                "total_amount": total_paid_amount,
            },
            "deleted_invoices": {
                "count": invoices_count,
                "total_due_amount": total_due_amount,
                "total_remaining_amount": total_remaining_amount,
            },
            "deleted_attendance": {
                "count": attendance_count,
                "by_status": attendance_by_status,
            },
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Lỗi khi xóa dữ liệu học phí và điểm danh: {e}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail="Lỗi khi xóa dữ liệu học phí và điểm danh. Vui lòng thử lại sau."
        )
