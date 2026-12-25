from app.models.student import Student
from app.models.tuition import TuitionMessageTemplate, TuitionNoticeHistory
from app.services.tuition_messages import (
    ALLOWED_PLACEHOLDERS,
    DEFAULT_TUITION_TEMPLATES,
    render_template,
)
from tests.helpers import get_auth_headers


def test_default_tuition_templates_are_seeded_without_secrets(client, db_session):
    response = client.get("/tuition/message-templates", headers=get_auth_headers("admin"))
    assert response.status_code == 200, response.text
    items = response.json()
    assert len(items) >= 5
    assert any(item["name"] == "Thông báo học phí" for item in items)
    assert all("token" not in item["content"].lower() for item in items)
    assert db_session.query(TuitionMessageTemplate).count() == 0


def test_template_rejects_unknown_placeholder_and_allows_custom_template(client):
    headers = get_auth_headers("admin")
    invalid = client.post(
        "/tuition/message-templates",
        headers=headers,
        json={"name": "Sai", "content": "Xin chào {biến_không_tồn_tại}"},
    )
    assert invalid.status_code == 422

    valid = client.post(
        "/tuition/message-templates",
        headers=headers,
        json={"name": "Mẫu ngắn", "content": "{ten_hoc_sinh} còn {con_no}"},
    )
    assert valid.status_code == 200, valid.text
    assert valid.json()["is_default"] is False


def test_notice_history_snapshots_student_and_tracks_manual_copy(client, db_session):
    student = db_session.query(Student).filter(Student.id == 1).one()
    student.parent_name = "Phụ huynh Test"
    db_session.commit()
    headers = get_auth_headers("admin")
    response = client.post(
        "/tuition/notices/history",
        headers=headers,
        json={
            "student_id": student.id,
            "period": "2026-10",
            "content": "Thông báo học phí kiểm thử",
            "status": "copied",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["student_code"] == "S001"
    assert body["parent_name"] == "Phụ huynh Test"
    assert body["status"] == "copied"
    assert body["copied_at"] is not None

    listed = client.get("/tuition/notices/history?period=2026-10", headers=headers)
    assert listed.status_code == 200, listed.text
    assert listed.json()[0]["content"] == "Thông báo học phí kiểm thử"
    assert db_session.query(TuitionNoticeHistory).count() == 1


def test_notice_history_bulk_is_atomic_for_valid_items(client, db_session):
    headers = get_auth_headers("admin")
    response = client.post(
        "/tuition/notices/history/bulk",
        headers=headers,
        json={"items": [
            {"student_id": 1, "period": "2026-10", "content": "Tin 1", "status": "draft"},
            {"student_id": 1, "period": "2026-11", "content": "Tin 2", "status": "sent_manual"},
        ]},
    )
    assert response.status_code == 200, response.text
    assert response.json()["count"] == 2
    assert db_session.query(TuitionNoticeHistory).count() == 2


# ---------------------------------------------------------------------------
# TASK-04: Bộ 4 mẫu tin nhắn phụ huynh hàng tháng chuẩn hóa
# ---------------------------------------------------------------------------

def _template_content(category: str) -> str:
    return next(item["content"] for item in DEFAULT_TUITION_TEMPLATES if item["category"] == category)


def test_allowed_placeholders_contains_all_task04_keys():
    """Danh sách placeholders hợp lệ chứa đủ các khóa mới của TASK-04 (bộ 5.2.A)."""
    task04_keys = {
        "so_tien_thanh_toan",
        "so_buoi_da_hoc",
        "so_buoi_du_kien",
        "so_buoi_khau_tru",
        "tien_khau_tru",
        "thong_tin_chuyen_khoan",
    }
    assert task04_keys.issubset(ALLOWED_PLACEHOLDERS)
    assert ALLOWED_PLACEHOLDERS == {
        "ten_hoc_sinh", "ten_phu_huynh", "ma_hoc_sinh", "ten_lop", "ky_hoc",
        "tong_hoc_phi", "da_thanh_toan", "con_no", "han_thanh_toan", "so_tien_thanh_toan",
        "so_buoi", "so_buoi_co_mat", "so_buoi_vang",
        "so_buoi_da_hoc", "so_buoi_du_kien", "so_buoi_khau_tru", "tien_khau_tru",
        "thong_tin_chuyen_khoan",
    }


def test_render_template_with_cutoff_20_placeholders():
    """Render mẫu chốt ngày 20: đủ 3 nhóm buổi học và định dạng tiền VNĐ."""
    content = _template_content("tuition_cutoff_20")
    values = {
        "ten_phu_huynh": "Chị Lan",
        "ten_hoc_sinh": "Minh Anh",
        "ma_hoc_sinh": "HS042",
        "ten_lop": "Toán 9 Nâng Cao",
        "ky_hoc": "11/2026",
        "tong_hoc_phi": "500.000 đ",
        "da_thanh_toan": "0 đ",
        "con_no": "500.000 đ",
        "han_thanh_toan": "30/11/2026",
        "so_buoi_da_hoc": 6,
        "so_buoi_du_kien": 3,
        "so_buoi_khau_tru": 1,
        "tien_khau_tru": "-100.000 đ",
    }
    rendered = render_template(content, values)
    assert "Số buổi đã học (01-20): 6 buổi" in rendered
    assert "Số buổi dự kiến (21-hết tháng): 3 buổi" in rendered
    assert "Khấu trừ vắng có phép tháng trước: 1 buổi (-100.000 đ)" in rendered
    assert "{so_buoi_da_hoc}" not in rendered and "{tien_khau_tru}" not in rendered
    # Không truyền thong_tin_chuyen_khoan -> dùng giá trị mặc định có cấu trúc
    assert "• STK:" in rendered
    assert "• Cú pháp:" in rendered


def test_render_template_smart_pruning_zero_deduction():
    """Không có khấu trừ/buổi dự kiến -> dòng tự ẩn; con_no == 0 -> ẩn khối chuyển khoản."""
    content = _template_content("tuition_cutoff_20")
    base = {
        "ten_phu_huynh": "Chị Lan",
        "ten_hoc_sinh": "Minh Anh",
        "ma_hoc_sinh": "HS042",
        "ten_lop": "Toán 9",
        "ky_hoc": "11/2026",
        "tong_hoc_phi": "500.000 đ",
        "da_thanh_toan": "0 đ",
        "con_no": "500.000 đ",
        "han_thanh_toan": "30/11/2026",
        "so_buoi_da_hoc": 6,
    }
    pruned = render_template(content, dict(base, so_buoi_khau_tru=0, tien_khau_tru="0 đ", so_buoi_du_kien=0))
    assert "Khấu trừ vắng có phép" not in pruned
    assert "Số buổi dự kiến" not in pruned
    assert "Chưa có dữ liệu" not in pruned
    assert "• STK:" in pruned  # còn nợ -> vẫn hiện khối chuyển khoản

    # Đã đóng đủ tiền (con_no == 0): ẩn cả khối "Thông tin chuyển khoản"
    paid_full = render_template(content, dict(base, so_buoi_khau_tru=1, tien_khau_tru="-100.000 đ", con_no="0 đ"))
    assert "Thông tin chuyển khoản" not in paid_full
    assert "• STK:" not in paid_full
    assert "Khấu trừ vắng có phép tháng trước: 1 buổi (-100.000 đ)" in paid_full


def test_render_template_payment_confirmation():
    """Mẫu xác nhận thanh toán render đúng số tiền vừa thu và số nợ còn lại."""
    content = _template_content("payment_confirmation")
    rendered = render_template(content, {
        "ten_phu_huynh": "Chị Hồng",
        "ten_hoc_sinh": "Quang Huy",
        "ten_lop": "Tiếng Anh 9",
        "ky_hoc": "11/2026",
        "so_tien_thanh_toan": "2.000.000 đ",
        "da_thanh_toan": "2.000.000 đ",
        "con_no": "0 đ",
    })
    assert "Số tiền vừa thanh toán: 2.000.000 đ" in rendered
    assert "Tổng số tiền đã thanh toán: 2.000.000 đ" in rendered
    assert "Số tiền còn lại: 0 đ" in rendered
    assert "{so_tien_thanh_toan}" not in rendered


def test_ensure_default_templates_seeds_all_four_standard_categories(client, db_session):
    """Seed đủ 4 danh mục chuẩn mới mà không đụng vào mẫu tùy chỉnh của người dùng."""
    from app.services.tuition_messages import ensure_default_templates

    db_session.add(TuitionMessageTemplate(
        name="Mẫu tùy chỉnh của trung tâm",
        category="tuition_cutoff_20",
        content="Mẫu riêng: {ten_hoc_sinh} còn {con_no}",
        is_default=False,
        is_active=True,
    ))
    db_session.commit()

    ensure_default_templates(db_session)
    db_session.commit()

    categories = {
        row.category
        for row in db_session.query(TuitionMessageTemplate.category).filter(
            TuitionMessageTemplate.deleted_at.is_(None),
        ).all()
    }
    assert {"tuition_cutoff_20", "monthly_academic_tuition", "friendly_reminder", "payment_confirmation"} <= categories

    # Mẫu tùy chỉnh cùng category không bị ghi đè hay nhân bản
    custom_rows = db_session.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.category == "tuition_cutoff_20",
        TuitionMessageTemplate.deleted_at.is_(None),
    ).all()
    assert len(custom_rows) == 1
    assert custom_rows[0].name == "Mẫu tùy chỉnh của trung tâm"
    assert custom_rows[0].is_default is False

    # Gọi lần nữa vẫn idempotent, không seed trùng
    ensure_default_templates(db_session)
    db_session.commit()
    assert db_session.query(TuitionMessageTemplate).filter(
        TuitionMessageTemplate.category == "friendly_reminder",
        TuitionMessageTemplate.deleted_at.is_(None),
    ).count() == 1


def test_custom_template_with_new_placeholders_validation(client):
    """Mẫu tùy chỉnh dùng placeholder mới qua API thành công; biến lạ bị chặn 422."""
    headers = get_auth_headers("admin")
    valid = client.post(
        "/tuition/message-templates",
        headers=headers,
        json={
            "name": "Mẫu chốt 20 riêng",
            "category": "tuition_cutoff_20",
            "content": "{ten_hoc_sinh} đã học {so_buoi_da_hoc} buổi, dự kiến {so_buoi_du_kien} buổi, chuyển khoản: {thong_tin_chuyen_khoan}",
        },
    )
    assert valid.status_code == 200, valid.text
    assert valid.json()["is_default"] is False

    invalid = client.post(
        "/tuition/message-templates",
        headers=headers,
        json={"name": "Sai biến", "content": "Số tiền {so_tien_vừa_thu} không hợp lệ"},
    )
    assert invalid.status_code == 422

    # Xác nhận API danh sách mẫu trả về đủ metadata cho 4 mẫu mới
    listed = client.get("/tuition/message-templates", headers=headers)
    assert listed.status_code == 200, listed.text
    listed_categories = {item["category"] for item in listed.json()}
    assert {"tuition_cutoff_20", "monthly_academic_tuition", "friendly_reminder", "payment_confirmation"} <= listed_categories
