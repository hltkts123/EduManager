"""
OutlookGraphService — Gọi Microsoft Graph API để CRUD calendar events.

Hỗ trợ:
- Tạo / cập nhật / hủy / xóa event.
- Retry: 429 (rate limit), 5xx (server error), 401 (auto-refresh).
- Timezone: Asia/Ho_Chi_Minh.
- Individual events (không dùng Outlook recurring series).

Không bao giờ log access_token.
"""
import asyncio
from datetime import datetime, date, time, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import escape
import urllib.parse
import httpx
import logging
from typing import Any
from app.logger import get_logger

logger = get_logger("app.services.outlook_graph")

GRAPH_BASE = "https://graph.microsoft.com/v1.0"
TZ_HCM = "Asia/Ho_Chi_Minh"

# Retry config
MAX_RETRIES = 3
RETRY_BACKOFF = [1.0, 2.0, 4.0]  # seconds
MAX_RETRY_AFTER_SECONDS = 30.0


def _quote_graph_id(raw_id: str) -> str:
    """Percent-encode Graph resource IDs so special characters (+, /, =, ?, #) never break URL paths."""
    return urllib.parse.quote(str(raw_id), safe="")


def _parse_retry_after(header_value: str | None, default_seconds: float) -> float:
    """Parse Retry-After header supporting numeric seconds or RFC 7231 HTTP-date."""
    if not header_value:
        return default_seconds
    raw = header_value.strip()
    try:
        seconds = float(raw)
    except ValueError:
        try:
            dt = parsedate_to_datetime(raw)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            seconds = (dt - datetime.now(timezone.utc)).total_seconds()
        except Exception:
            return default_seconds
    return max(0.5, min(seconds, MAX_RETRY_AFTER_SECONDS))


def format_cancel_subject(
    class_code: str | None = None,
    class_name: str | None = None,
    subject_name: str | None = None,
    teacher_name: str | None = None,
) -> str:
    """Build a clean event title for cancelled lessons without 'None' placeholders."""
    prefix = f"[{class_code}] " if class_code else ""
    parts = [p for p in (subject_name or class_name, teacher_name) if p]
    return f"{prefix}{' - '.join(parts)}".strip() or "Buổi học"


def _combine_datetime(d: date, t: time) -> str:
    """Kết hợp date và time thành ISO 8601 string (không tz suffix — Graph API nhận timeZone riêng)."""
    dt = datetime.combine(d, t)
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def _build_event_body(
    lesson_date: date,
    start_time: time,
    end_time: time,
    class_name: str,
    class_code: str | None,
    teacher_name: str | None,
    subject_name: str | None,
    location: str | None,
    mode: str | None,
    online_link: str | None,
    notes: str | None,
    lesson_id: int,
) -> dict:
    """Xây dựng event body cho Graph API."""
    # Tiêu đề sự kiện
    prefix = f"[{class_code}] " if class_code else ""
    subj_part = f"{subject_name} - " if subject_name else ""
    teacher_part = teacher_name or "Chưa phân công"
    time_part = f"{start_time.strftime('%H:%M')}-{end_time.strftime('%H:%M')}"

    subject_line = f"{prefix}{subj_part}{teacher_part} | {time_part}"

    # Body HTML
    location_str = location or ""
    if mode == "online" and online_link:
        location_str = f"Online: {online_link}"
    elif mode == "online":
        location_str = "Online"

    safe_class_name = escape(class_name or "", quote=True)
    safe_subject_name = escape(subject_name or "-", quote=True)
    safe_teacher_part = escape(teacher_part or "", quote=True)
    safe_location = escape(location_str or "-", quote=True)
    safe_notes = escape(notes, quote=True) if notes else ""

    html_body = f"""
<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">
  <tr><td style="padding:4px 8px;font-weight:bold">Lớp học:</td><td>{safe_class_name}</td></tr>
  <tr><td style="padding:4px 8px;font-weight:bold">Môn học:</td><td>{safe_subject_name}</td></tr>
  <tr><td style="padding:4px 8px;font-weight:bold">Giáo viên:</td><td>{safe_teacher_part}</td></tr>
  <tr><td style="padding:4px 8px;font-weight:bold">Địa điểm:</td><td>{safe_location}</td></tr>
  {f'<tr><td style="padding:4px 8px;font-weight:bold">Ghi chú:</td><td>{safe_notes}</td></tr>' if safe_notes else ''}
  <tr><td style="padding:4px 8px;font-size:11px;color:#888" colspan="2">EduManager Lesson ID: {lesson_id}</td></tr>
</table>
""".strip()

    body: dict = {
        "subject": subject_line,
        "body": {
            "contentType": "HTML",
            "content": html_body,
        },
        "start": {
            "dateTime": _combine_datetime(lesson_date, start_time),
            "timeZone": TZ_HCM,
        },
        "end": {
            "dateTime": _combine_datetime(lesson_date, end_time),
            "timeZone": TZ_HCM,
        },
        "categories": ["EduManager"],
    }

    if location_str:
        body["location"] = {"displayName": location_str}

    return body


async def _graph_request(
    method: str,
    url: str,
    access_token: str,
    json_body: dict | None = None,
    retries: int = MAX_RETRIES,
) -> dict | None:
    """
    Gọi Graph API với retry: 429 → Retry-After, 5xx → backoff, 401 → không retry (caller xử lý).
    """
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }

    for attempt in range(retries):
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                if method == "GET":
                    resp = await client.get(url, headers=headers)
                elif method == "POST":
                    resp = await client.post(url, headers=headers, json=json_body)
                elif method == "PATCH":
                    resp = await client.patch(url, headers=headers, json=json_body)
                elif method == "DELETE":
                    resp = await client.delete(url, headers=headers)
                else:
                    raise ValueError(f"Unsupported method: {method}")

                # 204 No Content (DELETE thành công)
                if resp.status_code == 204:
                    return {}

                if resp.status_code == 429:
                    default_wait = RETRY_BACKOFF[min(attempt, len(RETRY_BACKOFF) - 1)]
                    retry_after = _parse_retry_after(resp.headers.get("Retry-After"), default_wait)
                    logger.warning(f"[GraphAPI] 429 Rate Limited. Retry sau {retry_after:.1f}s (attempt {attempt+1})")
                    await asyncio.sleep(retry_after)
                    continue

                if resp.status_code >= 500:
                    wait = RETRY_BACKOFF[min(attempt, len(RETRY_BACKOFF) - 1)]
                    logger.warning(f"[GraphAPI] {resp.status_code} Server Error. Retry sau {wait}s (attempt {attempt+1})")
                    await asyncio.sleep(wait)
                    continue

                if resp.status_code == 401:
                    # Token hết hạn — caller phải xử lý refresh
                    raise httpx.HTTPStatusError(
                        "401 Unauthorized",
                        request=resp.request,
                        response=resp
                    )

                resp.raise_for_status()
                return resp.json() if resp.content else {}

        except httpx.HTTPStatusError:
            raise
        except httpx.TimeoutException:
            if attempt < retries - 1:
                await asyncio.sleep(RETRY_BACKOFF[min(attempt, len(RETRY_BACKOFF) - 1)])
                continue
            raise
        except Exception as e:
            logger.error(f"[GraphAPI] Lỗi không xác định: {e}", exc_info=True)
            raise

    return None


class OutlookGraphService:

    @staticmethod
    async def list_calendars(access_token: str) -> list[dict]:
        """Lấy danh sách calendars của user."""
        url = f"{GRAPH_BASE}/me/calendars?$select=id,name,isDefaultCalendar&$top=50"
        result = await _graph_request("GET", url, access_token)
        if not result:
            return []
        calendars = result.get("value", [])
        return [
            {
                "id": cal.get("id"),
                "name": cal.get("name"),
                "is_default": cal.get("isDefaultCalendar", False),
            }
            for cal in calendars
        ]

    @staticmethod
    async def get_user_info(access_token: str) -> dict:
        """Lấy thông tin user (email, displayName, id)."""
        url = f"{GRAPH_BASE}/me?$select=id,displayName,mail,userPrincipalName"
        result = await _graph_request("GET", url, access_token)
        return result or {}

    @staticmethod
    async def create_event(
        access_token: str,
        calendar_id: str,
        lesson_id: int,
        lesson_date: date,
        start_time: time,
        end_time: time,
        class_name: str,
        class_code: str | None = None,
        teacher_name: str | None = None,
        subject_name: str | None = None,
        location: str | None = None,
        mode: str | None = None,
        online_link: str | None = None,
        notes: str | None = None,
    ) -> str | None:
        """
        Tạo event mới trên Outlook Calendar.
        Trả về outlook_event_id nếu thành công, None nếu lỗi.
        """
        body = _build_event_body(
            lesson_date, start_time, end_time,
            class_name, class_code, teacher_name, subject_name,
            location, mode, online_link, notes, lesson_id
        )

        # Nếu chọn calendar cụ thể, dùng /me/calendars/{id}/events
        # Nếu không, dùng /me/events (default calendar)
        if calendar_id and calendar_id.lower() != "default":
            url = f"{GRAPH_BASE}/me/calendars/{_quote_graph_id(calendar_id)}/events"
        else:
            url = f"{GRAPH_BASE}/me/events"

        result = await _graph_request("POST", url, access_token, json_body=body)
        if result and "id" in result:
            event_id = result["id"]
            logger.info(f"[GraphAPI] Event tạo thành công: lesson_id={lesson_id}, event_id={event_id}")
            return event_id

        logger.error(f"[GraphAPI] Tạo event thất bại cho lesson_id={lesson_id}: {result}")
        return None

    @staticmethod
    async def update_event(
        access_token: str,
        event_id: str,
        lesson_id: int,
        lesson_date: date,
        start_time: time,
        end_time: time,
        class_name: str,
        class_code: str | None = None,
        teacher_name: str | None = None,
        subject_name: str | None = None,
        location: str | None = None,
        mode: str | None = None,
        online_link: str | None = None,
        notes: str | None = None,
    ) -> bool:
        """Cập nhật event đã tồn tại. Trả về True nếu thành công."""
        body = _build_event_body(
            lesson_date, start_time, end_time,
            class_name, class_code, teacher_name, subject_name,
            location, mode, online_link, notes, lesson_id
        )

        url = f"{GRAPH_BASE}/me/events/{_quote_graph_id(event_id)}"
        result = await _graph_request("PATCH", url, access_token, json_body=body)
        if result is not None:
            logger.info(f"[GraphAPI] Event cập nhật thành công: lesson_id={lesson_id}, event_id={event_id}")
            return True
        return False

    @staticmethod
    async def cancel_event(
        access_token: str,
        event_id: str,
        lesson_id: int,
        original_subject: str = "",
    ) -> bool:
        """
        Đánh dấu event là đã huỷ (PATCH subject, không xóa).
        Dùng khi lesson bị cancelled nhưng cần giữ record trong Outlook.
        """
        cancelled_subject = f"[Đã huỷ] {original_subject}".strip()
        body = {
            "subject": cancelled_subject,
            "showAs": "free",
        }
        url = f"{GRAPH_BASE}/me/events/{_quote_graph_id(event_id)}"
        result = await _graph_request("PATCH", url, access_token, json_body=body)
        if result is not None:
            logger.info(f"[GraphAPI] Event đánh dấu hủy: lesson_id={lesson_id}, event_id={event_id}")
            return True
        return False

    @staticmethod
    async def delete_event(
        access_token: str,
        event_id: str,
        lesson_id: int,
    ) -> bool:
        """Xóa event khỏi Outlook Calendar."""
        url = f"{GRAPH_BASE}/me/events/{_quote_graph_id(event_id)}"
        result = await _graph_request("DELETE", url, access_token)
        if result is not None:  # {} returned on 204
            logger.info(f"[GraphAPI] Event đã xóa: lesson_id={lesson_id}, event_id={event_id}")
            return True
        return False

    @staticmethod
    async def get_event(access_token: str, event_id: str) -> dict | None:
        """Kiểm tra event có tồn tại không."""
        url = f"{GRAPH_BASE}/me/events/{_quote_graph_id(event_id)}?$select=id,subject,start,end"
        try:
            return await _graph_request("GET", url, access_token)
        except httpx.HTTPStatusError as e:
            if e.response.status_code == 404:
                return None
            raise
