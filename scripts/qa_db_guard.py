import os
import sys
import hashlib
import sqlite3
import json
import tempfile
from pathlib import Path

DB_PATH = Path(os.environ.get("QA_DB_PATH", "backend/edumanager.db"))
STATE_FILE = Path(os.environ.get("QA_STATE_FILE", "scripts/.qa_db_state.json"))

CRITICAL_TABLES = [
    "lessons",
    "lesson_students",
    "attendance",
    "tuition_payments",
    "tuition_invoices",
]

OPTIONAL_EXTENDED_TABLES = [
    "students",
    "classes",
    "teachers",
    "users",
]


def hash_file(path: Path) -> str:
    sha256 = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(4096), b""):
            sha256.update(chunk)
    return sha256.hexdigest().upper()


def get_companion_files_state(db_path: Path) -> dict:
    files = {
        "db": db_path,
        "wal": db_path.with_name(f"{db_path.name}-wal"),
        "shm": db_path.with_name(f"{db_path.name}-shm"),
    }
    state = {}
    for key, file_path in files.items():
        if file_path.exists():
            state[key] = {
                "exists": True,
                "size": file_path.stat().st_size,
                "sha256": hash_file(file_path),
            }
        else:
            state[key] = {
                "exists": False,
                "size": 0,
                "sha256": None,
            }
    return state


def _copy_file_bytes(src: Path, dst: Path) -> None:
    with open(src, "rb") as f_src, open(dst, "wb") as f_dst:
        for chunk in iter(lambda: f_src.read(65536), b""):
            f_dst.write(chunk)


def get_row_counts(db_path: Path) -> dict:
    # Copy .db and -wal byte-for-byte into an isolated temp directory before
    # opening SQLite so we never mutate the source -shm WAL-index file.
    with tempfile.TemporaryDirectory(prefix="edumanager_db_guard_") as tmpdir:
        tmp_dir = Path(tmpdir)
        tmp_db = tmp_dir / db_path.name
        _copy_file_bytes(db_path, tmp_db)

        wal_path = db_path.with_name(f"{db_path.name}-wal")
        if wal_path.exists():
            _copy_file_bytes(wal_path, tmp_dir / wal_path.name)

        conn = sqlite3.connect(tmp_db)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT name FROM sqlite_master WHERE type='table'")
            existing_tables = {row[0] for row in cursor.fetchall()}

            counts = {}
            for table in CRITICAL_TABLES:
                cursor.execute(f"SELECT count(*) FROM {table}")
                counts[table] = cursor.fetchone()[0]

            for table in OPTIONAL_EXTENDED_TABLES:
                if table in existing_tables:
                    cursor.execute(f"SELECT count(*) FROM {table}")
                    counts[table] = cursor.fetchone()[0]
            return counts
        finally:
            conn.close()


def get_state() -> dict:
    if not DB_PATH.exists():
        print(f"Error: Database {DB_PATH} does not exist.")
        sys.exit(1)

    files_state = get_companion_files_state(DB_PATH)
    return {
        "hash": files_state["db"]["sha256"],
        "files": files_state,
        "counts": get_row_counts(DB_PATH),
    }


def record_before():
    state = get_state()
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)
    print("QA DB Guard: Baseline state recorded successfully.")
    print(f"Hash: {state['hash']}")
    for key in ("wal", "shm"):
        info = state["files"][key]
        if info["exists"]:
            print(f"{key.upper()} Hash ({info['size']} bytes): {info['sha256']}")


def verify_after():
    if not STATE_FILE.exists():
        print("Error: No before state recorded. Run 'python scripts/qa_db_guard.py before' first.")
        sys.exit(1)

    with open(STATE_FILE, "r", encoding="utf-8") as f:
        before_state = json.load(f)

    after_state = get_state()
    changed = False

    if before_state["hash"] != after_state["hash"]:
        print("CRITICAL SAFETY FAILURE: Production database hash changed!")
        print(f"Before: {before_state['hash']}")
        print(f"After:  {after_state['hash']}")
        changed = True

    before_files = before_state.get("files") or {}
    after_files = after_state.get("files") or {}
    for key in ("db", "wal", "shm"):
        b_file = before_files.get(key)
        a_file = after_files.get(key)
        if b_file is not None and a_file is not None and b_file != a_file:
            print(f"CRITICAL SAFETY FAILURE: Production database companion file '{key}' changed!")
            print(f"Before: {b_file}")
            print(f"After:  {a_file}")
            changed = True

    for table, b_count in before_state["counts"].items():
        a_count = after_state["counts"].get(table)
        if b_count != a_count:
            print(f"CRITICAL SAFETY FAILURE: Table '{table}' row count changed! Before: {b_count}, After: {a_count}")
            changed = True

    if changed:
        sys.exit(1)
    else:
        print("QA DB Guard: Database is fully intact and unchanged.")


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("before", "after"):
        print("Usage: python qa_db_guard.py [before|after]")
        sys.exit(1)

    command = sys.argv[1]
    if command == "before":
        record_before()
    elif command == "after":
        verify_after()
