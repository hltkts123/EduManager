# EduManager — Quy Tắc Vận Hành Lean Orchestrator (1 Cửa Sổ Tối Giản)

Chuẩn vận hành tinh gọn cho **EduManager (FastAPI + React TypeScript + SQLite/PostgreSQL + Electron)** trên 1 cửa sổ Antigravity duy nhất: làm thẳng tới xong, cách ly dữ liệu tuyệt đối, tự động commit khi pass, và luôn gợi ý lệnh + mức tư duy tối ưu trước mỗi task.

---

## 1. Rào Chắn Bất Biến: Zero-Data-Loss

- **Cụm DB sản xuất (`backend/edumanager.db`, `backend/edumanager.db-wal`, `backend/edumanager.db-shm`) tuyệt đối bất khả xâm phạm.** Không xóa, không ghi đè, không chạy test/migration thử trực tiếp trên các tệp này.
- **Test luôn chạy cách ly:** Mọi kiểm thử (`pytest`, `unittest`, Playwright E2E) bắt buộc chạy trên DB tạm (`%TEMP%`, `qa_safe.py`, `edumanager_pytest.db`, `edumanager_e2e.db`), không để sót tệp rác trong repo.
- **Dừng khẩn cấp:** Trước và sau mỗi task có chạy test/DB, kiểm tra kích thước & SHA-256 của cả 3 tệp `edumanager.db*`; nếu biến động ngoài ý muốn phải dừng ngay lập tức.

---

## 2. Quy Trình Tối Giản (Lean Orchestrator)

```mermaid
flowchart LR
    User(["👤 Giao việc"]) --> Exec["⚡ AI tự làm khép kín<br/>(Đọc → Sửa → Test cách ly đúng phần sửa → Tự git commit)"]
    Exec --> Done(["✅ Báo gọn kết quả<br/>+ Gợi ý Lệnh & Model cho task kế tiếp"])
```

- **Chạy 1 mạch:** Không dùng nghi thức duyệt `"ĐỒNG Ý GHÉP"`, không dừng hỏi lặt vặt giữa chừng.
  - **Việc nhỏ/vừa (1–3 file, không đổi DB/bảo mật):** Đọc → Sửa → Chạy đúng lệnh kiểm tra liên quan (`oxlint`/`tsc` hoặc `pytest` mục tiêu) → Tự `git commit`.
  - **Việc lớn (DB, tài chính, RBAC, Electron, nhiều module):** Chỉ chốt nhanh kế hoạch nếu còn điểm mở → Triển khai + test hồi quy cách ly → Tự `git commit`.
- **Tự động `git commit` (Phương án 1):** Sau khi task pass kiểm tra và xác nhận `edumanager.db*` nguyên vẹn, AI tự thực hiện `git commit` sạch đúng phạm vi task. **Tuyệt đối không tự `git push` lên remote nếu người dùng không yêu cầu.**
- **Kiểm tra giao diện (`/browser`):** Không bắt buộc cho mọi task; chỉ chạy khi sửa layout/UI lớn hoặc khi người dùng yêu cầu.
- **Chứng cứ trung thực:** Chỉ báo `PASS` khi lệnh kiểm tra đã chạy thật và đạt; phân biệt rõ `BLOCKED` (thiếu hạ tầng/chứng thư) và `NOT VERIFIED` (ngoài phạm vi).

---

## 3. Quy Tắc Gợi Ý Lệnh, Model & Mức Tư Duy Trước Mỗi Task

Trước mỗi task mới (hoặc ngay cuối báo cáo của task vừa hoàn tất), AI **luôn gợi ý ngắn gọn 1 dòng** gồm: **Lệnh nên dùng** + **Dòng Model & Mức tư duy (`Low` / `Medium` / `High`)** phù hợp nhất để tối ưu chất lượng và hạn mức:

| Loại công việc / Task sắp làm | Lệnh gợi ý | Model & Mức tư duy |
|---|---|---|
| Sửa nhỏ, UI/CSS đơn giản, bug khoanh vùng (1–3 file) | Nhắn trực tiếp | Flash hoặc Pro — **Low / Medium** |
| Chốt quyết định nghiệp vụ / phân quyền còn mở | `/grill-me` | Pro — **Medium** |
| Lập kế hoạch chia task, thiết kế DB/kiến trúc | `/plan` | Pro — **High** |
| Nghiệp vụ lõi (tài chính, RBAC, Electron, migration) | Nhắn trực tiếp hoặc `/goal` | Pro — **High** |
| Kiểm toán / quét nhiều mảng song song | `/teamwork` | Pro — **High** |
| Đào sâu 1 lỗi phức tạp (race condition, bảo mật) | `/boost` | Pro — **High** |
| Kiểm tra trực quan giao diện đang chạy | `/browser` | Flash — **Low / Medium** |
| Dọn ngữ cảnh sau 1–2 task lớn / lưu quy chuẩn | `/compact` · `/learn` | Bất kỳ — **Medium** |

---

## 4. Lộ Trình Nâng Cấp Hiện Tại (4 Đợt từ `EDUMANAGER_AUDIT_REPORT.md`)

*(Ưu tiên **Desktop Windows Electron + Local Dev** trước; lùi **Docker/Nginx** sang Đợt 3.)*

- **Đợt 0 (Khóa DB & Chốt Git):** `TASK-UPG-00A` (fail-closed `edumanager.db`, băm `.db`/`-wal`/`-shm`, 4 test dùng `tmp_path`) → `TASK-UPG-00B` (nhánh dự phòng + tách 338 thay đổi thành 5 commit sạch + `.gitattributes` + `CURRENT_STATE.md`).
- **Đợt 1 (15 lỗi P0):** `TASK-UPG-01..03` (Backend tài chính, FK 500, SQLite restore) · `TASK-UPG-04..05` (Frontend kỳ học phí, doanh thu 5–9, báo cáo tuần, điểm danh, chọn hóa đơn lọc) · `TASK-UPG-06..07` (Electron same-origin cổng động, bỏ `CORS null`, `will-navigate`/`senderFrame`, `taskkill /T /F`, watchdog).
- **Đợt 2 (24 lỗi P1 Desktop/Local & Test thật):** `TASK-UPG-08..16` (Logout/2FA/chunked, RBAC chuẩn, race thanh toán/`Decimal`/bulk, Alembic Desktop & Data Transfer, bảng & API Cài đặt + STK thật, client 401/HashRouter/UTC+7, debounce/phân trang, CSP/Updater/CI Desktop, full `qa_safe.py` + E2E thật + Vitest).
- **Đợt 3 (P2 & Web/Docker/Nginx):** `TASK-UPG-17..20` (N+1/GET commit/TZ, TS `strict`/CSS/Modal A11y, Splash/1 `.spec`/thu gọn Desktop, Docker/Nginx/SW/E2E).
