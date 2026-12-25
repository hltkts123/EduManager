"""Tuition reminder outbox and idempotent generation helpers."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Iterable

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.class_ import Class_
from ..models.student import Student
from ..models.tuition import TuitionInvoice, TuitionReminder
from ..utils.time import utc_now

REMINDER_START_DAY = 20
SUPPORTED_CHANNELS = {"in_app", "email", "sms", "zalo"}


def period_end(period: str) -> date | None:
    try:
        year, month = (int(value) for value in period.split("-"))
        first_next = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
        return first_next - timedelta(days=1)
    except (TypeError, ValueError):
        return None


def _candidate_type(invoice: TuitionInvoice, as_of: date) -> str | None:
    due_date = invoice.due_date or period_end(invoice.period)
    if not due_date or float(invoice.remaining or 0) <= 0:
        return None
    if due_date < as_of:
        return "overdue"
    if as_of.day >= REMINDER_START_DAY:
        return "upcoming_due"
    return None


def _message(invoice: TuitionInvoice, student: Student, cls: Class_ | None, reminder_type: str) -> tuple[str, str]:
    class_label = (cls.name if cls else f"lớp #{invoice.class_id}")
    amount = f"{float(invoice.remaining or 0):,.0f} đ"
    if reminder_type == "overdue":
        subject = "Nhắc học phí đã quá hạn"
        body = (
            f"Học sinh {student.full_name} còn {amount} học phí kỳ {invoice.period} "
            f"tại {class_label}. Khoản thu đã quá hạn, vui lòng thanh toán sớm."
        )
    else:
        subject = "Nhắc đóng học phí tháng này"
        body = (
            f"Học sinh {student.full_name} còn {amount} học phí kỳ {invoice.period} "
            f"tại {class_label}. Hạn thu dự kiến ngày {invoice.due_date or period_end(invoice.period)}."
        )
    return subject, body


def preview_tuition_reminders(db: Session, as_of: date) -> list[dict]:
    # Join the three required records in one query. The old implementation
    # loaded every active student and class into dictionaries before scanning
    # invoices, which became expensive for a large centre.
    rows = db.query(TuitionInvoice, Student, Class_).join(
        Student, Student.id == TuitionInvoice.student_id
    ).join(
        Class_, Class_.id == TuitionInvoice.class_id
    ).filter(
        TuitionInvoice.deleted_at.is_(None),
        TuitionInvoice.remaining > 0,
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
    ).order_by(TuitionInvoice.due_date.asc(), TuitionInvoice.id.asc()).all()
    result: list[dict] = []
    for invoice, student, cls in rows:
        reminder_type = _candidate_type(invoice, as_of)
        if not reminder_type:
            continue
        subject, message = _message(invoice, student, cls, reminder_type)
        result.append({
            "invoice_id": invoice.id,
            "student_id": student.id,
            "student_name": student.full_name,
            "student_code": student.code,
            "student_email": student.email,
            "parent_phone": student.parent_phone,
            "parent_name": student.parent_name,
            "parent_zalo_uid": student.parent_zalo_uid,
            "parent_consent_status": student.parent_consent_status,
            "parent_preferred_channel": student.parent_preferred_channel,
            "student_phone": student.student_phone,
            "class_name": cls.name if cls else None,
            "period": invoice.period,
            "reminder_type": reminder_type,
            "due_date": (invoice.due_date or period_end(invoice.period)).isoformat() if (invoice.due_date or period_end(invoice.period)) else None,
            "remaining": float(invoice.remaining or 0),
            "subject": subject,
            "message": message,
        })
    return result


def generate_tuition_reminders(
    db: Session,
    as_of: date,
    channels: Iterable[str] = ("in_app",),
) -> dict:
    requested_channels = list(dict.fromkeys(channels))
    invalid = sorted(set(requested_channels) - SUPPORTED_CHANNELS)
    if invalid:
        raise ValueError(f"Kênh nhắc học phí không hỗ trợ: {', '.join(invalid)}")

    candidates = preview_tuition_reminders(db, as_of)
    all_keys = [
        f"{candidate['invoice_id']}:{candidate['reminder_type']}:{as_of.strftime('%Y-%m')}:{channel}"
        for candidate in candidates
        for channel in requested_channels
    ]
    existing_keys: set[str] = set()
    for offset in range(0, len(all_keys), 500):
        chunk = all_keys[offset:offset + 500]
        existing_keys.update(
            row[0]
            for row in db.query(TuitionReminder.dedupe_key).filter(
                TuitionReminder.dedupe_key.in_(chunk)
            ).all()
        )

    created = 0
    existing = 0
    skipped = 0
    now = utc_now()
    for candidate in candidates:
        for channel in requested_channels:
            dedupe_key = f"{candidate['invoice_id']}:{candidate['reminder_type']}:{as_of.strftime('%Y-%m')}:{channel}"
            if dedupe_key in existing_keys:
                existing += 1
                continue
            existing_keys.add(dedupe_key)
            # The candidate was built from an inner join, so the student is
            # known to exist. Reuse the candidate fields instead of issuing a
            # SELECT per channel for every invoice.
            if channel == "in_app":
                recipient = str(candidate["student_id"])
            elif channel == "email":
                recipient = candidate.get("student_email") or None
            elif channel == "zalo":
                recipient = candidate.get("parent_zalo_uid") or candidate.get("parent_phone") or None
            else:
                recipient = candidate.get("parent_phone") or candidate.get("student_phone") or None
            status = "sent" if channel == "in_app" else "queued"
            error = None
            if channel != "in_app" and not recipient:
                status = "skipped"
                error = "Học sinh chưa có thông tin liên hệ cho kênh này."
                skipped += 1
            try:
                # The pre-check keeps the common path cheap. The savepoint
                # makes the unique-key race safe when another tab inserts the
                # same reminder between this query and the flush.
                with db.begin_nested():
                    db.add(TuitionReminder(
                        invoice_id=candidate["invoice_id"],
                        student_id=candidate["student_id"],
                        reminder_type=candidate["reminder_type"],
                        channel=channel,
                        scheduled_for=as_of,
                        recipient=recipient,
                        subject=candidate["subject"],
                        message=candidate["message"],
                        status=status,
                        sent_at=now if status == "sent" else None,
                        error=error,
                        dedupe_key=dedupe_key,
                    ))
                    db.flush()
            except IntegrityError:
                # A concurrent generator won the unique-key race. Its row is
                # the desired result, so continue without aborting this batch.
                existing += 1
            else:
                created += 1
    return {
        "as_of": as_of.isoformat(),
        "channels": requested_channels,
        "candidates": len(candidates),
        "created": created,
        "existing": existing,
        "skipped": skipped,
    }
