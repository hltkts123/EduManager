import unittest
import json
import logging
from io import StringIO
from fastapi.testclient import TestClient
from app.main import app
from app.logger import get_logger, setup_logging, JsonFormatter
from app.config import settings

class TestObservability(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # We configure a JSON logger to a StringIO buffer to capture logs
        cls.log_buffer = StringIO()
        handler = logging.StreamHandler(cls.log_buffer)
        handler.setFormatter(JsonFormatter())
        
        # Override the root logger
        root = logging.getLogger()
        root.setLevel(logging.INFO)
        for h in root.handlers[:]:
            root.removeHandler(h)
        root.addHandler(handler)
        
        # We don't want app.main to override our setup during the test
        # but setup_logging in main is already called on import.
        cls.client = TestClient(app, raise_server_exceptions=False)

    def setUp(self):
        # Clear the buffer before each test
        self.log_buffer.truncate(0)
        self.log_buffer.seek(0)

    def get_log_lines(self):
        return [json.loads(line) for line in self.log_buffer.getvalue().strip().split('\n') if line.strip()]

    def test_01_request_id_in_response_headers(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertIn("X-Request-ID", response.headers)

    def test_02_request_id_in_json_log(self):
        response = self.client.get("/health", headers={"X-Request-ID": "test-req-id-123"})
        self.assertEqual(response.status_code, 200)
        
        logs = self.get_log_lines()
        req_logs = [log for log in logs if log.get("path") == "/health"]
        self.assertTrue(len(req_logs) > 0)
        self.assertEqual(req_logs[-1]["request_id"], "test-req-id-123")
        self.assertEqual(req_logs[-1]["method"], "GET")
        self.assertEqual(req_logs[-1]["status_code"], 200)

    def test_03_duration_ms_in_log(self):
        self.client.get("/health")
        logs = self.get_log_lines()
        req_logs = [log for log in logs if log.get("path") == "/health"]
        self.assertTrue(len(req_logs) > 0)
        self.assertIn("duration_ms", req_logs[-1])
        self.assertIsInstance(req_logs[-1]["duration_ms"], (int, float))

    def test_04_unhandled_exception_returns_500_without_stacktrace(self):
        # We need a route that raises an exception. We'll add a temporary route to test.
        @app.get("/_test_error")
        def test_error():
            raise ValueError("Test internal error with sensitive info")
            
        response = self.client.get("/_test_error")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json()["detail"], "Internal Server Error")
        self.assertTrue(response.json()["request_id"])
        self.assertEqual(response.headers["X-Request-ID"], response.json()["request_id"])
        self.assertNotIn("sensitive info", response.text)

    def test_05_unhandled_exception_logs_stacktrace(self):
        self.client.get("/_test_error")
        logs = self.get_log_lines()
        err_logs = [log for log in logs if log.get("level") == "ERROR" and "/_test_error" in log.get("message", "")]
        self.assertTrue(len(err_logs) > 0)
        self.assertEqual(err_logs[-1]["exception"], "ValueError")
        self.assertIn("Test internal error with sensitive info", err_logs[-1]["error_msg"])
        self.assertIn("Traceback", err_logs[-1]["traceback"])

    def test_06_database_url_is_sanitized_on_startup(self):
        # We can test the sanitization logic directly or re-run on_startup.
        # Let's mock settings to have a DB URL with password and run on_startup.
        original_db = settings.DATABASE_URL
        settings.DATABASE_URL = "postgresql://user123:secretpassword@localhost:5432/dbname"
        try:
            from app.main import on_startup
            on_startup()
            logs = self.get_log_lines()
            startup_logs = [log for log in logs if "Starting EduManager API" in log.get("message", "")]
            self.assertTrue(len(startup_logs) > 0)
            msg = startup_logs[-1]["message"]
            self.assertNotIn("secretpassword", msg)
            self.assertIn("postgresql://user123:***@localhost:5432/dbname", msg)
        finally:
            settings.DATABASE_URL = original_db

    def test_07_http_exceptions_retain_client_error(self):
        # The prompt says "existing API error behavior remains unchanged"
        response = self.client.get("/auth/me") # Missing auth -> 401
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Not authenticated")

    def test_08_logger_format_fields(self):
        # Verify JSON log contains standard fields
        self.client.get("/health")
        logs = self.get_log_lines()
        self.assertGreater(len(logs), 0)
        log = logs[-1]
        self.assertIn("timestamp", log)
        self.assertIn("level", log)
        self.assertIn("logger", log)
        self.assertIn("message", log)

    def test_09_user_id_in_log(self):
        # We can fake a user_id via auth token or just test the context var
        from app.logger import user_id_var
        token = user_id_var.set("user-777")
        try:
            self.client.get("/health")
            logs = self.get_log_lines()
            req_logs = [log for log in logs if log.get("path") == "/health"]
            self.assertEqual(req_logs[-1]["user_id"], "user-777")
        finally:
            user_id_var.reset(token)

    def test_10_missing_request_id_is_generated(self):
        response = self.client.get("/health") # No X-Request-ID provided
        self.assertIn("X-Request-ID", response.headers)
        gen_id = response.headers["X-Request-ID"]
        self.assertNotEqual(gen_id, "")
        
        logs = self.get_log_lines()
        req_logs = [log for log in logs if log.get("path") == "/health"]
        self.assertEqual(req_logs[-1]["request_id"], gen_id)

if __name__ == '__main__':
    unittest.main()
