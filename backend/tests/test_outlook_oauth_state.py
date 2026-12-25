import unittest
from datetime import datetime, timedelta
from unittest.mock import patch, MagicMock

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db
from app.models.outlook_oauth_state import OutlookOAuthState
from app.config import settings
from app.utils.time import utc_now

from app.database import SessionLocal

class TestOutlookOAuthState(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        from tests.helpers import get_auth_headers
        cls.client.headers.update(get_auth_headers("admin"))

    @classmethod
    def tearDownClass(cls):
        pass

    def setUp(self):
        self.db = SessionLocal()
        # Clean DB before each test
        self.db.query(OutlookOAuthState).delete()
        self.db.commit()

        # Override settings for tests and preserve originals for tearDown
        self._orig_client_id = settings.MICROSOFT_CLIENT_ID
        self._orig_client_secret = settings.MICROSOFT_CLIENT_SECRET
        settings.MICROSOFT_CLIENT_ID = "test_client_id"
        settings.MICROSOFT_CLIENT_SECRET = "test_client_secret"

    def tearDown(self):
        settings.MICROSOFT_CLIENT_ID = self._orig_client_id
        settings.MICROSOFT_CLIENT_SECRET = self._orig_client_secret
        self.db.close()

    # 1. Test state generation saves to DB
    def test_01_initiate_oauth_creates_db_record(self):
        response = self.client.get("/outlook/connect/initiate")
        self.assertEqual(response.status_code, 200)
        state = response.json()["state"]
        
        db_record = self.db.query(OutlookOAuthState).filter_by(state=state).first()
        self.assertIsNotNone(db_record)
        self.assertEqual(db_record.user_id, 1)  # DEFAULT_ADMIN_USER_ID
        self.assertIsNone(db_record.consumed_at)

    # 2. Test expiration time is set correctly
    def test_02_initiate_oauth_sets_correct_expiration(self):
        now = utc_now()
        response = self.client.get("/outlook/connect/initiate")
        state = response.json()["state"]
        
        db_record = self.db.query(OutlookOAuthState).filter_by(state=state).first()
        # Should be roughly 10 minutes from now
        time_diff = db_record.expires_at - now
        self.assertTrue(timedelta(minutes=9, seconds=50) <= time_diff <= timedelta(minutes=10, seconds=10))

    # 3. Test callback consumes state successfully
    @patch('app.routes.outlook.httpx.post')
    @patch('app.routes.outlook.OutlookTokenService.save_token')
    def test_03_callback_valid_state_success(self, mock_save, mock_post):
        mock_response = MagicMock()
        mock_response.raise_for_status.return_value = None
        mock_response.json.return_value = {"access_token": "token"}
        mock_post.return_value = mock_response

        # Initiate
        init_resp = self.client.get("/outlook/connect/initiate")
        state = init_resp.json()["state"]

        # Callback
        cb_resp = self.client.get(f"/outlook/connect/callback?code=testcode&state={state}", follow_redirects=False)
        self.assertEqual(cb_resp.status_code, 307) # Redirect

    # 4. Test callback sets consumed_at
    @patch('app.routes.outlook.httpx.post')
    @patch('app.routes.outlook.OutlookTokenService.save_token')
    def test_04_callback_sets_consumed_at(self, mock_save, mock_post):
        mock_response = MagicMock()
        mock_response.raise_for_status.return_value = None
        mock_response.json.return_value = {"access_token": "token"}
        mock_post.return_value = mock_response

        init_resp = self.client.get("/outlook/connect/initiate")
        state = init_resp.json()["state"]

        self.client.get(f"/outlook/connect/callback?code=testcode&state={state}", follow_redirects=False)

        db_record = self.db.query(OutlookOAuthState).filter_by(state=state).first()
        self.assertIsNotNone(db_record.consumed_at)

    # 5. Test callback fails if state does not exist
    def test_05_callback_missing_state_fails(self):
        cb_resp = self.client.get(f"/outlook/connect/callback?code=testcode&state=nonexistent")
        self.assertEqual(cb_resp.status_code, 400)
        self.assertIn("State không hợp lệ", cb_resp.json()["detail"])

    # 6. Test callback fails if state is expired
    def test_06_callback_expired_state_fails(self):
        state = "expired_state"
        expired_record = OutlookOAuthState(
            state=state,
            user_id=1,
            expires_at=utc_now() - timedelta(minutes=1)
        )
        self.db.add(expired_record)
        self.db.commit()

        cb_resp = self.client.get(f"/outlook/connect/callback?code=testcode&state={state}")
        self.assertEqual(cb_resp.status_code, 400)

    # 7. Test callback fails if state already consumed
    def test_07_callback_already_consumed_state_fails(self):
        state = "consumed_state"
        consumed_record = OutlookOAuthState(
            state=state,
            user_id=1,
            expires_at=utc_now() + timedelta(minutes=10),
            consumed_at=utc_now()
        )
        self.db.add(consumed_record)
        self.db.commit()

        cb_resp = self.client.get(f"/outlook/connect/callback?code=testcode&state={state}")
        self.assertEqual(cb_resp.status_code, 400)

    # 8. Test cleanup removes expired states
    def test_08_initiate_cleans_expired_states(self):
        state = "expired_state_2"
        expired_record = OutlookOAuthState(
            state=state,
            user_id=1,
            expires_at=utc_now() - timedelta(minutes=1)
        )
        self.db.add(expired_record)
        self.db.commit()

        self.client.get("/outlook/connect/initiate")

        db_record = self.db.query(OutlookOAuthState).filter_by(state=state).first()
        self.assertIsNone(db_record)

    # 9. Test cleanup keeps valid states
    def test_09_initiate_keeps_valid_states(self):
        state = "valid_state_2"
        valid_record = OutlookOAuthState(
            state=state,
            user_id=1,
            expires_at=utc_now() + timedelta(minutes=10)
        )
        self.db.add(valid_record)
        self.db.commit()

        self.client.get("/outlook/connect/initiate")

        db_record = self.db.query(OutlookOAuthState).filter_by(state=state).first()
        self.assertIsNotNone(db_record)

    # 10. Test initiate generates unique states
    def test_10_initiate_generates_unique_states(self):
        resp1 = self.client.get("/outlook/connect/initiate")
        resp2 = self.client.get("/outlook/connect/initiate")
        self.assertNotEqual(resp1.json()["state"], resp2.json()["state"])

    # 11. Test callback error query parameter
    def test_11_callback_handles_microsoft_error(self):
        cb_resp = self.client.get(f"/outlook/connect/callback?error=access_denied&error_description=User denied", follow_redirects=False)
        self.assertEqual(cb_resp.status_code, 307)
        self.assertIn("error=User%20denied", cb_resp.headers["location"])

    @patch('app.routes.outlook.httpx.post')
    @patch('app.routes.outlook.OutlookTokenService.save_token')
    def test_12_callback_uses_hashrouter_url_when_desktop_mode_enabled(self, mock_save, mock_post):
        mock_response = MagicMock()
        mock_response.raise_for_status.return_value = None
        mock_response.json.return_value = {"access_token": "token"}
        mock_post.return_value = mock_response

        with patch.dict("os.environ", {"EDUMANAGER_DESKTOP_FIRST_RUN": "true"}):
            init_resp = self.client.get("/outlook/connect/initiate")
            state = init_resp.json()["state"]
            cb_resp = self.client.get(
                f"/outlook/connect/callback?code=testcode&state={state}",
                follow_redirects=False,
            )
            self.assertEqual(cb_resp.status_code, 307)
            self.assertTrue(cb_resp.headers["location"].endswith("/#/outlook?connected=true"))

            err_resp = self.client.get(
                "/outlook/connect/callback?error=access_denied&error_description=Cancelled",
                follow_redirects=False,
            )
            self.assertEqual(err_resp.status_code, 307)
            self.assertTrue(err_resp.headers["location"].endswith("/#/outlook?error=Cancelled"))

if __name__ == '__main__':
    unittest.main()
