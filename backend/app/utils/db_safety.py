import os
import re
from pathlib import Path

PRODUCTION_DB_NAME = "edumanager.db"
APPROVED_TEST_DBS = {
    "edumanager_pytest.db",
    "edumanager_e2e.db",
    "edumanager_migration.db",
    "edumanager_test.db", # Some tests might use this generic name
}

def is_isolated_playwright_database(path: Path) -> bool:
    """Allow per-run Playwright databases without weakening production protection."""
    return path.name.startswith("edumanager_e2e_") and path.name.endswith(".db")

def resolve_database_path(db_url: str) -> Path:
    """Resolve a SQLAlchemy SQLite URL to an absolute filesystem Path."""
    if not db_url.startswith("sqlite:///"):
        raise ValueError(f"Unsupported database URL format for safety checks: {db_url}")
    
    path_str = db_url[10:]
    
    if path_str.startswith("./"):
        path_str = path_str[2:]
        return (Path(os.getcwd()) / path_str).resolve()
    elif path_str.startswith("/"):
        # Absolute path in unix sqlite:////tmp/foo.db -> /tmp/foo.db
        # Windows absolute: sqlite:////C:/foo.db -> C:/foo.db
        if os.name == 'nt' and len(path_str) >= 3 and path_str[2] == ':':
            return Path(path_str[1:]).resolve()
        return Path(path_str).resolve()
    else:
        return (Path(os.getcwd()) / path_str).resolve()

def is_production_database(db_url: str) -> bool:
    try:
        path = resolve_database_path(db_url)
        return path.name == PRODUCTION_DB_NAME
    except ValueError:
        return False

def classify_database_role(db_url: str) -> str:
    try:
        path = resolve_database_path(db_url)
    except ValueError:
        return "UNKNOWN"
    
    if path.name == PRODUCTION_DB_NAME:
        return "PRODUCTION"
    elif path.name in APPROVED_TEST_DBS or is_isolated_playwright_database(path):
        if "pytest" in path.name:
            return "PYTEST"
        elif "e2e" in path.name:
            return "PLAYWRIGHT"
        elif "migration" in path.name:
            return "MIGRATION"
        return "TEST"
    else:
        return "UNAPPROVED_TEST"

def assert_not_production_database(db_url: str, context: str = "operation"):
    if is_production_database(db_url):
        raise RuntimeError(f"SAFETY ABORT: Attempted to perform {context} on the PRODUCTION database: {db_url}")

def assert_test_database(db_url: str, context: str = "test"):
    role = classify_database_role(db_url)
    if role == "PRODUCTION":
        raise RuntimeError(f"SAFETY ABORT: Attempted to run {context} on the PRODUCTION database: {db_url}")
    if role in ("UNKNOWN", "UNAPPROVED_TEST"):
        try:
            path = resolve_database_path(db_url).name
        except ValueError:
            path = db_url
        raise RuntimeError(f"SAFETY ABORT: Database {path} is not an explicitly approved test database for {context}.")

def safe_delete_db(db_url: str):
    """Safely delete a database file, refusing if it is the production database."""
    role = classify_database_role(db_url)
    if role == "PRODUCTION":
        raise RuntimeError(f"SAFETY ABORT: Attempted to DELETE the PRODUCTION database: {db_url}")
    if role not in ("PYTEST", "PLAYWRIGHT", "TEST", "MIGRATION"):
        raise RuntimeError(f"SAFETY ABORT: Attempted to delete an unapproved database: {db_url}")
        
    path = resolve_database_path(db_url)
    
    # Delete main db file
    if path.exists():
        path.unlink()
        
    # Delete SQLite WAL and SHM files
    wal_path = path.with_name(f"{path.name}-wal")
    if wal_path.exists():
        wal_path.unlink()
        
    shm_path = path.with_name(f"{path.name}-shm")
    if shm_path.exists():
        shm_path.unlink()
