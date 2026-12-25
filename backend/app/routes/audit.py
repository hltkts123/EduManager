from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, date, timezone
from pydantic import BaseModel, ConfigDict
from sqlalchemy import desc

from ..database import get_db
from ..models.audit import AuditLog
from ..middleware.auth import get_current_user, role_checker
from ..services.permissions import permission_checker
from ..schemas.common import PaginatedResponse
from ..utils.time import VN_TZ

router = APIRouter(prefix="/audit-logs", tags=["audit-logs"])

class AuditLogResponse(BaseModel):
    id: int
    user_id: int | None = None
    username: str | None = None
    role: str | None = None
    action: str
    entity_type: str
    entity_id: int | None = None
    summary: str | None = None
    metadata_json: str | None = None
    timestamp: datetime

    model_config = ConfigDict(from_attributes=True)

@router.get("", response_model=PaginatedResponse[AuditLogResponse], dependencies=[Depends(permission_checker("VIEW_AUDIT"))])
@router.get("/", response_model=PaginatedResponse[AuditLogResponse], dependencies=[Depends(permission_checker("VIEW_AUDIT"))])
def get_audit_logs(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=500),
    user_id: Optional[int] = None,
    action: Optional[str] = None,
    entity_type: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db)
):
    limit = min(limit, 500)
    query = db.query(AuditLog)

    if user_id:
        query = query.filter(AuditLog.user_id == user_id)
    if action:
        query = query.filter(AuditLog.action == action)
    if entity_type:
        query = query.filter(AuditLog.entity_type == entity_type)

    if start_date:
        start_dt = datetime.combine(start_date, datetime.min.time(), tzinfo=VN_TZ).astimezone(timezone.utc).replace(tzinfo=None)
        query = query.filter(AuditLog.timestamp >= start_dt)
    if end_date:
        end_dt = datetime.combine(end_date, datetime.max.time(), tzinfo=VN_TZ).astimezone(timezone.utc).replace(tzinfo=None)
        query = query.filter(AuditLog.timestamp <= end_dt)

    total = query.count()
    # SQLite timestamps use second-level precision. Use the primary key as a
    # deterministic tie-breaker so the newest action is always shown first
    # when several audit records are created in the same second.
    query = query.order_by(desc(AuditLog.timestamp), desc(AuditLog.id))
    logs = query.offset(skip).limit(limit).all()
    
    pages = (total + limit - 1) // limit if limit > 0 else 1
    
    return {
        "data": logs,
        "pagination": {
            "total": total,
            "page": skip // limit + 1 if limit > 0 else 1,
            "size": limit,
            "pages": pages
        }
    }
