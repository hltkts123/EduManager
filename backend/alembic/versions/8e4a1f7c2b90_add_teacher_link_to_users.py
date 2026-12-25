"""Add optional teacher link to user accounts.

Revision ID: 8e4a1f7c2b90
Revises: 6b7c3d9e2a11
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from alembic import context


revision: str = "8e4a1f7c2b90"
down_revision: Union[str, Sequence[str], None] = "6b7c3d9e2a11"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("teacher_id", sa.Integer(), nullable=True))
    op.create_index("ix_users_teacher_id", "users", ["teacher_id"], unique=True)
    # SQLite cannot add a foreign-key constraint to an existing table without
    # rebuilding it. The application validates the association, while fresh
    # databases created from metadata still receive the FK from the model.
    if context.get_context().dialect.name != "sqlite":
        op.create_foreign_key(
            "fk_users_teacher_id_teachers",
            "users",
            "teachers",
            ["teacher_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    if context.get_context().dialect.name != "sqlite":
        op.drop_constraint("fk_users_teacher_id_teachers", "users", type_="foreignkey")
    op.drop_index("ix_users_teacher_id", table_name="users")
    op.drop_column("users", "teacher_id")
