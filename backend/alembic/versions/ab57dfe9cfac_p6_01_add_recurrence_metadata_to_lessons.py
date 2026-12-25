"""P6-01: Add recurrence metadata to lessons

Revision ID: ab57dfe9cfac
Revises: 11fcafea64ac
Create Date: 2026-09-24 13:52:59.299725

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'ab57dfe9cfac'
down_revision: Union[str, Sequence[str], None] = '11fcafea64ac'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Use batch_alter_table for SQLite compatibility
    with op.batch_alter_table('lessons', schema=None) as batch_op:
        batch_op.add_column(sa.Column('recurrence_end_type', sa.String(), nullable=True))
        batch_op.add_column(sa.Column('recurrence_end_count', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('recurrence_end_date', sa.Date(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('lessons', schema=None) as batch_op:
        batch_op.drop_column('recurrence_end_date')
        batch_op.drop_column('recurrence_end_count')
        batch_op.drop_column('recurrence_end_type')
