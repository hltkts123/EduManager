from sqlalchemy import Column, Integer, String, DateTime
from datetime import datetime, timedelta

from .base import BaseModel

class OutlookOAuthState(BaseModel):
    __tablename__ = "outlook_oauth_states"

    state = Column(String(255), unique=True, index=True, nullable=False)
    user_id = Column(Integer, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    consumed_at = Column(DateTime, nullable=True)
