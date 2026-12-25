# BÁO CÁO BUILDER — TASK-UX-01B (Nhịp 3 → Nhịp 4)

- **Vai trò:** Builder (Qoder — Cửa sổ 2)
- **Ngày thực hiện:** 2026-11-06
- **Baseline HEAD lúc nhận lệnh:** `14d43cb feat(ui): optimize tuition density, sticky columns, login tab order and layout padding (TASK-UX-01)`
- **File đã sửa:** `frontend/src/features/tuition/TuitionModals.tsx` (duy nhất)
- **Trạng thái commit:** **CHƯA COMMIT** — chờ Lệnh "ĐỒNG Ý GHÉP" của Leader.

---

## 0. CẢNH BÁO PHẠM VI — LỆNH BỊ CẮT (đọc trước tiên)

Khối lệnh gửi sang Builder **kết thúc ngay sau mục 5.4**, không có marker `HẾT LỆNH`. Cụ thể:

| Mục trong đề bài | Có spec chi tiết? | Builder xử lý |
|---|---|---|
| MỤC 5 — Modal Học phí (5.1 → 5.4) | **CÓ** | Đã làm đầy đủ + có bằng chứng |
| MỤC 6 — `WeeklyReportPanel.tsx` (màu & logic chuyên cần) | **KHÔNG** (mất văn bản spec) | **KHÔNG LÀM** — không tự bịa yêu cầu |
| MỤC 7 — `TimeGridView.tsx` (chống cắt chữ thẻ trùng ca, tự cuộn tới khung giờ) | **KHÔNG** (mất văn bản spec) | **KHÔNG LÀM** — không tự bịa yêu cầu |

**Bằng chứng 2 file MỤC 6/7 không bị chạm** (mtime, chụp lúc 20:47):

```
frontend/src/features/reports/WeeklyReportPanel.tsx        2026-11-04_03:32   <- không đổi
frontend/src/features/timetable/components/TimeGridView.tsx 2026-10-14_15:16   <- không đổi
frontend/src/features/tuition/TuitionModals.tsx            2026-11-06_20:25   <- file của task này
```

→ **Đề xuất cho Leader:** gửi lại riêng phần spec của MỤC 6 và MỤC 7 (một lệnh TASK-UX-01C) để Builder thực hiện.

---

## 1. NGUYÊN TẮC BẤT BIẾN — BẰNG CHỨNG AN TOÀN DỮ LIỆU

SHA-256 của `backend/edumanager.db`:

| Thời điểm | SHA-256 |
|---|---|
| Trước khi sửa code | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau `qa_safe.py backend-full` | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau toàn bộ harness + e2e | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**Khớp 100% với giá trị chuẩn trong lệnh** (`3EA1BAFF…77A1DE35`). Không có thao tác đọc/ghi/test nào chạm DB sản xuất:

- Harness UI chạy **100% bằng `page.route` mock API** (Playwright chặn mọi request `/api/*`), không khởi động backend thật.
- Test backend chạy qua `qa_safe.py backend-full` → sandbox `backend/edumanager_pytest.db` + sentinel `qa_db_guard.py before/after` = PASS.
- Test e2e chạy với DB cách ly tự sinh `edumanager_e2e_<runid>.db` (cổng `playwright.config.ts:9,16-25` tự abort nếu trỏ DB sản xuất). Cổng dev thật được đặt lệch (5199/8011) để không đụng tiến trình khác.

---

## 2. CHI TIẾT MỤC 5 — `TuitionModals.tsx` (+26 / −6 dòng, 8 hunk)

`git diff --ignore-space-at-eol` chỉ chứa đúng 8 hunk dưới đây, không có thay đổi ngoài phạm vi.

### 5.1 — Bỏ emoji 🔵/⚪ ở bộ chọn chế độ chốt [:171, :184](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L171)
```diff
-<span …>🔵 Chốt ngày 20 (Tính cả tháng + Dự tính + Khấu trừ vắng phép)</span>
+<span …>Chốt ngày 20 (Tính cả tháng + Dự tính + Khấu trừ vắng phép)</span>
-<span …>⚪ Chuẩn (Chỉ tính các buổi đã điểm danh đến hiện tại)</span>
+<span …>Chuẩn (Chỉ tính các buổi đã điểm danh đến hiện tại)</span>
```
- Chuỗi `name="bulk-cutoff-mode"`, `checked`, `onChange`, class bao quanh: **giữ nguyên**.
- `grep -rn "🔵|" frontend/src` → **0 kết quả** (sạch toàn bộ source frontend).

### 5.2 — Gợi ý đơn giá/buổi [:139](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L139)
```tsx
{Number(bulkBaseAmount) > 0 && <span className="mt-1 block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">= {Number(bulkBaseAmount).toLocaleString('vi-VN')} đ / buổi</span>}
```
Đặt ngay dưới ô "Mức học phí / Đơn giá (VNĐ)". `''` và `0` đều **ẩn** (điều kiện `> 0`), đúng ý "không hiện dòng 0 đ vô nghĩa".

### 5.3 — Cảnh báo placeholder ngân hàng trống [:384, :450-454](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L384)
```tsx
const hasUnfilledPlaceholders = /\[Số tài khoản trung tâm\]|\[Tên ngân hàng\]|\[Chủ tài khoản\]|\[Tên trung tâm\]/i.test(noticeDraft);
```
+ khối `div` amber (`border-amber-300 bg-amber-50 text-amber-900` / dark `border-amber-800/70 bg-amber-950/40 text-amber-200`) render **ngay trên** `<textarea id="tuition-notice-draft">`.

**Độ lệch so với nguyên văn lệnh (có chủ đích, xem DEV-01):** lệnh ghi 3 token `[Số tài khoản trung tâm] | [Tên ngân hàng] | [Chủ tài khoản]`, nhưng trong dữ liệu thật (`tuitionUtils.ts:144` và `backend/app/services/tuition_messages.py:155-157`) `[Chủ tài khoản]` là **nhãn**, token thứ ba là **`[Tên trung tâm]`**. Builder giữ cả 4 mẫu để không bỏ sót; nếu chỉ dò 3 mẫu như lệnh thì dòng "Chủ tài khoản: [Tên trung tâm]" sẽ **không bao giờ** bị bắt.

### 5.4 — Màu ngữ nghĩa số dư `0 đ` (4 điểm)
| # | Vị trí | Trước | Sau |
|---|---|---|---|
| 1 | [:419](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L419) KPI "Còn phải thu" (modal Báo thu phí) — *dòng 416 trong lệnh* | luôn `text-rose-600` | `> 0` → `text-rose-600 dark:text-rose-300`; `0` → `text-emerald-600 dark:text-emerald-400` |
| 2 | [:670](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L670) "Còn nợ" từng hóa đơn (modal Chi tiết) — *dòng 662 trong lệnh* | luôn `text-rose-600` | conditional trên `Number(inv.remaining) > 0` |
| 3 | [:771](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L771) "Tổng cộng công nợ học sinh" (modal Chi tiết) — *dòng 763 trong lệnh* | luôn `text-rose-700` | conditional trên `student.total_remaining > 0` |
| 4 | [:925](file:///<repo-root>/frontend/src/features/tuition/TuitionModals.tsx#L925) "Tổng nợ hiện tại" (modal Ghi nhận Thu học phí) — **ngoài 3 dòng lệnh liệt kê** | luôn `text-rose-600` | conditional giống #1 (xem DEV-02) |

Số dòng thực tế lệch +3/+8/+6 so với lệnh vì các hunks 5.2/5.3 chèn dòng trước đó; **thứ tự 3 điểm mà lệnh nêu chính là 3 điểm #1–#3** (đã đối chiếu bằng `git diff`, không đoán).

---

## 3. BẰNG CHỨNG KIỂM CHỨNG (inner loop)

### 3.1 Bảng lệnh — kết quả
| Lệnh | Kết quả | Ghi chú |
|---|---|---|
| `npm --prefix frontend run build` | ✅ `✓ built in 2.21s` | không lỗi type/bundle |
| `npm --prefix frontend run lint` | ✅ `Found 0 warnings and 0 errors` (156 files, 114 rules) | oxlint |
| `node work/ux01b-visual-check.cjs` | ✅ **HARNESS SUMMARY: 14/14 PASS** | 13 ảnh `shots/ux01b-*.png`, 0 console error |
| `npx playwright test` (toàn bộ suite, cổng 5199/8011) | ✅ **123 passed (3.4m)**, exit 0 | không có spec nào assert emoji 🔵 nên 5.1 không phá hồi quy |
| `python qa_safe.py backend-full` | ✅ **621 passed in 88.86s**, exit 0 + `[PASS] QA SAFETY HARNESS … production DB is safe` | sentinel `qa_db_guard after` khớp SHA |
| `sha256sum backend/edumanager.db` (sau cùng) | ✅ `3ea1baff…77a1de35` | bất biến |

### 3.2 14 kiểm tra của harness "Mắt thần" (`work/ux01b-visual-check.cjs`)
API được mock bằng `page.route` — **không** gọi backend thật.

1. 5.1 Nhãn radio chế độ chốt: sạch emoji tròn, giữ nguyên 2 tên chế độ (so khớp chuỗi từng ký tự + vẫn 2 radio + vẫn `checked` mặc định ngày 20 + còn dòng mô tả phụ).
2. 5.2 Gợi ý "= X đ / buổi" hiện khi đơn giá > 0, ẩn khi rỗng **hoặc 0** (đo cả `font-weight ≥ 600` và màu khớp probe `text-emerald-700`).
3. 5.3 Bản tin mặc định còn placeholder → cảnh báo amber hiện **ngay trên** textarea (đo hình học: `warnBottom ≤ textareaTop + 0.5`, không cách quá 80px, không cắt ngang, màu chữ/viền khớp probe amber).
4. 5.3 Cảnh báo không chặn thao tác: textarea vẫn gõ được, nút "Sao chép" vẫn `enabled`.
5. 5.3 Xóa hết placeholder → cảnh báo biến mất; thử **riêng lẻ cả 4 token** (`[Số tài khoản trung tâm]`, `[Tên ngân hàng]`, `[Tên trung tâm]`, `[Chủ tài khoản]`) → mỗi token đều kích hoạt lại cảnh báo.
6. 5.3 Ngành nền (không chọn mẫu tin nhắn): `buildTuitionNotice` không có khối ngân hàng → **không cảnh báo oan**.
7. 5.4 Modal báo phí: KPI "Còn phải thu 3.500.000 đ" = đỏ.
8. 5.4 Modal báo phí (HS đã đóng đủ): "Còn phải thu 0 đ" = xanh, và **khác** màu danger.
9. 5.4 Modal chi tiết (HS đã đóng đủ): "Tổng cộng công nợ học sinh: 0 đ" + "Còn nợ: 0 đ" đều xanh; đồng thời xác nhận HS 0 đ **không** mở được modal thu tiền (nút bị gate `total_remaining > 0`).
10. 5.4 Modal chi tiết (HS còn nợ): tổng công nợ đỏ `text-rose-700` + 2 dòng "Còn nợ" hóa đơn đỏ `text-rose-600`.
11. 5.4 Modal thu tiền: "Tổng nợ hiện tại 3.500.000 đ" đỏ (locator quét đúng `strong` trong dòng "Tổng nợ hiện tại", không nhầm `strong` tên học sinh).
12. Dark mode: 0 đ → `dark:text-emerald-400`, nợ → `dark:text-rose-300`/`dark:text-rose-700`, cảnh báo amber `dark:text-amber-200` **và** chữ ≠ nền (tương phản thật).
13. 1024×768: modal báo phí không cắt chữ bất kỳ node lá nào, không tràn ngang tài liệu.
14. Hồi quy: toàn DOM trang Học phí không còn emoji tròn.

> **Kỹ thuật probe màu:** Tailwind v4 xuất `oklch` và `index.css:215-221,397-405` remap token slate/navy sang Graphite, nên harness **không** hardcode rgb. Mọi so sánh màu lấy từ chính class gốc trong source (`classColors()`), đảm bảo khớp cả light lẫn dark.

### 3.3 Ảnh Mắt thần (`shots/ux01b-*.png`, 13 ảnh)
| Ảnh | Nhận xét của Builder |
|---|---|
| `ux01b-bulk-radios.png` | 2 radio chỉ còn circle native, nhãn in đậm gọn, không emoji lệch dòng. ✅ |
| `ux01b-bulk-unitprice-hint.png` | Dòng "= 500.000 đ / buổi" xanh nằm sát dưới ô nhập, không đẩy layout, không cắt. ✅ |
| `ux01b-notice-warning-light.png` | Cảnh báo amber bo góc nằm giữa nhãn "Nội dung thông báo" và textarea, chữ không cắt; KPI "Còn phải thu" đỏ. ✅ |
| `ux01b-notice-warning-cleared.png` | Sau khi điền STK thật → cảnh báo mất, textarea liền mạch. ✅ |
| `ux01b-notice-no-template.png` | Bản tin soạn tay (không mẫu) → không cảnh báo oan. ✅ |
| `ux01b-notice-zero-light.png` | HS đã đóng đủ: "Còn phải thu 0 đ" xanh. ✅ |
| `ux01b-detail-zero-light.png` / `ux01b-detail-zero-dark.png` | "Còn nợ: 0 đ" và "Tổng cộng công nợ học sinh: 0 đ" xanh ở cả 2 theme. ✅ |
| `ux01b-detail-debt-light.png` / `ux01b-detail-debt-dark.png` | 3.000.000 / 500.000 / 3.500.000 đ vẫn đỏ đúng ngữ nghĩa. ✅ |
| `ux01b-payment-light.png` | "Tổng nợ hiện tại" đỏ. ✅ |
| `ux01b-notice-warning-dark.png` | Amber trên nền Graphite vẫn đọc được. ⚠️ thấy toast góc dưới-phải đè nhẹ nút "Sao chép" → OBS-02. |

**Không có** hiện tượng: cắt chữ, icon vỡ, component đè nhau trong vùng thay đổi, scrollbar xuất hiện bất thường.

---

## 4. DEV — ĐỘ LỆNH SO VỚI NGUYÊN VĂN LỆNH (Builder tự quyết, cần Leader duyệt)

- **DEV-01 (5.3):** thêm token `[Tên trung tâm]` vào regex, vì `[Chủ tài khoản]` chỉ là nhãn chứ không phải token giá trị — nếu bám sát 3 token trong lệnh, dòng chủ tài khoản sẽ lọt. *(đã chứng minh bằng `tuitionUtils.ts:144`)*
- **DEV-02 (5.4):** sửa thêm điểm thứ 4 ở `PaymentModal` (dòng "Tổng nợ hiện tại", `:925`) dù lệnh chỉ liệt kê 3 dòng, vì tiêu đề mục là "Sửa màu số dư `0 đ` **trong các modal**" và đây là cùng một lỗi ngữ nghĩa. Diff chỉ là 1 conditional, revert dễ nếu Leader muốn bám 3 dòng. **Lưu ý trung thực:** trạng thái `0 đ` của modal này **không đạt tới được qua UI** (cả 2 lối mở đều gate `total_remaining > 0`), nên đây là sửa để nhất quán mã, không phải sửa lỗi nhìn thấy được.
- **DEV-03 (5.3):** cảnh báo chỉ **nhắc**, không **chặn** nút Sao chép / Không đổi hành vi gửi. Lệnh không yêu cầu chặn; kiểm tra #4 cố ý chứng minh hành vi này để Leader quyết định (xem OBS-01).
- **DEV-04 (5.2):** dựng điều kiện `Number(bulkBaseAmount) > 0` (ẩn cả `''` lẫn `0`) thay vì chỉ kiểm tra rỗng.
- **DEV-05:** không đổi bất kỳ logic nghiệp vụ, API, state hay props nào — chỉ class/JSX thuần trình bày.

## 5. OBS — QUAN SÁT NGOÀI PHẠM VI (không sửa, để Leader xếp hàng)

- **OBS-01:** `BulkNoticeModal` (`:521`, textarea per-học-sinh ở `:563`) dùng **cùng** khối placeholder ngân hàng nhưng **không** có cảnh báo amber, vì lệnh 5.3 chỉ nói một modal. Nếu muốn nhất quán, đây là bản vá nhỏ (1 vòng lặp + 1 banner tổng).
- **OBS-02:** Toast toàn cục `z-50 fixed bottom-5 right-5` (`components/Toast.tsx:76`) ngang cấp `z-50` của overlay modal (`TuitionModals.tsx:59,900`) → khi modal cao gần hết màn hình, toast **che nút "Sao chép"/"Lưu bản nháp"** ở footer. Lỗi nền có sẵn, không do task này; ảnh `ux01b-notice-warning-dark.png` ghi lại.
- **OBS-03:** Trong harness, toast OBS-02 hiện ra là do mock `/api/system/health` thiếu trường phiên bản (`Layout.tsx:120` báo "Frontend và backend không cùng phiên bản") — artifact của môi trường mock, **không phải lỗi production**.
- **OBS-04:** `git status` báo hàng trăm file ` M` — noise `core.autocrlf` đã ghi nhận ở phiên trước; `git diff --ignore-space-at-eol` trên file của task chỉ trả về 8 hunk hợp lệ.
- **OBS-05:** Điểm `:709` "Tổng học phí phải thu" vẫn đỏ `text-rose-700` — đó là **mức phí**, không phải số dư, nên Builder giữ nguyên (đúng tinh thần "chỉ sửa số dư 0 đ").
- **OBS-06:** `playwright.config.ts:9` tự sinh DB cách ly `backend/edumanager_e2e_<ts>-<pid>.db` nhưng **không dọn** sau run. Builder đã xoá đúng 1 file do run của task này tạo (`…1793972279781-9000.db`); còn 3 file cùng loại của các run trước (17:41, 18:21, 18:27) **không đụng tới** — Leader quyết định có dọn không. `backend/edumanager_pytest.db` là sandbox chính thức của `qa_safe.py` (được nó tự xoá/tạo lại), giữ nguyên.

---

## 6. KẾT LUẬN & ĐỀ XUẤT

- MỤC 5 (5.1 → 5.4): **ĐẠT**, 14/14 kiểm tra harness + 123/123 e2e + 621/621 pytest (sandbox) + DB sản xuất bất biến.
- MỤC 6, MỤC 7: **CHƯA LÀM** vì lệnh mất phần spec — cần Leader phát lại.
- Không commit. Không sửa file ngoài phạm vi.

**Đề xuất bước tiếp theo: NONE**
