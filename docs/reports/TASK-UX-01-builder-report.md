# BÁO CÁO BUILDER — TASK-UX-01 (Nâng cấp UI/UX thực chiến)

Ngày: 2026-11-06
Vai trò: Builder (Qoder — Cửa sổ 2)
Phạm vi lệnh được giao: 7 file frontend, kỹ thuật chi tiết ghi tới MỤC 4.3.

---

## 0. CẢNH BÁO VỀ LỆNH BỊ CẮT (quan trọng nhất, đọc trước)

Khối "LỆNH THỰC THI BUILDER: TASK-UX-01" dừng ngay sau gạch đầu dòng cuối của **MỤC 4.3**
("Thêm class `group` vào `<tr className="tuition-summary-row group ...">`"). Không có
`=== HẾT LỆNH BUILDER ===`, không có mục Inner Loop / kiểm thử nghiệm thu.

Phần **PHẠM VI FILE ĐƯỢC PHÉP SỬA** liệt kê 7 file, và đoạn **Bối cảnh** nêu 7 hạng mục audit,
nhưng chi tiết kỹ thuật chỉ có 4. Ba hạng mục sau **không có spec** nên Builder **KHÔNG làm**
và **KHÔNG tự chế**:

| Hạng mục nêu ở Bối cảnh | File dự kiến | Trạng thái |
|---|---|---|
| Chặn copy tin nhắn chứa placeholder ngân hàng rỗng | `frontend/src/features/tuition/TuitionModals.tsx` | CHƯA LÀM — thiếu MỤC 5 |
| (hạng mục liên quan WeeklyReportPanel) | `frontend/src/features/reports/WeeklyReportPanel.tsx` | CHƯA LÀM — thiếu MỤC 6 |
| Thẻ Thời khóa biểu trùng giờ | `frontend/src/features/timetable/components/TimeGridView.tsx` | CHƯA LÀM — thiếu MỤC 7 |

3 file này **không bị chạm tới** (git status xác nhận không có thay đổi). Builder chỉ thực hiện
MỤC 1 → MỤC 4 và tự bổ sung bước kiểm thử (vì lệnh gốc bị cắt mất phần kiểm thử) theo chuẩn
Gate 1/2/3 trong AGENTS.md.

Bằng chứng không chạm tới (`ls --time-style`, phiên Builder chạy từ ~17:50):
- `TimeGridView.tsx` mtime **2026-10-14 15:16** (file này hiện `M` trong git status là delta **cũ**
  từ các task trước, không phải của TASK-UX-01).
- `WeeklyReportPanel.tsx` và `TuitionModals.tsx`: `git status` **sạch**, không có thay đổi.

---

## 1. MỤC 1 — Thứ tự Tab ở màn hình Đăng nhập

File: [frontend/src/pages/Login.tsx](file:///<repo-root>/frontend/src/pages/Login.tsx)

- Đã đảo khối **Mật khẩu** ([Login.tsx:276](file:///<repo-root>/frontend/src/pages/Login.tsx#L276)) lên ngay dưới **Tên đăng nhập** ([Login.tsx:262](file:///<repo-root>/frontend/src/pages/Login.tsx#L262)).
- Khối **Mã 2 bước hoặc mã khôi phục (nếu đã bật)** xuống dưới Mật khẩu ([Login.tsx:291](file:///<repo-root>/frontend/src/pages/Login.tsx#L291)).
- Nội dung 2 khối giữ nguyên 100% (attribute, className, `autoComplete="one-time-code"`, bộ lọc ký tự OTP) — chỉ đổi vị trí, không đổi hành vi.
- Diff: 12 thêm / 12 xóa (đúng bản chất hoán đổi 2 khối).

## 2. MỤC 2 — Chống cắt chữ mục cuối Sidebar

File: [frontend/src/components/Layout.tsx:352](file:///<repo-root>/frontend/src/components/Layout.tsx#L352)

- `px-3 py-4 space-y-6` → `px-3 pt-3 pb-8 space-y-4` đúng yêu cầu.
- Thẻ người dùng ("Quản trị viên") nằm **ngoài** vùng cuộn (là sibling, `border-t` ở dòng 382) nên `pb-8` tạo khoảng đệm thật, không bị che.
- **CHÚ Ý CHO LEADER:** Builder chỉ đổi **đúng 1 dòng** trong Layout.tsx. File này còn một delta lớn **chưa commit từ trước** (285 dòng thêm khác, không thuộc TASK-UX-01). Leader cần xem `git diff` riêng cho phần đó.

## 3. MỤC 3 — Thu gọn `ZaloTuitionReminderPanel` khi hàng đợi trống

File: [frontend/src/components/ZaloTuitionReminderPanel.tsx](file:///<repo-root>/frontend/src/components/ZaloTuitionReminderPanel.tsx)

| Yêu cầu | Vị trí |
|---|---|
| `const [expanded, setExpanded] = useState(false);` | dòng 36 |
| `useEffect` tự mở khi `reminders.length > 0` | dòng 59-61 |
| Điều kiện bar gọn: `!expanded && reminders.length === 0 && !preview && !feedback` (đặt tên `canCollapse`) | dòng 96, 101 |
| Bar 1 dòng `py-2.5 px-4`: icon `MessageCircle` + "Thông báo học phí qua Zalo" + badge "Hàng đợi: 0" + trạng thái | dòng 102-112 |
| Nút "Làm mới" + "Chi tiết ▾" (`setExpanded(true)`) | dòng 113-121 |
| Panel đầy đủ như cũ + nút "Thu gọn ▴" | dòng 143-151 |

**Đo được thật (harness, viewport 1280×900):** bar gọn cao **55px**, panel đầy đủ **197px**
→ thu hồi **142px** chiều dọc đầu trang Học phí (đúng vấn đề "đẩy bảng xuống, chỉ thấy 2.5 dòng").

## 4. MỤC 4 — Bảng Học phí

File: [frontend/src/pages/Tuition.tsx](file:///<repo-root>/frontend/src/pages/Tuition.tsx)

### 4.1 Ô tìm kiếm
- `w-64` → `w-full sm:w-80`. Vì input nằm trong wrapper `relative` co theo nội dung, Builder đặt
  `w-full sm:w-80` lên **wrapper** ([dòng 933](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L933)) và `w-full` lên input — nếu chỉ đổi input thì `w-full` tham chiếu wrapper co theo nội dung nên sẽ không có hiệu lực độ rộng. Harness đo thật: input ≥ **280px** ở viewport 1280px và
placeholder `Tìm học sinh (Bảo Anh, HS069...)` không bị cắt (`scrollWidth - clientWidth ≤ 1`).

### 4.2 Màu ngữ nghĩa 0 đ
- Bảng `student_summary` ([dòng 1153](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1153)): dùng đúng đoạn JSX trong lệnh (`st.total_remaining > 0 ? đỏ : slate-400`), thêm `tabular-nums`.
- Bảng `invoices` ([dòng 1321](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1321)): tương tự với `Number(inv.remaining) > 0`.
- Không đổi màu ở thẻ KPI "Còn nợ / Chưa thu" (dòng 870) vì ngoài phạm vi lệnh.
- Ghi chú: lệnh ghi placeholder là `Tìm học sinh (Bảo Anh, HS068)...` nhưng mã hiện có là
  `...HS069)` ([dòng 937](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L937)).
  Builder **không sửa chuỗi** vì lệnh MỤC 4.1 chỉ yêu cầu đổi độ rộng; nếu Leader muốn đổi mã HS
  mẫu thì đây là 1 ký tự.

### 4.3 Ghim cột (sticky)
| Vị trí | Class đã thêm |
|---|---|
| Header "Học sinh" ([1047](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1047)) | `sticky left-0 z-20 bg-gray-50 dark:bg-[#1c2944]` |
| Header "Thao tác" ([1054](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1054)) | `sticky right-0 z-20 bg-gray-50 dark:bg-[#1c2944]` |
| `<td>` Học sinh ([1109](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1109)) | `sticky left-0 z-10 bg-white dark:bg-[#141a28] group-hover:bg-slate-50 dark:group-hover:bg-[#1c2944] shadow-[1px_0_0_0_rgba(226,232,240,0.8)] dark:shadow-[1px_0_0_0_rgba(52,65,94,0.8)]` |
| `<td>` Thao tác ([1163](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1163)) | `sticky right-0 z-10 …` + `shadow-[-1px_0_0_0_rgba(226,232,240,0.8)] dark:shadow-[-1px_0_0_0_rgba(52,65,94,0.8)]` |
| `<tr>` ([1094](file:///<repo-root>/frontend/src/pages/Tuition.tsx#L1094)) | thêm `group` |

`ResizableTableHeader` render `<th className={'relative ' + className}>`; đã đo thật
`getComputedStyle(th).position === 'sticky'` → `sticky` thắng `relative` trong Tailwind v4, ghim hoạt động.

---

## 5. BẰNG CHỨNG NGHIỆM THU (chạy thật, không suy đoán)

| Lệnh | Kết quả |
|---|---|
| `npm --prefix frontend run build` (`tsc -b && vite build`) | ✓ built in 1.08s |
| `npm --prefix frontend run lint` (oxlint, 156 file) | Found 0 warnings and 0 errors |
| `node work/ux01-visual-check.cjs` (Playwright, API mock) | **HARNESS SUMMARY: 16/16 PASS** |
| `npx playwright test` (toàn bộ e2e, DB sandbox `edumanager_e2e.db`) | **123 passed (3.2m)** |
| `python qa_safe.py backend` | **[PASS] QA SAFETY HARNESS: All tests passed and production DB is safe** |
| `sha256sum backend/edumanager.db` (trước + sau) | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` — **BẤT BIẾN** |

Chi tiết 16 check của harness (mỗi check đo giá trị thật, không assert mơ hồ):
1. Thứ tự label trong DOM: Tên đăng nhập → Mật khẩu → Mã 2 bước.
2. Bấm Tab từ username rơi đúng `input[type=password]`; Tab lần 2 rơi vào ô OTP.
3. Gõ mật khẩu sau 1 lần Tab: `password='admin123'`, `otp=''` (không rò sang OTP).
4. Sidebar: `padding-bottom` computed = **32px**; "Thùng rác" nằm trọn trong vùng cuộn (`bottom <= parentBottom`), không cắt ngang.
5. Sidebar 1280×860: 0 label bị `scrollWidth > clientWidth`.
6. Zalo bar gọn: cao **55px**, có "Hàng đợi: 0" + "Chi tiết ▾", **không** còn đoạn mô tả dài và ô "Chưa có thông báo…".
7. Nhấn "Chi tiết ▾" → panel 197px, có "Thu gọn ▴"; nhấn "Thu gọn ▴" → về 55px.
8. Có reminder → panel **tự mở rộng**, reminder hiển thị, không còn nút "Chi tiết ▾".
9. Ô tìm kiếm ≥ 280px, placeholder không cắt.
10. `0 đ` = màu probe `text-slate-400` (oklch 0.704 0.04 256.788), dòng có nợ = probe `text-rose-600` (oklch 0.586 0.253 17.585), `font-variant-numeric: tabular-nums`.
11. **Sticky đo bằng cuộn thật**: kéo tay ke separator của cột "Học sinh" (+420px) → bảng tràn ngang → `scrollLeft = 260`; header + td "Học sinh" `left` khớp `wrapper.left` (≤1.5px), td "Thao tác" `right` khớp `wrapper.right`, nền **opaque** `rgb(255,255,255)`, có viền phân cách `rgba(226,232,240,…)`.
12. Hover dòng: 2 cột ghim đổi màu **giống nhau** và khác nền tĩnh (không lệch nền khi cuộn).
13. View "Theo từng khoản thu (Chi tiết)": `0 đ` slate, dòng có nợ rose (đo trên cột 8).
14. Dark mode: cột ghim `rgb(28,34,41)` == nền mặt bảng `rgb(28,34,41)` (liền mạch), header ghim == header láng giềng `rgb(36,44,52)`, không tràn ngang.
15. Dark mode: `0 đ` = probe `dark:text-slate-500`, dòng nợ = probe `dark:text-rose-300`.
16. Viewport 1024×768: bar Zalo vẫn 1 dòng (<60px), 0 phần tử cắt chữ, không tràn ngang.

**Ảnh "Mắt thần" đã đọc trực tiếp bằng AI (không chỉ nhìn số):**
`shots/ux01-login-taborder.png`, `ux01-sidebar-bottom.png`, `ux01-zalo-collapsed.png`,
`ux01-zalo-expanded.png`, `ux01-zalo-with-reminder.png`, `ux01-zalo-collapsed-1024.png`,
`ux01-tuition-light.png`, `ux01-tuition-sticky-light.png`, `ux01-tuition-sticky-dark.png`,
`ux01-tuition-invoices-light.png`, `ux01-tuition-dark.png`.
Nhận xét: không cắt chữ, không vỡ icon, 2 cột ghim liền mạch khi cuộn, bar Zalo gọn 1 dòng,
dark/light tương đương. **Gate 3: ĐẠT.**

---

## 6. DEV — Điểm Builder làm khác/vượt chỉ dẫn (Leader quyết giữ/bo)

- **DEV-01** — Header "Học sinh" giữ nguyên `dark:hover:bg-[#1c2944]/75` gốc, chỉ thêm nền tĩnh
  opaque `dark:bg-[#1c2944]`. Lý do: `index.css:218` remap mọi class chứa `dark:bg-[#1c2944]`
  sang token Graphite bằng `!important`, nên hover không tạo ra màu mới và không có hiện tượng
  "nhòe nội dung cuộn" — đo thật: header ghim và header láng giềng cùng `rgb(36,44,52)`.
- **DEV-02** — `w-full sm:w-80` đặt lên wrapper `relative` chứ không chỉ input (xem 4.1); nếu đặt
  lên input thì độ rộng không có hiệu lực.
- **DEV-03** — Nút "Thu gọn ▴" chỉ render khi `canCollapse` (hàng đợi trống, không preview, không
  feedback). Lý do: khi có reminder, `useEffect` bắt buộc expanded, hiện thị nút thu gọn sẽ thành
  nút chết (bấm không thu).
- **DEV-04** — Badge trạng thái ("Chế độ xem trước"/"Sẵn sàng gửi") trong bar gọn dùng
  `hidden sm:inline-flex`: ở <640px ẩn nhãn trạng thái để giữ đúng "1 dòng" không cắt chữ. Badge
  "Hàng đợi: 0" luôn hiện.
- **DEV-05** — Harness đặt tại `work/ux01-visual-check.cjs` (mock API bằng `page.route`, không cần
  backend). Chưa thăng cấp thành `frontend/e2e/ux01-*.spec.ts`.
- **DEV-06** — Thêm 2 assertion không có trong lệnh: `tabular-nums` (chống lệch cột số) và parity
  nền 2 cột ghim khi hover — vì đây là lỗi "test pass nhưng nhìn xấu" mà AGENTS.md mục 4 cấm.

## 7. OBSERVATION — Ghi nhận, không tự sửa

- **OBS-01** — Cột checkbox (cột 1) **không** được ghim; khi cuộn ngang, ô checkbox bị cột "Học
  sinh" ghim đè lên (đúng như spec: `sticky left-0` cho cột 2). Nếu muốn cả checkbox nằm ghim, cần
  `sticky left-0` cho checkbox và `left-[57px]` cho cột Học sinh.
- **OBS-02** — Bảng `invoices` (view chi tiết) **không** được ghim cột theo spec, dù nó cũng có 11
  cột và dễ tràn ngang hơn bảng tổng hợp.
- **OBS-03** — Bảng chỉ thực sự tràn ngang khi người dùng kéo giãn cột (`table-fixed` +
  `minWidth:100%`); ở trạng thái mặc định không có cuộn ngang → sticky không nhìn thấy khác biệt.
  Harness vì vậy phải kéo separator thật để kích hoạt.
- **OBS-04** — `index.css:215-221` (Graphite compatibility layer) vô hiệu hóa mã màu hex navy gốc
  trong dark mode: `dark:bg-[#141a28]` → `#1c2229`, `dark:bg-[#1c2944]` → `#242c34`. Kết quả vẫn
  đúng ý "nền khớp mặt bảng", nhưng **giá trị hex trong class không còn là màu hiển thị thật**.
  Leader cân nhắc dùng thẳng token `dark:bg-slate-900`/`dark:bg-slate-800` cho các lần sau.
- **OBS-05** — `frontend/src/components/ZaloTuitionReminderPanel.tsx` vẫn **UNTRACKED** (tạo từ
  TASK-04, chưa từng commit). Mọi sửa đổi MỤC 3 nằm trong file chưa được theo dõi này.
- **OBS-06** — `edumanager_e2e.db` ở thư mục gốc có từ 2022-09-22 (không phải do run này sinh),
  đã gitignore. Builder **không xóa** vì không thuộc phạm vi lệnh.
- **OBS-07** — Ảnh `shots/wizard-setup-*.png` của TASK-SEC-02B vẫn untracked sau commit `7a827fa`.

## 8. DANH SÁCH FILE CHO LEADER

```
M  frontend/src/pages/Login.tsx                     (MỤC 1, 12+/12-)
M  frontend/src/components/Layout.tsx               (MỤC 2, 1 dòng — CẢNH BÁO: file còn delta lớn chưa commit từ trước)
M  frontend/src/pages/Tuition.tsx                   (MỤC 4, 17+/9-)
?? frontend/src/components/ZaloTuitionReminderPanel.tsx   (MỤC 3 — file UNTRACKED, phải git add)
?? work/ux01-visual-check.cjs
?? work/ux01-probe.cjs                               (script chẩn đoán, có thể bỏ)
?? shots/ux01-*.png                                  (11 ảnh Gate 3)
?? docs/reports/TASK-UX-01-builder-report.md
```

Builder **không** chạy `git add`, `git commit`, `git push`. HEAD hiện tại: `7a827fa`.
