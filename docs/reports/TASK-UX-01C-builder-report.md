# BÁO CÁO BUILDER — TASK-UX-01C (Nhịp 3 → Nhịp 4)

- **Task:** TASK-UX-01C — 2 mục cuối của UI/UX Audit (Báo cáo tuần + Thời khóa biểu lưới giờ)
- **Vai trò:** 🔨 BUILDER (Qoder — Cửa sổ 2)
- **Ngày chạy:** 2026-11-06 (kết thúc ~21:25 +07)
- **Phạm vi file ĐƯỢC PHÉP (2 file):** `frontend/src/features/reports/WeeklyReportPanel.tsx`, `frontend/src/features/timetable/components/TimeGridView.tsx`
- **Kết luận:** **ĐẠT CÓ ĐIỀU KIỆN** — 4/4 gate máy chạy xanh, harness Mắt thần 16/16 PASS, DB sản xuất bất biến. **KHÔNG commit.** Có 1 phát hiện gate Builder KHÔNG tự xử lý (mục 7.1) và 5 OBS ngoài phạm vi cần Leader quyết.

---

## 1. NGUYÊN TẮC BẤT BIẾN — BẰNG CHỨNG AN TOÀN DỮ LIỆU

`backend/edumanager.db` **không bị chạm vào, không bị ghi đè, không chạy test trực tiếp** trong suốt phiên.

| Thời điểm | SHA-256 (`backend/edumanager.db`) | mtime |
|---|---|---|
| Trước khi sửa code | `3EA1BAFFEEF4386FE3638B36D8534351BE4A70EA5D43BAAE6AB94C5277A1DE35` | 2026-11-04 01:13:13 |
| Sau `qa_safe.py backend` | `3EA1BAFFEEF4386FE3638B36D8534351BE4A70EA5D43BAAE6AB94C5277A1DE35` | không đổi |
| Sau harness Mắt thần (Playwright + mock) | `3EA1BAFFEEF4386FE3638B36D8534351BE4A70EA5D43BAAE6AB94C5277A1DE35` | không đổi |
| **Sau `qa_safe.py e2e` (chốt Nhịp 4)** | `3EA1BAFFEEF4386FE3638B36D8534351BE4A70EA5D43BAAE6AB94C5277A1DE35` | `2026-11-04 01:13:13.118703600 +0700`, size 1048576 |

- Khớp 100% với baseline trong lệnh: `3EA1BAFFEEF4386FE3638B36D8534351BE4A70EA5D43BAAE6AB94C5277A1DE35`.
- Mọi test chạy qua sandbox: `backend/edumanager_pytest.db` (pytest), `backend/edumanager_e2e.db` (Playwright), `E2E_FRONTEND_PORT`/`E2E_BACKEND_PORT`, lock `.runtime/qa_safe.lock`.
- Harness Mắt thần **mock toàn bộ `/api/**`** (không backend thật) → không có đường nào ghi xuống DB sản xuất.
- `python scripts/qa_db_guard.py before|after` trong cả 2 lần `qa_safe.py` đều in: `QA DB Guard: Database is fully intact and unchanged.`

---

## 2. PHẦN 1 — BÁO CÁO TUẦN (`WeeklyReportPanel.tsx`, +54/−… dòng)

### 1.0 Helper `getAttendanceRateDisplay` [:45-77](file:///<repo-root>/frontend/src/features/reports/WeeklyReportPanel.tsx#L45)
Đúng nguyên văn spec, trả `{ text, colorClass, bgClass, tooltip }`:
- `completedLessons === 0 || rate == null` → `—`, `text-slate-400 dark:text-slate-500`, `bg-slate-300 dark:bg-slate-700`, tooltip *"Chưa có ca học nào hoàn thành trong tuần"*.
- `≥ 80` → emerald-600 / dark emerald-400, nền `bg-emerald-500`.
- `≥ 50` → amber.
- còn lại → rose.

### 1.1 KPI toàn trung tâm [:205-207](file:///<repo-root>/frontend/src/features/reports/WeeklyReportPanel.tsx#L205) + [:306-318](file:///<repo-root>/frontend/src/features/reports/WeeklyReportPanel.tsx#L306)
```tsx
const attendanceRate = overview?.attendance_rate != null ? Number(overview.attendance_rate) : null;
const centerRateMeta = getAttendanceRateDisplay(attendanceRate, centerData?.completed_lessons ?? 0);
...
<p className={`mt-1 text-2xl font-black ${centerRateMeta.colorClass}`}>{centerRateMeta.text}</p>
<div className={`h-full rounded-full transition-all ${centerRateMeta.bgClass}`}
     style={{ width: `${centerData.completed_lessons > 0 ? (attendanceRate ?? 0) : 0}%` }} />
```
→ Bẫy "tuần 0 ca học nhưng API vẫn trả `attendance_rate: 100`" giờ hiện `—` xám, thanh tiến độ **0%**.

### 1.2 Cột `Tỷ lệ chuyên cần` trong `classes_breakdown.map` [:350-352](file:///<repo-root>/frontend/src/features/reports/WeeklyReportPanel.tsx#L350) + [:367-369](file:///<repo-root>/frontend/src/features/reports/WeeklyReportPanel.tsx#L367)
```tsx
const classRateMeta = getAttendanceRateDisplay(item.attendance?.attendance_rate, item.completed_lessons);
...
<td className={`px-4 py-2.5 text-center font-bold ${classRateMeta.colorClass}`} title={classRateMeta.tooltip}>
  {classRateMeta.text}
</td>
```
(arrow function chuyển sang block body để khai báo `classRateMeta`.)

**Mục tiêu nghiệp vụ đạt:** không còn `0%` màu xanh lá, không còn `100%` ảo cho lớp chưa học ca nào.

---

## 3. PHẦN 2 — THỜI KHÓA BIỂU LƯỚI GIỜ (`TimeGridView.tsx`)

### 2.1 `renderGridHeader` bỏ `absolute right-0` [:587-627](file:///<repo-root>/frontend/src/features/timetable/components/TimeGridView.tsx#L587)
Nhánh header thường (không phải `day-summary`) đổi thành dòng flex căn giữa:
```tsx
<div className="flex w-full items-center justify-center gap-1.5 text-center">
  <span className={`text-xs font-normal ${column.isToday ? ... }`}>{column.label}</span>
  <span className="shrink-0 rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold ...">{column.lessons.length} ca</span>
</div>
<div className="text-center text-[10px] font-normal text-slate-400">{column.subLabel}</div>
```
Không còn `absolute right-0` → badge không đè nhãn; `shrink-0` → badge không bị bóp; `subLabel` xuống dòng riêng.

### 2.2 Thẻ `TimeGridEvent` khi trùng giờ [:161](file:///<repo-root>/frontend/src/features/timetable/components/TimeGridView.tsx#L161), [:189-200](file:///<repo-root>/frontend/src/features/timetable/components/TimeGridView.tsx#L189), [:206-259](file:///<repo-root>/frontend/src/features/timetable/components/TimeGridView.tsx#L206)
```tsx
const isOverlap = item.totalColumns >= 2;
// className: ... group relative ... ${isOverlap ? 'p-1' : 'p-1.5'} ... hover:z-50 hover:min-w-[170px] hover:shadow-xl ...
// style:     borderLeftWidth: isOverlap ? 3 : 5, borderTopWidth: isOverlap ? 3 : 5
```
- Dòng phụ `location / mode / periods / status / attendance` ẩn khi `isOverlap` (`show('...') && !isOverlap`).
- 3 dòng bắt buộc giữ đọc được: giờ `text-[10px] leading-tight`, môn/GV thêm `leading-tight`, học sinh `text-[10px] leading-tight` (thẻ thường giữ nguyên `text-[11px]` / `text-[12px]` cũ).

### 2.3 Auto-scroll [:407-431](file:///<repo-root>/frontend/src/features/timetable/components/TimeGridView.tsx#L407)
```tsx
const hasAutoScrolledRef = React.useRef(false);
// mở lưới là cuộn tới vùng có ca học thật, chỉ 1 lần sau lần tải đầu tiên
const targetMinutes = Math.max(GRID_START_MINUTES, (hasLessons ? earliest : 13 * 60) - 30);
const targetTop = ((targetMinutes - GRID_START_MINUTES) / 60) * HOUR_HEIGHT;
gridScrollRef.current.scrollTop = targetTop;
```
- Ca sớm nhất `08:00` → `07:30` → `scrollTop = 84px` (đo thật).
- Tuần trống → mặc định `13:00 − 30' = 12:30` → `364px`.
- Ca trước `06:00` → bị chặn ở `GRID_START_MINUTES`, `scrollTop = 0`.
- `hasAutoScrolledRef` đảm bảo người dùng cuộn lên rồi thao tác (đổi filter/lưu ca) **không bị kéo lại**.

---

## 4. BẰNG CHỨNG KIỂM ĐỊNH BẮT BUỘC (Nhịp 4)

| # | Lệnh | Kết quả in ra | Exit |
|---|---|---|---|
| 1 | `npm --prefix frontend run build` | `✓ built in 1.55s` (không lỗi TS) | 0 |
| 2 | `npx oxlint` trên **đúng 2 file** phạm vi | `Found 0 warnings and 0 errors.` (oxlint 1.83.0) | 0 |
| 3 | `python qa_safe.py backend` | `48 passed` + `QA DB Guard: Database is fully intact and unchanged.` + `[PASS] QA SAFETY HARNESS` | 0 |
| 4 | `python qa_safe.py e2e` (`e2e/recurring-lesson-edit.spec.ts --project=chromium`, DB `edumanager_e2e.db`) | `7 passed (36.8s)` + `[PASS] QA SAFETY HARNESS: All tests passed and production DB is safe.` | 0 |
| 5 | `node work/ux01c-visual-check.cjs` | `HARNESS SUMMARY: 16/16 PASS`, `CONSOLE ERRORS (moi truong mock): (khong co)` | 0 |
| 6 | SHA-256 `backend/edumanager.db` (lần chót, sau e2e) | `3EA1BAFF…77A1DE35` = baseline trong lệnh | — |

Log harness đầy đủ: `work/ux01c-harness.log`.

### 4.1 16 kiểm tra của harness Mắt thần (`work/ux01c-visual-check.cjs`)
```
PASS 1.1  KPI chuyên cần hiện "—" (không phải 100% ảo) khi tuần chưa có ca học nào
PASS 1.2  Bảng lớp: mọi lớp 0 ca học hiện "—" xám + tooltip đúng
PASS 1.3  KPI 85% màu emerald, thanh tiến độ đúng 85% và nền emerald-500
PASS 1.4  Bảng lớp phân mức 85 emerald / 60 amber / 20 rose; 0 ca và rate null ra "—"
PASS 1.5  Dark mode: 4 mức chuyên cần vẫn phân biệt, chữ không hoà nền
PASS 2.1  Header "Chủ Nhật": nhãn + badge cùng dòng flex, không cắt chữ, không còn absolute
PASS 2.3  Tự động cuộn tới ca sớm nhất trừ 30 phút (08:00 → 07:30 = 84px), không đứng ở 06:00
PASS 2.2  Thẻ overlap: viền 3px + p-1 + ẩn dòng phụ; thẻ thường giữ 5px và đủ dòng
PASS 2.2b Đo khoảng trống + ảnh hưởng remap typography lên thẻ overlap
PASS 2.2c Hover thẻ overlap: mở rộng min-w 170px, nổi z-50, tăng shadow, không cắt chữ
PASS 2.2e Đo dòng giờ bị elide trên thẻ overlap theo viewport - bằng chứng cho Leader
PASS 2.3b Auto-scroll chỉ chạy MỘT lần
PASS 2.3c Tuần không có ca học: cuộn về mặc định 12:30 (364px)
PASS 2.3d Ca học trước 06:00 bị chặn ở đầu lưới (floor GRID_START_MINUTES, scrollTop 0)
PASS 2.4  Dark mode: header và thẻ overlap đọc được, nhãn không trùng nền badge
PASS 2.5  View 1024×768: header không cắt nhãn, cuộn ngang thay vì đè chữ
```
Data mồi của harness cố tình đặt bẫy: `CENTER_EMPTY` có `completed_lessons = 0` **nhưng** `attendance_rate = 100` (đúng loại dữ liệu sinh ra "100% ảo"), và `LESSONS_MAIN` nhét cặp trùng giờ `19:00–20:30` + `19:30–21:00` ở **Chủ Nhật** (cột cuối, dễ cắt chữ nhất) + 1 ca đơn `08:00` để neo auto-scroll.

---

## 5. ẢNH MẮT THẦN (`shots/ux01c-*.png`, 12 ảnh) — Builder đã soi bằng mắt

| Ảnh | Soi thấy gì |
|---|---|
| `ux01c-weekly-kpi-empty-light.png` | KPI "Tỷ lệ chuyên cần" = `—` xám, thanh progress rỗng hoàn toàn — **hết** 100% xanh ảo. |
| `ux01c-weekly-table-empty-light.png` | Dòng lớp 0 ca: `—` xám, không cắt chữ, không lệch cột. |
| `ux01c-weekly-kpi-85-light.png` | `85%` emerald + bar đúng 85% chiều rộng. |
| `ux01c-weekly-table-rates-light.png` | 85 emerald / 60 amber / 20 rose / `—` xám cùng bảng, phân mức rõ. |
| `ux01c-weekly-table-rates-dark.png` | Dark: 4 mức vẫn tách biệt, `—` không hoà nền. |
| `ux01c-timetable-header-light.png` | `Chủ Nhật` + badge `3 ca` **một dòng**, `08/11/2026` dòng dưới; badge không đè, không cắt. |
| `ux01c-timetable-header-1024.png` | 1024×768: nhãn vẫn đủ, lưới cuộn ngang, không đè chữ. |
| `ux01c-timetable-autoscroll-light.png` | Mở lưới đã đứng ở vùng 07:30+, không còn màn 06:00 trống trơn. |
| `ux01c-timetable-cards-light.png` | **@1440**: 2 thẻ overlap cạnh nhau, viền 3px, gọn; nhưng dòng giờ thành `19:00 - …`, tên GV `Nguyễn…`, HS `Nguyễn B…` → xem mục 7.1. |
| `ux01c-timetable-cards-1920.png` | **@1920**: `19:00 - 20:30` nguyên ven, `Toán`/`Văn` rõ, chỉ dòng HS dài bị `…` (có `title` đầy đủ). |
| `ux01c-timetable-hover.png` | Hover thẻ overlap: nở `min-w-[170px]`, nổi `z-50` đè thẻ bên, shadow, đọc lại đủ nội dung. |
| `ux01c-timetable-dark.png` | Dark: header, badge, viền trái màu môn, chữ overlap đều tương phản tốt. |

Kết luận Mắt thần cho **2 lỗi cắt chữ mà lệnh yêu cầu triệt tiêu**: (a) `Chủ Nhật` + badge **không còn cắt/đè** ở mọi viewport đã đo (1440/1920/1024×768, sáng + tối); (b) `—` xám thay `0%`/`100%` ảo hiển thị đúng, không lệch bảng.

---

## 6. DEV — ĐỘ LỆNH BUILDER TỰ QUYẾT (cần Leader duyệt)

1. **`group` không thêm mới** — class `group` đã có sẵn trong `className` của thẻ từ trước; lệnh yêu cầu "thêm `group`" nên Builder giữ nguyên, không nhân đôi. Kết quả hover vẫn hoạt động (đã đo ở 2.2c).
2. **`leading-tight` + tụt字号 chỉ áp khi `isOverlap`** — để thẻ KHÔNG trùng giữ nguyên hiển thị cũ (`text-[11px]` giờ, `text-[12px]` HS). Nếu áp vô điều kiện sẽ làm loãng mọi thẻ thường, vượt phạm vi "thẻ overlap gọn hơn".
3. **`String(l.start_time)`** khi parse giờ trong effect auto-scroll — `start_time` khai báo `string` nhưng runtime có thể nhận `Date`/`null` từ API; `split(':')` trên object sẽ ném exception trong effect render. Ép kiểu để giữ an toàn, không đổi logic.
4. **KPI card không có `title`** — spec chỉ yêu cầu tooltip trên `<td>`; Builder không tự thêm ở thẻ KPI (ghi ở mục 7.5 nếu Leader muốn).

---

## 7. PHÁT HIỆN GATE & OBS NGOÀI PHẠM VI (Builder KHÔNG sửa)

### 7.1 ⚠️ PHÁT HIỆN QUAN TRỌNG NHẤT — "giữ Giờ học đọc được" chỉ đúng từ ~1920
Bằng chứng harness (nguyên văn log):
```
INFO @1440 (luoi 7 cot): the overlap rong 74px -> dong gio BI ELIDE: 19:00 - 20:30 (21px elide), tong so dong bi elide = 3
INFO @1920 (luoi 7 cot): the overlap rong 106px -> dong gio nguyen ven, tong so dong bi elide = 2
```
Ở màn 1440 (rất phổ biến), cột overlap chỉ còn **74px** nên `19:00 - 20:30` bị `…` mất 21px. Spec "luôn giữ Giờ học / Tên môn / Học sinh–Giáo viên đọc được" **chưa đạt** ở 1440; hover mới khôi phục (`min-w-[170px]`).
Cần Leader quyết 1 trong 3: (a) cho phép format giờ `19:00‑20:3` → dạng ngắn `19:00` + `title` full giờ; (b) giảm `visibleProperties` mặc định của week view; (c) chấp nhận hover là lối đọc chính thức. **Builder không tự chọn vì nằm ngoài 2 file/spec đã duyệt.**

### 7.2 ~37px khoảng trống chết trong thẻ overlap
```
INFO the overlap 19:00: wrapperH=104px cardH=104px dong render=4 noi dung~=67px -> lech ~37px
```
Chiều cao tối thiểu thẻ vẫn tính theo `Math.max(item.height, 48 + visibleProperties.length * 14)` (code cũ, `TimeGridView.tsx` ngoài các hunk của Builder) — ẩn 5 dòng phụ khi overlap nhưng **không trừ** 14px/dòng → thẻ lỗng đáy. Sửa được nhưng nằm trong hàm `positionLessons`/min-height cũ; Builder không tự đụng.

### 7.3 `index.css` remap typography +1px mọi cỡ chữ (NGOÀI phạm vi 2 file)
```
INFO remap typography (index.css:303-306, NGOAI pham vi 2 file): text-[10px]->11px, text-[11px]->12px, text-[12px]->13px
```
`frontend/src/index.css:288-306` dùng `!important` ghi đè mọi cỡ px tùy ý. Hệ quả: **các giá trị px trong spec không bao giờ render đúng như chữ số trong file**; harness phải đo *tương đối* (probe cùng class string) mới có ý nghĩa. Không sửa vì nằm ngoài phạm vi được phép.

### 7.4 Diff vs HEAD của `TimeGridView.tsx` = 370 dòng, **KHÔNG phải chỉ công sức của Builder**
Working tree hiện có một lượng lớn mã chưa commit từ các phiên trước (`git diff --ignore-space-at-eol HEAD` liệt kê ~90 file frontend + nhiều file backend, vd. `AppErrorBoundary`, service-worker trong `main.tsx`, `index.css`). Riêng `TimeGridView.tsx` chứa công việc drag/drop + dark-token (`onMoveLesson`, `DragPreview`, `--lesson-accent`, nút điểm danh) **có trước phiên này**, trộn lẫn với ~10 hunk của Builder.
→ **Leader không thể cherry-pick TASK-UX-01C từ diff đơn thuần.** Bằng chứng Builder chỉ đụng 2 file: mtime — `TimeGridView.tsx` 20:55, `WeeklyReportPanel.tsx` 20:53, các file frontend kế tiếp gần nhất là 20:25 (`TuitionModals.tsx`, thuộc TASK-UX-01B) và không file nào khác trong 2 file phạm vi được sửa sau mốc đó.

### 7.5 OBS nhỏ
- Nhãn KPI báo cáo tuần vẫn còn chấm emoji 🔵🟣 (`WeeklyReportPanel.tsx:296,307,320,325`) — ngoài spec TASK-UX-01C, đề xuất gom vào đợt "bỏ emoji" đã làm ở TASK-UX-01B.
- Toast đỏ *"Frontend và backend không cùng phiên bản"* trong ảnh harness là **artifact của môi trường mock** (harness chặn `/api/**`, không có manifest thật), không phải lỗi UI.

---

## 8. KẾT LUẬN & ĐỀ XUẤT

- **ĐẠT** 5 mục kiểm định bắt buộc của lệnh: build ✓, `qa_safe.py backend` ✓, harness trực quan chứng minh cả 2 nhóm lỗi (báo cáo tuần `—`/phân mức màu; header Chủ Nhật không cắt + auto-scroll + thẻ overlap gọn) ✓, `qa_safe.py e2e` hồi quy ✓, SHA-256 DB sản xuất **bất biến** ✓.
- **CHƯA ĐẠT một phần có chủ đích:** mục 7.1 (dòng giờ thẻ overlap vẫn bị `…` ở viewport 1440) — Builder báo cáo thẳng, không tô hồng, không tự ý sửa ngoài phạm vi.
- **KHÔNG commit** theo đúng lệnh. Toàn bộ thay đổi nằm ở working tree, 2 file phạm vi.
- Đề xuất bước tiếp theo: **NONE** (quyết định 7.1/7.2/7.3/7.4 thuộc Leader).
