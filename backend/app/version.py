"""Runtime metadata shared by health checks and desktop compatibility guards."""

import json
import os
import sys
from pathlib import Path


def _load_shared_versions() -> dict[str, str]:
    defaults = {
        "app_version": "2.0.0",
        "api_contract_version": "2026-10-14.1",
        "schema_version": "2026-10-14",
    }
    try:
        candidates = []
        if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
            candidates.append(Path(sys._MEIPASS) / "version.json")
        candidates.append(Path(__file__).resolve().parents[2] / "version.json")
        for version_file in candidates:
            if version_file.is_file():
                loaded = json.loads(version_file.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    for key in defaults:
                        if isinstance(loaded.get(key), str) and loaded[key].strip():
                            defaults[key] = loaded[key].strip()
                break
    except OSError:
        pass
    return defaults


_VERSIONS = _load_shared_versions()

APP_VERSION = os.getenv("EDUMANAGER_APP_VERSION", _VERSIONS["app_version"])
# This changes when the frontend relies on a backend contract that older
# packaged binaries do not expose.
API_CONTRACT_VERSION = os.getenv("EDUMANAGER_API_CONTRACT_VERSION", _VERSIONS["api_contract_version"])
SCHEMA_VERSION = os.getenv("EDUMANAGER_SCHEMA_VERSION", _VERSIONS["schema_version"])

BACKEND_CAPABILITIES = (
    "versioned-health",
    "user-management",
    "teacher-account-linking",
    "data-transfer-preview",
    "role-data-scope",
    "system-diagnostics",
    "manual-backup",
    "health-probes",
    "production-security",
    "performance-guardrails",
    "rotating-refresh-sessions",
    "distributed-rate-limiting",
    "request-metrics",
    "encrypted-offsite-backup",
    "restore-drill",
    "correlated-error-responses",
    "backup-freshness-diagnostics",
    "aggregated-finance-reports",
    "account-unlock-audit",
    "backup-retention-policy",
    "notification-feed-scheduling",
    "import-impact-preview",
    "bounded-route-metrics",
    "parent-contact-metadata",
    "zalo-tuition-notifications",
)
