import pytest
import os
import sys
import tempfile
import json
import sqlite3
import subprocess
from pathlib import Path
from unittest.mock import patch
from app.utils.db_safety import (
    resolve_database_path,
    is_production_database,
    classify_database_role,
    assert_test_database,
    safe_delete_db
)

def test_production_db_path_recognized():
    assert is_production_database("sqlite:///./edumanager.db") is True
    assert classify_database_role("sqlite:///./edumanager.db") == "PRODUCTION"

def test_pytest_db_recognized():
    assert classify_database_role("sqlite:///./edumanager_pytest.db") == "PYTEST"

def test_e2e_db_recognized():
    assert classify_database_role("sqlite:///./edumanager_e2e.db") == "PLAYWRIGHT"
    assert classify_database_role("sqlite:///./edumanager_e2e_run_20261013.db") == "PLAYWRIGHT"

def test_arbitrary_db_rejected():
    assert classify_database_role("sqlite:///./random_dev.db") == "UNAPPROVED_TEST"
    with pytest.raises(RuntimeError, match="not an explicitly approved test database"):
        assert_test_database("sqlite:///./random_dev.db")

def test_sqlite_relative_path_normalization():
    # Should resolve to current working directory
    path = resolve_database_path("sqlite:///edumanager.db")
    assert path.name == "edumanager.db"
    assert path.is_absolute()
    
    path2 = resolve_database_path("sqlite:///./edumanager.db")
    assert path2.name == "edumanager.db"
    assert path2.is_absolute()

def test_absolute_path_normalization():
    if os.name == 'nt':
        # Windows style absolute
        path = resolve_database_path("sqlite:////C:/temp/edumanager.db")
        assert str(path).replace('\\', '/').lower().endswith("c:/temp/edumanager.db")
    else:
        # Unix style absolute
        path = resolve_database_path("sqlite:////tmp/edumanager.db")
        assert str(path) == "/tmp/edumanager.db"

def test_production_cleanup_refused():
    with pytest.raises(RuntimeError, match="Attempted to DELETE the PRODUCTION database"):
        safe_delete_db("sqlite:///./edumanager.db")

def test_production_pytest_connection_refused():
    with pytest.raises(RuntimeError, match="Attempted to run pytest on the PRODUCTION database"):
        assert_test_database("sqlite:///./edumanager.db", context="pytest")

def test_approved_test_db_accepted():
    # Should not raise exception
    assert_test_database("sqlite:///./edumanager_pytest.db", context="pytest")
    assert_test_database("sqlite:///./edumanager_e2e.db", context="playwright")
    assert_test_database("sqlite:///./edumanager_e2e_isolated_run.db", context="playwright")
    assert_test_database("sqlite:///./edumanager_test.db", context="test")

# Test the sentinel script
def test_db_hash_sentinel(tmp_path):
    # Setup dummy db and sentinel
    db_file = tmp_path / "dummy_production.db"
    state_file = tmp_path / ".qa_db_state.json"
    
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    # Create critical tables
    for table in ["lessons", "lesson_students", "attendance", "tuition_payments", "tuition_invoices"]:
        cursor.execute(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)")
    conn.commit()
    conn.close()
    
    script_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "scripts", "qa_db_guard.py")
    
    env = os.environ.copy()
    
    # 1. Patch the script inside its execution (it relies on hardcoded paths)
    # We will run the python script via subprocess, but we can't easily mock hardcoded paths.
    # Instead, we will directly import it and mock its global variables.
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_db_guard", script_path)
    qa_db_guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(qa_db_guard)
    
    qa_db_guard.DB_PATH = db_file
    qa_db_guard.STATE_FILE = state_file
    
    # Test record before
    qa_db_guard.record_before()
    assert state_file.exists()
    
    # Test passes unchanged DB
    try:
        qa_db_guard.verify_after()
    except SystemExit as e:
        pytest.fail(f"verify_after unexpectedly exited: {e}")
        
    # Modify DB
    conn = sqlite3.connect(db_file)
    conn.execute("INSERT INTO lessons DEFAULT VALUES")
    conn.commit()
    conn.close()
    
    # Test detects change
    with pytest.raises(SystemExit):
        qa_db_guard.verify_after()

def test_production_e2e_target_refused():
    with pytest.raises(RuntimeError, match="Attempted to run playwright on the PRODUCTION database"):
        assert_test_database("sqlite:///./edumanager.db", context="playwright")

def test_production_migration_refused():
    with pytest.raises(RuntimeError, match="Attempted to run migration on the PRODUCTION database"):
        assert_test_database("sqlite:///./edumanager.db", context="migration")

def test_disposable_migration_allowed():
    # Should not raise exception
    assert_test_database("sqlite:///./edumanager_migration.db", context="migration")

def test_qa_safe_child_command_failure_propagates():
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("subprocess.run") as mock_run:
        mock_run.return_value.returncode = 1
        
        assert qa_safe.run_command("fake_command") is False
        
        with patch.object(sys, "argv", ["qa_safe.py", "backend"]):
            with pytest.raises(SystemExit) as exc:
                qa_safe.main()
            assert exc.value.code == 1

def test_qa_safe_all_mode_propagates_child_failure():
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd:
        # DB setup passes, but backend fails
        def side_effect(cmd, *args, **kwargs):
            if "qa_db_guard.py" in cmd:
                return True
            if "pytest" in cmd:
                return False
            return True
            
        mock_run_cmd.side_effect = side_effect
        
        with patch.object(sys, "argv", ["qa_safe.py", "all"]):
            with pytest.raises(SystemExit) as exc:
                qa_safe.main()
            assert exc.value.code == 1

def test_qa_safe_all_mode_succeeds():
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd:
        mock_run_cmd.return_value = True
        
        with patch.object(sys, "argv", ["qa_safe.py", "all"]):
            try:
                qa_safe.main()
            except SystemExit:
                pytest.fail("main() unexpectedly called sys.exit(1)")
        
        # Check command construction: full backend suite, unit suites, and full E2E
        calls = [call.args[0] for call in mock_run_cmd.call_args_list]
        assert any("pytest tests -q" in cmd for cmd in calls)
        assert any("npm test" in cmd for cmd in calls)
        assert any("playwright test --project=chromium" in cmd for cmd in calls)

def test_qa_safe_backend_full_mode_succeeds():
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd, \
         patch("qa_safe.safe_delete_db"):
        mock_run_cmd.return_value = True
        
        with patch.object(sys, "argv", ["qa_safe.py", "backend-full"]):
            try:
                qa_safe.main()
            except SystemExit:
                pytest.fail("main() unexpectedly called sys.exit(1)")
        
        # Check command construction
        calls = [call.args[0] for call in mock_run_cmd.call_args_list]
        assert any("pytest tests -q" in cmd for cmd in calls)
        env_calls = [call.kwargs.get("env") for call in mock_run_cmd.call_args_list if call.kwargs.get("env")]
        assert any(str(e.get("DATABASE_URL", "")).endswith("/edumanager_pytest.db") for e in env_calls)

def test_qa_safe_backend_full_mode_propagates_child_failure():
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd, \
         patch("qa_safe.safe_delete_db"):
        def side_effect(cmd, *args, **kwargs):
            if "qa_db_guard.py" in cmd:
                return True
            if "pytest" in cmd:
                return False
            return True
            
        mock_run_cmd.side_effect = side_effect
        
        with patch.object(sys, "argv", ["qa_safe.py", "backend-full"]):
            with pytest.raises(SystemExit) as exc:
                qa_safe.main()
            assert exc.value.code == 1

def test_qa_safe_lock_concurrent_invocation(tmp_path):
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)

    with patch("qa_safe.Path") as mock_path:
        mock_lock_file = mock_path.return_value / "qa_safe.lock"
        mock_lock_file.exists.return_value = True
        
        with patch.object(sys, "argv", ["qa_safe.py", "all"]):
            with pytest.raises(SystemExit) as exc:
                qa_safe.main()
            assert exc.value.code == 1

def test_qa_safe_lock_cleanup_on_success(tmp_path):
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd, \
         patch("qa_safe.Path") as mock_path, \
         patch("qa_safe.safe_delete_db"), \
         patch("subprocess.run"):
        mock_run_cmd.return_value = True
        
        mock_lock_file = mock_path.return_value / "qa_safe.lock"
        mock_lock_file.exists.side_effect = [False, True]
        
        with patch.object(sys, "argv", ["qa_safe.py", "all"]):
            try:
                qa_safe.main()
            except SystemExit:
                pytest.fail("main() unexpectedly called sys.exit")
                
        mock_lock_file.unlink.assert_called_once()

def test_qa_safe_targeted_cleanup(tmp_path):
    qa_safe_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "qa_safe.py")
    
    import importlib.util
    spec = importlib.util.spec_from_file_location("qa_safe", qa_safe_path)
    qa_safe = importlib.util.module_from_spec(spec)
    sys.modules["qa_safe"] = qa_safe
    spec.loader.exec_module(qa_safe)
    
    with patch("qa_safe.run_command") as mock_run_cmd, \
         patch("qa_safe.Path") as mock_path, \
         patch("qa_safe.safe_delete_db"), \
         patch("subprocess.run") as mock_sub_run:
        mock_run_cmd.return_value = True
        
        mock_lock_file = mock_path.return_value / "qa_safe.lock"
        mock_lock_file.exists.return_value = False
        
        with patch.object(sys, "argv", ["qa_safe.py", "e2e"]):
            try:
                qa_safe.main()
            except SystemExit:
                pass
                
        calls = [
            " ".join(call.args[0]) if isinstance(call.args[0], (list, tuple)) else str(call.args[0])
            for call in mock_sub_run.call_args_list
            if call.args
        ]
        if os.name == "nt":
            assert any("x-qa-harness" in cmd for cmd in calls)
        assert not any("wmic" in cmd.lower() for cmd in calls)
        assert not any("uvicorn app.main:app" in cmd and "x-qa-harness" not in cmd for cmd in calls)

def test_db_hash_sentinel_detects_wal_only_change(tmp_path):
    db_file = tmp_path / "dummy_production.db"
    wal_file = tmp_path / "dummy_production.db-wal"
    state_file = tmp_path / ".qa_db_state.json"

    conn = sqlite3.connect(db_file)
    conn_reader = None
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        for table in ["lessons", "lesson_students", "attendance", "tuition_payments", "tuition_invoices"]:
            conn.execute(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)")
        conn.commit()

        # Hold an active read snapshot so SQLite keeps uncommitted/uncheckpointed frames in -wal
        conn_reader = sqlite3.connect(db_file)
        conn_reader.execute("BEGIN")
        conn_reader.execute("SELECT count(*) FROM lessons").fetchone()

        conn.execute("INSERT INTO lessons DEFAULT VALUES")
        conn.commit()
        assert wal_file.exists() and wal_file.stat().st_size > 0

        script_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "scripts", "qa_db_guard.py")
        import importlib.util
        spec = importlib.util.spec_from_file_location("qa_db_guard", script_path)
        qa_db_guard = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(qa_db_guard)

        qa_db_guard.DB_PATH = db_file
        qa_db_guard.STATE_FILE = state_file

        qa_db_guard.record_before()
        before_db_bytes = db_file.read_bytes()
        qa_db_guard.verify_after()

        # Write another transaction while the reader snapshot prevents checkpointing into .db
        conn.execute("INSERT INTO lessons DEFAULT VALUES")
        conn.commit()
        assert db_file.read_bytes() == before_db_bytes

        with pytest.raises(SystemExit):
            qa_db_guard.verify_after()
    finally:
        if conn_reader is not None:
            conn_reader.close()
        conn.close()


def test_database_py_refuses_production_without_allow_flag():
    backend_dir = Path(__file__).resolve().parents[1]
    env = os.environ.copy()
    env.pop("QA_RUN_ID", None)
    env.pop("EDUMANAGER_ALLOW_PROD_DB", None)
    env["DATABASE_URL"] = "sqlite:///./edumanager.db"
    env["PYTHONPATH"] = str(backend_dir)
    script = "import sys; assert 'pytest' not in sys.modules; from app.database import engine"
    res = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True, cwd=backend_dir)
    assert res.returncode == 1
    assert "SAFETY ABORT" in (res.stdout + res.stderr)


def test_database_py_refuses_unittest_even_with_allow_flag():
    backend_dir = Path(__file__).resolve().parents[1]
    env = os.environ.copy()
    env.pop("QA_RUN_ID", None)
    env["EDUMANAGER_ALLOW_PROD_DB"] = "1"
    env["DATABASE_URL"] = "sqlite:///./edumanager.db"
    env["PYTHONPATH"] = str(backend_dir)
    script = "import unittest; from app.database import engine"
    res = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True, cwd=backend_dir)
    assert res.returncode == 1
    assert "SAFETY ABORT" in (res.stdout + res.stderr)


def test_database_py_allows_production_with_explicit_allow_flag():
    backend_dir = Path(__file__).resolve().parents[1]
    env = os.environ.copy()
    env.pop("QA_RUN_ID", None)
    env["EDUMANAGER_ALLOW_PROD_DB"] = "1"
    env["DATABASE_URL"] = "sqlite:///./edumanager.db"
    env["PYTHONPATH"] = str(backend_dir)
    script = (
        "import sys; "
        "assert 'pytest' not in sys.modules and 'unittest' not in sys.modules; "
        "from app.database import engine; "
        "print('OK')"
    )
    res = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True, cwd=backend_dir)
    assert res.returncode == 0, res.stderr
    assert "OK" in res.stdout

def test_database_py_allows_qa_run_id_with_approved_test_db():
    import subprocess
    import os
    env = os.environ.copy()
    env["QA_RUN_ID"] = "test1234"
    env["DATABASE_URL"] = "sqlite:///./edumanager_e2e.db"
    env["PYTHONPATH"] = "."
    script = "import sys; from app.database import engine; print('OK')"
    res = subprocess.run(["python", "-c", script], env=env, capture_output=True, text=True, cwd=".")
    assert res.returncode == 0, res.stderr
    assert "OK" in res.stdout

def test_database_py_refuses_qa_run_id_with_production_db():
    import subprocess
    import os
    env = os.environ.copy()
    env["QA_RUN_ID"] = "test1234"
    env["DATABASE_URL"] = "sqlite:///./edumanager.db"
    env["PYTHONPATH"] = "."
    script = "from app.database import engine"
    res = subprocess.run(["python", "-c", script], env=env, capture_output=True, text=True, cwd=".")
    assert res.returncode == 1
    assert "SAFETY ABORT" in (res.stdout + res.stderr)

def test_database_py_refuses_qa_run_id_with_arbitrary_db():
    import subprocess
    import os
    env = os.environ.copy()
    env["QA_RUN_ID"] = "test1234"
    env["DATABASE_URL"] = "sqlite:///./some_random_unapproved.db"
    env["PYTHONPATH"] = "."
    script = "from app.database import engine"
    res = subprocess.run(["python", "-c", script], env=env, capture_output=True, text=True, cwd=".")
    assert res.returncode == 1
    assert "SAFETY ABORT" in (res.stdout + res.stderr)

def test_pytest_behavior_remains_unchanged():
    import subprocess
    import os
    env = os.environ.copy()
    env["DATABASE_URL"] = "sqlite:///./some_random_unapproved.db"
    env["PYTHONPATH"] = "."
    script = "import sys; sys.modules['pytest'] = True; from app.database import engine"
    res = subprocess.run(["python", "-c", script], env=env, capture_output=True, text=True, cwd=".")
    assert res.returncode == 1
    assert "SAFETY ABORT" in (res.stdout + res.stderr)
