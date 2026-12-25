"""One-time recovery codes for account two-factor authentication."""

import json
import secrets

import bcrypt


RECOVERY_CODE_COUNT = 8


def generate_recovery_codes(count: int = RECOVERY_CODE_COUNT) -> list[str]:
    return [f"{secrets.token_hex(4).upper()[:4]}-{secrets.token_hex(4).upper()[:4]}" for _ in range(count)]


def hash_recovery_codes(codes: list[str]) -> str:
    hashes = [bcrypt.hashpw(code.encode("utf-8"), bcrypt.gensalt()).decode("utf-8") for code in codes]
    return json.dumps(hashes)


def consume_recovery_code(stored: str | None, candidate: str | None) -> tuple[bool, str | None]:
    if not stored or not candidate:
        return False, stored
    try:
        hashes = json.loads(stored)
    except (TypeError, ValueError):
        return False, stored
    if not isinstance(hashes, list):
        return False, stored
    normalized = candidate.strip().upper()
    for index, encoded_hash in enumerate(hashes):
        if not isinstance(encoded_hash, str):
            continue
        try:
            matches = bcrypt.checkpw(normalized.encode("utf-8"), encoded_hash.encode("utf-8"))
        except (ValueError, TypeError):
            matches = False
        if matches:
            hashes.pop(index)
            return True, json.dumps(hashes)
    return False, stored
