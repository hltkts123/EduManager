from app.services.rate_limiter import (
    ConfiguredRateLimiter,
    RedisSlidingWindowRateLimiter,
    SlidingWindowRateLimiter,
)


class FakeRedis:
    def __init__(self, result=(1, 0)):
        self.result = result
        self.eval_calls = []
        self.deleted = []

    def eval(self, script, key_count, key, *args):
        self.eval_calls.append((script, key_count, key, args))
        return self.result

    def delete(self, *keys):
        self.deleted.extend(keys)

    def scan_iter(self, match):
        return iter([])


def test_redis_rate_limiter_uses_hashed_atomic_key():
    client = FakeRedis()
    limiter = RedisSlidingWindowRateLimiter(client=client, prefix="test-rate")

    allowed, retry_after = limiter.allow("127.0.0.1:admin", 20, 60)

    assert allowed is True
    assert retry_after == 0
    assert len(client.eval_calls) == 1
    _, key_count, redis_key, args = client.eval_calls[0]
    assert key_count == 1
    assert redis_key.startswith("test-rate:")
    assert "127.0.0.1" not in redis_key
    assert args[1:] == (60000, 20, args[3])


def test_configured_redis_limiter_fails_closed_when_redis_is_unavailable():
    class BrokenRemote:
        def allow(self, *_args):
            raise ConnectionError("redis unavailable")

        def reset(self, *_args):
            raise ConnectionError("redis unavailable")

        def clear(self):
            raise ConnectionError("redis unavailable")

    limiter = ConfiguredRateLimiter(
        local=SlidingWindowRateLimiter(),
        remote=BrokenRemote(),
    )

    allowed, retry_after = limiter.allow("client", 20, 60)

    assert allowed is False
    assert retry_after == 60


def test_single_instance_limiter_remains_available_without_redis():
    limiter = ConfiguredRateLimiter(local=SlidingWindowRateLimiter())

    assert limiter.distributed is False
    assert limiter.allow("client", 1, 60) == (True, 0)
    assert limiter.allow("client", 1, 60)[0] is False
    limiter.reset("client")
    assert limiter.allow("client", 1, 60) == (True, 0)
