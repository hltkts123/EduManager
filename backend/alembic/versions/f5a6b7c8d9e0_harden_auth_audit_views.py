"""harden auth, audit logs, and saved views indexes

Revision ID: f5a6b7c8d9e0
Revises: e4f5a6b7c8d9
Create Date: 2026-12-03 11:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f5a6b7c8d9e0"
down_revision: Union[str, Sequence[str], None] = "e4f5a6b7c8d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _table_exists(conn: sa.Connection, table_name: str) -> bool:
    return sa.inspect(conn).has_table(table_name)


def _column_exists(conn: sa.Connection, table_name: str, column_name: str) -> bool:
    if not _table_exists(conn, table_name):
        return False
    return any(col["name"] == column_name for col in sa.inspect(conn).get_columns(table_name))


def _index_exists(conn: sa.Connection, table_name: str, index_name: str) -> bool:
    if not _table_exists(conn, table_name):
        return False
    return any(idx["name"] == index_name for idx in sa.inspect(conn).get_indexes(table_name))


def upgrade() -> None:
    conn = op.get_bind()

    if _table_exists(conn, "users") and not _column_exists(conn, "users", "two_factor_last_used_step"):
        op.add_column("users", sa.Column("two_factor_last_used_step", sa.Integer(), nullable=True))

    if _table_exists(conn, "audit_logs"):
        if not _index_exists(conn, "audit_logs", "ix_audit_logs_user_id"):
            op.create_index("ix_audit_logs_user_id", "audit_logs", ["user_id"], unique=False)
        if not _index_exists(conn, "audit_logs", "ix_audit_logs_entity_id"):
            op.create_index("ix_audit_logs_entity_id", "audit_logs", ["entity_id"], unique=False)

    if _table_exists(conn, "saved_views"):
        if not _index_exists(conn, "saved_views", "ix_saved_views_user_module"):
            op.create_index("ix_saved_views_user_module", "saved_views", ["user_id", "module"], unique=False)

        # Dedupe any legacy active saved views sharing (user_id, module, name) before creating unique index.
        dup_rows = conn.execute(
            sa.text(
                "SELECT id, user_id, module, name FROM saved_views "
                "WHERE deleted_at IS NULL ORDER BY id ASC"
            )
        ).fetchall()
        seen: set[tuple[int, str, str]] = set()
        for row in dup_rows:
            key = (row[1], row[2], row[3])
            if key in seen:
                new_name = f"{row[3][:90]} ({row[0]})"
                conn.execute(
                    sa.text("UPDATE saved_views SET name = :new_name WHERE id = :row_id"),
                    {"new_name": new_name, "row_id": row[0]},
                )
            else:
                seen.add(key)

        if conn.dialect.name in ("sqlite", "postgresql", "postgres"):
            conn.exec_driver_sql(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_active_saved_view_user_module_name "
                "ON saved_views (user_id, module, name) "
                "WHERE deleted_at IS NULL"
            )


def downgrade() -> None:
    conn = op.get_bind()

    if _table_exists(conn, "saved_views"):
        if conn.dialect.name in ("sqlite", "postgresql", "postgres"):
            conn.exec_driver_sql("DROP INDEX IF EXISTS uq_active_saved_view_user_module_name")
        if _index_exists(conn, "saved_views", "ix_saved_views_user_module"):
            op.drop_index("ix_saved_views_user_module", table_name="saved_views")

    if _table_exists(conn, "audit_logs"):
        if _index_exists(conn, "audit_logs", "ix_audit_logs_entity_id"):
            op.drop_index("ix_audit_logs_entity_id", table_name="audit_logs")
        if _index_exists(conn, "audit_logs", "ix_audit_logs_user_id"):
            op.drop_index("ix_audit_logs_user_id", table_name="audit_logs")

    if _table_exists(conn, "users") and _column_exists(conn, "users", "two_factor_last_used_step"):
        with op.batch_alter_table("users") as batch_op:
            batch_op.drop_column("two_factor_last_used_step")
