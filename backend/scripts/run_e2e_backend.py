"""Boot an isolated, Alembic-migrated backend server for Playwright E2E."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.utils.db_safety import assert_test_database, safe_delete_db


def main() -> int:
    parser = argparse.ArgumentParser(description="Run isolated Alembic-migrated backend for E2E.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    db_url = os.environ.get("DATABASE_URL", "").strip()
    if not db_url:
        raise RuntimeError("DATABASE_URL must be set for E2E backend startup.")

    assert_test_database(db_url, context="Playwright E2E startup")
    safe_delete_db(db_url)

    child_env = os.environ.copy()
    child_env["DATABASE_URL"] = db_url
    child_env["DEMO_MODE"] = "false"
    child_env.setdefault(
        "SECRET_KEY",
        "e2e-only-isolated-secret-key-minimum-32-chars",
    )
    child_env.setdefault("ENVIRONMENT", "development")

    print(f"[E2E Backend] Running Alembic upgrade head on {db_url}...", flush=True)
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(BACKEND_DIR),
        env=child_env,
        check=True,
    )

    print("[E2E Backend] Seeding baseline E2E data...", flush=True)
    subprocess.run(
        [sys.executable, "-c", "from seed.demo_data import seed_data; seed_data()"],
        cwd=str(BACKEND_DIR),
        env=child_env,
        check=True,
    )

    uvicorn_cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "app.main:app",
        "--host",
        args.host,
        "--port",
        str(args.port),
    ]
    qa_run_id = os.environ.get("QA_RUN_ID", "").strip()
    if qa_run_id:
        uvicorn_cmd.extend(["--header", f"x-qa-harness:{qa_run_id}"])

    print(f"[E2E Backend] Launching Uvicorn on {args.host}:{args.port} (DEMO_MODE=false)...", flush=True)
    result = subprocess.run(uvicorn_cmd, cwd=str(BACKEND_DIR), env=child_env)
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
