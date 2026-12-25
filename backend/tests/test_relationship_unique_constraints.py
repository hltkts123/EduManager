import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session
from sqlalchemy.exc import IntegrityError
from fastapi.testclient import TestClient
from alembic.config import Config
from alembic import command
import os
import shutil
import tempfile
import openpyxl

from app.database import Base
from app.models.student import Student, StudentClass
from app.models.class_ import Class_, ClassTeacher
from app.models.teacher import Teacher
from app.models.lesson import Lesson, LessonStudent
from app.main import app
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.user import User

from sqlalchemy.pool import StaticPool

# Engine for model testing
test_engine = create_engine(
    "sqlite://", 
    connect_args={"check_same_thread": False}, 
    poolclass=StaticPool
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

def override_get_db():
    try:
        db = TestingSessionLocal()
        yield db
    finally:
        db.close()

def override_get_current_user():
    return User(id=1, username="admin", role="admin", is_active=True)

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolate_api_dependencies():
    """Keep this module's in-memory API database local to its own tests.

    Applying dependency overrides at module import time leaks the in-memory
    database into every other test module collected by pytest. That makes
    unrelated tests fail with errors such as ``no such table: classes``.
    """
    original_overrides = dict(app.dependency_overrides)
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_current_user
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(original_overrides)

@pytest.fixture
def db():
    Base.metadata.create_all(bind=test_engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()
        Base.metadata.drop_all(bind=test_engine)

def test_duplicate_lesson_student_fails(db: Session):
    s = Student(code="S01", full_name="S1")
    c = Class_(code="C01", name="C1")
    from datetime import datetime, time
    l = Lesson(class_id=1, date=datetime.now().date(), start_time=time(10, 0), end_time=time(11, 0))
    db.add_all([s, c, l])
    db.commit()
    
    # First insert succeeds
    ls1 = LessonStudent(lesson_id=l.id, student_id=s.id)
    db.add(ls1)
    db.commit()
    
    # Second insert fails
    ls2 = LessonStudent(lesson_id=l.id, student_id=s.id)
    db.add(ls2)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

def test_duplicate_student_class_fails(db: Session):
    s = Student(code="S01", full_name="S1")
    c = Class_(code="C01", name="C1")
    db.add_all([s, c])
    db.commit()
    
    sc1 = StudentClass(class_id=c.id, student_id=s.id)
    db.add(sc1)
    db.commit()
    
    sc2 = StudentClass(class_id=c.id, student_id=s.id)
    db.add(sc2)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

def test_duplicate_class_teacher_fails(db: Session):
    t = Teacher(code="T01", full_name="T1")
    c = Class_(code="C01", name="C1")
    db.add_all([t, c])
    db.commit()
    
    ct1 = ClassTeacher(class_id=c.id, teacher_id=t.id)
    db.add(ct1)
    db.commit()
    
    ct2 = ClassTeacher(class_id=c.id, teacher_id=t.id)
    db.add(ct2)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

def test_normal_unique_rows_insert_successfully(db: Session):
    s1 = Student(code="S01", full_name="S1")
    s2 = Student(code="S02", full_name="S2")
    c1 = Class_(code="C01", name="C1")
    db.add_all([s1, s2, c1])
    db.commit()
    
    sc1 = StudentClass(class_id=c1.id, student_id=s1.id)
    sc2 = StudentClass(class_id=c1.id, student_id=s2.id)
    db.add_all([sc1, sc2])
    db.commit()
    
    assert db.query(StudentClass).count() == 2

def test_repeated_student_class_import_is_idempotent(db: Session):
    # Setup test JSON payload
    payload = {
        "rows": [
            {
                "full_name": "Student 5",
                "code": "S05",
                "class_name": "C05"
            }
        ]
    }
    
    # First import
    resp1 = client.post("/import/students", json=payload)
    assert resp1.status_code == 200
    assert resp1.json()["success_count"] > 0

    db.expire_all()
    
    c = db.query(Class_).filter_by(name="C05").first()
    s = db.query(Student).filter_by(full_name="Student 5").first()
    assert c is not None, "Class not found"
    assert s is not None, "Student not found"
    assert db.query(StudentClass).filter_by(class_id=c.id, student_id=s.id).count() == 1
    
    # Second import (same payload, same relationships)
    resp2 = client.post("/import/students", json=payload)
    assert resp2.status_code == 200
        
    # Should still be exactly 1
    assert db.query(StudentClass).filter_by(class_id=c.id, student_id=s.id).count() == 1

# --- Alembic Tests ---

import subprocess
import sys
from pathlib import Path


def test_alembic_migration_lifecycle(tmp_path):
    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "edumanager_migration.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    env = os.environ.copy()
    env["ALEMBIC_DB_URL"] = db_url
    env["DATABASE_URL"] = db_url

    # 1. Upgrade to ab57dfe9cfac
    res = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "ab57dfe9cfac"],
        cwd=backend_dir,
        env=env,
        capture_output=True,
        text=True,
    )
    assert res.returncode == 0, f"Setup failed: {res.stderr}"

    engine = sa.create_engine(db_url)
    try:
        # Insert valid data
        conn = engine.connect()
        try:
            conn.execute(sa.text("INSERT INTO students (code, full_name, status, created_at, updated_at) VALUES ('S00', 'S0', 'active', '2026-01-01', '2026-01-01')"))
            conn.execute(sa.text("INSERT INTO classes (code, name, mode, status, fee_type, expected_sessions_month, created_at, updated_at) VALUES ('C00', 'C0', 'offline', 'active', 'monthly', 4, '2026-01-01', '2026-01-01')"))
            conn.execute(sa.text("INSERT INTO student_classes (class_id, student_id, status, created_at, updated_at) VALUES (1, 1, 'active', '2026-01-01', '2026-01-01')"))
            conn.commit()
        finally:
            conn.close()

        # Upgrade to new migration
        res = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "2aa01e789c89"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"Upgrade failed: {res.stderr}"

        # Downgrade
        res = subprocess.run(
            [sys.executable, "-m", "alembic", "downgrade", "ab57dfe9cfac"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"Downgrade failed: {res.stderr}"

        # Re-upgrade
        res = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "2aa01e789c89"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"Re-upgrade failed: {res.stderr}"

        # 2. Downgrade, add duplicates, and ensure upgrade refuses
        res = subprocess.run(
            [sys.executable, "-m", "alembic", "downgrade", "ab57dfe9cfac"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0

        conn = engine.connect()
        try:
            conn.execute(sa.text("INSERT INTO student_classes (class_id, student_id, status, created_at, updated_at) VALUES (1, 1, 'active', '2026-01-01', '2026-01-01')"))
            conn.commit()
        finally:
            conn.close()

        res = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "2aa01e789c89"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode != 0
        assert "found 1 duplicate groups" in res.stderr or "found 1 duplicate groups" in res.stdout
    finally:
        engine.dispose()
