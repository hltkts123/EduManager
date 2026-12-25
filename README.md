# EduManager v2.0 — Hệ Thống Quản Lý Trung Tâm & Lớp Gia Sư

Phần mềm quản lý toàn diện dành cho trung tâm dạy thêm, gia sư và cơ sở giáo dục hiện đại phong cách Notion / Airtable / CRM.

> English documentation: [README.en.md](README.en.md)

## Ảnh chụp màn hình (dữ liệu demo)

![Tổng quan EduManager với dữ liệu demo](docs/screenshots/dashboard.png)

![Thời khóa biểu EduManager với dữ liệu demo](docs/screenshots/timetable.png)

![Quản lý học phí EduManager với dữ liệu demo](docs/screenshots/tuition.png)

---

## 🌟 Tính Năng Nổi Bật

1. **Giao diện chuẩn Notion / Airtable**:
   - Chế độ xem linh hoạt cho tất cả danh mục: **Bảng (Table)**, **Danh sách (List)**, **Bảng Kanban (Board)**, **Dạng thẻ (Gallery)**.
   - Hỗ trợ lưu cấu hình xem (Saved Views), lọc theo trạng thái, sắp xếp A-Z / Z-A.
   - Hỗ trợ giao diện Sáng / Tối (Dark Mode) chuẩn hiện đại.
2. **Thao tác hàng loạt & Thùng rác (Soft Delete)**:
   - Checkbox chọn nhiều dòng, thanh công cụ Bulk Actions xuất hiện tức thì.
   - Xuất dữ liệu đã chọn ra file Excel (`.xlsx`).
   - Xóa mềm an toàn chuyển vào **Thùng rác**, hỗ trợ khôi phục (Restore) hoặc xóa vĩnh viễn (Permanent Delete).
3. **Quản lý Giáo viên & Môn học**:
   - Mã giáo viên tự động sinh (`GV001`, `GV002`...).
   - Quan hệ nhiều - nhiều (Many-to-Many): một giáo viên dạy nhiều môn/nhiều lớp, một môn có nhiều giáo viên.
   - Multi-select khối lớp (1 - 12), màu hiển thị riêng trên lịch.
4. **Quản lý Lớp học & Tạo lớp siêu tốc khi thêm học sinh**:
   - Chi tiết lớp: sĩ số, danh sách học sinh, giáo viên, học phí, lịch học.
   - **Tính năng đặc biệt**: Nút `+ Tạo lớp mới` ngay trong form thêm học sinh, tự động lưu vào database và gán ngay cho học sinh đang tạo!
5. **Thời khóa biểu & Phát hiện xung đột (Conflict Detection)**:
   - Chế độ xem: Ngày, Tuần (7 cột Thứ 2 -> Chủ Nhật), Tháng, Danh sách.
   - Hỗ trợ lịch lặp tự động (VD: Thứ 2 và Thứ 5 hàng tuần đến ngày kết thúc).
   - Tự động cảnh báo khi bị trùng giờ giáo viên hoặc trùng phòng học.
6. **Điểm danh & Chuyên cần**:
   - Trạng thái: Có mặt, Vắng không phép, Nghỉ có phép, Đi muộn, Học bù.
   - Nút 1-click: *Đánh dấu tất cả Có mặt*.
   - Thống kê tỷ lệ chuyên cần tự động.
7. **Tài chính: Học phí, Thanh toán nhiều đợt & Công nợ**:
   - Tách biệt rõ ràng giữa **Khoản phải thu (Invoice)** và **Lịch sử thanh toán (Payment)**.
   - Tạo học phí hàng loạt cho toàn bộ học sinh trong lớp theo tháng chỉ với 1 click, tự động chống tạo trùng hóa đơn.
   - Hỗ trợ thanh toán nhiều đợt cho 1 hóa đơn (trả góp/đóng từng phần), tự động cập nhật trạng thái: *Chưa đóng*, *Đóng một phần*, *Đã đóng*, *Quá hạn*.
   - Theo dõi công nợ chi tiết theo học sinh, lớp học và kỳ nợ.
8. **Tổng quan (Dashboard) & Tìm kiếm toàn cục (Global Search)**:
   - KPI tài chính và hoạt động cập nhật thời gian thực.
   - Thẻ *Lịch hôm nay* điểm danh ca dạy nhanh.
   - Thanh tìm kiếm thông minh trên Header tìm kiếm tức thì học sinh, giáo viên, lớp học, hóa đơn.
9. **Tích hợp Microsoft Outlook & Teams**:
   - Kết nối Microsoft Graph API, đồng bộ lịch dạy 1 chiều an toàn qua OAuth 2.0.

---

## 🚀 Hướng Dẫn Khởi Chạy Trên Windows (1-Click)

### Cách 1: Chạy bằng file `start.bat` (Khuyến nghị)
Nhấp đúp chuột vào file:
```
start.bat
```
Hệ thống sẽ tự động bật Backend (Port 8000), Frontend (Port 5173) và mở ngay trình duyệt.

### Cách 2: Chạy thủ công qua dòng lệnh

#### 1. Khởi động Backend (FastAPI)
```powershell
cd backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

On a new checkout, replace the example `SECRET_KEY` in `backend/.env` with a random local value. Never commit that file.
`DEMO_MODE` is opt-in: set `DEMO_MODE=true` when you intentionally want the demo seed data; leave it `false` for a real/local data database.
Backend API docs có sẵn tại: `http://localhost:8000/docs`

#### 2. Khởi động Frontend (React + Vite)
```powershell
cd frontend
npm ci
npm run dev
```
Mở trình duyệt truy cập: `http://localhost:5173`

### Đóng gói thành phần mềm Windows

EduManager có shell Windows bằng Electron. Shell này tự khởi động backend FastAPI
riêng, lưu database tại `%APPDATA%\EduManager\data` và không dùng trực tiếp file
database trong thư mục cài đặt.

```powershell
cd desktop
npm install
npm run dist:win
```

File cài đặt được tạo trong `desktop\release\EduManager-Setup-2.0.0-x64.exe`.
Máy build cần Node.js 20+ và Python 3.11+. Lệnh build tự dùng PyInstaller để
đóng gói backend thành executable Windows.

Ở lần mở đầu tiên trên một máy mới (database chưa có người dùng), EduManager mở **Trình khởi tạo Quản trị viên (Setup Wizard)** ngay trên giao diện đăng nhập. Bản Windows tự cấp `bootstrap.token` cục bộ qua IPC để tạo tài khoản quản trị đầu tiên an toàn qua `POST /auth/register`, không dùng mật khẩu mặc định và không ghi mật khẩu vào file log; bản Docker/Web sử dụng `BOOTSTRAP_TOKEN` do quản trị viên cấu hình trong `.env`. Bản Windows không tự nạp dữ liệu demo.

> **Lưu ý về khóa bảo mật Windows (DPAPI):** Các tệp khóa `secret.key.enc`, `encryption.key.enc` và `bootstrap.token.enc` trong `%APPDATA%\EduManager\data` được mã hóa theo tài khoản Windows và máy hiện tại qua `safeStorage`. Khi chuyển sang máy mới hoặc đổi tài khoản Windows, các tệp `.enc` này không tự giải mã được trên máy khác — hãy dùng **Cài đặt → Xuất / nhập dữ liệu** trước khi di chuyển hoặc cấu hình lại khóa mã hóa mới.

Để chạy shell trong lúc phát triển:

```powershell
cd desktop
npm run dev
```

### Cập nhật phần mềm

Mục **Cập nhật** nằm trong nhóm **Hệ thống**. Bản Windows dùng `electron-updater`
và máy chủ generic feed. Vì lý do bảo mật, bản đóng gói chỉ đọc cấu hình cập nhật từ
tệp `resources\update-config.json` đóng gói kèm ứng dụng (không đọc từ thư mục `userData`
mà người dùng có thể ghi sửa); trong lúc phát triển có thể đặt biến môi trường
`EDUMANAGER_UPDATE_URL`:

```json
{
  "url": "https://releases.your-domain.vn/edumanager/"
}
```

Máy chủ phát hành cần cung cấp các file `latest.yml`, installer `.exe` và file
blockmap do electron-builder tạo ra. Trình kiểm tra cập nhật chỉ chấp nhận
đường dẫn HTTPS không chứa thông tin đăng nhập; bản Windows chỉ cho phép cài
đặt sau khi gói mới đã tải hoàn tất. Bản chạy trình duyệt có thể dùng
`VITE_UPDATE_MANIFEST_URL` trỏ tới manifest JSON gồm `version`, `releaseDate`,
`notes` và `downloadUrl`.

Installer hiện được tạo đúng chức năng nhưng chưa gắn chứng thư code-signing
Windows. Trước khi phát hành rộng rãi, cần cấu hình chứng thư ký số cho
electron-builder để giảm cảnh báo SmartScreen.

### Xuất / nhập dữ liệu

Tài khoản quản trị có thể mở **Cài đặt → Xuất / nhập dữ liệu** để tạo bản sao
nghiệp vụ dạng JSON hoặc nhập lại bản sao đó. Dữ liệu được nhập theo ID theo
cơ chế ghép/cập nhật, không tự xóa dữ liệu hiện có. Bản sao không chứa mật khẩu,
token Microsoft, nhật ký hoạt động hoặc tùy chọn giao diện.

Trong danh sách bản sao SQLite, nút **Mô phỏng** mở bản sao ở chế độ chỉ đọc,
kiểm tra toàn vẹn và liệt kê số bảng trước khi khôi phục thật. Khi API gặp lỗi
không dự kiến, phản hồi trả thêm mã `request_id` để đối chiếu với nhật ký mà
không làm lộ stack trace cho người dùng.

Bản Windows còn tự tạo snapshot SQLite vào thư mục dữ liệu riêng của ứng dụng
và giữ tối đa 3 bản gần nhất. Snapshot đầu tiên được tạo khi khởi động, sau đó
lặp theo `AUTO_BACKUP_INTERVAL_HOURS` (mặc định 24 giờ); việc sao lưu chạy nền
không chặn thao tác sử dụng phần mềm. Có thể kiểm tra toàn vẹn hoặc khôi phục từ
mục **Cài đặt → Xuất / nhập dữ liệu**; trước khi khôi phục hệ thống luôn tạo một
bản an toàn mới. `AUTO_BACKUP_RETENTION_DAYS` (mặc định 90 ngày) giới hạn thêm
tuổi tối đa của snapshot. Mục **Chẩn đoán hệ thống** cũng báo khi bản sao gần
nhất quá cũ theo `BACKUP_STALE_AFTER_HOURS` (mặc định 48 giờ).
Snapshot chỉ được công bố sau khi hoàn tất và vượt qua kiểm tra toàn vẹn; bản
ghi tạm không được nhận diện như một bản sao hợp lệ nếu tiến trình bị gián đoạn.
Nếu thư mục sao lưu hoặc bản sao offsite tạm thời không truy cập được, mục
**Chẩn đoán hệ thống** chuyển sang trạng thái cảnh báo thay vì làm hỏng API;
những bản sao bị hỏng cũng được đánh dấu để kiểm tra lại. Các yêu cầu API trên
giao diện có thời gian chờ mặc định 60 giây (có thể ghi đè cho tác vụ đặc biệt),
nhập/xuất tệp có giới hạn 120 giây để hỗ trợ dữ liệu lớn, và kiểm tra máy chủ cập nhật
có giới hạn 10 giây. Lỗi render/lazy-load được hiển thị bằng màn hình khôi phục có mã
lỗi thay vì để người dùng gặp một trang trắng.

Khi nhập JSON, màn hình xem trước phân biệt số bản ghi sẽ tạo mới và số bản ghi
sẽ cập nhật theo ID trước khi yêu cầu xác nhận.

Dashboard cảnh báo các ca trong 30 ngày tới chưa được gán giáo viên, đồng thời
giữ nguyên kiểm tra trùng lớp, giáo viên, phòng và học sinh khi chỉnh lịch.

### Tài khoản và phân quyền

Quản trị viên mở **Người dùng** để đăng ký tài khoản mới và quản lý tài khoản
hiện có. Mỗi tài khoản được gán một chức vụ: **Quản trị viên**, **Giáo viên**,
**Kế toán** hoặc **Nhân viên**. Có thể tìm kiếm, lọc trạng thái, sửa thông tin,
đổi chức vụ, bật/tắt quyền đăng nhập, đặt lại mật khẩu và đổi mật khẩu cá nhân.

API đăng ký công khai chỉ cho phép tạo tài khoản khi cơ sở dữ liệu chưa có người
dùng; sau khi hệ thống đã khởi tạo, việc cấp tài khoản phải thực hiện bởi quản
trị viên. Hệ thống không cho tự hạ quyền/vô hiệu hóa tài khoản hiện tại và không
cho vô hiệu hóa hoặc hạ quyền quản trị viên cuối cùng. Mật khẩu chỉ được lưu ở
dạng băm và không xuất hiện trong API danh sách hay bản sao dữ liệu.

Các API chính:

- `POST /auth/register`: khởi tạo tài khoản đầu tiên hoặc đăng ký có kiểm soát.
- `POST /auth/change-password`: người dùng đổi mật khẩu của chính mình.
- `GET/POST /users`: quản trị viên xem danh sách hoặc tạo tài khoản.
- `GET/PUT /users/{id}`: xem hoặc cập nhật tài khoản.
- `POST /users/{id}/password`: quản trị viên đặt lại mật khẩu.

### Kiểm thử trước khi bàn giao

Bộ test được cấu hình để biến deprecation/ORM warning phát sinh từ mã `app` và
`tests` thành lỗi ngay, giúp các vòng nâng cấp sau không âm thầm tái tạo lỗi.

Chạy backend regression trên cơ sở dữ liệu cô lập:

```powershell
cd backend
pytest -q
```

Chạy kiểm tra frontend:

```powershell
cd frontend
npm run lint
npm run build
```

Chạy toàn bộ kiểm thử giao diện bằng Chromium. Lệnh này tự tạo database E2E riêng,
không sử dụng `backend/edumanager.db`:

```powershell
cd frontend
npm run test:e2e
```

Pipeline GitLab chạy cả backend, build, lint bắt buộc và browser E2E. Nếu đang có
phiên chạy ở cổng 8000/5173, E2E dùng cổng cô lập để không ảnh hưởng dữ liệu hoặc
phiên đang mở.

---

## 🤖 Workflow ChatGPT ↔ Antigravity

Task đang giao và acceptance criteria được ghi trong [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md). Antigravity đọc và cập nhật cùng file; ChatGPT dùng [`docs/QA_CHECKLIST.md`](docs/QA_CHECKLIST.md) để retest.

Gate QA an toàn:

```powershell
cd backend
pip install -r requirements-dev.txt
cd ..
python qa_safe.py backend   # backend regression nhanh
python qa_safe.py all       # backend + browser E2E
```

Không dùng `backend/edumanager.db` cho test; harness tự dùng database cô lập.

---

## 🔑 Tài Khoản Đăng Nhập Mẫu (Seed Data)

Khi bật `DEMO_MODE=true` trong môi trường phát triển, hệ thống sẽ nạp dữ liệu demo
hoàn chỉnh:
- **Tài khoản**: `admin`
- **Mật khẩu**: `admin123`
- **Quyền hạn**: Toàn quyền quản trị (Admin)

Dữ liệu demo đã có sẵn:
- 5 giáo viên với số điện thoại, chuyên môn
- 5 lớp học các khối 7, 8, 9, 10, 11
- 20 học sinh với thông tin phụ huynh, lớp học
- 5 bộ môn: Toán học, Tiếng Anh, Vật lý, Hóa học, Ngữ văn
- Lịch học mẫu trong tuần & điểm danh mẫu
- Hóa đơn học phí tháng 09/2026 và biên lai thanh toán mẫu

---

## 🗄️ Cấu Trúc Cơ Sở Dữ Liệu & Nâng Cấp Cloud

- Môi trường phát triển mặc định sử dụng SQLite tại `backend/edumanager.db`.
- Khi cần đưa lên máy chủ Linux/Docker/Cloud PostgreSQL, chỉ cần chỉnh sửa biến môi trường trong file `backend/.env`:
```env
DATABASE_URL=postgresql://user:password@localhost:5432/edumanager
SECRET_KEY=your-secure-secret-key-here
ACCESS_TOKEN_EXPIRE_MINUTES=480
DEMO_MODE=false
```
SQLAlchemy 2.0 sẽ tự động ánh xạ toàn bộ bảng và quan hệ mà không cần sửa đổi mã nguồn.
