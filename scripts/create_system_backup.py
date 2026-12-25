import os
import sys
import json
import zipfile
import sqlite3
import hashlib
import datetime
import shutil
from pathlib import Path

def get_file_sha256(filepath):
    h = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

def verify_sqlite_db(db_path):
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("PRAGMA integrity_check")
    integrity = cur.fetchone()[0]
    
    cur.execute("SELECT version_num FROM alembic_version")
    alembic_version = cur.fetchone()[0]
    
    cur.execute("SELECT count(*) FROM students")
    students_count = cur.fetchone()[0]
    
    cur.execute("SELECT count(*) FROM teachers")
    teachers_count = cur.fetchone()[0]
    
    cur.execute("SELECT count(*) FROM classes")
    classes_count = cur.fetchone()[0]
    
    cur.execute("SELECT count(*) FROM lessons")
    lessons_count = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM users")
    users_count = cur.fetchone()[0]
    
    conn.close()
    return {
        "integrity": integrity,
        "alembic_version": alembic_version,
        "students": students_count,
        "teachers": teachers_count,
        "classes": classes_count,
        "lessons": lessons_count,
        "users": users_count
    }

def prune_old_backups(backup_dir: Path, pattern: str = "edumanager_full_system_*.zip", keep_count: int = 3):
    """Keep only the latest keep_count backups to conserve disk space."""
    backups = sorted(backup_dir.glob(pattern), key=lambda p: p.stat().st_mtime, reverse=True)
    if len(backups) > keep_count:
        for old in backups[keep_count:]:
            try:
                old.unlink()
                print(f"Pruned older backup: {old.name}")
            except Exception as e:
                print(f"Notice: unable to prune {old.name}: {e}")

def main():
    repo_root = Path(__file__).resolve().parent.parent
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    
    print(f"=== EduManager Full System Backup ===")
    print(f"Repository Root: {repo_root}")
    print(f"Timestamp: {timestamp}")
    
    # 1. Online SQLite backup of edumanager.db
    backend_db = repo_root / "backend" / "edumanager.db"
    backup_db_dir = repo_root / "backend" / "backups"
    backup_db_dir.mkdir(parents=True, exist_ok=True)
    snapshot_db = backup_db_dir / f"edumanager_system_snapshot_{timestamp}.sqlite"
    
    if backend_db.exists():
        print(f"Creating safe SQLite online snapshot: {snapshot_db.name}...")
        src_conn = sqlite3.connect(str(backend_db))
        dst_conn = sqlite3.connect(str(snapshot_db))
        with src_conn:
            src_conn.backup(dst_conn)
        dst_conn.close()
        src_conn.close()
        db_stats = verify_sqlite_db(str(snapshot_db))
        print(f"Database verified: integrity={db_stats['integrity']}, Alembic={db_stats['alembic_version']}, "
              f"students={db_stats['students']}, classes={db_stats['classes']}, lessons={db_stats['lessons']}")
    else:
        db_stats = {"status": "not_found"}
        print("Warning: backend/edumanager.db not found!")

    # 2. Prepare manifest
    manifest = {
        "backup_name": f"edumanager_full_system_{timestamp}",
        "created_at": datetime.datetime.now().isoformat(),
        "database_stats": db_stats,
        "scope": "Entire System (Backend, Frontend, Desktop, Scripts, Docs, Configuration, Database Snapshot)",
        "excluded_directories": [
            "node_modules",
            "dist",
            "build",
            "release",
            "backups",
            ".vite",
            ".runtime",
            "__pycache__",
            ".pytest_cache",
            ".git",
            ".idea",
            ".vscode"
        ]
    }

    # 3. Directories and files to exclude
    exclude_dirs = {
        "node_modules", "dist", "build", "release", "backups",
        ".vite", ".runtime", "__pycache__", ".pytest_cache", 
        ".git", ".idea", ".vscode"
    }
    exclude_extensions = {".pyc", ".pyo", ".zip", ".log"}

    backup_zip_filename = f"edumanager_full_system_{timestamp}.zip"
    target_zip_repo = repo_root / "backups" / backup_zip_filename
    target_zip_parent = repo_root.parent / backup_zip_filename
    target_zip_repo.parent.mkdir(parents=True, exist_ok=True)

    print(f"Archiving files to {target_zip_repo}...")

    total_files = 0
    total_uncompressed_bytes = 0

    with zipfile.ZipFile(target_zip_repo, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        # Write manifest
        zf.writestr("SYSTEM_BACKUP_MANIFEST.json", json.dumps(manifest, indent=2, ensure_ascii=False))

        # Include verified database snapshot directly in the backup root
        if snapshot_db.exists():
            zf.write(snapshot_db, "backend/edumanager.db")
            zf.write(snapshot_db, f"database_snapshots/{snapshot_db.name}")
            total_files += 2
            total_uncompressed_bytes += snapshot_db.stat().st_size * 2

        # Walk repo
        for root, dirs, files in os.walk(repo_root):
            # Prune excluded directories
            dirs[:] = [d for d in dirs if d not in exclude_dirs]
            rel_root = Path(root).relative_to(repo_root)

            # Avoid re-zipping backup folder contents
            if any(part in exclude_dirs for part in rel_root.parts):
                continue

            for f in files:
                file_path = Path(root) / f
                if file_path.suffix in exclude_extensions:
                    continue
                # Skip temporary sqlite/db test files and already included main db
                if f in ("edumanager.db",) or f.startswith("edumanager_e2e_") or f.endswith(("-wal", "-shm")):
                    continue
                if file_path.name.endswith(".zip"):
                    continue

                rel_path = file_path.relative_to(repo_root)
                try:
                    zf.write(file_path, str(rel_path))
                    total_files += 1
                    total_uncompressed_bytes += file_path.stat().st_size
                except Exception as e:
                    print(f"Warning: skipped {rel_path} due to error: {e}")

    zip_size_bytes = target_zip_repo.stat().st_size
    zip_size_mb = zip_size_bytes / (1024 * 1024)
    uncompressed_mb = total_uncompressed_bytes / (1024 * 1024)
    zip_sha256 = get_file_sha256(target_zip_repo)

    # Copy to external scratch directory if space allows
    copied_external = False
    try:
        free_bytes = shutil.disk_usage(repo_root.parent).free
        if free_bytes > (zip_size_bytes * 2):
            shutil.copy2(target_zip_repo, target_zip_parent)
            copied_external = True
    except Exception as e:
        print(f"Notice: skipped parent copy ({e})")

    # Prune old full system backups to conserve disk space
    prune_old_backups(repo_root / "backups", keep_count=3)
    if copied_external:
        prune_old_backups(repo_root.parent, keep_count=3)

    print("\n=== Backup Completed Successfully ===")
    print(f"Archived Files: {total_files}")
    print(f"Uncompressed Size: {uncompressed_mb:.2f} MB")
    print(f"Compressed Size: {zip_size_mb:.2f} MB")
    print(f"SHA-256 Checksum: {zip_sha256}")
    print(f"Internal Target: {target_zip_repo}")
    if copied_external:
        print(f"External Target: {target_zip_parent}")

    # 4. Verify the zip archive
    print("\nVerifying archive integrity...")
    with zipfile.ZipFile(target_zip_repo, 'r') as zf:
        bad_file = zf.testzip()
        if bad_file:
            print(f"ERROR: Corrupt file in archive: {bad_file}")
            sys.exit(1)
        namelist = zf.namelist()
        print(f"Verification OK: {len(namelist)} items in archive. Zero corruption detected.")

if __name__ == "__main__":
    main()
