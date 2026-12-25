from ..services.audit import record_audit_event
from ..middleware.auth import get_current_user
from ..models.user import User
from ..services.permissions import permission_checker
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field
import csv, io, re
from decimal import Decimal, InvalidOperation
from datetime import datetime, date, time, timedelta
from ..database import get_db
from ..models.student import Student, StudentClass
from ..models.teacher import Teacher
from ..models.class_ import Class_, ClassTeacher, ClassSubject
from ..models.lesson import Lesson
from ..models.subject import Subject
from ..utils.code_generator import gen_student_code, gen_teacher_code, gen_class_code
from .classes import find_active_class_with_name

from app.logger import get_logger
logger = get_logger(__name__)


from ..config import settings

MAX_IMPORT_FILE_SIZE_BYTES = settings.MAX_IMPORT_FILE_SIZE_BYTES
VALID_STUDENT_STATUSES = {"active", "inactive", "graduated", "dropped"}
VALID_TEACHER_STATUSES = {"active", "inactive"}
VALID_CLASS_STATUSES = {"active", "inactive", "completed", "archived"}
VALID_CLASS_MODES = {"online", "offline", "hybrid"}
VALID_FEE_TYPES = {"per_session", "per_period", "monthly"}
VALID_LESSON_STATUSES = {"scheduled", "completed", "cancelled", "rescheduled"}


def _parse_vnd_amount(raw_fee: Any) -> Optional[float]:
    """Parse Vietnamese and international numeric fee strings accurately without 1000x drift.

    Examples:
      - '500.000' -> 500000.0
      - '1.500.000 đ' -> 1500000.0
      - '1,500,000' -> 1500000.0
      - '500000.50' -> 500000.5
      - 250000 -> 250000.0
    """
    if raw_fee is None:
        return None
    if isinstance(raw_fee, bool):
        return None
    if isinstance(raw_fee, (int, float, Decimal)):
        try:
            val = Decimal(str(raw_fee))
            return float(val) if val.is_finite() else None
        except InvalidOperation:
            return None

    text = str(raw_fee).strip()
    if not text:
        return None
    # Strip currency symbols/spaces, keep digits, dot, comma, minus
    cleaned = re.sub(r"[^\d.,-]", "", text)
    if not cleaned:
        return None
    # Vietnamese / European thousand groups like 500.000 or 1.500.000
    if re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+", cleaned):
        cleaned = cleaned.replace(".", "")
    elif re.fullmatch(r"-?\d{1,3}(?:,\d{3})+", cleaned):
        cleaned = cleaned.replace(",", "")
    elif "." in cleaned and "," in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", ".")
    try:
        val = Decimal(cleaned)
        return float(val) if val.is_finite() else None
    except InvalidOperation:
        return None


def _parse_positive_int(raw: Any, field_label: str, row_num: int) -> int:
    if isinstance(raw, bool):
        raise HTTPException(status_code=400, detail=f"Dòng {row_num}: {field_label} '{raw}' không hợp lệ.")
    try:
        parsed = int(str(raw).strip())
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Dòng {row_num}: {field_label} '{raw}' không hợp lệ.") from exc
    if parsed <= 0:
        raise HTTPException(status_code=400, detail=f"Dòng {row_num}: {field_label} phải lớn hơn 0.")
    return parsed


def parse_flexible_date(val: Any) -> Optional[date]:
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, datetime):
        return val.date()
    
    val_str = str(val).strip()
    if not val_str:
        return None
    
    # 1. Excel serial date number (e.g. 46280)
    if re.match(r"^\d{5}(?:\.\d+)?$", val_str):
        try:
            num = float(val_str)
            if 30000 <= num <= 60000:
                base_date = date(1899, 12, 30)
                return base_date + timedelta(days=int(num))
        except (ValueError, OverflowError):
            pass

    # 2. Check ISO format YYYY-MM-DD (also handles YYYY-MM-DD HH:MM:SS or YYYY-MM-DDTHH:MM:SS)
    match_iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", val_str)
    if match_iso:
        try:
            y, m, d = int(match_iso.group(1)), int(match_iso.group(2)), int(match_iso.group(3))
            return date(y, m, d)
        except ValueError:
            pass

    # 3. Check YYYY/MM/DD
    match_slash_y = re.match(r"^(\d{4})/(\d{1,2})/(\d{1,2})", val_str)
    if match_slash_y:
        try:
            y, m, d = int(match_slash_y.group(1)), int(match_slash_y.group(2)), int(match_slash_y.group(3))
            return date(y, m, d)
        except ValueError:
            pass

    # 4. Check DD/MM/YYYY or D/M/YYYY
    match_slash_d = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", val_str)
    if match_slash_d:
        try:
            d, m, y = int(match_slash_d.group(1)), int(match_slash_d.group(2)), int(match_slash_d.group(3))
            return date(y, m, d)
        except ValueError:
            pass

    # 5. Check DD-MM-YYYY or D-M-YYYY
    match_dash_d = re.match(r"^(\d{1,2})-(\d{1,2})-(\d{4})", val_str)
    if match_dash_d:
        try:
            d, m, y = int(match_dash_d.group(1)), int(match_dash_d.group(2)), int(match_dash_d.group(3))
            return date(y, m, d)
        except ValueError:
            pass

    # 6. Check DD.MM.YYYY or D.M.YYYY
    match_dot_d = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})", val_str)
    if match_dot_d:
        try:
            d, m, y = int(match_dot_d.group(1)), int(match_dot_d.group(2)), int(match_dot_d.group(3))
            return date(y, m, d)
        except ValueError:
            pass

    return None

def parse_flexible_time(val: Any, default_val: str = "17:30") -> time:
    if isinstance(val, time):
        return val
    if isinstance(val, datetime):
        return val.time()
    val_str = str(val or "").strip()
    if not val_str:
        val_str = default_val
    
    match = re.search(r"(\d{1,2})[:hH](\d{2})", val_str)
    if match:
        h, m = int(match.group(1)), int(match.group(2))
        if not (0 <= h <= 23 and 0 <= m <= 59):
            raise ValueError(f"Giờ học '{val_str}' không hợp lệ (giờ 0-23, phút 0-59).")
        return time(h, m)
    
    try:
        return datetime.strptime(val_str[:5], "%H:%M").time()
    except Exception as exc:
        raise ValueError(f"Định dạng giờ học '{val_str}' không hợp lệ (dùng HH:MM).") from exc

router = APIRouter(prefix="/import", tags=["import"])

class BulkImportPayload(BaseModel):
    rows: List[Dict[str, Any]] = Field(..., max_length=10000, description="Danh sách các bản ghi import, tối đa 10000 dòng")

@router.post("/parse-file", dependencies=[Depends(permission_checker("MANAGE_IMPORT"))])
async def parse_file(file: UploadFile = File(...)):
    # 1. Early size check if file.size attribute is set
    if getattr(file, "size", None) is not None and file.size > MAX_IMPORT_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File import vượt quá dung lượng tối đa 10 MB."
        )

    # 2. Bounded read up to limit + 1 byte to prevent unbounded memory allocation
    contents = await file.read(MAX_IMPORT_FILE_SIZE_BYTES + 1)
    if len(contents) > MAX_IMPORT_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File import vượt quá dung lượng tối đa 10 MB."
        )

    filename = file.filename or "upload.csv"
    ext = filename.split(".")[-1].lower() if "." in filename else "csv"
    
    headers = []
    raw_rows = []

    try:
        if ext == "pdf":
            import pypdf
            pdf_file = io.BytesIO(contents)
            reader = pypdf.PdfReader(pdf_file)
            full_text = ""
            for page in reader.pages:
                full_text += (page.extract_text() or "") + "\n"
            
            lines = [l.strip() for l in full_text.splitlines() if l.strip()]
            for line in lines:
                if "|" in line:
                    parts = [p.strip() for p in line.strip("|").split("|")]
                elif "\t" in line:
                    parts = [p.strip() for p in line.split("\t")]
                elif "," in line and len(line.split(",")) > 2:
                    parts = [p.strip() for p in line.split(",")]
                else:
                    parts = [p.strip() for p in re.split(r"\s{2,}", line)]
                
                if len(parts) > 1:
                    raw_rows.append(parts)
            
            if raw_rows:
                headers = raw_rows[0]
                raw_rows = raw_rows[1:]

        elif ext in ("md", "markdown"):
            text = contents.decode("utf-8", errors="ignore")
            lines = [l.strip() for l in text.splitlines() if l.strip().startswith("|")]
            for line in lines:
                parts = [p.strip() for p in line.strip("|").split("|")]
                if parts and not all(re.match(r"^:?-+:?$", p) for p in parts):
                    raw_rows.append(parts)
            if raw_rows:
                headers = raw_rows[0]
                raw_rows = raw_rows[1:]

        elif ext in ("html", "htm"):
            text = contents.decode("utf-8", errors="ignore")
            from html.parser import HTMLParser
            class HTMLTableParser(HTMLParser):
                def __init__(self):
                    super().__init__()
                    self.rows = []
                    self.current_row = []
                    self.current_cell = []
                    self.in_cell = False
                def handle_starttag(self, tag, attrs):
                    if tag in ("th", "td"):
                        self.in_cell = True
                        self.current_cell = []
                    elif tag == "tr":
                        self.current_row = []
                def handle_endtag(self, tag):
                    if tag in ("th", "td"):
                        self.in_cell = False
                        self.current_row.append("".join(self.current_cell).strip())
                    elif tag == "tr":
                        if self.current_row:
                            self.rows.append(self.current_row)
                def handle_data(self, data):
                    if self.in_cell:
                        self.current_cell.append(data)
            
            parser = HTMLTableParser()
            parser.feed(text)
            if parser.rows:
                headers = parser.rows[0]
                raw_rows = parser.rows[1:]

        elif ext in ("xlsx", "xls"):
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(contents), data_only=True, read_only=True)
            try:
                sheet = wb.active
                rows_data = []
                for row in sheet.iter_rows(values_only=True):
                    if any(v is not None for v in row):
                        cell_vals = []
                        for v in row:
                            if v is None:
                                cell_vals.append("")
                            elif isinstance(v, (datetime, date)):
                                cell_vals.append(v.strftime("%Y-%m-%d"))
                            else:
                                cell_vals.append(str(v).strip())
                        rows_data.append(cell_vals)
                        if len(rows_data) >= 10001:
                            break
                if rows_data:
                    headers = rows_data[0]
                    raw_rows = rows_data[1:]
            finally:
                wb.close()

        else:
            # Default CSV (strip UTF-8 BOM if present)
            text = contents.decode("utf-8-sig", errors="ignore")
            first_line = text.splitlines()[0] if text.splitlines() else ""
            delim = ";" if ";" in first_line and first_line.count(";") > first_line.count(",") else (
                "\t" if "\t" in first_line else ","
            )
            reader = csv.reader(io.StringIO(text), delimiter=delim)
            rows_data = [r for r in reader if any(c.strip() for c in r)]
            if rows_data:
                headers = rows_data[0]
                raw_rows = rows_data[1:]

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Lỗi trong imports.py: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail=f"Lỗi đọc tệp {filename}. Vui lòng kiểm tra định dạng CSV/Excel hợp lệ.")

    return {
        "filename": filename,
        "format": ext,
        "headers": headers,
        "raw_rows": raw_rows[:200],  # preview max 200 rows
        "total_rows": len(raw_rows)
    }

@router.post("/students", dependencies=[Depends(permission_checker("MANAGE_IMPORT"))])
def import_students(payload: BulkImportPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if not payload.rows:
        return {"success_count": 0, "failed_count": 0, "created_items": [], "errors": []}

    try:
        success_count = 0
        created_items = []
        count = db.query(Student).count()

        for i, row in enumerate(payload.rows):
            full_name = str(row.get("full_name") or "").strip()
            if not full_name:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Họ và tên học sinh không được để trống")
            
            count += 1
            code = gen_student_code(count)
            while db.query(Student).filter(Student.code == code).first():
                count += 1
                code = gen_student_code(count)

            grade_val = None
            if row.get("grade"):
                try:
                    grade_digits = re.findall(r"\d+", str(row.get("grade")))
                    if grade_digits:
                        grade_val = int(grade_digits[0])
                except Exception:
                    pass

            birthday_raw = row.get("birthday")
            birthday_val = None
            if birthday_raw:
                birthday_val = parse_flexible_date(birthday_raw)
                if not birthday_val:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Dòng {i+1}: Ngày sinh '{birthday_raw}' không hợp lệ. Vui lòng định dạng DD/MM/YYYY hoặc YYYY-MM-DD"
                    )

            raw_status = str(row.get("status") or "active").strip().lower()
            if raw_status not in VALID_STUDENT_STATUSES:
                raw_status = "active"
            if grade_val is not None and not (1 <= grade_val <= 12):
                grade_val = None

            st = Student(
                code=code,
                full_name=full_name,
                student_phone=str(row.get("student_phone") or row.get("phone") or "").strip() or None,
                parent_phone=str(row.get("parent_phone") or "").strip() or None,
                email=str(row.get("email") or "").strip() or None,
                gender=str(row.get("gender") or "male").strip() if str(row.get("gender") or "").strip() in ("male", "female", "other") else "male",
                grade=grade_val or 8,
                status=raw_status,
                address=str(row.get("address") or "").strip() or None,
                father_name=str(row.get("father_name") or "").strip() or None,
                mother_name=str(row.get("mother_name") or "").strip() or None,
                notes=str(row.get("notes") or "").strip() or None,
                birthday=birthday_val,
            )
            db.add(st)
            db.flush()

            # Handle class assignment if class_name or class_id passed
            class_name = str(row.get("class_name") or row.get("class") or "").strip()
            class_id_raw = row.get("class_id")
            if class_id_raw:
                try:
                    parsed_class_id = int(class_id_raw)
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: class_id '{class_id_raw}' không hợp lệ")
                cls = db.query(Class_).filter(Class_.id == parsed_class_id, Class_.deleted_at.is_(None)).first()
                if not cls:
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Lớp học với ID {class_id_raw} không tồn tại")
                if not db.query(StudentClass).filter_by(student_id=st.id, class_id=cls.id).first():
                    db.add(StudentClass(student_id=st.id, class_id=cls.id))
                db.flush()
            elif class_name:
                cls = db.query(Class_).filter(Class_.name.ilike(class_name), Class_.deleted_at.is_(None)).first()
                if not cls:
                    c_count = db.query(Class_).count()
                    c_code = gen_class_code(c_count)
                    while db.query(Class_).filter(Class_.code == c_code).first():
                        c_count += 1
                        c_code = gen_class_code(c_count)
                    cls = Class_(code=c_code, name=class_name, status="active")
                    db.add(cls)
                    db.flush()
                if not db.query(StudentClass).filter_by(student_id=st.id, class_id=cls.id).first():
                    db.add(StudentClass(student_id=st.id, class_id=cls.id))
                db.flush()

            success_count += 1
            created_items.append({"id": st.id, "code": st.code, "full_name": st.full_name})

        record_audit_event(
            db,
            current_user,
            "import.students",
            "student",
            None,
            f"Nhập hàng loạt {success_count} học sinh",
            {"count": success_count},
        )
        db.commit()
        return {"success_count": success_count, "failed_count": 0, "created_items": created_items, "errors": []}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong imports.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Import thất bại do lỗi máy chủ. Vui lòng kiểm tra dữ liệu và thử lại.")

@router.post("/teachers", dependencies=[Depends(permission_checker("MANAGE_IMPORT"))])
def import_teachers(payload: BulkImportPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if not payload.rows:
        return {"success_count": 0, "failed_count": 0, "created_items": [], "errors": []}

    try:
        success_count = 0
        created_items = []
        count = db.query(Teacher).count()
        colors = ["#2563EB", "#059669", "#D97706", "#DC2626", "#7C3AED", "#DB2777", "#0891B2"]

        for i, row in enumerate(payload.rows):
            full_name = str(row.get("full_name") or "").strip()
            if not full_name:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Họ và tên giáo viên không được để trống")
            
            count += 1
            code = gen_teacher_code(count)
            while db.query(Teacher).filter(Teacher.code == code).first():
                count += 1
                code = gen_teacher_code(count)

            raw_status = str(row.get("status") or "active").strip().lower()
            if raw_status not in VALID_TEACHER_STATUSES:
                raw_status = "active"
            tch = Teacher(
                code=code,
                full_name=full_name,
                phone=str(row.get("phone") or "").strip() or None,
                email=str(row.get("email") or "").strip() or None,
                gender=str(row.get("gender") or "male").strip() if str(row.get("gender") or "").strip() in ("male", "female", "other") else "male",
                status=raw_status,
                calendar_color=str(row.get("calendar_color") or colors[(count - 1) % len(colors)]),
                notes=str(row.get("notes") or "").strip() or None,
            )
            db.add(tch)
            db.flush()
            success_count += 1
            created_items.append({"id": tch.id, "code": tch.code, "full_name": tch.full_name})

        record_audit_event(
            db,
            current_user,
            "import.teachers",
            "teacher",
            None,
            f"Nhập hàng loạt {success_count} giáo viên",
            {"count": success_count},
        )
        db.commit()
        return {"success_count": success_count, "failed_count": 0, "created_items": created_items, "errors": []}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong imports.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Import thất bại do lỗi máy chủ. Vui lòng kiểm tra dữ liệu và thử lại.")

@router.post("/classes", dependencies=[Depends(permission_checker("MANAGE_IMPORT"))])
def import_classes(payload: BulkImportPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if not payload.rows:
        return {"success_count": 0, "failed_count": 0, "created_items": [], "errors": []}

    try:
        success_count = 0
        created_items = []
        count = db.query(Class_).count()

        for i, row in enumerate(payload.rows):
            name = str(
                row.get("name")
                or row.get("class_name")
                or row.get("Tên lớp")
                or row.get("tên lớp")
                or row.get("Lớp")
                or row.get("lớp")
                or ""
            ).strip()
            if not name:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Tên lớp học không được để trống")

            if find_active_class_with_name(db, name):
                raise HTTPException(
                    status_code=400,
                    detail=f'Dòng {i+1}: Tên lớp học "{name}" đã tồn tại. Vui lòng chọn tên khác.',
                )
            
            count += 1
            code = gen_class_code(count)
            while db.query(Class_).filter(Class_.code == code).first():
                count += 1
                code = gen_class_code(count)

            fee = None
            raw_fee = row.get("default_fee")
            if raw_fee is None:
                raw_fee = (
                    row.get("Học phí mặc định")
                    or row.get("học phí mặc định")
                    or row.get("Học phí")
                    or row.get("học phí")
                    or row.get("fee")
                )
            fee = _parse_vnd_amount(raw_fee)

            if fee is None or fee <= 0:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Học phí mặc định bắt buộc và phải lớn hơn 0")

            raw_mode = str(row.get("mode") or "online").strip().lower()
            if raw_mode not in VALID_CLASS_MODES:
                raw_mode = "online"
            raw_status = str(row.get("status") or "active").strip().lower()
            if raw_status not in VALID_CLASS_STATUSES:
                raw_status = "active"
            raw_fee_type = str(row.get("fee_type") or "per_session").strip().lower()
            if raw_fee_type not in VALID_FEE_TYPES:
                raw_fee_type = "per_session"

            cls = Class_(
                code=code,
                name=name,
                mode=raw_mode,
                status=raw_status,
                default_fee=fee,
                fee_type=raw_fee_type,
                location=str(row.get("location") or "").strip() or None,
                notes=str(row.get("notes") or "").strip() or None,
            )
            db.add(cls)
            db.flush()
            success_count += 1
            created_items.append({"id": cls.id, "code": cls.code, "name": cls.name})

        record_audit_event(
            db,
            current_user,
            "import.classes",
            "class",
            None,
            f"Nhập hàng loạt {success_count} lớp học",
            {"count": success_count},
        )
        db.commit()
        return {"success_count": success_count, "failed_count": 0, "created_items": created_items, "errors": []}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong imports.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Import thất bại do lỗi máy chủ. Vui lòng kiểm tra dữ liệu và thử lại.")

@router.post("/lessons", dependencies=[Depends(permission_checker("MANAGE_IMPORT"))])
def import_lessons(payload: BulkImportPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if not payload.rows:
        return {"success_count": 0, "failed_count": 0, "created_items": [], "errors": []}

    try:
        success_count = 0
        created_items = []

        for i, row in enumerate(payload.rows):
            class_id = row.get("class_id")
            class_name = str(row.get("class_name") or "").strip()
            
            if class_id:
                parsed_class_id = _parse_positive_int(class_id, "class_id", i + 1)
                cls = db.query(Class_).filter(Class_.id == parsed_class_id, Class_.deleted_at.is_(None)).first()
                if not cls:
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Lớp học với ID {class_id} không tồn tại trong hệ thống.")
                class_id = cls.id
            elif class_name:
                cls = db.query(Class_).filter(
                    Class_.name.ilike(class_name),
                    Class_.deleted_at.is_(None)
                ).first()
                if not cls:
                    clean_cname = re.sub(r"^(Lớp|Lớp học)\s+", "", class_name, flags=re.IGNORECASE).strip()
                    if clean_cname:
                        cls = db.query(Class_).filter(
                            Class_.name.ilike(f"%{clean_cname}%"),
                            Class_.deleted_at.is_(None)
                        ).first()
                if cls:
                    class_id = cls.id
                else:
                    c_count = db.query(Class_).count()
                    c_code = gen_class_code(c_count)
                    while db.query(Class_).filter(Class_.code == c_code).first():
                        c_count += 1
                        c_code = gen_class_code(c_count)
                    cls = Class_(code=c_code, name=class_name, status="active")
                    db.add(cls)
                    db.flush()
                    class_id = cls.id
            else:
                raise HTTPException(
                    status_code=400,
                    detail=f"Dòng {i+1}: Thiếu thông tin lớp học (class_id hoặc class_name)."
                )

            teacher_id = row.get("teacher_id")
            teacher_name = str(row.get("teacher_name") or "").strip()
            if teacher_id:
                parsed_teacher_id = _parse_positive_int(teacher_id, "teacher_id", i + 1)
                tch = db.query(Teacher).filter(Teacher.id == parsed_teacher_id, Teacher.deleted_at.is_(None)).first()
                if not tch:
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Giáo viên với ID {teacher_id} không tồn tại trong hệ thống.")
                teacher_id = tch.id
            elif teacher_name:
                tch = db.query(Teacher).filter(
                    Teacher.full_name.ilike(teacher_name),
                    Teacher.deleted_at.is_(None)
                ).first()
                if not tch:
                    clean_tname = re.sub(r"^(Thầy|Cô|Thầy giáo|Cô giáo)\s+", "", teacher_name, flags=re.IGNORECASE).strip()
                    if clean_tname:
                        tch = db.query(Teacher).filter(
                            Teacher.full_name.ilike(f"%{clean_tname}%"),
                            Teacher.deleted_at.is_(None)
                        ).first()
                if tch:
                    teacher_id = tch.id
                else:
                    t_count = db.query(Teacher).count()
                    t_code = gen_teacher_code(t_count)
                    while db.query(Teacher).filter(Teacher.code == t_code).first():
                        t_count += 1
                        t_code = gen_teacher_code(t_count)
                    tch = Teacher(code=t_code, full_name=teacher_name, status="active")
                    db.add(tch)
                    db.flush()
                    teacher_id = tch.id

            subject_id = row.get("subject_id")
            subject_name = str(row.get("subject_name") or "").strip()
            if subject_id:
                parsed_subject_id = _parse_positive_int(subject_id, "subject_id", i + 1)
                sbj = db.query(Subject).filter(Subject.id == parsed_subject_id, Subject.deleted_at.is_(None)).first()
                if not sbj:
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Môn học với ID {subject_id} không tồn tại trong hệ thống.")
                subject_id = sbj.id
            elif subject_name:
                sbj = db.query(Subject).filter(
                    Subject.name.ilike(subject_name),
                    Subject.deleted_at.is_(None)
                ).first()
                if not sbj:
                    clean_sname = re.sub(r"^(Môn|Môn học)\s+", "", subject_name, flags=re.IGNORECASE).strip()
                    if clean_sname:
                        sbj = db.query(Subject).filter(
                            Subject.name.ilike(f"%{clean_sname}%"),
                            Subject.deleted_at.is_(None)
                        ).first()
                if sbj:
                    subject_id = sbj.id
                else:
                    sbj = Subject(name=subject_name, status="active")
                    db.add(sbj)
                    db.flush()
                    subject_id = sbj.id

            # Associate Class with Teacher & Subject if not already active
            if class_id and teacher_id:
                ct = db.query(ClassTeacher).filter(
                    ClassTeacher.class_id == int(class_id),
                    ClassTeacher.teacher_id == int(teacher_id),
                    ClassTeacher.deleted_at.is_(None),
                ).first()
                if not ct:
                    db.add(ClassTeacher(class_id=int(class_id), teacher_id=int(teacher_id)))
                    db.flush()

            if class_id and subject_id:
                cs = db.query(ClassSubject).filter(
                    ClassSubject.class_id == int(class_id),
                    ClassSubject.subject_id == int(subject_id),
                    ClassSubject.deleted_at.is_(None),
                ).first()
                if not cs:
                    db.add(ClassSubject(class_id=int(class_id), subject_id=int(subject_id)))
                    db.flush()

            date_raw = row.get("date")
            date_val = parse_flexible_date(date_raw)
            if not date_val:
                raise HTTPException(
                    status_code=400,
                    detail=f"Dòng {i+1}: Ngày học '{date_raw}' không hợp lệ. Vui lòng định dạng DD/MM/YYYY hoặc YYYY-MM-DD."
                )

            # Handle time range in start_time if end_time not provided
            start_val = str(row.get("start_time") or "14:00").strip()
            end_val = str(row.get("end_time") or "").strip()
            if ("–" in start_val or "-" in start_val) and not end_val:
                parts = re.split(r"[–-]", start_val)
                if len(parts) >= 2:
                    start_val = parts[0].strip()
                    end_val = parts[1].strip()

            try:
                start_time_parsed = parse_flexible_time(start_val, "14:00")
                end_time_parsed = parse_flexible_time(end_val, "15:30")
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: {exc}") from exc
            if end_time_parsed <= start_time_parsed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Dòng {i+1}: Giờ kết thúc ({end_time_parsed.strftime('%H:%M')}) phải sau giờ bắt đầu ({start_time_parsed.strftime('%H:%M')}).",
                )

            # Validate periods
            periods_raw = row.get("periods") if "periods" in row else (row.get("so_tiet") if "so_tiet" in row else row.get("Số tiết"))
            is_per_period = (cls and cls.fee_type == "per_period")

            parsed_periods = None
            if periods_raw is not None and str(periods_raw).strip() != "":
                if isinstance(periods_raw, bool):
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
                if isinstance(periods_raw, float):
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
                if isinstance(periods_raw, str):
                    p_str = periods_raw.strip()
                    if not p_str.isdigit():
                        raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
                    p_val = int(p_str)
                    if p_val < 1:
                        raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
                    parsed_periods = p_val
                elif isinstance(periods_raw, int):
                    if periods_raw < 1:
                        raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
                    parsed_periods = periods_raw
                else:
                    raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")
            elif is_per_period:
                raise HTTPException(status_code=400, detail=f"Dòng {i+1}: Số tiết phải là số nguyên lớn hơn hoặc bằng 1.")

            raw_mode = str(row.get("mode") or "offline").strip().lower()
            if raw_mode not in VALID_CLASS_MODES:
                raw_mode = "offline"
            raw_status = str(row.get("status") or "scheduled").strip().lower()
            if raw_status not in VALID_LESSON_STATUSES:
                raw_status = "scheduled"

            lesson = Lesson(
                class_id=int(class_id),
                teacher_id=int(teacher_id) if teacher_id else None,
                subject_id=int(subject_id) if subject_id else None,
                date=date_val,
                start_time=start_time_parsed,
                end_time=end_time_parsed,
                periods=parsed_periods,
                mode=raw_mode,
                location=str(row.get("location") or "Phòng 101"),
                notes=str(row.get("notes") or "").strip() or None,
                status=raw_status,
            )
            db.add(lesson)
            db.flush()
            success_count += 1
            created_items.append({
                "id": lesson.id,
                "date": str(lesson.date),
                "class_id": lesson.class_id,
                "teacher_id": lesson.teacher_id,
                "subject_id": lesson.subject_id,
            })

        record_audit_event(
            db,
            current_user,
            "import.lessons",
            "lesson",
            None,
            f"Nhập hàng loạt {success_count} buổi học",
            {"count": success_count},
        )
        db.commit()
        return {"success_count": success_count, "failed_count": 0, "created_items": created_items, "errors": []}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        logger.error(f"Lỗi trong imports.py: {e}", exc_info=True)
        db.rollback()
        raise HTTPException(status_code=500, detail="Import bài học thất bại do lỗi máy chủ. Vui lòng kiểm tra dữ liệu và thử lại.")

