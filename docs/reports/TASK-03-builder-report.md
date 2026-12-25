# TASK-03 — Builder Report (Tái kiểm tra / Re-verification)

- **Mã nhiệm vụ:** TASK-03 — Báo cáo tổng hợp theo tuần & Phiếu Zalo
- **Vai trò thực hiện:** Builder (Qoder)
- **Ngày thực hiện:** 2026-11-06
- **Kết luận:** **ĐẠT trên working tree — CHƯA ĐẠT trên HEAD.** Tính năng hoàn chỉnh và test pass, nhưng **commit `63eca95` (đã ghép) thiếu 2 API client methods bắt buộc** → checkout sạch HEAD sẽ không build nổi. Builder **không sửa file nguồn nào**, **không commit**.
- **Phạm vi hành động:** Đối chiếu spec với mã, truy vết git history, chạy inner loop verification, đối soát SHA-256 DB sản xuất.

---

## 1. ⚠️ PHÁT HIỆN TRỌNG YẾU — Ghép thiếu (P1)

Commit `63eca95` được nhãn **Gate 4 — Đã ghép**, nhưng **không chứa thay đổi `frontend/src/api/client.ts`**:

```
$ git show --stat 63eca95 -- frontend/src/api/client.ts
(không có dòng nào — file không nằm trong commit)

$ git show 63eca95:frontend/src/api/client.ts | grep -c "weekly"
0
```

Trong khi đó **commit 63eca95 CÓ chứa** consumer của các method đó:

| Bằng chứng | Vị trí (tại commit 63eca95) |
|---|---|
| Page render panel | `frontend/src/pages/Reports.tsx:475` — `{activeTab === 'weekly' && <WeeklyReportPanel />}` |
| Panel import API | `frontend/src/features/reports/WeeklyReportPanel.tsx:12` — `import { api } from '../../api/client'` |
| Panel gọi method không tồn tại | `WeeklyReportPanel.tsx:97` — `api.reports.getWeeklyCenterReport(...)` |
| Panel gọi method không tồn tại | `WeeklyReportPanel.tsx:124` — `api.reports.getWeeklyStudentReport(...)` |
| Block `reports:` tại commit đó chỉ có | `listStudents`, `getStudentProgress`, `getFinanceSummary`, `getTeacherPerformance`, `getManagementOverview` — **không có getWeekly\*** |

**Hệ quả:** checkout sạch `63eca95` rồi `npm --prefix frontend run build` sẽ **fail `tsc -b`** (TS2339: Property 'getWeeklyCenterReport' does not exist on type …), hoặc nếu bypass typecheck thì lỗi runtime `TypeError: api.reports.getWeeklyCenterReport is not a function` ngay khi mở tab "Báo cáo theo tuần".

**Trạng thái hiện tại:** 2 method này **đang nằm trong working tree, chưa commit** (`git diff -- frontend/src/api/client.ts` = **+12 dòng**, tại `frontend/src/api/client.ts:721-732`). Vì vậy build lần này **exit 0**.

**Xác nhận không có commit nào khác bổ sung:**
```
$ git log --oneline -S"getWeeklyCenterReport" -- frontend/src/api/client.ts
(không có kết quả — method chưa từng được commit ở bất kỳ nhánh nào trong history hiện tại)
```

→ **Đề nghị Leader:** commit bổ sung `frontend/src/api/client.ts` (2 method) để HEAD tự chứa; hoặc xác nhận đây là thay đổi TASK-04 dự kiến ghép chung. Builder không tự quyết.

---

## 2. Đối chiếu AC với mã nguồn (100% hạng mục đều có, xét trên working tree)

### 2.1. Phân hệ 1 — Toàn trung tâm theo tuần

| Yêu cầu | Vị trí mã | Trạng thái |
|---|---|---|
| Endpoint `GET /reports/weekly/center` nhận `start_date`/`end_date` | Prefix `/reports` tại `backend/app/routes/reports.py:38`; route `:667-682` (`Query(...)` mô tả "Thứ Hai"/"Chủ Nhật"), guard `start_date > end_date` → 400 | Có |
| KPI toàn trung tâm | `WeeklyCenterReportResponse`: `total_lessons`, `completed_lessons`, `scheduled_lessons`, `cancelled_lessons`, `homework_assigned_count`, `total_student_sessions`, `attendance_overview` — `backend/app/schemas/report.py:70-81` | Có |
| Tỷ lệ chuyên cần (present/late/excused/absent + %) | `WeeklyAttendanceMetrics` `report.py:47-54` (`attendance_rate = (present+late)/total*100`) | Có |
| Bảng chi tiết theo lớp | `WeeklyCenterClassSummary` `report.py:56-68`; render `frontend/src/features/reports/WeeklyReportPanel.tsx:333` (cột %) | Có |
| Week picker: "Tuần này"/"Tuần trước"/lùi-tới tuần | `WeeklyReportPanel.tsx:181-197` + `getWeekRange` (`weeklyReportUtils.ts:64`) + `shiftWeek` (`:42`) | Có |
| Nhập YYYY-MM-DD để nhảy tuần | `WeeklyReportPanel.tsx:215` | Có |

### 2.2. Phân hệ 2 — Từng học sinh & Phiếu Zalo

| Yêu cầu | Vị trí mã | Trạng thái |
|---|---|---|
| Endpoint `GET /reports/weekly/student` nhận `student_id`, `start_date`, `end_date` | `backend/app/routes/reports.py:786-800` (require `student_id: int = Query(...)`) | Có |
| Bảng ca học: Ngày / Giờ / Lớp / Môn / Giáo viên / Điểm danh / BTVN / Nhận xét | `WeeklyStudentSessionItem` `report.py:83-99` (`day_of_week`, `time_str`, `class_name`, `subject_name`, `teacher_name`, `attendance_status`, `homework_assigned`, `lesson_notes`) | Có |
| Chọn học sinh + ô tìm nhanh | Danh sách từ `api.reports.listStudents` (`WeeklyReportPanel.tsx:81`); state `studentSearch` `:58`; lọc theo **mã hoặc tên**, chuẩn hóa tiếng Việt bằng `toLocaleLowerCase('vi-VN')` `:142-151`; input placeholder `"Tìm mã hoặc tên học sinh..."` `:362-366` | Có |
| Nút Hero "Sao chép phiếu gửi Zalo" | `WeeklyReportPanel.tsx:405-410` | Có |
| Clipboard 1 chạm | `WeeklyReportPanel.tsx:163` — `navigator.clipboard.writeText(content)` | Có |
| Preview phiếu trước khi copy | `WeeklyReportPanel.tsx:153` (`openZaloPreview`), `:544` ("Đã sao chép!" / "Sao chép ngay") | Có |
| Sinh mẫu tin nhắn tiếng Việt + emoji | `weeklyReportUtils.ts:117` `buildZaloWeeklyNotice`; nhãn trạng thái có emoji tại `:99` (`Có mặt ✅`) | Có |
| API client methods | `frontend/src/api/client.ts:721-732` — **CHƯA COMMIT** (xem mục 1) | ⚠️ |

### 2.3. Test backend

`backend/tests/test_weekly_reports.py` — **7 test cases**:

| # | Test | Dòng |
|---|---|---|
| 1 | `test_weekly_center_report_kpis` | 153 |
| 2 | `test_weekly_center_report_class_breakdown` | 193 |
| 3 | `test_weekly_center_report_date_boundary` | 251 |
| 4 | `test_weekly_student_report_details` | 273 |
| 5 | `test_weekly_student_report_makeup_isolation` | 321 |
| 6 | `test_weekly_student_report_inactive_or_deleted_student` | 355 |
| 7 | `test_weekly_reports_permission_scope` | 381 |

### 2.4. Ghi chú cấu trúc so với đề bài

- Đề bài liệt kê UI nằm trong `frontend/src/pages/Reports.tsx`. Thực tế commit tách thành **`frontend/src/features/reports/WeeklyReportPanel.tsx` (+552)** và **`weeklyReportUtils.ts` (+168)**; `Reports.tsx` chỉ thêm tab (`:41` `activeTab: 'center' | 'weekly' | 'student'`, `:462`, `:475`). **Cấu trúc tốt hơn đề bài**, không phải lệch.
- Đề bài yêu cầu method tên `getWeeklyCenter` / `getWeeklyStudent`; mã thật là `getWeeklyCenterReport` / `getWeeklyStudentReport`. **Chỉ là khác tên**, đã khớp giữa provider và consumer.
- Guard race condition (đúng như Gate 3 ghi nhận): `WeeklyReportPanel.tsx:49, 67-69` (`mountedRef`) + `:93, 120` (`requestGeneration` counter).

---

## 3. Inner Loop Verification — bằng chứng lệnh đã chạy

### 3.1 Backend test (sandbox DB)

```
cd backend
SECRET_KEY=test_secret_key_1234567890_abcdef DATABASE_URL=sqlite:///./edumanager_pytest.db \
  python -m pytest tests/test_weekly_reports.py -q
```

```
.......                                                                  [100%]
7 passed in 3.09s
EXIT_CODE=0
```

**Exit code: 0 — 7/7 passed.** (Tên file test trong đề bài khớp 100% với file thật, không có deviation tên file như TASK-02.)

### 3.2 Frontend build & typecheck

```
npm --prefix frontend run build      # = tsc -b && vite build
```

```
✓ built in 1.45s
EXIT_CODE=0
```

**Exit code: 0** — lưu ý: thành công này **chỉ đạt được nhờ 12 dòng chưa commit ở `client.ts`** (mục 1).

---

## 4. Xác nhận Zero-Data-Loss (DB sản xuất)

| Mốc | SHA-256 `backend/edumanager.db` |
|---|---|
| Trước khi chạy test | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau khi chạy test + build | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**=> Bất biến 100%.** Test chạy với `DATABASE_URL=sqlite:///./edumanager_pytest.db`, cwd = `backend/` (để sandbox DB nằm trong `backend/`, không rơi vào repo root).

---

## 5. Các điểm cần Leader quyết (Builder không tự xử lý)

1. **[P1] Commit bổ sung `frontend/src/api/client.ts`** (2 method `getWeeklyCenterReport` / `getWeeklyStudentReport`, +12 dòng) để HEAD `63eca95` tự chứa tính năng TASK-03. Xem mục 1.
2. **Working tree còn nhiều thay đổi chưa commit** thuộc TASK-01/04/timetable (đã liệt kê ở 2 báo cáo trước): `tuitionUtils.ts` +123, `TuitionModals.tsx` +57, `TimeGridView.tsx` +323, `useLessonForm.ts` +185, `ScopeConfirmModal.tsx` +80, `client.ts` +12 … → build pass hiện tại **compile toàn bộ khối này**, chưa qua Gate 3 soi ảnh.
3. `docs/tasks/TASK-03-WEEKLY-SUMMARY-REPORTS.md` cần cập nhật mục nghiệm thu: Gate 3/4 đang ✅ nhưng bản chất **chưa ghép đủ** (mục 1).
4. **Chưa chạy hồi quy đầy đủ** — phiên này chỉ 7 test theo lệnh đề bài; con số 607/607 ở Gate 3 chưa được kiểm chứng lại.

---

## 6. Xác nhận ranh giới quyền

- Không sửa file nguồn, không tạo test, không đụng DB, không `git add` / `commit` / `push`.
- Chỉ tạo 1 file: `docs/reports/TASK-03-builder-report.md`.

---

## 7. Đề xuất bước tiếp theo

NONE
