# Báo Cáo Kiểm Tra & Đánh Giá Toàn Diện Dự Án EduManager (Xếp Hạng P0 / P1 / P2)

**Ngày kiểm toán:** 2026-12-01  
**Phạm vi:** Toàn bộ kho mã nguồn `d:\DuAn\edu-manager` (`master` tại commit `a4ad919` + working tree hiện tại)  
**Chế độ thực hiện:** Chỉ đọc (Read-only), Kiểm chứng trực tiếp từ mã nguồn/cấu hình/Git/kiểm thử cách ly (**Benchmark Integrity**), **Zero-Data-Loss** tuyệt đối đối với `backend/edumanager.db*` và dữ liệu người dùng.

---

## 1. Tóm Tắt Điều Hành (Executive Summary)

### 1.1 Kết luận tổng quát
EduManager là hệ thống quản lý trung tâm giáo dục gồm **FastAPI + SQLAlchemy/SQLite/PostgreSQL** (`backend/`), **React 19 + TypeScript + Vite + Tailwind CSS 4** (`frontend/`), **Electron desktop + PyInstaller** (`desktop/`, `scripts/windows/`), và **Pytest + Playwright E2E** (`backend/tests/`, `frontend/e2e/`).

Hệ thống đã có nhiều nền tảng kỹ thuật đáng ghi nhận:
- **Backend:** Bật `PRAGMA foreign_keys=ON`, `WAL`, `busy_timeout=5000`; kiểm tra guard DB sản xuất (`db_safety.py`); refresh token lưu hash SHA-256 + xoay vòng phát hiện tái sử dụng (`auth_sessions.py`); khóa tài khoản nguyên tử và rate limit Redis fail-closed; mã hóa Fernet cho TOTP/OAuth token; truy vấn ORM tham số hóa (không thấy SQL injection chuỗi thô).
- **Frontend:** `oxlint` đạt `0` cảnh báo/`0` lỗi trên `156` file; `tsc --noEmit` (kể cả `--strict`) đạt `0` lỗi; tách code theo route (`React.lazy`) kèm `AppErrorBoundary` khôi phục lỗi chunk; giữ JWT trong RAM (`memoryToken`) với single-flight refresh; các hook mới (`useStudentsData`, `useTimetableData`, `useLessonForm`, `Attendance` queue) có guard chống race condition.
- **Desktop:** Bật `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, single-instance lock, tách dữ liệu người dùng vào `%APPDATA%\EduManager\data`, bảo vệ secret bằng Windows DPAPI (`safeStorage`), và kiểm tra `api_contract_version`.
- **Kiểm thử cách ly:** `577` test backend trong `82` file an toàn chạy trên thư mục tạm OS đều PASS (`0` fail); `alembic heads` trả về 1 head tuyến tính duy nhất (`a9b8c7d6e5f4`).

Tuy nhiên, **dự án CHƯA sẵn sàng cho vận hành ổn định hoặc phát hành bản cài đặt chính thức** do **62 phát hiện đã kiểm chứng và khử trùng lặp**, gồm **15 P0**, **27 P1**, và **20 P2**:

| Mảng kiểm tra | P0 | P1 | P2 | Tổng |
|---|---:|---:|---:|---:|
| **(1) Backend API, DB & Bảo mật** | 4 | 9 | 8 | **21** |
| **(2) Frontend Kiến trúc, Hiệu năng & UI/UX** | 5 | 8 | 4 | **17** |
| **(3) Desktop Electron & Đóng gói** | 4 | 3 | 4 | **11** |
| **(4) Chất lượng Test & Trạng thái `git diff`** | 2 | 5 | 3 | **10** |
| **Liên mảng (Cross-Domain: Docker / OAuth / Nginx)** | 0 | 2 | 1 | **3** |
| **Tổng hợp sau khử trùng lặp** | **15** | **27** | **20** | **62** |

*(Ghi chú khử trùng lặp: Có 3 điểm chồng lấn giữa các mảng đã được gộp về 1 mã thống nhất gồm: `run_migrations()` import-time + thiếu cột Alembic → `P1-03`; `Outlook.tsx replaceState('/outlook')` + OAuth desktop → `P0-12`; `requirements.txt` unpinned + bloat desktop → `P2-14`. Ngoài ra phát hiện thêm 3 lỗi liên mảng mới: `P1-26`, `P1-27`, `P2-20`.)*

### 1.2 Tiêu chí phân hạng P0 / P1 / P2
- **P0 (Nghiêm trọng / Chặn phát hành & vận hành):** Gây sai lệch trực tiếp dữ liệu tài chính/học phí, lỗi HTTP 500 trên nghiệp vụ quản trị, nguy cơ hỏng/mất bảo vệ `edumanager.db`, lỗ hổng bảo mật khai thác được cục bộ/từ xa, gãy hoàn toàn luồng xác thực/giao diện lõi, hoặc tình trạng git working tree chưa kiểm soát làm mất khả năng phát hành/rollback an toàn.
- **P1 (Cao / Ưu tiên xử lý ngay sau P0):** Lỗi logic/RBAC/concurrency ở điều kiện biên hoặc đa người dùng, lệch schema khi nâng cấp, đứt gãy luồng Docker/OAuth/Electron, suy giảm hiệu năng rõ rệt khi dữ liệu tăng, hoặc khoảng trống kiểm thử nghiêm trọng gây tự tin giả.
- **P2 (Trung bình / Nợ kỹ thuật & chuẩn hóa):** Vấn đề N+1 trên quy mô vừa, ghi DB trong `GET`, thiếu `strict` TypeScript, khiếm khuyết A11y/UI nhỏ, tối ưu kích thước gói cài đặt, vệ sinh repo và cải thiện công cụ phát triển.

---

## 2. Xác Nhận Toàn Vẹn Dữ Liệu & Kết Quả Kiểm Tra Thực Tế

Trong suốt quá trình kiểm toán:
1. **Không sửa bất kỳ tệp mã nguồn hoặc cấu hình sẵn có nào:**
   - `git -C d:\DuAn\edu-manager status --porcelain -uall` giữ nguyên `338` mục (`M=162`, `D=77`, `??=99`), `0` file staged (`git diff --cached --stat` rỗng) trước và sau khi kiểm toán (chỉ tạo thêm duy nhất tệp báo cáo Markdown mới theo yêu cầu).
2. **Bảo vệ tuyệt đối `backend/edumanager.db*` (Zero-Data-Loss):**
   - Không mở kết nối SQLite, không chạy `qa_safe.py` hay Playwright E2E lên thư mục dự án.
   - Metadata hệ thống tệp trước và sau kiểm tra khớp tuyệt đối từng byte và timestamp UTC:
     - `backend/edumanager.db`: `1,798,144` bytes (`2026-12-01T16:56:18.3679639Z`)
     - `backend/edumanager.db-shm`: `32,768` bytes (`2026-12-01T04:13:00.9553415Z`)
     - `backend/edumanager.db-wal`: `4,210,672` bytes (`2026-12-01T16:56:20.4614601Z`)
3. **Kết quả chạy kiểm tra chỉ đọc & kiểm thử cách ly (không ghi vào repo):**
   - `frontend`: `npx oxlint` → `Found 0 warnings and 0 errors` trên `156` file (`exit 0`).
   - `frontend`: `npx tsc -p tsconfig.app.json --noEmit --incremental false` & `tsconfig.node.json` → `exit 0` (kể cả thử nghiệm `--strict --noEmit` cũng `exit 0`).
   - `desktop`: `node --check desktop/src/main.cjs` & `node --check desktop/src/preload.cjs` → `exit 0`.
   - `scripts/windows/Test-EduManager-Desktop.ps1` → `exit 0` (`"Desktop package validation passed."`).
   - `backend`: `python -m alembic heads` → `a9b8c7d6e5f4 (head)`.
   - `backend`: Chạy `pytest` cách ly hoàn toàn trong thư mục tạm OS (`TEST_DATABASE_URL`/`DATABASE_URL` trỏ về `%TEMP%`, `-p no:cacheprovider`, loại trừ `5` file tự ghi vào `backend/` hoặc tham chiếu `edumanager.db`) trên `82/87` file test → **`577 passed, 0 failed`** (`559` pass ở lượt chính + `18` pass ở lượt chạy riêng `--basetemp` cho `test_backup.py` và `test_production_mutation_guard.py`).

---

## 3. Đánh Giá Hiện Trạng Theo 4 Mảng

1. **Mảng 1 — Backend API, DB & Bảo mật:** Có nền tảng bảo mật và schema tốt (WAL, FK, refresh rotation, Fernet, atomic lockout, ORM parameterized), nhưng đang tồn tại lỗi nghiêm trọng về **tính chính xác tài chính** (`P0-01` nhân chéo bảng hóa đơn × học sinh, `P0-02` bỏ sót xóa hóa đơn khi reset điểm danh), **ràng buộc khóa ngoại gây HTTP 500** khi reset/xóa vĩnh viễn (`P0-03`), và **an toàn khôi phục SQLite trực tiếp** (`P0-04`). Ngoài ra có lỗ hổng thu hồi access token khi logout (`P1-01`), race condition thanh toán (`P1-02`), phân quyền báo cáo tuần mâu thuẫn (`P1-05`), và khóa cứng tài khoản tên viết hoa (`P1-06`).
2. **Mảng 2 — Frontend Kiến trúc, Hiệu năng & UI/UX:** Build/lint sạch và có nhiều hook refactored tốt, nhưng tồn tại **5 lỗi P0 chặn nghiệp vụ hàng ngày**: dropdown kỳ học phí khóa cứng `09/2026–12/2026` (`P0-05`), ẩn doanh thu tháng 5–9 trong Báo cáo (`P0-06`), race ref dùng chung hủy báo cáo trung tâm (`P0-07`), màn Điểm danh tự reload ghi đè state sau mỗi click (`P0-08`), và chọn tất cả/Shift+Click hóa đơn theo mảng chưa lọc gây nguy cơ xóa nhầm (`P0-09`). Mảng P1 nổi bật ở form Cài đặt giả (`P1-11`), vòng lặp vô hạn refresh 401 (`P1-10`), link phá `HashRouter` trên Electron (`P1-12`), lỗi múi giờ `.toISOString()` (`P1-13`), và Service Worker + Nginx cache 6 tháng giữ code cũ (`P1-14`).
3. **Mảng 3 — Desktop Electron & Đóng gói:** Dù vỏ Electron đã bật `sandbox` + `contextIsolation` + DPAPI, **4 lỗi P0 khiến bản đóng gói `win-unpacked` / NSIS không an toàn để phát hành**: tải `file://` gọi `http://127.0.0.1:17800` ở chế độ `ENVIRONMENT=production` làm cookie refresh `SameSite=Lax; Secure` bị chặn (`P0-10`), mở `CORS_ORIGINS` chứa `'null'` kèm `allow_credentials=True` (`P0-11`), thiếu `will-navigate` + kiểm tra `senderFrame` làm lộ `preload.cjs` khi mở Outlook OAuth (`P0-12`), và khóa cứng cổng `17800` kèm thiếu quản lý process tree/watchdog gây zombie `EduManagerBackend.exe` (`P0-13`). Ngoài ra `run_migrations()` thiếu cột Alembic (`P1-03`), bộ cài chưa ký số (`P1-18`), thiếu CSP (`P1-19`), và CI chưa build/smoke-test bản desktop (`P1-20`).
4. **Mảng 4 — Chất lượng Test & Trạng thái `git diff`:** Working tree đang ở trạng thái phân kỳ cực lớn (**338 mục chưa commit**, gồm 13 file migration Alembic untracked và 77 file bị xóa — `P0-15`), trong khi `docs/CURRENT_STATE.md` ghi sai cả `HEAD` lẫn phạm vi pass của `qa_safe.py`. Cơ chế bảo vệ DB sản xuất (`P0-14`) bị lọt khi chạy `unittest`, và `qa_db_guard.py` bỏ qua file `edumanager.db-wal` (đang nặng `4.2 MB`). Cổng kiểm thử `qa_safe.py all` chỉ chạy ~3.5% số test; có `29` test "E2E" thực chất không mở trình duyệt/không import mã nguồn (`P1-22`); không có unit test frontend hay test runtime Electron (`P1-23`).

---

## 4. Chi Tiết Các Phát Hiện Mức P0 (15 Phát Hiện — Nghiêm Trọng)

### [P0-01] Tích Đề-các (`TuitionInvoice × Student`) & Lộ Dữ Liệu Tài Chính tại `GET /reports/management-overview`
- **Mảng:** (1) Backend API, DB & Bảo mật *(Nguồn: BE P0-1)*
- **Lý do phân hạng P0:** Làm sai lệch bội số dữ liệu doanh thu/công nợ và làm rò rỉ toàn bộ hóa đơn học phí toàn trung tâm cho tài khoản `teacher`/`parent` có quyền `VIEW_FINANCIAL`.
- **Bằng chứng xác minh:**
  - `backend/app/routes/reports.py:359-365` (`get_management_overview`): khởi tạo `invoice_query = db.query(TuitionInvoice).filter(...)` rồi truyền thẳng vào `student_scope_filter(invoice_query, db, current_user).all()` mà **không `.join(Student, ...)`**.
  - `backend/app/services/access_scope.py:118-136` (`student_scope_filter`): thêm điều kiện `Student.id == ...` hoặc `Student.id.in_(...)` trực tiếp vào query, sinh ra SQL `FROM tuition_invoices, students` không có điều kiện nối.
  - Đối chiếu: `backend/app/routes/reports.py:82-91` (`get_finance_summary`) có `.join(Student, ...)`, còn `students.py:346` và `dashboard.py:35` cấm `teacher` xem hóa đơn học phí.
- **Tác động:** Nếu có `N` học sinh trong phạm vi hiển thị, mọi hóa đơn toàn trung tâm bị nhân bản `N` lần trong báo cáo tài chính và lộ ra ngoài phạm vi lớp.
- **Khuyến nghị khắc phục:** Join `Student` (`TuitionInvoice.student_id == Student.id`, `Student.deleted_at.is_(None)`) trước khi gọi `student_scope_filter`, hoặc đồng nhất với `dashboard.py:35` bằng cách chỉ trả phần `finance` cho `admin`/`accountant`.

### [P0-02] Nhánh Dọn Hóa Đơn Không Thể Chạm Tới Trong `sync_student_tuition_invoice`
- **Mảng:** (1) Backend API, DB & Bảo mật *(Nguồn: BE P0-2)*
- **Lý do phân hạng P0:** Gây sai lệch công nợ thực tế — học sinh vẫn bị treo hóa đơn nợ dù đã hủy/sửa điểm danh về vắng hoặc chưa điểm danh.
- **Bằng chứng xác minh:**
  - `backend/app/services/tuition_calculator.py:771-794` (`sync_student_tuition_invoice`):
    - Dòng `773-774`: `if calculated_amount <= 0: return None` nằm **trước** khối dọn dẹp tại dòng `782-793` (`if not should_have_invoice and invoice:`).
    - Với lớp `per_session` / `per_period`, khi `chargeable_count` giảm về `0`, `calculated_amount` luôn bằng `0.0`, khiến dòng `773` thoát sớm và nhánh soft-delete / clamp theo số tiền đã thu tại dòng `782-793` vĩnh viễn không chạy.
- **Khuyến nghị khắc phục:** Đưa kiểm tra `if calculated_amount <= 0:` xuống sau khối `if not should_have_invoice and invoice:` (chỉ bỏ qua khi chưa tồn tại hóa đơn).

### [P0-03] Lỗi Khóa Ngoại `IntegrityError` (HTTP 500) Khi Reset Học Phí & Xóa Vĩnh Viễn / Cưỡng Chế
- **Mảng:** (1) Backend API, DB & Bảo mật *(Nguồn: BE P0-3)*
- **Lý do phân hạng P0:** Nghiệp vụ quản trị hợp lệ (reset dữ liệu học phí, dọn thùng rác, cưỡng chế xóa học sinh/môn học) sập HTTP 500 khi có dữ liệu liên kết mới.
- **Bằng chứng xác minh:**
  - `backend/app/database.py:38` bật `PRAGMA foreign_keys=ON`.
  - `backend/app/models/tuition.py:49-50, 58, 67-68, 110`: `TuitionPaymentIntent`, `TuitionReminder`, `TuitionNoticeHistory` có FK không cascade tới `tuition_invoices`, `tuition_payments`, `students`. `backend/app/models/subject.py:7`: `SubjectGrade.subject_id` tham chiếu `subjects.id`.
  - `backend/app/routes/tuition_reset.py:118-121` chỉ xóa `TuitionPayment`, `TuitionInvoice`, `Attendance` — bỏ sót `TuitionPaymentIntent` và `TuitionReminder`.
  - `backend/app/utils/delete_policy.py:358-378` (force-delete `students`) bỏ sót `TuitionPaymentIntent`, `TuitionReminder`, `TuitionNoticeHistory`.
  - `backend/app/routes/trash.py:138-141, 236-237, 337-338, 816-817` (4 luồng xóa vĩnh viễn `subjects`) chỉ xóa `TeacherSubject`, bỏ sót `SubjectGrade`.
- **Khuyến nghị khắc phục:** Xóa các bảng con (`TuitionPaymentIntent`, `TuitionReminder`, `TuitionNoticeHistory`, `SubjectGrade`) theo đúng thứ tự phụ thuộc trước khi xóa bảng cha trong cả `tuition_reset.py`, `delete_policy.py`, và 4 luồng ở `trash.py`.

### [P0-04] Race Condition Khi Khôi Phục SQLite Trực Tiếp & Sao Lưu Tiền Khôi Phục Không Mã Hóa
- **Mảng:** (1) Backend API, DB & Bảo mật *(Nguồn: BE P0-4)*
- **Lý do phân hạng P0:** Tác động trực tiếp vào tệp SQLite đang chạy khi pool kết nối và tác vụ backup nền vẫn hoạt động, có nguy cơ khóa/lệch pool DB và làm lộ bản sao lưu không mã hóa.
- **Bằng chứng xác minh:**
  - `backend/app/services/backup.py:372`: gọi `create_sqlite_backup(database_url, backup_directory)` mà **bỏ qua** `encryption_key`, `encrypt_local=settings.LOCAL_BACKUP_ENCRYPTION`, và `offsite_directory`.
  - `backend/app/services/backup.py:384-392`: chạy `source.backup(target)` trước khi gọi `engine.dispose()` trong khối `finally:` (dòng `392`).
  - `backend/app/routes/data_transfer.py:255-263`: giữ nguyên request `db: Session` đang mở qua quá trình restore rồi dùng tiếp `db` để ghi audit log.
  - `backend/app/main.py:515-532` (`_scheduled_backup_loop`): chạy định kỳ không có khóa đồng bộ với `restore_sqlite_backup`.
- **Khuyến nghị khắc phục:** Truyền đủ tham số mã hóa/offsite cho bản pre-restore backup; dùng lock toàn cục chặn backup nền và request khác trong lúc restore; đóng session + gọi `engine.dispose()` **trước** khi mở `target` SQLite backup, sau đó mở session mới để ghi audit log.

### [P0-05] Dropdown Kỳ Học Phí Khóa Cứng 4 Tháng (`2026-09`..`2026-12`) Trong `Tuition.tsx`
- **Mảng:** (2) Frontend Kiến trúc, Hiệu năng & UI/UX *(Nguồn: FE P0-1)*
- **Lý do phân hạng P0:** Từ tháng 01/2027 (hoặc khi xem trước 09/2026), màn hình Học phí hỏng hoàn toàn bộ chọn kỳ.
- **Bằng chứng xác minh:**
  - `frontend/src/pages/Tuition.tsx:62`: khởi tạo `const [selectedPeriod, setSelectedPeriod] = useState(getCurrentPeriod);` theo tháng thực tế.
  - `frontend/src/pages/Tuition.tsx:916-925`: thẻ `<select>` chỉ render 4 `<option>` tĩnh `2026-09`, `2026-10`, `2026-11`, `2026-12`.
- **Khuyến nghị khắc phục:** Thay bằng `<MonthPicker>` hoặc sinh danh sách kỳ động quanh tháng hiện tại + các kỳ có dữ liệu từ API.

### [P0-06] `Reports.tsx` Khóa Cứng Ẩn Doanh Thu Tháng 5–9
- **Mảng:** (2) Frontend Kiến trúc, Hiệu năng & UI/UX *(Nguồn: FE P0-2)*
- **Lý do phân hạng P0:** Làm mất dữ liệu tài chính 5 tháng trong năm trên giao diện Báo cáo, gây mâu thuẫn số liệu với Dashboard.
- **Bằng chứng xác minh:**
  - `frontend/src/pages/Reports.tsx:27`: `const HIDDEN_REVENUE_MONTHS = new Set([5, 6, 7, 8, 9]);`
  - `frontend/src/pages/Reports.tsx:615-618`: lọc bỏ mọi mục có tháng thuộc `HIDDEN_REVENUE_MONTHS` khỏi `stats?.revenue_chart`.
  - Đối chiếu: `backend/app/routes/dashboard.py:201-223` trả về đủ 6 tháng gần nhất và `Dashboard.tsx` hiển thị đầy đủ.
- **Khuyến nghị khắc phục:** Xóa bỏ `HIDDEN_REVENUE_MONTHS` và bộ lọc loại trừ tại `Reports.tsx:27, 615-618`.

### [P0-07] `WeeklyReportPanel` Dùng Chung 1 Ref `requestGeneration` Tự Hủy Báo Cáo Trung Tâm
- **Mảng:** (2) Frontend Kiến trúc, Hiệu năng & UI/UX *(Nguồn: FE P0-3)*
- **Lý do phân hạng P0:** Phá hỏng tính năng Báo cáo tuần toàn trung tâm (TASK-03) ngay khi người dùng đã chọn 1 học sinh và đổi tuần.
- **Bằng chứng xác minh:**
  - `frontend/src/features/reports/WeeklyReportPanel.tsx:84`: khai báo duy nhất `const requestGeneration = useRef(0);`.
  - Hai `useEffect` độc lập — tải báo cáo trung tâm (`125-145`) và tải báo cáo học sinh (`148-173`) — cùng tăng `++requestGeneration.current` và kiểm tra `isCurrent()`. Khi `weekRange` thay đổi lúc có `selectedStudentId`, effect thứ hai làm sai lệch `isCurrent()` của effect thứ nhất khiến dữ liệu trung tâm bị vứt bỏ.
- **Khuyến nghị khắc phục:** Tách 2 `useRef` / `AbortController` riêng biệt cho báo cáo trung tâm và báo cáo từng học sinh.

### [P0-08] `Attendance.tsx` Đặt `lessons` Trong Dependency Của `useEffect` Gây Tự Reload & Ghi Đè Trạng Thái Mỗi Lần Điểm Danh
- **Mảng:** (2) Frontend Kiến trúc, Hiệu năng & UI/UX *(Nguồn: FE P0-4)*
- **Lý do phân hạng P0:** Phá trải nghiệm thao tác cốt lõi (điểm danh liên tiếp): mỗi click kích hoạt spinner toàn màn hình và có nguy cơ ghi đè trạng thái các học sinh đang bấm nhanh.
- **Bằng chứng xác minh:**
  - `frontend/src/pages/Attendance.tsx:313-317, 337-339`: cập nhật `setLessons(...)` sau khi lưu điểm danh hoặc metadata buổi học.
  - `frontend/src/pages/Attendance.tsx:366-440`: `useEffect` tải chi tiết buổi học có `lessons` trong dependency array (dòng `440`), lập tức chạy lại `setLoading(true)` (dòng `384`) và `setAttendanceMap(map)` (dòng `427`).
- **Khuyến nghị khắc phục:** Loại `lessons` khỏi dependency array tại dòng `440` (chỉ phụ thuộc `selectedLessonId` hoặc dữ liệu metadata cần thiết), cập nhật tối ưu cục bộ thay vì nạp lại toàn bộ danh sách chi tiết.

### [P0-09] Chọn Tất Cả / Shift+Click Hóa Đơn Trong `Tuition.tsx` Dùng `invoices` Chưa Lọc
- **Mảng:** (2) Frontend Kiến trúc, Hiệu năng & UI/UX *(Nguồn: FE P0-5)*
- **Lý do phân hạng P0:** Khi người dùng đang lọc theo lớp/trạng thái/từ khóa và bấm "Chọn tất cả" hoặc Shift+Click để xóa hàng loạt, hệ thống chọn cả những hóa đơn **đang bị ẩn** và thực hiện xóa tuần tự, gây mất dữ liệu ngoài ý muốn.
- **Bằng chứng xác minh:**
  - `frontend/src/pages/Tuition.tsx:1210-1214, 1274, 1280`: truyền mảng gốc `invoices` vào `isAllSelected(invoices)`, `isSomeSelected(invoices)`, `handleSelectAll(..., invoices)`, và `handleRowClick(inv.id, e, invoices)`, trong khi bảng hiển thị `filteredInvoices` (`1238`).
  - `frontend/src/pages/Tuition.tsx:554-571`: `handleBulkDeleteInvoices` lặp `for (const id of selectedIds)` và `return` sớm trong `catch` mà không refresh các hóa đơn đã xóa trước đó.
- **Khuyến nghị khắc phục:** Truyền `filteredInvoices` vào toàn bộ hàm chọn; tự động xóa bỏ selection khi bộ lọc thay đổi; chuyển xóa hàng loạt sang API batch hoặc luôn đồng bộ lại danh sách trong `finally`.

### [P0-10] Bản Desktop Electron (`file://` → `http://127.0.0.1:17800`) Bị Chặn Cookie Refresh `HttpOnly`
- **Mảng:** (3) Desktop Electron & Đóng gói *(Nguồn: EL P0-1)*
- **Lý do phân hạng P0:** Phá vỡ làm mới phiên đăng nhập tự động (sau 120 phút hết hạn JWT hoặc khi reload cửa sổ) và phá luôn cơ chế thu hồi `RefreshSession` khi đăng xuất trong bản Electron đóng gói.
- **Bằng chứng xác minh:**
  - `desktop/src/main.cjs:94`: đặt `ENVIRONMENT: 'production'`, không đặt `AUTH_COOKIE_SECURE` hay `AUTH_COOKIE_SAMESITE`.
  - `backend/app/routes/auth.py:33-55`: mặc định `secure=True`, `samesite="lax"` khi `ENVIRONMENT=production`.
  - `desktop/src/main.cjs:298`: tải UI bằng `mainWindow.loadFile(frontendPath)` (`file://`), trong khi `desktop/package.json:13` ép `VITE_API_BASE_URL='http://127.0.0.1:17800'` (đã xác nhận có trong bundle `desktop/release/win-unpacked/resources/frontend/assets/index-CvINQgNU.js`).
  - `frontend/src/api/client.ts:37, 72, 86-107`: Access Token chỉ nằm trên RAM; `POST /auth/refresh` và `POST /auth/logout` phụ thuộc cookie `edumanager_refresh` vốn bị Chromium chặn trên request cross-scheme `file://` → `http://` với `SameSite=Lax; Secure`.
- **Khuyến nghị khắc phục:** Phục vụ frontend desktop qua cùng origin loopback `http://127.0.0.1:<port>` (từ backend hoặc local HTTP server trong Electron kèm token phiên ngẫu nhiên mỗi lần khởi chạy) để cùng scheme `http://127.0.0.1` với API và dùng `AUTH_COOKIE_SECURE=false`.

### [P0-11] `CORS_ORIGINS` Cho Phép `'null'` Kèm `allow_credentials=True` Trên Desktop
- **Mảng:** (3) Desktop Electron & Đóng gói *(Nguồn: EL P0-2)*
- **Lý do phân hạng P0:** Lỗ hổng bảo mật cục bộ nghiêm trọng: bất kỳ trang web độc hại nào người dùng mở trên Chrome/Edge đều có thể tạo `<iframe sandbox="allow-scripts" srcdoc="...">` (gửi header `Origin: null`) để gọi API xác thực tới `http://127.0.0.1:17800`.
- **Bằng chứng xác minh:**
  - `desktop/src/main.cjs:103`: `CORS_ORIGINS: 'http://localhost,http://127.0.0.1,http://localhost:5173,http://127.0.0.1:5173,null'`.
  - `backend/app/main.py:191-197`: `CORSMiddleware(..., allow_origins=cors_origins, allow_credentials=True)`.
- **Khuyến nghị khắc phục:** Loại bỏ hoàn toàn `'null'` khỏi `CORS_ORIGINS` sau khi khắc phục `P0-10` (chuyển sang same-origin loopback + xác thực header bí mật mỗi phiên chạy desktop).

### [P0-12] Thiếu `will-navigate` & Kiểm Tra `senderFrame` Làm Lộ `preload.cjs` Ra Ngoài (Đồng Thời Gãy Outlook OAuth)
- **Mảng:** (3) Desktop Electron & Đóng gói + (2) Frontend *(Nguồn: EL P0-3 + FE P1-4 phần `replaceState`)*
- **Lý do phân hạng P0:** Phá vỡ ranh giới cách ly Electron: trang web ngoài (như trang đăng nhập Microsoft hoặc link ngoài) điều hướng bên trong `mainWindow` vẫn truy cập được `window.eduManagerDesktop` (`getBootstrapToken`, IPC updater).
- **Bằng chứng xác minh:**
  - `desktop/src/main.cjs:270-301`: có `setWindowOpenHandler` (`286-289`) nhưng **không có** `will-navigate`; các `ipcMain.handle` (`334-406`) **không kiểm tra** `event.senderFrame?.url`.
  - `desktop/src/preload.cjs:3-10`: phơi bày `getBootstrapToken`, `checkForUpdates`, `downloadUpdate`, `getUpdateStatus`, `installUpdate`.
  - `frontend/src/pages/Outlook.tsx:362, 365, 383`: gán `window.location.href = res.authorization_url` và gọi `window.history.replaceState({}, '', '/outlook')` (làm hỏng `HashRouter` / `file://`); `backend/app/routes/outlook.py:195, 272` redirect về `settings.FRONTEND_URL` (`http://localhost:5173`).
- **Khuyến nghị khắc phục:** Chặn mọi `will-navigate` rời origin nội bộ trong `main.cjs`; xác thực `event.senderFrame` trong mọi `ipcMain.handle`; chuyển Outlook OAuth desktop sang trình duyệt hệ thống (`shell.openExternal`) hoặc cửa sổ `BrowserWindow` riêng không gắn `preload`, dùng React Router `navigate('/outlook', { replace: true })`.

### [P0-13] Khóa Cứng Cổng `17800`, Thiếu Bắt `exit`, Không Diệt Cây Tiến Trình Windows (`/T /F`) & Không Watchdog
- **Mảng:** (3) Desktop Electron & Đóng gói *(Nguồn: EL P0-4)*
- **Lý do phân hạng P0:** Dẫn tới tiến trình ma `EduManagerBackend.exe` giữ khóa SQLite WAL, nối nhầm vào backend cũ/user khác nếu cổng `17800` đã bị chiếm, treo im lặng 45 giây khi backend sập sớm, và lỗi khóa tệp khi `quitAndInstall()`.
- **Bằng chứng xác minh:**
  - `desktop/src/main.cjs:14-15` và `desktop/package.json:13`: khóa cứng cổng `17800` vào cả Electron và bundle Frontend.
  - `desktop/src/main.cjs:131-140`: `spawn(..., { stdio: ['ignore', 'pipe', 'pipe'] })` thiếu listener `'exit'`/`'close'`.
  - `desktop/src/main.cjs:142-174`: `waitForBackend(45000)` chỉ poll `/health/ready` không kiểm tra danh tính `instance_id` của tiến trình vừa spawn.
  - `desktop/src/main.cjs:404, 423-436`: `showStartupError()` không tắt `backendProcess`; `before-quit` gọi `backendProcess.kill()` (không diệt cây tiến trình `/T /F` trên Windows) và `autoUpdater.quitAndInstall()` không chờ backend thoát hẳn.
  - `backend/desktop_entry.py:10-16`: chạy `uvicorn.run` không có watchdog theo dõi tiến trình cha.
- **Khuyến nghị khắc phục:** Dùng cổng động (`port = 0`) + truyền `apiBaseUrl` và `instance_id` qua IPC/preload; gắn `exit` listener để báo lỗi tức thì; tắt backend bằng `taskkill /PID <pid> /T /F` và đợi thoát hoàn toàn trước `quitAndInstall`; bổ sung watchdog `stdin` EOF hoặc `EDUMANAGER_PARENT_PID` trong `desktop_entry.py`.

### [P0-14] Lỗ Hổng Cô Lập DB Sản Xuất (`unittest`), Điểm Mù WAL Trong `qa_db_guard.py` & Test Ghi Vào Repo
- **Mảng:** (4) Chất lượng Test & Trạng thái `git diff` *(Nguồn: TG P0-2)*
- **Lý do phân hạng P0:** Vi phạm trực tiếp nguyên tắc Zero-Data-Loss: chạy `unittest` hoặc 1 số script test có thể chạm vào `backend/edumanager.db` (`1.8 MB` + `4.2 MB` WAL) mà `qa_db_guard.py` không phát hiện được biến động trên file `-wal`.
- **Bằng chứng xác minh:**
  - `backend/app/database.py:12, 20`: guard chỉ kích hoạt khi `"pytest" in sys.modules or os.getenv("QA_RUN_ID")`. Trong khi `backend/scripts/test_postgres.ps1:16` chạy `python -m unittest discover tests` và `backend/app/config.py:7` mặc định `sqlite:///./edumanager.db`.
  - `scripts/qa_db_guard.py:8, 11-46`: chỉ băm SHA-256 file `backend/edumanager.db` (bỏ qua `edumanager.db-wal` đang chứa `4,210,672` bytes và `-shm`) và chỉ đếm 5 bảng.
  - 4 file test ghi DB/thư mục trực tiếp trong `backend/`: `test_backup_restore.py:12-31,65,69,104`, `test_reporting_indexes.py:23-27`, `test_production_hardening.py:78,89`, `test_system_diagnostics.py:19-28`.
- **Khuyến nghị khắc phục:** Chuyển cơ chế `database.py` sang **fail-closed** (mặc định từ chối kết nối tới `edumanager.db` trừ khi có cờ tường minh `EDUMANAGER_ALLOW_PROD_DB=1` từ launcher chính thức); cập nhật `qa_db_guard.py` băm cả `-wal`/`-shm`; sửa 4 file test dùng `tmp_path`.

### [P0-15] **[Quản trị / Sẵn sàng phát hành P0]** Phân Kỳ Working Tree Chưa Commit (`338` Mục, Gồm `13` Migration Alembic) & Tài Liệu `CURRENT_STATE.md` Lỗi Thời
- **Mảng:** (4) Chất lượng Test & Trạng thái `git diff` *(Nguồn: TG P0-1 — được phân loại rõ là P0 Quản trị/Phát hành)*
- **Lý do phân hạng P0:** Không thể thực hiện audit phát hành, review PR, tái lập build CI hoặc rollback an toàn khi hàng trăm thay đổi lõi (bao gồm 13 file migration DB và các dịch vụ auth/RBAC/backup mới) đang nằm untracked/uncommitted trên máy cục bộ.
- **Bằng chứng xác minh:**
  - `git status --porcelain -uall`: `338` dòng (`M=162`, `D=77`, `??=99`), `0` staged; `git diff --stat`: `239 files changed, 7617 insertions(+), 6176 deletions(-)`.
  - `13` migration Alembic trong `backend/alembic/versions/` và các module `desktop_entry.py`, `auth_sessions.py`, `backup.py`, `permissions.py`, `ParentPortal.tsx`, `TeacherPortal.tsx` đều đang untracked (`??`); `77` file bị xóa gồm `21` file `temp*/patch_*`, `46` ảnh `shots/`, `7` script `work/`, và `3` file Playwright E2E spec.
  - `docs/CURRENT_STATE.md` ghi `HEAD | 63eca95` và `"577/577"` trong khi `HEAD` thực tế là `a4ad919` (`10` commit phía trước) và `qa_safe.py` không chạy đủ suite.
- **Khuyến nghị khắc phục:** Đóng gói và commit theo từng nhóm logic rõ ràng (1: Alembic + Models; 2: Auth/RBAC/Security; 3: Backup/DataTransfer/System; 4: Frontend Portals + Fixes; 5: Cleanup `temp*`/`shots`/`work`), chuẩn hóa `.gitattributes`, cập nhật lại `docs/CURRENT_STATE.md`.

---

## 5. Chi Tiết Các Phát Hiện Mức P1 (27 Phát Hiện — Cao)

### Nhóm Backend API, DB & Bảo mật (P1-01 .. P1-09)
1. **[P1-01] JWT Access Token vẫn hợp lệ 2–8 giờ sau `POST /auth/logout`:** `backend/app/routes/auth.py:182-186` chỉ thu hồi cookie refresh trong DB; `backend/app/middleware/auth.py:63-70` chỉ kiểm tra `password_changed_at`, không gắn Access Token với `session_family_id`/`jti` bị thu hồi (`ACCESS_TOKEN_EXPIRE_MINUTES=120` trong `config.py:10`, `480` trong `.env.docker.example:23`). → *Khắc phục:* Gắn `sid`/`jti` kiểm tra theo `RefreshSession` hoặc rút ngắn TTL access token.
2. **[P1-02] Race condition thanh toán trùng / vượt hạn mức & tính tiền VND bằng `float`:** `backend/app/routes/tuition_payments.py:245-298, 300-353`, `tuition_billing.py:592-700`, `tuition_shared.py:634` không khóa dòng (`with_for_update()` trên Postgres / `BEGIN IMMEDIATE` trên SQLite / atomic `UPDATE ... WHERE status='pending'`), cho phép 2 request song song thanh toán đúp; dùng `float` thay `Decimal` và kẹp `remaining = max(0.0, ...)` che giấu việc thu thừa.
3. **[P1-03] *(Gộp BE P1-3 + EL P1-1)* `run_migrations()` chạy ngay lúc import `main.py`, nuốt lỗi và thiếu nhiều cột Alembic khi nâng cấp Desktop:** `backend/app/main.py:234-419` chạy `create_all`, `repair_duplicate_tuition_invoices(db)`, và `ALTER TABLE` ngay tại module level (dòng `419`), nuốt exception ở non-prod (`244-247, 400-403`), đồng thời thiếu `lessons.lesson_series_id`, `lessons.teacher_pay_rate`, `lessons.recurrence_end_*`, `teachers.hourly_rate`, và cột `audit_logs` từ các file Alembic (`09bc7d0c67d6`, `2fc037e12a4f`, `ab57dfe9cfac`, `dcf17f7606b8`, `11fcafea64ac`). Vì bản Electron không đóng gói Alembic, nâng cấp DB cũ tại chỗ sẽ crash `no such column`.
4. **[P1-04] `POST /data-transfer/import` làm lệch sequence PostgreSQL & thiếu bảng học phí mới:** `backend/app/routes/data_transfer.py:393` chèn `id` tường minh qua `TRANSFER_TABLE_ORDER` (`47-64`) nhưng không chạy `setval(pg_get_serial_sequence(...))`, gây lỗi trùng PK ở các lần `POST` sau trên Postgres; đồng thời bỏ sót `tuition_payment_intents`, `tuition_reminders`, `tuition_message_templates`, `tuition_notice_history` khỏi cả `TRANSFER_TABLE_ORDER` lẫn `EXCLUDED_TABLES`.
5. **[P1-05] *(Gộp BE P1-5 + `dashboard.py:643, 896`)* Mâu thuẫn RBAC & phạm vi truy cập trên Báo cáo tuần, Quét xung đột, Tài chính & Nhắc nhở phụ huynh:**
   - `main.py:210, 231` gắn `financial_deps` (`VIEW_FINANCIAL` + `admin/accountant/teacher`) cho `reports.router`, trong khi `reports.py:668-670, 787-792` đòi thêm `VIEW_ACADEMIC`. Theo `services/permissions.py:30-36`, mặc định `staff` thiếu `VIEW_FINANCIAL`, `accountant` thiếu `VIEW_ACADEMIC`, `teacher` thiếu `VIEW_FINANCIAL` → **tất cả các vai trò này đều bị 403 trên Báo cáo tuần**, chỉ `admin` vào được.
   - `reports.py:82-91` (`/reports/finance-summary`) cho phép `teacher` có `VIEW_FINANCIAL` xem tổng hợp học phí học sinh (trái với `students.py:346`).
   - `lessons_read.py:223-317` (`/lessons/conflicts`) thiếu `teacher_lesson_filter` và chặn `accountant`, lộ xung đột lịch toàn trung tâm.
   - `students.py:340-350` (`/students/{id}/invoices`) chưa kiểm tra phạm vi `current_user.student_id` cho `parent`.
   - `dashboard.py:643, 896` chỉ loại `accountant`, không loại `parent`, nên vẫn gửi thông báo `"Chưa điểm danh"` tới tài khoản phụ huynh.
6. **[P1-06] Lệch phân biệt chữ hoa/thường ở `username` gây khóa đăng nhập vĩnh viễn:** `auth.py:97, 112` ép `.lower()` khi đăng nhập, nhưng `schemas/user.py:36-39`, `auth.py:299, 317` (`register`), và `users.py:132, 147` (`create_user`) lưu nguyên chữ hoa. Tài khoản tạo với chữ hoa không bao giờ đăng nhập lại được.
7. **[P1-07] `reveal_secret` trả về chuỗi `"enc:v1:..."` khi giải mã lỗi làm sập HTTP 500 lúc đăng nhập/tắt 2FA:** `backend/app/services/secret_storage.py:22-30` bắt `ValueError` rồi trả nguyên `value` vào `base64.b32decode` (`totp.py:18-20`), gây crash 500 ngay cả khi người dùng dùng mã khôi phục (`auth.py:123-124` chạy trước `consume_recovery_code` dòng `127`).
8. **[P1-08] `PATCH /lessons/bulk` ghi đè sai `end_time` giữa các buổi khác độ dài & bỏ qua khóa bảo vệ:** `backend/app/routes/lessons_write.py:891-967` nhận `dict` thô và trong vòng lặp `for t in targets:` (`939-948`) gán `normalized_changes["end_time"] = e_time`, khiến việc chỉ đổi `start_time` làm toàn bộ các buổi nhận `end_time` của buổi cuối cùng; đồng thời không kiểm tra `_is_lesson_protected`.
9. **[P1-09] Middleware giới hạn kích thước request chỉ đọc header `Content-Length`:** `backend/app/main.py:152-165` bị vượt qua dễ dàng bằng `Transfer-Encoding: chunked` đối với các endpoint JSON lớn (như `POST /import/students` tối đa 10.000 dict).

### Nhóm Frontend Kiến trúc, Hiệu năng & UI/UX (P1-10 .. P1-17)
10. **[P1-10] `api/client.ts` đệ quy vô hạn khi refresh 401 & bỏ rơi `options.params`:** `frontend/src/api/client.ts:199` bỏ qua `params: _params` âm thầm không nối query string; dòng `223-226` gọi lại `request<T>(endpoint, options)` không có cờ `_retried`, gây vòng lặp vô hạn nếu `refreshAccessToken()` trả `true` nhưng API vẫn trả `401`.
11. **[P1-11] Form Cài đặt trung tâm giả (chỉ toast) & placeholder `[Số tài khoản trung tâm]` trong tin nhắn học phí:** `frontend/src/pages/Settings.tsx:19-22, 85-88` chỉ hiển thị toast trên state RAM; `tuitionUtils.ts:144` dùng `DEFAULT_TRANSFER_INFO` chứa `[Số tài khoản trung tâm]`, và `Tuition.tsx:265, 275, 292` gọi `renderTuitionTemplate` không truyền `thong_tin_chuyen_khoan`.
12. **[P1-12] Thẻ `<a href="/attendance?...">` phá `HashRouter` trên Electron & thiếu trạng thái `cancelled`:** `frontend/src/features/timetable/components/TimetableListView.tsx:358-363` dùng `<a href>` cứng thay vì `<Link>`; dòng `334-340` và `LessonCard.tsx:51-58` chỉ kiểm tra `status === 'completed'` nên buổi `cancelled` bị hiển thị nhầm thành `'Dự kiến'`.
13. **[P1-13] Lệch ngày do gọi `.toISOString()` tại múi giờ UTC+7:** `frontend/src/pages/Payroll.tsx:13-23`, `Outlook.tsx:315-320`, `useStudentForm.ts:43,62,140,261`, `useClassForm.ts:55,130,171` dùng `.toISOString().split('T')[0]`, làm lùi về ngày/tháng trước khi chạy vào 00:00–06:59 giờ Việt Nam; `weeklyReportUtils.ts:64-65` parse `new Date(dateInput)` trực tiếp.
14. **[P1-14] Service Worker `cache-first` kết hợp Nginx cache `.js` 6 tháng (gồm cả `/sw.js`):** `frontend/nginx.conf:28-32` đặt `expires 6M` cho mọi `*.js` (bao gồm `/sw.js`), còn `frontend/public/sw.js:38-44` phục vụ cache-first cho mọi GET cùng origin ngoài localhost, kẹt người dùng ở bản frontend cũ sau mỗi lần deploy.
15. **[P1-15] Tải thừa và tính toán render tốn kém:** `Tuition.tsx:243` gọi lại 4 API trên mỗi phím gõ tìm kiếm (không debounce); `GlobalQuickCreate.tsx:37-39` mount cả 3 hook dữ liệu (`11` API request) dù mở modal nào; `TimeGridView.tsx:144` tạo `new Map(...)` bên trong từng thẻ sự kiện; `useTimetableFilters.ts` lồng `.find()`/`.filter()` độ phức tạp O(N·M).
16. **[P1-16] Cắt ngầm dữ liệu bằng `limit: 100..1000` cố định ở client & không ảo hóa bảng:** `Tuition.tsx:200` (`classes.list({ limit: 100 })`), `Tuition.tsx:205`, `useStudentsData.ts:25-27`, `useTimetableData.ts:72-75` (`limit: 1000`), `useLessonForm.ts:233-234` (`limit: 200`), `WeeklyReportPanel.tsx:115` (`limit: 1000`) sẽ âm thầm bỏ sót bản ghi khi trung tâm vượt ngưỡng.
17. **[P1-17] *(Đã hiệu chỉnh)* `PostClassReminder` hiển thị cho `parent` trên `Dashboard.tsx:217` & lệch bảng quyền `permissions.ts`:** `Dashboard.tsx:217` render `<PostClassReminder />` cho cả `parent` (kết hợp `dashboard.py:643, 896` phát thông báo điểm danh cho phụ huynh, dù `access_scope.py:93-105` ngăn lộ lớp khác); `frontend/src/utils/permissions.ts:23-37` thiếu `VIEW_USERS`, `VIEW_OUTLOOK`, `VIEW_TRASH` ở `admin` (mức độ phụ vì UI hiện kiểm tra `MANAGE_*`).

### Nhóm Desktop Electron & Đóng gói (P1-18 .. P1-20)
18. **[P1-18] Bộ cài NSIS chưa ký số, `app-update.yml` trỏ `updates.example.com`, & đọc `userData/update-config.json` không xác thực:** `desktop/package.json:46-71` không cấu hình chữ ký số Authenticode; `desktop/release/win-unpacked/resources/app-update.yml:1-3` chứa URL giả `updates.example.com`; `Verify-EduManager-Release.ps1:36-39` chỉ cảnh báo (`Write-Warning`) khi thiếu chữ ký; `main.cjs:176-188` tin cậy file cấu hình updater trong thư mục `userData` mà người dùng ghi được.
19. **[P1-19] Thiếu Content-Security-Policy (CSP) cho renderer `file://`:** `frontend/index.html:1-49` có inline `<script>` và không có thẻ `<meta>` CSP; `desktop/src/main.cjs:270-301` không chèn header CSP qua `webRequest.onHeadersReceived`; `backend/app/main.py:143-147` chỉ gắn CSP cho API JSON và còn hardcode cổng `8000` thay vì `17800`.
20. **[P1-20] Pipeline CI thiếu build đóng gói Desktop, kiểm chứng checksum & smoke test runtime Electron:** `.gitlab-ci.yml:1-3, 57-64` khai báo stage `package` trống rỗng và chỉ chạy `node --check`; `Test-EduManager-Desktop.ps1:35-47` chỉ `Write-Warning` nếu thiếu exe và không khởi chạy thử; `desktop/package.json:15-17` không gắn `release:metadata` + `verify:release` và thư mục `desktop/release/` hiện thiếu file `.sha256`.

### Nhóm Chất lượng Test & Trạng thái `git diff` (P1-21 .. P1-25)
21. **[P1-21] `qa_safe.py all` chỉ chạy ~3.4% test backend (`3/87`) & ~3.7% E2E (`1/27`) + dùng `wmic` lỗi thời:** `qa_safe.py:64, 77, 81, 92` bỏ sót toàn bộ 84 file test backend (học phí ngày 20, RBAC, báo cáo tuần, bảo mật, backup) và 26 E2E spec, đồng thời gọi `wmic` vốn đã bị gỡ trên Windows 11 mới.
22. **[P1-22] `29` test "E2E" giả tạo (không mở browser/không gọi code app) & assertion `[400, 422, 200]`:** `frontend/e2e/lesson-room-inheritance-p8-40.spec.ts` (10 test) và `lesson-scheduling-form-p8-39.spec.ts` (19/20 test) chỉ chạy hàm mock định nghĩa ngay trong file spec; `schedule-sort.spec.ts` (8 test) là unit test đặt nhầm vào `e2e/`; `backend/tests/test_qa_suite.py:360` chấp nhận cả status `200` cho giờ học không hợp lệ.
23. **[P1-23] Không có Unit/Component test Frontend & không có Runtime test Electron:** `frontend/src/` có `0` file test (chưa cài Vitest/Testing Library) và `desktop/` không có bài test tự động nào ngoài `node --check`.
24. **[P1-24] Playwright E2E bỏ qua Alembic (`DEMO_MODE=true`) & `global-setup.ts` không được nối vào config:** `frontend/playwright.config.ts:8-9, 27-65` và `frontend/package.json:11` không chạy `globalSetup` và không chạy `alembic upgrade head`, nên không kiểm thử được 13 migration mới.
25. **[P1-25] Dùng chung state toàn cục & dọn fixture không triệt để giữa các test backend:** `backend/tests/conftest.py:58-90` không `autouse=True`, bỏ sót bảng `users`, `refresh_sessions`, `two_factor_recovery_codes`, `microsoft_tokens`, `outlook_oauth_states`, và không hoàn nguyên thay đổi trên `teachers.id=1` (`test_search_scope.py:48`) / `students.id=1` (`test_zalo_tuition_notifications.py:19-22`); hơn 12 suite `unittest.TestCase` bỏ qua `conftest.py` và `test_outlook_oauth_state.py:35-36` sửa `settings` toàn cục không hoàn trả.

### Nhóm Phát hiện Liên mảng Mới (Cross-Domain P1-26 .. P1-27)
26. **[P1-26] *(Liên mảng mới)* Bế tắc khởi tạo Admin trên Docker Compose Production & Crash Startup với `.env.docker.example`:** `docker-compose.yml:49-50` đặt `ENVIRONMENT=production`, `DEMO_MODE=false` nhưng **không truyền `BOOTSTRAP_TOKEN`**, trong khi `backend/app/routes/auth.py:266-273` bắt buộc header `X-EduManager-Bootstrap-Token` khi `total_users == 0` ở production, còn `frontend/src/pages/Login.tsx:59` chỉ đọc token này từ Electron (`window.eduManagerDesktop`) và không có ô nhập trên web! Đồng thời `.env.docker.example:29, 34` để `DEMO_MODE=true` gây crash ngay lúc khởi động ở production (`backend/app/main.py:30-31`) và thiếu `X-EduManager-Bootstrap-Token` trong `CORS_ALLOW_HEADERS`.
27. **[P1-27] *(Liên mảng mới)* Sai lệch URL Callback Outlook OAuth giữa `config.py`, `docker-compose.yml`, `nginx.conf` và `outlook.py`:** `backend/app/routes/outlook.py:50` + `main.py:229` mount `public_router` tại `/outlook/connect/callback` (không có tiền tố `/api`); `frontend/nginx.conf:15-16` cắt bỏ `/api/` khi proxy cổng `80`. Thế nhưng `backend/app/config.py:67`, `docker-compose.yml:63`, và `.env.docker.example:56` đều cấu hình `MICROSOFT_REDIRECT_URI=http://localhost:8000/api/outlook/connect/callback` (trỏ thẳng cổng `8000` kèm `/api` → **404 Not Found**), và `docker-compose.yml` không đặt `FRONTEND_URL` (mặc định `http://localhost:5173` thay vì `http://localhost`).

---

## 6. Chi Tiết Các Phát Hiện Mức P2 (20 Phát Hiện — Trung Bình)

| Mã | Nguồn | Mô tả ngắn & Bằng chứng xác minh trực tiếp | Khuyến nghị khắc phục |
|---|---|---|---|
| **P2-01** | BE P2-1 | **N+1 queries & tải toàn bộ bảng không phân trang:** `classes.py:106-108` (`4` query/lớp), `tuition_billing.py:460-590`, `tuition_reminders_routes.py:202-277`, `lessons_read.py:168-220`, `reports.py:646-664, 756`, `dashboard.py:143-224, 655-662, 897-907`, `trash.py:63-77`. | Batch preload bằng `IN (...)`, gộp 7 query biểu đồ doanh thu thành 1 `GROUP BY`, phân trang `/tuition/*` và `/trash/`. |
| **P2-02** | BE P2-2 | **Endpoint `GET` thực hiện `db.commit()` gây tranh chấp khóa SQLite:** `tuition_billing.py:468-469, 804-807, 831-832`, `tuition_reminders_routes.py:207-230`, `tuition_payments.py:129-130, 149-150, 240-241`, `tuition_messaging.py:25-27`. | Tách đồng bộ/seed/expire khỏi `GET` sang endpoint ghi hoặc startup/lazy read-only projection. |
| **P2-03** | BE P2-3 | **Giải mã toàn bộ backup `.enc` ra OS temp khi xem danh sách/diagnostics:** `backup.py:151-207, 235-250`, `system.py:59, 94, 124`. | Chỉ kiểm tra metadata/checksum khi liệt kê; giải mã + `PRAGMA integrity_check` khi chạy verify/restore trong thư mục riêng. |
| **P2-04** | BE P2-4 | **Thiếu validate FK quan hệ, xóa cứng lịch sử ghi danh & gán nhầm lớp đầu tiên khi import:** `students.py:139-143, 169-173, 209-213` (xóa cứng `StudentClass`), `teachers.py:72-76, 95-100`, `subjects.py` (thiếu audit log), `imports.py:110, 331-340, 529-536` (gán vào `first_cls` nếu thiếu tên lớp; `time(h,m)` không kiểm tra miền). | Validate ID tồn tại/active, soft-deactivate `StudentClass`, bắt buộc `class_id`/`class_name` và check `start_time < end_time` khi import. |
| **P2-05** | BE P2-5 | **Lệch múi giờ giữa `utc_now()` và `date.today()`/`datetime.now()`:** `utils/time.py:10-12` dùng UTC trong khi `attendance.py:55`, `dashboard.py:130,420,651`, `reports.py:92,275,494`, `teachers.py:139`, `tuition_calculator.py:546,927` dùng giờ hệ điều hành. | Dùng helper `vn_today()`/`vn_now()` (`ZoneInfo("Asia/Ho_Chi_Minh")`) thống nhất cho ngày nghiệp vụ. |
| **P2-06** | BE P2-6 | **Đồng bộ Outlook chạy `httpx.post` đồng bộ trong `async` & chưa escape HTML:** `outlook_graph.py:65-74` (nội suy thẳng vào HTML), `outlook_token.py:186` + `routes/outlook.py:575-579` (`asyncio.gather` gọi đồng bộ gây block event loop & race token). | `html.escape()` mọi trường; khóa refresh token theo user và giới hạn `Semaphore(5)` dùng `AsyncClient`. |
| **P2-07** | BE P2-7 | **Rò rỉ `user_id_var` ContextVar, import thừa `passlib`, thiếu `pypdf`:** `middleware/logging.py:20-79` không reset `user_id_var` trong `finally`; `middleware/auth.py:6` import thừa; `imports.py:148` import `pypdf` nhưng `requirements.txt` không khai báo. | Reset `user_id_var` bằng token; dọn import; bổ sung hoặc loại bỏ dependency `pypdf`. |
| **P2-08** | BE P2-8 | **Khôi phục kỳ học phí & tạo hóa đơn hàng loạt thiếu kiểm tra xung đột:** `tuition_billing.py:140-200` không kiểm tra hóa đơn active trùng `(student_id, class_id, period)` hoặc buổi/học sinh đã xóa; dòng `367-376` hủy toàn bộ batch nếu 1 lớp thiếu `default_fee`. | Kiểm tra xung đột/trạng thái cha trước khi restore; hỗ trợ báo cáo bỏ qua từng phần khi bulk-create. |
| **P2-09** | FE P2-1 | **Tắt `strict`, `noUnusedLocals`, `noUnusedParameters` & `433` dòng dùng `any`:** `tsconfig.app.json:19-22` tắt strict dù `tsc --strict` hiện pass `0` lỗi; `56` file có `433` dòng `any` (tập trung ở `api/client.ts` và các trang). | Bật `"strict": true` trong `tsconfig.app.json` và thay dần `any` tại `api/client.ts` trước. |
| **P2-10** | FE P2-2 | **Ghi đè font `!important` toàn cục, class `py-0.2` sai cú pháp & `App.css` thừa:** `index.css:288-307` ép `.text-xs`/`.text-sm`/`.text-base` tăng cỡ chữ bằng `!important`; `ClassListView.tsx:38`, `StudentListView.tsx:40`, `LessonCard.tsx:46,51,72` dùng `py-0.2`; `src/App.css` không dùng. | Bỏ `!important` khỏi typography; sửa `py-0.5`; xóa `src/App.css`. |
| **P2-11** | FE P2-3 | **Thiếu chuẩn A11y cho modal/card & vẫn dùng `window.confirm`:** `ConfirmModal.tsx`, `TrashModals.tsx`, `StudentFormModal.tsx`, `LessonFormModal.tsx`, `TuitionModals.tsx` thiếu `role="dialog"`, `aria-modal`, `Escape`, focus trap; `ClassBoardView.tsx:36`/`StudentBoardView.tsx:35` dùng `<div>` click; `Tuition.tsx:555` và `useLessonForm.ts:437, 898` dùng `window.confirm`. | Chuẩn hóa 1 wrapper `<Modal>` đạt chuẩn WAI-ARIA + `Escape` và thay `window.confirm` bằng `ConfirmModal`. |
| **P2-12** | FE P2-4 | **`<Suspense>` bọc ngoài `<Layout />`, trùng lặp Sort/Toast & lệch copy UI:** `App.tsx:109` làm nháy cả sidebar khi chuyển route lazy; `StudentSortDropdown.tsx:86,108` lọt chữ `"Sort by:"`; `Tuition.tsx`/`Outlook.tsx` tự quản lý toast riêng; `TuitionModals.tsx:139` ghi cứng `"/ buổi"`; `useLessonForm.ts:848` lệch nhãn nút `"Học Bù"`. | Đưa `<Suspense>` vào trong `<Layout />`, hợp nhất `SortDropdown` và `useToast()`, sửa copy khớp `fee_type`/nhãn nút. |
| **P2-13** | EL P2-1 | **Thiếu màn hình splash khi khởi động lạnh & nút "Thử lại" vô tác dụng:** `desktop/src/main.cjs:330, 418-426` đợi tối đa 45s trước khi tạo cửa sổ; trang lỗi `data:text/html` gắn `onclick="location.reload()"` chỉ tải lại trang lỗi. | Hiện splash window ngay khi `app.whenReady()` và nối nút thử lại qua IPC khởi động lại `startBackend()`. |
| **P2-14** | EL P2-2 + BE P2-7 | **Trùng file `.spec` hardcode đường dẫn máy cá nhân, `requirements.txt` không pin version & gói thừa nặng bundle (~153 MB):** `EduManagerBackend.spec:10-11` (`<user-home>/...`), `backend/EduManagerBackend.spec:10-11` (`D:/DuAn/...`), `Build-EduManager-Backend.ps1:16-31` chạy `pip install pyinstaller` không pin; `requirements.txt` unpinned và đóng gói cả `redis`, `psycopg2`, `numpy`, `watchfiles` vào bản desktop. | Giữ 1 `.spec` đường dẫn tương đối (`SPECPATH`), tách `requirements-desktop.txt` và khóa phiên bản lockfile. |
| **P2-15** | EL P2-3 | **Log backend ghi nối vô hạn, thiếu `icon.ico`, caveat di chuyển key DPAPI, trùng version & `README.md` sai:** `main.cjs:16, 42-70, 129-138`, `desktop/package.json:51-59`, `frontend/src/config/app.ts:5-6`, `backend/app/version.py:6-10`, `README.md:93-100` (nói log mật khẩu admin ngẫu nhiên, trái với `desktop_bootstrap.py`). | Xoay vòng file log, thêm `icon.ico`, hỗ trợ export key dự phòng DPAPI, đồng bộ 1 nguồn version và cập nhật `README.md`. |
| **P2-16** | EL P2-4 | **Script dev `tools/windows/Start-EduManager.ps1` giả định `python` toàn cục & `backend/.env` có sẵn:** `Start-EduManager.ps1:32, 174, 227` bỏ qua `backend/.venv` và không kiểm tra `backend/.env`. | Ưu tiên `.venv\Scripts\python.exe` và kiểm tra/hướng dẫn tạo `.env` trước khi chạy `uvicorn`. |
| **P2-17** | TG P2-1 | **Selector E2E mong manh, ngày cứng & để sót `large_file.xlsx`:** `frontend/e2e/core.spec.ts:135-145, 176, 367`, `users.spec.ts:19-24` dùng `.nth()`, `2026-09-01`, và ghi file 11MB không có `try/finally`. | Dùng buffer upload trong RAM, `getByLabel`/`data-testid` và ngày tương đối. |
| **P2-18** | TG P2-2 | **Vệ sinh repo & nhiễu CRLF/LF:** Thiếu `.gitattributes` gây >140 cảnh báo `core.autocrlf`; còn tồn dư `.runtime/`, `backend/audit_migration.py`, `backend/uvicorn.*.log`, `scripts/.qa_db_state.json`, `backend/backups/edumanager_system_snapshot_*.sqlite`. | Thêm `.gitattributes`, rà soát xóa/ignore file tồn dư cục bộ. |
| **P2-19** | TG P2-3 | **Vệ sinh code test backend nhỏ:** `test_relationship_unique_constraints.py:181,227` thiếu `try/finally` xóa temp DB; `conftest.py:7` dùng `./edumanager_pytest.db` phụ thuộc CWD; `test_smoke_suite.py:59,73` còn lỗi falsy `[]` (`data.get("items") or ...`). | Dùng `tmp_path`, `Path(__file__).resolve().parents[1]` trong `conftest.py`, và kiểm tra `"items" in data`. |
| **P2-20** | *(Liên mảng mới)* | **Lệch phiên bản Node (`node:20-alpine` vs `node:24-bookworm`) & `AUTH_COOKIE_SECURE=true` trên Nginx HTTP:** `frontend/Dockerfile:2` build trên Node 20 trong khi `.gitlab-ci.yml:19` dùng Node 24 (`vite@8.3.0`, `typescript@6.0.2`); `docker-compose.yml:56` và `.env.docker.example:28` đặt `AUTH_COOKIE_SECURE=true` trong khi `frontend/nginx.conf:2` chỉ chạy HTTP cổng `80` (làm gãy cookie khi truy cập qua IP mạng LAN nếu chưa bọc TLS). | Đồng bộ Node 24 trong `frontend/Dockerfile`; ghi rõ yêu cầu HTTPS reverse proxy hoặc cấu hình `AUTH_COOKIE_SECURE=false` cho HTTP nội bộ. |

---

## 7. Tổng Hợp Trạng Thái `git diff` & Ma Trận Bao Phủ Kiểm Thử

### 7.1 Thống kê Working Tree (`master` tại `a4ad919`)
- **Tổng số mục trong `git status --porcelain -uall`:** `338` (`M = 162`, `D = 77`, `?? = 99`), `0` file đã stage.
- **Sửa đổi (`M=162`):** `backend/app/` (32 file: `main.py`, `database.py`, `models/*`, `routes/*`, `schemas/*`, `services/*`, `utils/db_safety.py`), `backend/tests/` (27 file), `frontend/src/` (70 file), `frontend/e2e/` (15 file), cấu hình/tài liệu (18 file: `.gitlab-ci.yml`, `docker-compose.yml`, `qa_safe.py`, `README.md`, `docs/*`, `tools/windows/*`).
- **Xóa (`D=77`):** `backend/temp*`, `patch_*`, `fix_commits.py` (`21` file); `shots/*.png` (`46` file); `work/*.cjs`/`*.ps1` (`7` file); `3` file E2E spec (`deprecate-periods-ui.spec.ts`, `recurring-weekday-edit.spec.ts`, `sync-lesson-students.spec.ts`).
- **Untracked (`??=99`):** `13` file migration Alembic (`backend/alembic/versions/`), `18` module backend mới (`desktop_entry.py`, `refresh_session.py`, `data_transfer.py`, `system.py`, `users.py`, `permissions.py`, `backup.py`, `zalo.py`, v.v.), `25` file test backend mới, `12` file E2E mới, `22` module frontend mới (`ParentPortal.tsx`, `TeacherPortal.tsx`, `Updates.tsx`, `sw.js`, `DataTransferPanel.tsx`, v.v.), `6` script Windows (`scripts/windows/*`, `create_system_backup.py`), `AGENTS.md`, `pytest.ini`, `config/app.ts`.

### 7.2 Ma trận bao phủ kiểm thử
| Phân hệ | Backend API/Unit | Frontend Unit | Browser E2E | Khoảng trống chính |
|---|---|---|---|---|
| **Auth / JWT / 2FA / Lockout** | Tốt (`test_auth_security`, `test_account_security`, `test_rate_limiter`) | Không có | Một phần (`core.spec.ts` login) | Thiếu E2E cho 2FA, lockout, refresh rotation |
| **RBAC / Users / Portals** | Tốt (`test_fine_grained_rbac`, `test_access_scope`, `test_user_management`) | Không có | Một phần (`core.spec.ts`, `users.spec.ts`) | Thiếu E2E cho `ParentPortal`, `TeacherPortal`, khóa/mở user |
| **Học phí (Ngày 20, Zalo, TT)** | Tốt (`test_tuition_projection`, `test_zalo_*`, `test_tuition_notice_templates`) | Không có | Tối thiểu (in biên lai) | Thiếu E2E UI cho TASK-01, TASK-04, đối soát thanh toán |
| **Thời khóa biểu & Điểm danh** | Tốt (`test_flexible_lesson_edit`, `test_timetable_student_filter`, `test_attendance_*`) | Không có (`schedule-sort` đặt nhầm ở `e2e/`) | Hỗn hợp (`29` test giả ở `p8-39`/`p8-40`; `3` spec bị xóa) | Thiếu E2E cho bộ lọc học sinh TASK-02, form tạo/sửa buổi thật |
| **Báo cáo & Bảng lương** | Tốt (`test_weekly_reports`, `test_management_reports`, `test_payroll`) | Không có | Một phần (`core.spec.ts`, `export-excel.spec.ts`) | Thiếu E2E cho TASK-03 Báo cáo tuần & thẻ Zalo |
| **Backup / Restore / Diagnostics** | Tốt (nhưng `test_backup_restore` ghi vào `backend/`) | Không có | Không có | Thiếu E2E cho `DataTransferPanel` |
| **Desktop Electron & Đóng gói** | Không có | N/A | Không có | Chỉ có `node --check`, không có test IPC/DPAPI/process lifecycle |

---

## 8. Kế Hoạch Khắc Phục Kỹ Thuật & Ổn Định Vận Hành

1. **Giai đoạn 0 — Khóa an toàn dữ liệu & Chốt nền Git (Ưu tiên trước mọi sửa đổi):**
   - Tạo bản sao lưu vật lý an toàn cho `backend/edumanager.db*` (sau khi checkpoint chuẩn).
   - Thực hiện **P0-14** (fail-closed `database.py`, `qa_db_guard.py` băm cả `-wal`/`-shm`, chuyển 4 file test sang `tmp_path`).
   - Thực hiện **P0-15** (rà soát và tách `338` thay đổi hiện tại thành chuỗi commit sạch theo module + thêm `.gitattributes` + cập nhật `docs/CURRENT_STATE.md`).

2. **Giai đoạn 1 — Xử lý dứt điểm toàn bộ 15 lỗi P0 (Chặn phát hành):**
   - **Backend (`P0-01`..`P0-04`):** Sửa join `Student` ở `/reports/management-overview`; dời điều kiện `calculated_amount <= 0` sau nhánh xóa hóa đơn ở `tuition_calculator.py`; bổ sung xóa các bảng con FK ở `tuition_reset.py`, `delete_policy.py`, `trash.py`; khóa concurrency + `engine.dispose()` trước restore + giữ mã hóa bản pre-restore ở `backup.py`.
   - **Frontend (`P0-05`..`P0-09`):** Thay dropdown tĩnh ở `Tuition.tsx` bằng `MonthPicker`/động; bỏ `HIDDEN_REVENUE_MONTHS` ở `Reports.tsx`; tách ref/AbortController ở `WeeklyReportPanel.tsx`; gỡ `lessons` khỏi deps `useEffect` ở `Attendance.tsx`; sửa selection `Tuition.tsx` dùng `filteredInvoices`.
   - **Desktop (`P0-10`..`P0-13`):** Chuyển kiến trúc desktop sang same-origin loopback + token phiên mỗi lần chạy, bỏ `'null'` khỏi `CORS_ORIGINS`, thêm `will-navigate` + kiểm tra `senderFrame` + tách Outlook OAuth ra trình duyệt ngoài/cửa sổ sạch, dùng cổng động + `exit` handler + `taskkill /T /F` + watchdog cha.

3. **Giai đoạn 2 — Xử lý 27 lỗi P1 & Tự động hóa CI/Test:**
   - **Backend & Cross-Domain:** Thu hồi session khi logout (`P1-01`), khóa thanh toán + `Decimal` (`P1-02`), gỡ `run_migrations()` import-time và đồng bộ Alembic cho cả desktop (`P1-03`), sync sequence Postgres khi JSON import (`P1-04`), sửa ma trận RBAC báo cáo tuần/xung đột/phụ huynh (`P1-05`), chuẩn hóa lowercase username (`P1-06`), xử lý lỗi giải mã 2FA (`P1-07`), sửa `PATCH /lessons/bulk` (`P1-08`), sửa luồng bootstrap token Docker & URL callback Outlook (`P1-26`, `P1-27`).
   - **Frontend & Electron Build:** Chặn vòng lặp refresh 401 & hỗ trợ `params` (`P1-10`), nối API thật hoặc gỡ form Settings giả + truyền `thong_tin_chuyen_khoan` (`P1-11`), đổi `<Link>` & trạng thái `cancelled` (`P1-12`), sửa múi giờ `.toISOString()` (`P1-13`), bỏ cache 6M với `/sw.js` (`P1-14`), debounce & tối ưu render (`P1-15`), phân trang danh sách lớn (`P1-16`), ký số bản cài đặt + CSP + job đóng gói/smoke test Electron trong CI (`P1-18`, `P1-19`, `P1-20`).
   - **QA & Test Suite:** Mở rộng `qa_safe.py` chạy full backend/E2E (`P1-21`), thay 29 test E2E giả bằng Playwright thật + Vitest (`P1-22`, `P1-23`), nối `alembic upgrade head` vào `globalSetup` Playwright (`P1-24`), cô lập toàn diện fixture backend (`P1-25`).

4. **Giai đoạn 3 — Dọn nợ kỹ thuật P2 (`P2-01`..`P2-20`):**
   - Tối ưu N+1, bỏ commit trong `GET`, chuẩn hóa múi giờ `vn_today()`, bật `"strict": true` trong `tsconfig.app.json`, gỡ `!important` CSS, chuẩn hóa `<Modal>` WAI-ARIA, thêm splash screen + tách `requirements-desktop.txt` thu gọn bộ cài đặt, và đồng bộ Docker Node 24.
