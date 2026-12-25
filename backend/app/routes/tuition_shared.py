from ..services.audit import record_audit_event
from ..middleware.auth import get_current_user
from ..services.permissions import permission_checker
from ..models.user import User
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session
from sqlalchemy import case, func
from sqlalchemy.exc import IntegrityError
from typing import Iterable, List, Optional
from datetime import datetime, date, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from html import escape
import math
import secrets
from pydantic import BaseModel, Field, field_validator

from ..database import get_db
from ..models.tuition import (
    TuitionInvoice,
    TuitionPayment,
    TuitionPaymentIntent,
    TuitionReminder,
    TuitionMessageTemplate,
    TuitionNoticeHistory,
)
from ..models.student import Student, StudentClass
from ..models.class_ import Class_
from ..models.attendance import Attendance
from ..models.lesson import Lesson
from ..schemas.tuition import (
    InvoiceCreate, InvoiceUpdate, InvoiceBulkCreate, PaymentCreate,
    InvoiceResponse, PaymentResponse
)

from ..services.tuition_calculator import (
    calculate_student_tuition,
    sync_tuition_for_period,
    parse_cutoff_tag,
    previous_period,
    _parse_id_list,
    _period_short_label,
    _tag_int,
    _tag_float,
)
from ..utils.time import utc_now, utc_to_vn, vn_today
from ..services.tuition_reminders import (
    generate_tuition_reminders,
    preview_tuition_reminders,
    period_end as reminder_period_end,
    SUPPORTED_CHANNELS,
)
from ..services.zalo import (
    ZaloProviderError,
    send_template_message,
    zalo_status,
)
from ..services.audit import record_audit_event
from ..services.tuition_messages import ensure_default_templates, validate_template_content
from app.logger import get_logger
logger = get_logger(__name__)

class ResetDataRequest(BaseModel):
    confirm: bool = False


class PeriodDataRequest(BaseModel):
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    include_tuition: bool = True
    include_attendance: bool = True
    confirm: bool = False
    confirmation: str = ""


def _validate_finite_positive_or_none(v: Optional[float], *, label: str) -> Optional[float]:
    if v is None:
        return None
    if not math.isfinite(float(v)) or float(v) <= 0:
        raise ValueError(f"{label} phải là số hữu hạn lớn hơn 0")
    return float(v)


def _chunked_in_values(values: Iterable, size: int = 500):
    items = list(values)
    for offset in range(0, len(items), size):
        yield items[offset:offset + size]


class BulkPreviewRequest(BaseModel):
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    class_id: Optional[int] = None
    base_amount: Optional[float] = None
    due_date: Optional[date] = None
    # None: tính chuẩn (đến hôm nay); 1-31: chốt học phí vào ngày đó (vd: 20)
    cutoff_day: Optional[int] = Field(default=None, ge=1, le=31)

    @field_validator("base_amount")
    @classmethod
    def validate_base_amount(cls, v: Optional[float]) -> Optional[float]:
        if v is None:
            return None
        if not math.isfinite(float(v)) or float(v) < 0:
            raise ValueError("Số tiền học phí không hợp lệ")
        return float(v)

class BulkPreviewItem(BaseModel):
    student_id: int
    student_code: str
    student_name: str
    class_id: int
    class_code: str
    class_name: str
    fee_type: str
    unit_price: Optional[float] = None
    chargeable_count: Optional[int] = None
    calculated_amount: float
    calculation_basis: Optional[str] = None
    exists: bool
    existing_invoice_id: Optional[int] = None
    status: str # "will_create" | "already_exists"
    # Chốt ngày 20: cơ cấu 3 nhóm (đã học + dự kiến - khấu trừ)
    actual_count: Optional[int] = None
    projected_count: Optional[int] = None
    deducted_count: Optional[int] = None
    deduction_amount: Optional[float] = 0.0
    billing_mode: Optional[str] = "standard" # "standard" | "cutoff_20"

class BulkPreviewResponse(BaseModel):
    period: str
    total_enrollments: int
    new_invoices_count: int
    existing_invoices_count: int
    total_projected_amount: float
    items: List[BulkPreviewItem]

class ConsolidatedPaymentRequest(BaseModel):
    student_id: int
    amount: float = Field(..., gt=0)
    method: str = Field(..., min_length=1, max_length=50)
    content: Optional[str] = None
    notes: Optional[str] = None
    invoice_id: Optional[int] = None
    period: Optional[str] = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, v: float) -> float:
        return float(_validate_finite_positive_or_none(v, label="Số tiền thanh toán"))


ALLOWED_PAYMENT_METHODS = {"cash", "transfer", "card", "other"}


class BulkPaymentRequest(BaseModel):
    student_ids: List[int] = Field(..., min_length=1, max_length=500)
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    method: str = Field(default="transfer", min_length=1, max_length=50)
    content: Optional[str] = None
    notes: Optional[str] = None


class BulkInvoicePaymentRequest(BaseModel):
    invoice_ids: List[int] = Field(..., min_length=1, max_length=500)
    method: str = Field(default="cash", min_length=1, max_length=50)
    content: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("method")
    @classmethod
    def validate_method(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if cleaned not in ALLOWED_PAYMENT_METHODS:
            raise ValueError("Phương thức thanh toán không hợp lệ")
        return cleaned


class BulkVoidPaymentRequest(BaseModel):
    student_ids: List[int] = Field(..., min_length=1, max_length=500)
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    reason: Optional[str] = Field(default=None, max_length=300)


class PaymentReconcileRequest(BaseModel):
    payment_id: int
    external_reference: str = Field(..., min_length=1, max_length=150)
    provider: Optional[str] = Field(default=None, max_length=50)
    confirmed_amount: Optional[float] = Field(default=None, gt=0)

    @field_validator("confirmed_amount")
    @classmethod
    def validate_confirmed_amount(cls, v: Optional[float]) -> Optional[float]:
        return _validate_finite_positive_or_none(v, label="Số tiền đối soát")


class PaymentIntentCreate(BaseModel):
    invoice_id: int
    amount: float = Field(..., gt=0)
    provider: str = Field(default="bank_transfer", min_length=1, max_length=50)
    expires_in_minutes: int = Field(default=60, ge=5, le=10080)

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, v: float) -> float:
        return float(_validate_finite_positive_or_none(v, label="Số tiền yêu cầu thanh toán"))


class PaymentIntentMarkPaidRequest(BaseModel):
    external_reference: str = Field(..., min_length=1, max_length=150)
    confirmed_amount: Optional[float] = Field(default=None, gt=0)

    @field_validator("confirmed_amount")
    @classmethod
    def validate_confirmed_amount(cls, v: Optional[float]) -> Optional[float]:
        return _validate_finite_positive_or_none(v, label="Số tiền xác nhận")


class SendReminderRequest(BaseModel):
    dry_run: bool = False


class MessageTemplateCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="custom", min_length=1, max_length=40)
    content: str = Field(..., min_length=1, max_length=10000)
    is_default: bool = False


class MessageTemplateUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, min_length=1, max_length=40)
    content: Optional[str] = Field(default=None, min_length=1, max_length=10000)
    is_default: Optional[bool] = None
    is_active: Optional[bool] = None


NOTICE_STATUSES = {"draft", "copied", "sent_manual", "paid"}


class NoticeHistoryCreate(BaseModel):
    student_id: int
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    template_id: Optional[int] = None
    content: str = Field(..., min_length=1, max_length=20000)
    status: str = Field(default="draft", min_length=1, max_length=30)
    note: Optional[str] = Field(default=None, max_length=500)


class NoticeHistoryUpdate(BaseModel):
    content: Optional[str] = Field(default=None, min_length=1, max_length=20000)
    status: Optional[str] = Field(default=None, min_length=1, max_length=30)
    note: Optional[str] = Field(default=None, max_length=500)


class NoticeHistoryBulkCreate(BaseModel):
    items: List[NoticeHistoryCreate] = Field(..., min_length=1, max_length=500)

def _template_payload(template: TuitionMessageTemplate) -> dict:
    return {
        "id": template.id,
        "name": template.name,
        "category": template.category,
        "content": template.content,
        "is_default": bool(template.is_default),
        "is_active": bool(template.is_active),
        "created_at": template.created_at,
        "updated_at": template.updated_at,
    }


def _notice_payload(notice: TuitionNoticeHistory) -> dict:
    return {
        "id": notice.id,
        "student_id": notice.student_id,
        "period": notice.period,
        "template_id": notice.template_id,
        "student_code": notice.student_code_snapshot,
        "student_name": notice.student_name_snapshot,
        "parent_name": notice.parent_name_snapshot,
        "content": notice.content,
        "status": notice.status,
        "note": notice.note,
        "created_by": notice.created_by,
        "created_at": notice.created_at,
        "updated_at": notice.updated_at,
        "copied_at": notice.copied_at,
        "sent_manually_at": notice.sent_manually_at,
        "paid_at": notice.paid_at,
    }

def _receipt_number_value(payment: TuitionPayment) -> str:
    """Compute a stable receipt number read-only without mutating the ORM model (VN UTC+7 date)."""
    if payment.receipt_number:
        return payment.receipt_number
    date_part = utc_to_vn(payment.payment_date).strftime("%Y%m%d") if payment.payment_date else "00000000"
    return f"PT-{date_part}-{payment.id:06d}"


def _payment_metadata(payment: TuitionPayment) -> None:
    """Fill a stable receipt number after SQLAlchemy has assigned the id."""
    if not payment.receipt_number:
        payment.receipt_number = _receipt_number_value(payment)


def _payment_payload(
    payment: TuitionPayment,
    *,
    student: Optional[Student] = None,
    invoice: Optional[TuitionInvoice] = None,
    cls: Optional[Class_] = None,
) -> dict:
    return {
        "id": payment.id,
        "invoice_id": payment.invoice_id,
        "student_id": payment.student_id,
        "amount": float(payment.amount or 0),
        "payment_date": payment.payment_date,
        "method": payment.method,
        "content": payment.content,
        "notes": payment.notes,
        "recorded_by": payment.recorded_by,
        "receipt_number": payment.receipt_number or _receipt_number_value(payment),
        "external_reference": payment.external_reference,
        "provider": payment.provider,
        "reconciliation_status": payment.reconciliation_status,
        "reconciled_at": payment.reconciled_at,
        "created_at": payment.created_at,
        "updated_at": payment.updated_at,
        "student_name": student.full_name if student else None,
        "student_code": student.code if student else None,
        "class_id": invoice.class_id if invoice else None,
        "class_name": cls.name if cls else None,
        "invoice_period": invoice.period if invoice else None,
    }


def _enrich_payments(db: Session, payments: list[TuitionPayment]) -> list[dict]:
    if not payments:
        return []
    student_ids = {p.student_id for p in payments if p.student_id is not None}
    invoice_ids = {p.invoice_id for p in payments if p.invoice_id is not None}
    students_by_id: dict[int, Student] = {}
    for chunk in _chunked_in_values(student_ids):
        for st in db.query(Student).filter(Student.id.in_(chunk)).all():
            students_by_id[st.id] = st
    invoices_by_id: dict[int, TuitionInvoice] = {}
    for chunk in _chunked_in_values(invoice_ids):
        for inv in db.query(TuitionInvoice).filter(TuitionInvoice.id.in_(chunk)).all():
            invoices_by_id[inv.id] = inv
    class_ids = {inv.class_id for inv in invoices_by_id.values() if inv.class_id is not None}
    classes_by_id: dict[int, Class_] = {}
    for chunk in _chunked_in_values(class_ids):
        for cls in db.query(Class_).filter(Class_.id.in_(chunk)).all():
            classes_by_id[cls.id] = cls

    enriched: list[dict] = []
    for p in payments:
        inv = invoices_by_id.get(p.invoice_id)
        cls = classes_by_id.get(inv.class_id) if inv else None
        enriched.append(
            _payment_payload(
                p,
                student=students_by_id.get(p.student_id),
                invoice=inv,
                cls=cls,
            )
        )
    return enriched


def _enrich_invoices(db: Session, invoices: list[TuitionInvoice]) -> list[InvoiceResponse]:
    if not invoices:
        return []
    student_ids = {inv.student_id for inv in invoices if inv.student_id is not None}
    class_ids = {inv.class_id for inv in invoices if inv.class_id is not None}
    students_by_id: dict[int, Student] = {}
    for chunk in _chunked_in_values(student_ids):
        for st in db.query(Student).filter(Student.id.in_(chunk)).all():
            students_by_id[st.id] = st
    classes_by_id: dict[int, Class_] = {}
    for chunk in _chunked_in_values(class_ids):
        for cls in db.query(Class_).filter(Class_.id.in_(chunk)).all():
            classes_by_id[cls.id] = cls

    results: list[InvoiceResponse] = []
    for inv in invoices:
        st = students_by_id.get(inv.student_id)
        cls = classes_by_id.get(inv.class_id)
        payload = InvoiceResponse.model_validate(inv).model_copy(
            update={
                "discount": float(inv.discount or 0),
                "surcharge": float(inv.surcharge or 0),
                "student_name": st.full_name if st else None,
                "student_code": st.code if st else None,
                "class_name": cls.name if cls else None,
            }
        )
        results.append(payload)
    return results


def _payment_receipt(
    payment: TuitionPayment,
    invoice: TuitionInvoice,
    student: Student,
    cls: Optional[Class_],
    organization: Optional[dict] = None,
) -> dict:
    payload = {
        "receipt_number": _receipt_number_value(payment),
        "payment_id": payment.id,
        "payment_date": payment.payment_date,
        "amount": float(payment.amount or 0),
        "method": payment.method,
        "content": payment.content,
        "notes": payment.notes,
        "reconciliation_status": payment.reconciliation_status,
        "external_reference": payment.external_reference,
        "provider": payment.provider,
        "student": {"id": student.id, "code": student.code, "full_name": student.full_name},
        "class": {"id": cls.id, "code": cls.code, "name": cls.name} if cls else None,
        "invoice": {
            "id": invoice.id,
            "period": invoice.period,
            "total_due": float(invoice.total_due or 0),
            "total_paid": float(invoice.total_paid or 0),
            "remaining": float(invoice.remaining or 0),
            "due_date": invoice.due_date,
        },
    }
    if organization is not None:
        payload["organization"] = organization
    return payload


def _ensure_external_reference_available(
    db: Session,
    external_reference: str,
    excluding_payment_id: Optional[int] = None,
) -> None:
    """Keep one bank/gateway reference tied to one active payment."""
    query = db.query(TuitionPayment).filter(
        TuitionPayment.external_reference == external_reference,
        TuitionPayment.deleted_at.is_(None),
    )
    if excluding_payment_id is not None:
        query = query.filter(TuitionPayment.id != excluding_payment_id)
    if query.first() is not None:
        raise HTTPException(status_code=409, detail="Mã giao dịch ngoài đã được đối soát cho một khoản thu khác")


def _period_bounds(period: str) -> tuple[date, date]:
    year, month = (int(value) for value in period.split("-"))
    start_date = date(year, month, 1)
    next_month = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    return start_date, next_month - timedelta(days=1)


def _get_active_invoice(
    db: Session,
    student_id: int,
    class_id: int,
    period: str,
) -> Optional[TuitionInvoice]:
    """Find the canonical active invoice for one student/class/period."""
    return db.query(TuitionInvoice).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.class_id == class_id,
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
    ).order_by(TuitionInvoice.id.asc()).first()


def _lesson_time_label(lesson: Lesson) -> str:
    return f"{lesson.start_time.strftime('%H:%M')} - {lesson.end_time.strftime('%H:%M')}"


def _preload_invoice_charge_context(
    db: Session,
    invoices: list[TuitionInvoice],
    classes_by_id: dict[int, Class_],
) -> dict:
    """Batch-load Lesson and Attendance rows needed to compute charge details for many invoices."""
    variable_items: list[tuple[TuitionInvoice, Class_, date, date, Optional[dict]]] = []
    min_start: Optional[date] = None
    max_end: Optional[date] = None
    class_ids: set[int] = set()
    student_ids: set[int] = set()
    all_deducted_ids: set[int] = set()

    for inv in invoices:
        cls = classes_by_id.get(inv.class_id)
        fee_type = (cls.fee_type if cls else None) or "monthly"
        if fee_type not in {"per_session", "per_period"} or not cls:
            continue
        try:
            start_d, end_d = _period_bounds(inv.period)
        except (TypeError, ValueError):
            continue
        cutoff_meta = parse_cutoff_tag(inv.notes)
        if cutoff_meta:
            all_deducted_ids.update(_parse_id_list(cutoff_meta.get("deducted_ids")))
        class_ids.add(inv.class_id)
        student_ids.add(inv.student_id)
        min_start = start_d if min_start is None or start_d < min_start else min_start
        max_end = end_d if max_end is None or end_d > max_end else max_end
        variable_items.append((inv, cls, start_d, end_d, cutoff_meta))

    if not variable_items:
        return {"lessons_by_class": {}, "deducted_lessons": {}, "att_by_student_lesson": {}}

    lessons_by_class: dict[int, list[Lesson]] = {cid: [] for cid in class_ids}
    all_lesson_ids: set[int] = set(all_deducted_ids)
    cid_list = list(class_ids)
    for offset in range(0, len(cid_list), 500):
        chunk = cid_list[offset:offset + 500]
        rows = db.query(Lesson).filter(
            Lesson.class_id.in_(chunk),
            Lesson.deleted_at.is_(None),
            Lesson.date >= min_start,
            Lesson.date <= max_end,
            Lesson.status != "cancelled",
        ).order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()).all()
        for lesson in rows:
            lessons_by_class.setdefault(lesson.class_id, []).append(lesson)
            all_lesson_ids.add(lesson.id)

    deducted_lessons: dict[int, Lesson] = {}
    deducted_list = sorted(all_deducted_ids)
    for offset in range(0, len(deducted_list), 500):
        chunk = deducted_list[offset:offset + 500]
        for lesson in db.query(Lesson).filter(Lesson.id.in_(chunk), Lesson.deleted_at.is_(None)).all():
            deducted_lessons[lesson.id] = lesson

    att_by_student_lesson: dict[tuple[int, int], Attendance] = {}
    lesson_id_list = sorted(all_lesson_ids)
    student_id_list = list(student_ids)
    if lesson_id_list and student_id_list:
        for l_off in range(0, len(lesson_id_list), 400):
            l_chunk = lesson_id_list[l_off:l_off + 400]
            for s_off in range(0, len(student_id_list), 400):
                s_chunk = student_id_list[s_off:s_off + 400]
                atts = db.query(Attendance).filter(
                    Attendance.lesson_id.in_(l_chunk),
                    Attendance.student_id.in_(s_chunk),
                    Attendance.deleted_at.is_(None),
                ).order_by(Attendance.id.desc()).all()
                for att in atts:
                    att_by_student_lesson.setdefault((att.student_id, att.lesson_id), att)

    return {
        "lessons_by_class": lessons_by_class,
        "deducted_lessons": deducted_lessons,
        "att_by_student_lesson": att_by_student_lesson,
        "today": vn_today(),
    }


def _invoice_charge_details(
    db: Session,
    invoice: TuitionInvoice,
    cls: Optional[Class_],
    preloaded_context: Optional[dict] = None,
) -> dict:
    """Return the per-session breakdown used by the student tuition detail view.

    Variable-fee classes are charged only for present/late attendance.  The
    other attendance states are deliberately returned with amount 0 so the
    detail view explains why an absence does not create a charge.

    Invoices tagged [CHOT_NGAY_20] (chốt ngày 20) are split into three
    categories instead: actual attended sessions, projected sessions from the
    timetable, and the deduction of previous-period excused absences.
    """
    fee_type = (cls.fee_type if cls else None) or "monthly"
    if fee_type not in {"per_session", "per_period"} or not cls:
        return {
            "fee_type": fee_type,
            "unit_price": float(cls.default_fee or 0) if cls else 0.0,
            "billing_mode": "standard",
            "charge_details": [],
            "billing_note": "Khoản thu cố định theo tháng, không tính theo từng ca.",
        }

    cutoff_meta = parse_cutoff_tag(invoice.notes)
    start_date, end_date = _period_bounds(invoice.period)
    today_ref = (preloaded_context or {}).get("today") or vn_today()
    if preloaded_context is not None:
        class_lessons = preloaded_context["lessons_by_class"].get(invoice.class_id, [])
        if cutoff_meta:
            lessons = [
                lesson for lesson in class_lessons
                if start_date <= lesson.date <= end_date and lesson.status != "cancelled"
            ]
        else:
            lessons = [
                lesson for lesson in class_lessons
                if start_date <= lesson.date <= end_date
                and lesson.status not in ("cancelled", "rescheduled")
                and lesson.date <= today_ref
            ]
        att_map = preloaded_context["att_by_student_lesson"]
        attendance_by_lesson = {
            lesson.id: att_map[(invoice.student_id, lesson.id)]
            for lesson in lessons
            if (invoice.student_id, lesson.id) in att_map
        }
    else:
        lesson_query = db.query(Lesson).filter(
            Lesson.class_id == invoice.class_id,
            Lesson.deleted_at.is_(None),
            Lesson.date >= start_date,
            Lesson.date <= end_date,
        )
        if cutoff_meta:
            # Projected sessions live in the future: no today bound, and only
            # cancelled lessons are excluded (rescheduled ones were billed too).
            lesson_query = lesson_query.filter(Lesson.status != "cancelled")
        else:
            lesson_query = lesson_query.filter(
                Lesson.status.notin_(["cancelled", "rescheduled"]),
                Lesson.date <= today_ref,
            )
        lessons = lesson_query.order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc()).all()

        lesson_ids = [lesson.id for lesson in lessons]
        attendance_by_lesson = {}
        if lesson_ids:
            attendances = db.query(Attendance).filter(
                Attendance.lesson_id.in_(lesson_ids),
                Attendance.student_id == invoice.student_id,
                Attendance.deleted_at.is_(None),
            ).order_by(Attendance.id.desc()).all()
            for attendance in attendances:
                attendance_by_lesson.setdefault(attendance.lesson_id, attendance)

    def lesson_units(lesson: Lesson) -> int:
        if fee_type == "per_session":
            return 1
        periods = lesson.periods
        if isinstance(periods, bool):
            return 1
        try:
            parsed = int(periods)
        except (TypeError, ValueError):
            return 1
        return parsed if parsed >= 1 else 1

    if cutoff_meta:
        return _cutoff_invoice_charge_details(
            db,
            invoice,
            cls,
            fee_type,
            cutoff_meta,
            lessons,
            attendance_by_lesson,
            lesson_units,
            end_date,
            preloaded_context=preloaded_context,
        )

    chargeable_units = sum(
        lesson_units(lesson)
        for lesson in lessons
        if attendance_by_lesson.get(lesson.id)
        and attendance_by_lesson[lesson.id].status in {"present", "late"}
    )
    # Invoice.base_amount is the persisted pre-discount amount.  Deriving the
    # unit price from it also supports manually overridden per-session fees.
    unit_price = (
        float(invoice.base_amount or 0) / chargeable_units
        if chargeable_units > 0
        else float(cls.default_fee or 0)
    )

    charge_details = []
    for lesson in lessons:
        attendance = attendance_by_lesson.get(lesson.id)
        attendance_status = attendance.status if attendance else "unmarked"
        units = lesson_units(lesson)
        is_chargeable = attendance_status in {"present", "late"}
        charge_details.append({
            "lesson_id": lesson.id,
            "date": lesson.date.isoformat(),
            "time": _lesson_time_label(lesson),
            "attendance_status": attendance_status,
            "periods": units,
            "amount": round(unit_price * units, 2) if is_chargeable else 0.0,
            "is_chargeable": is_chargeable,
        })

    return {
        "fee_type": fee_type,
        "unit_price": round(unit_price, 2),
        "billing_mode": "standard",
        "charge_details": charge_details,
        "billing_note": "Chỉ tính tiền khi Có mặt hoặc Đi trễ; Vắng/Nghỉ có phép/Chưa điểm danh: 0 đ.",
    }


def _cutoff_invoice_charge_details(
    db: Session,
    invoice: TuitionInvoice,
    cls: Class_,
    fee_type: str,
    cutoff_meta: dict,
    lessons: list,
    attendance_by_lesson: dict,
    lesson_units,
    end_date: date,
    preloaded_context: Optional[dict] = None,
) -> dict:
    """Three-group breakdown (actual / projected / deduction) for cutoff invoices."""
    cutoff_day = _tag_int(cutoff_meta, "cutoff", 20) or 20
    cutoff_date = date(end_date.year, end_date.month, min(cutoff_day, end_date.day))
    actual_count = _tag_int(cutoff_meta, "actual", 0)
    projected_count = _tag_int(cutoff_meta, "proj", 0)
    deducted_count = _tag_int(cutoff_meta, "deduct", 0)
    deducted_ids = _parse_id_list(cutoff_meta.get("deducted_ids"))
    projected_id_set = set(_parse_id_list(cutoff_meta.get("proj_ids")))
    tag_deduction_amount = _tag_float(cutoff_meta, "deduct_amt")

    total_billed_units = actual_count + projected_count
    if total_billed_units > 0:
        unit_price = float(invoice.base_amount or 0) / total_billed_units
    else:
        unit_price = float(cls.default_fee or 0)

    charge_details = []
    for lesson in lessons:
        units = lesson_units(lesson)
        attendance = attendance_by_lesson.get(lesson.id)
        recorded_status = attendance.status if attendance else None
        entry: dict = {
            "lesson_id": lesson.id,
            "date": lesson.date.isoformat(),
            "time": _lesson_time_label(lesson),
            "periods": units,
        }
        if lesson.date <= cutoff_date:
            status = recorded_status or "unmarked"
            is_chargeable = status in {"present", "late"}
            entry.update({
                "attendance_status": status,
                "amount": round(unit_price * units, 2) if is_chargeable else 0.0,
                "is_chargeable": is_chargeable,
                "category": "actual",
            })
        else:
            if lesson.id in projected_id_set:
                # Billed as a projected session; keep it charged even if the
                # attendance was marked afterwards (compensation, if any, is a
                # deduction row on the next period's invoice).
                is_chargeable = True
                status = recorded_status if recorded_status in {"present", "late"} else "projected"
                entry.update({
                    "attendance_status": status,
                    "amount": round(unit_price * units, 2),
                    "is_chargeable": True,
                    "category": "projected",
                    "note": "Dự kiến theo TKB",
                })
            else:
                is_chargeable = False
                entry.update({
                    "attendance_status": recorded_status or "unmarked",
                    "amount": 0.0,
                    "is_chargeable": False,
                    "category": "projected",
                    "note": "Ngoài phạm vi chốt (không tính tiền)",
                })
        charge_details.append(entry)

    prev_period = previous_period(invoice.period)
    deduction_note = f"Khấu trừ vắng có phép kỳ {_period_short_label(prev_period)}"
    sorted_deducted = sorted(deducted_ids)
    if sorted_deducted:
        if preloaded_context is not None:
            deducted_lesson_map = preloaded_context["deducted_lessons"]
            pre_att_map = preloaded_context["att_by_student_lesson"]
            deducted_att_map = {
                lid: pre_att_map[(invoice.student_id, lid)]
                for lid in sorted_deducted
                if (invoice.student_id, lid) in pre_att_map
            }
        else:
            deducted_lesson_map = {
                lesson.id: lesson
                for lesson in db.query(Lesson).filter(
                    Lesson.id.in_(sorted_deducted),
                    Lesson.deleted_at.is_(None),
                ).all()
            }
            deducted_att_map = {}
            for att in db.query(Attendance).filter(
                Attendance.lesson_id.in_(sorted_deducted),
                Attendance.student_id == invoice.student_id,
                Attendance.deleted_at.is_(None),
            ).order_by(Attendance.id.desc()).all():
                deducted_att_map.setdefault(att.lesson_id, att)

        for lesson_id in sorted_deducted:
            lesson = deducted_lesson_map.get(lesson_id)
            if not lesson:
                continue
            attendance = deducted_att_map.get(lesson_id)
            units = lesson_units(lesson)
            charge_details.append({
                "lesson_id": lesson.id,
                "date": lesson.date.isoformat(),
                "time": _lesson_time_label(lesson),
                "attendance_status": attendance.status if attendance else "excused",
                "periods": units,
                "amount": -round(unit_price * units, 2),
                "is_chargeable": True,
                "category": "deduction",
                "note": deduction_note,
            })

    deduction_amount = (
        tag_deduction_amount if tag_deduction_amount is not None
        else round(unit_price * deducted_count, 2)
    )
    unit_word = "tiết" if fee_type == "per_period" else "buổi"
    billing_note = (
        f"Chốt học phí ngày {cutoff_day}: Gồm {actual_count} {unit_word} đã học, "
        f"{projected_count} {unit_word} dự kiến"
    )
    if deducted_count:
        billing_note += f" và giảm trừ {deducted_count} {unit_word} nghỉ có phép tháng trước"
    billing_note += "."

    return {
        "fee_type": fee_type,
        "unit_price": round(unit_price, 2),
        "billing_mode": "cutoff_20",
        "cutoff_day": cutoff_day,
        "actual_count": actual_count,
        "projected_count": projected_count,
        "deducted_count": deducted_count,
        "actual_amount": round(unit_price * actual_count, 2),
        "projected_amount": round(unit_price * projected_count, 2),
        "deduction_amount": deduction_amount,
        "charge_details": charge_details,
        "billing_note": billing_note,
    }


def _attendance_period_summary(query) -> dict:
    count = query.count()
    by_status = {
        "present": 0,
        "absent": 0,
        "excused": 0,
        "late": 0,
        "makeup": 0,
    }
    for status, status_count in query.with_entities(Attendance.status, func.count(Attendance.id)).group_by(Attendance.status).all():
        if status:
            by_status[status] = status_count
    return {"count": count, "by_status": by_status}


def _period_data_summary(db: Session, period: str) -> dict:
    start_date, end_date = _period_bounds(period)

    active_invoices = db.query(TuitionInvoice).filter(
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
    )
    archived_invoices = db.query(TuitionInvoice).filter(
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.isnot(None),
    )
    active_invoice_ids = [invoice_id for (invoice_id,) in active_invoices.with_entities(TuitionInvoice.id).all()]
    archived_invoice_ids = [invoice_id for (invoice_id,) in archived_invoices.with_entities(TuitionInvoice.id).all()]

    def invoice_summary(query) -> dict:
        return {
            "count": query.count(),
            "total_due": float(_to_money(query.with_entities(func.coalesce(func.sum(TuitionInvoice.total_due), 0)).scalar() or 0)),
            "total_remaining": float(_to_money(query.with_entities(func.coalesce(func.sum(TuitionInvoice.remaining), 0)).scalar() or 0)),
        }

    def payment_summary_for_invoices(invoice_ids: list[int], *, archived: bool) -> dict:
        if not invoice_ids:
            return {"count": 0, "total_amount": 0.0}
        total_count = 0
        total_amount = Decimal("0.00")
        for chunk in _chunked_in_values(invoice_ids):
            q = db.query(TuitionPayment).filter(TuitionPayment.invoice_id.in_(chunk))
            if archived:
                q = q.filter(TuitionPayment.deleted_at.isnot(None))
            else:
                q = q.filter(TuitionPayment.deleted_at.is_(None))
            total_count += q.count()
            chunk_sum = q.with_entities(func.coalesce(func.sum(TuitionPayment.amount), 0)).scalar() or 0
            total_amount += _to_money(chunk_sum)
        return {
            "count": total_count,
            "total_amount": float(total_amount),
        }

    active_attendance = db.query(Attendance).join(Lesson, Lesson.id == Attendance.lesson_id).filter(
        Attendance.deleted_at.is_(None),
        Lesson.deleted_at.is_(None),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
    )
    archived_attendance = db.query(Attendance).join(Lesson, Lesson.id == Attendance.lesson_id).filter(
        Attendance.deleted_at.isnot(None),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
    )

    return {
        "period": period,
        "date_from": start_date.isoformat(),
        "date_to": end_date.isoformat(),
        "active": {
            "tuition": invoice_summary(active_invoices) | {"payments": payment_summary_for_invoices(active_invoice_ids, archived=False)},
            "attendance": _attendance_period_summary(active_attendance),
        },
        "archived": {
            "tuition": invoice_summary(archived_invoices) | {"payments": payment_summary_for_invoices(archived_invoice_ids, archived=True)},
            "attendance": _attendance_period_summary(archived_attendance),
        },
    }

MONEY_QUANT = Decimal("0.01")


def _to_money(value) -> Decimal:
    """Convert monetary values to quantized Decimal(0.01) for exact VND math."""
    if value is None:
        return Decimal("0.00")
    if isinstance(value, Decimal):
        return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    try:
        return Decimal(str(value)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Giá trị tiền tệ không hợp lệ") from exc


def _acquire_payment_write_lock(db: Session) -> None:
    """Acquire an immediate SQLite write lock to serialize concurrent payment mutations."""
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name == "sqlite":
        if db.in_transaction():
            db.rollback()
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")


def _lock_query_for_update(query, db: Session):
    """Apply SELECT ... FOR UPDATE on dialects that support row-level locks."""
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name != "sqlite":
        return query.with_for_update()
    return query


def _recalculate_invoice(inv: TuitionInvoice, db: Session, *, allow_overpayment: bool = True):
    """
    Recalculate total_paid, remaining, and status from actual payments using Decimal.
    Idempotent and self-healing without masking negative overpayment balances.
    """
    db.flush()
    payment_amounts = db.query(TuitionPayment.amount).filter(
        TuitionPayment.invoice_id == inv.id,
        TuitionPayment.deleted_at.is_(None),
    ).all()
    total_paid = sum((_to_money(row[0]) for row in payment_amounts), Decimal("0.00")).quantize(
        MONEY_QUANT,
        rounding=ROUND_HALF_UP,
    )
    total_due = _to_money(inv.total_due)
    remaining = (total_due - total_paid).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    if not allow_overpayment and remaining < Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Tổng thanh toán vượt quá số tiền phải thu của hóa đơn")
    inv.total_paid = total_paid
    inv.remaining = remaining
    if remaining <= Decimal("0.00"):
        inv.status = "paid"
    elif total_paid > Decimal("0.00"):
        inv.status = "partial"
    else:
        inv.status = "unpaid"
    return inv

def _payment_intent_payload(intent: TuitionPaymentIntent, invoice: TuitionInvoice, student: Student) -> dict:
    now = utc_now()
    effective_status = (
        "expired"
        if intent.status == "pending" and intent.expires_at and intent.expires_at < now
        else intent.status
    )
    return {
        "id": intent.id,
        "token": intent.token,
        "checkout_path": f"/tuition/payment-intents/{intent.token}",
        "invoice_id": intent.invoice_id,
        "student_id": intent.student_id,
        "student_name": student.full_name,
        "period": invoice.period,
        "amount": float(intent.amount or 0),
        "provider": intent.provider,
        "status": effective_status,
        "external_reference": intent.external_reference,
        "expires_at": intent.expires_at,
        "paid_at": intent.paid_at,
        "payment_id": intent.payment_id,
    }

def _mask_notification_recipient(value: str | None) -> str | None:
    if not value:
        return None
    if len(value) <= 4:
        return "*" * len(value)
    return f"{'*' * (len(value) - 4)}{value[-4:]}"
