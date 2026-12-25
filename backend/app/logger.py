import logging
import json
import traceback
from datetime import datetime, timezone
from contextvars import ContextVar
from typing import Any, Dict
from app.config import settings

# Context variables for request-bound data
request_id_var: ContextVar[str] = ContextVar("request_id", default="")
user_id_var: ContextVar[str] = ContextVar("user_id", default="")

class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        log_data: Dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        # Add context vars if present
        request_id = request_id_var.get()
        if request_id:
            log_data["request_id"] = request_id

        user_id = user_id_var.get()
        if user_id:
            log_data["user_id"] = user_id

        # Add extra context bound to the log record
        if hasattr(record, "extra_ctx"):
            log_data.update(record.extra_ctx)

        # Handle exceptions securely (avoid exposing stack traces to clients, but log them for observability)
        if record.exc_info:
            log_data["exception"] = record.exc_info[0].__name__
            log_data["error_msg"] = str(record.exc_info[1])
            log_data["traceback"] = "".join(traceback.format_exception(*record.exc_info))

        return json.dumps(log_data)

class TextFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        timestamp = datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat()
        req_id = request_id_var.get()
        user_id = user_id_var.get()
        
        ctx_str = ""
        if req_id or user_id:
            ctx_parts = []
            if req_id: ctx_parts.append(f"req={req_id}")
            if user_id: ctx_parts.append(f"user={user_id}")
            ctx_str = f" [{', '.join(ctx_parts)}]"

        extra_str = ""
        if hasattr(record, "extra_ctx"):
            extra_str = f" | {record.extra_ctx}"

        msg = f"{timestamp} [{record.levelname}] {record.name}{ctx_str}: {record.getMessage()}{extra_str}"
        
        if record.exc_info:
            msg += f"\nException: {record.exc_info[0].__name__} - {str(record.exc_info[1])}"
            msg += f"\n{''.join(traceback.format_exception(*record.exc_info))}"
            
        return msg

def setup_logging():
    level = getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO)
    
    root_logger = logging.getLogger()
    root_logger.setLevel(level)

    # Clear existing handlers
    for handler in root_logger.handlers[:]:
        root_logger.removeHandler(handler)

    handler = logging.StreamHandler()
    
    if settings.LOG_FORMAT.lower() == "json":
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(TextFormatter())
        
    root_logger.addHandler(handler)
    
    # Silence noisy loggers
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)

def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)
