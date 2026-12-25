from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional, Dict, Any, Tuple, List, Iterable
import calendar
import re
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from ..models.class_ import Class_
from ..models.lesson import Lesson, LessonStudent
from ..models.attendance import Attendance
from ..models.student import Student, StudentClass
from ..models.tuition import TuitionInvoice, TuitionPayment
from ..utils.time import utc_now, vn_today

MONEY_QUANT = Decimal("0.01")


def _to_dec(value: Any) -> Decimal:
    if value is None:
        return Decimal("0.00")
    if isinstance(value, Decimal):
        return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    return Decimal(str(value)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _chunked(values: Iterable, size: int = 500):
    items = list(values)
    for offset in range(0, len(items), size):
        yield items[offset:offset + size]

# ---------------------------------------------------------------------------
# Chốt ngày 20 (cutoff billing) tag helpers
#
# A cutoff invoice carries a structured metadata tag inside its notes so the
# sync engine can recognize it and recalculate with the same billing mode:
#   [CHOT_NGAY_20:cutoff=20,actual=6,proj=3,deduct=1,deduct_amt=100000,deducted_ids=95;96,proj_ids=101;102;108]
# Ids inside a value are separated by ";" because "," separates key/value pairs.
# ---------------------------------------------------------------------------

CUTOFF_TAG_PATTERN = re.compile(r"\[CHOT_NGAY_20:([^\]]*)\]")
_CUTOFF_AUTO_SUFFIX_PATTERN = re.compile(r"Tự động chốt ngày \d+\s*\([^)]*\)")

def parse_period_dates(period: str) -> Tuple[date, date]:
    """
    Parses 'YYYY-MM' into start_date and end_date of that month.
    """
    try:
        parts = period.strip().split("-")
        if len(parts) != 2:
            raise ValueError()
        year = int(parts[0])
        month = int(parts[1])
        _, last_day = calendar.monthrange(year, month)
        return date(year, month, 1), date(year, month, last_day)
    except Exception:
        raise ValueError(f"Định dạng kỳ học phí không hợp lệ: '{period}'. Kỳ học phí phải có dạng 'YYYY-MM'.")

def previous_period(period: str) -> str:
    """Return the 'YYYY-MM' string of the month preceding `period`."""
    start_date, _ = parse_period_dates(period)
    if start_date.month == 1:
        return f"{start_date.year - 1}-12"
    return f"{start_date.year}-{start_date.month - 1:02d}"

def parse_cutoff_tag(notes: Optional[str]) -> Optional[Dict[str, str]]:
    """Parse the [CHOT_NGAY_20:...] metadata tag out of invoice notes.

    Returns a dict of key/value strings, or None when the notes carry no tag.
    """
    if not notes:
        return None
    match = CUTOFF_TAG_PATTERN.search(str(notes))
    if not match:
        return None
    meta: Dict[str, str] = {}
    for chunk in match.group(1).split(","):
        if "=" in chunk:
            key, _, value = chunk.partition("=")
            meta[key.strip()] = value.strip()
    return meta

def _parse_id_list(raw: Optional[str]) -> List[int]:
    """Parse a ';' separated id list from a tag value."""
    if not raw:
        return []
    ids: List[int] = []
    for chunk in str(raw).split(";"):
        chunk = chunk.strip()
        if chunk.isdigit():
            ids.append(int(chunk))
    return ids

def _tag_int(meta: Dict[str, str], key: str, default: int = 0) -> int:
    try:
        return int(str(meta.get(key, "")).strip() or default)
    except (TypeError, ValueError):
        return default

def _tag_float(meta: Dict[str, str], key: str) -> Optional[float]:
    raw = meta.get(key)
    if raw is None or str(raw).strip() == "":
        return None
    try:
        return float(str(raw).strip())
    except (TypeError, ValueError):
        return None

def _format_id_list(ids: Iterable[int]) -> str:
    return ";".join(str(int(i)) for i in sorted(set(ids)))

def _format_amount(value: float) -> str:
    return str(round(float(value or 0.0), 2))

def _period_short_label(period: Optional[str]) -> str:
    """'2026-10' -> 'T10/2026' for human readable notes."""
    if not period:
        return "kỳ trước"
    try:
        year, month = (int(part) for part in period.split("-"))
        return f"T{month}/{year}"
    except (TypeError, ValueError):
        return period

def build_cutoff_notes(
    cutoff: int,
    actual: int,
    projected: int,
    deducted: int,
    deduct_amount: float,
    deducted_ids: Iterable[int],
    projected_ids: Iterable[int],
    suffix: Optional[str] = None,
    unit_price: Optional[float] = None,
) -> str:
    """Build invoice notes with the [CHOT_NGAY_20] metadata tag."""
    parts = [
        f"cutoff={int(cutoff)}",
        f"actual={int(actual)}",
        f"proj={int(projected)}",
        f"deduct={int(deducted)}",
        f"deduct_amt={_format_amount(deduct_amount)}",
        f"deducted_ids={_format_id_list(deducted_ids)}",
        f"proj_ids={_format_id_list(projected_ids)}",
    ]
    if unit_price is not None and float(unit_price) > 0:
        parts.append(f"rate={_format_amount(unit_price)}")
    tag = f"[CHOT_NGAY_20:{','.join(parts)}]"
    text = (suffix or "").strip()
    if not text:
        text = f"Tự động chốt ngày {int(cutoff)}"
    return f"{tag} {text}"

def format_cutoff_suffix(calculation: Dict[str, Any], fee_type: str, prev_period: Optional[str]) -> str:
    """Human readable suffix describing the cutoff composition."""
    unit_word = "tiết" if fee_type == "per_period" else "buổi"
    actual = int(calculation.get("actual_count") or 0)
    projected = int(calculation.get("projected_count") or 0)
    deducted = int(calculation.get("deducted_count") or 0)
    cutoff = int(calculation.get("cutoff_day") or 20)
    text = f"Tự động chốt ngày {cutoff} ({actual} {unit_word} đã học + {projected} {unit_word} dự kiến"
    if deducted:
        text += f" - {deducted} {unit_word} nghỉ có phép {_period_short_label(prev_period)}"
    text += ")"
    return text

def strip_cutoff_notes(notes: Optional[str]) -> str:
    """Remove the tag and the auto suffix, keeping any user-entered text."""
    if not notes:
        return ""
    text = CUTOFF_TAG_PATTERN.sub("", str(notes))
    text = _CUTOFF_AUTO_SUFFIX_PATTERN.sub("", text)
    return text.strip()

def _normalize_cutoff_day(cutoff_day: Any) -> int:
    """Validate the cutoff day parameter; raise ValueError when invalid."""
    if isinstance(cutoff_day, bool):
        raise ValueError("Ngày chốt học phí phải là số nguyên từ 1 đến 31.")
    if isinstance(cutoff_day, str) and cutoff_day.strip().isdigit():
        cutoff_day = int(cutoff_day.strip())
    if not isinstance(cutoff_day, int) or not (1 <= cutoff_day <= 31):
        raise ValueError("Ngày chốt học phí phải là số nguyên từ 1 đến 31.")
    return cutoff_day

def validate_periods_value(val: Any, is_required: bool = False) -> Optional[int]:
    """
    Validates periods value:
    - If required (e.g. class fee_type is per_period) and missing: raises HTTPException 400
    - If provided, must be an integer >= 1.
    - Disallows 0, negative, float/decimal, non-numeric strings, booleans.
    """
    from fastapi import HTTPException
    
    if val is None or val == "":
        if is_required:
            raise HTTPException(
                status_code=400,
                detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
            )
        return None
    
    if isinstance(val, bool):
        raise HTTPException(
            status_code=400,
            detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
        )

    if isinstance(val, float):
        raise HTTPException(
            status_code=400,
            detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
        )

    if isinstance(val, str):
        val_str = val.strip()
        if not val_str:
            if is_required:
                raise HTTPException(
                    status_code=400,
                    detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
                )
            return None
        if not val_str.isdigit():
            raise HTTPException(
                status_code=400,
                detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
            )
        int_val = int(val_str)
        if int_val < 1:
            raise HTTPException(
                status_code=400,
                detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
            )
        return int_val

    if isinstance(val, int):
        if val < 1:
            raise HTTPException(
                status_code=400,
                detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
            )
        return val

    raise HTTPException(
        status_code=400,
        detail="Số tiết phải là số nguyên lớn hơn hoặc bằng 1."
    )

def _parse_lesson_periods(lesson: Lesson, cls: Class_) -> int:
    """Validate lesson.periods for per_period billing and return it as int >= 1."""
    is_valid = False
    p_val = None
    if lesson.periods is not None and not isinstance(lesson.periods, bool):
        try:
            if isinstance(lesson.periods, float):
                is_valid = False
            elif isinstance(lesson.periods, int) and lesson.periods >= 1:
                p_val = lesson.periods
                is_valid = True
            elif isinstance(lesson.periods, str) and lesson.periods.strip().isdigit() and int(lesson.periods.strip()) >= 1:
                p_val = int(lesson.periods.strip())
                is_valid = True
        except (ValueError, TypeError):
            is_valid = False

    if not is_valid or p_val is None:
        formatted_date = lesson.date.strftime("%d/%m/%Y")
        class_desc = f"{cls.code} - {cls.name}" if cls.code else cls.name
        periods_display = repr(lesson.periods) if lesson.periods is not None else "trống"
        raise ValueError(
            f"Không thể tính học phí theo tiết.\n"
            f"Buổi học ngày {formatted_date} (ID: {lesson.id}) của lớp {class_desc} chưa có số tiết hợp lệ (periods={periods_display}).\n"
            f"Vui lòng cập nhật periods là số nguyên >= 1."
        )
    return p_val

def _dedupe_and_filter_orphan_makeups(db: Session, lessons: List[Lesson]) -> List[Lesson]:
    """Deduplicate lessons by id and drop makeup lessons whose original is gone (batched)."""
    deduped = list({lesson.id: lesson for lesson in lessons}.values())
    orig_ids = {lesson.makeup_for_lesson_id for lesson in deduped if lesson.makeup_for_lesson_id is not None}
    active_orig_ids: set[int] = set()
    for chunk in _chunked(orig_ids):
        active_orig_ids.update(
            row[0]
            for row in db.query(Lesson.id).filter(
                Lesson.id.in_(chunk),
                Lesson.deleted_at.is_(None),
            ).all()
        )
    valid: List[Lesson] = []
    for lesson in deduped:
        if lesson.makeup_for_lesson_id is not None and lesson.makeup_for_lesson_id not in active_orig_ids:
            continue
        valid.append(lesson)
    return valid

def _sum_charge_units(lessons: List[Lesson], fee_type: str, cls: Class_) -> int:
    """Billable units of a lesson list: session count or total periods."""
    if fee_type == "per_session":
        return len(lessons)
    return sum(_parse_lesson_periods(lesson, cls) for lesson in lessons)

def _collect_deducted_lesson_ids(db: Session, student_id: int) -> set:
    """Lesson ids already compensated on any active invoice of the student."""
    deducted: set = set()
    invoice_notes = db.query(TuitionInvoice.notes).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.deleted_at.is_(None),
    ).all()
    for (notes,) in invoice_notes:
        meta = parse_cutoff_tag(notes)
        if meta:
            deducted.update(_parse_id_list(meta.get("deducted_ids")))
    return deducted

def _calculate_cutoff_tuition(
    db: Session,
    student_id: int,
    cls: Class_,
    fee_type: str,
    unit_price: Optional[float],
    period: str,
    start_date: date,
    end_date: date,
    cutoff_day: Any,
) -> Dict[str, Any]:
    """Tuition engine for the 'chốt ngày 20' billing mode.

    Three phases:
      1. Actual sessions (01 -> cutoff): present/late attendance.
      2. Projected sessions (cutoff+1 -> end of month): scheduled lessons the
         student is a member of, excluding cancelled/makeup-nonmember/pre-marked
         absent lessons.
      3. Excused-absence deduction: excused sessions in the previous period's
         projection window that were billed as projected and never deducted.
    """
    cutoff_day = _normalize_cutoff_day(cutoff_day)
    cutoff_date = date(end_date.year, end_date.month, min(cutoff_day, end_date.day))
    unit_word = "tiết" if fee_type == "per_period" else "buổi"
    price_dec = _to_dec(unit_price or 0)

    # ---- Phase 1: actual attended sessions (01 -> cutoff) ----
    raw_actual = (
        db.query(Lesson)
        .join(Attendance, Attendance.lesson_id == Lesson.id)
        .filter(
            Lesson.class_id == cls.id,
            Lesson.deleted_at.is_(None),
            Lesson.status != "cancelled",
            Lesson.date >= start_date,
            Lesson.date <= cutoff_date,
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None),
            Attendance.status.in_(["present", "late"]),
        )
        .all()
    )
    actual_lessons = _dedupe_and_filter_orphan_makeups(db, raw_actual)
    actual_units = _sum_charge_units(actual_lessons, fee_type, cls)

    # ---- Phase 2: projected scheduled sessions (cutoff+1 -> end of month) ----
    projected_candidates = (
        db.query(Lesson)
        .filter(
            Lesson.class_id == cls.id,
            Lesson.deleted_at.is_(None),
            Lesson.status.notin_(["cancelled", "rescheduled"]),
            Lesson.date > cutoff_date,
            Lesson.date <= end_date,
        )
        .order_by(Lesson.date.asc(), Lesson.start_time.asc(), Lesson.id.asc())
        .all()
    )

    candidate_ids = [lesson.id for lesson in projected_candidates]
    lesson_student_ids: set = set()
    for chunk in _chunked(candidate_ids):
        lesson_student_ids.update(
            row[0]
            for row in db.query(LessonStudent.lesson_id).filter(
                LessonStudent.student_id == student_id,
                LessonStudent.deleted_at.is_(None),
                LessonStudent.lesson_id.in_(chunk),
            ).all()
        )
    has_active_enrollment = db.query(StudentClass.id).filter(
        StudentClass.student_id == student_id,
        StudentClass.class_id == cls.id,
        StudentClass.status == "active",
        StudentClass.deleted_at.is_(None),
    ).first() is not None

    attendance_by_lesson: Dict[int, str] = {}
    for chunk in _chunked(candidate_ids):
        attendance_rows = db.query(Attendance).filter(
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None),
            Attendance.lesson_id.in_(chunk),
        ).order_by(Attendance.id.desc()).all()
        for attendance in attendance_rows:
            attendance_by_lesson.setdefault(attendance.lesson_id, attendance.status)

    # Batch-load original lessons for projected makeups (avoids N+1 queries)
    proj_orig_ids = {
        lesson.makeup_for_lesson_id
        for lesson in projected_candidates
        if lesson.makeup_for_lesson_id is not None
    }
    active_proj_orig_ids: set[int] = set()
    for chunk in _chunked(proj_orig_ids):
        active_proj_orig_ids.update(
            row[0]
            for row in db.query(Lesson.id).filter(
                Lesson.id.in_(chunk),
                Lesson.deleted_at.is_(None),
            ).all()
        )

    # Sessions already compensated on another invoice must stay billed here
    # (they were charged as projected; the credit lives on the next invoice).
    deducted_ids = _collect_deducted_lesson_ids(db, student_id)

    projected_lessons: List[Lesson] = []
    for lesson in projected_candidates:
        if lesson.makeup_for_lesson_id is not None:
            if lesson.makeup_for_lesson_id not in active_proj_orig_ids:
                continue
            if lesson.id not in lesson_student_ids:
                continue
        elif lesson.id not in lesson_student_ids and not has_active_enrollment:
            continue
        recorded_status = attendance_by_lesson.get(lesson.id)
        if recorded_status in ("absent", "excused"):
            if recorded_status == "excused" and lesson.id in deducted_ids:
                pass  # already billed and compensated elsewhere: keep it
            else:
                continue
        projected_lessons.append(lesson)
    projected_units = _sum_charge_units(projected_lessons, fee_type, cls)
    projected_ids = [lesson.id for lesson in projected_lessons]

    # ---- Phase 3: excused-absence deduction from the previous period ----
    deducted_units = 0
    deduction_amount_dec = Decimal("0.00")
    newly_deducted_ids: List[int] = []
    prev_period = previous_period(period)
    _, prev_end = parse_period_dates(prev_period)
    prev_invoices = db.query(TuitionInvoice).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.class_id == cls.id,
        TuitionInvoice.period == prev_period,
        TuitionInvoice.deleted_at.is_(None),
    ).order_by(TuitionInvoice.id.asc()).all()
    prev_meta = None
    prev_invoice_obj: Optional[TuitionInvoice] = None
    for prev_invoice in prev_invoices:
        parsed_meta = parse_cutoff_tag(prev_invoice.notes)
        if parsed_meta:
            prev_meta = parsed_meta
            prev_invoice_obj = prev_invoice
            break

    if prev_meta:
        prev_cutoff_day = _tag_int(prev_meta, "cutoff", cutoff_day) or cutoff_day
        prev_projected_ids = set(_parse_id_list(prev_meta.get("proj_ids")))
        window_start_day = prev_cutoff_day + 1
        if prev_projected_ids and window_start_day <= prev_end.day:
            prev_window_start = date(prev_end.year, prev_end.month, window_start_day)
            raw_excused: List[Lesson] = []
            for chunk in _chunked(prev_projected_ids):
                raw_excused.extend(
                    db.query(Lesson)
                    .join(Attendance, Attendance.lesson_id == Lesson.id)
                    .filter(
                        Lesson.id.in_(chunk),
                        Lesson.class_id == cls.id,
                        Lesson.deleted_at.is_(None),
                        Lesson.status.notin_(["cancelled", "rescheduled"]),
                        Lesson.date >= prev_window_start,
                        Lesson.date <= prev_end,
                        Attendance.student_id == student_id,
                        Attendance.deleted_at.is_(None),
                        Attendance.status == "excused",
                    )
                    .all()
                )
            excused_lessons = _dedupe_and_filter_orphan_makeups(db, raw_excused)
            deductible = [
                lesson
                for lesson in excused_lessons
                if lesson.id in prev_projected_ids and lesson.id not in deducted_ids
            ]
            deducted_units = _sum_charge_units(deductible, fee_type, cls)
            prev_tag_rate = _tag_float(prev_meta, "rate")
            deduct_price_dec = _to_dec(prev_tag_rate) if (prev_tag_rate is not None and prev_tag_rate > 0) else price_dec
            deduction_amount_dec = (Decimal(deducted_units) * deduct_price_dec).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            newly_deducted_ids = [lesson.id for lesson in deductible]

    chargeable_count = actual_units + projected_units
    actual_amount_dec = (Decimal(actual_units) * price_dec).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    projected_amount_dec = (Decimal(projected_units) * price_dec).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    calc_amt_dec = (Decimal(chargeable_count) * price_dec).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    basis = f"Chốt ngày {cutoff_day}: {actual_units} {unit_word} đã học + {projected_units} {unit_word} dự kiến"
    if deducted_units:
        basis += f" - {deducted_units} {unit_word} nghỉ có phép {_period_short_label(prev_period)}"
    return {
        "fee_type": fee_type,
        "unit_price": unit_price,
        "chargeable_count": chargeable_count,
        "calculated_amount": float(calc_amt_dec),
        "calculation_basis": basis,
        "billing_mode": "cutoff_20",
        "cutoff_day": cutoff_day,
        "cutoff_date": cutoff_date.isoformat(),
        "actual_count": actual_units,
        "projected_count": projected_units,
        "deducted_count": deducted_units,
        "actual_amount": float(actual_amount_dec),
        "projected_amount": float(projected_amount_dec),
        "deduction_amount": float(deduction_amount_dec),
        "deducted_lesson_ids": newly_deducted_ids,
        "projected_lesson_ids": projected_ids,
    }

def calculate_student_tuition(
    db: Session,
    student_id: int,
    cls: Class_,
    period: str,
    custom_base_amount: Optional[float] = None,
    cutoff_day: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Unified tuition fee calculation engine.
    Supports:
      - 'monthly' (fixed monthly fee)
      - 'per_session' (actual attended sessions)
      - 'per_period' (actual attended periods based on lesson.periods)
    With cutoff_day (e.g. 20), variable fees are billed for the whole month:
    attended sessions up to the cutoff day plus projected sessions from the
    timetable until month end, minus the excused-absence deduction carried
    over from the previous period.
    """
    fee_type = cls.fee_type or "monthly"

    if cutoff_day is not None:
        _normalize_cutoff_day(cutoff_day)

    # Determine unit price: custom override takes precedence over class default_fee
    unit_price: Optional[float] = None
    if custom_base_amount is not None and float(custom_base_amount) > 0:
        unit_price = float(custom_base_amount)
    elif cls.default_fee is not None and float(cls.default_fee) > 0:
        unit_price = float(cls.default_fee)

    if fee_type == "monthly":
        chargeable_count = 1
        calc_amt = unit_price if unit_price is not None else 0.0
        basis = "Cố định theo tháng"
        return {
            "fee_type": "monthly",
            "unit_price": unit_price,
            "chargeable_count": chargeable_count,
            "calculated_amount": float(calc_amt),
            "calculation_basis": basis,
        }

    # For per_session and per_period, query attended lessons within period
    start_date, end_date = parse_period_dates(period)

    if cutoff_day is not None:
        return _calculate_cutoff_tuition(
            db,
            student_id=student_id,
            cls=cls,
            fee_type=fee_type,
            unit_price=unit_price,
            period=period,
            start_date=start_date,
            end_date=end_date,
            cutoff_day=cutoff_day,
        )

    # Query lessons attended by student in period
    raw_lessons = (
        db.query(Lesson)
        .join(Attendance, Attendance.lesson_id == Lesson.id)
        .filter(
            Lesson.class_id == cls.id,
            Lesson.deleted_at.is_(None),
            Lesson.status != "cancelled",
            Lesson.date >= start_date,
            Lesson.date <= end_date,
            Lesson.date <= vn_today(),
            Attendance.student_id == student_id,
            Attendance.deleted_at.is_(None),
            Attendance.status.in_(["present", "late"])
        )
        .all()
    )

    # Deduplicate lessons by id in case of multiple attendance records
    deduped_lessons = _dedupe_and_filter_orphan_makeups(db, raw_lessons)
    unit_price_dec = _to_dec(unit_price or 0)

    if fee_type == "per_session":
        chargeable_count = len(deduped_lessons)
        calc_amt = (unit_price_dec * Decimal(chargeable_count)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        basis = f"{chargeable_count} buổi học (present/late)"
        return {
            "fee_type": "per_session",
            "unit_price": unit_price,
            "chargeable_count": chargeable_count,
            "calculated_amount": float(calc_amt),
            "calculation_basis": basis,
        }

    elif fee_type == "per_period":
        total_periods = sum(_parse_lesson_periods(l, cls) for l in deduped_lessons)

        chargeable_count = total_periods
        calc_amt = (unit_price_dec * Decimal(total_periods)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        basis = f"{total_periods} tiết học"
        return {
            "fee_type": "per_period",
            "unit_price": unit_price,
            "chargeable_count": chargeable_count,
            "calculated_amount": float(calc_amt),
            "calculation_basis": basis,
        }

    else:
        # Fallback to monthly
        chargeable_count = 1
        calc_amt = unit_price if unit_price is not None else 0.0
        basis = "Cố định theo tháng"
        return {
            "fee_type": fee_type,
            "unit_price": unit_price,
            "chargeable_count": chargeable_count,
            "calculated_amount": float(calc_amt),
            "calculation_basis": basis,
        }


def _refresh_invoice_totals(invoice: TuitionInvoice, db: Session) -> None:
    """Keep denormalized payment totals consistent using Decimal math."""
    payment_rows = db.query(TuitionPayment.amount).filter(
        TuitionPayment.invoice_id == invoice.id,
        TuitionPayment.deleted_at.is_(None),
    ).all()
    total_paid = sum((_to_dec(row[0]) for row in payment_rows), Decimal("0.00")).quantize(
        MONEY_QUANT, rounding=ROUND_HALF_UP
    )
    total_due = _to_dec(invoice.total_due)
    remaining = (total_due - total_paid).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    invoice.total_paid = total_paid
    invoice.remaining = remaining
    if remaining <= Decimal("0.00"):
        invoice.status = "paid"
    elif total_paid > Decimal("0.00"):
        invoice.status = "partial"
    else:
        invoice.status = "unpaid"


def _merge_active_invoice_duplicates(
    db: Session,
    student_id: int,
    class_id: int,
    period: str,
) -> Optional[TuitionInvoice]:
    """Keep one active invoice for a student/class/period and preserve payments."""
    invoices = db.query(TuitionInvoice).filter(
        TuitionInvoice.student_id == student_id,
        TuitionInvoice.class_id == class_id,
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
    ).order_by(TuitionInvoice.id.asc()).all()
    if not invoices:
        return None
    if len(invoices) == 1:
        return invoices[0]

    # Prefer the invoice that already has payments; otherwise retain the
    # oldest invoice so its identity remains stable for the user.
    canonical = next(
        (
            invoice
            for invoice in invoices
            if db.query(TuitionPayment.id).filter(
                TuitionPayment.invoice_id == invoice.id,
                TuitionPayment.deleted_at.is_(None),
            ).first()
        ),
        invoices[0],
    )

    for duplicate in invoices:
        if duplicate.id == canonical.id:
            continue
        db.query(TuitionPayment).filter(
            TuitionPayment.invoice_id == duplicate.id,
            TuitionPayment.deleted_at.is_(None),
        ).update(
            {TuitionPayment.invoice_id: canonical.id},
            synchronize_session=False,
        )
        duplicate.deleted_at = utc_now()

    _refresh_invoice_totals(canonical, db)
    return canonical


def repair_duplicate_tuition_invoices(
    db: Session,
    period: Optional[str] = None,
    class_id: Optional[int] = None,
) -> int:
    """Repair legacy/race-created duplicate active invoices."""
    query = db.query(
        TuitionInvoice.student_id,
        TuitionInvoice.class_id,
        TuitionInvoice.period,
    ).filter(TuitionInvoice.deleted_at.is_(None))
    if period:
        query = query.filter(TuitionInvoice.period == period)
    if class_id:
        query = query.filter(TuitionInvoice.class_id == class_id)

    duplicate_keys = query.group_by(
        TuitionInvoice.student_id,
        TuitionInvoice.class_id,
        TuitionInvoice.period,
    ).having(func.count(TuitionInvoice.id) > 1).all()

    repaired = 0
    for student_id, invoice_class_id, invoice_period in duplicate_keys:
        invoices = db.query(TuitionInvoice.id).filter(
            TuitionInvoice.student_id == student_id,
            TuitionInvoice.class_id == invoice_class_id,
            TuitionInvoice.period == invoice_period,
            TuitionInvoice.deleted_at.is_(None),
        ).count()
        _merge_active_invoice_duplicates(db, student_id, invoice_class_id, invoice_period)
        repaired += max(0, invoices - 1)
    return repaired


def _derive_cutoff_unit_price(meta: Dict[str, str], invoice: Optional[TuitionInvoice]) -> Optional[float]:
    """Recover the effective unit price of a cutoff invoice from its own tag.

    The tag stores the billed actual/projected unit counts, so dividing the
    persisted base_amount by them keeps a manually overridden unit price stable
    across syncs instead of silently reverting to the class default fee.
    """
    if invoice is None:
        return None
    actual = _tag_int(meta, "actual", 0)
    projected = _tag_int(meta, "proj", 0)
    total_units = actual + projected
    if total_units <= 0:
        return None
    base_amount = float(invoice.base_amount or 0)
    if base_amount <= 0:
        return None
    return base_amount / total_units


def sync_student_tuition_invoice(
    db: Session,
    student_id: int,
    class_id: int,
    period: str,
    due_date: Optional[date] = None,
) -> Optional[TuitionInvoice]:
    """
    Create or update the student's invoice for one class and month.

    Monthly classes are generated for every active enrollment. Per-session and
    per-period classes are generated only after at least one present/late
    attendance record exists. Re-running this function is safe and updates the
    amount after attendance is corrected.

    Invoices tagged [CHOT_NGAY_20] keep their cutoff billing mode: the sync
    recalculates with the same cutoff day, refreshing the attended part while
    preserving the projected part and the previous-period deduction.
    """
    cls = db.query(Class_).filter(
        Class_.id == class_id,
        Class_.deleted_at.is_(None),
    ).first()
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.deleted_at.is_(None),
    ).first()
    if not cls or not student:
        return None

    # Legacy records without an explicit fee type keep the old manual billing
    # behavior; only configured fee types participate in automatic syncing.
    if cls.fee_type not in {"monthly", "per_session", "per_period"}:
        return None

    invoice = _merge_active_invoice_duplicates(db, student_id, class_id, period)

    # Freeze already-paid invoices during automatic attendance/lesson sync (P0-4):
    # - Prevents silent reopening/corruption of settled receipts.
    # - Preserves original cutoff proj_ids so post-cutoff excused absences remain
    #   eligible for automatic deduction on the next period's invoice.
    if invoice is not None:
        payment_rows = db.query(TuitionPayment.amount).filter(
            TuitionPayment.invoice_id == invoice.id,
            TuitionPayment.deleted_at.is_(None),
        ).all()
        existing_paid_dec = sum((_to_dec(row[0]) for row in payment_rows), Decimal("0.00")).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        existing_due_dec = _to_dec(invoice.total_due or 0)
        if existing_paid_dec > Decimal("0.00") and existing_paid_dec >= existing_due_dec:
            _refresh_invoice_totals(invoice, db)
            return invoice

    # Anti-overwrite: an invoice billed with the cutoff mode must stay in that
    # mode, otherwise opening the tuition page would silently strip the
    # projected and deduction parts back down to attended-only billing.
    cutoff_meta = parse_cutoff_tag(invoice.notes) if invoice is not None else None
    is_cutoff = cutoff_meta is not None and cls.fee_type in {"per_session", "per_period"}
    if is_cutoff and cutoff_meta is not None:
        tag_cutoff = _tag_int(cutoff_meta, "cutoff", 20) or 20
        calculation = calculate_student_tuition(
            db,
            student_id,
            cls,
            period,
            custom_base_amount=_derive_cutoff_unit_price(cutoff_meta, invoice),
            cutoff_day=tag_cutoff,
        )
    else:
        calculation = calculate_student_tuition(db, student_id, cls, period)

    fee_type = calculation["fee_type"]
    calculated_amount_dec = _to_dec(calculation["calculated_amount"])
    has_chargeable_attendance = calculation["chargeable_count"] > 0
    should_have_invoice = fee_type == "monthly" or has_chargeable_attendance

    # Do not create an empty variable-fee invoice before the student attends.
    if not should_have_invoice and not invoice:
        return None

    if not should_have_invoice and invoice:
        # If no payment exists, remove the now-empty automatically generated
        # charge. A paid/partially paid invoice cannot be reduced below money
        # already collected; preserve it as a paid historical record instead.
        payment_rows = db.query(TuitionPayment.amount).filter(
            TuitionPayment.invoice_id == invoice.id,
            TuitionPayment.deleted_at.is_(None),
        ).all()
        paid_dec = sum((_to_dec(row[0]) for row in payment_rows), Decimal("0.00")).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        if paid_dec <= Decimal("0.00"):
            invoice.deleted_at = utc_now()
            return invoice
        calculated_amount_dec = paid_dec

    if calculated_amount_dec <= Decimal("0.00"):
        return None

    if invoice is None:
        start_date, end_date = parse_period_dates(period)
        invoice = TuitionInvoice(
            student_id=student_id,
            class_id=class_id,
            period=period,
            base_amount=calculated_amount_dec,
            discount=Decimal("0.00"),
            surcharge=Decimal("0.00"),
            total_due=calculated_amount_dec,
            total_paid=Decimal("0.00"),
            remaining=calculated_amount_dec,
            due_date=due_date or end_date,
            notes=f"Tự động theo điểm danh ({calculation['calculation_basis']})",
            status="unpaid",
        )
        try:
            # The active invoice index protects concurrent list/summary calls.
            # The savepoint lets the caller keep its attendance transaction if
            # another request wins the race to create the same invoice.
            with db.begin_nested():
                db.add(invoice)
                db.flush()
        except IntegrityError:
            invoice = _merge_active_invoice_duplicates(db, student_id, class_id, period)
            if invoice is None:
                raise
        return invoice

    discount_dec = _to_dec(invoice.discount or 0)
    surcharge_dec = _to_dec(invoice.surcharge or 0)
    total_deduction_dec = Decimal("0.00")
    total_deduct_count = 0
    merged_deducted_ids: List[int] = []
    if is_cutoff and cutoff_meta is not None:
        new_deduction_dec = _to_dec(calculation.get("deduction_amount") or 0)
        previous_deduction_dec = _to_dec(_tag_float(cutoff_meta, "deduct_amt") or 0)
        custom_discount_dec = max(Decimal("0.00"), discount_dec - previous_deduction_dec)
        total_deduction_dec = (previous_deduction_dec + new_deduction_dec).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        discount_dec = (custom_discount_dec + total_deduction_dec).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        total_deduct_count = _tag_int(cutoff_meta, "deduct", 0) + int(calculation.get("deducted_count") or 0)
        merged_deducted_ids = sorted(
            set(_parse_id_list(cutoff_meta.get("deducted_ids")))
            | set(calculation.get("deducted_lesson_ids") or [])
        )
    calculated_total_dec = max(Decimal("0.00"), calculated_amount_dec - discount_dec + surcharge_dec)

    # Never make an invoice owe less than what has already been paid.
    payment_rows = db.query(TuitionPayment.amount).filter(
        TuitionPayment.invoice_id == invoice.id,
        TuitionPayment.deleted_at.is_(None),
    ).all()
    paid_dec = sum((_to_dec(row[0]) for row in payment_rows), Decimal("0.00")).quantize(
        MONEY_QUANT, rounding=ROUND_HALF_UP
    )
    invoice.base_amount = calculated_amount_dec
    if is_cutoff:
        invoice.discount = discount_dec
        invoice.notes = build_cutoff_notes(
            cutoff=calculation.get("cutoff_day") or 20,
            actual=calculation.get("actual_count") or 0,
            projected=calculation.get("projected_count") or 0,
            deducted=total_deduct_count,
            deduct_amount=float(total_deduction_dec),
            deducted_ids=merged_deducted_ids,
            projected_ids=calculation.get("projected_lesson_ids") or [],
            suffix=strip_cutoff_notes(invoice.notes)
            or format_cutoff_suffix(calculation, fee_type, previous_period(period)),
            unit_price=calculation.get("unit_price"),
        )
    else:
        existing_notes = (invoice.notes or "").strip()
        if not existing_notes or existing_notes.startswith("Tự động theo điểm danh"):
            invoice.notes = f"Tự động theo điểm danh ({calculation['calculation_basis']})"
    invoice.total_due = max(calculated_total_dec, paid_dec)
    if due_date and invoice.due_date is None:
        invoice.due_date = due_date
    _refresh_invoice_totals(invoice, db)
    return invoice


def sync_tuition_for_lesson(
    db: Session,
    lesson: Lesson,
    student_ids: list[int],
) -> int:
    """Update the month invoice for students whose attendance just changed."""
    period = lesson.date.strftime("%Y-%m")
    changed = 0
    for student_id in set(student_ids):
        invoice = sync_student_tuition_invoice(db, student_id, lesson.class_id, period)
        if invoice is not None:
            changed += 1
    return changed


def sync_tuition_for_period(
    db: Session,
    period: str,
    class_id: Optional[int] = None,
) -> int:
    """Backfill monthly invoices and attendance-based invoices for a period."""
    start_date, end_date = parse_period_dates(period)
    repaired_duplicates = repair_duplicate_tuition_invoices(db, period=period, class_id=class_id)
    pairs: set[tuple[int, int]] = set()

    # Fixed monthly fees are due only for enrollments active during [start_date, end_date].
    monthly_query = db.query(StudentClass.student_id, Class_.id).join(
        Student, Student.id == StudentClass.student_id
    ).join(
        Class_, Class_.id == StudentClass.class_id
    ).filter(
        Student.deleted_at.is_(None),
        Class_.deleted_at.is_(None),
        StudentClass.deleted_at.is_(None),
        StudentClass.status == "active",
        Class_.fee_type == "monthly",
        or_(StudentClass.joined_at.is_(None), StudentClass.joined_at <= end_date),
        or_(Student.enrollment_date.is_(None), Student.enrollment_date <= end_date),
        or_(Class_.start_date.is_(None), Class_.start_date <= end_date),
        or_(Class_.end_date.is_(None), Class_.end_date >= start_date),
    )
    if class_id:
        monthly_query = monthly_query.filter(Class_.id == class_id)
    pairs.update((student_id, enrolled_class_id) for student_id, enrolled_class_id in monthly_query.all())

    # Variable fees are based on present/late attendance in this month.
    attendance_query = db.query(Attendance.student_id, Lesson.class_id).join(
        Lesson, Lesson.id == Attendance.lesson_id
    ).join(
        Class_, Class_.id == Lesson.class_id
    ).filter(
        Attendance.deleted_at.is_(None),
        Attendance.status.in_(["present", "late"]),
        Lesson.deleted_at.is_(None),
        Lesson.status.notin_(["cancelled", "rescheduled"]),
        Lesson.date >= start_date,
        Lesson.date <= end_date,
        Lesson.date <= vn_today(),
        Class_.deleted_at.is_(None),
    )
    if class_id:
        attendance_query = attendance_query.filter(Lesson.class_id == class_id)
    pairs.update((student_id, attended_class_id) for student_id, attended_class_id in attendance_query.all())

    for student_id, enrolled_class_id in pairs:
        sync_student_tuition_invoice(db, student_id, enrolled_class_id, period, due_date=end_date)

    # The due date is a rule of the billing period, not a user-entered value.
    # Normalize existing invoices as well so older records cannot keep showing
    # an arbitrary deadline after the period is refreshed.
    due_date_query = db.query(TuitionInvoice).filter(
        TuitionInvoice.period == period,
        TuitionInvoice.deleted_at.is_(None),
    )
    if class_id:
        due_date_query = due_date_query.filter(TuitionInvoice.class_id == class_id)
    normalized_due_dates = 0
    for invoice in due_date_query.all():
        if invoice.due_date != end_date:
            invoice.due_date = end_date
            normalized_due_dates += 1

    return len(pairs) + repaired_duplicates + normalized_due_dates
