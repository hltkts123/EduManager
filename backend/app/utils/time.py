"""Time helpers shared by application code.

The database currently stores naive UTC datetimes.  Keep that contract while
avoiding the deprecated ``datetime.utcnow()`` API on newer Python versions.
"""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
except ZoneInfoNotFoundError:
    VN_TZ = timezone(timedelta(hours=7))


def utc_now() -> datetime:
    """Return the current UTC time as a naive datetime for the database."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def vn_now() -> datetime:
    """Return the current Asia/Ho_Chi_Minh business time as a naive datetime."""
    return datetime.now(VN_TZ).replace(tzinfo=None)


def vn_today() -> date:
    """Return the current calendar date in Asia/Ho_Chi_Minh."""
    return vn_now().date()


def to_utc_timestamp(dt: datetime) -> float:
    """Chuyển đổi datetime (naive UTC hoặc aware) sang số giây UTC epoch chuẩn."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def utc_to_vn(dt: datetime) -> datetime:
    """Convert a naive UTC (or timezone-aware) datetime to Asia/Ho_Chi_Minh local time."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(VN_TZ)
