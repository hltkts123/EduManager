# TASK-03: Báo Cáo Tổng Hợp Theo Tuần (Phân Hệ Toàn Trung Tâm & Phân Hệ Từng Học Sinh Kèm Nút Copy Phiếu Zalo)

- **Mã nhiệm vụ:** `TASK-03`
- **Phân hệ:** Báo cáo & Chăm sóc Phụ huynh (`reports`, `attendance`, `weekly_summary`, `zalo_messaging`)
- **Trạng thái:** Gate 4 (Đã hoàn thành & Đã ghép / Completed & Merged)
- **Ngày khởi tạo:** 2026-11-04
- **Đầu mối điều phối:** Leader

---

## 1. Bối cảnh & Mục tiêu nghiệp vụ (Business Context)

### 1.1. Nỗi đau hiện tại (Current Pain Point)
- Tại trung tâm đào tạo, việc tổng kết tình hình học tập và gửi báo cáo cho phụ huynh thường diễn ra theo **chu kỳ hàng tuần (Chủ nhật hoặc sáng Thứ Hai)**.
- Trang Báo cáo hiện tại (`frontend/src/pages/Reports.tsx` và `backend/app/routes/reports.py`) chủ yếu phục vụ thống kê theo tháng hoặc khoảng ngày tùy chọn, chưa có cơ chế chuyên biệt theo **Tuần chuẩn (Thứ 2 $\rightarrow$ Chủ nhật)**.
- Khi giáo vụ hoặc giáo viên muốn gửi phiếu báo tình hình học tập trong tuần (chuyên cần, bài tập về nhà, nhận xét ca học) cho từng phụ huynh qua Zalo, hiện đang phải:
  - Mở từng ca học trong tuần để xem học sinh có đi học không, có làm bài tập không.
  - Tự gõ tay nội dung tin nhắn Zalo, tốn rất nhiều thời gian, dễ nhầm lẫn và không có khuôn mẫu chuẩn hóa của trung tâm.

### 1.2. Mục tiêu giải pháp (Target Objective)
Xây dựng tính năng **Báo cáo tổng hợp theo tuần (Weekly Summary Report)** gồm 2 phân hệ hoàn chỉnh:

1. **Phân hệ 1 - Toàn bộ trung tâm theo tuần (Center Weekly Summary):**
   - Bộ chọn tuần trực quan (Tuần hiện tại, Tuần trước, Tuần tùy chọn có định dạng: `Tuần W (dd/mm/yyyy - dd/mm/yyyy)`).
   - Thống kê toàn cảnh trong tuần:
     + Tổng số ca học (Đã học, Dự kiến, Đã hủy).
     + Tổng lượt học sinh tham gia học.
     + Tỷ lệ chuyên cần trung tâm (% Có mặt, % Đi trễ, % Nghỉ có phép, % Nghỉ không phép).
     + Bảng phân tích theo từng lớp học trong tuần (Sĩ số, Số buổi diễn ra, Tỷ lệ chuyên cần).

2. **Phân hệ 2 - Từng học sinh theo tuần & Nút Copy Phiếu Zalo (Student Weekly Summary & Zalo Card):**
   - Chọn học sinh (có ô tìm kiếm nhanh).
   - Hiển thị bảng tổng kết các ca học của học sinh trong tuần: Ngày, Giờ, Lớp, Môn, Giáo viên, Trạng thái điểm danh, Bài tập về nhà (`homework_assigned`, `homework_notes`), Nhận xét buổi học (`notes`).
   - **Tính năng Đinh (Hero Feature):** **Nút "Sao chép phiếu gửi Zalo" (Copy Zalo Summary Card)**:
     - Tạo mẫu tin nhắn Zalo chuẩn chỉnh, lịch sự, chuyên nghiệp, có emoji sinh động.
     - Trình bày rõ: Họ tên học sinh, Tuần học, Tình hình chuyên cần, Chi tiết các buổi học & nhận xét bài tập về nhà của thầy cô.
     - Bấm 1 chạm tự động copy vào Clipboard kèm thông báo Toast.

---

## 2. Tiêu chí nghiệm thu (Acceptance Criteria - AC)

- [x] **AC-1 (Bộ chọn Tuần chuyên dụng - Week Picker):**
  - Cho phép chuyển đổi nhanh: "Tuần này", "Tuần trước", hoặc chọn tuần bất kỳ trong năm với ngày bắt đầu (Thứ 2) và ngày kết thúc (Chủ nhật) tự động tính toán chính xác.
- [x] **AC-2 (Báo cáo Tuần Toàn trung tâm):**
  - Hiển thị đầy đủ các thẻ KPI trọng yếu của tuần: Ca học, Lượt học sinh, Tỷ lệ chuyên cần (Present, Late, Excused, Absent).
  - Bảng thống kê tình hình từng lớp học trong tuần.
- [x] **AC-3 (Báo cáo Tuần Từng học sinh):**
  - Xem chi tiết tất cả các ca học trong tuần của học sinh đã chọn.
  - Hiển thị rõ: Trạng thái điểm danh (Có mặt, Muộn, Nghỉ phép, Nghỉ không phép), Bài tập về nhà (Hoàn thành / Chưa giao / Ghi chú BTVN), Nhận xét của giáo viên.
- [x] **AC-4 (Nút Copy Phiếu Tổng Kết Gửi Zalo):**
  - Nút bấm trực quan cạnh tên học sinh / bảng tổng kết.
  - Định dạng tin nhắn chuẩn tiếng Việt, có lời chào phụ huynh, tóm tắt chuyên cần, chi tiết từng buổi học và lời dặn dò của trung tâm.
  - Hỗ trợ xem trước (Preview) nội dung tin nhắn trước khi copy hoặc copy nhanh 1 chạm.
- [x] **AC-5 (Bảo vệ dữ liệu & Kiểm thử an toàn):**
  - Cơ sở dữ liệu sản xuất `backend/edumanager.db` tuyệt đối bất biến (Zero-Data-Loss).
  - Không phá vỡ chức năng báo cáo tiến độ học tập (`Student Progress Report`) hiện có.
  - Toàn bộ backend unit test mới phải pass 100% trên `edumanager_pytest.db`.

---

## 3. Bản đồ tác động kỹ thuật dự kiến (Technical Blast Radius)

### Backend
- `backend/app/routes/reports.py`:
  - Thêm endpoint `GET /reports/weekly/center` (tổng hợp tuần toàn trung tâm: KPIs, phân tích theo lớp/môn).
  - Thêm endpoint `GET /reports/weekly/student` (tổng hợp tuần của một học sinh: ca học, chuyên cần, BTVN, nhận xét).
- `backend/app/schemas/report.py`:
  - Khai báo các Pydantic schemas tương ứng (`WeeklyCenterReportResponse`, `WeeklyStudentReportResponse`).
- `backend/tests/test_weekly_reports.py`:
  - Viết bộ test cases kiểm thử logic tính toán theo tuần, biên ngày Thứ 2 - Chủ nhật, ca học bù, vắng có phép/không phép.

### Frontend
- `frontend/src/pages/Reports.tsx` hoặc component con mới:
  - Bổ sung tab / chế độ xem "Báo cáo theo tuần".
  - Week selector helper (`getWeekRange`, previous/next week navigation).
  - Component hiển thị KPI & Bảng lớp tuần trung tâm.
  - Component hiển thị Báo cáo học sinh theo tuần.
  - Modal hoặc popup xem trước & sao chép mẫu tin nhắn Zalo gửi phụ huynh.
- `frontend/src/api/client.ts`:
  - Bổ sung API client methods gọi endpoints báo cáo tuần.

---

## 4. Nhật ký tiến độ 4 Gate (Progress Tracker)

| Điểm kiểm soát | Trạng thái | Người thực hiện | Bằng chứng / Ghi chú |
|---|---|---|---|
| **Gate 0: Khởi tạo nhiệm vụ** | ✅ HOÀN THÀNH | Leader | Đã lập file `TASK-03-WEEKLY-SUMMARY-REPORTS.md` |
| **Gate 1: Duyệt Kế hoạch Kỹ thuật** | ✅ ĐÃ DUYỆT | Planner $\rightarrow$ Leader | Đã duyệt kế hoạch (2 phân hệ Toàn trung tâm & Từng học sinh + Phiếu Zalo) |
| **Gate 2: Duyệt Mã nguồn & Test nội bộ** | ✅ ĐÃ DUYỆT | Builder $\rightarrow$ Leader | Đã triển khai backend route, schemas, frontend panel & utils, 7 test cases |
| **Gate 3: Thẩm định Độc lập & QA** | ✅ ĐÃ NGHIỆM THU | Verifier $\rightarrow$ Leader | Sửa P1 race condition mountedRef; 607/607 pytest pass; SHA-256 edumanager.db bất biến; build exit 0; GUI pass toàn bộ |
| **Gate 4: Nghiệm thu Người dùng & Ghép Git**| ✅ ĐÃ GHÉP | Leader $\rightarrow$ Người dùng | Người dùng đã ra lệnh "ĐỒNG Ý GHÉP"; Leader đã commit Git |

---

## 5. Kế hoạch Kỹ thuật Chi tiết (Detailed Technical Plan) - Gate 1

### 5.1. Thiết kế Tiện ích Tính toán Tuần (Week Calculation Engine)

#### A. Chuẩn hóa Định dạng Tuần Học (ISO-8601 / Tuần Việt Nam)
Tại Việt Nam, tuần học tập và làm việc luôn bắt đầu từ **Thứ Hai** và kết thúc vào **Chủ Nhật**.
Hàm tiện ích `getWeekRange(referenceDate: Date)` sẽ chuẩn hóa mốc thời gian:
- Ngày Thứ Hai (Start of Week): `00:00:00`
- Ngày Chủ Nhật (End of Week): `23:59:59`

```typescript
export interface WeekRange {
  startDate: string;      // YYYY-MM-DD (Thứ Hai)
  endDate: string;        // YYYY-MM-DD (Chủ Nhật)
  weekNumber: number;     // Số thứ tự tuần trong năm (1 - 53)
  year: number;           // Năm
  displayRange: string;   // "10/11/2026 - 16/11/2026"
  label: string;          // "Tuần 46 (10/11/2026 - 16/11/2026)"
}

export function getWeekRange(dateInput: Date | string = new Date()): WeekRange {
  const d = new Date(dateInput);
  // Lấy Thứ Hai đầu tuần: getDay() = 0 (Chủ nhật) -> lùi 6 ngày; khác 0 -> lùi (day - 1) ngày
  const day = d.getDay();
  const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diffToMonday));
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  // Tính số thứ tự tuần ISO
  const target = new Date(monday.valueOf());
  const dayNr = (monday.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);

  const pad = (n: number) => String(n).padStart(2, '0');
  const formatISO = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const formatVN = (date: Date) => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

  return {
    startDate: formatISO(monday),
    endDate: formatISO(sunday),
    weekNumber,
    year: monday.getFullYear(),
    displayRange: `${formatVN(monday)} - ${formatVN(sunday)}`,
    label: `Tuần ${weekNumber} (${formatVN(monday)} - ${formatVN(sunday)})`,
  };
}
```

#### B. Thanh Điều hướng Tuần Nhanh (Quick Week Navigator)
Hỗ trợ 4 hành động chuyển tuần một chạm trên giao diện:
1. **"Tuần này" (Current Week):** Nhảy về tuần hiện tại chứa ngày hôm nay.
2. **"Tuần trước" (Last Week):** Lùi về tuần liền kề trước đó (`date - 7 days`).
3. **Mũi tên Trước / Sau ($\leftarrow / \rightarrow$):** Tăng/giảm 1 tuần (`$\pm$ 7 days`).
4. **Bộ chọn ngày tự do (DatePicker Snap):** Người dùng có thể click chọn bất kỳ ngày nào trong lịch, hệ thống sẽ tự động snap về cả tuần tương ứng chứa ngày đó.

---

### 5.2. Thiết kế Dữ liệu & Backend Endpoints (`reports.py` & schemas)

```mermaid
flowchart TD
    Client(["Client (Reports UI)"]) --> Router{"Route API Báo cáo Tuần"}
    
    Router -->|GET /reports/weekly/center| CenterHandler["Tổng hợp Toàn trung tâm:\n1. Quét Lesson trong [start_date, end_date]\n2. Thống kê ca học theo trạng thái\n3. Đếm Attendance theo 4 trạng thái\n4. Group by class_id tính chi tiết từng lớp"]
    
    Router -->|GET /reports/weekly/student| StudentHandler["Tổng hợp Từng học sinh:\n1. Kiểm tra quyền truy cập học sinh\n2. Lọc ca học qua LessonStudent hoặc Class\n3. Ghép điểm danh, BTVN, ghi chú bài học\n4. Tính tỷ lệ chuyên cần tuần"]
    
    CenterHandler --> CenterResp(["WeeklyCenterReportResponse"])
    StudentHandler --> StudentResp(["WeeklyStudentReportResponse"])
```

#### A. Cập nhật Schemas Pydantic (`backend/app/schemas/report.py`)
```python
class WeeklyAttendanceMetrics(BaseModel):
    total_records: int
    present: int
    late: int
    excused: int
    absent: int
    attendance_rate: Optional[float] = None  # (present + late) / total_records * 100

class WeeklyCenterClassSummary(BaseModel):
    class_id: int
    class_code: str
    class_name: str
    subject_name: Optional[str] = None
    teacher_name: Optional[str] = None
    total_lessons: int
    completed_lessons: int
    scheduled_lessons: int
    cancelled_lessons: int
    student_count: int
    attendance: WeeklyAttendanceMetrics

class WeeklyCenterReportResponse(BaseModel):
    start_date: str
    end_date: str
    total_lessons: int
    completed_lessons: int
    scheduled_lessons: int
    cancelled_lessons: int
    homework_assigned_count: int
    total_student_sessions: int
    attendance_overview: WeeklyAttendanceMetrics
    classes_breakdown: List[WeeklyCenterClassSummary]

class WeeklyStudentSessionItem(BaseModel):
    lesson_id: int
    date: str
    day_of_week: str          # "Thứ 2", "Thứ 3", ...
    time_str: str             # "18:00 - 19:30"
    class_name: str
    subject_name: Optional[str] = None
    teacher_name: Optional[str] = None
    lesson_status: str
    is_makeup: bool
    attendance_status: Optional[str] = None  # present, late, excused, absent, unrecorded
    attendance_notes: Optional[str] = None
    homework_assigned: bool = False
    homework_notes: Optional[str] = None
    lesson_notes: Optional[str] = None

class WeeklyStudentReportResponse(BaseModel):
    student_id: int
    student_name: str
    student_code: str
    grade: Optional[int] = None
    parent_name: Optional[str] = None
    parent_phone: Optional[str] = None
    student_phone: Optional[str] = None
    start_date: str
    end_date: str
    week_label: str
    attendance_summary: WeeklyAttendanceMetrics
    homework_assigned_count: int
    sessions: List[WeeklyStudentSessionItem]
```

#### B. Đặc tả Endpoint 1: `GET /reports/weekly/center`
- **Mục đích:** Cung cấp bức tranh toàn cảnh về hoạt động giảng dạy, ca học và chuyên cần của cả trung tâm trong tuần.
- **Tham số:** `start_date: date`, `end_date: date`.
- **Logic thực thi:**
  1. Lọc `Lesson.deleted_at.is_(None), Lesson.date >= start_date, Lesson.date <= end_date`.
  2. Áp dụng `teacher_lesson_filter` để đảm bảo phân quyền người dùng (Role-Based Access Control).
  3. Tổng hợp số ca học theo trạng thái (`completed`, `scheduled`, `cancelled`).
  4. Quét `Attendance` của toàn bộ các ca học trong tuần $\rightarrow$ Tính số lượng `present`, `late`, `excused`, `absent` và tỷ lệ chuyên cần toàn trung tâm.
  5. Phân nhóm theo `class_id`: Tính số ca học, sĩ số, và tỷ lệ chuyên cần của từng lớp học diễn ra trong tuần.

#### C. Đặc tả Endpoint 2: `GET /reports/weekly/student`
- **Mục đích:** Cung cấp thông tin chi tiết từng ca học, bài tập về nhà và nhận xét của một học sinh trong tuần để xuất phiếu gửi phụ huynh.
- **Tham số:** `student_id: int`, `start_date: date`, `end_date: date`.
- **Logic thực thi:**
  1. Kiểm tra quyền truy cập học sinh (`ensure_teacher_student_access`).
  2. Xác định các ca học trong tuần mà học sinh tham gia:
     - Học sinh có trong `LessonStudent` active; HOẶC
     - Ca học thường của lớp học mà học sinh đang ghi danh active (`StudentClass.status == 'active'` và `Lesson.makeup_for_lesson_id.is_(None)`).
  3. Ghép nối dữ liệu: Trạng thái điểm danh (`Attendance`), Bài tập về nhà (`homework_assigned`, `homework_notes`), Nhận xét ca học (`Lesson.notes`).
  4. Trả về cấu trúc danh sách ca học sắp xếp theo thứ tự thời gian (`date ASC, start_time ASC`).

---

### 5.3. Thiết kế Giao diện Người dùng (UI/UX Breakdown)

#### A. Tích hợp Tab Báo Cáo Tuần trên `Reports.tsx`
- Bổ sung tab thứ 3 trên thanh điều hướng đầu trang `Reports.tsx`:
  - Tab 1: **Tổng quan trung tâm** (Báo cáo tháng & tài chính)
  - Tab 2: 👉 **Báo cáo theo tuần (Tuần này)** *(Mới)*
  - Tab 3: **Tiến độ học sinh** (Lịch sử dài hạn)
- Bên trong Tab Báo Cáo Theo Tuần:
  - **Thanh công cụ Tuần chuyên dụng:**
    - Nút "Tuần này", "Tuần trước", Previous ($\leftarrow$), Next ($\rightarrow$).
    - Nhãn tuần nổi bật: `Tuần 46 (10/11/2026 - 16/11/2026)`.
    - Bộ chọn chuyển đổi 2 phân hệ: `[ Toàn trung tâm | Từng học sinh & Phiếu Zalo ]`.

#### B. Phân hệ 1: Toàn Trung Tâm Theo Tuần
1. **Khối Thẻ KPI Tổng quan (Stat Cards):**
   - 🔵 **Tổng ca học:** Số ca trong tuần (Phân tách: X đã học, Y dự kiến, Z đã hủy).
   - 🟢 **Tỷ lệ chuyên cần:** `% Có mặt + Đi trễ` (với thanh tiến trình màu sắc).
   - 🟣 **Tổng lượt học:** Tổng lượt học sinh đến lớp trong tuần.
   - 🟠 **Bài tập về nhà:** Số ca có giao bài tập & ghi chú kiểm tra.
2. **Bảng Thống kê Tình hình Lớp học Trong Tuần:**
   - Cột: Lớp học, Môn học, Giáo viên, Số ca học, Sĩ số, Tỷ lệ chuyên cần, Trạng thái.

#### C. Phân hệ 2: Từng Học Sinh & Phiếu Báo Cáo Zalo (Hero Feature)
1. **Thanh chọn học sinh:**
   - Ô tìm kiếm nhanh (Search-as-you-type) theo tên hoặc mã học sinh.
   - Dropdown chọn học sinh nhanh chóng.
2. **Khối Thẻ Chuyên Cần Cá Nhân:**
   - Hiển thị nhanh số buổi: Có mặt (Xanh lá), Đi trễ (Vàng), Có phép (Xanh dương), Vắng không phép (Đỏ).
3. **Bảng Chi tiết Diễn biến Học tập Tuần:**
   - Cột: Thứ & Ngày, Giờ học, Lớp & Môn, Giáo viên, Điểm danh, Bài tập về nhà (BTVN), Nhận xét của thầy cô.
4. **Nút "Sao chép phiếu gửi Zalo" (Copy Zalo Summary Card):**
   - Đặt nổi bật ngay cạnh tiêu đề học sinh (màu xanh thương hiệu Zalo, icon Copy/Message).
   - Khi click: Mở Modal xem trước nội dung tin nhắn.

#### D. Mẫu Định dạng Tin nhắn Zalo Chuẩn mực
Mẫu tin nhắn được thiết kế chỉn chu, có emoji sinh động, bố cục 3 phần rõ ràng:

```text
🌟 BÁO CÁO HỌC TẬP THEO TUẦN 🌟
(Tuần 46: Từ 10/11/2026 đến 16/11/2026)

Kính gửi: Quý Phụ huynh em Nguyễn Văn A (Mã HS: HS042)
Trung tâm xin gửi thông báo tình hình học tập tuần qua của con:

📊 1. TỔNG QUAN CHUYÊN CẦN
• Tổng số ca học: 3 ca
• Điểm danh: Có mặt 3/3 ca (100% chuyên cần) ✅
• Vắng có phép: 0 buổi | Vắng không phép: 0 buổi

📝 2. CHI TIẾT CÁC CA HỌC & BÀI TẬP VỀ NHÀ
📅 Thứ Ba (10/11/2026) | 18:00 - 19:30
• Lớp: Toán 9 Nâng Cao - Thầy Nam
• Điểm danh: Có mặt ✅
• Bài tập về nhà: Đã hoàn thành tốt các bài đại số 📚
• Nhận xét: Con tiếp thu nhanh, tích cực phát biểu xây dựng bài.

📅 Thứ Năm (12/11/2026) | 19:30 - 21:00
• Lớp: Tiếng Anh 9 - Cô Linh
• Điểm danh: Có mặt ✅
• Bài tập về nhà: Cần làm thêm bài đọc Unit 5 📖
• Nhận xét: Ngữ pháp chắc, cần rèn thêm từ vựng nâng cao.

📅 Thứ Bảy (14/11/2026) | 15:00 - 16:30
• Lớp: Vật Lý 9 - Thầy Hùng
• Điểm danh: Đi trễ 10 phút ⏰
• Bài tập về nhà: Đã nộp bài đầy đủ ✍️
• Nhận xét: Hiểu bài, thao tác giải bài tập nhanh nhẹn.

💌 3. LỜI NHẮN TỪ TRUNG TÂM
Kính mong Quý Phụ huynh tiếp tục đồng hành và nhắc nhở con ôn tập bài vở tuần tới.
Nếu có bất kỳ thắc mắc nào, Phụ huynh vui lòng phản hồi qua Zalo này để trung tâm hỗ trợ kịp thời!
Xin chân thành cảm ơn Quý Phụ huynh!
```

- **Cơ chế tương tác 1-Click Copy:**
  - Nút **"Sao chép ngay"**: Tự động copy văn bản vào Clipboard qua `navigator.clipboard.writeText`.
  - Hiển thị Toast thông báo: *"Đã sao chép phiếu báo cáo tuần của em Nguyễn Văn A vào Clipboard!"*.
  - Cho phép người dùng chỉnh sửa trực tiếp nội dung trong ô `textarea` của modal xem trước trước khi bấm copy nếu cần bổ sung lời nhắn riêng.

---

### 5.4. Trình tự Triển khai (Step-by-Step Implementation Flow)

| Bước | Phân hệ | File thực hiện | Nhiệm vụ cụ thể |
|---|---|---|---|
| **B-1** | Backend Schemas | `backend/app/schemas/report.py` | Định nghĩa các schemas cho báo cáo tuần toàn trung tâm và từng học sinh. |
| **B-2** | Backend Routes | `backend/app/routes/reports.py` | Triển khai 2 endpoints: `GET /reports/weekly/center` và `GET /reports/weekly/student`. |
| **B-3** | Backend QA | `backend/tests/test_weekly_reports.py` | Viết 7 test cases kiểm thử độc lập trên DB sandbox `edumanager_pytest.db`. |
| **B-4** | Frontend Client | `frontend/src/api/client.ts` | Bổ sung hàm gọi API `getWeeklyCenterReport` và `getWeeklyStudentReport`. |
| **B-5** | Frontend Helpers| `frontend/src/features/reports/weeklyReportUtils.ts` | Triển khai tiện ích `getWeekRange` và hàm định dạng mẫu tin nhắn Zalo `buildZaloWeeklyNotice`. |
| **B-6** | Frontend UI | `frontend/src/pages/Reports.tsx` | Xây dựng Tab "Báo cáo theo tuần", giao diện KPI trung tâm, bảng học sinh, modal xem trước & nút sao chép Zalo. |

---

### 5.5. Chiến lược Kiểm thử & Bảo vệ Dữ liệu (Test Strategy & Zero Data Loss)

#### A. Danh mục 7 Kịch bản Kiểm thử Backend (`backend/tests/test_weekly_reports.py`)
1. `test_weekly_center_report_kpis`: Kiểm tra tổng số ca học, số ca hoàn thành/dự kiến/hủy và tỷ lệ chuyên cần trung tâm.
2. `test_weekly_center_report_class_breakdown`: Kiểm tra tính toán phân tích chính xác theo từng lớp học trong tuần.
3. `test_weekly_center_report_date_boundary`: Kiểm tra chặt chẽ ranh giới Thứ Hai 00:00 $\rightarrow$ Chủ Nhật 23:59 (các buổi trước Thứ Hai hoặc sau Chủ Nhật tuyệt đối không bị tính lẫn).
4. `test_weekly_student_report_details`: Kiểm tra chi tiết từng ca học, điểm danh, bài tập về nhà và nhận xét của học sinh.
5. `test_weekly_student_report_makeup_isolation`: Ca học bù của học sinh khác trong cùng lớp không hiển thị trong báo cáo của học sinh này.
6. `test_weekly_student_report_inactive_or_deleted_student`: Xử lý học sinh thôi học hoặc bị xóa mềm không tạo báo cáo sai lệch.
7. `test_weekly_reports_permission_scope`: Đảm bảo giáo viên bị giới hạn phạm vi truy cập theo đúng lớp/học sinh được phân công.

#### B. Kỷ luật Bảo vệ Database Tuyệt đối (Zero-Data-Loss Harness)
- Biến môi trường bắt buộc: `DATABASE_URL=sqlite:///./edumanager_pytest.db` cho toàn bộ quá trình kiểm thử tự động.
- Đối soát mã băm SHA-256 của `backend/edumanager.db` trước và sau test run, cam kết 0% biến động dữ liệu sản xuất.
- Không can thiệp hoặc làm gián đoạn các tính năng báo cáo tiến độ học tập (`StudentProgressReport`) hiện hữu.

