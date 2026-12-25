"""Add organization_settings table for center profile and bank transfer info."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b1c2d3e4f5a6"
down_revision: Union[str, Sequence[str], None] = "a9b8c7d6e5f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("organization_settings"):
        op.create_table(
            "organization_settings",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("deleted_at", sa.DateTime(), nullable=True),
            sa.Column("center_name", sa.String(length=200), nullable=False, server_default="Trung tâm EduManager"),
            sa.Column("hotline", sa.String(length=50), nullable=True),
            sa.Column("address", sa.String(length=500), nullable=True),
            sa.Column("email", sa.String(length=200), nullable=True),
            sa.Column("default_currency", sa.String(length=10), nullable=False, server_default="VND"),
            sa.Column("bank_name", sa.String(length=200), nullable=True),
            sa.Column("bank_account_number", sa.String(length=100), nullable=True),
            sa.Column("bank_account_holder", sa.String(length=200), nullable=True),
            sa.Column("transfer_syntax", sa.String(length=300), nullable=True, server_default="[Mã HS] [Họ tên] HP [Kỳ]"),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.ForeignKeyConstraint(["updated_by"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("organization_settings"):
        op.drop_table("organization_settings")
