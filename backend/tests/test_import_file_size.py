import unittest
import io
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student
from app.config import settings
from app.routes.imports import MAX_IMPORT_FILE_SIZE_BYTES
from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))

class TestImportFileSizeGuard(unittest.TestCase):
    def test_01_constant_value(self):
        """Verify the configured import size limit matches 10 MiB (10485760 bytes)."""
        self.assertEqual(MAX_IMPORT_FILE_SIZE_BYTES, 10 * 1024 * 1024)
        self.assertEqual(settings.MAX_IMPORT_FILE_SIZE_BYTES, 10 * 1024 * 1024)

    def test_02_file_below_limit_accepted(self):
        """File below 10 MB limit must be accepted and parsed."""
        csv_content = "Họ và tên,Số điện thoại,Lớp\nNguyễn Văn An,0912345678,10A1\n"
        files = {"file": ("students.csv", csv_content.encode("utf-8"), "text/csv")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["format"], "csv")
        self.assertEqual(data["headers"], ["Họ và tên", "Số điện thoại", "Lớp"])
        self.assertEqual(data["total_rows"], 1)

    def test_03_file_exactly_at_limit_accepted(self):
        """File exactly at 10 MB (10485760 bytes) must not be rejected by size guard."""
        header = b"col1,col2\n"
        remaining = MAX_IMPORT_FILE_SIZE_BYTES - len(header)
        line = b"val1,val2\n"
        repeat_count = remaining // len(line)
        extra = remaining % len(line)
        content = header + (line * repeat_count) + (b"x" * (extra - 1) + b"\n" if extra > 0 else b"")
        self.assertEqual(len(content), MAX_IMPORT_FILE_SIZE_BYTES)

        files = {"file": ("exact_10mb.csv", content, "text/csv")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["headers"], ["col1", "col2"])

    def test_04_file_limit_plus_one_rejected_413(self):
        """File at 10 MB + 1 byte (10485761 bytes) must be rejected with HTTP 413."""
        content = b"a" * (MAX_IMPORT_FILE_SIZE_BYTES + 1)
        files = {"file": ("oversized_boundary.csv", content, "text/csv")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 413)
        self.assertEqual(res.json()["detail"], "File import vượt quá dung lượng tối đa 10 MB.")

    def test_05_significantly_oversized_file_rejected_413(self):
        """A 15 MB file must be rejected with HTTP 413 by the global middleware without loading unbounded data."""
        fifteen_mb = 15 * 1024 * 1024
        content = b"x" * (fifteen_mb)
        files = {"file": ("large_file.csv", content, "text/csv")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 413)
        self.assertEqual(res.json()["detail"], "Yêu cầu vượt quá dung lượng cho phép.")

    def test_06_oversized_file_creates_zero_db_records(self):
        """Oversized file must produce no DB records or partial changes."""
        db = SessionLocal()
        try:
            initial_count = db.query(Student).count()
        finally:
            db.close()

        content = "Họ và tên\n".encode("utf-8") + ("Nguyễn Văn Test\n".encode("utf-8") * 700000)
        self.assertGreater(len(content), MAX_IMPORT_FILE_SIZE_BYTES)

        files = {"file": ("huge_students.csv", content, "text/csv")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 413)

        db = SessionLocal()
        try:
            final_count = db.query(Student).count()
            self.assertEqual(initial_count, final_count, "Database student count must not change on oversized upload!")
        finally:
            db.close()

    def test_07_invalid_format_within_size_limit_returns_400(self):
        """Corrupted file within size limit returns 400 (validation order: size check passes, parser reports 400)."""
        corrupted_excel = b"not a real excel file content"
        files = {"file": ("bad.xlsx", corrupted_excel, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        res = client.post("/import/parse-file", files=files)
        self.assertEqual(res.status_code, 400)
        self.assertIn("Lỗi đọc tệp bad.xlsx", res.json()["detail"])

    def test_08_valid_downstream_import_succeeds(self):
        """Downstream bulk import endpoints continue to function for valid data."""
        res = client.post("/import/students", json={
            "rows": [
                {"full_name": "QA_P4_04_Student", "phone": "0918000001"}
            ]
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["success_count"], 1)

        db = SessionLocal()
        try:
            st = db.query(Student).filter(Student.full_name == "QA_P4_04_Student").first()
            if st:
                db.delete(st)
                db.commit()
        finally:
            db.close()

if __name__ == "__main__":
    unittest.main()
