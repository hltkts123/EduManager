"""Small bounded in-process request metrics collector.

This intentionally avoids adding an external monitoring dependency to the
desktop build. It provides useful diagnostics for the local installation and
can later be replaced by Prometheus/OpenTelemetry without changing routes.
"""

from collections import defaultdict
from threading import Lock
from time import monotonic


MAX_ROUTE_BUCKETS = 500


class RequestMetrics:
    def __init__(self) -> None:
        self._lock = Lock()
        self._started_at = monotonic()
        self._requests = 0
        self._errors = 0
        self._total_duration_ms = 0.0
        self._max_duration_ms = 0.0
        self._by_route: dict[str, dict[str, float | int]] = defaultdict(
            lambda: {"requests": 0, "errors": 0, "duration_ms": 0.0, "max_duration_ms": 0.0}
        )

    def record(self, method: str, route: str, status_code: int, duration_ms: float) -> None:
        key = f"{method.upper()} {route[:160]}"
        with self._lock:
            self._requests += 1
            if status_code >= 500:
                self._errors += 1
            self._total_duration_ms += duration_ms
            self._max_duration_ms = max(self._max_duration_ms, duration_ms)
            if key not in self._by_route and len(self._by_route) >= MAX_ROUTE_BUCKETS:
                key = f"{method.upper()} __other__"
            item = self._by_route[key]
            item["requests"] += 1
            if status_code >= 500:
                item["errors"] += 1
            item["duration_ms"] += duration_ms
            item["max_duration_ms"] = max(float(item["max_duration_ms"]), duration_ms)

    def snapshot(self, slow_threshold_ms: float = 750.0, limit: int = 100) -> dict:
        with self._lock:
            routes = []
            for route, values in self._by_route.items():
                requests = int(values["requests"])
                average = float(values["duration_ms"]) / requests if requests else 0.0
                routes.append({
                    "route": route,
                    "requests": requests,
                    "errors": int(values["errors"]),
                    "average_duration_ms": round(average, 2),
                    "max_duration_ms": round(float(values["max_duration_ms"]), 2),
                    "slow": average >= slow_threshold_ms or float(values["max_duration_ms"]) >= slow_threshold_ms,
                })
            routes.sort(key=lambda item: (item["slow"], item["max_duration_ms"]), reverse=True)
            requests = self._requests
            return {
                "uptime_seconds": round(monotonic() - self._started_at, 2),
                "requests": requests,
                "errors": self._errors,
                "error_rate_percent": round((self._errors / requests) * 100, 2) if requests else 0.0,
                "average_duration_ms": round(self._total_duration_ms / requests, 2) if requests else 0.0,
                "max_duration_ms": round(self._max_duration_ms, 2),
                "routes": routes[: max(1, min(int(limit), 100))],
            }


request_metrics = RequestMetrics()
