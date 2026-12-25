"""Add optional student link for parent accounts."""

from typing import Sequence, Union

from alembic import context, op
import sqlalchemy as sa

revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, Sequence[str], None] = "f14a2b7c9d30"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("users")}
    if "student_id" not in columns:
        with op.batch_alter_table("users") as batch_op:
            batch_op.add_column(sa.Column("student_id", sa.Integer(), nullable=True))
    indexes = {index["name"] for index in sa.inspect(bind).get_indexes("users")}
    if "ix_users_student_id" not in indexes:
        op.create_index("ix_users_student_id", "users", ["student_id"], unique=False)
    if context.get_context().dialect.name != "sqlite":
        foreign_keys = {fk["name"] for fk in sa.inspect(bind).get_foreign_keys("users")}
        if "fk_users_student_id_students" not in foreign_keys:
            op.create_foreign_key(
                "fk_users_student_id_students",
                "users",
                "students",
                ["student_id"],
                ["id"],
                ondelete="SET NULL",
            )


def downgrade() -> None:
    if context.get_context().dialect.name != "sqlite":
        op.drop_constraint("fk_users_student_id_students", "users", type_="foreignkey")
    op.drop_index("ix_users_student_id", table_name="users")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("student_id")
