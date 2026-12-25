import os
import sys
import pytest
import sqlite3
import hashlib
from unittest.mock import patch, MagicMock

# We need to import the script, so we append the scripts dir to sys.path
scripts_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "scripts"))
if scripts_dir not in sys.path:
    sys.path.append(scripts_dir)

import production_db_mutation

@pytest.fixture
def dummy_db(tmp_path):
    db_path = tmp_path / "dummy.db"
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    cursor.execute("CREATE TABLE test (id INTEGER PRIMARY KEY, val TEXT)")
    cursor.execute("INSERT INTO test (val) VALUES ('a')")
    conn.commit()
    conn.close()
    
    h = hashlib.sha256()
    with open(db_path, 'rb') as f:
        h.update(f.read())
    return str(db_path), h.hexdigest().upper()

def mock_operation(cursor):
    cursor.execute("DELETE FROM test")
    return cursor.rowcount

def test_dry_run_performs_zero_writes(dummy_db):
    db_path, db_hash = dummy_db
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path):
        with patch.dict(production_db_mutation.MUTATION_OPERATIONS, {"mock_op": mock_operation}):
            test_args = ["script.py", "--operation", "mock_op", "--expected-sha256", db_hash]
            with patch.object(sys, 'argv', test_args):
                try:
                    production_db_mutation.main()
                except SystemExit:
                    pass
                
    # Verify DB is unchanged
    h = hashlib.sha256()
    with open(db_path, 'rb') as f:
        h.update(f.read())
    assert h.hexdigest().upper() == db_hash

def test_missing_expected_sha_refused(dummy_db):
    db_path, db_hash = dummy_db
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path):
        with patch.dict(production_db_mutation.MUTATION_OPERATIONS, {"mock_op": mock_operation}):
            test_args = ["script.py", "--operation", "mock_op"]
            with patch.object(sys, 'argv', test_args):
                with pytest.raises(SystemExit) as exc:
                    production_db_mutation.main()
                # Missing argument throws code 2 in argparse
                assert exc.value.code == 2

def test_wrong_expected_sha_refused(dummy_db, capsys):
    db_path, db_hash = dummy_db
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path):
        with patch.dict(production_db_mutation.MUTATION_OPERATIONS, {"mock_op": mock_operation}):
            test_args = ["script.py", "--operation", "mock_op", "--expected-sha256", "BADHASH"]
            with patch.object(sys, 'argv', test_args):
                with pytest.raises(SystemExit) as exc:
                    production_db_mutation.main()
                assert exc.value.code == 1
                assert "Expected SHA256 does not match" in capsys.readouterr().out

def test_apply_production_alone_refused(dummy_db, capsys):
    db_path, db_hash = dummy_db
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path):
        with patch.dict(production_db_mutation.MUTATION_OPERATIONS, {"mock_op": mock_operation}):
            test_args = ["script.py", "--operation", "mock_op", "--expected-sha256", db_hash, "--apply-production"]
            with patch.object(sys, 'argv', test_args):
                with pytest.raises(SystemExit) as exc:
                    production_db_mutation.main()
                assert exc.value.code == 1
                assert "requires --acknowledge-production-write" in capsys.readouterr().out

def test_arbitrary_operation_refused(dummy_db, capsys):
    db_path, db_hash = dummy_db
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path):
        test_args = ["script.py", "--operation", "unknown_op", "--expected-sha256", db_hash]
        with patch.object(sys, 'argv', test_args):
            with pytest.raises(SystemExit) as exc:
                production_db_mutation.main()
            assert exc.value.code == 1
            assert "Arbitrary SQL is forbidden" in capsys.readouterr().out

def test_authorized_write_succeeds(dummy_db, tmp_path):
    db_path, db_hash = dummy_db
    backups_dir = str(tmp_path / "backups")
    
    with patch("production_db_mutation.PRODUCTION_DB_PATH", db_path), \
         patch("production_db_mutation.BACKUPS_DIR", backups_dir):
        with patch.dict(production_db_mutation.MUTATION_OPERATIONS, {"mock_op": mock_operation}):
            test_args = [
                "script.py", 
                "--operation", "mock_op", 
                "--expected-sha256", db_hash,
                "--apply-production",
                "--acknowledge-production-write"
            ]
            with patch.object(sys, 'argv', test_args):
                try:
                    production_db_mutation.main()
                except SystemExit:
                    pytest.fail("Should not exit on success")
                    
    # Verify mutation happened
    conn = sqlite3.connect(db_path)
    count = conn.execute("SELECT count(*) FROM test").fetchone()[0]
    conn.close()
    assert count == 0
    
    # Verify backup was created
    assert len(os.listdir(backups_dir)) == 1

