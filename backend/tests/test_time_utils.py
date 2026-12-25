from datetime import datetime, timezone

from app.utils.time import utc_now


def test_utc_now_returns_naive_utc_datetime_for_database_compatibility():
    before = datetime.now(timezone.utc).replace(tzinfo=None)
    value = utc_now()
    after = datetime.now(timezone.utc).replace(tzinfo=None)

    assert value.tzinfo is None
    assert before <= value <= after


def test_demo_mode_defaults_to_opt_in(monkeypatch):
    from app.config import Settings

    monkeypatch.delenv("DEMO_MODE", raising=False)
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-that-is-long-enough-123456")

    assert Settings().DEMO_MODE is False
