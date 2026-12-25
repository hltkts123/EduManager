"""Add calendar color to subjects for existing databases."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "4f7c1a9b2d3e"
down_revision: Union[str, Sequence[str], None] = "09bc7d0c67d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("subjects")}
    if "calendar_color" not in columns:
        with op.batch_alter_table("subjects", schema=None) as batch_op:
            batch_op.add_column(
                sa.Column(
                    "calendar_color",
                    sa.String(),
                    nullable=True,
                    server_default="#2563EB",
                )
            )

    lesson_columns = {column["name"] for column in sa.inspect(bind).get_columns("lessons")}
    if "makeup_for_lesson_id" not in lesson_columns:
        with op.batch_alter_table("lessons", schema=None) as batch_op:
            batch_op.add_column(
                sa.Column("makeup_for_lesson_id", sa.Integer(), nullable=True)
            )
            batch_op.create_index(
                "ix_lessons_makeup_for_lesson_id",
                ["makeup_for_lesson_id"],
                unique=False,
            )
            batch_op.create_foreign_key(
                "fk_lessons_makeup_for_lesson_id_lessons",
                "lessons",
                ["makeup_for_lesson_id"],
                ["id"],
            )

    # One active invoice is allowed per student, class and billing period.
    # Soft-deleted historical invoices remain available for audit purposes.
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS "
            "uq_active_tuition_invoice_student_class_period "
            "ON tuition_invoices (student_id, class_id, period) "
            "WHERE deleted_at IS NULL"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name in {"sqlite", "postgresql"}:
        op.execute("DROP INDEX IF EXISTS uq_active_tuition_invoice_student_class_period")

    columns = {column["name"] for column in sa.inspect(bind).get_columns("subjects")}
    if "calendar_color" in columns:
        with op.batch_alter_table("subjects", schema=None) as batch_op:
            batch_op.drop_column("calendar_color")

    lesson_columns = {column["name"] for column in sa.inspect(bind).get_columns("lessons")}
    if "makeup_for_lesson_id" in lesson_columns:
        with op.batch_alter_table("lessons", schema=None) as batch_op:
            batch_op.drop_constraint(
                "fk_lessons_makeup_for_lesson_id_lessons",
                type_="foreignkey",
            )
            batch_op.drop_index("ix_lessons_makeup_for_lesson_id")
            batch_op.drop_column("makeup_for_lesson_id")
