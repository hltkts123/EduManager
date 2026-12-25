import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.user import User
from ..models.view import SavedView
from ..utils.time import utc_now

router = APIRouter(prefix="/views", tags=["views"])

MAX_VIEWS_PER_USER_MODULE = 50
MAX_VIEW_CONFIG_BYTES = 65_536
ALLOWED_VIEW_MODULES = frozenset({
    "students",
    "classes",
    "teachers",
    "subjects",
    "lessons",
    "timetable",
    "attendance",
    "tuition",
    "payments",
    "debts",
    "reports",
    "users",
    "audit",
    "trash",
})


class SavedViewPayload(BaseModel):
    module: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    config: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = False


def _normalise_payload(payload: SavedViewPayload) -> tuple[str, str, str]:
    module = payload.module.strip()
    name = payload.name.strip()
    if not module or not name:
        raise HTTPException(status_code=422, detail="Mô-đun và tên chế độ xem không được để trống.")
    if module not in ALLOWED_VIEW_MODULES:
        raise HTTPException(status_code=422, detail=f"Mô-đun chế độ xem không hợp lệ: {module}.")
    encoded_config = json.dumps(payload.config, ensure_ascii=False, separators=(",", ":"))
    if len(encoded_config.encode("utf-8")) > MAX_VIEW_CONFIG_BYTES:
        raise HTTPException(status_code=413, detail="Cấu hình chế độ xem vượt quá dung lượng cho phép (64 KB).")
    return module, name, encoded_config


def _to_response(view: SavedView) -> dict[str, Any]:
    try:
        config = json.loads(view.config)
    except (TypeError, ValueError):
        config = {}
    return {
        "id": view.id,
        "module": view.module,
        "name": view.name,
        "config": config,
        "is_default": bool(view.is_default),
        "created_at": view.created_at,
        "updated_at": view.updated_at,
    }


def _clear_module_defaults(db: Session, user_id: int, module: str, except_id: int | None = None) -> None:
    query = db.query(SavedView).filter(
        SavedView.user_id == user_id,
        SavedView.module == module,
        SavedView.is_default.is_(True),
        SavedView.deleted_at.is_(None),
    )
    if except_id is not None:
        query = query.filter(SavedView.id != except_id)
    query.update({SavedView.is_default: False}, synchronize_session=False)


@router.get("/{module}")
def get_views(module: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    module = module.strip()
    if not module:
        raise HTTPException(status_code=422, detail="Mô-đun không được để trống.")
    views = (
        db.query(SavedView)
        .filter(
            SavedView.user_id == current_user.id,
            SavedView.module == module,
            SavedView.deleted_at.is_(None),
        )
        .order_by(SavedView.is_default.desc(), SavedView.name.asc(), SavedView.id.asc())
        .limit(MAX_VIEWS_PER_USER_MODULE)
        .all()
    )
    return [_to_response(view) for view in views]


@router.post("")
@router.post("/")
def create_view(payload: SavedViewPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    module, name, encoded_config = _normalise_payload(payload)
    existing_count = db.query(SavedView).filter(
        SavedView.user_id == current_user.id,
        SavedView.module == module,
        SavedView.deleted_at.is_(None),
    ).count()
    if existing_count >= MAX_VIEWS_PER_USER_MODULE:
        raise HTTPException(status_code=400, detail=f"Bạn chỉ có thể lưu tối đa {MAX_VIEWS_PER_USER_MODULE} chế độ xem cho mỗi phân hệ.")
    duplicate = db.query(SavedView).filter(
        SavedView.user_id == current_user.id,
        SavedView.module == module,
        SavedView.name == name,
        SavedView.deleted_at.is_(None),
    ).first()
    if duplicate:
        raise HTTPException(status_code=409, detail="Tên chế độ xem đã tồn tại trong mô-đun này.")
    if payload.is_default:
        _clear_module_defaults(db, current_user.id, module)
    view = SavedView(
        user_id=current_user.id,
        module=module,
        name=name,
        is_default=payload.is_default,
        config=encoded_config,
    )
    try:
        db.add(view)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tên chế độ xem đã tồn tại trong mô-đun này.")
    db.refresh(view)
    return _to_response(view)


@router.put("/{id}")
def update_view(id: int, payload: SavedViewPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    module, name, encoded_config = _normalise_payload(payload)
    view = db.query(SavedView).filter(
        SavedView.id == id,
        SavedView.user_id == current_user.id,
        SavedView.deleted_at.is_(None),
    ).first()
    if not view:
        raise HTTPException(status_code=404, detail="Không tìm thấy chế độ xem.")
    duplicate = db.query(SavedView).filter(
        SavedView.user_id == current_user.id,
        SavedView.module == module,
        SavedView.name == name,
        SavedView.id != id,
        SavedView.deleted_at.is_(None),
    ).first()
    if duplicate:
        raise HTTPException(status_code=409, detail="Tên chế độ xem đã tồn tại trong mô-đun này.")
    if payload.is_default:
        _clear_module_defaults(db, current_user.id, module, except_id=id)
    view.module = module
    view.name = name
    view.is_default = payload.is_default
    view.config = encoded_config
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tên chế độ xem đã tồn tại trong mô-đun này.")
    db.refresh(view)
    return _to_response(view)


@router.delete("/{id}")
def delete_view(id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    view = db.query(SavedView).filter(
        SavedView.id == id,
        SavedView.user_id == current_user.id,
        SavedView.deleted_at.is_(None),
    ).first()
    if not view:
        raise HTTPException(status_code=404, detail="Không tìm thấy chế độ xem.")
    view.deleted_at = utc_now()
    view.is_default = False
    db.commit()
    return {"ok": True, "id": id}
