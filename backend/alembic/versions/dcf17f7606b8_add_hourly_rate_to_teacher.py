"""Add hourly_rate to Teacher

Revision ID: dcf17f7606b8
Revises: cbb251c63149
Create Date: 2026-09-18 15:11:58.121862

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'dcf17f7606b8'
down_revision: Union[str, Sequence[str], None] = 'cbb251c63149'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('teachers', sa.Column('hourly_rate', sa.Numeric(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('teachers', 'hourly_rate')
