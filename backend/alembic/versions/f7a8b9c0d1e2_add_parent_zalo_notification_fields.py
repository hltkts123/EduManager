"""Add parent Zalo contact metadata for tuition notifications.

Revision ID: f7a8b9c0d1e2
Revises: e6f7a8b9c0d1
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f7a8b9c0d1e2"
down_revision: Union[str, Sequence[str], None] = "e6f7a8b9c0d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.add_column(sa.Column("parent_name", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("parent_zalo_uid", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("parent_consent_status", sa.String(), nullable=False, server_default="unknown"))
        batch_op.add_column(sa.Column("parent_preferred_channel", sa.String(), nullable=False, server_default="zalo"))

    op.create_index("ix_students_parent_zalo_uid", "students", ["parent_zalo_uid"], unique=False)
    op.create_index("ix_students_parent_consent_status", "students", ["parent_consent_status"], unique=False)

    with op.batch_alter_table("tuition_reminders", schema=None) as batch_op:
        batch_op.add_column(sa.Column("provider_message_id", sa.String(), nullable=True))
        batch_op.add_column(sa.Column("delivered_at", sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column("read_at", sa.DateTime(), nullable=True))
        batch_op.create_index("ix_tuition_reminders_provider_message_id", ["provider_message_id"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("tuition_reminders", schema=None) as batch_op:
        batch_op.drop_index("ix_tuition_reminders_provider_message_id")
        batch_op.drop_column("read_at")
        batch_op.drop_column("delivered_at")
        batch_op.drop_column("provider_message_id")
    op.drop_index("ix_students_parent_consent_status", table_name="students")
    op.drop_index("ix_students_parent_zalo_uid", table_name="students")
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.drop_column("parent_preferred_channel")
        batch_op.drop_column("parent_consent_status")
        batch_op.drop_column("parent_zalo_uid")
        batch_op.drop_column("parent_name")
