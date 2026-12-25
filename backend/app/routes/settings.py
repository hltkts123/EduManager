"""Organization and bank transfer settings routes."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..middleware.auth import get_current_user, role_checker
from ..models.organization_settings import OrganizationSettings
from ..models.user import User
from ..schemas.settings import OrganizationSettingsResponse, OrganizationSettingsUpdate
from ..services.audit import record_audit_event
from ..services.permissions import effective_permissions, permission_checker
from ..utils.time import utc_now

router = APIRouter(prefix="/settings", tags=["settings"])

DEFAULT_ORGANIZATION_SETTINGS = {
    "center_name": "Trung tâm EduManager",
    "hotline": None,
    "address": None,
    "email": None,
    "default_currency": "VND",
    "bank_name": None,
    "bank_account_number": None,
    "bank_account_holder": None,
    "transfer_syntax": "[Mã HS] [Họ tên] HP [Kỳ]",
    "updated_at": None,
}


def get_organization_settings_dict(db: Session) -> dict:
    """Return active organization settings read-only with safe defaults."""
    record = db.query(OrganizationSettings).filter(
        OrganizationSettings.deleted_at.is_(None),
    ).order_by(OrganizationSettings.id.asc()).first()
    if record is None:
        return dict(DEFAULT_ORGANIZATION_SETTINGS)
    return {
        "center_name": record.center_name or DEFAULT_ORGANIZATION_SETTINGS["center_name"],
        "hotline": record.hotline,
        "address": record.address,
        "email": record.email,
        "default_currency": record.default_currency or "VND",
        "bank_name": record.bank_name,
        "bank_account_number": record.bank_account_number,
        "bank_account_holder": record.bank_account_holder,
        "transfer_syntax": record.transfer_syntax or DEFAULT_ORGANIZATION_SETTINGS["transfer_syntax"],
        "updated_at": record.updated_at,
    }


@router.get("/organization", response_model=OrganizationSettingsResponse)
def get_organization_settings(
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    return get_organization_settings_dict(db)


@router.put(
    "/organization",
    response_model=OrganizationSettingsResponse,
    dependencies=[Depends(role_checker(["admin"])), Depends(permission_checker("VIEW_SYSTEM"))],
)
def update_organization_settings(
    payload: OrganizationSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    perms = effective_permissions(current_user)
    if "MANAGE_DATA" not in perms and "MANAGE_TUITION" not in perms:
        raise HTTPException(
            status_code=403,
            detail="Cần quyền MANAGE_DATA hoặc MANAGE_TUITION để cập nhật cấu hình trung tâm và tài khoản ngân hàng.",
        )

    record = db.query(OrganizationSettings).filter(
        OrganizationSettings.deleted_at.is_(None),
    ).order_by(OrganizationSettings.id.asc()).first()
    if record is None:
        record = OrganizationSettings(id=1)
        db.add(record)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            record = db.query(OrganizationSettings).filter(
                OrganizationSettings.deleted_at.is_(None),
            ).order_by(OrganizationSettings.id.asc()).first()
            if record is None:
                record = OrganizationSettings()
                db.add(record)

    record.center_name = payload.center_name
    record.hotline = payload.hotline
    record.address = payload.address
    record.email = payload.email
    record.default_currency = payload.default_currency
    record.bank_name = payload.bank_name
    record.bank_account_number = payload.bank_account_number
    record.bank_account_holder = payload.bank_account_holder
    record.transfer_syntax = payload.transfer_syntax or "[Mã HS] [Họ tên] HP [Kỳ]"
    record.updated_by = current_user.id
    record.updated_at = utc_now()

    db.flush()
    record_audit_event(
        db,
        current_user,
        "settings.organization_update",
        "organization_settings",
        record.id,
        f"Cập nhật thông tin trung tâm: {record.center_name}",
        {
            "center_name": record.center_name,
            "default_currency": record.default_currency,
            "has_bank_account": bool(record.bank_account_number),
        },
    )
    db.commit()
    db.refresh(record)
    return get_organization_settings_dict(db)
