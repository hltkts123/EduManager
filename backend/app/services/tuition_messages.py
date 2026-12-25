"""Safe rendering and defaults for manual tuition notices."""

from __future__ import annotations

import re
from typing import Any, Optional

from sqlalchemy.orm import Session

from ..models.tuition import TuitionMessageTemplate


DEFAULT_TUITION_TEMPLATES: tuple[dict[str, str], ...] = (
    {
        "name": "Thông báo học phí",
        "category": "tuition",
        "content": (
            "Kính gửi {ten_phu_huynh},\n\n"
            "Trung tâm xin thông báo học phí kỳ {ky_hoc} của em {ten_hoc_sinh} "
            "({ten_lop}):\n"
            "- Tổng học phí: {tong_hoc_phi}\n"
            "- Đã thanh toán: {da_thanh_toan}\n"
            "- Còn phải thu: {con_no}\n"
            "- Số buổi học: {so_buoi}; có mặt/đi trễ: {so_buoi_co_mat}; vắng: {so_buoi_vang}\n"
            "- Hạn thanh toán: {han_thanh_toan}\n\n"
            "Kính mong Quý phụ huynh sắp xếp thanh toán đúng hạn. Xin cảm ơn!"
        ),
    },
    {
        "name": "Nhắc học phí sắp đến hạn",
        "category": "due_soon",
        "content": "Kính gửi {ten_phu_huynh}, học phí kỳ {ky_hoc} của em {ten_hoc_sinh} còn {con_no}, hạn thanh toán {han_thanh_toan}. Trân trọng cảm ơn Quý phụ huynh.",
    },
    {
        "name": "Nhắc học phí quá hạn",
        "category": "overdue",
        "content": "Kính gửi {ten_phu_huynh}, học phí kỳ {ky_hoc} của em {ten_hoc_sinh} đã quá hạn và còn {con_no} chưa thanh toán. Vui lòng liên hệ trung tâm nếu cần hỗ trợ.",
    },
    {
        "name": "Xác nhận đã thanh toán",
        "category": "paid",
        "content": "Trung tâm xác nhận đã nhận thanh toán học phí kỳ {ky_hoc} của em {ten_hoc_sinh} với số tiền {da_thanh_toan}. Xin cảm ơn Quý phụ huynh.",
    },
    {
        "name": "Thông báo học sinh vắng",
        "category": "attendance",
        "content": "Kính gửi {ten_phu_huynh}, trong kỳ {ky_hoc}, em {ten_hoc_sinh} có {so_buoi_vang} buổi vắng. Vui lòng liên hệ trung tâm nếu cần trao đổi thêm.",
    },
    # ------------------------------------------------------------------
    # TASK-04: Bộ 4 mẫu tin nhắn phụ huynh hàng tháng chuẩn hóa
    # ------------------------------------------------------------------
    {
        "name": "Thông báo học phí ngày 20 (Tính cả tháng + Khấu trừ)",
        "category": "tuition_cutoff_20",
        "content": (
            "Kính gửi {ten_phu_huynh},\n\n"
            "Trung tâm xin gửi thông báo học phí kỳ {ky_hoc} của em {ten_hoc_sinh} "
            "(Mã HS: {ma_hoc_sinh} - Lớp: {ten_lop}):\n"
            "- Tổng học phí: {tong_hoc_phi}\n"
            "- Đã thanh toán: {da_thanh_toan}\n"
            "- Còn phải thu: {con_no}\n"
            "- Chi tiết số buổi học kỳ này:\n"
            "  + Số buổi đã học (01-20): {so_buoi_da_hoc} buổi\n"
            "  + Số buổi dự kiến (21-hết tháng): {so_buoi_du_kien} buổi\n"
            "  + Khấu trừ vắng có phép tháng trước: {so_buoi_khau_tru} buổi ({tien_khau_tru})\n"
            "- Hạn thanh toán: {han_thanh_toan}\n\n"
            "Thông tin chuyển khoản:\n"
            "{thong_tin_chuyen_khoan}\n\n"
            "Kính mong Quý phụ huynh sắp xếp thanh toán đúng hạn để trung tâm hoàn tất chốt sổ. Xin trân trọng cảm ơn!"
        ),
    },
    {
        "name": "Báo cáo học tập tháng & Thông báo học phí",
        "category": "monthly_academic_tuition",
        "content": (
            "Kính gửi {ten_phu_huynh},\n\n"
            "Trung tâm xin gửi bảng tổng kết học tập và thông báo học phí kỳ {ky_hoc} "
            "của em {ten_hoc_sinh} (Lớp: {ten_lop}):\n"
            "1. Tình hình chuyên cần trong tháng:\n"
            "- Tổng số ca học: {so_buoi} buổi\n"
            "- Đi học đầy đủ/đúng giờ: {so_buoi_co_mat} buổi\n"
            "- Số buổi vắng: {so_buoi_vang} buổi\n\n"
            "2. Học phí kỳ {ky_hoc}:\n"
            "- Tổng tiền học phí: {tong_hoc_phi}\n"
            "- Đã nộp: {da_thanh_toan}\n"
            "- Còn lại cần thanh toán: {con_no}\n"
            "- Hạn thanh toán: {han_thanh_toan}\n\n"
            "Thông tin chuyển khoản:\n"
            "{thong_tin_chuyen_khoan}\n\n"
            "Kính chúc em {ten_hoc_sinh} tiếp tục phát huy tinh thần tự giác và đạt "
            "kết quả học tập ngày càng tiến bộ. Trân trọng cảm ơn Quý phụ huynh!"
        ),
    },
    {
        "name": "Nhắc học phí nhẹ nhàng, lịch sự",
        "category": "friendly_reminder",
        "content": (
            "Kính gửi {ten_phu_huynh},\n\n"
            "Trung tâm xin phép gửi lời chào và nhắc nhẹ Quý phụ huynh về khoản học phí "
            "kỳ {ky_hoc} của em {ten_hoc_sinh} ({ten_lop}) hiện còn: {con_no} "
            "(Hạn đóng: {han_thanh_toan}).\n\n"
            "Thông tin chuyển khoản:\n"
            "{thong_tin_chuyen_khoan}\n\n"
            "(Lưu ý: Nếu Quý phụ huynh đã chuyển khoản trước đó, xin vui lòng bỏ qua tin nhắn "
            "này hoặc nhắn lại để trung tâm cập nhật đối soát nhé ạ).\n\n"
            "Trung tâm xin chân thành cảm ơn sự đồng hành và thấu hiểu của Quý phụ huynh!"
        ),
    },
    {
        "name": "Xác nhận nhận tiền & Cảm ơn phụ huynh",
        "category": "payment_confirmation",
        "content": (
            "Kính gửi {ten_phu_huynh},\n\n"
            "Trung tâm xin trân trọng thông báo đã nhận được khoản thanh toán học phí "
            "kỳ {ky_hoc} của em {ten_hoc_sinh} (Lớp: {ten_lop}):\n"
            "- Số tiền vừa thanh toán: {so_tien_thanh_toan}\n"
            "- Tổng số tiền đã thanh toán: {da_thanh_toan}\n"
            "- Số tiền còn lại: {con_no}\n\n"
            "Trung tâm xin gửi lời cảm ơn sâu sắc tới Quý phụ huynh vì đã luôn tin tưởng, "
            "tạo điều kiện tốt nhất cho con học tập và đồng hành cùng trung tâm! "
            "Chúc con luôn chăm ngoan, học giỏi!"
        ),
    },
)

PLACEHOLDER_PATTERN = re.compile(r"\{([^{}\s]+)\}")
ALLOWED_PLACEHOLDERS = {
    # 1. Thông tin Định danh & Liên hệ
    "ten_hoc_sinh",
    "ten_phu_huynh",
    "ma_hoc_sinh",
    "ten_lop",
    "ky_hoc",
    # 2. Học phí & Công nợ
    "tong_hoc_phi",
    "da_thanh_toan",
    "con_no",
    "han_thanh_toan",
    "so_tien_thanh_toan",
    # 3. Chuyên cần Chung
    "so_buoi",
    "so_buoi_co_mat",
    "so_buoi_vang",
    # 4. Cơ chế Chốt ngày 20
    "so_buoi_da_hoc",
    "so_buoi_du_kien",
    "so_buoi_khau_tru",
    "tien_khau_tru",
    # 5. Thanh toán Ngân hàng
    "thong_tin_chuyen_khoan",
}

# Default transfer information shown when the caller has no bank details.
DEFAULT_TRANSFER_INFO = (
    "• STK: [Số tài khoản trung tâm]\n"
    "• Ngân hàng: [Tên ngân hàng]\n"
    "• Chủ tài khoản: [Tên trung tâm]\n"
    "• Cú pháp: [Mã HS] [Họ tên] HP [Kỳ]"
)

_TRANSFER_HEADER_PATTERN = re.compile(r"^\s*thông tin chuyển khoản\s*:?\s*$", re.IGNORECASE)
_DEDUCTION_KEYS = {"so_buoi_khau_tru", "tien_khau_tru"}


def _to_number(value: Any) -> Optional[float]:
    """Parse a placeholder value into a number for smart line pruning."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    # Accept both "1.500.000 đ" and "1500000.5" styles by keeping digits only.
    digits = re.sub(r"[^\d.-]", "", text.replace(",", "."))
    try:
        return float(digits) if digits not in ("", "-", ".") else None
    except ValueError:
        return None


def ensure_default_templates(db: Session) -> None:
    """Seed defaults only when missing; never overwrite user edits.

    A category is only seeded when no template (default or user-customized)
    with that category exists, so user-created templates are always safe.
    """
    existing_categories = {
        row.category
        for row in db.query(TuitionMessageTemplate.category).filter(
            TuitionMessageTemplate.deleted_at.is_(None),
        ).all()
    }
    created = False
    for item in DEFAULT_TUITION_TEMPLATES:
        if item["category"] in existing_categories:
            continue
        db.add(TuitionMessageTemplate(**item, is_default=True, is_active=True))
        created = True
    if created:
        db.flush()


def validate_template_content(content: str) -> list[str]:
    return sorted({key for key in PLACEHOLDER_PATTERN.findall(content) if key not in ALLOWED_PLACEHOLDERS})


def _prune_template_lines(content: str, values: dict[str, Any]) -> list[str]:
    """Drop lines/blocks whose data is empty so messages never show junk.

    Rules (TASK-04 5.2.B):
      - Deduction line ({so_buoi_khau_tru}/{tien_khau_tru}) is removed when the
        deducted session count is empty or <= 0.
      - Projected-session line ({so_buoi_du_kien}) is removed when the projected
        count is empty or <= 0.
      - The whole bank-transfer block ("Thông tin chuyển khoản:" + its lines,
        or any line containing {thong_tin_chuyen_khoan}) is removed when
        {con_no} is 0 - nothing left to pay.
    """
    deducted = _to_number(values.get("so_buoi_khau_tru"))
    projected = _to_number(values.get("so_buoi_du_kien"))
    con_no = _to_number(values.get("con_no"))
    transfer_hidden = con_no is not None and con_no <= 0

    lines = content.split("\n")
    result: list[str] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        keys_in_line = set(PLACEHOLDER_PATTERN.findall(line))
        if keys_in_line & _DEDUCTION_KEYS and (deducted is None or deducted <= 0):
            index += 1
            continue
        if "so_buoi_du_kien" in keys_in_line and (projected is None or projected <= 0):
            index += 1
            continue
        if transfer_hidden:
            if "thong_tin_chuyen_khoan" in keys_in_line:
                index += 1
                continue
            if _TRANSFER_HEADER_PATTERN.match(line):
                # Skip the header and every non-blank line of the block.
                index += 1
                while index < len(lines) and lines[index].strip() != "":
                    index += 1
                continue
        result.append(line)
        index += 1
    return result


def render_template(content: str, values: dict[str, Any]) -> str:
    def resolve(key: str) -> str:
        value = values.get(key)
        if value is None or value == "":
            if key == "thong_tin_chuyen_khoan":
                return DEFAULT_TRANSFER_INFO
            return "Chưa có dữ liệu"
        return str(value)

    pruned_lines = _prune_template_lines(content, values)
    rendered = "\n".join(PLACEHOLDER_PATTERN.sub(lambda m: resolve(m.group(1)), line) for line in pruned_lines)
    # Collapse blank-line runs left behind by pruned blocks.
    rendered = re.sub(r"\n{3,}", "\n\n", rendered).strip()
    return rendered
