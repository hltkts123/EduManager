"""Add hashed one-time recovery codes for two-factor authentication."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c8f3a5b7d1e2"
down_revision: Union[str, Sequence[str], None] = "b7e2f4a9c1d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("two_factor_recovery_codes", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "two_factor_recovery_codes")
