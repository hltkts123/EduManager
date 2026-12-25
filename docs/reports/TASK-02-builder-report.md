# TASK-02 — Builder Report (Tái kiểm tra / Re-verification)

- **Mã nhiệm vụ:** TASK-02 — Bộ lọc "Học sinh" đa năng kèm ô tìm kiếm nhanh trong Thời khóa biểu
- **Vai trò thực hiện:** Builder (Qoder)
- **Ngày thực hiện:** 2026-11-06
- **Kết luận:** **ĐẠT** — toàn bộ phạm vi TASK-02 đã tồn tại trong mã nguồn và đã được ghép ở commit `88dbc45`. Builder **không sửa file nguồn nào**, **không commit**.
- **Phạm vi hành động:** Đối chiếu spec với mã, chạy inner loop verification, đối soát SHA-256 DB sản xuất.

---

## 1. Bằng chứng trạng thái "đã ghép"

| Kiểm tra | Kết quả |
|---|---|
| `git log` | `88dbc45 feat(timetable): add multi-select student filter with fast search (TASK-02)` |
| `docs/tasks/TASK-02-TIMETABLE-STUDENT-FILTER.md:5` | `Trạng thái: Gate 4 (Đã hoàn thành & Đã ghép)` |
| Bảng Gate 0–4 (mục 4 file task, dòng 79–83) | Gate 0/1/2/3/4 đều ✅; Gate 3 ghi "600/600 pytest pass; SHA-256 bất biến; build exit 0; GUI pass toàn bộ" |
| `git diff --stat` trên **5 file trong phạm vi** (`useTimetableFilters.ts`, `TimetableToolbar.tsx`, `Timetable.tsx`, `lessons_read.py`, `test_timetable_student_filter.py`) | **Không có diff** — working tree == HEAD |

---

## 2. Đối chiếu AC-1..AC-5 với mã nguồn

| AC / Yêu cầu đề bài | Vị trí mã | Trạng thái |
|---|---|---|
| **AC-1** Dropdown "Học sinh" trên toolbar | `frontend/src/features/timetable/components/TimetableToolbar.tsx:411-420` (`MultiSelectSection`, `label="Học sinh"`, `itemTypeLabel="học sinh"`) | Có |
| **AC-1** Ô tìm kiếm nhanh trong dropdown | `TimetableToolbar.tsx:418-419` — `searchPlaceholder="Tìm mã hoặc tên học sinh..."`, `enableSearch={true}` | Có |
| **AC-1** `count` số ca học bên cạnh tên | `useTimetableFilters.ts:147-156` — `count: lessons.filter((l) => isStudentInLesson(st.id, l)).length` | Có |
| **AC-2** State `selectedStudentIds: number[]` | `useTimetableFilters.ts:35` | Có |
| **AC-2** Logic khớp 3 tầng | `useTimetableFilters.ts:135-145` (`isStudentInLesson`) | Có |
| **AC-2** Set O(1) tra cứu ghi danh lớp | `useTimetableFilters.ts:123-129` — `classStudentSetMap: Map<classId, Set<studentId>>` | Có |
| **AC-2** OR giữa các học sinh, AND với bộ lọc khác | `useTimetableFilters.ts:221-223` — `selectedStudentIds.some((id) => isStudentInLesson(id, l))` | Có |
| **AC-3** Đồng bộ 5 chế độ xem | Cơ chế: page truyền `lessons` **gốc** + predicate `filterLesson` (`Timetable.tsx:484, 487` / `:502, 505` / `:523, 524` / `:540, 550`); mỗi view tự áp predicate. `WeekView.tsx:49`, `DayView.tsx:41`, `MonthView.tsx:59`, `TimetableListView.tsx:64`. Chế độ **Lưới** = `TimeGridView` được `WeekView.tsx:55` và `DayView.tsx:56` render với columns đã lọc (bản thân `TimeGridView` không chứa `filterLesson`). | Có |
| **AC-3** (kiểm chứng thêm) | Predicate nguồn: `useTimetableFilters.ts:194` (`filterLesson`) chứa `matchesStudent` tại `:221-223` → mọi view dùng chung một logic học sinh | Có |
| **AC-3** "Xóa bộ lọc" reset học sinh | `useTimetableFilters.ts:181-192` (`handleClearAllFilters` → `setSelectedStudentIds([])` tại `:189`) | Có |
| **AC-4** Query param `student_id` ở `GET /lessons` | `backend/app/routes/lessons_read.py:60` (`student_id: Optional[int] = None`), `:92-110` (lọc qua `StudentClass` và `LessonStudent`) | Có (additive, mặc định None) |
| **AC-4** Test backend cho bộ lọc học sinh | `backend/tests/test_timetable_student_filter.py:105, 119, 130, 151, 162` — **5 test cases** | Có |
| **AC-5** DB sản xuất bất biến | Xem mục 4 | Có |

### 2.1. Chi tiết xử lý ngoại lệ trong `isStudentInLesson` (dòng 135–145)

```
1. lesson.student_ids không rỗng AND contains(studentId)  -> TRUE   (phân công trực tiếp LessonStudent)
2. lesson.student_ids không rỗng AND là buổi bù           -> FALSE  (buổi bù chỉ dành HS được chỉ định, KHÔNG mở rộng theo lớp)
3. lesson.student_ids rỗng AND là buổi bù                 -> FALSE  (an toàn: không xác định được người học)
4. Ngược lại                                              -> classStudentSetMap.get(lesson.class_id)?.has(studentId)
```

> **Đối chiếu với đề bài:** đề bài mô tả tầng 2 là "khớp qua `StudentClass.status == 'active'`". Mã frontend đọc `c.student_ids` (`useTimetableFilters.ts:126`), là **roster do backend serialize đúng theo ghi danh active** — xem `backend/app/routes/classes.py:61-71` (filter `StudentClass.status == "active"`, `StudentClass.deleted_at.is_(None)`, `Student.deleted_at.is_(None)`). Hành vi **tương đương spec**, không phải lệch; backend kiểm chứng riêng ở `test_get_lessons_filter_inactive_student_excluded` (`backend/tests/test_timetable_student_filter.py:151`).

---

## 3. Inner Loop Verification — bằng chứng lệnh đã chạy

### 3.1 Backend test (sandbox DB)

**Deviation:** đề bài ra lệnh chạy `tests/test_lessons_student_filter.py` — file đó **không tồn tại**. Tên thực tế là `backend/tests/test_timetable_student_filter.py` (theo `git show --stat 88dbc45`). Builder **không tạo file mới**, chạy file thật.

```
cd backend
SECRET_KEY=test_secret_key_1234567890_abcdef DATABASE_URL=sqlite:///./edumanager_pytest.db \
  python -m pytest tests/test_timetable_student_filter.py tests/test_lesson_series_behavior.py -q
```

```
................                                                         [100%]
16 passed in 3.51s
EXIT_CODE=0
```

**Exit code: 0 — 16/16 passed** (5 test TASK-02 + 11 test lesson series).

### 3.2 Frontend build & typecheck

```
npm --prefix frontend run build      # = tsc -b && vite build
```

```
✓ built in 1.22s
EXIT_CODE=0
```

**Exit code: 0** — `tsc -b` không lỗi type; bundle `Timetable-C6Du3rUt.js` 85.50 kB (gzip 21.92 kB).

---

## 4. Xác nhận Zero-Data-Loss (DB sản xuất)

| Mốc | SHA-256 `backend/edumanager.db` |
|---|---|
| Trước khi chạy test | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau khi chạy test + build | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**=> Bất biến 100%.** Test chạy với `DATABASE_URL=sqlite:///./edumanager_pytest.db` và cwd = `backend/` (xem `backend/tests/conftest.py:7` — đường dẫn DB tương đối theo cwd, chạy từ repo root sẽ sinh file nổi ở gốc).

---

## 5. Cảnh báo cho Leader (ngoài phạm vi TASK-02, Builder KHÔNG xử lý)

### 5.1 Trong thư mục `frontend/src/features/timetable` có **11 file modified chưa commit**, không thuộc TASK-02
`git diff --stat -- frontend/src/features/timetable`:

| File | Dòng thay đổi |
|---|---|
| `components/TimeGridView.tsx` | +323 |
| `hooks/useLessonForm.ts` | +185 |
| `hooks/useTimetableData.ts` | +69 |
| `components/ScopeConfirmModal.tsx` | +80 |
| `components/LessonFormModal.tsx` | +68 |
| `components/MonthView.tsx` | +27 |
| `components/PropertyVisibilityPanel.tsx` | +8 |
| `DayView.tsx` / `WeekView.tsx` | +6 mỗi file |
| `components/LessonCard.tsx` | +4 |
| `components/BulkEditModal.tsx` | +2 |

**5 file TASK-02 sạch (diff = 0).** Nhưng `build` pass lần này compile **toàn bộ working tree** — bao gồm 673 dòng chưa commit nói trên, vốn **chưa** được Gate 3 soi ảnh trong phiên này.

### 5.2 File task có nhãn "Gate 4 đã ghép" nhưng 5 checkbox AC vẫn `- [ ]`
`docs/tasks/TASK-02-TIMETABLE-STUDENT-FILTER.md:37-52` — toàn bộ AC-1..AC-5 chưa tick trong khi bảng Gate ở dòng 79–83 đã ✅ hết. Đây là **lệch nhãn tài liệu**, không phải lệch code; thuộc quyền Leader/Planner sửa.

### 5.3 DB tồn dư ở gốc repo (lặp lại cảnh báo từ TASK-01)
`edumanager.db`, `edumanager_e2e.db`, `edumanager_pytest.db` ở repo root, tách biệt `backend/edumanager.db` sản xuất.

### 5.4 Chưa chạy hồi quy đầy đủ
Phiên này chỉ chạy 2 file test mà đề bài yêu cầu (16 test). **600+ regression suite chưa chạy lại** — Gate 3/Verifier nếu Leader yêu cầu.

---

## 6. Đề xuất bước tiếp theo

NONE
