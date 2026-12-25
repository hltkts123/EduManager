"""Regression checks for Web/Docker/Nginx/SW/Outlook configuration alignment."""

from pathlib import Path
import yaml

from app.config import Settings

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_outlook_redirect_uri_defaults_align_with_routes_and_proxy():
    default_settings = Settings(_env_file=None, SECRET_KEY="x" * 32)
    assert default_settings.MICROSOFT_REDIRECT_URI == "http://localhost:8000/outlook/connect/callback"

    compose = yaml.safe_load((REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
    backend_env = compose["services"]["backend"]["environment"]
    assert "BOOTSTRAP_TOKEN" in backend_env
    assert "FRONTEND_URL" in backend_env
    assert backend_env["MICROSOFT_REDIRECT_URI"] == "${MICROSOFT_REDIRECT_URI:-http://localhost/api/outlook/connect/callback}"
    assert backend_env["DEMO_MODE"] == "${DEMO_MODE:-false}"
    assert "X-EduManager-Bootstrap-Token" in backend_env["CORS_ALLOW_HEADERS"]


def test_env_docker_example_safe_for_production_bootstrap():
    env_docker = (REPO_ROOT / ".env.docker.example").read_text(encoding="utf-8")
    assert "DEMO_MODE=false" in env_docker
    assert "BOOTSTRAP_TOKEN=" in env_docker
    assert "X-EduManager-Bootstrap-Token" in env_docker
    assert "MICROSOFT_REDIRECT_URI=http://localhost/api/outlook/connect/callback" in env_docker
    assert "AUTH_COOKIE_SECURE=false" in env_docker


def test_nginx_and_dockerfile_web_hardening():
    nginx_conf = (REPO_ROOT / "frontend" / "nginx.conf").read_text(encoding="utf-8")
    assert "location = /sw.js" in nginx_conf
    assert "no-store" in nginx_conf
    assert "location /assets/" in nginx_conf
    assert "expires 6M" in nginx_conf
    assert "location ~* \\.(?:ico|css|js" not in nginx_conf

    dockerfile = (REPO_ROOT / "frontend" / "Dockerfile").read_text(encoding="utf-8")
    assert "FROM node:24-alpine AS builder" in dockerfile
