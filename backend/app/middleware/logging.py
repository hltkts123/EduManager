import uuid
import re
from time import monotonic
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from app.logger import request_id_var, user_id_var, get_logger
from app.services.metrics import request_metrics

logger = get_logger("app.middleware.logging")

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,96}$")


def _safe_request_id(value: str | None) -> str:
    """Accept a client request id only when it is safe to echo and log."""
    if value and _REQUEST_ID_RE.fullmatch(value):
        return value
    return str(uuid.uuid4())

class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        # Extract or generate Request ID
        request_id = _safe_request_id(request.headers.get("X-Request-ID"))
        
        # Set ContextVar
        token = request_id_var.set(request_id)
        user_token = user_id_var.set(user_id_var.get())
        request.state.request_id = request_id
        
        # Wall-clock adjustments (NTP/manual changes) must not make request
        # durations negative or artificially slow. Latency is a monotonic
        # interval, not a timestamp.
        start_time = monotonic()
        
        try:
            response = await call_next(request)
            
            # Record duration
            duration_ms = (monotonic() - start_time) * 1000
            route = getattr(request.scope.get("route"), "path", request.url.path)
            request_metrics.record(request.method, route, response.status_code, duration_ms)
            
            # Log successful requests with context
            logger.info(
                f"{request.method} {request.url.path} {response.status_code}",
                extra={
                    "extra_ctx": {
                        "method": request.method,
                        "path": request.url.path,
                        "status_code": response.status_code,
                        "duration_ms": round(duration_ms, 2)
                    }
                }
            )
            
            # Attach X-Request-ID to response
            response.headers["X-Request-ID"] = request_id
            return response
            
        except Exception as e:
            # Unhandled exceptions will be caught here, but FastAPI also has an exception handler.
            # We will log the error here.
            duration_ms = (monotonic() - start_time) * 1000
            route = getattr(request.scope.get("route"), "path", request.url.path)
            request_metrics.record(request.method, route, 500, duration_ms)
            
            logger.error(
                f"Unhandled Exception in {request.method} {request.url.path}: {str(e)}",
                exc_info=True,
                extra={
                    "extra_ctx": {
                        "method": request.method,
                        "path": request.url.path,
                        "duration_ms": round(duration_ms, 2)
                    }
                }
            )
            raise e
        finally:
            request_id_var.reset(token)
            user_id_var.reset(user_token)
