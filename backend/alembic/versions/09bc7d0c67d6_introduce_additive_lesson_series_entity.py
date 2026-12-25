"""introduce additive lesson series entity

Revision ID: 09bc7d0c67d6
Revises: 2aa01e789c89
Create Date: 2026-09-28 15:00:52.632464

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '09bc7d0c67d6'
down_revision: Union[str, Sequence[str], None] = '2aa01e789c89'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('lesson_series',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('class_id', sa.Integer(), nullable=False),
    sa.Column('subject_id', sa.Integer(), nullable=True),
    sa.Column('teacher_id', sa.Integer(), nullable=True),
    sa.Column('start_time', sa.Time(), nullable=False),
    sa.Column('end_time', sa.Time(), nullable=False),
    sa.Column('recurrence_rule', sa.String(), nullable=True),
    sa.Column('end_type', sa.String(), nullable=True),
    sa.Column('end_count', sa.Integer(), nullable=True),
    sa.Column('end_date', sa.Date(), nullable=True),
    sa.Column('status', sa.String(), nullable=False, server_default='active'),
    sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
    sa.Column('updated_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
    sa.Column('deleted_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['class_id'], ['classes.id'], ),
    sa.ForeignKeyConstraint(['subject_id'], ['subjects.id'], ),
    sa.ForeignKeyConstraint(['teacher_id'], ['teachers.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_lesson_series_class_id'), 'lesson_series', ['class_id'], unique=False)
    op.create_index(op.f('ix_lesson_series_teacher_id'), 'lesson_series', ['teacher_id'], unique=False)

    with op.batch_alter_table('lessons', schema=None) as batch_op:
        batch_op.add_column(sa.Column('lesson_series_id', sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f('ix_lessons_lesson_series_id'), ['lesson_series_id'], unique=False)
        batch_op.create_foreign_key('fk_lessons_lesson_series_id', 'lesson_series', ['lesson_series_id'], ['id'], ondelete='RESTRICT')


def downgrade() -> None:
    with op.batch_alter_table('lessons', schema=None) as batch_op:
        batch_op.drop_constraint('fk_lessons_lesson_series_id', type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_lessons_lesson_series_id'))
        batch_op.drop_column('lesson_series_id')

    op.drop_index(op.f('ix_lesson_series_teacher_id'), table_name='lesson_series')
    op.drop_index(op.f('ix_lesson_series_class_id'), table_name='lesson_series')
    op.drop_table('lesson_series')
