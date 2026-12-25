# TASK-04 — Builder Report (Rà soát & Đối chiếu)

- **Mã nhiệm vụ:** TASK-04 — Bộ 4 mẫu tin nhắn phụ huynh hàng tháng chuẩn hóa
- **Vai trò thực hiện:** Builder (Qoder)
- **Ngày thực hiện:** 2026-11-06
- **Kết luận:** **Còn thiếu 1 hạng mục AC-3** (nút "Khôi phục mẫu mặc định"). 4/5 AC còn lại **ĐẠT**. Builder **không bổ sung code mới**, **không commit** — chờ Gate 1.
- **Điểm khác biệt căn bản so với TASK-01/02/03:** TASK-04 **CHƯA ĐƯỢC GHÉP**. Toàn bộ implementation nằm ở **working tree chưa commit**, và file task ghi **Gate 1: ⏳ CHỜ LEADER DUYỆT**.

---

## 1. ⚠️ VẤN ĐỀ TRẠNG THÁI (cần Leader xử lý trước mọi nghiệm thu)

| Kiểm tra | Kết quả |
|---|---|
| `git log --all --grep="TASK-04"` | **Không có commit nào** cho TASK-04 |
| `docs/tasks/TASK-04-PARENT-MONTHLY-MESSAGES.md:5` | `Trạng thái: **Gate 0** (Đã khởi tạo nhiệm vụ)` |
| Bảng Gate, dòng 91–95 | Gate 0 ✅; **Gate 1 `⏳ CHỜ LEADER DUYỆT`**; Gate 2/3/4 `🔒 CHƯA MỞ` |
| `git status docs/tasks/TASK-04-...md` | `??` — **file task cũng chưa được tracking** |
| `git diff --stat` 5 file trong phạm vi | **+573 / −23 dòng, TẤT CẢ CHƯA COMMIT** |

→ **Code đã viết trước khi Gate 1 được duyệt.** Theo quy trình 2 cửa sổ (AGENTS.md mục 2 & 3), Builder không có thẩm quyền mở Gate 2 hay tự hợp thức hóa. Builder giữ nguyên hiện trạng, chỉ rà soát và báo cáo.

---

## 2. Đối chiếu AC-1..AC-5 với mã nguồn (working tree)

### ✅ AC-1 — Kho mẫu chuẩn 4 danh mục: **ĐẠT**

`backend/app/services/tuition_messages.py:13` `DEFAULT_TUITION_TEMPLATES` chứa **đủ 4 mẫu mới**:

| # | category | Tên mẫu | Dòng |
|---|---|---|---|
| 1 | `tuition_cutoff_20` | Thông báo học phí ngày 20 (Tính cả tháng + Khấu trừ) | 52-71 |
| 2 | `monthly_academic_tuition` | Báo cáo học tập tháng & Thông báo học phí | 72-95 |
| 3 | `friendly_reminder` | Nhắc học phí nhẹ nhàng, lịch sự | 96-110 |
| 4 | `payment_confirmation` | Xác nhận nhận tiền & Cảm ơn phụ huynh | 111-124 |

- 5 category cũ (`tuition`, `due_soon`, `overdue`, `paid`, `attendance` tại `:16, 31, 36, 41, 46`) được **giữ nguyên**, không bị trùng hay xóa.
- **15/15 placeholder AC-1 liệt kê** đều có trong `ALLOWED_PLACEHOLDERS` (`:127-151`), chia 5 nhóm có chú thích: định danh, học phí & công nợ, chuyên cần chung, cơ chế chốt ngày 20, ngân hàng.
- Mẫu 3 có đúng câu chữ "lưu ý nếu đã đóng thì bỏ qua" theo đề bài (`:104-105`).
- Khối "Thông tin chuyển khoản:" xuất hiện trong mẫu 1/2/3 tại `:67`, `:88`, `:102` — là target của rule pruning STK.

### ✅ AC-2 — Bộ render & pruning thông minh: **ĐẠT, backend–frontend tương đồng**

| Hành vi pruning | Backend | Frontend |
|---|---|---|
| Ẩn dòng khấu trừ khi `so_buoi_khau_tru` ≤ 0 hoặc rỗng | `tuition_messages.py:208-247` (`_DEDUCTION_KEYS` tại `:162`) | `tuitionUtils.ts` `pruneTemplateLines` (dòng kiểm `so_buoi_khau_tru`/`tien_khau_tru`) |
| Ẩn dòng buổi dự kiến khi `so_buoi_du_kien` ≤ 0 | như trên | như trên |
| Ẩn **cả khối** "Thông tin chuyển khoản" khi `con_no` ≤ 0 | `:234-244` (`_TRANSFER_HEADER_PATTERN:161` + quét tới dòng trống) | `pruneTemplateLines` (while-skip tới dòng trống) |
| Gộp dòng trống còn lại | `render_template:268` `re.sub(r"\n{3,}", "\n\n", …)` | `rendered.replace(/\n{3,}/g, '\n\n').trim()` |
| Placeholder lạ | `validate_template_content:204` → từ chối (test `:21`, `:226`) | thay bằng `'Chưa có dữ liệu'` |
| STK mặc định khi thiếu | `DEFAULT_TRANSFER_INFO:154-160` | `DEFAULT_TRANSFER_INFO` + substitue `[Mã HS] [Họ tên] HP [Kỳ]` |

Hỗ trợ `extraValues` phía frontend (`renderTuitionTemplate(template, student, period, extraValues)`) cho phép truyền `{so_tien_thanh_toan}`, `{da_thanh_toan}`, `{con_no}` từ luồng thu tiền — đúng thiết kế mẫu 4.

### ⚠️ AC-3 — Giao diện chọn mẫu: **THIẾU 1 Ý**

| Ý trong AC-3 | Vị trí mã | Trạng thái |
|---|---|---|
| Dropdown hiển thị rõ 4 loại mẫu (single + bulk) | `TuitionModals.tsx:433` (`TuitionNoticeModal`), `:534` (`BulkNoticeModal`) — qua `formatTemplateOptionLabel` (`tuitionUtils.ts` `TEMPLATE_CATEGORY_META` 4 nhãn 🔵🟢🟠🟣) | ✅ |
| Chọn mẫu → tải nội dung tức thì | `Tuition.tsx:273-275` (đơn lẻ) và `:297-302` (hàng loạt, per-student drafts) | ✅ |
| Chỉnh sửa trực tiếp trên ô soạn thảo | `TuitionModals.tsx:447-457` textarea `noticeDraft` `onChange` | ✅ |
| Nút "Sao chép" 1 chạm | `TuitionModals.tsx:476-483` ("Sao chép nội dung"/"Đã sao chép"); bulk: `:537`, `:544` | ✅ |
| **Nút "Khôi phục mẫu mặc định"** | `grep -rn "Khôi phục\|restoreTemplate\|resetTemplate\|RotateCcw" frontend/src/features/tuition frontend/src/pages/Tuition.tsx` → **0 kết quả** | ❌ **THIẾU** |

**Mô tả lỗ hổng:** sau khi người dùng sửa nội dung trong `noticeDraft`, **không có cách nào khôi phục nguyên văn mẫu gốc** — họ chỉ có thể chọn lại template (và điều này chỉ tái-render từ template, mất mọi chỉnh sửa nhưng không có xác nhận). AC-3 ghi rõ "+ Nút 'Khôi phục mẫu mặc định'" nên đây là **thiếu phạm vi**, không phải lỗi diễn đạt.

**Đề xuất (chờ Leader duyệt Gate 1, Builder không tự làm):** thêm button `RotateCcw` cạnh "Sao chép nội dung", onClick gọi lại `handleNoticeTemplateChange(selectedMessageTemplateId)`; nếu muốn an toàn hơn thì thêm `window.confirm` khi draft đã modified.

### ✅ AC-4 — Xác nhận thanh toán tự động sinh tin nhắn: **ĐẠT, đã nối đủ cả chuỗi**

| Bước | Vị trí |
|---|---|
| Hằng mẫu 4 phía frontend | `tuitionUtils.ts` `PAYMENT_CONFIRMATION_TEMPLATE` (5 dòng header + 3 dòng tiền + lời cảm ơn) |
| Hàm sinh tin nhắn | `tuitionUtils.ts` `buildPaymentConfirmationMessage(student, period, paidAmount)` — tự tính `remaining = max(0, total_remaining − paidAmount)`, `total_paid = total_paid + paidAmount` |
| Màn hình "thành công" trong PaymentModal (frontend) | `TuitionModals.tsx:801-810` (props `paySuccess`, `onCopyPaymentConfirmation`, `noticePeriod`), `:833` (`if (paySuccess) return …`) tới `:873` (màn hình + nút Hero) |
| State điều khiển | `Tuition.tsx:139` `const [paySuccess, setPaySuccess] = useState(false)` |
| Handler copy | `Tuition.tsx:469` `buildPaymentConfirmationMessage(...)` |
| Truyền props | `Tuition.tsx:1446-1448` |
| Test backend cho luồng này | `test_render_template_payment_confirmation` (dòng 166) |

### ✅ AC-5 — Bảo vệ dữ liệu & tương thích mẫu người dùng: **ĐẠT**

- `ensure_default_templates:182-203` — docstring `:185-186`: *"A category is only seeded when no template (default or user-customized) with that category exists, so user-created templates are always safe."* → không ghi đè mẫu user đã tùy biến. Test chứng minh: `test_ensure_default_templates_seeds_all_four_standard_categories` (`:184`).
- SHA-256 DB sản xuất bất biến — xem mục 4.
- Không phá API cũ: `render_template`, `validate_template_content` giữ chữ ký; schema migration `backend/alembic/versions/a9b8c7d6e5f4_add_tuition_notice_templates_and_history.py` đã tồn tại từ trước (không sửa schema lần nữa).

---

## 3. Inner Loop Verification — bằng chứng lệnh đã chạy

### 3.1 Backend test (sandbox DB)

```
cd backend
SECRET_KEY=test_secret_key_1234567890_abcdef DATABASE_URL=sqlite:///./edumanager_pytest.db \
  python -m pytest tests/test_tuition_notice_templates.py -q
```

```
..........                                                               [100%]
10 passed in 2.79s
EXIT_CODE=0
```

**Exit code: 0 — 10/10 passed**, đúng số lượng "Bộ 10 unit tests" đề bài yêu cầu. `--collect-only` xác nhận **10 tests collected** (không có test bị skip/xfail).

Danh sách test: `test_default_tuition_templates_are_seeded_without_secrets`, `test_template_rejects_unknown_placeholder_and_allows_custom_template`, `test_notice_history_snapshots_student_and_tracks_manual_copy`, `test_notice_history_bulk_is_atomic_for_valid_items`, `test_allowed_placeholders_contains_all_task04_keys`, `test_render_template_with_cutoff_20_placeholders`, `test_render_template_smart_pruning_zero_deduction`, `test_render_template_payment_confirmation`, `test_ensure_default_templates_seeds_all_four_standard_categories`, `test_custom_template_with_new_placeholders_validation`.

### 3.2 Frontend build & typecheck

```
npm --prefix frontend run build      # = tsc -b && vite build
```

```
✓ built in 1.54s
EXIT_CODE=0
```

**Exit code: 0** — bundle `Tuition-Bj8bZYwt.js` 93.86 kB (gzip 20.63 kB).

> **Caveat:** build pass chứng minh code TASK-04 **compile & type đúng**, **không** chứng minh luồng UI (màn hình success PaymentModal, pruning hiển thị thực tế). Gate 3 "Mắt thần soi ảnh" **chưa chạy** cho TASK-04.

---

## 4. Xác nhận Zero-Data-Loss (DB sản xuất)

| Mốc | SHA-256 `backend/edumanager.db` |
|---|---|
| Trước khi chạy test | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau khi chạy test + build | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**=> Bất biến 100%.** cwd = `backend/` nên sandbox DB là `backend/edumanager_pytest.db`; `backend/app/utils/db_safety.py` vẫn là chốt chặn cuối.

Ghi chú: run test **có** `Base.metadata.drop_all + create_all` trên sandbox (`backend/tests/conftest.py:14-15`) — đây là hành vi thiết kế, chỉ ảnh hưởng file pytest, không ảnh hưởng DB production.

---

## 5. Tổng kết lỗ hổng / việc tồn đọng

| # | Hạng mục | Mức độ | Việc cần Leader quyết |
|---|---|---|---|
| 1 | **Gate 1 chưa duyệt nhưng code đã viết & để trong working tree** | Quy trình | Duyệt hồi tố Gate 1, hay yêu cầu làm lại theo plan đã duyệt? |
| 2 | **AC-3 thiếu nút "Khôi phục mẫu mặc định"** | Functional gap | Phê chuẩn đề xuất ở mục AC-3 để Builder bổ sung (1 file, ~10 dòng) |
| 3 | Gate 2/3/4 chưa mở; chưa soi ảnh UI; chưa chạy regression đầy đủ | QA | Kích hoạt Verifier (607+ tests + screenshots) |
| 4 | `docs/tasks/TASK-04-...md` **chưa được git track** | Housekeeping | Leader commit file spec tách riêng |
| 5 | 5 file TASK-04 chưa commit **xen kẽ** với 11 file timetable + các file tuition khác chưa commit | Git hygiene | Quyết định commit theo lô (TASK-04 riêng / TASK-03 client.ts riêng / timetable riêng) |
| 6 | DB tồn dư ở repo root (`edumanager.db`, `edumanager_e2e.db`, `edumanager_pytest.db`) — lặp lại cảnh báo TASK-01/02/03 | Housekeeping | Xác nhận để xóa hay đưa vào `.gitignore` |

---

## 6. Xác nhận ranh giới quyền

- Không sửa file nguồn, không bổ sung nút thiếu, không tạo test, không đụng DB.
- Không `git add` / `commit` / `push`, không tự đánh dấu AC hay Gate trong file task.
- Chỉ tạo 1 file: `docs/reports/TASK-04-builder-report.md`.

---

## 7. Đề xuất bước tiếp theo

NONE
