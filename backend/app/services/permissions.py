"""Action-level permissions shared by API guards and account management."""

import json
from typing import Callable

from fastapi import Depends, HTTPException

from ..middleware.auth import get_current_user
from ..models.user import User

PERMISSIONS = {
    "VIEW_DASHBOARD": "Xem tổng quan",
    "VIEW_ACADEMIC": "Xem nghiệp vụ học tập",
    "VIEW_SYSTEM": "Xem cài đặt hệ thống",
    "VIEW_USERS": "Xem tài khoản người dùng",
    "VIEW_OUTLOOK": "Xem đồng bộ Outlook",
    "VIEW_TRASH": "Xem thùng rác",
    "MANAGE_ACADEMIC": "Sửa lớp, học sinh và lịch học",
    "MANAGE_ATTENDANCE": "Điểm danh",
    "VIEW_FINANCIAL": "Xem học phí và báo cáo tài chính",
    "MANAGE_TUITION": "Thu và điều chỉnh học phí",
    "MANAGE_USERS": "Quản lý tài khoản",
    "MANAGE_IMPORT": "Nhập dữ liệu",
    "MANAGE_DATA": "Xuất, nhập và khôi phục dữ liệu",
    "MANAGE_TRASH": "Quản lý thùng rác",
    "VIEW_AUDIT": "Xem nhật ký hệ thống",
    "MANAGE_OUTLOOK": "Đồng bộ Outlook",
}

ROLE_DEFAULTS = {
    "admin": tuple(PERMISSIONS),
    "accountant": ("VIEW_DASHBOARD", "VIEW_FINANCIAL", "MANAGE_TUITION"),
    "teacher": ("VIEW_DASHBOARD", "VIEW_ACADEMIC", "MANAGE_ATTENDANCE"),
    "staff": ("VIEW_DASHBOARD", "VIEW_ACADEMIC", "MANAGE_ACADEMIC", "MANAGE_ATTENDANCE"),
    "parent": ("VIEW_DASHBOARD",),
}


def effective_permissions(user: User) -> set[str]:
    if user.permissions_json:
        try:
            configured = json.loads(user.permissions_json)
            if isinstance(configured, list):
                return {str(item) for item in configured if str(item) in PERMISSIONS}
        except (TypeError, ValueError):
            pass
    return set(ROLE_DEFAULTS.get(user.role, ()))


def is_full_admin(user: User) -> bool:
    """Return whether an administrator can delegate every system permission."""
    return user.role == "admin" and effective_permissions(user) >= set(PERMISSIONS)


def require_full_admin(user: User) -> None:
    if not is_full_admin(user):
        raise HTTPException(
            status_code=403,
            detail="Chỉ quản trị viên toàn quyền mới được cấp hoặc thay đổi quyền quản trị.",
        )


def permission_checker(permission: str) -> Callable:
    def check(current_user: User = Depends(get_current_user)) -> User:
        if permission not in PERMISSIONS:
            raise HTTPException(status_code=500, detail="Quyền hệ thống không hợp lệ.")
        if permission not in effective_permissions(current_user):
            raise HTTPException(status_code=403, detail=f"Bạn chưa được cấp quyền: {PERMISSIONS[permission]}.")
        return current_user

    return check


def validate_permissions(values: list[str] | None) -> list[str] | None:
    if values is None:
        return None
    unknown = sorted(set(values) - set(PERMISSIONS))
    if unknown:
        raise HTTPException(status_code=400, detail=f"Quyền không hợp lệ: {', '.join(unknown)}.")
    return sorted(set(values))
