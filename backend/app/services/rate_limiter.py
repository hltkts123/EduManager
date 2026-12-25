"""Single-node and Redis-backed sliding-window rate limiting."""

from __future__ import annotations

import hashlib
import logging
import secrets
import time
from collections import defaultdict, deque
from threading import Lock


logger = logging.getLogger(__name__)


class SlidingWindowRateLimiter:
    """Process-local limiter used by desktop and single-instance deployments."""

    def __init__(self, *, max_keys: int = 10_000) -> None:
        self._events: dict[str, tuple[deque[float], float]] = {}
        self._max_keys = max(int(max_keys), 100)
        self._calls = 0
        self._lock = Lock()

    def _prune_expired_locked(self, now: float) -> None:
        expired_keys = [
            k
            for k, (ev, win) in self._events.items()
            if not ev or now - ev[-1] >= win
        ]
        for k in expired_keys:
            self._events.pop(k, None)
        if len(self._events) > self._max_keys:
            # Evict oldest-seen keys first to bound memory strictly.
            by_last_seen = sorted(
                self._events.items(),
                key=lambda item: item[1][0][-1] if item[1][0] else 0.0,
            )
            overflow = len(self._events) - self._max_keys
            for k, _ in by_last_seen[:overflow]:
                self._events.pop(k, None)

    def allow(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        now = time.monotonic()
        window = max(float(window_seconds), 1.0)
        max_events = max(int(limit), 1)
        with self._lock:
            self._calls += 1
            if self._calls % 256 == 0 or len(self._events) > self._max_keys:
                self._prune_expired_locked(now)
            entry = self._events.get(key)
            if entry is None:
                events: deque[float] = deque()
                self._events[key] = (events, window)
            else:
                events = entry[0]
                if entry[1] != window:
                    self._events[key] = (events, window)
            while events and now - events[0] >= window:
                events.popleft()
            if len(events) >= max_events:
                retry_after = max(1, int(window - (now - events[0])))
                return False, retry_after
            events.append(now)
            return True, 0

    def reset(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._events.clear()


class RedisSlidingWindowRateLimiter:
    """Atomic Redis limiter shared by all backend instances.

    The Redis client is injected in tests so this module does not need a live
    Redis server for unit coverage. Redis keys contain only a digest of the
    caller key, never the username or IP address itself.
    """

    _SCRIPT = """
    local now = tonumber(ARGV[1])
    local window_ms = tonumber(ARGV[2])
    local limit = tonumber(ARGV[3])
    local member = ARGV[4]
    redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - window_ms)
    local count = redis.call('ZCARD', KEYS[1])
    if count >= limit then
        local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
        local retry_ms = window_ms
        if oldest[2] then
            retry_ms = window_ms - (now - tonumber(oldest[2]))
        end
        return {0, math.max(1, math.ceil(retry_ms / 1000))}
    end
    redis.call('ZADD', KEYS[1], now, member)
    redis.call('EXPIRE', KEYS[1], math.ceil(window_ms / 1000) + 1)
    return {1, 0}
    """

    def __init__(self, redis_url: str | None = None, *, client=None, prefix: str = "edumanager:rate-limit") -> None:
        if client is None:
            if not redis_url:
                raise ValueError("Redis rate limiter cần REDIS_URL hoặc client.")
            try:
                import redis
            except ImportError as exc:  # pragma: no cover - deployment-only failure
                raise RuntimeError("REDIS_URL được cấu hình nhưng package redis chưa được cài.") from exc
            client = redis.Redis.from_url(redis_url, decode_responses=True)
        self.client = client
        self.prefix = prefix

    def _redis_key(self, key: str) -> str:
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
        return f"{self.prefix}:{digest}"

    def allow(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        window_ms = max(int(window_seconds), 1) * 1000
        result = self.client.eval(
            self._SCRIPT,
            1,
            self._redis_key(key),
            int(time.time() * 1000),
            window_ms,
            max(int(limit), 1),
            secrets.token_urlsafe(12),
        )
        return bool(int(result[0])), int(result[1])

    def reset(self, key: str) -> None:
        self.client.delete(self._redis_key(key))

    def clear(self) -> None:
        pattern = f"{self.prefix}:*"
        keys = list(self.client.scan_iter(match=pattern))
        if keys:
            self.client.delete(*keys)


class ConfiguredRateLimiter:
    """Select Redis when configured and fail closed if Redis becomes unhealthy."""

    def __init__(self, *, local: SlidingWindowRateLimiter, remote: RedisSlidingWindowRateLimiter | None = None) -> None:
        self.local = local
        self.remote = remote

    @property
    def distributed(self) -> bool:
        return self.remote is not None

    def allow(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        if self.remote is None:
            return self.local.allow(key, limit, window_seconds)
        try:
            return self.remote.allow(key, limit, window_seconds)
        except Exception:
            # A configured Redis backend must not silently degrade to a
            # per-process limiter, otherwise another instance can bypass it.
            logger.exception("Redis rate limiter unavailable; denying request safely")
            return False, max(int(window_seconds), 1)

    def reset(self, key: str) -> None:
        if self.remote is None:
            self.local.reset(key)
            return
        try:
            self.remote.reset(key)
        except Exception:
            logger.exception("Không thể reset Redis rate-limit key")

    def clear(self) -> None:
        self.local.clear()
        if self.remote is not None:
            self.remote.clear()


def build_login_rate_limiter() -> ConfiguredRateLimiter:
    from ..config import settings

    remote = None
    if settings.REDIS_URL:
        remote = RedisSlidingWindowRateLimiter(
            settings.REDIS_URL,
            prefix=settings.RATE_LIMIT_REDIS_PREFIX,
        )
    return ConfiguredRateLimiter(local=SlidingWindowRateLimiter(), remote=remote)


login_rate_limiter = build_login_rate_limiter()
