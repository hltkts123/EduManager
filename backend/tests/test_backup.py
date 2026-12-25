from pathlib import Path
import asyncio
import os
import sqlite3
import threading
import time
from cryptography.fernet import Fernet

from app.services.backup import create_sqlite_backup, inspect_sqlite_backup, list_offsite_backups, list_sqlite_backups, restore_sqlite_backup, verify_encrypted_sqlite_backup, verify_sqlite_backup


def test_sqlite_backup_uses_online_snapshot_and_retention(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('ok')")
    connection.commit()
    connection.close()

    backup_dir = tmp_path / "backups"
    created = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        retention_count=1,
    )

    assert created is not None
    restored = sqlite3.connect(created)
    row = restored.execute("SELECT value FROM sample").fetchone()
    restored.close()
    assert row == ("ok",)
    assert len(list(backup_dir.glob("edumanager-*.db"))) == 1
    assert not list(backup_dir.glob(".*.db"))


def test_sqlite_backup_default_retention_keeps_three_latest(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY)")
    connection.commit()
    connection.close()

    backup_dir = tmp_path / "backups"
    created = []
    for _ in range(4):
        snapshot = create_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir))
        assert snapshot is not None
        created.append(snapshot)
        time.sleep(0.02)

    assert len(list(backup_dir.glob("edumanager-*.db"))) == 3
    assert not created[0].exists()
    assert all(snapshot.exists() for snapshot in created[1:])


def test_sqlite_backup_prunes_snapshots_older_than_retention_days(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY)")
    connection.commit()
    connection.close()
    backup_dir = tmp_path / "backups"

    first = create_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir), retention_count=10)
    assert first is not None
    old_timestamp = time.time() - 3 * 86400
    os.utime(first, (old_timestamp, old_timestamp))
    second = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        retention_count=10,
        retention_days=1,
    )
    assert second is not None
    assert not first.exists()
    assert second.exists()


def test_backup_can_be_verified_and_restored_with_safety_snapshot(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('before')")
    connection.commit()
    connection.close()
    backup_dir = tmp_path / "backups"
    snapshot = create_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir))
    assert snapshot is not None
    assert verify_sqlite_backup(snapshot)["valid"] is True
    assert list_sqlite_backups(str(backup_dir))[0]["valid"] is True

    connection = sqlite3.connect(database_path)
    connection.execute("UPDATE sample SET value='changed'")
    connection.commit()
    connection.close()
    result = restore_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir), snapshot.name)
    assert result["safety_backup"]
    restored = sqlite3.connect(database_path)
    assert restored.execute("SELECT value FROM sample").fetchone() == ("before",)
    restored.close()


def test_scheduled_backup_runs_in_background_without_blocking_api(monkeypatch, tmp_path: Path):
    from app import main

    calls = []
    monkeypatch.setenv("EDUMANAGER_AUTO_BACKUP_DIR", str(tmp_path / "backups"))

    def fake_backup(database_url: str, backup_directory: str, **_kwargs):
        calls.append((database_url, backup_directory))
        return tmp_path / "backups" / "edumanager-test.db"

    monkeypatch.setattr(main, "create_sqlite_backup", fake_backup)
    asyncio.run(main._create_scheduled_backup())

    assert calls == [(main.settings.DATABASE_URL, str(tmp_path / "backups"))]


def test_backup_can_create_encrypted_offsite_copy(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('private')")
    connection.commit()
    connection.close()

    key = Fernet.generate_key().decode("ascii")
    local_dir = tmp_path / "local"
    offsite_dir = tmp_path / "offsite"
    created = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(local_dir),
        offsite_directory=str(offsite_dir),
        encryption_key=key,
    )

    assert created is not None
    encrypted = next(offsite_dir.glob("*.db.enc"))
    assert encrypted.read_bytes() != created.read_bytes()
    assert verify_encrypted_sqlite_backup(encrypted, key)["valid"] is True
    assert verify_encrypted_sqlite_backup(encrypted, Fernet.generate_key().decode("ascii"))["valid"] is False
    assert not list(offsite_dir.glob(".*.enc"))


def test_local_backup_can_be_encrypted_and_restored_as_encrypted_file(tmp_path: Path, monkeypatch):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('private-local')")
    connection.commit()
    connection.close()

    key = Fernet.generate_key().decode("ascii")
    from app.config import settings
    monkeypatch.setattr(settings, "ENCRYPTION_KEY", key)
    backup_dir = tmp_path / "backups"
    created = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        encryption_key=key,
        encrypt_local=True,
    )

    assert created is not None
    assert created.suffix == ".enc"
    assert verify_encrypted_sqlite_backup(created, key)["valid"] is True
    listed = list_sqlite_backups(str(backup_dir))
    assert listed[0]["encrypted"] is True
    assert listed[0]["valid"] is True
    assert not list(backup_dir.glob("*.db"))


def test_offsite_backup_listing_reports_encrypted_integrity(tmp_path: Path):
    database_path = tmp_path / "source.db"
    # Create a tiny source database through SQLite before making the backup.
    import sqlite3
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY)")
    connection.commit()
    connection.close()

    local_dir = tmp_path / "local"
    offsite_dir = tmp_path / "offsite"
    key = Fernet.generate_key().decode("ascii")
    created = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(local_dir),
        offsite_directory=str(offsite_dir),
        encryption_key=key,
    )
    assert created is not None
    listed = list_offsite_backups(str(offsite_dir), key)
    assert len(listed) == 1
    assert listed[0]["encrypted"] is True
    assert listed[0]["valid"] is True


def test_backup_listing_handles_corrupt_snapshot_without_raising(tmp_path: Path):
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir()
    corrupt = backup_dir / "edumanager-corrupt.db"
    corrupt.write_text("not a sqlite database", encoding="utf-8")

    listed = list_sqlite_backups(str(backup_dir))

    assert len(listed) == 1
    assert listed[0]["valid"] is False


def test_offsite_listing_handles_corrupt_encrypted_snapshot_without_raising(tmp_path: Path):
    offsite_dir = tmp_path / "offsite"
    offsite_dir.mkdir()
    corrupt = offsite_dir / "edumanager-corrupt.db.enc"
    corrupt.write_bytes(b"not an encrypted backup")

    listed = list_offsite_backups(str(offsite_dir), Fernet.generate_key().decode("ascii"))

    assert len(listed) == 1
    assert listed[0]["encrypted"] is True
    assert listed[0]["valid"] is False


def test_restore_drill_is_read_only_and_lists_tables(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT)")
    connection.execute("INSERT INTO students(name) VALUES ('An')")
    connection.commit()
    connection.close()

    backup_dir = tmp_path / "backups"
    snapshot = create_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir))
    assert snapshot is not None
    result = inspect_sqlite_backup(snapshot)
    assert result["valid"] is True
    assert result["ready"] is True
    assert result["tables"] == ["students"]
    connection = sqlite3.connect(database_path)
    assert connection.execute("SELECT name FROM students").fetchone() == ("An",)
    connection.close()


def test_restore_drill_supports_encrypted_production_snapshot(tmp_path: Path):
    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE tuition (id INTEGER PRIMARY KEY, amount INTEGER)")
    connection.execute("INSERT INTO tuition(amount) VALUES (60000)")
    connection.commit()
    connection.close()

    key = Fernet.generate_key().decode("ascii")
    backup_dir = tmp_path / "backups"
    snapshot = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        encryption_key=key,
        encrypt_local=True,
    )
    assert snapshot is not None

    result = inspect_sqlite_backup(snapshot, key)

    assert result["valid"] is True
    assert result["ready"] is True
    assert result["tables"] == ["tuition"]
    connection = sqlite3.connect(database_path)
    assert connection.execute("SELECT amount FROM tuition").fetchone() == (60000,)
    connection.close()


def test_restore_pre_restore_backup_uses_encryption_offsite_and_preserves_source(tmp_path: Path, monkeypatch):
    from app.config import settings

    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('v1')")
    connection.commit()
    connection.close()

    key = Fernet.generate_key().decode("ascii")
    backup_dir = tmp_path / "backups"
    offsite_dir = tmp_path / "offsite"
    monkeypatch.setattr(settings, "LOCAL_BACKUP_ENCRYPTION", True)
    monkeypatch.setattr(settings, "BACKUP_ENCRYPTION_KEY", key)
    monkeypatch.setattr(settings, "BACKUP_OFFSITE_DIRECTORY", str(offsite_dir))
    monkeypatch.setattr(settings, "AUTO_BACKUP_RETENTION_COUNT", 1)
    monkeypatch.setattr(settings, "AUTO_BACKUP_MIN_FREE_SPACE_BYTES", 0)
    monkeypatch.delenv("EDUMANAGER_OFFSITE_BACKUP_DIR", raising=False)

    snap1 = create_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        encryption_key=key,
        encrypt_local=True,
    )
    assert snap1 is not None

    connection = sqlite3.connect(database_path)
    connection.execute("UPDATE sample SET value='v2'")
    connection.commit()
    connection.close()

    result = restore_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir), snap1.name)
    assert result["safety_backup"] is not None
    assert result["safety_backup"].endswith(".db.enc")
    assert snap1.exists()
    assert not list(backup_dir.glob("*.db"))

    offsite_files = list(offsite_dir.glob("*.db.enc"))
    assert len(offsite_files) >= 1
    assert all(verify_encrypted_sqlite_backup(f, key)["valid"] for f in offsite_files)

    restored = sqlite3.connect(database_path)
    assert restored.execute("SELECT value FROM sample").fetchone() == ("v1",)
    restored.close()


def test_restore_disposes_engine_before_running_sqlite_backup(tmp_path: Path, monkeypatch):
    from app.config import settings
    from app.services import backup as backup_module

    database_path = tmp_path / "source.db"
    connection = sqlite3.connect(database_path)
    connection.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT)")
    connection.execute("INSERT INTO sample(value) VALUES ('before')")
    connection.commit()
    connection.close()

    backup_dir = tmp_path / "backups"
    monkeypatch.setattr(settings, "LOCAL_BACKUP_ENCRYPTION", False)
    monkeypatch.setattr(settings, "BACKUP_OFFSITE_DIRECTORY", None)
    monkeypatch.setattr(settings, "AUTO_BACKUP_MIN_FREE_SPACE_BYTES", 0)
    monkeypatch.delenv("EDUMANAGER_OFFSITE_BACKUP_DIR", raising=False)

    snapshot = create_sqlite_backup(f"sqlite:///{database_path.as_posix()}", str(backup_dir))
    assert snapshot is not None

    events: list[str] = []
    real_dispose = backup_module.engine.dispose
    real_connect = backup_module.sqlite3.connect

    def tracked_dispose():
        events.append("dispose")
        return real_dispose()

    class _TrackedConnection:
        def __init__(self, inner):
            self._inner = inner

        def backup(self, target, *args, **kwargs):
            events.append("sqlite_backup")
            raw_target = target._inner if isinstance(target, _TrackedConnection) else target
            return self._inner.backup(raw_target, *args, **kwargs)

        def __getattr__(self, name):
            return getattr(self._inner, name)

    def tracked_connect(db_arg, *args, **kwargs):
        conn = real_connect(db_arg, *args, **kwargs)
        if str(db_arg).startswith("file:"):
            return _TrackedConnection(conn)
        return conn

    monkeypatch.setattr(backup_module.engine, "dispose", tracked_dispose)
    monkeypatch.setattr(backup_module.sqlite3, "connect", tracked_connect)

    backup_module.restore_sqlite_backup(
        f"sqlite:///{database_path.as_posix()}",
        str(backup_dir),
        snapshot.name,
    )

    assert "sqlite_backup" in events
    backup_idx = events.index("sqlite_backup")
    assert "dispose" in events[:backup_idx]
    assert "dispose" in events[backup_idx + 1:]


def test_backup_restore_lock_serializes_scheduled_backup_and_restore(tmp_path: Path, monkeypatch):
    from app import main
    from app.services import backup as backup_module

    monkeypatch.setenv("EDUMANAGER_AUTO_BACKUP_DIR", str(tmp_path / "backups"))
    entered = threading.Event()

    def fake_backup(database_url: str, backup_directory: str, **_kwargs):
        entered.set()
        return tmp_path / "backups" / "edumanager-locked.db"

    monkeypatch.setattr(main, "create_sqlite_backup", fake_backup)

    acquired = backup_module._BACKUP_RESTORE_LOCK.acquire()
    assert acquired is True
    try:
        worker = threading.Thread(target=lambda: asyncio.run(main._create_scheduled_backup()))
        worker.start()
        assert entered.wait(timeout=0.15) is False
    finally:
        backup_module._BACKUP_RESTORE_LOCK.release()

    worker.join(timeout=2.0)
    assert worker.is_alive() is False
    assert entered.is_set() is True
