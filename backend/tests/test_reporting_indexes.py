import os
import sqlite3
import subprocess
import sys
from pathlib import Path


EXPECTED_REPORTING_INDEXES = {
    "ix_lessons_active_date_status",
    "ix_tuition_active_period_remaining",
    "ix_attendance_active_lesson",
}


def test_reporting_indexes_are_created_by_head_migration(tmp_path):
    """Verify the migration creates reporting indexes in a clean isolated database.

    This deliberately does not inspect the developer's production database:
    CI may not have that file, and a missing file must never turn this test
    into a silent pass.
    """
    backend_dir = Path(__file__).resolve().parents[1]
    database = tmp_path / "edumanager_migration.db"
    db_url = f"sqlite:///{database.as_posix()}"

    env = os.environ.copy()
    env["ALEMBIC_DB_URL"] = db_url
    env["DATABASE_URL"] = db_url

    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=backend_dir,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, (
        "Alembic upgrade failed for the isolated reporting-index database:\n"
        f"{result.stdout}\n{result.stderr}"
    )

    conn = sqlite3.connect(database)
    try:
        names = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='index'"
            )
        }
    finally:
        conn.close()

    missing = EXPECTED_REPORTING_INDEXES - names
    assert not missing, (
        "Missing reporting indexes after head migration: "
        f"{sorted(missing)}"
    )
