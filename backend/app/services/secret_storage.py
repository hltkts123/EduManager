"""Helpers for protecting application secrets stored in the database.

Secrets written by newer versions are prefixed so that legacy plaintext values
can still be read safely during a rolling upgrade.  Callers should migrate a
legacy value the next time it is successfully used.
"""

from .encryption import decrypt, encrypt


ENCRYPTED_PREFIX = "enc:v1:"


class SecretDecryptionError(ValueError):
    """Raised when an encrypted secret cannot be decrypted with the current key."""


def protect_secret(value: str | None) -> str | None:
    if not value:
        return value
    if value.startswith(ENCRYPTED_PREFIX):
        return value
    return ENCRYPTED_PREFIX + encrypt(value)


def reveal_secret(value: str | None) -> str | None:
    if not value:
        return value
    if value.startswith(ENCRYPTED_PREFIX):
        encrypted_value = value[len(ENCRYPTED_PREFIX):]
        try:
            return decrypt(encrypted_value)
        except ValueError as exc:
            raise SecretDecryptionError("Không thể giải mã bí mật đã được bảo vệ.") from exc
    try:
        return decrypt(value)
    except ValueError:
        # A legacy plaintext secret is still valid during migration.
        return value


def is_protected(value: str | None) -> bool:
    return bool(value and value.startswith(ENCRYPTED_PREFIX))
