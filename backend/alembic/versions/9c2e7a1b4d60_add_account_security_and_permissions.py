"""Add account lockout, 2FA and action-level permissions."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "9c2e7a1b4d60"
down_revision: Union[str, Sequence[str], None] = "8e4a1f7c2b90"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("users")}
    additions = [
        ("permissions_json", sa.String(), True),
        ("failed_login_attempts", sa.Integer(), False),
        ("locked_until", sa.DateTime(), True),
        ("password_changed_at", sa.DateTime(), True),
        ("two_factor_enabled", sa.Boolean(), False),
        ("two_factor_secret", sa.String(), True),
    ]
    for name, column_type, nullable in additions:
        if name not in columns:
            with op.batch_alter_table("users") as batch_op:
                batch_op.add_column(sa.Column(name, column_type, nullable=nullable, server_default="0" if name in {"failed_login_attempts", "two_factor_enabled"} else None))


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        for name in ("two_factor_secret", "two_factor_enabled", "password_changed_at", "locked_until", "failed_login_attempts", "permissions_json"):
            batch_op.drop_column(name)
