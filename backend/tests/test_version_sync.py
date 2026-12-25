"""Ensure shared app and API contract versions stay aligned across packages."""

import json
import re
from pathlib import Path

from app.version import API_CONTRACT_VERSION, APP_VERSION, SCHEMA_VERSION

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_versions_match_shared_manifest():
    manifest = json.loads((REPO_ROOT / "version.json").read_text(encoding="utf-8"))
    assert APP_VERSION == manifest["app_version"]
    assert API_CONTRACT_VERSION == manifest["api_contract_version"]
    assert SCHEMA_VERSION == manifest["schema_version"]

    frontend_pkg = json.loads((REPO_ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))
    desktop_pkg = json.loads((REPO_ROOT / "desktop" / "package.json").read_text(encoding="utf-8"))
    assert frontend_pkg["version"] == manifest["app_version"]
    assert desktop_pkg["version"] == manifest["app_version"]

    frontend_config = (REPO_ROOT / "frontend" / "src" / "config" / "app.ts").read_text(encoding="utf-8")
    assert f"'{manifest['app_version']}'" in frontend_config
    assert f"'{manifest['api_contract_version']}'" in frontend_config

    desktop_main = (REPO_ROOT / "desktop" / "src" / "main.cjs").read_text(encoding="utf-8")
    match = re.search(r"EXPECTED_API_CONTRACT_VERSION\s*=.*\|\|\s*'([^']+)'", desktop_main)
    assert match is not None
    assert match.group(1) == manifest["api_contract_version"]
