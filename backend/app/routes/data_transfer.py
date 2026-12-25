"""Safe export/import of EduManager business data.

This is a merge-style backup format. It deliberately excludes authentication,
OAuth tokens, transient OAuth state, audit logs and saved views. Password hashes
and access tokens must never leave the local database in a user backup.
"""

import hashlib
import hmac
import json
from datetime import date, datetime, time, timezone
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import os

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy import Boolean, Date, DateTime, Integer, Numeric, Time, func, insert, select, text, update
from sqlalchemy.orm import Session

from ..config import settings
from ..database import Base, SessionLocal, get_db
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.audit import record_audit_event
from ..services.backup import (
    inspect_sqlite_backup,
    list_sqlite_backups,
    restore_sqlite_backup,
    verify_encrypted_sqlite_backup,
    verify_sqlite_backup,
    _safe_backup_path,
)
from ..services.permissions import permission_checker


router = APIRouter(prefix="/data-transfer", tags=["data-transfer"])

MAX_TRANSFER_FILE_SIZE_BYTES = settings.MAX_IMPORT_FILE_SIZE_BYTES
BACKUP_VERSION = 1


def _backup_directory() -> str:
    return os.getenv("EDUMANAGER_AUTO_BACKUP_DIR") or settings.BACKUP_DIRECTORY

# Keep the order parent-first so foreign keys can be restored safely.
TRANSFER_TABLE_ORDER = (
    "subjects",
    "teachers",
    "classes",
    "students",
    "teacher_subjects",
    "teacher_grades",
    "class_subjects",
    "class_teachers",
    "class_grades",
    "student_classes",
    "lesson_series",
    "lessons",
    "lesson_students",
    "attendance",
    "tuition_invoices",
    "tuition_payments",
    "tuition_payment_intents",
    "tuition_reminders",
    "tuition_message_templates",
    "tuition_notice_history",
    "organization_settings",
)

OPTIONAL_USER_FK_COLUMNS: dict[str, tuple[str, ...]] = {
    "tuition_payments": ("recorded_by",),
    "tuition_payment_intents": ("created_by",),
    "tuition_message_templates": ("created_by", "updated_by"),
    "tuition_notice_history": ("created_by",),
    "organization_settings": ("updated_by",),
}

EXCLUDED_TABLES = (
    "users",
    "microsoft_oauth_token",
    "outlook_oauth_states",
    "audit_logs",
    "saved_views",
)


def _table_map() -> dict[str, Any]:
    return {
        table_name: Base.metadata.tables[table_name]
        for table_name in TRANSFER_TABLE_ORDER
        if table_name in Base.metadata.tables
    }


def _json_value(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, Decimal):
        # Keep money exact when the file is imported again.
        return str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return str(value)


def _coerce_value(column: Any, value: Any) -> Any:
    if value is None:
        return None

    column_type = column.type
    if isinstance(column_type, DateTime):
        if isinstance(value, datetime):
            parsed = value
        else:
            parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        # The application stores naive UTC datetimes in SQLite/PostgreSQL.
        if parsed.tzinfo is not None:
            return parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed
    if isinstance(column_type, Date):
        return value if isinstance(value, date) and not isinstance(value, datetime) else date.fromisoformat(str(value)[:10])
    if isinstance(column_type, Time):
        return value if isinstance(value, time) else time.fromisoformat(str(value))
    if isinstance(column_type, Boolean):
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes", "y", "có"}
        return bool(value)
    if isinstance(column_type, Integer):
        return int(value)
    if isinstance(column_type, Numeric):
        return Decimal(str(value))
    return value


def _normalise_backup(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Tệp sao lưu không có cấu trúc JSON hợp lệ.")
    if payload.get("format") != "EduManager Data Backup":
        raise HTTPException(status_code=400, detail="Không nhận diện được định dạng tệp sao lưu EduManager.")
    if payload.get("version") != BACKUP_VERSION:
        raise HTTPException(status_code=400, detail=f"Phiên bản tệp sao lưu không được hỗ trợ: {payload.get('version')}.")
    tables = payload.get("tables")
    if not isinstance(tables, dict):
        raise HTTPException(status_code=400, detail="Tệp sao lưu thiếu phần dữ liệu bảng.")

    allowed = set(TRANSFER_TABLE_ORDER)
    unknown_tables = sorted(set(tables) - allowed)
    if unknown_tables:
        raise HTTPException(status_code=400, detail=f"Tệp chứa bảng không được phép nhập: {', '.join(unknown_tables)}.")
    for table_name, table_data in tables.items():
        if not isinstance(table_data, dict) or not isinstance(table_data.get("rows", []), list):
            raise HTTPException(status_code=400, detail=f"Dữ liệu bảng {table_name} không hợp lệ.")
        for row_index, row in enumerate(table_data.get("rows", []), start=1):
            if not isinstance(row, dict) or "id" not in row:
                raise HTTPException(status_code=400, detail=f"Bảng {table_name}, dòng {row_index} thiếu ID hợp lệ.")
            try:
                row_id = int(row["id"])
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=400, detail=f"Bảng {table_name}, dòng {row_index} có ID không hợp lệ.") from exc
            if row_id <= 0:
                raise HTTPException(status_code=400, detail=f"Bảng {table_name}, dòng {row_index} phải có ID lớn hơn 0.")
    return payload


def _payload_checksum(payload: dict[str, Any]) -> str:
    """Return a stable digest for the business-data payload."""
    unsigned = {key: value for key, value in payload.items() if key != "checksum_sha256"}
    canonical = json.dumps(
        unsigned,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _read_backup_payload(contents: bytes) -> dict[str, Any]:
    """Decode and validate a backup once so preview and import share rules."""
    try:
        payload = json.loads(contents.decode("utf-8"))
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="Tệp sao lưu phải được mã hóa UTF-8.") from exc
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Tệp sao lưu không phải JSON hợp lệ: {exc.msg}.") from exc
    payload = _normalise_backup(payload)
    checksum = payload.get("checksum_sha256")
    if checksum is not None:
        if not isinstance(checksum, str) or len(checksum) != 64:
            raise HTTPException(status_code=400, detail="Checksum của tệp sao lưu không hợp lệ.")
        if not hmac.compare_digest(checksum.lower(), _payload_checksum(payload)):
            raise HTTPException(status_code=400, detail="Tệp sao lưu đã bị thay đổi hoặc bị hỏng; checksum không khớp.")
    return payload


def _backup_summary(payload: dict[str, Any]) -> dict[str, Any]:
    tables = payload.get("tables", {})
    counts = {
        table_name: len(table_data.get("rows", []))
        for table_name, table_data in tables.items()
    }
    return {
        "format": payload["format"],
        "version": payload["version"],
        "exported_at": payload.get("exported_at"),
        "total_rows": sum(counts.values()),
        "tables": counts,
        "excluded_tables": list(payload.get("excluded_tables", EXCLUDED_TABLES)),
    }


@router.post("/preview", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
async def preview_import(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    """Validate a backup and return its impact without writing to the DB."""
    contents = await file.read(MAX_TRANSFER_FILE_SIZE_BYTES + 1)
    if len(contents) > MAX_TRANSFER_FILE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="Tệp sao lưu vượt quá dung lượng tối đa 10 MB.")
    payload = _read_backup_payload(contents)
    summary = _backup_summary(payload)
    tables = _table_map()
    details: dict[str, dict[str, int]] = {}
    for table_name, table_data in payload.get("tables", {}).items():
        table = tables.get(table_name)
        rows = table_data.get("rows", [])
        ids = [int(row["id"]) for row in rows if isinstance(row, dict) and row.get("id") is not None]
        existing = 0
        if table is not None and ids:
            for offset in range(0, len(ids), 500):
                chunk = ids[offset:offset + 500]
                existing += int(db.execute(
                    select(func.count()).select_from(table).where(table.c.id.in_(chunk))
                ).scalar_one())
        details[table_name] = {
            "rows": len(rows),
            "existing": existing,
            "new": max(len(rows) - existing, 0),
            "updated": existing,
        }
    summary["table_details"] = details
    summary["would_create"] = sum(item["new"] for item in details.values())
    summary["would_update"] = sum(item["updated"] for item in details.values())
    return summary


@router.get("/backups", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def list_backups(_current_user: User = Depends(get_current_user)):
    return {"data": list_sqlite_backups(_backup_directory())}


@router.post("/backups/{filename}/verify", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def verify_backup(filename: str, _current_user: User = Depends(get_current_user)):
    try:
        path = _safe_backup_path(_backup_directory(), filename)
        encryption_key = settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY
        result = (
            verify_encrypted_sqlite_backup(path, encryption_key)
            if path.suffix == ".enc"
            else verify_sqlite_backup(path)
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not result["valid"]:
        raise HTTPException(status_code=422, detail=f"Bản sao lưu không hợp lệ: {result['integrity']}.")
    return {"filename": filename, **result}


@router.post("/backups/{filename}/restore", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def restore_backup(filename: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    actor_id = current_user.id
    actor_username = current_user.username
    actor_role = current_user.role
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

    try:
        result = restore_sqlite_backup(settings.DATABASE_URL, _backup_directory(), filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        import sqlite3
        if isinstance(exc, sqlite3.OperationalError):
            raise HTTPException(
                status_code=409,
                detail="Cơ sở dữ liệu đang bận xử lý yêu cầu khác. Vui lòng thử khôi phục lại sau vài giây.",
            ) from exc
        raise HTTPException(
            status_code=500,
            detail="Không thể khôi phục cơ sở dữ liệu. Bản sao an toàn trước khôi phục đã được giữ lại.",
        ) from exc

    with SessionLocal() as audit_db:
        audit_user = audit_db.query(User).filter(User.id == actor_id).first()
        if audit_user is None:
            audit_user = SimpleNamespace(id=None, username=actor_username, role=actor_role)
        record_audit_event(
            audit_db,
            audit_user,
            "data.restore_backup",
            "data_transfer",
            summary=f"Khôi phục bản sao {filename}",
            metadata=result,
        )
        audit_db.commit()
    return {"success": True, **result}


@router.post("/backups/{filename}/restore-check", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def restore_check(filename: str, _current_user: User = Depends(get_current_user)):
    """Verify a backup can be opened without changing the live database."""
    try:
        source_path = _safe_backup_path(_backup_directory(), filename)
        encryption_key = settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY
        result = inspect_sqlite_backup(source_path, encryption_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not result["valid"]:
        raise HTTPException(status_code=422, detail=f"Bản sao lưu không thể kiểm tra: {result['integrity']}.")
    return {"filename": filename, **result}


@router.get("/export", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
def export_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    tables = _table_map()
    exported_tables: dict[str, Any] = {}
    total_rows = 0

    for table_name in TRANSFER_TABLE_ORDER:
        table = tables.get(table_name)
        if table is None:
            continue
        columns = [column.name for column in table.columns]
        rows = [
            {column_name: _json_value(row[column_name]) for column_name in columns}
            for row in db.execute(table.select().order_by(table.c.id)).mappings().all()
        ]
        exported_tables[table_name] = {"columns": columns, "rows": rows}
        total_rows += len(rows)

    payload = {
        "format": "EduManager Data Backup",
        "version": BACKUP_VERSION,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "exported_by": current_user.username,
        "total_rows": total_rows,
        "excluded_tables": list(EXCLUDED_TABLES),
        "tables": exported_tables,
    }
    payload["checksum_sha256"] = _payload_checksum(payload)
    content = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    filename = f"edumanager-backup-{datetime.now().strftime('%Y%m%d-%H%M%S')}.json"
    record_audit_event(
        db,
        current_user,
        "data.export",
        "data_transfer",
        summary=f"Xuất bản sao dữ liệu ({total_rows} dòng)",
        metadata={"total_rows": total_rows, "tables": list(exported_tables)},
    )
    db.commit()
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _sync_postgres_sequences(db: Session, table_names: list[str]) -> int:
    """Advance PostgreSQL serial/identity sequences after explicit-ID imports."""
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name not in ("postgresql", "postgres"):
        return 0

    tables = _table_map()
    synced = 0
    for table_name in table_names:
        if table_name not in TRANSFER_TABLE_ORDER:
            continue
        table = tables.get(table_name)
        if table is None or "id" not in table.columns:
            continue
        seq_name = db.execute(
            text("SELECT pg_get_serial_sequence(:table_name, 'id')"),
            {"table_name": table_name},
        ).scalar()
        if not seq_name:
            continue
        max_id = db.execute(select(func.max(table.c.id))).scalar()
        next_val = int(max_id) if max_id is not None else 1
        db.execute(
            text("SELECT setval(:seq_name, :val, :is_called)"),
            {"seq_name": seq_name, "val": next_val, "is_called": max_id is not None},
        )
        synced += 1
    return synced


@router.post("/import", dependencies=[Depends(permission_checker("MANAGE_DATA"))])
async def import_data(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contents = await file.read(MAX_TRANSFER_FILE_SIZE_BYTES + 1)
    if len(contents) > MAX_TRANSFER_FILE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="Tệp sao lưu vượt quá dung lượng tối đa 10 MB.")

    payload = _read_backup_payload(contents)

    tables = _table_map()
    created_by_table: dict[str, int] = {}
    updated_by_table: dict[str, int] = {}
    pending_makeup_links: list[tuple[int, Any]] = []
    imported_tables: list[str] = []
    total_rows = 0

    try:
        users_table = Base.metadata.tables["users"]
        for table_name in TRANSFER_TABLE_ORDER:
            table_data = payload["tables"].get(table_name)
            table = tables.get(table_name)
            if not table_data or table is None:
                continue

            created = 0
            updated = 0
            table_columns = {column.name: column for column in table.columns}
            user_fk_cols = OPTIONAL_USER_FK_COLUMNS.get(table_name, ())
            for row_index, raw_row in enumerate(table_data.get("rows", []), start=1):
                if not isinstance(raw_row, dict):
                    raise HTTPException(status_code=400, detail=f"Bảng {table_name}, dòng {row_index} không hợp lệ.")
                if "id" not in raw_row:
                    raise HTTPException(status_code=400, detail=f"Bảng {table_name}, dòng {row_index} thiếu ID.")

                values = {
                    column_name: _coerce_value(column, raw_row[column_name])
                    for column_name, column in table_columns.items()
                    if column_name in raw_row and column_name != "id"
                }
                row_id = int(raw_row["id"])

                # A lesson may point to another lesson that appears later in the
                # backup. Restore this self-reference in a second pass.
                if table_name == "lessons" and "makeup_for_lesson_id" in values:
                    pending_makeup_links.append((row_id, values.pop("makeup_for_lesson_id")))

                # Imported records may reference a local user ID that does not exist
                # on the destination machine. Clear only those optional user FKs.
                for fk_col in user_fk_cols:
                    if values.get(fk_col) is not None:
                        user_exists = db.execute(
                            select(users_table.c.id).where(users_table.c.id == values[fk_col])
                        ).first()
                        if not user_exists:
                            values[fk_col] = None

                existing = db.execute(select(table.c.id).where(table.c.id == row_id)).first()
                if existing:
                    if values:
                        db.execute(update(table).where(table.c.id == row_id).values(**values))
                    updated += 1
                else:
                    db.execute(insert(table).values(id=row_id, **values))
                    created += 1

            if created:
                created_by_table[table_name] = created
            if updated:
                updated_by_table[table_name] = updated
            if table_data.get("rows"):
                imported_tables.append(table_name)
            total_rows += len(table_data.get("rows", []))

        lessons = tables.get("lessons")
        if lessons is not None:
            for lesson_id, target_id in pending_makeup_links:
                target = int(target_id) if target_id is not None else None
                if target is not None and not db.execute(select(lessons.c.id).where(lessons.c.id == target)).first():
                    target = None
                db.execute(
                    update(lessons)
                    .where(lessons.c.id == lesson_id)
                    .values(makeup_for_lesson_id=target)
                )

        _sync_postgres_sequences(db, imported_tables)

        record_audit_event(
            db,
            current_user,
            "data.import",
            "data_transfer",
            summary=f"Nhập bản sao dữ liệu ({total_rows} dòng)",
            metadata={"total_rows": total_rows, "created": created_by_table, "updated": updated_by_table},
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Không thể nhập dữ liệu: {exc}") from exc

    return {
        "success": True,
        "total_rows": total_rows,
        "created": created_by_table,
        "updated": updated_by_table,
        "message": f"Đã nhập {total_rows} dòng dữ liệu. Không có dữ liệu hiện có nào bị xóa.",
    }
