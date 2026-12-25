import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings
from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))

class TestRequestResilience(unittest.TestCase):
    def test_01_large_content_length_header_rejected_413(self):
        """Global RequestSizeMiddleware must reject requests with Content-Length > MAX_IMPORT_FILE_SIZE_BYTES + buffer."""
        limit = settings.MAX_IMPORT_FILE_SIZE_BYTES + 2 * 1024 * 1024
        res = client.post(
            "/auth/login", 
            headers={"Content-Length": str(limit + 1), "Content-Type": "application/json"}
        )
        self.assertEqual(res.status_code, 413)
        self.assertEqual(res.json()["detail"], "Yêu cầu vượt quá dung lượng cho phép.")

    def test_02_normal_content_length_header_accepted(self):
        """Requests with normal Content-Length should pass middleware."""
        res = client.post(
            "/auth/login",
            headers={"Content-Type": "application/json"},
            json={"username": "test", "password": "123"}
        )
        self.assertNotEqual(res.status_code, 413)

    def test_03_bulk_import_payload_row_limit(self):
        """BulkImportPayload should reject arrays exceeding the structural row limit (10,000)."""
        rows = [{"full_name": f"Student {i}"} for i in range(10001)]
        res = client.post(
            "/import/students", 
            json={"rows": rows}
        )
        self.assertEqual(res.status_code, 422)
        data = res.json()
        self.assertTrue(any("rows" in err or "Danh sách" in err for err in data.get("field_errors", {}).values()))

if __name__ == "__main__":
    unittest.main()
