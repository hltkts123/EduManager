"""Add payment reconciliation, payment intents, and tuition reminders.

Revision ID: f14a2b7c9d30
Revises: 9c2e7a1b4d60
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f14a2b7c9d30"
down_revision: Union[str, Sequence[str], None] = "9c2e7a1b4d60"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("tuition_payments", schema=None) as batch_op:
        batch_op.add_column(sa.Column("receipt_number", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("external_reference", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("provider", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("reconciliation_status", sa.String(), nullable=False, server_default="manual"))
        batch_op.add_column(sa.Column("reconciled_at", sa.DateTime(), nullable=True))
        batch_op.create_index("ix_tuition_payments_receipt_number", ["receipt_number"], unique=True)
        batch_op.create_index("ix_tuition_payments_external_reference", ["external_reference"], unique=False)

    op.create_table(
        "tuition_payment_intents",
        sa.Column("invoice_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Numeric(), nullable=False),
        sa.Column("provider", sa.String(), nullable=False, server_default="bank_transfer"),
        sa.Column("token", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False, server_default="pending"),
        sa.Column("external_reference", sa.String(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.Column("paid_at", sa.DateTime(), nullable=True),
        sa.Column("payment_id", sa.Integer(), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=True),
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["invoice_id"], ["tuition_invoices.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"]),
        sa.ForeignKeyConstraint(["payment_id"], ["tuition_payments.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_tuition_payment_intents_invoice_id", "tuition_payment_intents", ["invoice_id"])
    op.create_index("ix_tuition_payment_intents_student_id", "tuition_payment_intents", ["student_id"])
    op.create_index("ix_tuition_payment_intents_token", "tuition_payment_intents", ["token"], unique=True)
    op.create_index("ix_tuition_payment_intents_status", "tuition_payment_intents", ["status"])
    op.create_index("ix_tuition_payment_intents_payment_id", "tuition_payment_intents", ["payment_id"])

    op.create_table(
        "tuition_reminders",
        sa.Column("invoice_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("reminder_type", sa.String(), nullable=False),
        sa.Column("channel", sa.String(), nullable=False),
        sa.Column("scheduled_for", sa.Date(), nullable=False),
        sa.Column("recipient", sa.String(), nullable=True),
        sa.Column("subject", sa.String(), nullable=False),
        sa.Column("message", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False, server_default="queued"),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("error", sa.String(), nullable=True),
        sa.Column("dedupe_key", sa.String(), nullable=False),
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["invoice_id"], ["tuition_invoices.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("dedupe_key"),
    )
    op.create_index("ix_tuition_reminders_invoice_id", "tuition_reminders", ["invoice_id"])
    op.create_index("ix_tuition_reminders_student_id", "tuition_reminders", ["student_id"])
    op.create_index("ix_tuition_reminders_reminder_type", "tuition_reminders", ["reminder_type"])
    op.create_index("ix_tuition_reminders_channel", "tuition_reminders", ["channel"])
    op.create_index("ix_tuition_reminders_scheduled_for", "tuition_reminders", ["scheduled_for"])
    op.create_index("ix_tuition_reminders_status", "tuition_reminders", ["status"])
    op.create_index("ix_tuition_reminders_dedupe_key", "tuition_reminders", ["dedupe_key"], unique=True)


def downgrade() -> None:
    op.drop_table("tuition_reminders")
    op.drop_table("tuition_payment_intents")
    with op.batch_alter_table("tuition_payments", schema=None) as batch_op:
        batch_op.drop_index("ix_tuition_payments_external_reference")
        batch_op.drop_index("ix_tuition_payments_receipt_number")
        batch_op.drop_column("reconciled_at")
        batch_op.drop_column("reconciliation_status")
        batch_op.drop_column("provider")
        batch_op.drop_column("external_reference")
        batch_op.drop_column("receipt_number")
