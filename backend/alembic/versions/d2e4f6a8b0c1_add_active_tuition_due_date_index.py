"""Add an index for active tuition due-date reports."""

from typing import Sequence, Union

from alembic import op


revision: str = "d2e4f6a8b0c1"
down_revision: Union[str, Sequence[str], None] = "c8f3a5b7d1e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_tuition_invoices_active_due_date "
            "ON tuition_invoices (due_date) WHERE deleted_at IS NULL"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute("DROP INDEX IF EXISTS ix_tuition_invoices_active_due_date")
