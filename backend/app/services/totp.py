"""Small dependency-free TOTP implementation for optional account 2FA."""

import base64
import binascii
import hashlib
import hmac
import secrets
import time


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _counter_bytes(counter: int) -> bytes:
    return counter.to_bytes(8, "big")


def make_code(secret: str, timestamp: int | None = None) -> str:
    padded = secret.upper() + "=" * ((8 - len(secret) % 8) % 8)
    key = base64.b32decode(padded)
    counter = int((timestamp or int(time.time())) // 30)
    digest = hmac.new(key, _counter_bytes(counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = int.from_bytes(digest[offset:offset + 4], "big") & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def verify_code_with_step(secret: str | None, code: str | None, timestamp: int | None = None) -> int | None:
    """Return the matched 30-second TOTP counter step if valid, otherwise None."""
    if not secret or not code or not code.isdigit() or len(code) != 6:
        return None
    now = timestamp or int(time.time())
    try:
        for offset in (-30, 0, 30):
            candidate_ts = now + offset
            if hmac.compare_digest(make_code(secret, candidate_ts), code):
                return int(candidate_ts // 30)
        return None
    except (ValueError, TypeError, binascii.Error):
        return None


def verify_code(secret: str | None, code: str | None, timestamp: int | None = None) -> bool:
    return verify_code_with_step(secret, code, timestamp=timestamp) is not None
