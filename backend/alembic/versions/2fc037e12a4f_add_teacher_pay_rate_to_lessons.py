"""Add teacher_pay_rate to lessons

Revision ID: 2fc037e12a4f
Revises: dcf17f7606b8
Create Date: 2026-09-18 15:25:02.750603

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '2fc037e12a4f'
down_revision: Union[str, Sequence[str], None] = 'dcf17f7606b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('lessons', sa.Column('teacher_pay_rate', sa.Numeric(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('lessons', 'teacher_pay_rate')
