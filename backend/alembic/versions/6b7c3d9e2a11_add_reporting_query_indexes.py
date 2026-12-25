"""Add composite indexes for active reporting queries."""

from typing import Sequence, Union

from alembic import op


revision: str = "6b7c3d9e2a11"
down_revision: Union[str, Sequence[str], None] = "5a8d2c7e1f90"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name not in {"sqlite", "postgresql"}:
        return

    # Dashboard/reporting endpoints almost always filter out soft-deleted
    # records and then constrain by date/period. Partial indexes keep these
    # hot paths small without indexing archived history.
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_lessons_active_date_status "
        "ON lessons (date, status) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_tuition_active_period_remaining "
        "ON tuition_invoices (period, remaining) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_attendance_active_lesson "
        "ON attendance (lesson_id) WHERE deleted_at IS NULL"
    )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute("DROP INDEX IF EXISTS ix_attendance_active_lesson")
        op.execute("DROP INDEX IF EXISTS ix_tuition_active_period_remaining")
        op.execute("DROP INDEX IF EXISTS ix_lessons_active_date_status")
