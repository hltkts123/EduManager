import asyncio
import os
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, Depends, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .database import engine, Base, SessionLocal
from .config import settings
from .middleware.auth import get_current_user, role_checker
from .services.permissions import permission_checker
from .middleware.logging import LoggingMiddleware
from .logger import setup_logging, get_logger, request_id_var
from .services.desktop_bootstrap import ensure_initial_desktop_admin
from .services.backup import _BACKUP_RESTORE_LOCK, create_sqlite_backup
from .services.rate_limiter import login_rate_limiter
from .version import API_CONTRACT_VERSION, APP_VERSION, BACKEND_CAPABILITIES, SCHEMA_VERSION
from .services.migrations import run_alembic_upgrade
from .routes import auth, users, teachers, subjects, classes, students, lessons, attendance, tuition, dashboard, search, trash, views, imports, data_transfer, outlook, reports, audit, system
from .routes import settings as settings_routes

# Initialize logging before creating the app
setup_logging()
logger = get_logger("app.main")

if not settings.SECRET_KEY or len(settings.SECRET_KEY) < 32 or settings.SECRET_KEY == "fallback-secret-key":
    logger.error("SECRET_KEY must be configured and at least 32 characters long.")
    raise RuntimeError("SECRET_KEY must be configured and at least 32 characters long.")

if settings.ENVIRONMENT.lower() == "production":
    if settings.DEMO_MODE:
        raise RuntimeError("DEMO_MODE must be false in production.")
    if not settings.ENCRYPTION_KEY:
        raise RuntimeError("ENCRYPTION_KEY must be configured in production.")

def _desktop_static_dir() -> Path | None:
    raw = os.getenv("EDUMANAGER_STATIC_DIR", "").strip()
    if not raw:
        return None
    candidate = Path(raw).resolve()
    if candidate.is_dir() and (candidate / "index.html").is_file():
        return candidate
    return None


def _serve_desktop_static_asset(static_dir: Path, asset_path: str) -> FileResponse:
    rel = (asset_path or "").lstrip("/")
    if not rel:
        return FileResponse(static_dir / "index.html")
    candidate = (static_dir / rel).resolve()
    if candidate.is_relative_to(static_dir) and candidate.is_file():
        return FileResponse(candidate)
    raise HTTPException(status_code=404, detail="Not Found")


app = FastAPI(title="EduManager v2.0 Phase 1 API")

FIELD_NAMES_VI = {
    "name": "Tên lớp học",
    "mode": "Hình thức",
    "status": "Trạng thái",
    "default_fee": "Học phí mặc định",
    "fee_type": "Loại học phí",
    "expected_sessions_month": "Số buổi học/tháng",
    "start_date": "Ngày bắt đầu",
    "end_date": "Ngày kết thúc",
    "location": "Phòng học",
    "online_link": "Link học trực tuyến",
    "notes": "Ghi chú",
    "teacher_ids": "Giáo viên",
    "student_ids": "Học sinh của lớp",
    "subject_ids": "Môn học",
    "grades": "Khối lớp",
}

def translate_pydantic_msg(err_type: str, raw_msg: str) -> str:
    lower = (raw_msg or "").lower()
    type_lower = (err_type or "").lower()
    if "valid number" in lower or "float_parsing" in type_lower or "unable to parse string as a number" in lower:
        return "phải là số hợp lệ"
    if "valid integer" in lower or "int_parsing" in type_lower:
        return "phải là số nguyên hợp lệ"
    if "greater than or equal to 0" in lower or "ge=0" in lower or "không được là số âm" in lower:
        return "không được là số âm"
    if "field required" in lower or "missing" in type_lower:
        return "không được để trống"
    if "string" in type_lower and "empty" in lower:
        return "không được để trống"
    if "valid date" in lower or "date_parsing" in type_lower or "date_from_datetime" in type_lower:
        return "phải có định dạng ngày hợp lệ (YYYY-MM-DD)"
    return raw_msg

from fastapi.encoders import jsonable_encoder

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    field_errors = {}
    error_messages = []

    for err in exc.errors():
        loc = err.get("loc", [])
        field = ""
        for item in reversed(loc):
            if isinstance(item, str) and item not in ("body", "query", "path"):
                field = item
                break
        if not field and loc:
            field = str(loc[-1])

        label = FIELD_NAMES_VI.get(field, field or "Dữ liệu")
        translated = translate_pydantic_msg(err.get("type", ""), err.get("msg", ""))
        full_msg = f"{label} {translated}".strip()
        if field:
            field_errors[field] = full_msg
        error_messages.append(full_msg)

    summary_message = "; ".join(error_messages) if error_messages else "Dữ liệu nhập vào không hợp lệ"
    request_id = getattr(request.state, "request_id", "") or request_id_var.get() or request.headers.get("X-Request-ID", "")
    response = JSONResponse(
        status_code=422,
        content=jsonable_encoder({
            "detail": exc.errors(),
            "message": summary_message,
            "field_errors": field_errors,
            "request_id": request_id,
        })
    )
    if request_id:
        response.headers["X-Request-ID"] = request_id
    return response

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", "") or request_id_var.get() or request.headers.get("X-Request-ID", "")
    logger.error(
        f"Unhandled exception on {request.method} {request.url.path}: {str(exc)}", 
        exc_info=True,
        extra={"extra_ctx": {"method": request.method, "path": request.url.path, "request_id": request_id}}
    )
    response = JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error", "request_id": request_id}
    )
    if request_id:
        response.headers["X-Request-ID"] = request_id
    return response

# Define all middlewares before adding them
from starlette.middleware.base import BaseHTTPMiddleware

def _build_csp_header(is_static_desktop: bool) -> str:
    if is_static_desktop:
        return (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "font-src 'self' data:; "
            "connect-src 'self'; "
            "base-uri 'self'; "
            "form-action 'self'; "
            "frame-ancestors 'none'; object-src 'none'"
        )

    origins: list[str] = []
    candidates = [settings.FRONTEND_URL, *(settings.CORS_ORIGINS or "").split(",")]
    for raw_candidate in candidates:
        candidate = raw_candidate.strip()
        if not candidate or candidate in ("*", "null"):
            continue
        parsed = urlsplit(candidate)
        if parsed.scheme in ("http", "https") and parsed.netloc:
            origin = f"{parsed.scheme}://{parsed.netloc}"
            if origin not in origins:
                origins.append(origin)

    connect_sources = ["'self'", *origins]
    return (
        "default-src 'self'; "
        f"connect-src {' '.join(connect_sources)}; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'; object-src 'none'"
    )


async def security_headers_middleware_func(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
    response.headers["Content-Security-Policy"] = _build_csp_header(_desktop_static_dir() is not None)
    is_loopback_http = (
        request.url.scheme == "http"
        and (request.url.hostname or "").lower() in ("127.0.0.1", "localhost", "::1")
    )
    if settings.ENVIRONMENT.lower() == "production" and not is_loopback_http:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response

class _PayloadTooLargeError(Exception):
    pass


class RequestSizeLimitMiddleware:
    """Enforce body-size limits at the ASGI stream layer (including chunked requests)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or scope.get("method") not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return

        max_bytes = settings.MAX_IMPORT_FILE_SIZE_BYTES + 2 * 1024 * 1024
        for key, value in scope.get("headers", ()):
            if key.lower() == b"content-length":
                try:
                    if int(value.decode("latin-1")) > max_bytes:
                        response = JSONResponse(
                            status_code=413,
                            content={"detail": "Yêu cầu vượt quá dung lượng cho phép."},
                        )
                        await response(scope, receive, send)
                        return
                except (UnicodeDecodeError, ValueError):
                    pass

        received_bytes = 0
        payload_too_large = False
        downstream_response_started = False

        async def limited_receive():
            nonlocal received_bytes, payload_too_large
            message = await receive()
            if message.get("type") == "http.request":
                body = message.get("body", b"")
                received_bytes += len(body)
                if received_bytes > max_bytes:
                    payload_too_large = True
                    raise _PayloadTooLargeError()
            return message

        async def tracked_send(message):
            nonlocal downstream_response_started
            if payload_too_large and not downstream_response_started:
                return
            if message.get("type") == "http.response.start":
                downstream_response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracked_send)
        except _PayloadTooLargeError:
            pass

        if payload_too_large and not downstream_response_started:
            response = JSONResponse(
                status_code=413,
                content={"detail": "Yêu cầu vượt quá dung lượng cho phép."},
            )
            await response(scope, receive, send)


# Add middleware in order (last added = outermost).
# We want: Client -> CORS -> Logging -> Security -> RequestSize -> Router
# So we add them in reverse order:
app.add_middleware(RequestSizeLimitMiddleware)
app.add_middleware(BaseHTTPMiddleware, dispatch=security_headers_middleware_func)
app.add_middleware(LoggingMiddleware)

cors_origins = [orig.strip() for orig in settings.CORS_ORIGINS.split(",") if orig.strip()]
is_production = settings.ENVIRONMENT.lower() == "production"
if is_production and (not cors_origins or "*" in cors_origins):
    raise RuntimeError("CORS_ORIGINS phải là danh sách origin cụ thể trong production.")

# In development a wildcard keeps local tooling frictionless. Production uses an
# explicit allowlist so credentialed requests cannot be sent from arbitrary
# headers/methods.
if is_production:
    cors_methods = [m.strip() for m in settings.CORS_ALLOW_METHODS.split(",") if m.strip()]
    cors_headers = [h.strip() for h in settings.CORS_ALLOW_HEADERS.split(",") if h.strip()]
    if not cors_methods or "*" in cors_methods or not cors_headers or "*" in cors_headers:
        raise RuntimeError("CORS_ALLOW_METHODS/CORS_ALLOW_HEADERS must be explicit in production.")
else:
    cors_methods = ["*"]
    cors_headers = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=cors_methods,
    allow_headers=cors_headers,
)

auth_deps = [Depends(get_current_user)]
admin_deps = [Depends(get_current_user), Depends(role_checker(["admin"]))]
admin_manage_users_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_USERS"))]
admin_manage_data_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_DATA"))]
admin_manage_trash_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_TRASH"))]
admin_view_audit_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("VIEW_AUDIT"))]
admin_manage_import_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_IMPORT"))]
admin_manage_outlook_deps = [Depends(get_current_user), Depends(role_checker(["admin"])), Depends(permission_checker("MANAGE_OUTLOOK"))]
view_outlook_deps = [Depends(get_current_user), Depends(permission_checker("VIEW_OUTLOOK"))]
accountant_deps = [Depends(get_current_user), Depends(role_checker(["admin", "accountant"]))]
dashboard_deps = [Depends(get_current_user), Depends(permission_checker("VIEW_DASHBOARD"))]
academic_deps = [Depends(get_current_user), Depends(permission_checker("VIEW_ACADEMIC"))]
financial_deps = [Depends(get_current_user), Depends(role_checker(["admin", "accountant", "teacher"])), Depends(permission_checker("VIEW_FINANCIAL"))]

app.include_router(auth.router)
app.include_router(users.router, dependencies=admin_manage_users_deps)
app.include_router(teachers.payroll_router, dependencies=financial_deps)
app.include_router(teachers.router, dependencies=academic_deps)
app.include_router(subjects.router, dependencies=academic_deps)
app.include_router(classes.router, dependencies=academic_deps)
app.include_router(students.invoices_router, dependencies=auth_deps)
app.include_router(students.router, dependencies=academic_deps)
app.include_router(lessons.router, dependencies=academic_deps)
app.include_router(attendance.router, dependencies=academic_deps)
app.include_router(tuition.router, dependencies=[Depends(get_current_user), Depends(role_checker(["admin", "accountant"])), Depends(permission_checker("VIEW_FINANCIAL"))])
app.include_router(dashboard.router, dependencies=dashboard_deps)
app.include_router(search.router, dependencies=auth_deps)
app.include_router(trash.router, dependencies=admin_deps)
app.include_router(audit.router, dependencies=admin_view_audit_deps)
app.include_router(views.router, dependencies=auth_deps)
app.include_router(imports.router, dependencies=admin_manage_import_deps)
app.include_router(data_transfer.router, dependencies=admin_manage_data_deps)
app.include_router(outlook.public_router)
app.include_router(outlook.router, dependencies=view_outlook_deps)
app.include_router(reports.router, dependencies=auth_deps)
app.include_router(system.router, dependencies=admin_deps)
app.include_router(settings_routes.router, dependencies=auth_deps)

def run_migrations():
    run_alembic_upgrade(engine)
    from .services.tuition_calculator import repair_duplicate_tuition_invoices

    with SessionLocal() as db:
        repaired = repair_duplicate_tuition_invoices(db)
        if repaired:
            db.commit()
            logger.warning(f"Đã gộp {repaired} hóa đơn học phí bị trùng.")

def on_startup():
    db_url = settings.DATABASE_URL
    # Sanitize database URL for logging
    if "@" in db_url:
        # e.g., postgresql://user:pass@host:port/dbname -> postgresql://user:***@host:port/dbname
        auth_part, host_part = db_url.split("@", 1)
        scheme_user = auth_part.split(":", 1)
        if len(scheme_user) > 1 and "//" in scheme_user[1]:
            scheme, user_pass = scheme_user[1].split("//", 1)
            user = user_pass.split(":")[0] if ":" in user_pass else user_pass
            safe_db_url = f"{auth_part.split('//')[0]}//{user}:***@{host_part}"
        else:
            safe_db_url = "***" # Fallback
    else:
        safe_db_url = db_url
        
    logger.info(f"Starting EduManager API. Environment: LOG_FORMAT={settings.LOG_FORMAT}, DATABASE_URL={safe_db_url}")
    
    # Check DB connectivity
    try:
        with engine.connect() as conn:
            conn.exec_driver_sql("SELECT 1")
        logger.info("Database connectivity check passed.")
    except Exception as e:
        logger.error(f"Database connectivity check failed: {e}", exc_info=True)
        if settings.ENVIRONMENT.lower() == "production":
            raise RuntimeError("Database connectivity check failed.") from e

    backup_directory = os.getenv("EDUMANAGER_AUTO_BACKUP_DIR", "").strip()
    offsite_directory = os.getenv("EDUMANAGER_OFFSITE_BACKUP_DIR", "").strip() or settings.BACKUP_OFFSITE_DIRECTORY
    pre_migration_backup_created = False
    if backup_directory:
        from .services.backup import sqlite_database_path
        existing_db_path = sqlite_database_path(settings.DATABASE_URL)
        if existing_db_path is not None and existing_db_path.exists() and existing_db_path.stat().st_size > 0:
            try:
                backup_path = create_sqlite_backup(
                    settings.DATABASE_URL,
                    backup_directory,
                    retention_count=settings.AUTO_BACKUP_RETENTION_COUNT,
                    retention_days=settings.AUTO_BACKUP_RETENTION_DAYS,
                    min_free_space_bytes=settings.AUTO_BACKUP_MIN_FREE_SPACE_BYTES,
                    offsite_directory=offsite_directory,
                    encryption_key=settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
                    encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION,
                )
                if backup_path:
                    pre_migration_backup_created = True
                    logger.info(f"Đã tạo bản sao SQLite trước migration: {backup_path}")
            except Exception as e:
                logger.error(f"Không thể tạo bản sao dữ liệu trước migration: {e}", exc_info=True)

    run_migrations()

    try:
        from .services.tuition_messages import ensure_default_templates
        with SessionLocal() as db:
            if ensure_default_templates(db):
                db.commit()
    except Exception as e:
        logger.warning(f"Không thể khởi tạo mẫu tin nhắn học phí mặc định: {e}")

    if os.getenv("EDUMANAGER_DESKTOP_FIRST_RUN", "").lower() == "true":
        try:
            with SessionLocal() as db:
                if ensure_initial_desktop_admin(db):
                    logger.info("Đã tạo tài khoản quản trị ban đầu cho bản Windows.")
        except Exception as e:
            logger.error(f"Không thể tạo tài khoản quản trị ban đầu: {e}", exc_info=True)

    if backup_directory and not pre_migration_backup_created:
        try:
            backup_path = create_sqlite_backup(
                settings.DATABASE_URL,
                backup_directory,
                retention_count=settings.AUTO_BACKUP_RETENTION_COUNT,
                retention_days=settings.AUTO_BACKUP_RETENTION_DAYS,
                min_free_space_bytes=settings.AUTO_BACKUP_MIN_FREE_SPACE_BYTES,
                offsite_directory=offsite_directory,
                encryption_key=settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
                encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION,
            )
            if backup_path:
                logger.info(f"Đã tạo bản sao SQLite tự động: {backup_path}")
        except Exception as e:
            # A backup failure must be visible but must not prevent the app
            # from opening; the user can still use JSON export manually.
            logger.error(f"Không thể tạo bản sao dữ liệu tự động: {e}", exc_info=True)

    if settings.DEMO_MODE:
        try:
            from seed.demo_data import seed_data
            seed_data()
        except Exception as e:
            logger.error(f"Error seeding data: {e}", exc_info=True)


async def _create_scheduled_backup() -> None:
    """Create one non-blocking desktop backup when the feature is configured."""
    backup_directory = os.getenv("EDUMANAGER_AUTO_BACKUP_DIR", "").strip()
    if not backup_directory:
        return
    offsite_directory = os.getenv("EDUMANAGER_OFFSITE_BACKUP_DIR", "").strip() or settings.BACKUP_OFFSITE_DIRECTORY

    def _run_locked_backup():
        with _BACKUP_RESTORE_LOCK:
            return create_sqlite_backup(
                settings.DATABASE_URL,
                backup_directory,
                retention_count=settings.AUTO_BACKUP_RETENTION_COUNT,
                retention_days=settings.AUTO_BACKUP_RETENTION_DAYS,
                min_free_space_bytes=settings.AUTO_BACKUP_MIN_FREE_SPACE_BYTES,
                offsite_directory=offsite_directory,
                encryption_key=settings.BACKUP_ENCRYPTION_KEY or settings.ENCRYPTION_KEY,
                encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION,
            )

    try:
        backup_path = await asyncio.to_thread(_run_locked_backup)
        if backup_path:
            logger.info(f"Đã tạo bản sao SQLite theo lịch: {backup_path}")
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        # A scheduled backup must never take the API down. The startup backup
        # and the manual restore/export UI remain available as fallbacks.
        logger.error(f"Không thể tạo bản sao dữ liệu theo lịch: {exc}", exc_info=True)


async def _scheduled_backup_loop() -> None:
    """Keep desktop backups current while the backend process is alive."""
    try:
        interval_hours = float(settings.AUTO_BACKUP_INTERVAL_HOURS)
    except (TypeError, ValueError):
        interval_hours = 24.0
    if interval_hours <= 0:
        logger.info("Đã tắt sao lưu tự động theo lịch vì khoảng thời gian không hợp lệ.")
        return

    interval_seconds = max(interval_hours * 60 * 60, 1.0)
    logger.info(
        "Đã bật sao lưu tự động theo lịch mỗi %.2f giờ.",
        interval_seconds / 3600,
    )
    while True:
        await asyncio.sleep(interval_seconds)
        await _create_scheduled_backup()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Run the existing startup checks through FastAPI's lifespan API."""
    on_startup()
    backup_task = None
    if os.getenv("EDUMANAGER_AUTO_BACKUP_DIR", "").strip():
        backup_task = asyncio.create_task(_scheduled_backup_loop())
    try:
        yield
    finally:
        if backup_task is not None:
            backup_task.cancel()
            with suppress(asyncio.CancelledError):
                await backup_task


# Assign after ``on_startup`` is defined so the import-time migration behavior
# remains unchanged while avoiding FastAPI's deprecated event decorator.
app.router.lifespan_context = lifespan

@app.get("/")
def read_root():
    static_dir = _desktop_static_dir()
    if static_dir is not None:
        return FileResponse(static_dir / "index.html")
    return {
        "message": "EduManager API is running",
        "app_version": APP_VERSION,
        "api_contract_version": API_CONTRACT_VERSION,
    }

def _health_payload() -> dict:
    return {
        "status": "ok",
        "service": "edumanager-backend",
        "app_version": APP_VERSION,
        "api_contract_version": API_CONTRACT_VERSION,
        "schema_version": SCHEMA_VERSION,
        "instance_id": os.getenv("EDUMANAGER_INSTANCE_ID") or None,
        "capabilities": list(BACKEND_CAPABILITIES),
    }


@app.get("/health/live")
def liveness_check():
    """Process-level probe that deliberately does not touch the database."""
    return {"status": "ok", "service": "edumanager-backend"}


@app.get("/health/ready")
def readiness_check():
    """Dependency-aware probe for load balancers and desktop startup."""
    try:
        with engine.connect() as conn:
            conn.exec_driver_sql("SELECT 1")
        if login_rate_limiter.distributed:
            login_rate_limiter.remote.client.ping()
        return _health_payload()
    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "service": "edumanager-backend",
                "detail": "Required dependency unavailable",
            },
        )


@app.get("/health")
def health_check():
    """Backward-compatible alias for the dependency-aware readiness probe."""
    return readiness_check()


_startup_static_dir = _desktop_static_dir()
if _startup_static_dir is not None:
    _assets_dir = _startup_static_dir / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="desktop-assets")

    @app.get("/{asset_path:path}", include_in_schema=False)
    def serve_desktop_static_file(asset_path: str):
        return _serve_desktop_static_asset(_startup_static_dir, asset_path)
