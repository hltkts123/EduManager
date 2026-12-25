# TASK-01: Chốt Học Phí Ngày 20 Hàng Tháng (Tính Cả Tháng + Dự Tính Buổi Tương Lai + Bù Trừ Vắng Có Phép)

- **Mã nhiệm vụ:** `TASK-01`
- **Phân hệ:** Quản lý Học phí & Hóa đơn (`tuition`, `attendance`, `billing`)
- **Trạng thái:** Gate 4 (Đã hoàn thành & Đã ghép / Completed & Merged)
- **Ngày khởi tạo:** 2026-11-04
- **Đầu mối điều phối:** Leader

---

## 1. Bối cảnh & Mục tiêu nghiệp vụ (Business Context)

### 1.1. Nỗi đau hiện tại (Current Pain Point)
- Tại trung tâm, quy trình thực tế là **chốt học phí vào ngày 20 hàng tháng** và phát phiếu thu/thông báo học phí cho phụ huynh đóng tiền cho trọn vẹn cả tháng đó.
- Tuy nhiên, hệ thống hiện tại trong `calculate_student_tuition` (`backend/app/services/tuition_calculator.py`) và `_invoice_charge_details` (`backend/app/routes/tuition_shared.py`) chỉ đếm các buổi có điểm danh (`present`, `late`) với điều kiện `Lesson.date <= date.today()`.
- Do đó, nếu chốt vào ngày 20, các lớp thu theo ca/buổi (`per_session`) hoặc theo tiết (`per_period`) chỉ ghi nhận từ ngày 01 đến ngày 20 (bị hụt 10-11 ngày cuối tháng). Nếu chuyển sang chế độ cố định tháng (`monthly`) thì lại mất tính năng linh hoạt theo số buổi thực học của học sinh.
- Phụ huynh khi thanh toán trước cả tháng thường có thắc mắc: *"Nếu những ngày cuối tháng sau ngày 20 con tôi bị ốm/nghỉ có phép thì tiền đó xử lý thế nào?"*. Hiện tại chưa có cơ chế tự động đối soát khấu trừ (deduction/credit) buổi vắng có phép của tháng trước vào kỳ thu học phí tháng sau.

### 1.2. Mục tiêu giải pháp (Target Objective)
Xây dựng tính năng **Chốt học phí ngày 20 (Tính cả tháng)** theo công thức 3 thành phần:
$$\text{Học phí kỳ này} = \text{Tiền các buổi đã học (01 } \rightarrow \text{ 20)} + \text{Tiền các buổi dự kiến (21 } \rightarrow \text{ cuối tháng)} - \text{Tiền hoàn/khấu trừ vắng có phép tháng trước}$$

1. **Phần 1 - Buổi đã học thực tế (Actual Sessions, 01 -> 20):**
   - Lấy theo điểm danh thực tế (`Attendance.status` $\in$ `['present', 'late']`).
2. **Phần 2 - Buổi dự kiến tương lai (Projected Sessions, 21 -> cuối tháng):**
   - Quét lịch học đã xếp (`Lesson` của lớp, trạng thái hoạt động, không bị huỷ `status != 'cancelled'`).
   - Lọc các buổi mà học sinh có tên trong danh sách (`LessonStudent` hoặc `StudentClass`).
3. **Phần 3 - Tự động đối soát & bù trừ vắng có phép tháng trước (Excused Absences Deduction):**
   - Tự động rà soát kỳ trước (đặc biệt là giai đoạn 21 đến cuối tháng trước đã từng được tính dự kiến và đã thanh toán/lên hóa đơn).
   - Nếu trong thực tế học sinh đó được ghi nhận điểm danh `excused` (vắng có phép) ở các buổi đó: hệ thống tự động tính thành một khoản giảm trừ (deduction) trên hóa đơn tháng này kèm diễn giải minh bạch.

---

## 2. Tiêu chí nghiệm thu (Acceptance Criteria - AC)

- [ ] **AC-1 (Tính toán hỗn hợp chuẩn xác):** Khi kích hoạt chế độ "Chốt học phí ngày 20" cho kỳ `YYYY-MM`:
  - Đếm chính xác số buổi/tiết thực tế đã học từ ngày 01 đến ngày 20.
  - Đếm chính xác số buổi/tiết dự kiến theo thời khóa biểu từ ngày 21 đến ngày cuối cùng của tháng.
  - Tổng số tiền = $(\text{Số buổi thực tế} + \text{Số buổi dự kiến}) \times \text{Đơn giá}$.
- [ ] **AC-2 (Tự động bù trừ vắng có phép):** Tự động phát hiện các buổi vắng có phép (`excused`) trong giai đoạn dự kiến của tháng trước ($M-1$) mà chưa được hoàn/khấu trừ, tự động đưa vào mục giảm giá/khấu trừ (`discount` hoặc dòng deduction riêng) của hóa đơn tháng này.
- [ ] **AC-3 (Bảng kê minh bạch - Charge Breakdown):** Popup xem chi tiết hóa đơn (`TuitionModals.tsx` / `_invoice_charge_details`) và phiếu học phí in/gửi Zalo hiển thị chi tiết 3 nhóm:
  1. Các buổi đã học (ngày, giờ, trạng thái điểm danh: Có mặt/Đi trễ).
  2. Các buổi dự kiến (ngày, giờ, ghi chú: Dự kiến theo thời khóa biểu).
  3. Các buổi được khấu trừ từ tháng trước (ngày nghỉ có phép, số tiền được giảm trừ).
- [ ] **AC-4 (Tương thích ngược & An toàn):** Chế độ tính toán bình thường (tính đến ngày hiện tại) và hình thức học phí cố định (`monthly`) vẫn hoạt động hoàn hảo, không bị ảnh hưởng.
- [ ] **AC-5 (Bảo vệ cơ sở dữ liệu - Zero Data Loss):** Cơ sở dữ liệu sản xuất `backend/edumanager.db` tuyệt đối không bị thay đổi trong quá trình test. Toàn bộ test suite hồi quy (577+ tests) và các test mới phải pass 100% trên DB sandbox (`edumanager_pytest.db`).

---

## 3. Bản đồ tác động kỹ thuật dự kiến (Technical Blast Radius)

### Backend
- `backend/app/services/tuition_calculator.py`:
  - Bổ sung hàm hoặc tham số mở rộng cho `calculate_student_tuition` hỗ trợ mode `projection_cutoff_day=20`.
  - Logic tính buổi dự kiến tương lai (dựa trên `Lesson` và `LessonStudent`).
  - Logic đối soát các buổi vắng có phép `excused` của tháng trước cần bù trừ.
- `backend/app/routes/tuition_billing.py` & `backend/app/routes/tuition_shared.py`:
  - Bổ sung hỗ trợ tùy chọn `cutoff_day` hoặc `billing_mode` trong API preview & create hóa đơn (cá nhân và bulk).
  - Cập nhật hàm `_invoice_charge_details` để trả về cấu trúc breakdown rõ ràng (Actual, Projected, Deduction).
- `backend/app/schemas/tuition.py`:
  - Cập nhật request/response schemas tương ứng.
- `backend/tests/test_tuition_projection.py`:
  - Viết bộ test case độc lập kiểm thử toàn diện mọi tình huống: ngày thường, ngày lễ/huỷ buổi, học sinh nghỉ có phép, học sinh nghỉ không phép, học phí theo buổi vs theo tiết.

### Frontend
- `frontend/src/features/tuition/TuitionModals.tsx` & `frontend/src/pages/Tuition.tsx`:
  - Thêm tùy chọn chọn chế độ tính: "Chuẩn (Đến hôm nay)" vs "Chốt ngày 20 (Cả tháng + Dự tính)".
  - Hiển thị badge / cột ghi chú buổi dự kiến và khoản khấu trừ trong modal Preview và Chi tiết hóa đơn.
- `frontend/src/features/tuition/tuitionUtils.ts`:
  - Bổ sung định dạng mẫu tin nhắn học phí có hiển thị chi tiết buổi dự tính và khấu trừ.

---

## 4. Nhật ký tiến độ 4 Gate (Progress Tracker)

| Điểm kiểm soát | Trạng thái | Người thực hiện | Bằng chứng / Ghi chú |
|---|---|---|---|
| **Gate 0: Khởi tạo nhiệm vụ** | ✅ HOÀN THÀNH | Leader | Đã lập file `TASK-01-TUITION-PROJECTION.md` |
| **Gate 1: Duyệt Kế hoạch Kỹ thuật** | ✅ ĐÃ DUYỆT | Planner $\rightarrow$ Leader | Đã duyệt bản Kế hoạch chi tiết (Chiến lược Zero-Schema-Change) |
| **Gate 2: Duyệt Mã nguồn & Test nội bộ** | ✅ ĐÃ DUYỆT | Builder $\rightarrow$ Leader | Đã code xong core + API + UI; 12 unit tests pass |
| **Gate 3: Thẩm định Độc lập & QA** | ✅ ĐÃ NGHIỆM THU | Verifier $\rightarrow$ Leader | Verifier nghiệm thu lần 2: ĐẠT. Sửa lỗi P1 modal toolbar; npm run build exit 0; SHA-256 edumanager.db bất biến |
| **Gate 4: Nghiệm thu Người dùng & Ghép Git**| ✅ ĐÃ GHÉP | Leader $\rightarrow$ Người dùng | Người dùng đã ra lệnh "ĐỒNG Ý GHÉP"; Leader đã commit Git |

---

## 5. Kế hoạch Kỹ thuật Chi tiết (Detailed Technical Plan) - Gate 1

### 5.1. Kiến trúc Thuật toán Lõi (Core Calculation Engine)

#### A. Hiện trạng phân tích
Hàm `calculate_student_tuition` trong `backend/app/services/tuition_calculator.py` hiện tại:
- Lọc `Lesson.date <= date.today()` và chỉ tính các buổi có điểm danh `present` hoặc `late`.
- Khi chốt học phí vào ngày 20 hàng tháng:
  - Nếu hôm nay là ngày 20: Hệ thống hoàn toàn bỏ qua khoảng thời gian từ ngày 21 đến ngày cuối tháng (hụt 10-11 ngày học).
  - Không có cơ chế đối soát các buổi học sinh nghỉ có phép (`excused`) trong giai đoạn dự kiến của tháng trước ($M-1$) đã từng đóng tiền.
- Khi người dùng mở trang danh sách học phí, hàm `sync_tuition_for_period` chạy tự động và gọi `calculate_student_tuition` mà không có ngữ cảnh "Chốt ngày 20", dẫn đến nguy cơ ghi đè và làm mất dữ liệu dự tính.

#### B. Thiết kế Thuật toán Chốt ngày 20 (3 Giai đoạn)
Quy trình tính toán khi tham số `cutoff_day=20` (hoặc cấu hình tương đương) được kích hoạt:

```mermaid
flowchart TD
    Start(["Bắt đầu tính học phí (Kỳ M, Cutoff = 20)"]) --> CheckFeeType{"Loại học phí của lớp?"}
    
    CheckFeeType -->|monthly| MonthlyCalc["Tính cố định 1 tháng\n(Không đếm số buổi)"]
    CheckFeeType -->|per_session / per_period| P1["Giai đoạn 1 (01 -> 20):\nĐếm buổi thực tế có mặt/đi trễ\n(Attendance in ['present', 'late'])"]
    
    P1 --> P2["Giai đoạn 2 (21 -> Cuối tháng M):\nQuét TKB Lesson active, không bị huỷ\nHọc sinh có tên trong LessonStudent hoặc Class"]
    
    P2 --> P3["Giai đoạn 3 (Đối soát tháng M-1):\nTìm các buổi dự kiến 21 -> cuối tháng trước\nmà thực tế điểm danh là 'excused'\nchưa từng được khấu trừ"]
    
    MonthlyCalc --> SumUp
    P3 --> SumUp["Tổng hợp tài chính:\nbase_amount = Tiền thực tế + Tiền dự tính\ndiscount = Tiền khấu trừ vắng có phép\ntotal_due = base_amount - discount"]
    
    SumUp --> Finish(["Xuất kết quả & Lưu vết Metadata"])
```

##### 1. Giai đoạn 1 (Thực tế: Ngày 01 $\rightarrow$ Cutoff Date):
- Xác định khoảng ngày: `start_date` ($01/M$) $\rightarrow$ `cutoff_date` ($\min(20, \text{last\_day})/M$).
- Lấy các `Lesson` thuộc lớp:
  - `Lesson.deleted_at.is_(None)`
  - `Lesson.status != 'cancelled'`
  - `Lesson.date >= start_date` và `Lesson.date <= cutoff_date`
  - Đã có điểm danh `Attendance.status.in_(["present", "late"])` của học sinh (`Attendance.deleted_at.is_(None)`).
  - Loại trừ orphan makeup lesson (bản ghi học bù có bài học gốc bị xoá).
- Tính ra: `actual_units` (số buổi hoặc số tiết thực tế).

##### 2. Giai đoạn 2 (Dự kiến: Ngày Cutoff + 1 $\rightarrow$ Cuối tháng):
- Xác định khoảng ngày: `cutoff_date + 1 day` $\rightarrow$ `end_date` (ngày cuối cùng của tháng $M$).
- Lấy các `Lesson` thuộc lớp:
  - `Lesson.deleted_at.is_(None)`
  - `Lesson.status != 'cancelled'`
  - `Lesson.date > cutoff_date` và `Lesson.date <= end_date`
- Điều kiện học sinh thuộc buổi học dự kiến:
  - Trường hợp buổi thường: Học sinh có trong `LessonStudent` active HOẶC đang có ghi danh hoạt động `StudentClass.status == 'active'`.
  - Trường hợp buổi bù (`makeup_for_lesson_id is not None`): Bắt buộc học sinh phải có tên cụ thể trong `LessonStudent`.
  - Ngoại lệ an toàn: Nếu buổi học tương lai đó đã có điểm danh trước với trạng thái `absent` hoặc `excused` (ví dụ phụ huynh đã xin nghỉ phép trước), buổi đó sẽ bị loại trừ khỏi danh sách dự kiến.
- Tính ra: `projected_units` (số buổi hoặc số tiết dự kiến).

##### 3. Giai đoạn 3 (Khấu trừ vắng có phép tháng trước):
- Xác định kỳ trước: Tháng $M-1$ (Nếu $M$ là tháng 1 thì $M-1$ là tháng 12 năm trước).
- Kiểm tra điều kiện tiên quyết: Học sinh phải có hóa đơn active kỳ $M-1$ của lớp này (`TuitionInvoice` tồn tại, `deleted_at.is_(None)`).
- Quét các buổi học của lớp từ ngày $21$ đến ngày cuối cùng của tháng $M-1$:
  - Học sinh có điểm danh thực tế là `Attendance.status == 'excused'`.
  - Tính vị thế khấu trừ: Buổi học này **CHƯA TỪNG** được ghi nhận khấu trừ trong bất kỳ hóa đơn nào của học sinh (được xác thực thông qua tag metadata `deducted_lesson_ids` trên các hóa đơn trước đó).
- Tính ra: `deducted_units` (số buổi hoặc số tiết nghỉ có phép được hoàn trả) $\rightarrow$ `deduction_amount = deducted_units * unit_price`.

##### 4. Công thức tổng hợp tài chính:
$$\text{base\_amount} = (\text{actual\_units} + \text{projected\_units}) \times \text{unit\_price}$$
$$\text{discount} = \text{deduction\_amount} + \text{custom\_discount}$$
$$\text{total\_due} = \max(0.0, \text{base\_amount} - \text{discount} + \text{surcharge})$$

#### C. Cơ chế Bảo vệ Đồng bộ (Anti-Overwrite Protection)
Để ngăn chặn `sync_tuition_for_period` và `sync_student_tuition_invoice` tự ý ghi đè hóa đơn chốt ngày 20 thành hóa đơn thường khi người dùng truy cập trang Học phí:
- Hóa đơn chốt ngày 20 được gắn nhận diện chuẩn trong `notes`: `[CHOT_NGAY_20:cutoff=20,actual=...,proj=...,deduct=...,deducted_ids=...]`.
- Trong hàm `sync_student_tuition_invoice`: Nếu phát hiện hóa đơn hiện tại có tag `[CHOT_NGAY_20]`, hàm đồng bộ sẽ gọi `calculate_student_tuition` với tham số `cutoff_day=20` thay vì tính theo chế độ thường.
- Đảm bảo nếu điểm danh của các ngày 01 $\rightarrow$ 20 có thay đổi thì hóa đơn vẫn được cập nhật phần thực tế, trong khi phần dự kiến và phần khấu trừ vẫn được bảo toàn trọn vẹn.

---

### 5.2. Thiết kế Dữ liệu & Giao diện Lập trình (Data & API Contract)

#### A. Quyết định Kiến trúc: Zero-Schema-Change
- **Phân tích so sánh:**
  - *Phương án Mở rộng Bảng SQLite:* Thêm cột `cutoff_day`, `projected_amount`, `deduction_amount` yêu cầu chạy migration Alembic trên cơ sở dữ liệu sản xuất. Rủi ro xung đột môi trường hoặc lỗi schema SQLite.
  - *Phương án Zero-Schema-Change (Được chọn):* 
    - Tận dụng `TuitionInvoice.base_amount` chứa tổng tiền thực tế + dự kiến.
    - Tận dụng `TuitionInvoice.discount` chứa số tiền khấu trừ vắng có phép tháng trước.
    - Tận dụng `TuitionInvoice.notes` lưu trữ tag metadata có cấu trúc:
      `[CHOT_NGAY_20:cutoff=20,actual=6,proj=3,deduct=1,deducted_ids=101] Tự động chốt ngày 20 (6 buổi đã học + 3 buổi dự kiến - 1 buổi nghỉ có phép T10)`
- **Kết luận:** Phương án Zero-Schema-Change bảo vệ 100% tính toàn vẹn của database, tương thích ngược tuyệt đối với mọi báo cáo doanh thu, công nợ, in phiếu thu và 577+ tests hiện hữu.

#### B. Cập nhật Schemas Pydantic (`backend/app/schemas/tuition.py` & `tuition_shared.py`)
1. **`BulkPreviewRequest`:**
   ```python
   class BulkPreviewRequest(BaseModel):
       period: str
       class_id: Optional[int] = None
       base_amount: Optional[float] = None
       due_date: Optional[date] = None
       cutoff_day: Optional[int] = None # None: Chuẩn (đến nay); 20: Chốt ngày 20
   ```
2. **`BulkPreviewItem`:**
   ```python
   class BulkPreviewItem(BaseModel):
       ...
       actual_count: Optional[int] = None
       projected_count: Optional[int] = None
       deducted_count: Optional[int] = None
       deduction_amount: Optional[float] = 0.0
       billing_mode: Optional[str] = "standard" # "standard" | "cutoff_20"
   ```
3. **`InvoiceBulkCreate`:**
   ```python
   class InvoiceBulkCreate(BaseModel):
       class_id: Optional[int] = None
       period: str
       base_amount: Optional[float] = None
       amount: Optional[float] = None
       due_date: Optional[date] = None
       notes: Optional[str] = None
       cutoff_day: Optional[int] = None # Hỗ trợ nhận cutoff_day từ modal
   ```
4. **`InvoiceCreate`:**
   ```python
   class InvoiceCreate(InvoiceBase):
       cutoff_day: Optional[int] = None
   ```

#### C. Nâng cấp Bảng kê Chi tiết Hóa đơn (`_invoice_charge_details` trong `tuition_shared.py`)
Khi mở xem chi tiết hóa đơn hoặc xuất báo cáo:
- Đọc tag metadata trong `invoice.notes`. Nếu có `[CHOT_NGAY_20]`:
  - Quét danh sách các buổi từ 01 đến 20 $\rightarrow$ gán `category: "actual"`.
  - Quét danh sách các buổi từ 21 đến cuối tháng $\rightarrow$ gán `category: "projected"`, `attendance_status: "projected"`, `note: "Dự kiến theo TKB"`.
  - Lấy danh sách các buổi được khấu trừ từ `deducted_ids` $\rightarrow$ gán `category: "deduction"`, `attendance_status: "excused"`, `amount: -unit_price * periods`, `note: f"Khấu trừ vắng có phép kỳ {prev_period}"`.
- Cấu trúc trả về mở rộng:
  ```json
  {
    "fee_type": "per_session",
    "unit_price": 100000.0,
    "billing_mode": "cutoff_20",
    "actual_count": 6,
    "projected_count": 3,
    "deducted_count": 1,
    "actual_amount": 600000.0,
    "projected_amount": 300000.0,
    "deduction_amount": 100000.0,
    "charge_details": [
      {
        "lesson_id": 101,
        "date": "2026-11-03",
        "time": "18:00 - 19:30",
        "attendance_status": "present",
        "periods": 1,
        "amount": 100000.0,
        "is_chargeable": true,
        "category": "actual"
      },
      {
        "lesson_id": 108,
        "date": "2026-11-24",
        "time": "18:00 - 19:30",
        "attendance_status": "projected",
        "periods": 1,
        "amount": 100000.0,
        "is_chargeable": true,
        "category": "projected",
        "note": "Dự kiến theo TKB"
      },
      {
        "lesson_id": 95,
        "date": "2026-10-27",
        "time": "18:00 - 19:30",
        "attendance_status": "excused",
        "periods": 1,
        "amount": -100000.0,
        "is_chargeable": true,
        "category": "deduction",
        "note": "Khấu trừ vắng có phép T10/2026"
      }
    ],
    "billing_note": "Chốt học phí ngày 20: Gồm 6 buổi đã học, 3 buổi dự kiến và giảm trừ 1 buổi nghỉ có phép tháng trước."
  }
  ```

---

### 5.3. Thiết kế Giao diện Người dùng (UI/UX Breakdown)

#### A. Modal Tạo học phí hàng loạt (`BulkInvoiceModal` trong `TuitionModals.tsx`)
- **Bộ chọn Chế độ Chốt Học phí:**
  - Bổ sung Radio/Select ngay dưới ô chọn Kỳ thu phí:
    - 🔵 `Chốt ngày 20 (Tính cả tháng + Dự tính + Khấu trừ vắng phép)` (Mặc định khuyến nghị).
    - ⚪ `Chuẩn (Chỉ tính các buổi đã điểm danh đến hiện tại)`.
  - Hộp chú giải nghiệp vụ (Info Card): Giải thích ngắn gọn cơ chế 3 bước minh bạch để kế toán nắm bắt ngay trên màn hình.
- **Bảng Preview Học phí (`BulkPreview`):**
  - Bổ sung cột hoặc badge hiển thị rõ cơ cấu: `6 thực tế + 3 dự kiến (-1 khấu trừ)`.
  - Hiển thị rõ tổng tiền sau khi đã trừ khoản hoàn tiền tháng trước.

#### B. Modal Chi tiết Học phí (`TuitionDetailModal` trong `TuitionModals.tsx`)
- Phân tách danh sách ca học thành 3 nhóm rõ rệt với màu sắc nhận diện:
  - 🟢 **Buổi đã học (01 $\rightarrow$ 20):** Badge xanh lá/xanh dương, trạng thái điểm danh thực tế.
  - 🟣 **Buổi dự kiến (21 $\rightarrow$ cuối tháng):** Badge tím với nhãn *"Dự kiến theo TKB"*.
  - 🟠 **Khấu trừ tháng trước:** Badge cam/đỏ mờ, hiển thị số tiền âm (ví dụ: `-100.000 đ`) với lý do *"Nghỉ có phép ngày dd/mm"*.
- Khối tóm tắt tài chính 3 dòng:
  - Tiền buổi đã học: `600.000 đ`
  - Tiền buổi dự kiến: `+ 300.000 đ`
  - Khấu trừ nghỉ có phép kỳ trước: `- 100.000 đ`
  - **Tổng học phí phải thu: 800.000 đ**

#### C. Mẫu thông báo gửi phụ huynh (`tuitionUtils.ts`)
- Cập nhật hàm `buildTuitionNotice` và `renderTuitionTemplate`:
  - Tự động bổ sung các dòng chi tiết:
    - `+ Số buổi đã học: X buổi`
    - `+ Số buổi dự kiến đến hết tháng: Y buổi`
    - `+ Khấu trừ Z buổi nghỉ có phép tháng trước: -... đ`
  - Giúp phụ huynh nắm rõ từng đồng học phí, loại bỏ hoàn toàn băn khoăn khi đóng tiền trước cả tháng.

---

### 5.4. Trình tự Triển khai (Step-by-Step Implementation Flow)

| Bước | Phân hệ | File thực hiện | Nhiệm vụ cụ thể |
|---|---|---|---|
| **B-1** | Backend Core | `backend/app/services/tuition_calculator.py` | Bổ sung logic `cutoff_day`, query Phase 1 (actual), Phase 2 (projected), Phase 3 (deduction); cập nhật `sync_student_tuition_invoice`. |
| **B-2** | Backend API | `backend/app/schemas/tuition.py` & `tuition_shared.py` | Bổ sung trường `cutoff_day` vào schemas; nâng cấp hàm `_invoice_charge_details` phân tách 3 nhóm chi tiết. |
| **B-3** | Backend Routes| `backend/app/routes/tuition_billing.py` | Cập nhật `preview_bulk_invoices`, `bulk_create_invoices`, `create_invoice` tiếp nhận `cutoff_day`. |
| **B-4** | Backend QA | `backend/tests/test_tuition_projection.py` | Xây dựng bộ 12 test cases tự động trên DB sandbox `edumanager_pytest.db`. |
| **B-5** | Frontend API | `frontend/src/api/client.ts` | Truyền `cutoff_day` trong `previewBulkInvoices`, `bulkCreateInvoices`, `createInvoice`. |
| **B-6** | Frontend UI | `frontend/src/features/tuition/TuitionModals.tsx` & `tuitionUtils.ts` | Giao diện chọn chế độ trong Bulk Modal, phân loại badge chi tiết trong Detail Modal, cập nhật mẫu tin nhắn. |
| **B-7** | Frontend Page | `frontend/src/pages/Tuition.tsx` | Quản lý state `cutoffDay` / `billingMode` và kết nối luồng gọi API. |

---

### 5.5. Chiến lược Kiểm thử & Bảo vệ Dữ liệu (Test Strategy & Zero Data Loss)

#### A. Danh mục 12 Kịch bản Kiểm thử (`backend/tests/test_tuition_projection.py`)
1. `test_actual_sessions_cutoff_day_20`: Tính chính xác các buổi 01 $\rightarrow$ 20 có điểm danh `present`/`late`. Buổi vắng trong 01 $\rightarrow$ 20 không tính tiền.
2. `test_projected_sessions_future_schedule`: Tính đúng các buổi 21 $\rightarrow$ cuối tháng theo lịch `Lesson` active của lớp.
3. `test_cancelled_lesson_excluded_from_projection`: Buổi học tương lai có trạng thái `cancelled` tuyệt đối không được đưa vào dự tính.
4. `test_makeup_lesson_projection_for_custom_student`: Buổi học bù chỉ dự tính cho học sinh có tên trong `LessonStudent`, không tính cho học sinh khác cùng lớp.
5. `test_premarked_absence_in_projection_window`: Buổi học tương lai đã được phụ huynh xin phép trước (`excused`) không bị tính tiền dự kiến.
6. `test_excused_absence_deduction_from_previous_month`: Tháng trước có hóa đơn dự kiến, có 1 buổi ngày 25 điểm danh `excused` $\rightarrow$ Hóa đơn tháng này tự động tạo khoản `discount` tương ứng 1 buổi.
7. `test_unexcused_absence_not_deducted`: Buổi vắng không phép (`absent`) tháng trước tuyệt đối KHÔNG được tạo khoản giảm trừ.
8. `test_no_double_deduction`: Buổi vắng có phép đã được khấu trừ ở hóa đơn tháng này thì các kỳ tiếp theo hoặc khi tính lại KHÔNG được khấu trừ lần 2.
9. `test_per_period_fee_type_projection_and_deduction`: Kiểm thử đầy đủ với lớp học tính theo tiết (`per_period`).
10. `test_monthly_fixed_fee_type_compatibility`: Lớp học tính theo tháng (`monthly`) giữ nguyên phí cố định, không bị đếm buổi.
11. `test_sync_invoice_preserves_projection_notes`: Khi `sync_tuition_for_period` chạy, hóa đơn đã chốt ngày 20 không bị xóa mất dữ liệu dự kiến.
12. `test_bulk_preview_and_bulk_create_projection_api`: Kiểm thử toàn trình (E2E API) gọi Preview Bulk và Bulk Create với `cutoff_day=20`.

#### B. Kỷ luật Bảo vệ Database Tuyệt đối (Zero-Data-Loss Harness)
- **Biến môi trường bắt buộc:** `DATABASE_URL=sqlite:///./edumanager_pytest.db` trong toàn bộ quá trình chạy Pytest.
- **Đối soát SHA-256:** Đo mã băm của `backend/edumanager.db` trước và sau khi chạy test để chứng minh cơ sở dữ liệu sản xuất bất biến 100%.
- **Kiểm thử hồi quy:** Chạy toàn bộ 577+ tests hiện hữu của hệ thống để cam đoan không phát sinh bất kỳ lỗi hồi quy nào.

