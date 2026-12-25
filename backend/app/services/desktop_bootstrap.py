"""First-run initialization for the packaged Windows application.

The desktop build intentionally runs with ``DEMO_MODE=false`` so that it never
seeds sample business data into a user's database. A brand-new local database
is left without any account unless the installer explicitly provides
``EDUMANAGER_INITIAL_ADMIN_PASSWORD``; otherwise the Setup Wizard creates the
first administrator through the user interface.
"""

import os
import logging

from sqlalchemy.orm import Session

from ..middleware.auth import get_password_hash
from ..models.user import User

logger = logging.getLogger(__name__)


def ensure_initial_desktop_admin(db: Session) -> bool:
    """Create the initial local administrator when the database has no users.

    Returns ``True`` only when a user was created. An existing database never
    receives a surprise account, and an empty database without an explicit
    ``EDUMANAGER_INITIAL_ADMIN_PASSWORD`` is left untouched so the Setup Wizard
    can create the first administrator through the user interface — a generated
    password nobody can read would lock the user out of their own machine.
    """

    if db.query(User).count() > 0:
        return False

    password = os.getenv("EDUMANAGER_INITIAL_ADMIN_PASSWORD", "").strip()
    if not password:
        logger.info(
            "Chưa có tài khoản quản trị. Sẵn sàng cho luồng Onboarding thiết lập ban đầu qua giao diện."
        )
        return False

    username = os.getenv("EDUMANAGER_INITIAL_ADMIN_USERNAME", "admin").strip() or "admin"
    email = os.getenv("EDUMANAGER_INITIAL_ADMIN_EMAIL", "admin@edumanager.vn").strip() or "admin@edumanager.vn"

    db.add(
        User(
            username=username,
            email=email,
            password_hash=get_password_hash(password),
            full_name="Quản trị viên",
            role="admin",
            is_active=True,
        )
    )
    db.commit()
    return True
