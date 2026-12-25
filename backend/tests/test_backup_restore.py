import unittest
import os
import sqlite3
import tempfile
from pathlib import Path
from unittest.mock import patch
from app.config import settings
from scripts.backup_sqlite import backup_sqlite, validate_backup
from scripts.restore_sqlite import restore_sqlite


class TestBackupRestore(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(prefix="edumanager_backup_test_")
        cls.tmp_root = Path(cls._tmpdir.name)
        cls.source_db_path = cls.tmp_root / "test_source.db"
        cls.test_db_url = f"sqlite:///{cls.source_db_path.as_posix()}"
        cls.backup_dir = str(cls.tmp_root / "test_backups")
        os.makedirs(cls.backup_dir, exist_ok=True)

        # Create a dummy source DB inside the OS temp directory
        conn = sqlite3.connect(cls.source_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL);")
            cursor.execute("INSERT INTO alembic_version (version_num) VALUES ('cbb251c63149');")
            cursor.execute("CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT);")
            cursor.execute("INSERT INTO students (name) VALUES ('Test Student');")
            conn.commit()
        finally:
            conn.close()

    @classmethod
    def tearDownClass(cls):
        cls._tmpdir.cleanup()

    def setUp(self):
        self.patcher = patch("scripts.backup_sqlite.settings")
        self.mock_settings = self.patcher.start()
        self.mock_settings.DATABASE_URL = self.test_db_url

    def tearDown(self):
        self.patcher.stop()

    def test_01_backup_created(self):
        backup_path = backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup1.sqlite")
        self.assertTrue(os.path.exists(backup_path))
        self.assertTrue(validate_backup(backup_path))

    def test_02_backup_does_not_overwrite(self):
        backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup2.sqlite")
        with self.assertRaises(SystemExit) as cm:
            backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup2.sqlite")
        self.assertEqual(cm.exception.code, 1)

    def test_03_backup_integrity_validation_passes(self):
        backup_path = backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup3.sqlite")
        self.assertTrue(validate_backup(backup_path))

    def test_04_invalid_backup_rejected(self):
        # Create an invalid backup file (not a DB)
        invalid_path = os.path.join(self.backup_dir, "invalid.sqlite")
        with open(invalid_path, "w", encoding="utf-8") as f:
            f.write("not a database")

        self.assertFalse(validate_backup(invalid_path))

        dummy_dest = str(self.tmp_root / "dummy.db")
        with self.assertRaises(SystemExit):
            restore_sqlite(invalid_path, dummy_dest)

    def test_05_restore_creates_destination_db(self):
        backup_path = backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup5.sqlite")
        dest_db = str(self.tmp_root / "test_restored5.db")

        # Test restore
        with patch("scripts.restore_sqlite.settings") as mock_restore_settings:
            mock_restore_settings.DATABASE_URL = self.test_db_url
            restore_sqlite(backup_path, dest_db)

        self.assertTrue(os.path.exists(dest_db))

        # Verify schema/data
        conn = sqlite3.connect(dest_db)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT version_num FROM alembic_version")
            self.assertEqual(cursor.fetchone()[0], "cbb251c63149")
            cursor.execute("SELECT count(*) FROM students")
            self.assertEqual(cursor.fetchone()[0], 1)
        finally:
            conn.close()

        os.remove(dest_db)

    def test_06_restore_refuses_unsafe_collision(self):
        backup_path = backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup6.sqlite")
        source_db = str(self.source_db_path)

        # Refuse overwrite without force
        with self.assertRaises(SystemExit):
            restore_sqlite(backup_path, source_db)

        # Refuse overwrite active DB even with force if not explicitly set
        with patch("scripts.restore_sqlite.settings") as mock_restore_settings:
            mock_restore_settings.DATABASE_URL = self.test_db_url
            with self.assertRaises(SystemExit):
                restore_sqlite(backup_path, source_db)

    def test_07_schema_and_alembic_preserved(self):
        backup_path = backup_sqlite(destination_dir=self.backup_dir, output_name="test_backup7.sqlite")
        dest_db = str(self.tmp_root / "test_restored7.db")

        with patch("scripts.restore_sqlite.settings") as mock_restore_settings:
            mock_restore_settings.DATABASE_URL = self.test_db_url
            restore_sqlite(backup_path, dest_db)

        conn = sqlite3.connect(dest_db)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT name FROM sqlite_master WHERE type='table'")
            tables = [row[0] for row in cursor.fetchall()]
            self.assertIn("alembic_version", tables)
            self.assertIn("students", tables)
        finally:
            conn.close()
        os.remove(dest_db)


if __name__ == "__main__":
    unittest.main()
