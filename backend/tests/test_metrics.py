from app.services.metrics import MAX_ROUTE_BUCKETS, RequestMetrics


def test_request_metrics_reports_errors_and_slow_routes():
    metrics = RequestMetrics()
    metrics.record("get", "/students", 200, 12.0)
    metrics.record("GET", "/students", 500, 900.0)
    snapshot = metrics.snapshot()

    assert snapshot["requests"] == 2
    assert snapshot["errors"] == 1
    assert snapshot["error_rate_percent"] == 50.0
    assert snapshot["routes"][0]["slow"] is True


def test_request_metrics_bounds_route_cardinality():
    metrics = RequestMetrics()
    for index in range(MAX_ROUTE_BUCKETS + 25):
        metrics.record("GET", f"/dynamic/{index}", 200, 900.0 if index == MAX_ROUTE_BUCKETS + 24 else 1.0)

    snapshot = metrics.snapshot(limit=MAX_ROUTE_BUCKETS + 25)
    assert len(snapshot["routes"]) <= MAX_ROUTE_BUCKETS + 1
    assert any(item["route"] == "GET __other__" for item in snapshot["routes"])
