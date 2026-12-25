from typing import Optional

import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..middleware.auth import get_current_user, get_password_hash
from ..models.user import User
from ..schemas.user import ResetPasswordRequest, UserCreate, UserResponse, UserUpdate
from ..schemas.common import PaginatedResponse
from ..services.audit import record_audit_event
from ..services.user_account import validate_student_assignment, validate_teacher_assignment
from ..services.permissions import (
    PERMISSIONS,
    ROLE_DEFAULTS,
    effective_permissions,
    is_full_admin,
    permission_checker,
    require_full_admin,
    validate_permissions,
)
from ..services.auth_sessions import revoke_user_sessions
from ..utils.time import utc_now


router = APIRouter(
    prefix="/users",
    tags=["users"],
    dependencies=[Depends(permission_checker("MANAGE_USERS"))],
)


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _get_user_or_404(db: Session, user_id: int) -> User:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản.")
    return user


def _active_admin_count(db: Session) -> int:
    return db.query(User).filter(User.role == "admin", User.is_active.is_(True)).count()


def _active_full_admin_count(db: Session) -> int:
    active_admins = db.query(User).filter(User.role == "admin", User.is_active.is_(True)).all()
    return sum(1 for candidate in active_admins if is_full_admin(candidate))


def _check_admin_safety(db: Session, current_user: User, target: User, changes: dict) -> None:
    next_role = changes.get("role", target.role)
    next_active = changes.get("is_active", target.is_active)

    # A restricted administrator must never mutate an admin account or grant/change
    # any role or custom permission set.
    if (
        target.role == "admin"
        or is_full_admin(target)
        or "role" in changes
        or "permissions" in changes
    ):
        require_full_admin(current_user)

    if "permissions" in changes:
        raw_next_perms = changes["permissions"]
        next_permissions = (
            set(validate_permissions(raw_next_perms) or [])
            if raw_next_perms is not None
            else set(ROLE_DEFAULTS.get(next_role, ()))
        )
    elif "role" in changes and next_role != target.role:
        next_permissions = set(ROLE_DEFAULTS.get(next_role, ()))
    else:
        next_permissions = effective_permissions(target)

    if target.id == current_user.id:
        losing_self_admin = (
            next_role != "admin"
            or next_active is False
            or "MANAGE_USERS" not in next_permissions
            or "VIEW_SYSTEM" not in next_permissions
            or (is_full_admin(target) and next_permissions < set(PERMISSIONS))
        )
        if losing_self_admin:
            raise HTTPException(
                status_code=400,
                detail="Bạn không thể tự hạ quyền, tước quyền quản trị hoặc vô hiệu hóa tài khoản đang đăng nhập.",
            )

    removing_admin = target.role == "admin" and target.is_active and (
        next_role != "admin" or next_active is False
    )
    if removing_admin and _active_admin_count(db) <= 1:
        raise HTTPException(
            status_code=400,
            detail="Không thể hạ quyền hoặc vô hiệu hóa quản trị viên cuối cùng.",
        )

    removing_full_admin = (
        is_full_admin(target)
        and target.is_active
        and (
            next_role != "admin"
            or next_active is False
            or next_permissions < set(PERMISSIONS)
        )
    )
    if removing_full_admin and _active_full_admin_count(db) <= 1:
        raise HTTPException(
            status_code=400,
            detail="Không thể hạ quyền, tước quyền hoặc vô hiệu hóa quản trị viên toàn quyền cuối cùng.",
        )


def _check_duplicate_fields(db: Session, values: dict, target_id: Optional[int] = None) -> None:
    if "email" in values and values["email"] is not None:
        normalized_email = str(values["email"]).strip().lower()
        query = db.query(User).filter(func.lower(User.email) == normalized_email)
        if target_id is not None:
            query = query.filter(User.id != target_id)
        if query.first():
            raise HTTPException(status_code=400, detail="Email đã được sử dụng.")


@router.get("", response_model=PaginatedResponse[UserResponse])
@router.get("/", response_model=PaginatedResponse[UserResponse])
def list_users(
    search: Optional[str] = None,
    role: Optional[str] = None,
    is_active: Optional[bool] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    query = db.query(User)
    if search and search.strip():
        term = f"%{_escape_like(search.strip())}%"
        query = query.filter(
            or_(
                User.username.ilike(term, escape="\\"),
                User.email.ilike(term, escape="\\"),
                User.full_name.ilike(term, escape="\\"),
            )
        )
    if role:
        query = query.filter(User.role == role)
    if is_active is not None:
        query = query.filter(User.is_active.is_(is_active))

    total = query.count()
    users = query.order_by(User.full_name.asc(), User.id.asc()).offset(skip).limit(limit).all()
    pages = (total + limit - 1) // limit if total else 0
    return {
        "data": users,
        "pagination": {
            "total": total,
            "page": skip // limit + 1,
            "size": limit,
            "pages": pages,
        },
    }


@router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    return _get_user_or_404(db, user_id)


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.role == "admin" or payload.permissions is not None:
        require_full_admin(current_user)
    normalized_username = payload.username.strip().lower()
    if db.query(User).filter(func.lower(User.username) == normalized_username).first():
        raise HTTPException(status_code=400, detail="Tên đăng nhập đã tồn tại.")
    _check_duplicate_fields(db, {"email": payload.email})
    teacher_id = validate_teacher_assignment(
        db,
        role=payload.role,
        teacher_id=payload.teacher_id,
    )
    student_id = validate_student_assignment(
        db,
        role=payload.role,
        student_id=payload.student_id,
    )

    new_user = User(
        username=normalized_username,
        email=str(payload.email).strip().lower(),
        full_name=payload.full_name,
        role=payload.role,
        teacher_id=teacher_id,
        student_id=student_id,
        is_active=payload.is_active,
        password_hash=get_password_hash(payload.password),
        permissions_json=(json.dumps(validate_permissions(payload.permissions), ensure_ascii=False) if payload.permissions is not None else None),
        password_changed_at=utc_now(),
    )
    try:
        db.add(new_user)
        db.flush()
        record_audit_event(
            db,
            current_user,
            "user.create",
            "user",
            new_user.id,
            f"Tạo tài khoản {new_user.username}",
            {"role": new_user.role, "is_active": new_user.is_active},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Tên đăng nhập hoặc email đã tồn tại.")
    db.refresh(new_user)
    return new_user


@router.put("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    payload: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target = _get_user_or_404(db, user_id)
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return target

    _check_admin_safety(db, current_user, target, changes)
    next_role = changes.get("role", target.role)
    if next_role != "teacher" and "teacher_id" not in changes:
        changes["teacher_id"] = None
    if next_role != "parent" and "student_id" not in changes:
        changes["student_id"] = None
    # Keep legacy teacher accounts without a link editable for unrelated
    # changes. A link is required whenever the role/link itself is changed;
    # the create endpoint always requires it for a new teacher account.
    if next_role != "teacher" or "role" in changes or "teacher_id" in changes:
        validate_teacher_assignment(
            db,
            role=next_role,
            teacher_id=changes.get("teacher_id", target.teacher_id),
            existing_user_id=target.id,
        )
    if next_role != "parent" or "role" in changes or "student_id" in changes:
        validate_student_assignment(
            db,
            role=next_role,
            student_id=changes.get("student_id", target.student_id),
        )
    _check_duplicate_fields(db, changes, target.id)
    role_changed = "role" in changes and changes["role"] != target.role
    if "permissions" in changes:
        configured_permissions = validate_permissions(changes.pop("permissions"))
        changes["permissions_json"] = (
            json.dumps(configured_permissions, ensure_ascii=False)
            if configured_permissions is not None
            else None
        )
    elif role_changed and target.permissions_json is not None:
        # Never carry stale custom permissions across a role change unless
        # explicitly supplied in the same update payload.
        changes["permissions_json"] = None

    old_values = {
        key: getattr(target, key)
        for key in changes
        if key != "password" and hasattr(target, key)
    }
    for field, value in changes.items():
        if field == "password":
            target.password_hash = get_password_hash(value)
            target.password_changed_at = utc_now()
        else:
            setattr(target, field, str(value).strip().lower() if field == "email" else value)

    try:
        record_audit_event(
            db,
            current_user,
            "user.update",
            "user",
            target.id,
            f"Cập nhật tài khoản {target.username}",
            {
                "updated_fields": list(changes.keys()),
                "old_values": old_values,
                "password_changed": "password" in changes,
            },
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Email đã được sử dụng.")
    db.refresh(target)
    should_revoke_sessions = (
        "password" in changes
        or ("is_active" in changes and target.is_active is False)
        or role_changed
        or "permissions_json" in changes
    )
    if should_revoke_sessions:
        revoke_user_sessions(target.id, db)
    return target


@router.post("/{user_id}/password")
def reset_password(
    user_id: int,
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target = _get_user_or_404(db, user_id)
    if target.role == "admin" or is_full_admin(target):
        require_full_admin(current_user)
    target.password_hash = get_password_hash(payload.password)
    target.password_changed_at = utc_now()
    record_audit_event(
        db,
        current_user,
        "user.password_reset",
        "user",
        target.id,
        f"Đặt lại mật khẩu tài khoản {target.username}",
    )
    db.commit()
    revoke_user_sessions(target.id, db)
    return {"message": "Đặt lại mật khẩu thành công."}


@router.post("/{user_id}/unlock")
def unlock_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Clear a temporary login lock without changing the account password."""
    target = _get_user_or_404(db, user_id)
    if target.role == "admin" or is_full_admin(target):
        require_full_admin(current_user)
    target.failed_login_attempts = 0
    target.locked_until = None
    record_audit_event(
        db,
        current_user,
        "user.unlock",
        "user",
        target.id,
        f"Mở khóa tài khoản {target.username}",
    )
    db.commit()
    return {"message": "Đã mở khóa tài khoản.", "user_id": target.id}
