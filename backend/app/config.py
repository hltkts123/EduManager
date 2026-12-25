from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env")

    DATABASE_URL: str = "sqlite:///./edumanager.db"
    SECRET_KEY: str
    ENVIRONMENT: str = "development"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    AUTH_COOKIE_NAME: str = "edumanager_refresh"
    AUTH_COOKIE_PATH: str = "/"
    AUTH_COOKIE_DOMAIN: Optional[str] = None
    AUTH_COOKIE_SAMESITE: str = "lax"
    # Secure is inferred from ENVIRONMENT when omitted: local HTTP stays usable
    # while production cookies are HTTPS-only by default.
    AUTH_COOKIE_SECURE: Optional[bool] = None
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_LOCK_MINUTES: int = 15
    LOGIN_RATE_LIMIT: int = 20
    LOGIN_RATE_WINDOW_SECONDS: int = 60
    REDIS_URL: Optional[str] = None
    RATE_LIMIT_REDIS_PREFIX: str = "edumanager:rate-limit"
    TOTP_ISSUER: str = "EduManager"
    # Demo seeding must be opt-in so a production database is never populated
    # just because the environment omitted this setting.
    DEMO_MODE: bool = False
    # Production bootstrap must be explicitly authorized. Development keeps
    # the local first-user flow for isolated test databases.
    BOOTSTRAP_TOKEN: Optional[str] = None
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://localhost"
    # Comma-separated allowlists. Production must never rely on "*"; the
    # defaults below cover the headers/methods the SPA and desktop shell use.
    CORS_ALLOW_METHODS: str = "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    CORS_ALLOW_HEADERS: str = (
        "Authorization,Content-Type,Accept,Origin,"
        "X-Requested-With,X-Request-ID,X-EduManager-Bootstrap-Token"
    )

    # Logging
    LOG_FORMAT: str = "text"
    LOG_LEVEL: str = "INFO"

    # Upload / Import limits
    MAX_IMPORT_FILE_SIZE_BYTES: int = 10 * 1024 * 1024  # 10 MiB (presented to users as 10 MB)
    BACKUP_DIRECTORY: str = "./backups"
    BACKUP_OFFSITE_DIRECTORY: Optional[str] = None
    BACKUP_ENCRYPTION_KEY: Optional[str] = None
    LOCAL_BACKUP_ENCRYPTION: bool = False
    # Desktop installations use this together with EDUMANAGER_AUTO_BACKUP_DIR
    # to keep a rolling local SQLite snapshot without blocking the API.
    AUTO_BACKUP_INTERVAL_HOURS: float = 24.0
    AUTO_BACKUP_RETENTION_COUNT: int = 3
    AUTO_BACKUP_RETENTION_DAYS: int = 90
    AUTO_BACKUP_MIN_FREE_SPACE_BYTES: int = 50 * 1024 * 1024
    # A backup older than this threshold is reported as stale in diagnostics.
    # It is intentionally independent from the creation interval so an
    # administrator can keep a daily schedule while allowing a maintenance
    # window before raising an alert.
    BACKUP_STALE_AFTER_HOURS: float = 48.0

    # Microsoft Outlook / Graph API Integration
    MICROSOFT_CLIENT_ID: Optional[str] = None
    MICROSOFT_CLIENT_SECRET: Optional[str] = None
    MICROSOFT_TENANT_ID: str = "common"
    MICROSOFT_REDIRECT_URI: str = "http://localhost:8000/outlook/connect/callback"
    FRONTEND_URL: str = "http://localhost:5173"

    # Zalo OA / ZBS Template Message integration. Disabled until the
    # operator supplies an approved template and provider credentials.
    ZALO_ENABLED: bool = False
    ZALO_API_BASE_URL: Optional[str] = None
    ZALO_ACCESS_TOKEN: Optional[str] = None
    ZALO_TEMPLATE_ID: Optional[str] = None
    ZALO_TEMPLATE_TAG: Optional[str] = None
    ZALO_REQUEST_TIMEOUT_SECONDS: float = 15.0

    # Token encryption (Fernet key)
    ENCRYPTION_KEY: Optional[str] = None

    @property
    def outlook_configured(self) -> bool:
        """Trả về True nếu Microsoft OAuth đã được cấu hình."""
        return bool(self.MICROSOFT_CLIENT_ID and self.MICROSOFT_CLIENT_SECRET)

settings = Settings()
