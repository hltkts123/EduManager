"""Programmatic Alembic migration runner shared by startup and packaged builds."""

from __future__ import annotations

from pathlib import Path
import sys
from typing import Optional

from alembic import command
from alembic.config import Config
import sqlalchemy as sa
from sqlalchemy.engine import Connection, Engine

from ..database import engine


def resolve_alembic_paths() -> tuple[Path, Path]:
    """Locate alembic.ini and the alembic scripts directory in dev or PyInstaller."""
    if getattr(sys, "frozen", False):
        base_dir = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    else:
        base_dir = Path(__file__).resolve().parents[2]
    ini_path = base_dir / "alembic.ini"
    script_dir = base_dir / "alembic"
    if not ini_path.is_file() or not script_dir.is_dir():
        raise FileNotFoundError(
            f"Không tìm thấy cấu hình Alembic tại {ini_path} / {script_dir}."
        )
    return ini_path, script_dir


def _table_columns(inspector: sa.Inspector, table_name: str) -> set[str]:
    if not inspector.has_table(table_name):
        return set()
    return {col["name"] for col in inspector.get_columns(table_name)}


def _detect_legacy_stamp_revision(conn: Connection) -> Optional[str]:
    """Identify the highest contiguous revision for legacy unversioned or stale-stamped DBs."""
    inspector = sa.inspect(conn)
    current_rev: Optional[str] = None
    if inspector.has_table("alembic_version"):
        version_row = conn.execute(sa.text("SELECT version_num FROM alembic_version LIMIT 1")).first()
        if version_row is not None:
            current_rev = str(version_row[0])

    # Brand-new empty database should run every migration from baseline to head.
    if not inspector.has_table("users") and not inspector.has_table("classes"):
        return None

    teacher_cols = _table_columns(inspector, "teachers")
    lesson_cols = _table_columns(inspector, "lessons")
    audit_cols = _table_columns(inspector, "audit_logs")
    subject_cols = _table_columns(inspector, "subjects")
    user_cols = _table_columns(inspector, "users")
    student_cols = _table_columns(inspector, "students")
    class_cols = _table_columns(inspector, "classes")
    payment_indexes = (
        {idx["name"] for idx in inspector.get_indexes("tuition_payments")}
        if inspector.has_table("tuition_payments")
        else set()
    )
    attendance_indexes = (
        {idx["name"] for idx in inspector.get_indexes("attendances")}
        if inspector.has_table("attendances")
        else set()
    )

    probes: tuple[tuple[str, bool], ...] = (
        ("d459a0dcee26", inspector.has_table("classes") and inspector.has_table("users")),
        ("c33e5d5cbbc9", inspector.has_table("outlook_oauth_states")),
        ("cbb251c63149", inspector.has_table("outlook_oauth_states")),
        ("dcf17f7606b8", "hourly_rate" in teacher_cols),
        ("2fc037e12a4f", "teacher_pay_rate" in lesson_cols),
        ("11fcafea64ac", "summary" in audit_cols and "entity_type" in audit_cols),
        ("ab57dfe9cfac", "recurrence_end_type" in lesson_cols),
        ("2aa01e789c89", "recurrence_end_type" in lesson_cols),
        ("09bc7d0c67d6", inspector.has_table("lesson_series") and "lesson_series_id" in lesson_cols),
        ("4f7c1a9b2d3e", "calendar_color" in subject_cols),
        ("5a8d2c7e1f90", "calendar_color" in subject_cols),
        ("6b7c3d9e2a11", "calendar_color" in subject_cols),
        ("8e4a1f7c2b90", "teacher_id" in user_cols),
        ("9c2e7a1b4d60", "two_factor_enabled" in user_cols),
        (
            "f14a2b7c9d30",
            inspector.has_table("tuition_payment_intents") and inspector.has_table("tuition_reminders"),
        ),
        ("a1b2c3d4e5f6", "student_id" in user_cols),
        ("b7e2f4a9c1d0", "student_id" in user_cols),
        ("c8f3a5b7d1e2", "two_factor_recovery_codes" in user_cols),
        ("d2e4f6a8b0c1", "two_factor_recovery_codes" in user_cols),
        ("e6f7a8b9c0d1", inspector.has_table("refresh_sessions")),
        ("f7a8b9c0d1e2", "parent_zalo_uid" in student_cols),
        (
            "a9b8c7d6e5f4",
            inspector.has_table("tuition_message_templates") and inspector.has_table("tuition_notice_history"),
        ),
        ("b1c2d3e4f5a6", inspector.has_table("organization_settings")),
        ("c2d3e4f5a6b7", "max_students" in class_cols),
        ("d3e4f5a6b7c8", "uq_active_attendance_lesson_student" in attendance_indexes),
        ("e4f5a6b7c8d9", "uq_active_tuition_payment_external_ref" in payment_indexes),
        ("f5a6b7c8d9e0", "two_factor_last_used_step" in user_cols),
    )

    last_satisfied: Optional[str] = None
    for rev, satisfied in probes:
        if not satisfied:
            break
        last_satisfied = rev
    if current_rev is None:
        return last_satisfied

    probe_revs = [rev for rev, _ in probes]
    if last_satisfied in probe_revs and current_rev in probe_revs:
        if probe_revs.index(last_satisfied) > probe_revs.index(current_rev):
            return last_satisfied
    return None


def run_alembic_upgrade(target_engine: Optional[Engine] = None) -> None:
    """Run Alembic migrations programmatically to head."""
    resolved_engine = target_engine or engine
    ini_path, script_dir = resolve_alembic_paths()

    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(script_dir))
    cfg.attributes["configure_logger"] = False

    with resolved_engine.connect() as connection:
        cfg.attributes["connection"] = connection
        stamp_rev = _detect_legacy_stamp_revision(connection)
        if connection.in_transaction():
            connection.commit()
        if stamp_rev is not None:
            command.stamp(cfg, stamp_rev)
            if connection.in_transaction():
                connection.commit()
        command.upgrade(cfg, "head")
        if connection.in_transaction():
            connection.commit()

        # Partial unique index cannot always be represented uniformly across older
        # Alembic migrations; ensure it exists idempotently once tables exist.
        if resolved_engine.dialect.name in ("sqlite", "postgresql", "postgres"):
            inspector = sa.inspect(connection)
            if inspector.has_table("tuition_invoices"):
                connection.exec_driver_sql(
                    "CREATE UNIQUE INDEX IF NOT EXISTS "
                    "uq_active_tuition_invoice_student_class_period "
                    "ON tuition_invoices (student_id, class_id, period) "
                    "WHERE deleted_at IS NULL"
                )
                if connection.in_transaction():
                    connection.commit()
