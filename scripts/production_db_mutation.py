import argparse
import sys
import sqlite3
import hashlib
import os
import shutil
import datetime

PRODUCTION_DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend", "edumanager.db"))
BACKUPS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend", "backups"))

# Defined registry of specific, reviewed data mutations
# Each operation takes a DB cursor and returns the number of mutated rows, or raises an exception.
# NO ARBITRARY SQL ALLOWED.
MUTATION_OPERATIONS = {
    # Example operation (empty for now, serves as template)
    "repair_orphan_relationships_v1": lambda cursor: 0 
}

def get_file_hash(path: str) -> str:
    if not os.path.exists(path):
        return ""
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(4096), b''):
            h.update(chunk)
    return h.hexdigest().upper()

def perform_backup() -> str:
    os.makedirs(BACKUPS_DIR, exist_ok=True)
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = os.path.join(BACKUPS_DIR, f"edumanager_mutation_backup_{timestamp}.db")
    src = sqlite3.connect(f"file:{PRODUCTION_DB_PATH}?mode=ro", uri=True, timeout=30)
    dst = sqlite3.connect(backup_path, timeout=30)
    try:
        src.backup(dst)
        dst.commit()
    finally:
        dst.close()
        src.close()
    return backup_path

def main():
    parser = argparse.ArgumentParser(description="Strict Production DB Mutation Gate")
    parser.add_argument("--operation", type=str, required=True, help="Name of the exact mutation operation to run.")
    parser.add_argument("--expected-sha256", type=str, required=True, help="Expected SHA256 of the production DB prior to mutation.")
    parser.add_argument("--apply-production", action="store_true", help="Explicitly enable writing to production.")
    parser.add_argument("--acknowledge-production-write", action="store_true", help="Mandatory acknowledgment of the write action.")
    
    args = parser.parse_args()

    if args.operation not in MUTATION_OPERATIONS:
        print(f"ERROR: Unknown operation '{args.operation}'. Arbitrary SQL is forbidden.")
        sys.exit(1)
        
    current_hash = get_file_hash(PRODUCTION_DB_PATH)
    if current_hash != args.expected_sha256.upper():
        print(f"ERROR: Expected SHA256 does not match current production DB.")
        print(f"Expected: {args.expected_sha256.upper()}")
        print(f"Actual:   {current_hash}")
        sys.exit(1)

    is_dry_run = not (args.apply_production and args.acknowledge_production_write)
    
    if args.apply_production and not args.acknowledge_production_write:
        print("ERROR: --apply-production requires --acknowledge-production-write.")
        sys.exit(1)

    if not is_dry_run:
        print("Performing mandatory pre-mutation backup...")
        backup_path = perform_backup()
        print(f"Backed up to: {backup_path}")
    else:
        print("Running in DRY-RUN mode. No changes will be saved.")
    
    # In DRY-RUN mode, we still connect to a copy so we can verify the SQL works, 
    # but since this is a strict gate, we can simply run it in a ROLLBACK transaction on production,
    # OR we can just read-only connect.
    # To truly test the dry-run, we connect normally and rollback at the end.
    
    conn = sqlite3.connect(PRODUCTION_DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")
    
    try:
        cursor = conn.cursor()
        
        # Ensure we are in a transaction
        cursor.execute("BEGIN;")
        
        # Execute the registered operation
        rows_mutated = MUTATION_OPERATIONS[args.operation](cursor)
        
        # Integrity checks post-mutation
        cursor.execute("PRAGMA integrity_check;")
        integrity = cursor.fetchone()[0]
        if integrity.lower() != "ok":
            raise RuntimeError(f"Integrity check failed post-mutation: {integrity}")
            
        cursor.execute("PRAGMA foreign_key_check;")
        fk_violations = cursor.fetchall()
        if fk_violations:
            raise RuntimeError(f"Foreign key violations introduced: {fk_violations}")
        
        if is_dry_run:
            conn.rollback()
            print(f"DRY RUN SUCCESS: Operation '{args.operation}' would have mutated {rows_mutated} rows and passed all integrity checks.")
        else:
            conn.commit()
            print(f"PRODUCTION MUTATION SUCCESS: Operation '{args.operation}' mutated {rows_mutated} rows.")
            print("Integrity and FK checks passed.")
            
    except Exception as e:
        conn.rollback()
        print(f"ERROR during operation: {e}")
        print("Transaction rolled back.")
        sys.exit(1)
    finally:
        conn.close()

if __name__ == "__main__":
    main()
