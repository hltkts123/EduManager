import math
from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _require_finite_money(value: Optional[float], *, field_label: str, allow_none: bool = False) -> Optional[float]:
    if value is None:
        if allow_none:
            return None
        raise ValueError(f"{field_label} không được để trống")
    try:
        numeric = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field_label} không hợp lệ") from exc
    if not math.isfinite(numeric):
        raise ValueError(f"{field_label} phải là số hữu hạn hợp lệ")
    return numeric


class InvoiceBase(BaseModel):
    student_id: int
    class_id: int
    period: str
    base_amount: float = Field(..., ge=0, description="Số tiền học phí không được âm")
    discount: Optional[float] = Field(default=0.0, ge=0, description="Số tiền giảm giá không được âm")
    surcharge: Optional[float] = Field(default=0.0, ge=0, description="Số tiền phụ phí không được âm")
    due_date: Optional[date] = None
    notes: Optional[str] = None

    @field_validator("base_amount")
    @classmethod
    def validate_base_amount_finite(cls, v: float) -> float:
        return float(_require_finite_money(v, field_label="Số tiền học phí"))

    @field_validator("discount", "surcharge")
    @classmethod
    def validate_optional_amounts_finite(cls, v: Optional[float]) -> float:
        val = _require_finite_money(v if v is not None else 0.0, field_label="Số tiền điều chỉnh")
        if val is not None and val < 0:
            raise ValueError("Số tiền giảm giá / phụ phí không được âm")
        return float(val or 0.0)


class InvoiceCreate(InvoiceBase):
    base_amount: float = Field(..., gt=0, description="Số tiền học phí phải lớn hơn 0")
    # None: tính chuẩn (đến hôm nay); 1-31: chốt học phí vào ngày đó (vd: 20)
    cutoff_day: Optional[int] = Field(default=None, ge=1, le=31)

    @model_validator(mode="after")
    def validate_discount_not_exceeding_total(self):
        if self.cutoff_day is None:
            discount = float(self.discount or 0.0)
            surcharge = float(self.surcharge or 0.0)
            if discount > float(self.base_amount) + surcharge:
                raise ValueError("Số tiền giảm giá không được vượt quá học phí cộng phụ phí")
        return self


class InvoiceUpdate(BaseModel):
    base_amount: Optional[float] = Field(default=None, ge=0)
    discount: Optional[float] = Field(default=None, ge=0)
    surcharge: Optional[float] = Field(default=None, ge=0)
    due_date: Optional[date] = None
    notes: Optional[str] = None

    @field_validator("base_amount", "discount", "surcharge")
    @classmethod
    def validate_finite_non_negative(cls, v: Optional[float]) -> Optional[float]:
        if v is None:
            return None
        val = _require_finite_money(v, field_label="Số tiền hóa đơn", allow_none=True)
        if val is not None and val < 0:
            raise ValueError("Số tiền không được âm")
        return val


class InvoiceBulkCreate(BaseModel):
    class_id: Optional[int] = None
    period: str
    base_amount: Optional[float] = None
    amount: Optional[float] = None
    due_date: Optional[date] = None
    notes: Optional[str] = None
    # None: tính chuẩn (đến hôm nay); 1-31: chốt học phí vào ngày đó (vd: 20)
    cutoff_day: Optional[int] = Field(default=None, ge=1, le=31)

    @model_validator(mode="before")
    @classmethod
    def validate_amounts(cls, values):
        if isinstance(values, dict):
            amt = values.get("base_amount")
            if amt is None:
                amt = values.get("amount")
            if amt is not None and amt != "":
                try:
                    amt_float = float(amt)
                except (TypeError, ValueError):
                    raise ValueError("Số tiền học phí không hợp lệ")
                if not math.isfinite(amt_float) or amt_float <= 0:
                    raise ValueError("Số tiền học phí phải lớn hơn 0")
                values["base_amount"] = amt_float
                values["amount"] = amt_float
            else:
                values["base_amount"] = None
                values["amount"] = None
        return values


class InvoiceResponse(BaseModel):
    id: int
    student_id: int
    class_id: int
    period: str
    base_amount: float
    discount: Optional[float] = 0.0
    surcharge: Optional[float] = 0.0
    total_due: float
    total_paid: float
    remaining: float
    due_date: Optional[date] = None
    status: str
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    student_name: Optional[str] = None
    student_code: Optional[str] = None
    class_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class PaymentBase(BaseModel):
    invoice_id: int
    student_id: int
    amount: float
    method: str
    content: Optional[str] = None
    notes: Optional[str] = None


class PaymentCreate(PaymentBase):
    amount: float = Field(..., gt=0, description="Số tiền thanh toán phải lớn hơn 0")

    @field_validator("amount")
    @classmethod
    def validate_amount_finite(cls, v: float) -> float:
        val = float(_require_finite_money(v, field_label="Số tiền thanh toán"))
        if val <= 0:
            raise ValueError("Số tiền thanh toán phải lớn hơn 0")
        return val


class PaymentResponse(PaymentBase):
    id: int
    payment_date: datetime
    recorded_by: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    receipt_number: Optional[str] = None
    external_reference: Optional[str] = None
    provider: Optional[str] = None
    reconciliation_status: str = "manual"
    reconciled_at: Optional[datetime] = None
    student_name: Optional[str] = None
    student_code: Optional[str] = None
    class_id: Optional[int] = None
    class_name: Optional[str] = None
    invoice_period: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
