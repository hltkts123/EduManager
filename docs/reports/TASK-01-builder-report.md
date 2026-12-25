# TASK-01 — Builder Report (Tái kiểm tra / Re-verification)

- **Mã nhiệm vụ:** TASK-01 — Chốt học phí ngày 20 hàng tháng
- **Vai trò thực hiện:** Builder (Qoder)
- **Ngày thực hiện:** 2026-11-06
- **Kết luận:** **ĐẠT** — toàn bộ phạm vi TASK-01 đã tồn tại trong mã nguồn và đã được ghép ở commit `8bd1444`. Builder **không sửa file nguồn nào**, **không commit**.
- **Phạm vi hành động:** Chỉ đọc mã, đối chiếu spec, chạy inner loop verification, đối soát SHA-256 DB sản xuất.

---

## 1. Bằng chứng trạng thái "đã ghép"

| Kiểm tra | Kết quả |
|---|---|
| `git log` | `8bd1444 feat(tuition): implement 20th cut-off projection and previous month excused deduction (TASK-01)` |
| `docs/tasks/TASK-01-TUITION-PROJECTION.md` dòng 5 | `Trạng thái: Gate 4 (Đã hoàn thành & Đã ghép)` |
| Bảng Gate 0–4 (mục 4 file task) | Gate 0/1/2/3/4 đều ✅; Gate 3 ghi "Verifier nghiệm thu lần 2: ĐẠT" |
| `git diff --stat` trên 5 file backend trong phạm vi (`tuition_calculator.py`, `tuition_billing.py`, `tuition_shared.py`, `test_tuition_projection.py`) | **Không có diff** — working tree == HEAD |

---

## 2. Đối chiếu nghiệp vụ 3 giai đoạn với mã nguồn

| Yêu cầu đề bài | Vị trí mã | Trạng thái |
|---|---|---|
| `cutoff_day=20` trong `calculate_student_tuition` | `backend/app/services/tuition_calculator.py:477` (chữ ký), `:498-533` (nhánh cutoff) | Có |
| Giai đoạn 1 — Buổi thực tế 01→20 (`present`/`late`) | `tuition_calculator.py:312-334` → `actual_units = _sum_charge_units(...)` | Có |
| Giai đoạn 2 — Buổi dự kiến 21→cuối tháng (Lesson active, `!= cancelled`) | `tuition_calculator.py:313, 402` → `projected_units` | Có |
| Giai đoạn 3 — Khấu trừ `excused` tháng M-1 (`window_start_day = cutoff_day + 1`) | `tuition_calculator.py:406-450` → `deducted_units`, `deduction_amount` | Có |
| Tổng hợp tài chính `base = (actual+proj)*price`, `discount = deduction` | `tuition_calculator.py:453-472` | Có |
| Lớp `monthly` không bị ảnh hưởng (AC-4) | Nhánh cutoff chỉ áp dụng `per_session`/`per_period`: `backend/app/routes/tuition_billing.py:732` | Có |
| Metadata tag `[CHOT_NGAY_20:...]` (Zero-Schema-Change) | `tuition_calculator.py:20-24` (pattern), `:118-128` (build) | Có |
| Anti-overwrite khi sync tự động | `tuition_calculator.py:731-766` (bảo toàn chế độ cutoff khi `sync_student_tuition_invoice`) | Có |
| `cutoff_day` trong preview / create / bulk | `tuition_billing.py:33-39` (validate 1..31 → 400), `:204`, `:316`, `:715` | Có |
| `_invoice_charge_details` trả 3 nhóm actual/projected/deduction | `backend/app/routes/tuition_shared.py:307` | Có |
| Schema `cutoff_day` | `backend/app/schemas/tuition.py:18`, `:28` (`Field(default=None, ge=1, le=31)`) | Có |
| Nút chuyển chế độ "Chuẩn" vs "Chốt ngày 20" | `frontend/src/features/tuition/TuitionModals.tsx:158-182` (radio `bulk-cutoff-mode`) | Có |
| Badge 3 nhóm (xanh lá / tím dự kiến / cam khấu trừ) + khối tài chính 3 dòng | `TuitionModals.tsx:666-679`, `:701-702` | Có |
| Nội dung tin nhắn phụ huynh hiển thị đủ số buổi đã học/dự kiến/khấu trừ | `frontend/src/features/tuition/tuitionUtils.ts:248-290` (`{so_buoi_da_hoc}`, `{so_buoi_du_kien}`, `{so_buoi_khau_tru}:276`, `{tien_khau_tru}:277`) | Có |
| Frontend truyền `cutoff_day` qua API | `frontend/src/api/client.ts:516-519`, `frontend/src/pages/Tuition.tsx:389`, `:419` | Có |

**Kết luận mục 2:** 16/16 hạng mục trong phạm vi TASK-01 đều đã có trong mã nguồn; không phát hiện hạng mục thiếu.

---

## 3. Inner Loop Verification — bằng chứng lệnh đã chạy

### 3.1 Backend test (sandbox DB)

```
cd backend
SECRET_KEY=test_secret_key_1234567890_abcdef DATABASE_URL=sqlite:///./edumanager_pytest.db \
  python -m pytest tests/test_tuition_projection.py -q
```

```
............                                                             [100%]
12 passed in 2.94s
EXIT_CODE=0
```

**Exit code: 0 — 12/12 passed.**

> Ghi chú kỹ thuật: Builder chạy từ cwd `backend/` thay vì repo root. `backend/tests/conftest.py:7` đặt `DATABASE_URL=sqlite:///./edumanager_pytest.db` (đường dẫn **tương đối theo cwd**); chạy từ repo root sẽ sinh `edumanager_pytest.db` nổi ở gốc repo — thực tế repo đang có file gốc 442KB tồn dư từ lần chạy trước (xem mục 5).

### 3.2 Frontend build & typecheck

```
npm --prefix frontend run build      # = tsc -b && vite build
```

```
✓ built in 1.52s
EXIT_CODE=0
```

**Exit code: 0** — `tsc -b` không lỗi type, `vite build` sinh `dist/` bình thường (bundle `Tuition-*.js` 93.86 kB).

---

## 4. Xác nhận Zero-Data-Loss (DB sản xuất)

| Mốc | SHA-256 `backend/edumanager.db` |
|---|---|
| Trước khi chạy test | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau khi chạy test + build | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**=> Bất biến 100%.** Lớp bảo vệ hiện hữu: `backend/app/utils/db_safety.py:5-62` (`PRODUCTION_DB_NAME`, `assert_not_production_database`, `assert_test_database`) và `backend/pytest.ini` (`testpaths = tests`, `norecursedirs = backups .git ...`).

Không chạy E2E/UI sandbox trong phiên này → `backend/edumanager_uisandbox.db` không bị đụng tới.

---

## 5. Cảnh báo cho Leader (ngoài phạm vi TASK-01, Builder KHÔNG xử lý)

### 5.1 Working tree chứa thay đổi dở dang của **TASK-04**, không phải TASK-01
`git status` cho thấy hai file tuition có diff chưa commit:

- `frontend/src/features/tuition/tuitionUtils.ts` **+123 dòng**
  - `TEMPLATE_CATEGORY_META` + `formatTemplateOptionLabel` (4 nhãn danh mục mẫu tin nhắn)
  - `DEFAULT_TRANSFER_INFO` (đồng bộ backend)
  - `pruneTemplateLines()` — ẩn dòng `{so_buoi_khau_tru}`/`{tien_khau_tru}` khi ≤0, ẩn `{so_buoi_du_kien}` khi ≤0, ẩn cả khối "Thông tin chuyển khoản" khi `{con_no} ≤ 0`
  - `renderTuitionTemplate(..., extraValues)` — thêm tham số mới
  - `PAYMENT_CONFIRMATION_TEMPLATE` + `buildPaymentConfirmationMessage(student, period, paidAmount)`
- `frontend/src/features/tuition/TuitionModals.tsx` **+57 dòng**
  - `PaymentModal` nhận 3 props mới: `paySuccess`, `onCopyPaymentConfirmation`, `noticePeriod`
  - Màn hình "Ghi nhận thanh toán thành công" + nút sao chép tin nhắn Zalo

**Rủi ro cần thẩm định:** `build` pass chỉ chứng minh **type/compile** đúng, **không** chứng minh luồng UI TASK-04. Builder chưa (và không có chỉ thị) chạy Gate 3 soi ảnh cho các thay đổi này.

### 5.2 `git status` báo **hàng trăm file modified**
`core.autocrlf=true` và **không có `.gitattributes`** → nghi vấn lẫn lộn giữa chuyển đổi CRLF/LF và thay đổi nội dung thật. Cần Leader quyết định có chuẩn hóa `.gitattributes` hay không (Builder không tự sửa cấu hình git).

### 5.3 File DB tồn dư ở repo root
`edumanager.db` (204KB, 22/09), `edumanager_e2e.db`, `edumanager_pytest.db` (442KB, hôm nay 14:29) nằm ở **gốc repo**, tách biệt với `backend/edumanager.db` (sản xuất). Cần xác nhận đây là DB bỏ đi hay đang được code nào đó tham chiếu.

### 5.4 Chưa chạy hồi quy đầy đủ
Phiên này chỉ chạy `test_tuition_projection.py` (12 test) theo đúng lệnh trong đề bài. **577+ regression suite chưa chạy** — thuộc trách nhiệm Verifier (Gate 3) nếu Leader yêu cầu nghiệm thu lại.

---

## 6. Đề xuất bước tiếp theo

NONE
