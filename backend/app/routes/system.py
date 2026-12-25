"""Administrative system diagnostics and safe maintenance actions."""

import logging
import os
import platform
import shutil
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.engine import make_url

from ..config import settings
from ..database import engine, get_db
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.audit import record_audit_event
from ..services.backup import create_sqlite_backup, list_offsite_backups, list_sqlite_backups, sqlite_database_path
from ..services.metrics import request_metrics
from ..services.permissions import permission_checker
from ..version import API_CONTRACT_VERSION, APP_VERSION, BACKEND_CAPABILITIES, SCHEMA_VERSION


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/system", tags=["system"])


def _backup_directory() -> str:
    return os.getenv("EDUMANAGER_AUTO_BACKUP_DIR") or settings.BACKUP_DIRECTORY


def _offsite_backup_directory() -> str | None:
    return os.getenv("EDUMANAGER_OFFSITE_BACKUP_DIR") or settings.BACKUP_OFFSITE_DIRECTORY


def _database_summary() -> dict:
    url = make_url(settings.DATABASE_URL)
    database_path = sqlite_database_path(settings.DATABASE_URL)
    result = {
        "engine": url.get_backend_name(),
        "connected": False,
        "path": str(database_path) if database_path else None,
        "size_bytes": database_path.stat().st_size if database_path and database_path.exists() else None,
    }
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        result["connected"] = True
    except Exception as exc:  # pragma: no cover - exact driver errors vary
        result["error"] = str(exc)
    return result


def _storage_summary() -> dict:
    backup_path = Path(_backup_directory()).resolve()
    try:
        backup_path.mkdir(parents=True, exist_ok=True)
        usage = shutil.disk_usage(backup_path)
        backups = list_sqlite_backups(str(backup_path))
    except (OSError, ValueError) as exc:
        # Diagnostics must remain useful when a mounted drive is offline or
        # the configured path is temporarily unavailable.
        return {
            "backup_directory": str(backup_path),
            "free_bytes": None,
            "total_bytes": None,
            "backups": [],
            "latest_backup": None,
            "latest_backup_age_hours": None,
            "backup_stale_after_hours": max(float(settings.BACKUP_STALE_AFTER_HOURS), 0.0),
            "backup_stale": True,
            "backup_retention_count": max(int(settings.AUTO_BACKUP_RETENTION_COUNT), 1),
            "backup_retention_days": max(int(settings.AUTO_BACKUP_RETENTION_DAYS), 1),
            "scheduled_backup_enabled": bool(os.getenv("EDUMANAGER_AUTO_BACKUP_DIR", "").strip()),
            "scheduled_backup_interval_hours": max(float(settings.AUTO_BACKUP_INTERVAL_HOURS), 0.0),
            "offsite_backups": [],
            "storage_error": type(exc).__name__,
            "offsite_error": None,
        }
    latest_backup = backups[0] if backups else None
    age_hours = None
    if latest_backup and latest_backup.get("modified_at"):
        try:
            modified_at = datetime.fromtimestamp(
                Path(backup_path / latest_backup["filename"]).stat().st_mtime,
                timezone.utc,
            )
            age_hours = max(0.0, (datetime.now(timezone.utc) - modified_at).total_seconds() / 3600)
        except (OSError, TypeError, ValueError):
            age_hours = None
    stale_after = max(float(settings.BACKUP_STALE_AFTER_HOURS), 0.0)
    offsite_error = None
    try:
        offsite_backups = list_offsite_backups(
            _offsite_backup_directory(),
            settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
        )
    except (OSError, ValueError) as exc:
        offsite_backups = []
        offsite_error = type(exc).__name__
    return {
        "backup_directory": str(backup_path),
        "free_bytes": usage.free,
        "total_bytes": usage.total,
        "backups": backups,
        "latest_backup": latest_backup,
        "latest_backup_age_hours": round(age_hours, 2) if age_hours is not None else None,
        "backup_stale_after_hours": stale_after,
        "backup_stale": bool(latest_backup is None or (age_hours is not None and age_hours > stale_after)),
        "backup_retention_count": max(int(settings.AUTO_BACKUP_RETENTION_COUNT), 1),
        "backup_retention_days": max(int(settings.AUTO_BACKUP_RETENTION_DAYS), 1),
        "scheduled_backup_enabled": bool(os.getenv("EDUMANAGER_AUTO_BACKUP_DIR", "").strip()),
        "scheduled_backup_interval_hours": max(float(settings.AUTO_BACKUP_INTERVAL_HOURS), 0.0),
        "offsite_backups": offsite_backups,
        "storage_error": None,
        "offsite_error": offsite_error,
    }


@router.get("/diagnostics", dependencies=[Depends(permission_checker("VIEW_SYSTEM"))])
def get_diagnostics(_current_user: User = Depends(get_current_user)):
    """Return a safe, non-secret health snapshot for the admin console."""
    database = _database_summary()
    storage = _storage_summary()
    invalid_backups = sum(1 for item in storage["backups"] if not item["valid"])
    invalid_offsite_backups = sum(1 for item in storage["offsite_backups"] if not item["valid"])
    status = "ok" if (
        database["connected"]
        and invalid_backups == 0
        and invalid_offsite_backups == 0
        and not storage["backup_stale"]
        and not storage["storage_error"]
        and not storage["offsite_error"]
    ) else "warning"
    return {
        "status": status,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "app_version": APP_VERSION,
        "api_contract_version": API_CONTRACT_VERSION,
        "schema_version": SCHEMA_VERSION,
        "python_version": platform.python_version(),
        "platform": platform.platform(),
        "capabilities": list(BACKEND_CAPABILITIES),
        "metrics": request_metrics.snapshot(),
        "database": database,
        "storage": {
            "backup_directory": storage["backup_directory"],
            "free_bytes": storage["free_bytes"],
            "total_bytes": storage["total_bytes"],
            "backup_count": len(storage["backups"]),
            "invalid_backup_count": invalid_backups,
            "latest_backup": storage["latest_backup"],
            "latest_backup_age_hours": storage["latest_backup_age_hours"],
            "backup_stale_after_hours": storage["backup_stale_after_hours"],
            "backup_stale": storage["backup_stale"],
            "backup_retention_count": storage["backup_retention_count"],
            "backup_retention_days": storage["backup_retention_days"],
            "scheduled_backup_enabled": storage["scheduled_backup_enabled"],
            "scheduled_backup_interval_hours": storage["scheduled_backup_interval_hours"],
            "offsite_backup_count": len(storage["offsite_backups"]),
            "invalid_offsite_backup_count": invalid_offsite_backups,
            "latest_offsite_backup": storage["offsite_backups"][0] if storage["offsite_backups"] else None,
            "storage_error": storage["storage_error"],
            "offsite_error": storage["offsite_error"],
        },
    }


@router.get("/metrics", dependencies=[Depends(permission_checker("VIEW_SYSTEM"))])
def get_metrics(
    slow_threshold_ms: float = Query(750.0, ge=0, le=60000),
    limit: int = Query(100, ge=1, le=100),
    _current_user: User = Depends(get_current_user),
):
    """Return bounded in-process request metrics without request payloads."""
    return request_metrics.snapshot(slow_threshold_ms=slow_threshold_ms, limit=limit)


@router.post("/backup", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def create_manual_backup(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create an online SQLite snapshot and return its verification metadata."""
    try:
        path = create_sqlite_backup(
            settings.DATABASE_URL,
            _backup_directory(),
            retention_count=settings.AUTO_BACKUP_RETENTION_COUNT,
            retention_days=settings.AUTO_BACKUP_RETENTION_DAYS,
            min_free_space_bytes=settings.AUTO_BACKUP_MIN_FREE_SPACE_BYTES,
            offsite_directory=_offsite_backup_directory(),
            encryption_key=settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
            encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION,
        )
    except Exception as exc:  # pragma: no cover - filesystem/driver-specific
        logger.error("Failed to create manual SQLite backup", exc_info=True)
        raise HTTPException(status_code=503, detail="Không thể tạo bản sao lưu lúc này. Vui lòng kiểm tra dung lượng đĩa và thư mục sao lưu.") from exc
    if path is None:
        raise HTTPException(status_code=400, detail="Cơ sở dữ liệu hiện tại không hỗ trợ sao lưu SQLite.")

    record_audit_event(
        db,
        current_user,
        "system.create_backup",
        "system",
        summary=f"Tạo bản sao lưu thủ công {path.name}",
        metadata={"filename": path.name, "size_bytes": path.stat().st_size},
    )
    db.commit()
    return {
        "success": True,
        "filename": path.name,
        "size_bytes": path.stat().st_size,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
