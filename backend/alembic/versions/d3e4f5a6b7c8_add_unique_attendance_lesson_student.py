"""Add partial unique index on active attendance (lesson_id, student_id)."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d3e4f5a6b7c8"
down_revision: Union[str, Sequence[str], None] = "c2d3e4f5a6b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDEX_NAME = "uq_attendance_active_lesson_student"


def _has_index(bind, table_name: str, index_name: str) -> bool:
    inspector = sa.inspect(bind)
    if not inspector.has_table(table_name):
        return False
    return any(idx.get("name") == index_name for idx in inspector.get_indexes(table_name))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("attendance"):
        return

    # Deduplicate any historical active duplicate rows (keep the latest id) before creating unique index.
    bind.execute(
        sa.text(
            """
            UPDATE attendance
            SET deleted_at = CURRENT_TIMESTAMP
            WHERE deleted_at IS NULL
              AND id NOT IN (
                SELECT MAX(id)
                FROM attendance
                WHERE deleted_at IS NULL
                GROUP BY lesson_id, student_id
              )
            """
        )
    )

    if not _has_index(bind, "attendance", INDEX_NAME):
        op.create_index(
            INDEX_NAME,
            "attendance",
            ["lesson_id", "student_id"],
            unique=True,
            sqlite_where=sa.text("deleted_at IS NULL"),
            postgresql_where=sa.text("deleted_at IS NULL"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    if _has_index(bind, "attendance", INDEX_NAME):
        op.drop_index(INDEX_NAME, table_name="attendance")
