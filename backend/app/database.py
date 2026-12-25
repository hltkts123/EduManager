from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from .config import settings
from app.utils.db_safety import assert_test_database, is_production_database

import sys
import os
import logging

logger = logging.getLogger(__name__)

def _is_test_context() -> bool:
    return bool(
        "pytest" in sys.modules
        or "unittest" in sys.modules
        or os.getenv("QA_RUN_ID")
    )


def _prod_db_explicitly_allowed() -> bool:
    return os.getenv("EDUMANAGER_ALLOW_PROD_DB", "").strip().lower() in {"1", "true", "yes"}


if _is_test_context():
    try:
        assert_test_database(settings.DATABASE_URL, context="pytest/unittest/qa")
    except RuntimeError as e:
        logger.critical("%s", e)
        sys.exit(1)

    if is_production_database(settings.DATABASE_URL):
        logger.critical("CRITICAL SAFETY ABORT: PRODUCTION DATABASE DETECTED IN TEST MODE!")
        sys.exit(1)
elif is_production_database(settings.DATABASE_URL) and not _prod_db_explicitly_allowed():
    logger.critical(
        "CRITICAL SAFETY ABORT: Refusing to open production database '%s' without explicit "
        "EDUMANAGER_ALLOW_PROD_DB=1 (fail-closed guard).",
        settings.DATABASE_URL,
    )
    sys.exit(1)

connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    settings.DATABASE_URL, connect_args=connect_args
)

if settings.DATABASE_URL.startswith("sqlite"):
    from sqlalchemy import event

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        from .utils.search import normalize_vn

        dbapi_connection.create_function("vn_norm", 1, normalize_vn)
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
