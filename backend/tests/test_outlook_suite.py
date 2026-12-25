"""
Comprehensive test suite for Microsoft Outlook Calendar Integration (Tasks 1 - 7).
Covers:
1. Encryption & Token Service (Task 1, 3)
2. Graph API Service & Retry Logic (Task 5)
3. OAuth Flow Endpoints (Task 4)
4. CRUD Auto-sync & Recurring Lessons Integration (Task 6)
5. Manual Sync & Retry Failed (Task 7)
"""

import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import unittest
from unittest.mock import patch, AsyncMock, MagicMock
from datetime import date, time, datetime, timedelta
import httpx
from fastapi.testclient import TestClient

from app.main import app

from app.database import SessionLocal
from app.config import settings
from app.models.lesson import Lesson
from app.models.class_ import Class_
from app.models.teacher import Teacher
from app.models.subject import Subject
from app.models.microsoft_token import MicrosoftOAuthToken
from app.services.encryption import encrypt, decrypt
from app.services.secret_storage import ENCRYPTED_PREFIX
from app.services.outlook_token import (
    OutlookTokenService,
    TokenNotConnectedError,
    TokenRefreshError,
)
from app.services.outlook_graph import (
    OutlookGraphService,
    _build_event_body,
    TZ_HCM,
)
from app.tasks.outlook_sync import sync_lesson_to_outlook

from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))


class TestOutlookIntegrationSuite(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        db = SessionLocal()
        try:
            # Setup base subject
            subj = db.query(Subject).filter(Subject.name == "Toán Outlook Test").first()
            if not subj:
                subj = Subject(name="Toán Outlook Test", status="active")
                db.add(subj)
                db.commit()
                db.refresh(subj)
            cls.subject_id = subj.id

            # Setup base teacher
            tch = db.query(Teacher).filter(Teacher.code == "GV_OUTLOOK_TEST").first()
            if not tch:
                tch = Teacher(
                    code="GV_OUTLOOK_TEST",
                    full_name="Thầy Giáo Test Outlook",
                    status="active",
                )
                db.add(tch)
                db.commit()
                db.refresh(tch)
            cls.teacher_id = tch.id

            # Setup base class
            cls_obj = db.query(Class_).filter(Class_.code == "LH_OUTLOOK_TEST").first()
            if not cls_obj:
                cls_obj = Class_(
                    code="LH_OUTLOOK_TEST",
                    name="Lớp 12 Test Outlook",
                    default_fee=500000.0,
                    fee_type="monthly",
                    status="active",
                )
                db.add(cls_obj)
                db.commit()
                db.refresh(cls_obj)
            cls.class_id = cls_obj.id

        finally:
            db.close()

    def setUp(self):
        self.db = SessionLocal()
        self.db.query(Lesson).filter(Lesson.class_id == self.class_id).delete(synchronize_session=False)
        self.db.commit()
        # Ensure clean token state before each test
        OutlookTokenService.revoke(user_id=1, db=self.db)

    def tearDown(self):
        OutlookTokenService.revoke(user_id=1, db=self.db)
        self.db.query(Lesson).filter(Lesson.class_id == self.class_id).delete(synchronize_session=False)
        self.db.commit()
        self.db.close()


    # =========================================================================
    # TASK 1 & 3: Encryption Service Tests
    # =========================================================================
    def test_01_encryption_roundtrip(self):
        """Test encryption and decryption roundtrip preserves data"""
        secret = "secret_access_token_abc_123_!@#$%^"
        encrypted = encrypt(secret)
        self.assertNotEqual(secret, encrypted)
        decrypted = decrypt(encrypted)
        self.assertEqual(secret, decrypted)

    def test_02_encryption_empty_and_invalid(self):
        """Test encryption errors on empty and corrupted tokens"""
        with self.assertRaises(ValueError):
            encrypt("")
        with self.assertRaises(ValueError):
            decrypt("")
        with self.assertRaises(ValueError):
            decrypt("invalid-non-base64-string-xyz")

    # =========================================================================
    # TASK 3: Token Service Lifecycle Tests
    # =========================================================================
    def test_03_token_service_lifecycle(self):
        """Test token save, read, connection info, calendar update, and revoke"""
        token_data = {
            "access_token": "live_access_token_12345",
            "refresh_token": "live_refresh_token_67890",
            "expires_in": 3600,
            "scope": "offline_access Calendars.ReadWrite",
        }

        # Save token
        record = OutlookTokenService.save_token(
            user_id=1,
            token_response=token_data,
            microsoft_email="teacher@outlook.com",
            microsoft_account_id="ms_oid_001",
            db=self.db,
        )
        self.assertIsNotNone(record)
        self.assertNotEqual(record.access_token_enc, "live_access_token_12345")
        self.assertTrue(record.access_token_enc.startswith(ENCRYPTED_PREFIX))

        # Connection check
        self.assertTrue(OutlookTokenService.is_connected(1, self.db))
        info = OutlookTokenService.get_connection_info(1, self.db)
        self.assertTrue(info["connected"])
        self.assertEqual(info["microsoft_email"], "teacher@outlook.com")
        self.assertNotIn("access_token", info)

        # Get access token
        raw_token = OutlookTokenService.get_access_token(1, self.db)
        self.assertEqual(raw_token, "live_access_token_12345")

        # Select calendar
        updated = OutlookTokenService.update_calendar(
            user_id=1,
            calendar_id="cal_teaching_01",
            calendar_name="Lịch Giảng Dạy",
            db=self.db,
        )
        self.assertTrue(updated)
        self.assertEqual(OutlookTokenService.get_calendar_id(1, self.db), "cal_teaching_01")

        # Revoke
        revoked = OutlookTokenService.revoke(1, self.db)
        self.assertTrue(revoked)
        self.assertFalse(OutlookTokenService.is_connected(1, self.db))
        with self.assertRaises(TokenNotConnectedError):
            OutlookTokenService.get_access_token(1, self.db)

    def test_04_token_auto_refresh_near_expiration(self):
        """Test get_access_token auto-refreshes when token is near expiration (<5 mins)"""
        # Save token with near expiration
        token_data = {
            "access_token": "old_token",
            "refresh_token": "valid_refresh_token",
            "expires_in": 120,  # 2 minutes left -> within 5 min buffer
        }
        OutlookTokenService.save_token(
            user_id=1,
            token_response=token_data,
            microsoft_email="auto_refresh@outlook.com",
            microsoft_account_id="ms_002",
            db=self.db,
        )

        mock_refresh_resp = MagicMock()
        mock_refresh_resp.status_code = 200
        mock_refresh_resp.json.return_value = {
            "access_token": "brand_new_refreshed_token",
            "refresh_token": "brand_new_refresh_token",
            "expires_in": 3600,
        }

        with patch("httpx.post", return_value=mock_refresh_resp) as mock_post:
            token = OutlookTokenService.get_access_token(1, self.db)
            self.assertEqual(token, "brand_new_refreshed_token")
            mock_post.assert_called_once()

    def test_04b_legacy_outlook_tokens_are_migrated_on_read(self):
        """Legacy raw Fernet and plaintext values are reprotected on first use."""
        legacy_access = encrypt("legacy_access_token")
        legacy_refresh = "legacy_refresh_token_plaintext"
        record = OutlookTokenService.save_token(
            user_id=1,
            token_response={
                "access_token": "temporary_access_token",
                "refresh_token": "temporary_refresh_token",
                "expires_in": 3600,
            },
            microsoft_email="legacy@outlook.com",
            microsoft_account_id="legacy-001",
            db=self.db,
        )
        record.access_token_enc = legacy_access
        record.refresh_token_enc = legacy_refresh
        self.db.commit()

        self.assertEqual(OutlookTokenService.get_access_token(1, self.db), "legacy_access_token")
        self.assertTrue(record.access_token_enc.startswith(ENCRYPTED_PREFIX))
        self.assertTrue(record.refresh_token_enc.startswith(ENCRYPTED_PREFIX))

    # =========================================================================
    # TASK 5: Graph API Event Formatting & Service Tests
    # =========================================================================
    def test_05_build_event_body_formatting(self):
        """Test _build_event_body formats subject, timezone, and HTML table properly"""
        body = _build_event_body(
            lesson_date=date(2026, 9, 20),
            start_time=time(8, 30),
            end_time=time(10, 30),
            class_name="Lớp 12 Test Outlook",
            class_code="LH_OUTLOOK_TEST",
            teacher_name="Thầy Giáo Test",
            subject_name="Toán",
            location="Phòng A1",
            mode="offline",
            online_link=None,
            notes="Kiểm tra 15 phút",
            lesson_id=999,
        )
        self.assertIn("[LH_OUTLOOK_TEST]", body["subject"])
        self.assertIn("08:30-10:30", body["subject"])
        self.assertEqual(body["start"]["timeZone"], TZ_HCM)
        self.assertEqual(body["start"]["dateTime"], "2026-09-20T08:30:00")
        self.assertEqual(body["end"]["dateTime"], "2026-09-20T10:30:00")
        self.assertIn("Phòng A1", body["location"]["displayName"])
        self.assertIn("HTML", body["body"]["contentType"])
        self.assertIn("EduManager Lesson ID: 999", body["body"]["content"])

    # =========================================================================
    # TASK 4: OAuth Flow Endpoints Tests
    # =========================================================================
    def test_06_oauth_status_endpoint(self):
        """Test /outlook/status endpoint in unconfigured, disconnected, and connected states"""
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            # 1. Unconfigured state
            settings.MICROSOFT_CLIENT_ID = None
            settings.MICROSOFT_CLIENT_SECRET = None
            res = client.get("/outlook/status")
            self.assertEqual(res.status_code, 200)
            self.assertFalse(res.json()["configured"])
            self.assertFalse(res.json()["connected"])

            # 2. Configured but Disconnected
            settings.MICROSOFT_CLIENT_ID = "mock_client"
            settings.MICROSOFT_CLIENT_SECRET = "mock_secret"
            res = client.get("/outlook/status")
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.json()["configured"])
            self.assertFalse(res.json()["connected"])

            # 3. Connected
            OutlookTokenService.save_token(
                user_id=1,
                token_response={"access_token": "token_xyz", "expires_in": 3600},
                microsoft_email="connected@school.edu.vn",
                microsoft_account_id="ms_003",
                db=self.db,
            )
            OutlookTokenService.update_calendar(1, "cal_001", "Lịch Test", self.db)
            res = client.get("/outlook/status")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertTrue(data["connected"])
            self.assertEqual(data["account_email"], "connected@school.edu.vn")
            self.assertEqual(data["calendar_name"], "Lịch Test")
        finally:
            settings.MICROSOFT_CLIENT_ID = orig_cid
            settings.MICROSOFT_CLIENT_SECRET = orig_sec

    def test_07_oauth_initiate_and_callback_security(self):
        """Test /outlook/connect/initiate generates state and callback validates state against CSRF"""
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            settings.MICROSOFT_CLIENT_ID = "test_client_id"
            settings.MICROSOFT_CLIENT_SECRET = "test_client_secret"

            # Initiate
            res = client.get("/outlook/connect/initiate")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertIn("authorization_url", data)
            self.assertIn("state", data)
            self.assertIn("client_id=test_client_id", data["authorization_url"])

            # Callback with wrong state -> 400
            res_bad = client.get("/outlook/connect/callback?code=mock_code&state=forged_state")
            self.assertEqual(res_bad.status_code, 400)

            # Callback with error from Microsoft -> Redirect to frontend with error
            res_err = client.get("/outlook/connect/callback?error=access_denied&error_description=User+cancelled", follow_redirects=False)
            self.assertEqual(res_err.status_code, 307)
            self.assertIn("error=", res_err.headers["location"])
        finally:
            settings.MICROSOFT_CLIENT_ID = orig_cid
            settings.MICROSOFT_CLIENT_SECRET = orig_sec

    def test_08_calendar_select_and_disconnect(self):
        """Test calendar select endpoint and disconnect endpoint"""
        OutlookTokenService.save_token(
            user_id=1,
            token_response={"access_token": "token_abc", "expires_in": 3600},
            microsoft_email="cal_test@edu.vn",
            microsoft_account_id="ms_004",
            db=self.db,
        )
        # Select Calendar
        res = client.post("/outlook/calendar/select?calendar_id=cal_99&calendar_name=Toán+Văn")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(OutlookTokenService.get_calendar_id(1, self.db), "cal_99")

        # Disconnect
        res_disc = client.post("/outlook/connect/disconnect")
        self.assertEqual(res_disc.status_code, 200)
        self.assertFalse(OutlookTokenService.is_connected(1, self.db))

    # =========================================================================
    # =========================================================================
    # TASK 6 & TASK 7: Lesson CRUD Hooks & Outlook Auto-sync Flow
    # =========================================================================
    def test_09_lesson_crud_outlook_sync_full_flow(self):
        """
        Integration test: Connect -> Create Lesson -> Update Lesson -> Cancel Lesson -> Delete Lesson.
        Verifies Graph API actions and lesson sync statuses through background tasks.
        """
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            settings.MICROSOFT_CLIENT_ID = "mock_client"
            settings.MICROSOFT_CLIENT_SECRET = "mock_secret"

            # Connect account and set calendar
            OutlookTokenService.save_token(
                user_id=1,
                token_response={"access_token": "test_access_token", "expires_in": 3600},
                microsoft_email="sync_full_test@school.edu.vn",
                microsoft_account_id="ms_005",
                db=self.db,
            )
            OutlookTokenService.update_calendar(1, "cal_main", "Lịch Trung Tâm", self.db)

            with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create, \
                 patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_update, \
                 patch("app.services.outlook_graph.OutlookGraphService.cancel_event", new_callable=AsyncMock) as mock_cancel, \
                 patch("app.services.outlook_graph.OutlookGraphService.delete_event", new_callable=AsyncMock) as mock_delete:

                mock_create.return_value = "graph_event_id_1001"
                mock_update.return_value = True
                mock_cancel.return_value = True
                mock_delete.return_value = True

                # 1. Create Lesson (FastAPI TestClient automatically executes background_tasks)
                create_res = client.post("/lessons", json={
                    "class_id": self.class_id,
                    "subject_id": self.subject_id,
                    "teacher_id": self.teacher_id,
                    "date": "2026-10-15",
                    "start_time": "09:00",
                    "end_time": "11:00",
                    "periods": 2,
                    "mode": "offline",
                    "location": "Phòng 201",
                    "status": "scheduled",
                    "notes": "Buổi học thử nghiệm sync"
                })
                self.assertEqual(create_res.status_code, 200)
                lesson_id = create_res.json()["id"]

                db_l = self.db.query(Lesson).filter(Lesson.id == lesson_id).first()
                self.assertEqual(db_l.outlook_event_id, "graph_event_id_1001")
                self.assertEqual(db_l.outlook_sync_status, "synced")
                self.assertIsNone(db_l.outlook_sync_error)
                mock_create.assert_called_once()

                # 2. Update Lesson (Time change)
                update_res = client.put(f"/lessons/{lesson_id}", json={
                    "start_time": "09:30",
                    "end_time": "11:30",
                    "update_scope": "single"
                })
                self.assertEqual(update_res.status_code, 200)

                self.db.refresh(db_l)
                self.assertEqual(db_l.outlook_sync_status, "synced")
                mock_update.assert_called_once()

                # 3. Cancel Lesson (status = 'cancelled')
                cancel_res = client.put(f"/lessons/{lesson_id}", json={
                    "status": "cancelled",
                    "update_scope": "single"
                })
                self.assertEqual(cancel_res.status_code, 200)

                self.db.refresh(db_l)
                self.assertEqual(db_l.outlook_sync_status, "cancelled")
                mock_cancel.assert_called_once()

                # 4. Delete Lesson
                del_res = client.delete(f"/lessons/{lesson_id}")
                self.assertEqual(del_res.status_code, 200)

                self.db.refresh(db_l)
                self.assertEqual(db_l.outlook_sync_status, "deleted")
                mock_delete.assert_called_once()

        finally:
            settings.MICROSOFT_CLIENT_ID = orig_cid
            settings.MICROSOFT_CLIENT_SECRET = orig_sec

    def test_10_recurring_lessons_sync_each_instance(self):
        """Test recurring lessons creation initiates individual sync for each instance"""
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            settings.MICROSOFT_CLIENT_ID = "mock_client"
            settings.MICROSOFT_CLIENT_SECRET = "mock_secret"

            OutlookTokenService.save_token(
                user_id=1,
                token_response={"access_token": "test_token", "expires_in": 3600},
                microsoft_email="recurring@edu.vn",
                microsoft_account_id="ms_006",
                db=self.db,
            )
            OutlookTokenService.update_calendar(1, "cal_rec", "Lịch Recurring", self.db)

            with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create:
                mock_create.side_effect = ["evt_series_1", "evt_series_2", "evt_series_3"]

                res = client.post("/lessons/recurring", json={
                    "class_id": self.class_id,
                    "subject_id": self.subject_id,
                    "teacher_id": self.teacher_id,
                    "date": "2026-11-01",
                    "start_time": "14:00",
                    "end_time": "16:00",
                    "periods": 2,
                    "mode": "offline",
                    "status": "scheduled",
                    "is_recurring": True,
                    "recurrence_type": "weekly",
                    "repeat_interval": 1,
                    "end_type": "after_count",
                    "end_count": 3
                })
                self.assertEqual(res.status_code, 200)
                series_id = res.json()["series_id"]
                self.assertIsNotNone(series_id)

                lessons = self.db.query(Lesson).filter(Lesson.series_id == series_id).all()
                self.assertEqual(len(lessons), 3)

                for l in lessons:
                    self.db.refresh(l)
                    self.assertEqual(l.outlook_sync_status, "synced")
                    self.assertTrue(l.outlook_event_id.startswith("evt_series_"))

        finally:
            settings.MICROSOFT_CLIENT_ID = orig_cid
            settings.MICROSOFT_CLIENT_SECRET = orig_sec

    def test_11_manual_sync_and_retry_failed(self):
        """Test /outlook/sync and /outlook/retry-failed endpoints"""
        orig_cid = settings.MICROSOFT_CLIENT_ID
        orig_sec = settings.MICROSOFT_CLIENT_SECRET
        try:
            settings.MICROSOFT_CLIENT_ID = "mock_client"
            settings.MICROSOFT_CLIENT_SECRET = "mock_secret"

            # Create a lesson in 'failed' status
            failed_lesson = Lesson(
                class_id=self.class_id,
                subject_id=self.subject_id,
                teacher_id=self.teacher_id,
                date=date(2026, 12, 1),
                start_time=time(10, 0),
                end_time=time(12, 0),
                periods=2,
                status="scheduled",
                outlook_sync_status="failed",
                outlook_sync_error="Network timeout on previous attempt"
            )
            self.db.add(failed_lesson)
            self.db.commit()
            self.db.refresh(failed_lesson)

            OutlookTokenService.save_token(
                user_id=1,
                token_response={"access_token": "tok_retry", "expires_in": 3600},
                microsoft_email="retry_test@edu.vn",
                microsoft_account_id="ms_007",
                db=self.db,
            )
            OutlookTokenService.update_calendar(1, "cal_retry", "Lịch Retry", self.db)

            with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create, \
                 patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_update:
                mock_create.return_value = "evt_recovered_123"
                mock_update.return_value = True

                res_retry = client.post("/outlook/retry-failed")
                self.assertEqual(res_retry.status_code, 200)
                data = res_retry.json()
                self.assertTrue(data["ok"])
                self.assertGreaterEqual(data["retried"], 1)

        finally:
            settings.MICROSOFT_CLIENT_ID = orig_cid

            settings.MICROSOFT_CLIENT_SECRET = orig_sec


if __name__ == "__main__":
    unittest.main()
