import argparse
import os
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

# Add backend to sys.path to import safety utils
sys.path.insert(0, os.path.abspath("backend"))
from app.utils.db_safety import safe_delete_db


def _sqlite_url_for(path: Path) -> str:
    return f"sqlite:///{path.resolve().as_posix()}"


def run_command(cmd, cwd=None, env=None) -> bool:
    print(f"\n> Running: {cmd} (cwd: {cwd or '.'})")
    run_env = os.environ.copy()
    if env:
        run_env.update(env)
    result = subprocess.run(cmd, shell=True, cwd=cwd, env=run_env)
    if result.returncode != 0:
        print(f"\n[ERROR] Command failed with exit code {result.returncode}")
        return False
    return True


def terminate_qa_processes(qa_run_id: str) -> None:
    if os.name != "nt" or not qa_run_id:
        return
    # Avoid deprecated wmic (removed in newer Windows 11 builds).
    ps_script = (
        f"$tag = 'x-qa-harness:{qa_run_id}'; "
        "Get-CimInstance Win32_Process | "
        "Where-Object { $_.CommandLine -and $_.CommandLine.Contains($tag) } | "
        "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_script],
        capture_output=True,
        check=False,
    )


def main():
    parser = argparse.ArgumentParser(description="EduManager QA Safety Harness Orchestrator")
    parser.add_argument(
        "mode",
        choices=["backend", "backend-smoke", "backend-full", "unit", "e2e", "all"],
        help=(
            "Mode: backend / backend-full (full backend pytest suite), "
            "backend-smoke (fast subset), unit (Vitest + desktop node --test), "
            "e2e (Playwright browser suite), all (backend + unit + e2e)"
        ),
    )
    parser.add_argument(
        "--e2e-target",
        default="--project=chromium",
        help="Optional Playwright arguments/specs (default: --project=chromium)",
    )
    parser.add_argument(
        "--backend-target",
        default=None,
        help="Optional pytest target/args for isolated backend runs (e.g. 'tests/test_auth.py -q')",
    )
    args = parser.parse_args()

    runtime_dir = Path(".runtime")
    runtime_dir.mkdir(exist_ok=True)
    lock_file = runtime_dir / "qa_safe.lock"

    if lock_file.exists():
        print(f"\n[ERROR] QA Safety Harness is already running! (Lock file exists: {lock_file})")
        print("Concurrent QA invocations are deterministically forbidden to prevent DB/Port corruption.")
        sys.exit(1)

    lock_file.touch()
    qa_run_id = str(uuid.uuid4())
    temp_dir = Path(tempfile.mkdtemp(prefix=f"edumanager_qa_{qa_run_id[:8]}_"))
    pytest_db_url = _sqlite_url_for(temp_dir / "edumanager_pytest.db")
    e2e_db_url = _sqlite_url_for(temp_dir / f"edumanager_e2e_{qa_run_id[:8]}.db")

    print("=== Recording Production DB Baseline ===")
    success = True

    if not run_command("python scripts/qa_db_guard.py before"):
        if lock_file.exists():
            lock_file.unlink()
        sys.exit(1)

    try:
        if args.mode in ("backend", "backend-smoke", "backend-full", "all"):
            print("\n=== Cleaning Isolated Pytest DB ===")
            safe_delete_db(pytest_db_url)

            print("\n=== Running Backend Tests ===")
            if args.backend_target:
                target = args.backend_target
            elif args.mode == "backend-smoke":
                target = (
                    "tests/test_safety_harness.py "
                    "tests/test_recurring_weekday_rule_edit.py "
                    "tests/test_recurrence_rule_integrity.py -v"
                )
            else:
                target = "tests -q"

            env = {
                "DATABASE_URL": pytest_db_url,
                "TEST_DATABASE_URL": pytest_db_url,
            }
            if not run_command(f"{sys.executable} -m pytest {target}", cwd="backend", env=env):
                success = False

        if args.mode in ("unit", "all") and success:
            print("\n=== Running Frontend Vitest Suite ===")
            npm_cmd = "cmd /c npm test" if os.name == "nt" else "npm test"
            if not run_command(npm_cmd, cwd="frontend"):
                success = False

            if success:
                print("\n=== Running Desktop Node Test Suite ===")
                if not run_command(npm_cmd, cwd="desktop"):
                    success = False

        if args.mode in ("e2e", "all") and success:
            print("\n=== Cleaning Isolated E2E DB ===")
            safe_delete_db(e2e_db_url)
            terminate_qa_processes(qa_run_id)

            print("\n=== Running Playwright E2E Tests (Alembic + DEMO_MODE=false) ===")
            npx_cmd = f"cmd /c npx playwright test {args.e2e_target}" if os.name == "nt" else f"npx playwright test {args.e2e_target}"
            env = {
                "DATABASE_URL": e2e_db_url,
                "E2E_RUN_ID": qa_run_id[:12],
                "QA_RUN_ID": qa_run_id,
                "DEMO_MODE": "false",
            }
            if not run_command(npx_cmd, cwd="frontend", env=env):
                success = False

            print("\n=== Cleaning Up Playwright Processes ===")
            terminate_qa_processes(qa_run_id)
    finally:
        print("\n=== Cleaning Temp QA Databases ===")
        for db_url in (pytest_db_url, e2e_db_url):
            try:
                safe_delete_db(db_url)
            except Exception:
                pass
        try:
            temp_dir.rmdir()
        except OSError:
            pass

        print("\n=== Verifying Safety Sentinel ===")
        if not run_command("python scripts/qa_db_guard.py after"):
            success = False

        if lock_file.exists():
            lock_file.unlink()

    if not success:
        print("\n[FAIL] QA SAFETY HARNESS: Tests or safety checks FAILED.")
        sys.exit(1)

    print("\n[PASS] QA SAFETY HARNESS: All tests passed and production DB is safe.")


if __name__ == "__main__":
    main()
