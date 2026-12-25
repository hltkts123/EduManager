# Hướng dẫn Khởi động EduManager trên Windows

Tài liệu hướng dẫn sử dụng bộ công cụ khởi động (Windows Desktop Launcher) cho EduManager v2.0 dành cho môi trường phát triển cục bộ (Local Development / Local Usage).

---

## 1. Cài đặt lần đầu (Tạo phím tắt Desktop)

Để tạo biểu tượng khởi động trên màn hình Desktop:

1. Mở thư mục `tools\windows` trong thư mục dự án.
2. Chạy script tạo phím tắt: nhấp chuột phải vào `Create-EduManager-Desktop-Shortcut.ps1` chọn **Run with PowerShell** (hoặc mở terminal và chạy `powershell -ExecutionPolicy Bypass -File tools/windows/Create-EduManager-Desktop-Shortcut.ps1`).
3. Màn hình Desktop sẽ xuất hiện 2 phím tắt:
   - **EduManager**: Khởi động hệ thống và tự động mở trình duyệt.
   - **Tắt EduManager**: Dừng an toàn các dịch vụ do launcher khởi động.

---

## 2. Mở EduManager

1. Nhấp đúp chuột vào biểu tượng **EduManager** trên màn hình Desktop (hoặc chạy file `start.bat` tại thư mục gốc dự án).
2. Cửa sổ launcher sẽ tự động:
   - Kiểm tra và khởi động Backend FastAPI (cổng 8000).
   - Kiểm tra và khởi động Frontend React (cổng 5173).
   - Chờ cả hai dịch vụ sẵn sàng (health check).
   - Mở ứng dụng trong trình duyệt mặc định: `http://127.0.0.1:5173`.
3. Đăng nhập bằng tài khoản EduManager của bạn.

---

## 3. Quản lý quyền sở hữu tiến trình (Process Ownership)

Launcher tuân thủ nguyên tắc quản lý tiến trình an toàn tuyệt đối:

- **Tiến trình do launcher khởi động (Launcher-owned process):**
  - Khi launcher trực tiếp khởi chạy Backend hoặc Frontend, PID của tiến trình được ghi vào `.runtime/backend.pid` và `.runtime/frontend.pid`.
  - Chỉ những tiến trình này mới được coi là thuộc quyền quản lý của launcher.

- **Dịch vụ chạy ngoài (Reused externally-running service):**
  - Nếu Backend hoặc Frontend đã được bạn khởi chạy từ trước (ví dụ: mở thủ công trong terminal riêng để debug), launcher sẽ phát hiện qua kiểm tra cổng và `/health`, sau đó **tái sử dụng** dịch vụ sẵn có.
  - Launcher **KHÔNG** ghi đè file PID sở hữu cho các dịch vụ này.
  - Khi bạn chạy script dừng (Stop), các dịch vụ chạy ngoài này sẽ **KHÔNG bị tắt**, đảm bảo phiên làm việc thủ công của bạn không bị gián đoạn ngoài ý muốn.

---

## 4. Tắt EduManager an toàn (Safe Stop)

1. Nhấp đúp chuột vào biểu tượng **Tắt EduManager** trên Desktop (hoặc chạy file `tools\windows\Stop-EduManager.bat`).
2. Cơ chế tắt an toàn:
   - Chỉ tìm kiếm và tắt các tiến trình có file PID sở hữu hợp lệ.
   - Trước khi dừng, tiến trình được xác thực đúng là tiến trình EduManager (tránh trường hợp PID bị tái sử dụng ngẫu nhiên bởi phần mềm khác).
   - Tuyệt đối **không** sử dụng các lệnh tắt diện rộng (`taskkill /IM python.exe` hay `taskkill /IM node.exe`).
   - Nếu cổng 8000 hoặc 5173 vẫn đang chạy bởi một tiến trình bên ngoài không do launcher khởi động, launcher sẽ xuất thông báo cảnh báo và **không can thiệp**, bảo vệ dữ liệu và ứng dụng khác.

---

## 5. Xử lý xung đột cổng (Port Collision Warning)

Nếu cổng 8000 hoặc 5173 đang bị chiếm dụng bởi một ứng dụng lạ (không phản hồi API EduManager):
- Launcher sẽ thông báo cảnh báo rõ ràng (ví dụ: `Cổng 8000 đang bị chiếm bởi một ứng dụng khác (PID: ...)`).
- Launcher sẽ dừng lại và **tuyệt đối không tự ý tắt** ứng dụng lạ đó.
- Bạn cần tự kiểm tra hoặc đóng ứng dụng đang chiếm cổng trước khi chạy lại launcher.

---

## 6. Xử lý sự cố (Troubleshooting)

1. **Kiểm tra File Log:**
   - Log Backend: `.runtime\logs\backend.log`
   - Log Frontend: `.runtime\logs\frontend.log`
2. **Kiểm tra Môi trường:**
   - Đảm bảo Python 3.12+ có trong PATH (`python --version`).
   - Đảm bảo Node.js và npm có trong PATH (`node -v`, `npm -v`).
3. **File PID bị treo (Stale PID):**
   - Nếu máy tính bị tắt đột ngột, file `.pid` cũ sẽ tự động được kiểm tra tính hợp lệ và dọn dẹp an toàn khi chạy lệnh Stop hoặc Start tiếp theo.

---

## 7. Lưu ý quan trọng (Important)

- Bộ launcher này phục vụ cho **sử dụng cục bộ** (Local Development / Local Usage).
- Đây **CHƯA PHẢI** là bản đóng gói ứng dụng Windows phân phối chính thức (chưa đóng gói bằng Tauri hay Electron).
