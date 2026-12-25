import sys
import os
import sqlite3
import datetime
import argparse
from pathlib import Path

# Add backend dir to sys.path so we can import app.config
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.config import settings
from app.logger import get_logger

logger = get_logger("backup")

def get_db_path(db_url: str) -> str:
    if not db_url.startswith("sqlite:///"):
        raise ValueError(f"Not a SQLite URL: {db_url}")
    path = db_url.replace("sqlite:///", "")
    return path

def validate_backup(backup_path: str) -> bool:
    try:
        conn = sqlite3.connect(backup_path)
        cursor = conn.cursor()
        
        # 1. Integrity check
        cursor.execute("PRAGMA integrity_check")
        result = cursor.fetchone()
        if not result or result[0].lower() != "ok":
            logger.error(f"Integrity check failed: {result}")
            return False
            
        # 2. Alembic version exists
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='alembic_version'")
        if not cursor.fetchone():
            logger.error("alembic_version table missing in backup.")
            return False
            
        # 3. Can read current revision
        cursor.execute("SELECT version_num FROM alembic_version")
        version = cursor.fetchone()
        if not version:
            logger.error("Alembic version empty.")
            return False
            
        # 4. Check core tables
        cursor.execute("SELECT count(*) FROM students")
        student_count = cursor.fetchone()[0]
        logger.info(f"Backup validation passed. Alembic version: {version[0]}, Students count: {student_count}")
        return True
    except Exception as e:
        logger.error(f"Backup validation exception: {e}", exc_info=True)
        return False
    finally:
        try:
            conn.close()
        except:
            pass

def backup_sqlite(destination_dir: str = "backups", output_name: str = None) -> str:
    db_url = settings.DATABASE_URL
    if not db_url.startswith("sqlite"):
        logger.error("DATABASE_URL is not SQLite. Backup script aborted.")
        sys.exit(1)
        
    source_path = get_db_path(db_url)
    if not os.path.exists(source_path):
        logger.error(f"Source DB {source_path} does not exist.")
        sys.exit(1)
        
    os.makedirs(destination_dir, exist_ok=True)
    
    if not output_name:
        timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        output_name = f"edumanager_{timestamp}.sqlite"
        
    dest_path = os.path.join(destination_dir, output_name)
    
    if os.path.exists(dest_path):
        logger.error(f"Destination {dest_path} already exists. Aborting to prevent overwrite.")
        sys.exit(1)
        
    logger.info(f"Starting SQLite backup from {source_path} to {dest_path}")
    
    try:
        source_conn = sqlite3.connect(source_path)
        dest_conn = sqlite3.connect(dest_path)
        
        with source_conn:
            source_conn.backup(dest_conn)
            
        dest_conn.close()
        source_conn.close()
    except Exception as e:
        logger.error(f"Backup failed: {e}", exc_info=True)
        # Attempt to clean up failed backup
        if os.path.exists(dest_path):
            os.remove(dest_path)
        sys.exit(1)
        
    logger.info("Backup file created. Running validation...")
    if not validate_backup(dest_path):
        logger.error("Backup validation failed. Deleting corrupt backup.")
        os.remove(dest_path)
        sys.exit(1)
        
    logger.info(f"Backup successfully created at {dest_path}")
    return dest_path

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Backup SQLite Database")
    parser.add_argument("--dir", default="backups", help="Destination directory")
    parser.add_argument("--name", default=None, help="Specific output filename")
    args = parser.parse_args()
    
    backup_sqlite(args.dir, args.name)
