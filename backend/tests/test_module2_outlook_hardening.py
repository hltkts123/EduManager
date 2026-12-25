"""Regression tests for Module 2 Phase 2B: Outlook Sync Hardening, OAuth PKCE & RBAC."""

from __future__ import annotations

import asyncio
from datetime import date, time, timedelta
import json
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

import httpx

from app.config import settings
from app.middleware.auth import get_password_hash
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.user import User
from app.services.outlook_graph import (
    OutlookGraphService,
    _parse_retry_after,
    _quote_graph_id,
    format_cancel_subject,
)
from app.services.outlook_token import OutlookTokenService
from app.tasks.outlook_sync import _update_lesson_sync_status, sync_lesson_to_outlook
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def _make_http_error(status_code: int, message: str = "Graph error") -> httpx.HTTPStatusError:
    req = httpx.Request("PATCH", "https://graph.microsoft.com/v1.0/me/events/evt")
    resp = httpx.Response(status_code, json={"error": {"message": message}}, request=req)
    return httpx.HTTPStatusError(message, request=req, response=resp)


def _seed_outlook_entities(db_session):
    tag = uuid.uuid4().hex[:6]
    subj = Subject(name=f"M2B Subj {tag}", status="active")
    tch = Teacher(code=f"GV_M2B_{tag}", full_name=f"GV M2B {tag}", status="active")
    cls = Class_(code=f"LH_M2B_{tag}", name=f"Lớp M2B {tag}", fee_type="monthly", default_fee=500000, status="active")
    deleted_cls = Class_(
        code=f"LH_M2BD_{tag}",
        name=f"Lớp Đã Xóa {tag}",
        fee_type="monthly",
        default_fee=500000,
        status="active",
        deleted_at=utc_now(),
    )
    db_session.add_all([subj, tch, cls, deleted_cls])
    db_session.commit()
    return {"subj": subj, "tch": tch, "cls": cls, "deleted_cls": deleted_cls, "tag": tag}


def test_graph_url_encoding_retry_after_and_cancel_subject():
    """URL-encode special Graph IDs, safely parse HTTP-date Retry-After, and avoid None in subject."""
    raw_id = "AAMkAGI2/TG93+Abc=123?foo#bar"
    quoted = _quote_graph_id(raw_id)
    assert "/" not in quoted
    assert "+" not in quoted
    assert "?" not in quoted
    assert "#" not in quoted

    assert _parse_retry_after("5", 1.0) == 5.0
    assert _parse_retry_after("999", 1.0) == 30.0
    assert _parse_retry_after("0", 1.0) == 0.5
    # RFC 7231 HTTP-date in the past clamps cleanly instead of raising ValueError
    assert _parse_retry_after("Wed, 21 Oct 2015 07:28:00 GMT", 2.0) == 0.5
    assert _parse_retry_after("not-a-date", 2.5) == 2.5

    subj = format_cancel_subject(class_code=None, class_name="Lớp 9A", subject_name=None, teacher_name="Cô Lan")
    assert "None" not in subj
    assert "Lớp 9A" in subj
    assert "Cô Lan" in subj


def test_update_404_recreates_once_inline_without_recursion(db_session):
    """P0-1 fix: 404 on update clears outlook_event_id and recreates inline exactly once."""
    fx = _seed_outlook_entities(db_session)
    OutlookTokenService.save_token(
        user_id=1,
        token_response={"access_token": "tok_404", "refresh_token": "ref_404", "expires_in": 3600},
        microsoft_email="admin@edu.vn",
        microsoft_account_id="oid_404",
        db=db_session,
    )
    OutlookTokenService.update_calendar(1, "cal/special+id=", "Main", db_session)

    lesson = Lesson(
        class_id=fx["cls"].id,
        subject_id=fx["subj"].id,
        teacher_id=fx["tch"].id,
        date=date(2026, 11, 10),
        start_time=time(8, 0),
        end_time=time(9, 30),
        status="scheduled",
        outlook_event_id="stale_evt_404",
        outlook_sync_status="synced",
    )
    db_session.add(lesson)
    db_session.commit()

    try:
        # Sentinel check: passing event_id=None MUST clear outlook_event_id
        _update_lesson_sync_status(lesson.id, db_session, "synced", event_id=None)
        db_session.refresh(lesson)
        assert lesson.outlook_event_id is None

        # Restore stale event_id and trigger update with Graph 404 -> inline recreate once
        lesson.outlook_event_id = "stale_evt_404"
        db_session.commit()

        with patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_upd, \
             patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create:
            mock_upd.side_effect = _make_http_error(404, "Event not found")
            mock_create.return_value = "recreated_evt_999"

            asyncio.run(sync_lesson_to_outlook(lesson.id, "update", 1))

            mock_upd.assert_called_once()
            mock_create.assert_called_once()

        db_session.expire_all()
        refreshed = db_session.get(Lesson, lesson.id)
        assert refreshed.outlook_event_id == "recreated_evt_999"
        assert refreshed.outlook_sync_status == "synced"

        # If recreate ALSO fails, it marks failed cleanly with event_id=None and never loops
        with patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_upd2, \
             patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create2:
            mock_upd2.side_effect = _make_http_error(404, "Deleted again")
            mock_create2.side_effect = _make_http_error(500, "Upstream down")

            asyncio.run(sync_lesson_to_outlook(lesson.id, "update", 1))
            mock_upd2.assert_called_once()
            mock_create2.assert_called_once()

        db_session.expire_all()
        refreshed2 = db_session.get(Lesson, lesson.id)
        assert refreshed2.outlook_event_id is None
        assert refreshed2.outlook_sync_status == "failed"
    finally:
        OutlookTokenService.revoke(1, db_session)


def test_sync_atomic_lock_401_retry_and_staff_fallback(db_session):
    """Concurrent syncing claim prevents duplicate writes; 401 refreshes once; staff triggers admin sync."""
    fx = _seed_outlook_entities(db_session)
    staff_user = User(
        username=f"m2b_staff_{fx['tag']}",
        email=f"m2b_staff_{fx['tag']}@test.com",
        full_name="M2B Staff",
        role="staff",
        is_active=True,
        password_hash=get_password_hash("Password123!"),
    )
    db_session.add(staff_user)
    db_session.commit()

    OutlookTokenService.save_token(
        user_id=1,
        token_response={"access_token": "expired_tok", "refresh_token": "valid_ref", "expires_in": 3600},
        microsoft_email="center_admin@edu.vn",
        microsoft_account_id="oid_center",
        db=db_session,
    )
    OutlookTokenService.update_calendar(1, "cal_center", "Lịch Trung Tâm", db_session)

    lesson = Lesson(
        class_id=fx["cls"].id,
        subject_id=fx["subj"].id,
        teacher_id=fx["tch"].id,
        date=date(2026, 11, 12),
        start_time=time(14, 0),
        end_time=time(15, 30),
        status="scheduled",
        outlook_sync_status="syncing",
        outlook_last_sync=utc_now(),
    )
    db_session.add(lesson)
    db_session.commit()

    try:
        # 1. Fresh 'syncing' lock skips concurrent sync (0 Graph calls)
        with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_create:
            asyncio.run(sync_lesson_to_outlook(lesson.id, "create", staff_user.id))
            mock_create.assert_not_called()

        # 2. Stale 'syncing' (>5m) can be reclaimed, uses admin token for staff user, and retries once on 401
        lesson.outlook_last_sync = utc_now() - timedelta(minutes=10)
        db_session.commit()

        call_tokens: list[str] = []

        async def _flaky_create(*, access_token, **kwargs):
            call_tokens.append(access_token)
            if len(call_tokens) == 1:
                raise _make_http_error(401, "InvalidAuthenticationToken")
            return "evt_after_401_retry"

        with patch("app.services.outlook_graph.OutlookGraphService.create_event", side_effect=_flaky_create), \
             patch("app.services.outlook_token.OutlookTokenService._refresh_token_async", new_callable=AsyncMock) as mock_refresh:
            async def _do_refresh(record, db):
                return OutlookTokenService._apply_refreshed_token(
                    record,
                    db,
                    {"access_token": "fresh_tok_after_401", "refresh_token": "valid_ref_2", "expires_in": 3600},
                )
            mock_refresh.side_effect = _do_refresh

            asyncio.run(sync_lesson_to_outlook(lesson.id, "create", staff_user.id))

        assert call_tokens == ["expired_tok", "fresh_tok_after_401"]
        db_session.expire_all()
        updated_l = db_session.get(Lesson, lesson.id)
        assert updated_l.outlook_event_id == "evt_after_401_retry"
        assert updated_l.outlook_sync_status == "synced"
    finally:
        OutlookTokenService.revoke(1, db_session)


def test_outlook_rbac_split_pkce_desktop_callback_and_sync_safety(client, db_session):
    """Verify VIEW_OUTLOOK vs MANAGE_OUTLOOK, PKCE desktop HTML callback, range cap, cancelled & deleted retry."""
    fx = _seed_outlook_entities(db_session)
    viewer = User(
        username=f"m2b_viewer_{fx['tag']}",
        email=f"m2b_viewer_{fx['tag']}@test.com",
        full_name="M2B Outlook Viewer",
        role="staff",
        is_active=True,
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_OUTLOOK"]),
        password_hash=get_password_hash("Password123!"),
    )
    db_session.add(viewer)
    db_session.commit()

    admin_h = get_auth_headers("admin")
    viewer_h = get_auth_headers(viewer.username)

    orig_cid = settings.MICROSOFT_CLIENT_ID
    orig_sec = settings.MICROSOFT_CLIENT_SECRET
    try:
        settings.MICROSOFT_CLIENT_ID = "pkce_client"
        settings.MICROSOFT_CLIENT_SECRET = "pkce_secret"

        # 1. VIEW_OUTLOOK user can read /outlook/status (200), blocked on mutating endpoints (403)
        assert client.get("/outlook/status", headers=viewer_h).status_code == 200
        assert client.get("/outlook/connect/initiate", headers=viewer_h).status_code == 403
        assert client.post("/outlook/sync", headers=viewer_h).status_code == 403
        assert client.post("/outlook/connect/disconnect", headers=viewer_h).status_code == 403
        assert client.post("/outlook/retry-failed", headers=viewer_h).status_code == 403
        assert client.post("/outlook/calendar/select?calendar_id=c1&calendar_name=Main", headers=viewer_h).status_code == 403

        # 2. PKCE + desktop callback HTML + atomic state replay rejection
        init_res = client.get("/outlook/connect/initiate?client_mode=desktop", headers=admin_h)
        assert init_res.status_code == 200
        init_body = init_res.json()
        assert "code_challenge=" in init_body["authorization_url"]
        assert "code_challenge_method=S256" in init_body["authorization_url"]
        state = init_body["state"]

        mock_tok_resp = MagicMock()
        mock_tok_resp.status_code = 200
        mock_tok_resp.json.return_value = {
            "access_token": "pkce_access",
            "refresh_token": "pkce_refresh",
            "expires_in": 3600,
        }
        mock_me_resp = MagicMock()
        mock_me_resp.status_code = 200
        mock_me_resp.json.return_value = {"id": "oid_pkce", "mail": "pkce@edu.vn"}

        with patch("httpx.post", return_value=mock_tok_resp) as mock_post, \
             patch("httpx.get", return_value=mock_me_resp):
            cb_res = client.get(f"/outlook/connect/callback?code=authcode123&state={state}")
            assert cb_res.status_code == 200
            assert "text/html" in cb_res.headers["content-type"]
            assert "EduManager Desktop" in cb_res.text
            # Verify PKCE code_verifier was sent in token exchange
            sent_data = mock_post.call_args.kwargs["data"]
            assert "code_verifier" in sent_data and len(sent_data["code_verifier"]) > 20

            # Replaying the exact same state MUST fail with 400
            replay_res = client.get(f"/outlook/connect/callback?code=authcode123&state={state}")
            assert replay_res.status_code == 400

        # 3. Calendar select rejects blank input
        assert client.post("/outlook/calendar/select?calendar_id=   &calendar_name=Main", headers=admin_h).status_code == 400
        assert client.post("/outlook/calendar/select?calendar_id=cal_pkce&calendar_name=Lịch+Chính", headers=admin_h).status_code == 200

        # 4. Sync range validation (>366 days or inverted range -> 400)
        assert client.post("/outlook/sync?start_date=2026-12-31&end_date=2026-01-01", headers=admin_h).status_code == 400
        assert client.post("/outlook/sync?start_date=2026-01-01&end_date=2028-01-01", headers=admin_h).status_code == 400

        # 5. Manual sync skips unsynced cancelled lessons, cancels synced cancelled lessons, ignores deleted classes
        l_cancelled_unsynced = Lesson(
            class_id=fx["cls"].id, date=date(2027, 2, 10), start_time=time(8, 0), end_time=time(9, 0),
            status="cancelled", outlook_event_id=None,
        )
        l_cancelled_synced = Lesson(
            class_id=fx["cls"].id, date=date(2027, 2, 11), start_time=time(8, 0), end_time=time(9, 0),
            status="cancelled", outlook_event_id="evt_to_cancel", outlook_sync_status="synced",
        )
        l_deleted_cls = Lesson(
            class_id=fx["deleted_cls"].id, date=date(2027, 2, 12), start_time=time(8, 0), end_time=time(9, 0),
            status="scheduled",
        )
        db_session.add_all([l_cancelled_unsynced, l_cancelled_synced, l_deleted_cls])
        db_session.commit()

        with patch("app.services.outlook_graph.OutlookGraphService.create_event", new_callable=AsyncMock) as mock_c, \
             patch("app.services.outlook_graph.OutlookGraphService.cancel_event", new_callable=AsyncMock) as mock_x:
            mock_x.return_value = True
            sync_res = client.post("/outlook/sync?start_date=2027-02-01&end_date=2027-02-28", headers=admin_h)
            assert sync_res.status_code == 200, sync_res.text
            sdata = sync_res.json()
            assert sdata["skipped_count"] >= 1
            mock_c.assert_not_called()
            mock_x.assert_called_once()

        # 6. /outlook/status returns real last_synced_at
        status_res = client.get("/outlook/status", headers=admin_h)
        assert status_res.status_code == 200
        assert status_res.json()["last_synced_at"] is not None

        # 7. /outlook/retry-failed retries cancelled with 'cancel' and soft-deleted with 'delete'
        l_failed_cancel = Lesson(
            class_id=fx["cls"].id, date=date(2027, 3, 1), start_time=time(8, 0), end_time=time(9, 0),
            status="cancelled", outlook_event_id="evt_fc", outlook_sync_status="failed",
        )
        l_failed_del = Lesson(
            class_id=fx["cls"].id, date=date(2027, 3, 2), start_time=time(8, 0), end_time=time(9, 0),
            status="scheduled", deleted_at=utc_now(), outlook_event_id="evt_fd", outlook_sync_status="failed",
        )
        db_session.add_all([l_failed_cancel, l_failed_del])
        db_session.commit()

        with patch("app.services.outlook_graph.OutlookGraphService.cancel_event", new_callable=AsyncMock) as mock_retry_c, \
             patch("app.services.outlook_graph.OutlookGraphService.delete_event", new_callable=AsyncMock) as mock_retry_d, \
             patch("app.services.outlook_graph.OutlookGraphService.update_event", new_callable=AsyncMock) as mock_retry_u:
            mock_retry_c.return_value = True
            mock_retry_d.return_value = True
            retry_res = client.post("/outlook/retry-failed", headers=admin_h)
            assert retry_res.status_code == 200, retry_res.text
            assert retry_res.json()["retried"] >= 2
            mock_retry_c.assert_called_once()
            mock_retry_d.assert_called_once()
            mock_retry_u.assert_not_called()

        db_session.expire_all()
        assert db_session.get(Lesson, l_failed_cancel.id).outlook_sync_status == "cancelled"
        assert db_session.get(Lesson, l_failed_del.id).outlook_sync_status == "deleted"
        assert db_session.get(Lesson, l_failed_del.id).outlook_event_id is None
    finally:
        settings.MICROSOFT_CLIENT_ID = orig_cid
        settings.MICROSOFT_CLIENT_SECRET = orig_sec
        OutlookTokenService.revoke(1, db_session)
