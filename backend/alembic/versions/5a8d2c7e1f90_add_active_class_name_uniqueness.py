"""Prevent duplicate active class names."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "5a8d2c7e1f90"
down_revision: Union[str, Sequence[str], None] = "4f7c1a9b2d3e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        # Keep deleted classes reusable. The application checks first to show
        # a friendly message; this index makes the rule race-safe.
        op.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS "
            "uq_active_class_normalized_name "
            "ON classes (lower(trim(name))) "
            "WHERE deleted_at IS NULL"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute("DROP INDEX IF EXISTS uq_active_class_normalized_name")
