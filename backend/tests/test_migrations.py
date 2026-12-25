"""Regression tests for programmatic Alembic upgrades and desktop bundling."""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
import sqlalchemy as sa

from app.services.migrations import resolve_alembic_paths, run_alembic_upgrade


def test_importing_app_main_does_not_run_migrations_at_import_time(tmp_path):
    backend_dir = Path(__file__).resolve().parents[1]
    db_file = tmp_path / "edumanager_pytest.db"

    env = os.environ.copy()
    env.pop("QA_RUN_ID", None)
    env.update(
        {
            "DATABASE_URL": f"sqlite:///{db_file.as_posix()}",
            "TEST_DATABASE_URL": f"sqlite:///{db_file.as_posix()}",
            "PYTHONPATH": str(backend_dir),
        }
    )
    script = (
        "import sqlalchemy as sa\n"
        "from app.main import app\n"
        "from app.database import engine\n"
        "tables = sa.inspect(engine).get_table_names()\n"
        "assert tables == [], f'Expected no tables on import, got {tables}'\n"
        "print('IMPORT_CLEAN_OK')\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", script],
        env=env,
        capture_output=True,
        text=True,
        cwd=backend_dir,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "IMPORT_CLEAN_OK" in result.stdout


def test_alembic_upgrades_fresh_sqlite_db_to_head(tmp_path):
    db_file = tmp_path / "edumanager_pytest.db"
    test_engine = sa.create_engine(f"sqlite:///{db_file.as_posix()}")
    try:
        run_alembic_upgrade(test_engine)

        ini_path, script_dir = resolve_alembic_paths()
        cfg = Config(str(ini_path))
        cfg.set_main_option("script_location", str(script_dir))
        heads = ScriptDirectory.from_config(cfg).get_heads()
        assert len(heads) == 1

        with test_engine.connect() as conn:
            version = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
            assert version == heads[0]
            inspector = sa.inspect(conn)
            lesson_cols = {col["name"] for col in inspector.get_columns("lessons")}
            teacher_cols = {col["name"] for col in inspector.get_columns("teachers")}
            audit_cols = {col["name"] for col in inspector.get_columns("audit_logs")}
            assert {"lesson_series_id", "teacher_pay_rate", "recurrence_end_type"}.issubset(lesson_cols)
            assert "hourly_rate" in teacher_cols
            assert {"summary", "entity_type", "metadata_json"}.issubset(audit_cols)
            assert inspector.has_table("tuition_notice_history")
    finally:
        test_engine.dispose()


def test_alembic_upgrades_legacy_unversioned_baseline_db_to_head(tmp_path):
    db_file = tmp_path / "edumanager_pytest.db"
    test_engine = sa.create_engine(f"sqlite:///{db_file.as_posix()}")
    try:
        ini_path, script_dir = resolve_alembic_paths()
        cfg = Config(str(ini_path))
        cfg.set_main_option("script_location", str(script_dir))
        cfg.attributes["configure_logger"] = False

        # Upgrade only to the legacy baseline revision, then remove alembic_version
        # to simulate a pre-Alembic database from an older desktop installation.
        with test_engine.connect() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "d459a0dcee26")
            conn.exec_driver_sql("DROP TABLE alembic_version")
            conn.commit()

        run_alembic_upgrade(test_engine)

        head_rev = ScriptDirectory.from_config(cfg).get_current_head()
        with test_engine.connect() as conn:
            version = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
            assert version == head_rev
            inspector = sa.inspect(conn)
            lesson_cols = {col["name"] for col in inspector.get_columns("lessons")}
            teacher_cols = {col["name"] for col in inspector.get_columns("teachers")}
            audit_cols = {col["name"] for col in inspector.get_columns("audit_logs")}
            assert {"lesson_series_id", "teacher_pay_rate", "recurrence_end_type"}.issubset(lesson_cols)
            assert "hourly_rate" in teacher_cols
            assert {"summary", "entity_type", "metadata_json"}.issubset(audit_cols)
            assert inspector.has_table("lesson_series")
            assert inspector.has_table("refresh_sessions")
            assert inspector.has_table("tuition_notice_history")
    finally:
        test_engine.dispose()


def test_alembic_upgrades_stale_stamped_db_without_duplicate_column_error(tmp_path):
    """If alembic_version is stuck at an older revision while newer schema objects already exist,
    run_alembic_upgrade must advance the stamp to the highest satisfied probe and upgrade to head."""
    db_file = tmp_path / "edumanager_pytest.db"
    test_engine = sa.create_engine(f"sqlite:///{db_file.as_posix()}")
    try:
        ini_path, script_dir = resolve_alembic_paths()
        cfg = Config(str(ini_path))
        cfg.set_main_option("script_location", str(script_dir))
        cfg.attributes["configure_logger"] = False

        with test_engine.connect() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "a9b8c7d6e5f4")
            # Simulate a legacy DB whose schema reached a9b8c7d6e5f4 while alembic_version stayed at 9c2e7a1b4d60.
            conn.exec_driver_sql("UPDATE alembic_version SET version_num = '9c2e7a1b4d60'")
            conn.commit()

        run_alembic_upgrade(test_engine)

        head_rev = ScriptDirectory.from_config(cfg).get_current_head()
        with test_engine.connect() as conn:
            version = conn.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
            assert version == head_rev
            inspector = sa.inspect(conn)
            assert inspector.has_table("organization_settings")
            class_cols = {col["name"] for col in inspector.get_columns("classes")}
            user_cols = {col["name"] for col in inspector.get_columns("users")}
            assert "max_students" in class_cols
            assert "two_factor_last_used_step" in user_cols
    finally:
        test_engine.dispose()


def test_pyinstaller_specs_bundle_alembic():
    repo_root = Path(__file__).resolve().parents[2]
    assert not (repo_root / "EduManagerBackend.spec").exists(), "Duplicate root EduManagerBackend.spec should stay removed"
    spec_path = repo_root / "backend" / "EduManagerBackend.spec"
    text = spec_path.read_text(encoding="utf-8")
    assert "alembic.ini" in text, spec_path
    assert "'alembic'" in text, spec_path
    assert "collect_submodules('alembic')" in text, spec_path
