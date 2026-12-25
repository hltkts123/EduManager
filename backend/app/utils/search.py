"""Helpers for safe SQL LIKE/ILIKE and accent-insensitive Vietnamese search."""

import unicodedata
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session


def escape_like(term: str) -> str:
    """Escape SQL LIKE wildcard characters (%, _, \\) for use with escape='\\\\'."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def normalize_vn(value: Optional[str]) -> str:
    """Normalize Vietnamese text to lowercase ASCII without diacritics (đ/Đ -> d)."""
    if value is None:
        return ""
    text = str(value).replace("đ", "d").replace("Đ", "d")
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return stripped.lower()


def vn_ilike(column, raw_term: str, db: Session):
    """Build a case- and accent-insensitive LIKE predicate on SQLite, with ILIKE fallback."""
    cleaned = raw_term.strip()
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "sqlite":
        pattern = f"%{escape_like(normalize_vn(cleaned))}%"
        return func.vn_norm(column).like(pattern, escape="\\")
    pattern = f"%{escape_like(cleaned)}%"
    return column.ilike(pattern, escape="\\")


def parse_csv_values(raw: Optional[str]) -> list[str]:
    """Parse a comma-separated query parameter into deduplicated non-empty strings."""
    if not raw:
        return []
    result: list[str] = []
    seen: set[str] = set()
    for part in str(raw).split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result


def parse_csv_ints(raw: Optional[str]) -> list[int]:
    """Parse a comma-separated query parameter into deduplicated integers (ignoring non-numeric tokens)."""
    result: list[int] = []
    seen: set[int] = set()
    for token in parse_csv_values(raw):
        try:
            value = int(token)
        except ValueError:
            continue
        if value not in seen:
            seen.add(value)
            result.append(value)
    return result
