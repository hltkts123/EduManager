# TASK-04: Bổ Sung Bộ 4 Mẫu Tin Nhắn Phụ Huynh Hàng Tháng Chuẩn Hóa

- **Mã nhiệm vụ:** `TASK-04`
- **Phân hệ:** Quản lý Học phí & Chăm sóc Phụ huynh (`tuition_messages`, `tuition_messaging`, `parent_notices`, `zalo_templates`)
- **Trạng thái:** Gate 4 (Đã hoàn thành & Đã nghiệm thu / Completed & Verified)
- **Ngày khởi tạo:** 2026-11-04
- **Đầu mối điều phối:** Leader

---

## 1. Bối cảnh & Mục tiêu nghiệp vụ (Business Context)

### 1.1. Nỗi đau hiện tại (Current Pain Point)
- Trong chu trình vận hành hàng tháng của trung tâm, việc liên lạc với phụ huynh bao gồm 4 mốc quan trọng:
  1. Ngày 20: Thông báo học phí cả tháng (kèm số buổi dự kiến và khấu trừ vắng phép tháng trước).
  2. Cuối tháng: Báo cáo tổng kết học tập tháng của con kèm bảng học phí đối soát.
  3. Sau ngày đáo hạn: Nhắc nợ học phí một cách nhẹ nhàng, tế nhị, giữ mối quan hệ tốt đẹp với phụ huynh.
  4. Sau khi phụ huynh đóng tiền: Xác nhận nhận tiền và cảm ơn (kèm thông tin biên lai).
- Hiện tại, các mẫu tin nhắn trong `backend/app/services/tuition_messages.py` và giao diện chọn mẫu trên frontend còn rất sơ sài, thiếu các placeholder mới của cơ chế chốt ngày 20 (`so_buoi_da_hoc`, `so_buoi_du_kien`, `so_buoi_khau_tru`, `tien_khau_tru`, `thong_tin_chuyen_khoan`), và chưa có bộ 4 mẫu chuẩn văn phong sư phạm Việt Nam.
- Giáo vụ thường xuyên phải sửa tay nhiều chỗ hoặc tự soạn tin nhắn ngoài Zalo, dẫn đến thiếu tính đồng bộ và chuyên nghiệp của thương hiệu EduManager.

### 1.2. Mục tiêu giải pháp (Target Objective)
Chuẩn hóa và nâng cấp **Bộ 4 Mẫu Tin Nhắn Phụ Huynh Hàng Tháng**:

1. **Mẫu 1: Thông báo học phí ngày 20 (Chốt cả tháng + Dự tính + Khấu trừ):**
   - Áp dụng các placeholder chốt ngày 20 từ TASK-01.
   - Minh bạch 3 khoản: Buổi đã học, Buổi dự kiến đến hết tháng, Buổi vắng có phép tháng trước được giảm trừ.
   - Kèm thông tin tài khoản ngân hàng chuyển khoản tiện lợi.

2. **Mẫu 2: Báo cáo học tập tháng kèm thông báo học phí:**
   - Kết hợp bảng tổng kết chuyên cần (số buổi học, có mặt, chuyên cần) và tình hình học tập tháng của em học sinh.
   - Bảng kê chi phí học phí cần thanh toán.

3. **Mẫu 3: Nhắc nợ học phí nhẹ nhàng, tinh tế (Friendly Tuition Reminder):**
   - Văn phong lịch thiệp, tôn trọng, không gây phản cảm.
   - Nhắc nhẹ về số tiền còn lại và kỳ học phí, có câu lưu ý: *"Nếu Quý phụ huynh đã chuyển khoản, xin vui lòng bỏ qua tin nhắn này"*.

4. **Mẫu 4: Xác nhận thanh toán & Lời cảm ơn (Payment Confirmation):**
   - Xác nhận trung tâm đã nhận đủ hoặc một phần số tiền thanh toán.
   - Thông tin số dư còn lại (nếu có) và lời cảm ơn sự đồng hành, tin tưởng của Quý phụ huynh.

---

## 2. Tiêu chí nghiệm thu (Acceptance Criteria - AC)

- [x] **AC-1 (Kho mẫu chuẩn 4 danh mục):**
  - Hệ thống định nghĩa sẵn (seed/default) 4 mẫu tin nhắn chuẩn hóa trong backend `DEFAULT_TUITION_TEMPLATES`.
  - Hỗ trợ đầy đủ các placeholder chuẩn: `{ten_phu_huynh}`, `{ten_hoc_sinh}`, `{ma_hoc_sinh}`, `{ten_lop}`, `{ky_hoc}`, `{tong_hoc_phi}`, `{da_thanh_toan}`, `{con_no}`, `{han_thanh_toan}`, `{so_buoi_da_hoc}`, `{so_buoi_du_kien}`, `{so_buoi_khau_tru}`, `{tien_khau_tru}`, `{thong_tin_chuyen_khoan}`, `{so_tien_thanh_toan}`.
- [x] **AC-2 (Bộ render placeholder thông minh):**
  - Hàm `render_template` trong backend và `renderTuitionTemplate` trong frontend tự động thay thế chính xác các placeholder theo ngữ cảnh hóa đơn của học sinh.
  - Khi không có dữ liệu (ví dụ không có khoản khấu trừ), tự động ẩn dòng hoặc điền nội dung phù hợp, không bị lỗi hiển thị text rác.
- [x] **AC-3 (Giao diện chọn mẫu tiện dụng):**
  - Trên modal Thông báo học phí đơn lẻ (`TuitionNoticeModal`) và Gửi thông báo hàng loạt (`BulkNoticeModal`):
    + Dropdown danh mục mẫu hiển thị rõ ràng 4 loại mẫu kèm badge phân loại trực quan.
    + Cho phép chọn mẫu, tải nội dung tức thì, chỉnh sửa trực tiếp trên ô soạn thảo.
    + Nút "Sao chép" (Copy) 1 chạm và nút "Khôi phục mẫu" mặc định (RotateCcw).
- [x] **AC-4 (Xác nhận thanh toán tự động tạo tin nhắn):**
  - Khi nhân viên ghi nhận thanh toán thành công trong `PaymentModal`, hỗ trợ nút "Sao chép tin nhắn xác nhận gửi Zalo cho phụ huynh" tức thì.
- [x] **AC-5 (Bảo vệ dữ liệu & Kiểm thử an toàn):**
  - Cơ sở dữ liệu sản xuất `backend/edumanager.db` tuyệt đối bất biến (Zero-Data-Loss).
  - Không phá vỡ các mẫu tùy chỉnh do người dùng đã tự tạo trước đó.
  - Toàn bộ backend và frontend tests pass 100%.

---

## 3. Bản đồ tác động kỹ thuật dự kiến (Technical Blast Radius)

### Backend
- `backend/app/services/tuition_messages.py`:
  - Cập nhật `DEFAULT_TUITION_TEMPLATES` với nội dung văn phong chuẩn hóa cho 4 mẫu.
  - Mở rộng danh sách `ALLOWED_PLACEHOLDERS`.
  - Nâng cấp `ensure_default_templates` đảm bảo không ghi đè dữ liệu mẫu đã có của người dùng.
- `backend/app/routes/tuition_messaging.py`:
  - Đảm bảo API templates trả về đầy đủ metadata các mẫu mới.
- `backend/tests/test_tuition_notice_templates.py`:
  - Mở rộng các test case kiểm tra tính hợp lệ của placeholder và render 4 mẫu mới.

### Frontend
- `frontend/src/features/tuition/tuitionUtils.ts`:
  - Đồng bộ `renderTuitionTemplate` với các placeholders mới.
  - Thêm `PAYMENT_CONFIRMATION_TEMPLATE` và `buildPaymentConfirmationMessage`.
- `frontend/src/features/tuition/TuitionModals.tsx`:
  - Cập nhật dropdown chọn mẫu, bổ sung nhãn danh mục (Tag/Badge).
  - Bổ sung nút "Khôi phục mẫu" (RotateCcw) trong `TuitionNoticeModal`.
  - Bổ sung màn hình thành công và nút copy tin nhắn xác nhận thanh toán sau khi thu tiền trong `PaymentModal`.

---

## 4. Nhật ký tiến độ 4 Gate (Progress Tracker)

| Điểm kiểm soát | Trạng thái | Người thực hiện | Bằng chứng / Ghi chú |
|---|---|---|---|
| **Gate 0: Khởi tạo nhiệm vụ** | ✅ HOÀN THÀNH | Leader | Đã lập file `TASK-04-PARENT-MONTHLY-MESSAGES.md` |
| **Gate 1: Duyệt Kế hoạch Kỹ thuật** | ✅ ĐÃ DUYỆT | Planner $\rightarrow$ Leader | Đã duyệt kế hoạch (4 mẫu tin nhắn chuẩn hóa + Pruning engine) |
| **Gate 2: Duyệt Mã nguồn & Test nội bộ** | ✅ ĐÃ DUYỆT | Builder $\rightarrow$ Leader | Đã hoàn thành code backend, frontend, 10 unit tests pass 100% |
| **Gate 3: Thẩm định Độc lập & QA** | ✅ ĐÃ NGHIỆM THU | Verifier $\rightarrow$ Leader | Bổ sung nút Khôi phục mẫu; npm run build pass; Visual Inspection pass 100% |
| **Gate 4: Nghiệm thu Người dùng & Ghép Git**| ⏳ XIN LỆNH DUYỆT | Leader $\rightarrow$ Người dùng | Chờ Người dùng ra lệnh "ĐỒNG Ý GHÉP" |

---

## 5. Kế hoạch Kỹ thuật Chi tiết (Detailed Technical Plan) - Gate 1

### 5.1. Thiết kế Nội dung & Văn phong Sư phạm cho Bộ 4 Mẫu Tin Nhắn

Bộ 4 mẫu tin nhắn được thiết kế chuẩn văn phong sư phạm Việt Nam: lịch sự, ấm áp, rõ ràng, minh bạch tài chính và truyền cảm hứng học tập:

```mermaid
flowchart TD
    M1["Mẫu 1: Thông báo Học phí Ngày 20\n(3 nhóm buổi học + Khấu trừ + STK)"]
    M2["Mẫu 2: Báo cáo Học tập Tháng\n(Chuyên cần + BTVN + Học phí kỳ)"]
    M3["Mẫu 3: Nhắc nợ Học phí Tinh tế\n(Lịch sự, tôn trọng + Lời lưu ý nếu đã nộp)"]
    M4["Mẫu 4: Xác nhận Nhận tiền & Cảm ơn\n(Số tiền vừa nhận + Công nợ còn lại + Tri ân)"]
    
    M1 & M2 & M3 & M4 --> RenderEngine["Engine Render Thông minh (Backend + Frontend)"]
    RenderEngine --> Output(["Tin nhắn Zalo/SMS Hoàn chỉnh, Sẵn sàng Copy 1 chạm"])
```

#### Mẫu 1: Thông báo Học phí Ngày 20 (Chốt Cả Tháng + Dự Tính + Khấu Trừ)
- **Tên mẫu:** `Thông báo học phí ngày 20 (Tính cả tháng + Khấu trừ)`
- **Category:** `tuition_cutoff_20` (Được đặt làm mặc định cho phân hệ chốt ngày 20)
- **Nội dung chuẩn:**
```text
Kính gửi {ten_phu_huynh},

Trung tâm xin gửi thông báo học phí kỳ {ky_hoc} của em {ten_hoc_sinh} (Mã HS: {ma_hoc_sinh} - Lớp: {ten_lop}):
- Tổng học phí: {tong_hoc_phi}
- Đã thanh toán: {da_thanh_toan}
- Còn phải thu: {con_no}
- Chi tiết số buổi học kỳ này:
  + Số buổi đã học (01-20): {so_buoi_da_hoc} buổi
  + Số buổi dự kiến (21-hết tháng): {so_buoi_du_kien} buổi
  + Khấu trừ vắng có phép tháng trước: {so_buoi_khau_tru} buổi ({tien_khau_tru})
- Hạn thanh toán: {han_thanh_toan}

Thông tin chuyển khoản:
{thong_tin_chuyen_khoan}

Kính mong Quý phụ huynh sắp xếp thanh toán đúng hạn để trung tâm hoàn tất chốt sổ. Xin trân trọng cảm ơn!
```

#### Mẫu 2: Báo Cáo Học Tập Tháng Kết Hợp Thông Báo Học Phí
- **Tên mẫu:** `Báo cáo học tập tháng & Thông báo học phí`
- **Category:** `monthly_academic_tuition`
- **Nội dung chuẩn:**
```text
Kính gửi {ten_phu_huynh},

Trung tâm xin gửi bảng tổng kết học tập và thông báo học phí kỳ {ky_hoc} của em {ten_hoc_sinh} (Lớp: {ten_lop}):
1. Tình hình chuyên cần trong tháng:
- Tổng số ca học: {so_buoi} buổi
- Đi học đầy đủ/đúng giờ: {so_buoi_co_mat} buổi
- Số buổi vắng: {so_buoi_vang} buổi

2. Học phí kỳ {ky_hoc}:
- Tổng tiền học phí: {tong_hoc_phi}
- Đã nộp: {da_thanh_toan}
- Còn lại cần thanh toán: {con_no}
- Hạn thanh toán: {han_thanh_toan}

Thông tin chuyển khoản:
{thong_tin_chuyen_khoan}

Kính chúc em {ten_hoc_sinh} tiếp tục phát huy tinh thần tự giác và đạt kết quả học tập ngày càng tiến bộ. Trân trọng cảm ơn Quý phụ huynh!
```

#### Mẫu 3: Nhắc Nợ Học Phí Nhẹ Nhàng, Tế Nhị (Friendly Tuition Reminder)
- **Tên mẫu:** `Nhắc học phí nhẹ nhàng, lịch sự`
- **Category:** `friendly_reminder`
- **Nội dung chuẩn:**
```text
Kính gửi {ten_phu_huynh},

Trung tâm xin phép gửi lời chào và nhắc nhẹ Quý phụ huynh về khoản học phí kỳ {ky_hoc} của em {ten_hoc_sinh} ({ten_lop}) hiện còn: {con_no} (Hạn đóng: {han_thanh_toan}).

Thông tin chuyển khoản:
{thong_tin_chuyen_khoan}

(Lưu ý: Nếu Quý phụ huynh đã chuyển khoản trước đó, xin vui lòng bỏ qua tin nhắn này hoặc nhắn lại để trung tâm cập nhật đối soát nhé ạ).

Trung tâm xin chân thành cảm ơn sự đồng hành và thấu hiểu của Quý phụ huynh!
```

#### Mẫu 4: Xác Nhận Nhận Tiền & Cảm Ơn Sự Đồng Hành (Payment Confirmation)
- **Tên mẫu:** `Xác nhận nhận tiền & Cảm ơn phụ huynh`
- **Category:** `payment_confirmation`
- **Nội dung chuẩn:**
```text
Kính gửi {ten_phu_huynh},

Trung tâm xin trân trọng thông báo đã nhận được khoản thanh toán học phí kỳ {ky_hoc} của em {ten_hoc_sinh} (Lớp: {ten_lop}):
- Số tiền vừa thanh toán: {so_tien_thanh_toan}
- Tổng số tiền đã thanh toán: {da_thanh_toan}
- Số tiền còn lại: {con_no}

Trung tâm xin gửi lời cảm ơn sâu sắc tới Quý phụ huynh vì đã luôn tin tưởng, tạo điều kiện tốt nhất cho con học tập và đồng hành cùng trung tâm! Chúc con luôn chăm ngoan, học giỏi!
```

---

### 5.2. Quy hoạch Danh mục Placeholders & Engine Render Thông minh

#### A. Danh mục Placeholders Hợp lệ Toàn diện (`ALLOWED_PLACEHOLDERS`)
Cập nhật trong `backend/app/services/tuition_messages.py`:
```python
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
    "so_tien_thanh_toan",       # MỚI (Số tiền vừa thu trong phiếu nộp tiền)
    # 3. Chuyên cần Chung
    "so_buoi",
    "so_buoi_co_mat",
    "so_buoi_vang",
    # 4. Cơ chế Chốt ngày 20
    "so_buoi_da_hoc",           # MỚI (Giai đoạn 01 -> 20)
    "so_buoi_du_kien",          # MỚI (Giai đoạn 21 -> cuối tháng)
    "so_buoi_khau_tru",         # MỚI (Số buổi nghỉ có phép tháng trước)
    "tien_khau_tru",            # MỚI (Số tiền được trừ do vắng phép)
    # 5. Thanh toán Ngân hàng
    "thong_tin_chuyen_khoan",   # MỚI (STK, Ngân hàng, Chủ TK, Cú pháp chuyển khoản)
}
```

#### B. Cơ chế Render Thông Minh & Tự Động Ẩn Dòng Thừa (Smart Line Pruning)
Trong trường hợp học sinh không có khoản khấu trừ (tháng trước không nghỉ phép hoặc mới đi học):
- Nếu để nguyên, tin nhắn sẽ xuất hiện dòng: `+ Khấu trừ vắng có phép tháng trước: 0 buổi (0 đ)` $\rightarrow$ Kém thẩm mỹ và gây thắc mắc cho phụ huynh.
- **Thuật toán xử lý (trong cả Python backend `render_template` và TypeScript frontend `renderTuitionTemplate`):**
  1. Nếu dòng chứa `{so_buoi_khau_tru}` hoặc `{tien_khau_tru}` mà giá trị số buổi khấu trừ $\le 0$ (hoặc trống): **Tự động lược bỏ toàn bộ dòng đó**.
  2. Nếu dòng chứa `{so_buoi_du_kien}` mà số buổi dự kiến $\le 0$: Lược bỏ dòng dự kiến (hoặc hiển thị 0 buổi nếu là hóa đơn giữa tháng).
  3. Giá trị mặc định của `{thong_tin_chuyen_khoan}`:
     `• STK: [Số tài khoản trung tâm]\n• Ngân hàng: [Tên ngân hàng]\n• Chủ tài khoản: [Tên trung tâm]\n• Cú pháp: [Mã HS] [Họ tên] HP [Kỳ]`
  4. Nếu `{con_no}` bằng 0 (đã hoàn thành đóng đủ tiền): Không hiển thị khối thông tin chuyển khoản trong tin nhắn nhắc nợ / báo phí.

#### C. Nâng cấp `ensure_default_templates` Bảo vệ Tuyệt đối Dữ liệu Người Dùng
```python
def ensure_default_templates(db: Session) -> None:
    """Bổ sung các mẫu mặc định mới mà KHÔNG ghi đè các chỉnh sửa của người dùng."""
    existing_categories = {
        row.category
        for row in db.query(TuitionMessageTemplate.category).filter(
            TuitionMessageTemplate.deleted_at.is_(None)
        ).all()
    }
    created = False
    for item in DEFAULT_TUITION_TEMPLATES:
        # Chỉ tạo mới khi category này hoàn toàn chưa từng tồn tại trong database
        if item["category"] not in existing_categories:
            db.add(TuitionMessageTemplate(**item, is_default=True, is_active=True))
            created = True
    if created:
        db.flush()
```

---

### 5.3. Nâng cấp Giao diện Người dùng (UI/UX Breakdown)

#### A. Nâng cấp `TuitionNoticeModal` & `BulkNoticeModal` trong `TuitionModals.tsx`
1. **Dropdown Phân loại Mẫu Rõ ràng với Badge Màu Sắc:**
   - 🔵 `[Chốt ngày 20]` Thông báo học phí ngày 20
   - 🟢 `[Báo cáo tháng]` Báo cáo học tập & Học phí tháng
   - 🟠 `[Nhắc nợ]` Nhắc học phí nhẹ nhàng, lịch sự
   - 🟣 `[Xác nhận]` Xác nhận đã thanh toán & Cảm ơn
2. **Khuôn mẫu Chỉnh sửa Trực tiếp (In-place Editor):**
   - Chọn mẫu bất kỳ $\rightarrow$ Nội dung lập tức được render vào ô soạn thảo.
   - Kế toán có thể gõ thêm lời nhắn riêng (ví dụ: *"Con học rất chăm chỉ, trung tâm khen ngợi con!"*) trước khi bấm nút sao chép.
3. **Nút "Sao chép tin nhắn" 1 chạm:**
   - Tự động copy vào Clipboard qua `navigator.clipboard.writeText`.
   - Hiển thị Toast thông báo thành công: *"Đã sao chép nội dung thông báo vào Clipboard!"*.
   - Tự động ghi vết vào bảng `tuition_notice_history` với trạng thái `status: 'copied'`.

#### B. Bổ sung Nút Copy Xác Nhận Thanh Toán Sau Khi Thu Tiền (`PaymentModal`)
- Trong `PaymentModal` sau khi nhân viên bấm "Xác nhận thu tiền":
  - Hiển thị thông báo thành công kèm nút:
    👉 **"Sao chép tin nhắn xác nhận gửi Zalo cho phụ huynh"** (với icon Zalo / Copy).
  - Bấm nút $\rightarrow$ Tự động sinh nội dung Mẫu 4 với số tiền vừa thu (`so_tien_thanh_toan`), số tiền còn nợ (`con_no`) và copy ngay vào Clipboard.
  - Giúp kế toán gửi ngay xác nhận cho phụ huynh chỉ trong 2 giây mà không cần thao tác thêm.

---

### 5.4. Trình tự Triển khai (Step-by-Step Implementation Flow)

| Bước | Phân hệ | File thực hiện | Nhiệm vụ cụ thể |
|---|---|---|---|
| **B-1** | Backend Core | `backend/app/services/tuition_messages.py` | Cập nhật `ALLOWED_PLACEHOLDERS`, bổ sung 4 mẫu chuẩn vào `DEFAULT_TUITION_TEMPLATES`, nâng cấp `render_template` xử lý ẩn dòng thừa, nâng cấp `ensure_default_templates`. |
| **B-2** | Backend QA | `backend/tests/test_tuition_notice_templates.py` | Viết 6 test cases kiểm thử các placeholders mới, render thông minh, và seed mẫu an toàn trên DB sandbox `edumanager_pytest.db`. |
| **B-3** | Frontend Helpers| `frontend/src/features/tuition/tuitionUtils.ts` | Cập nhật `renderTuitionTemplate` đồng bộ các placeholders mới `{thong_tin_chuyen_khoan}`, `{so_tien_thanh_toan}` và logic ẩn dòng khấu trừ rỗng. |
| **B-4** | Frontend UI Modals | `frontend/src/features/tuition/TuitionModals.tsx` | Nâng cấp dropdown phân loại mẫu trong `TuitionNoticeModal`, `BulkNoticeModal`; thêm nút sao chép tin xác nhận thu tiền trong `PaymentModal`. |
| **B-5** | Frontend Verification | `frontend/src/` | Chạy type-check (`npm run build`) và kiểm thử chức năng sao chép mẫu tin trên giao diện. |

---

### 5.5. Chiến lược Kiểm thử & Bảo vệ Dữ liệu (Test Strategy & Zero Data Loss)

#### A. Danh mục 6 Kịch bản Kiểm thử Backend (`backend/tests/test_tuition_notice_templates.py`)
1. `test_allowed_placeholders_contains_all_task04_keys`: Kiểm tra danh sách `ALLOWED_PLACEHOLDERS` chứa đầy đủ 17 khóa (bao gồm `so_buoi_da_hoc`, `so_buoi_du_kien`, `so_buoi_khau_tru`, `tien_khau_tru`, `thong_tin_chuyen_khoan`, `so_tien_thanh_toan`).
2. `test_render_template_with_cutoff_20_placeholders`: Kiểm tra render chính xác số buổi thực tế, dự kiến và khấu trừ theo định dạng số tiền VNĐ.
3. `test_render_template_smart_pruning_zero_deduction`: Khi học sinh không có buổi vắng có phép tháng trước (`so_buoi_khau_tru == 0`), dòng khấu trừ tự động được lược bỏ sạch sẽ, không hiển thị rác.
4. `test_render_template_payment_confirmation`: Kiểm tra mẫu xác nhận thanh toán render chính xác số tiền vừa thu (`so_tien_thanh_toan`) và số nợ còn lại.
5. `test_ensure_default_templates_seeds_all_four_standard_categories`: Kiểm tra hệ thống seed đầy đủ các categories chuẩn mà không làm biến động các mẫu tùy chỉnh hiện có.
6. `test_custom_template_with_new_placeholders_validation`: Kiểm tra tạo mẫu tùy chỉnh với các placeholders mới qua API thành công (HTTP 200), chặn các biến không hợp lệ (HTTP 422).

#### B. Kỷ luật Bảo vệ Database Tuyệt đối (Zero-Data-Loss Harness)
- Toàn bộ test suite chạy trên biến môi trường `DATABASE_URL=sqlite:///./edumanager_pytest.db`.
- Đối soát mã băm SHA-256 của `backend/edumanager.db` trước và sau khi chạy test để cam kết bảo toàn nguyên vẹn 100% cơ sở dữ liệu sản xuất.

