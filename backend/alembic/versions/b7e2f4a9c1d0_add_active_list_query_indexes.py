"""Add indexes for active list and search queries."""

from typing import Sequence, Union

from alembic import op


revision: str = "b7e2f4a9c1d0"
down_revision: Union[str, Sequence[str], None] = "a1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name not in {"sqlite", "postgresql"}:
        return
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_students_active_name "
        "ON students (status, full_name, id) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_classes_active_name "
        "ON classes (status, name, id) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_teachers_active_name "
        "ON teachers (status, full_name, id) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_subjects_active_name "
        "ON subjects (status, name, id) WHERE deleted_at IS NULL"
    )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        for index_name in (
            "ix_subjects_active_name",
            "ix_teachers_active_name",
            "ix_classes_active_name",
            "ix_students_active_name",
        ):
            op.execute(f"DROP INDEX IF EXISTS {index_name}")
