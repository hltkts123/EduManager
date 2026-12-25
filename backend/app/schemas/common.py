from pydantic import BaseModel, model_validator
from typing import Generic, TypeVar, List, Optional
from datetime import datetime

import re

T = TypeVar("T")

def validate_phone_number(val: Optional[str]) -> Optional[str]:
    if val is None:
        return None
    val_str = str(val).strip()
    if not val_str:
        return None
    # Reject negative numbers or symbols at the beginning (except '+')
    if not re.match(r'^\+?[0-9][0-9\s.()-]{7,19}$', val_str):
        raise ValueError(f"Số điện thoại '{val_str}' không hợp lệ (phải bắt đầu bằng số hoặc dấu +)")
    digits = re.sub(r'\D', '', val_str)
    if len(digits) < 9 or len(digits) > 15:
        raise ValueError(f"Số điện thoại '{val_str}' phải chứa từ 9 đến 15 chữ số")
    return val_str

class CleanBaseModel(BaseModel):
    @model_validator(mode="before")
    @classmethod
    def clean_empty_strings(cls, values):
        if isinstance(values, dict):
            return {k: (None if (isinstance(v, str) and v.strip() == "") else v) for k, v in values.items()}
        return values


class Pagination(BaseModel):
    total: int
    page: int
    size: int
    pages: int

class PaginatedResponse(BaseModel, Generic[T]):
    data: List[T]
    pagination: Pagination

class SuccessResponse(BaseModel, Generic[T]):
    message: str
    data: Optional[T] = None
