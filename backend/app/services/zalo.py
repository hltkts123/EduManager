"""Provider-neutral Zalo OA/ZBS template message adapter.

The adapter deliberately stays disabled until an operator supplies the
approved template and the exact endpoint contract for the selected Zalo
product. This keeps local tests and desktop installs from ever sending a
real message by accident.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx

from ..config import settings


class ZaloProviderError(RuntimeError):
    """A safe, user-facing provider error without exposing secrets."""


class ZaloProviderNotConfigured(ZaloProviderError):
    pass


@dataclass(frozen=True)
class ZaloSendResult:
    provider_message_id: str | None
    status: str
    raw_status: str | None = None


def zalo_status() -> dict[str, Any]:
    enabled = bool(settings.ZALO_ENABLED)
    has_credentials = bool(settings.ZALO_ACCESS_TOKEN and settings.ZALO_API_BASE_URL)
    has_template = bool(settings.ZALO_TEMPLATE_ID)
    configured = enabled and has_credentials and has_template
    return {
        "enabled": enabled,
        "configured": configured,
        "has_credentials": has_credentials,
        "has_template": has_template,
        "message": (
            "Zalo đã sẵn sàng ở chế độ gửi thật."
            if configured
            else "Zalo đang ở chế độ xem trước; cần bật ZALO_ENABLED, credential và template đã được duyệt."
        ),
    }


def send_template_message(
    *,
    phone: str | None,
    zalo_uid: str | None,
    template_data: dict[str, Any],
) -> ZaloSendResult:
    """Send one provider-neutral template request.

    The endpoint/payload is intentionally configured by deployment rather
    than guessed in code because Zalo exposes separate OA and ZBS products.
    The backend never logs the token or complete recipient payload.
    """
    status = zalo_status()
    if not status["configured"]:
        raise ZaloProviderNotConfigured(status["message"])

    recipient = {"phone": phone} if phone else {"user_id": zalo_uid}
    if not phone and not zalo_uid:
        raise ZaloProviderError("Phụ huynh chưa có số điện thoại hoặc Zalo UID hợp lệ.")

    # ZALO_API_BASE_URL is expected to include the endpoint documented for
    # the selected official Zalo product. Keeping the request contract here
    # makes the provider replaceable and keeps credentials server-side.
    payload = {
        "template_id": settings.ZALO_TEMPLATE_ID,
        **recipient,
        "template_data": template_data,
    }
    try:
        response = httpx.post(
            settings.ZALO_API_BASE_URL.rstrip("/"),
            json=payload,
            headers={
                "Authorization": f"Bearer {settings.ZALO_ACCESS_TOKEN}",
                "Content-Type": "application/json",
            },
            timeout=settings.ZALO_REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        body = response.json() if response.content else {}
    except httpx.TimeoutException as exc:
        raise ZaloProviderError("Zalo không phản hồi trong thời gian cho phép.") from exc
    except httpx.HTTPStatusError as exc:
        raise ZaloProviderError(f"Zalo từ chối yêu cầu (HTTP {exc.response.status_code}).") from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise ZaloProviderError("Không thể kết nối tới Zalo.") from exc

    if not isinstance(body, dict):
        raise ZaloProviderError("Zalo trả về dữ liệu không hợp lệ.")
    error_code = body.get("error") or body.get("error_code")
    if error_code not in (None, 0, "0", ""):
        raise ZaloProviderError("Zalo trả về lỗi khi gửi tin nhắn.")
    nested_data = body.get("data") if isinstance(body.get("data"), dict) else {}
    provider_message_id = body.get("message_id") or body.get("msg_id") or nested_data.get("message_id")
    return ZaloSendResult(
        provider_message_id=str(provider_message_id) if provider_message_id else None,
        status="sent",
        raw_status=str(body.get("message", "")) or None,
    )
