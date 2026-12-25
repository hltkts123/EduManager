"""add relationship unique constraints

Revision ID: 2aa01e789c89
Revises: ab57dfe9cfac
Create Date: 2026-09-27 23:31:50.511557

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text


# revision identifiers, used by Alembic.
revision: str = '2aa01e789c89'
down_revision: Union[str, Sequence[str], None] = 'ab57dfe9cfac'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def _preflight_check(conn, table_name, col1, col2):
    query = text(f'''
        SELECT {col1}, {col2}, COUNT(id) 
        FROM {table_name} 
        GROUP BY {col1}, {col2} 
        HAVING COUNT(id) > 1
    ''')
    duplicates = conn.execute(query).fetchall()
    if duplicates:
        raise ValueError(f"Cannot apply UNIQUE constraint on {table_name}: found {len(duplicates)} duplicate groups.")


def upgrade() -> None:
    """Upgrade schema."""
    conn = op.get_bind()
    
    _preflight_check(conn, 'class_teachers', 'class_id', 'teacher_id')
    _preflight_check(conn, 'lesson_students', 'lesson_id', 'student_id')
    _preflight_check(conn, 'student_classes', 'class_id', 'student_id')
    
    with op.batch_alter_table('class_teachers', schema=None) as batch_op:
        batch_op.create_index('uq_class_teacher', ['class_id', 'teacher_id'], unique=True)

    with op.batch_alter_table('lesson_students', schema=None) as batch_op:
        batch_op.create_index('uq_lesson_student', ['lesson_id', 'student_id'], unique=True)

    with op.batch_alter_table('student_classes', schema=None) as batch_op:
        batch_op.create_index('uq_student_class', ['class_id', 'student_id'], unique=True)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('student_classes', schema=None) as batch_op:
        batch_op.drop_index('uq_student_class')

    with op.batch_alter_table('lesson_students', schema=None) as batch_op:
        batch_op.drop_index('uq_lesson_student')

    with op.batch_alter_table('class_teachers', schema=None) as batch_op:
        batch_op.drop_index('uq_class_teacher')
