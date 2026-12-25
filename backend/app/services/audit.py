import json
from sqlalchemy.orm import Session
from app.models.audit import AuditLog
from app.models.user import User

def record_audit_event(
    db: Session,
    user: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None = None,
    summary: str | None = None,
    metadata: dict | None = None
) -> None:
    """
    Records an audit event in the current database transaction.
    This does NOT commit on its own; it relies on the calling transaction.
    """
    metadata_json = None
    if metadata is not None:
        try:
            # We don't want to fail the whole transaction if serialization fails
            metadata_json = json.dumps(metadata, ensure_ascii=False)
        except Exception:
            metadata_json = '{"error": "metadata serialization failed"}'

    log = AuditLog(
        user_id=user.id if user else None,
        username=user.username if user else None,
        role=user.role if user else None,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary,
        metadata_json=metadata_json
    )
    db.add(log) 
