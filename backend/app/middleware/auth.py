from datetime import datetime, timedelta
from typing import Optional
from jose import JWTError, jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from ..config import settings
from ..database import get_db
from ..models.user import User
from ..services.auth_sessions import is_session_family_active
from ..utils.time import to_utc_timestamp, utc_now

import bcrypt
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/login")

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        encoded = plain_password.encode('utf-8')
        if len(encoded) > 72:
            return False
        return bcrypt.checkpw(encoded, hashed_password.encode('utf-8'))
    except Exception:
        return False

def get_password_hash(password: str) -> str:
    encoded = password.encode('utf-8')
    if len(encoded) > 72:
        raise ValueError("Mật khẩu không được vượt quá 72 byte khi mã hóa.")
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(encoded, salt).decode('utf-8')

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    to_encode.setdefault("iat", to_utc_timestamp(utc_now()))
    if expires_delta:
        expire = utc_now() + expires_delta
    else:
        expire = utc_now() + timedelta(minutes=15)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm="HS256")
    return encoded_jwt

def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
        username: str = payload.get("sub")
        if username is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise credentials_exception
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tài khoản đã bị vô hiệu hóa")
    if user.locked_until and user.locked_until > utc_now():
        raise HTTPException(status_code=status.HTTP_423_LOCKED, detail="Tài khoản đang tạm khóa do đăng nhập sai nhiều lần.")
    issued_at = payload.get("iat")
    if issued_at and user.password_changed_at:
        try:
            if float(issued_at) <= to_utc_timestamp(user.password_changed_at):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại.")
        except (TypeError, ValueError):
            raise credentials_exception
    if "sid" in payload:
        sid = payload.get("sid")
        if not isinstance(sid, str) or not sid or not is_session_family_active(db, user.id, sid):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Phiên đăng nhập đã bị thu hồi hoặc hết hiệu lực, vui lòng đăng nhập lại.",
                headers={"WWW-Authenticate": "Bearer"},
            )
    
    from app.logger import user_id_var
    user_id_var.set(str(user.id))
    
    return user

def role_checker(roles: list[str]):
    def check(current_user: User = Depends(get_current_user)):
        if current_user.role not in roles:
            allowed = ", ".join(roles)
            raise HTTPException(
                status_code=403,
                detail=f"Bạn không có quyền thực hiện thao tác này. Vai trò được phép: {allowed}.",
            )
        return current_user
    return check

oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl="auth/login", auto_error=False)

def get_current_user_optional(token: Optional[str] = Depends(oauth2_scheme_optional), db: Session = Depends(get_db)) -> Optional[User]:
    if not token:
        return None
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
        username: str = payload.get("sub")
        if not username:
            return None
    except JWTError:
        return None
    user = db.query(User).filter(User.username == username).first()
    if not user or not user.is_active:
        return None
    if user.locked_until and user.locked_until > utc_now():
        return None
    issued_at = payload.get("iat")
    if issued_at and user.password_changed_at:
        try:
            if float(issued_at) <= to_utc_timestamp(user.password_changed_at):
                return None
        except (TypeError, ValueError):
            return None
    if "sid" in payload:
        sid = payload.get("sid")
        if not isinstance(sid, str) or not sid or not is_session_family_active(db, user.id, sid):
            return None
    from app.logger import user_id_var
    user_id_var.set(str(user.id))
    return user
