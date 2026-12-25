import os
import tempfile
from pathlib import Path

import bcrypt as _bcrypt
import pytest
from sqlalchemy import event, text

# 1. Force test DB before any application code imports the config
_default_pytest_db = (Path(tempfile.gettempdir()) / "edumanager_pytest.db").as_posix()
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_default_pytest_db}")

# Speed up test password hashing without affecting production code (auth.py / recovery_codes.py).
_orig_bcrypt_gensalt = _bcrypt.gensalt


def _fast_test_gensalt(rounds: int = 4, prefix: bytes = b"2b") -> bytes:
    return _orig_bcrypt_gensalt(rounds=4, prefix=prefix)


_bcrypt.gensalt = _fast_test_gensalt

from app.config import settings
from app.database import Base, SessionLocal, engine, get_db

if settings.DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_test_sqlite_pragmas(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA synchronous=OFF")
        cursor.execute("PRAGMA temp_store=MEMORY")
        cursor.close()
from app.main import app
from app.middleware.auth import get_password_hash
from app.models.class_ import Class_
from app.models.student import Student
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.user import User
from app.services.rate_limiter import login_rate_limiter
from fastapi.testclient import TestClient

_MUTABLE_TABLES = (
    "organization_settings",
    "tuition_notice_history",
    "tuition_message_templates",
    "tuition_reminders",
    "tuition_payment_intents",
    "tuition_payments",
    "tuition_invoices",
    "attendance",
    "lesson_students",
    "lessons",
    "lesson_series",
    "class_grades",
    "subject_grades",
    "teacher_grades",
    "class_subjects",
    "class_teachers",
    "teacher_subjects",
    "student_classes",
    "audit_logs",
    "saved_views",
    "refresh_sessions",
    "two_factor_recovery_codes",
    "microsoft_tokens",
    "outlook_oauth_states",
)

_SEED_USERNAMES = ("admin", "teacher_test", "accountant_test", "staff_test", "disabled_test")
_ADMIN_PASSWORD_HASH = get_password_hash("admin123")
_ROLE_PASSWORD_HASH = get_password_hash("testpassword123")


def _seed_canonical_data(session) -> None:
    teacher = session.query(Teacher).filter(Teacher.id == 1).first()
    if teacher is None:
        session.add(Teacher(id=1, full_name="Test Teacher", code="T001", status="active", teaching_mode="both"))
    else:
        teacher.full_name = "Test Teacher"
        teacher.code = "T001"
        teacher.status = "active"
        teacher.teaching_mode = "both"
        teacher.deleted_at = None

    cls = session.query(Class_).filter(Class_.id == 1).first()
    if cls is None:
        session.add(Class_(id=1, name="Test Class", code="C001", status="active", mode="both", default_fee=1000))
    else:
        cls.name = "Test Class"
        cls.code = "C001"
        cls.status = "active"
        cls.mode = "both"
        cls.default_fee = 1000
        cls.deleted_at = None

    student = session.query(Student).filter(Student.id == 1).first()
    if student is None:
        session.add(Student(id=1, full_name="Test Student", code="S001", status="active"))
    else:
        student.full_name = "Test Student"
        student.code = "S001"
        student.status = "active"
        student.grade = None
        student.parent_name = None
        student.parent_phone = None
        student.parent_consent_status = "unknown"
        student.parent_preferred_channel = "zalo"
        student.deleted_at = None

    subject = session.query(Subject).filter(Subject.id == 1).first()
    if subject is None:
        session.add(Subject(id=1, name="Test Subject", status="active"))
    else:
        subject.name = "Test Subject"
        subject.status = "active"
        subject.deleted_at = None

    admin_hash = _ADMIN_PASSWORD_HASH
    role_hash = _ROLE_PASSWORD_HASH
    seed_users = [
        ("admin", "admin@test.com", "Admin User", "admin", None, None, True, admin_hash),
        ("teacher_test", "teacher@test.com", "Teacher User", "teacher", 1, None, True, role_hash),
        ("accountant_test", "accountant@test.com", "Accountant User", "accountant", None, None, True, role_hash),
        ("staff_test", "staff@test.com", "Staff User", "staff", None, None, True, role_hash),
        ("disabled_test", "disabled@test.com", "Disabled User", "student", None, None, False, role_hash),
    ]
    for username, email, full_name, role, teacher_id, student_id, is_active, pwd_hash in seed_users:
        user = session.query(User).filter(User.username == username).first()
        if user is None:
            session.add(
                User(
                    username=username,
                    email=email,
                    full_name=full_name,
                    role=role,
                    teacher_id=teacher_id,
                    student_id=student_id,
                    is_active=is_active,
                    password_hash=pwd_hash,
                )
            )
        else:
            user.email = email
            user.full_name = full_name
            user.role = role
            user.teacher_id = teacher_id
            user.student_id = student_id
            user.is_active = is_active
            user.password_hash = pwd_hash
            user.permissions_json = None
            user.failed_login_attempts = 0
            user.locked_until = None
            user.two_factor_enabled = False
            user.two_factor_secret = None
    session.commit()


_cached_mutable_tables: tuple[str, ...] | None = None


def _get_mutable_tables(session) -> tuple[str, ...]:
    global _cached_mutable_tables
    if _cached_mutable_tables is not None:
        return _cached_mutable_tables
    existing_tables = {
        row[0]
        for row in session.execute(text("SELECT name FROM sqlite_master WHERE type='table'")).fetchall()
    }
    _cached_mutable_tables = tuple(table for table in _MUTABLE_TABLES if table in existing_tables)
    return _cached_mutable_tables


def _reset_database_rows(session) -> None:
    for table in _get_mutable_tables(session):
        session.execute(text(f"DELETE FROM {table}"))

    session.execute(text("DELETE FROM classes WHERE id != 1"))
    session.execute(text("DELETE FROM students WHERE id != 1"))
    session.execute(text("DELETE FROM teachers WHERE id != 1"))
    session.execute(text("DELETE FROM subjects WHERE id != 1"))
    placeholders = ", ".join(f"'{name}'" for name in _SEED_USERNAMES)
    session.execute(text(f"DELETE FROM users WHERE username NOT IN ({placeholders})"))
    _seed_canonical_data(session)


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    global _cached_mutable_tables
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    _cached_mutable_tables = None

    session = SessionLocal()
    try:
        _get_mutable_tables(session)
        _seed_canonical_data(session)
    finally:
        session.close()

    yield


@pytest.fixture(scope="class", autouse=True)
def _isolate_test_class_state(request):
    if request.cls is None:
        yield
        return

    session = SessionLocal()
    try:
        _reset_database_rows(session)
    finally:
        session.close()
    login_rate_limiter.clear()

    try:
        yield
    finally:
        login_rate_limiter.clear()


@pytest.fixture(scope="function", autouse=True)
def _isolate_function_state(request):
    settings_snapshot = {key: getattr(settings, key) for key in type(settings).model_fields}
    login_rate_limiter.clear()

    if request.cls is None:
        session = SessionLocal()
        try:
            _reset_database_rows(session)
        finally:
            session.close()

    try:
        yield
    finally:
        for key, value in settings_snapshot.items():
            setattr(settings, key, value)
        login_rate_limiter.clear()


@pytest.fixture(scope="function")
def db_session(request):
    session = SessionLocal()
    try:
        if request.cls is not None:
            _reset_database_rows(session)
        yield session
    finally:
        session.close()


@pytest.fixture(scope="function")
def client(db_session):
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.pop(get_db, None)
