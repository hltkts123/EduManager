"""Safe SQLite snapshots for the local Windows installation."""

import sqlite3
import os
import shutil
import tempfile
import threading
from datetime import datetime
from pathlib import Path
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.engine import make_url
from ..database import engine

_BACKUP_RESTORE_LOCK = threading.RLock()


def create_sqlite_backup(
    database_url: str,
    backup_directory: str,
    *,
    retention_count: int = 3,
    retention_days: int | None = None,
    min_free_space_bytes: int = 0,
    offsite_directory: str | None = None,
    encryption_key: str | None = None,
    encrypt_local: bool = False,
    preserve_path: Path | None = None,
) -> Optional[Path]:
    """Create an online SQLite snapshot and prune only our own old snapshots.

    SQLite's backup API is used instead of copying the main file directly, so
    active WAL pages are included consistently. Non-SQLite databases and a
    database that has not been created yet are intentionally skipped.
    """
    with _BACKUP_RESTORE_LOCK:
        url = make_url(database_url)
        if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
            return None

        database_path = Path(url.database)
        if not database_path.is_absolute():
            database_path = Path.cwd() / database_path
        if not database_path.exists():
            return None

        target_directory = Path(backup_directory)
        target_directory.mkdir(parents=True, exist_ok=True)
        free_space = shutil.disk_usage(target_directory).free
        if free_space < max(int(min_free_space_bytes), 0):
            raise RuntimeError("Ổ đĩa không còn đủ dung lượng để tạo bản sao lưu.")
        timestamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        if encrypt_local and not encryption_key:
            raise ValueError("LOCAL_BACKUP_ENCRYPTION cần ENCRYPTION_KEY hoặc BACKUP_ENCRYPTION_KEY.")
        target_path = target_directory / f"edumanager-{timestamp}.db{'.enc' if encrypt_local else ''}"
        raw_target_path = target_directory / f"edumanager-{timestamp}.db"
        temp_fd, temp_name = tempfile.mkstemp(
            prefix=f".{raw_target_path.name}.",
            suffix=".db",
            dir=target_directory,
        )
        os.close(temp_fd)
        temporary_path = Path(temp_name)
        source = sqlite3.connect(str(database_path), timeout=30)
        destination = sqlite3.connect(str(temporary_path), timeout=30)
        try:
            source.backup(destination)
        except Exception:
            temporary_path.unlink(missing_ok=True)
            raise
        finally:
            destination.close()
            source.close()

        verification = verify_sqlite_backup(temporary_path)
        if not verification["valid"]:
            temporary_path.unlink(missing_ok=True)
            raise RuntimeError("Bản sao lưu mới tạo không vượt qua kiểm tra toàn vẹn.")
        # Mirror the verified plaintext only while it exists as a private temp
        # file. The published local file can be encrypted without exposing a raw
        # database snapshot in the backup directory.
        try:
            if offsite_directory:
                mirror_backup_to_offsite(
                    temporary_path,
                    offsite_directory,
                    encryption_key,
                    source_filename=raw_target_path.name,
                    retention_count=retention_count,
                    retention_days=retention_days,
                )
        except Exception:
            temporary_path.unlink(missing_ok=True)
            raise

        if encrypt_local:
            encrypted_temp_fd, encrypted_temp_name = tempfile.mkstemp(
                prefix=f".{target_path.name}.",
                suffix=".enc",
                dir=target_directory,
            )
            os.close(encrypted_temp_fd)
            encrypted_temporary_path = Path(encrypted_temp_name)
            try:
                encrypted_temporary_path.write_bytes(
                    _fernet_for_backup(encryption_key).encrypt(temporary_path.read_bytes())
                )
                encrypted_verification = verify_encrypted_sqlite_backup(encrypted_temporary_path, encryption_key)
                if not encrypted_verification["valid"]:
                    raise RuntimeError("Bản sao lưu cục bộ mã hóa không vượt qua kiểm tra toàn vẹn.")
                os.replace(encrypted_temporary_path, target_path)
            except Exception:
                encrypted_temporary_path.unlink(missing_ok=True)
                temporary_path.unlink(missing_ok=True)
                raise
            temporary_path.unlink(missing_ok=True)
        else:
            # Publish only after the snapshot is complete and verified. A crash
            # during backup can therefore leave at most an ignored temp file.
            os.replace(temporary_path, target_path)

        snapshots = sorted(
            [*target_directory.glob("edumanager-*.db"), *target_directory.glob("edumanager-*.db.enc")],
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        keep_count = max(1, int(retention_count))
        cutoff = None
        if retention_days is not None and int(retention_days) > 0:
            cutoff = datetime.now().timestamp() - int(retention_days) * 86400
        resolved_preserve = preserve_path.resolve() if preserve_path is not None else None
        for index, old_snapshot in enumerate(snapshots):
            if resolved_preserve is not None and old_snapshot.resolve() == resolved_preserve:
                continue
            too_many = index >= keep_count
            too_old = cutoff is not None and old_snapshot.stat().st_mtime < cutoff
            if (too_many or too_old) and index > 0:
                old_snapshot.unlink(missing_ok=True)
        return target_path


def sqlite_database_path(database_url: str) -> Path | None:
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
        return None
    path = Path(url.database)
    return path if path.is_absolute() else Path.cwd() / path


def _safe_backup_path(backup_directory: str, filename: str) -> Path:
    directory = Path(backup_directory).resolve()
    candidate = (directory / filename).resolve()
    if candidate.parent != directory or candidate.name != filename or not filename.startswith("edumanager-") or candidate.suffix not in {".db", ".enc"}:
        raise ValueError("Tên bản sao lưu không hợp lệ.")
    return candidate


_SQLITE_HEADER = b"SQLite format 3\x00"
_ENCRYPTED_METADATA_CACHE: dict[tuple[str, int, int, str], dict] = {}
_MAX_METADATA_CACHE = 256


def _inspect_plain_backup_metadata(path: Path) -> dict:
    """Validate SQLite header & non-zero size without opening connections or writing temp files."""
    if not path.exists() or path.suffix != ".db":
        return {"valid": False, "integrity": "missing"}
    try:
        with path.open("rb") as fh:
            header = fh.read(16)
        if header != _SQLITE_HEADER:
            return {"valid": False, "integrity": "file is not a database"}
        return {"valid": True, "integrity": "header_ok"}
    except OSError as exc:
        return {"valid": False, "integrity": str(exc)}


def _inspect_encrypted_backup_metadata(path: Path, encryption_key: str | None) -> dict:
    """Verify Fernet signature & SQLite magic header purely in memory with stat-based caching."""
    if not path.exists() or path.suffix != ".enc":
        return {"valid": False, "integrity": "missing"}
    try:
        stat = path.stat()
        key_fingerprint = (encryption_key or "")[:12]
        cache_key = (str(path.resolve()), stat.st_mtime_ns, stat.st_size, key_fingerprint)
        cached = _ENCRYPTED_METADATA_CACHE.get(cache_key)
        if cached is not None:
            return dict(cached)
        decrypted = _fernet_for_backup(encryption_key).decrypt(path.read_bytes())
    except (InvalidToken, OSError, ValueError) as exc:
        return {"valid": False, "integrity": f"encrypted backup error: {exc}"}
    if len(decrypted) < 16 or decrypted[:16] != _SQLITE_HEADER:
        result = {"valid": False, "integrity": "file is not a database"}
    else:
        result = {"valid": True, "integrity": "checksum_ok"}
    if len(_ENCRYPTED_METADATA_CACHE) >= _MAX_METADATA_CACHE:
        _ENCRYPTED_METADATA_CACHE.clear()
    _ENCRYPTED_METADATA_CACHE[cache_key] = result
    return dict(result)


def list_sqlite_backups(backup_directory: str) -> list[dict]:
    directory = Path(backup_directory)
    if not directory.exists():
        return []
    result = []
    for path in [*directory.glob("edumanager-*.db"), *directory.glob("edumanager-*.db.enc")]:
        try:
            stat = path.stat()
            encrypted = path.suffix == ".enc"
            if encrypted:
                from ..config import settings
                verification = _inspect_encrypted_backup_metadata(
                    path,
                    settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
                )
            else:
                verification = _inspect_plain_backup_metadata(path)
            result.append({
                "filename": path.name,
                "size_bytes": stat.st_size,
                "modified_at": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                "valid": verification["valid"],
                "integrity": verification["integrity"],
                "encrypted": encrypted,
            })
        except OSError:
            # A backup can disappear or become temporarily inaccessible while
            # diagnostics is reading the directory. Keep the health endpoint
            # available and let the next check observe the current state.
            continue
    return sorted(result, key=lambda item: item["modified_at"], reverse=True)


def list_offsite_backups(offsite_directory: str | None, encryption_key: str | None) -> list[dict]:
    """List encrypted copies without exposing or decrypting them to temp files."""
    if not offsite_directory:
        return []
    directory = Path(offsite_directory)
    if not directory.exists():
        return []
    result = []
    for path in directory.glob("edumanager-*.db.enc"):
        try:
            stat = path.stat()
            verification = _inspect_encrypted_backup_metadata(path, encryption_key)
            result.append({
                "filename": path.name,
                "size_bytes": stat.st_size,
                "modified_at": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                "valid": verification["valid"],
                "integrity": verification["integrity"],
                "encrypted": True,
            })
        except OSError:
            # Mounted/synchronised folders can change while being scanned.
            continue
    return sorted(result, key=lambda item: item["modified_at"], reverse=True)


def verify_sqlite_backup(path: Path) -> dict:
    if not path.exists() or path.suffix != ".db":
        return {"valid": False, "integrity": "missing"}
    connection = None
    try:
        connection = sqlite3.connect(f"file:{path.resolve().as_posix()}?mode=ro", uri=True, timeout=10)
        row = connection.execute("PRAGMA integrity_check").fetchone()
        integrity = str(row[0]) if row else "unknown"
        return {"valid": integrity.lower() == "ok", "integrity": integrity}
    except (sqlite3.DatabaseError, OSError) as exc:
        return {"valid": False, "integrity": str(exc)}
    finally:
        if connection is not None:
            connection.close()


def _fernet_for_backup(encryption_key: str | None) -> Fernet:
    if not encryption_key:
        raise ValueError("BACKUP_ENCRYPTION_KEY chưa được cấu hình.")
    try:
        return Fernet(encryption_key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise ValueError("BACKUP_ENCRYPTION_KEY không hợp lệ.") from exc


def verify_encrypted_sqlite_backup(path: Path, encryption_key: str | None) -> dict:
    if not path.exists() or path.suffix != ".enc":
        return {"valid": False, "integrity": "missing"}
    try:
        decrypted = _fernet_for_backup(encryption_key).decrypt(path.read_bytes())
    except (InvalidToken, OSError, ValueError) as exc:
        return {"valid": False, "integrity": f"encrypted backup error: {exc}"}
    # Always verify inside an ephemeral local temp dir — NEVER inside path.parent
    # (which may be a cloud-synced OneDrive/Google Drive offsite backup folder!).
    with tempfile.TemporaryDirectory(prefix="edumanager-verify-") as temp_dir:
        temporary_path = Path(temp_dir) / "verify.db"
        temporary_path.write_bytes(decrypted)
        return verify_sqlite_backup(temporary_path)


def inspect_sqlite_backup(path: Path, encryption_key: str | None = None) -> dict:
    """Run a non-destructive restore drill against a SQLite backup.

    The drill verifies SQLite integrity and opens the snapshot read-only to
    enumerate its tables. It never writes to the live database.
    """
    if not path.exists() or path.suffix not in {".db", ".enc"}:
        return {"valid": False, "ready": False, "integrity": "missing", "tables": []}

    decrypted_bytes: bytes | None = None
    if path.suffix == ".enc":
        try:
            decrypted_bytes = _fernet_for_backup(encryption_key).decrypt(path.read_bytes())
        except (InvalidToken, OSError, ValueError) as exc:
            return {"valid": False, "ready": False, "integrity": f"encrypted backup error: {exc}", "tables": []}

    def _run_inspect(source_path: Path) -> dict:
        verification = verify_sqlite_backup(source_path)
        if not verification["valid"]:
            return {**verification, "ready": False, "tables": []}

        connection = sqlite3.connect(f"file:{source_path.resolve().as_posix()}?mode=ro", uri=True, timeout=10)
        try:
            tables = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
                ).fetchall()
            ]
            return {
                **verification,
                "ready": bool(tables),
                "tables": tables,
                "table_count": len(tables),
            }
        except sqlite3.DatabaseError as exc:
            return {"valid": False, "ready": False, "integrity": str(exc), "tables": []}
        finally:
            connection.close()

    if decrypted_bytes is not None:
        with tempfile.TemporaryDirectory(prefix="edumanager-inspect-") as temp_dir:
            temporary_path = Path(temp_dir) / "inspect.db"
            temporary_path.write_bytes(decrypted_bytes)
            return _run_inspect(temporary_path)
    return _run_inspect(path)


def mirror_backup_to_offsite(
    source_path: Path,
    offsite_directory: str,
    encryption_key: str | None,
    *,
    source_filename: str | None = None,
    retention_count: int = 3,
    retention_days: int | None = None,
) -> Path:
    """Copy a verified snapshot to a second directory.

    A configured Fernet key produces an encrypted ``.db.enc`` copy. This is
    suitable for a OneDrive/Google Drive mounted directory without exposing
    the database contents to the sync provider.
    """
    target_directory = Path(offsite_directory)
    target_directory.mkdir(parents=True, exist_ok=True)
    source_name = source_filename or source_path.name
    source_stem = Path(source_name).stem
    if encryption_key:
        target_path = target_directory / f"{source_stem}.db.enc"
        pattern = "edumanager-*.db.enc"
    else:
        target_path = target_directory / source_path.name
        pattern = "edumanager-*.db"
    temp_fd, temp_name = tempfile.mkstemp(
        prefix=f".{target_path.stem}.",
        suffix=target_path.suffix,
        dir=target_directory,
    )
    os.close(temp_fd)
    temporary_path = Path(temp_name)
    try:
        if encryption_key:
            temporary_path.write_bytes(_fernet_for_backup(encryption_key).encrypt(source_path.read_bytes()))
            verification = verify_encrypted_sqlite_backup(temporary_path, encryption_key)
        else:
            shutil.copy2(source_path, temporary_path)
            verification = verify_sqlite_backup(temporary_path)
        if not verification["valid"]:
            raise RuntimeError("Bản sao lưu ngoài máy không vượt qua kiểm tra toàn vẹn.")
        os.replace(temporary_path, target_path)
    except Exception:
        temporary_path.unlink(missing_ok=True)
        raise
    snapshots = sorted(target_directory.glob(pattern), key=lambda path: path.stat().st_mtime, reverse=True)
    keep_count = max(1, int(retention_count))
    cutoff = None
    if retention_days is not None and int(retention_days) > 0:
        cutoff = datetime.now().timestamp() - int(retention_days) * 86400
    for index, old_snapshot in enumerate(snapshots):
        too_many = index >= keep_count
        too_old = cutoff is not None and old_snapshot.stat().st_mtime < cutoff
        if (too_many or too_old) and index > 0:
            old_snapshot.unlink(missing_ok=True)
    return target_path


def restore_sqlite_backup(database_url: str, backup_directory: str, filename: str) -> dict:
    with _BACKUP_RESTORE_LOCK:
        source_path = _safe_backup_path(backup_directory, filename)
        from ..config import settings

        encryption_key = settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY
        offsite_directory = (
            os.getenv("EDUMANAGER_OFFSITE_BACKUP_DIR", "").strip()
            or settings.BACKUP_OFFSITE_DIRECTORY
        )
        verification = (
            verify_encrypted_sqlite_backup(source_path, encryption_key)
            if source_path.suffix == ".enc"
            else verify_sqlite_backup(source_path)
        )
        if not verification["valid"]:
            raise ValueError("Bản sao lưu không vượt qua kiểm tra toàn vẹn.")
        target_path = sqlite_database_path(database_url)
        if target_path is None or not target_path.exists():
            raise ValueError("Chỉ hỗ trợ khôi phục cơ sở dữ liệu SQLite đã tồn tại.")

        pre_restore = create_sqlite_backup(
            database_url,
            backup_directory,
            retention_count=settings.AUTO_BACKUP_RETENTION_COUNT,
            retention_days=settings.AUTO_BACKUP_RETENTION_DAYS,
            min_free_space_bytes=settings.AUTO_BACKUP_MIN_FREE_SPACE_BYTES,
            offsite_directory=offsite_directory,
            encryption_key=encryption_key,
            encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION,
            preserve_path=source_path,
        )
        temp_ctx: tempfile.TemporaryDirectory | None = None
        source_connect_path = source_path
        if source_path.suffix == ".enc":
            try:
                decrypted = _fernet_for_backup(encryption_key).decrypt(source_path.read_bytes())
            except (InvalidToken, OSError, ValueError) as exc:
                raise ValueError("Không thể giải mã bản sao lưu ngoài máy.") from exc
            temp_ctx = tempfile.TemporaryDirectory(prefix="edumanager-restore-")
            decrypted_path = Path(temp_ctx.name) / "restore.db"
            decrypted_path.write_bytes(decrypted)
            source_connect_path = decrypted_path

        source: sqlite3.Connection | None = None
        target: sqlite3.Connection | None = None
        try:
            engine.dispose()
            source = sqlite3.connect(
                f"file:{source_connect_path.resolve().as_posix()}?mode=ro",
                uri=True,
                timeout=30,
            )
            target = sqlite3.connect(str(target_path), timeout=30)
            source.backup(target)
            target.commit()
        finally:
            if target is not None:
                target.close()
            if source is not None:
                source.close()
            engine.dispose()
            if temp_ctx is not None:
                temp_ctx.cleanup()

        # Bring restored database up to current schema head automatically so
        # restoring an older backup never causes immediate `no such column` errors.
        from .migrations import run_alembic_upgrade

        run_alembic_upgrade(engine)
        return {
            "restored": filename,
            "safety_backup": pre_restore.name if pre_restore else None,
            "integrity": verification["integrity"],
        }
