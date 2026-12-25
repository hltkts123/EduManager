import sys
import os
import shutil
import argparse
from pathlib import Path

# Add backend dir to sys.path so we can import app.config
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.logger import get_logger
from scripts.backup_sqlite import validate_backup, get_db_path
from app.config import settings

logger = get_logger("restore")

def restore_sqlite(backup_path: str, dest_path: str, force: bool = False):
    if not os.path.exists(backup_path):
        logger.error(f"Backup file {backup_path} does not exist.")
        sys.exit(1)
        
    logger.info(f"Validating backup {backup_path}...")
    if not validate_backup(backup_path):
        logger.error("Backup validation failed. Aborting restore.")
        sys.exit(1)
        
    logger.info("Backup is valid.")
    
    # Safety checks
    if os.path.exists(dest_path):
        if not force:
            logger.error(f"Destination {dest_path} already exists. Use --force to overwrite.")
            sys.exit(1)
        logger.warning(f"Destination {dest_path} exists and --force is used. It will be overwritten.")
        
    try:
        current_db = get_db_path(settings.DATABASE_URL)
        if os.path.abspath(dest_path) == os.path.abspath(current_db):
            if not force:
                logger.error(f"Target is the active database ({current_db}). Refusing to overwrite active DB without --force.")
                sys.exit(1)
            logger.warning(f"OVERWRITING ACTIVE DATABASE: {current_db}")
    except ValueError:
        pass # Not a SQLite URL in settings, which is fine, we are just restoring a file
        
    logger.info(f"Restoring {backup_path} to {dest_path}...")
    dest_dir = os.path.dirname(os.path.abspath(dest_path)) or "."
    os.makedirs(dest_dir, exist_ok=True)
    staged_path = os.path.join(dest_dir, f".{os.path.basename(dest_path)}.restore.tmp")
    try:
        # Stage and verify BEFORE touching destination so an I/O error never destroys the live DB.
        shutil.copy2(backup_path, staged_path)
        if not validate_backup(staged_path):
            raise RuntimeError("Staged restore copy failed integrity verification.")

        dest_wal = f"{dest_path}-wal"
        dest_shm = f"{dest_path}-shm"
        os.replace(staged_path, dest_path)
        if os.path.exists(dest_wal):
            os.remove(dest_wal)
        if os.path.exists(dest_shm):
            os.remove(dest_shm)

        logger.info("Restore completed successfully.")
    except Exception as e:
        if os.path.exists(staged_path):
            try:
                os.remove(staged_path)
            except OSError:
                pass
        logger.error(f"Restore failed: {e}", exc_info=True)
        sys.exit(1)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Restore SQLite Database")
    parser.add_argument("backup_path", help="Path to the backup SQLite file")
    parser.add_argument("dest_path", help="Path where the DB should be restored")
    parser.add_argument("--force", action="store_true", help="Force overwrite if destination exists")
    args = parser.parse_args()
    
    restore_sqlite(args.backup_path, args.dest_path, args.force)
