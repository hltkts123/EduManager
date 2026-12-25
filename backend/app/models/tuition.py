from sqlalchemy import String, Numeric, ForeignKey, DateTime, Date, Index, Text, Boolean, text
from sqlalchemy.orm import Mapped, mapped_column
from .base import BaseModel
from datetime import date, datetime

class TuitionInvoice(BaseModel):
    __tablename__ = "tuition_invoices"
    __table_args__ = (
        Index(
            "uq_active_tuition_invoice_student_class_period",
            "student_id",
            "class_id",
            "period",
            unique=True,
            sqlite_where=text("deleted_at IS NULL"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"), index=True)
    period: Mapped[str] = mapped_column(String, index=True)
    base_amount: Mapped[float] = mapped_column(Numeric)
    discount: Mapped[float | None] = mapped_column(Numeric, nullable=True, default=0)
    surcharge: Mapped[float | None] = mapped_column(Numeric, nullable=True, default=0)
    total_due: Mapped[float] = mapped_column(Numeric)
    total_paid: Mapped[float] = mapped_column(Numeric, default=0)
    remaining: Mapped[float] = mapped_column(Numeric)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String, default="unpaid")
    notes: Mapped[str | None] = mapped_column(String, nullable=True)

class TuitionPayment(BaseModel):
    __tablename__ = "tuition_payments"
    __table_args__ = (
        Index(
            "uq_active_tuition_payment_external_ref",
            "external_reference",
            unique=True,
            sqlite_where=text("deleted_at IS NULL AND external_reference IS NOT NULL"),
            postgresql_where=text("deleted_at IS NULL AND external_reference IS NOT NULL"),
        ),
    )

    invoice_id: Mapped[int] = mapped_column(ForeignKey("tuition_invoices.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    amount: Mapped[float] = mapped_column(Numeric)
    payment_date: Mapped[datetime] = mapped_column(DateTime)
    method: Mapped[str] = mapped_column(String)
    content: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    receipt_number: Mapped[str | None] = mapped_column(String, unique=True, index=True, nullable=True)
    external_reference: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    provider: Mapped[str | None] = mapped_column(String, nullable=True)
    reconciliation_status: Mapped[str] = mapped_column(String, default="manual")
    reconciled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class TuitionPaymentIntent(BaseModel):
    """Provider-neutral online payment request.

    The intent is created before a gateway callback arrives.  It gives the
    frontend/back-office a stable token and makes the callback/reconciliation
    flow idempotent without pretending that a gateway is configured.
    """
    __tablename__ = "tuition_payment_intents"

    invoice_id: Mapped[int] = mapped_column(ForeignKey("tuition_invoices.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    amount: Mapped[float] = mapped_column(Numeric)
    provider: Mapped[str] = mapped_column(String, default="bank_transfer")
    token: Mapped[str] = mapped_column(String, unique=True, index=True)
    status: Mapped[str] = mapped_column(String, default="pending", index=True)
    external_reference: Mapped[str | None] = mapped_column(String, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("tuition_payments.id"), nullable=True, index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class TuitionReminder(BaseModel):
    """Idempotent reminder outbox for in-app and configured external channels."""
    __tablename__ = "tuition_reminders"
    __table_args__ = (Index("uq_tuition_reminder_dedupe", "dedupe_key", unique=True),)

    invoice_id: Mapped[int] = mapped_column(ForeignKey("tuition_invoices.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    reminder_type: Mapped[str] = mapped_column(String, index=True)
    channel: Mapped[str] = mapped_column(String, index=True)
    scheduled_for: Mapped[date] = mapped_column(Date, index=True)
    recipient: Mapped[str | None] = mapped_column(String, nullable=True)
    subject: Mapped[str] = mapped_column(String)
    message: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="queued", index=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    provider_message_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    error: Mapped[str | None] = mapped_column(String, nullable=True)
    dedupe_key: Mapped[str] = mapped_column(String, unique=True, index=True)


class TuitionMessageTemplate(BaseModel):
    """Reusable, provider-neutral templates for manual tuition notices."""

    __tablename__ = "tuition_message_templates"
    __table_args__ = (
        Index("ix_tuition_message_templates_category", "category"),
        Index("ix_tuition_message_templates_default", "is_default"),
    )

    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(40), default="tuition")
    content: Mapped[str] = mapped_column(Text)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class TuitionNoticeHistory(BaseModel):
    """Record of a notice prepared for manual delivery."""

    __tablename__ = "tuition_notice_history"
    __table_args__ = (
        Index("ix_tuition_notice_history_student_period", "student_id", "period"),
    )

    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"), index=True)
    period: Mapped[str] = mapped_column(String(7), index=True)
    template_id: Mapped[int | None] = mapped_column(ForeignKey("tuition_message_templates.id"), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    student_code_snapshot: Mapped[str] = mapped_column(String(80), default="")
    student_name_snapshot: Mapped[str] = mapped_column(String(200), default="")
    parent_name_snapshot: Mapped[str | None] = mapped_column(String(200), nullable=True)
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), default="draft", index=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    copied_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    sent_manually_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
