"""Harden tuition finance constraints: backfill NULL discount/surcharge and add unique active external_reference index."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e4f5a6b7c8d9"
down_revision: Union[str, Sequence[str], None] = "d3e4f5a6b7c8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

EXT_REF_INDEX_NAME = "uq_active_tuition_payment_external_ref"


def _has_index(bind, table_name: str, index_name: str) -> bool:
    inspector = sa.inspect(bind)
    if not inspector.has_table(table_name):
        return False
    return any(idx.get("name") == index_name for idx in inspector.get_indexes(table_name))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("tuition_invoices"):
        bind.execute(sa.text("UPDATE tuition_invoices SET discount = 0.0 WHERE discount IS NULL"))
        bind.execute(sa.text("UPDATE tuition_invoices SET surcharge = 0.0 WHERE surcharge IS NULL"))

    if inspector.has_table("tuition_payments"):
        # Normalize empty external_reference strings to NULL so partial unique index ignores them.
        bind.execute(
            sa.text(
                "UPDATE tuition_payments SET external_reference = NULL "
                "WHERE external_reference IS NOT NULL AND TRIM(external_reference) = ''"
            )
        )
        # Preserve all financial rows: if historical duplicate active external_reference values exist,
        # keep the newest payment untouched and disambiguate older rows with a -dup-<id> suffix.
        dup_rows = bind.execute(
            sa.text(
                """
                SELECT id, external_reference
                FROM tuition_payments
                WHERE deleted_at IS NULL
                  AND external_reference IS NOT NULL
                  AND id NOT IN (
                    SELECT MAX(id)
                    FROM tuition_payments
                    WHERE deleted_at IS NULL AND external_reference IS NOT NULL
                    GROUP BY external_reference
                  )
                """
            )
        ).fetchall()
        for row in dup_rows:
            payment_id, ext_ref = row[0], row[1]
            bind.execute(
                sa.text(
                    "UPDATE tuition_payments SET external_reference = :new_ref WHERE id = :pid"
                ),
                {"new_ref": f"{ext_ref}-dup-{payment_id}", "pid": payment_id},
            )

        if not _has_index(bind, "tuition_payments", EXT_REF_INDEX_NAME):
            op.create_index(
                EXT_REF_INDEX_NAME,
                "tuition_payments",
                ["external_reference"],
                unique=True,
                sqlite_where=sa.text("deleted_at IS NULL AND external_reference IS NOT NULL"),
                postgresql_where=sa.text("deleted_at IS NULL AND external_reference IS NOT NULL"),
            )


def downgrade() -> None:
    bind = op.get_bind()
    if _has_index(bind, "tuition_payments", EXT_REF_INDEX_NAME):
        op.drop_index(EXT_REF_INDEX_NAME, table_name="tuition_payments")
