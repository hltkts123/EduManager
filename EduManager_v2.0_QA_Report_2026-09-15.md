# EduManager v2.0 QA Report

**Ngày kiểm thử:** 15/09/2026  
**Môi trường:** `http://192.168.60.117:5173/` — Codex in-app browser  
**Vai trò:** Admin (`admin`)  
**Phạm vi:** Exploratory QA, smoke, CRUD, validation, navigation, search/sort/filter, bulk selection, quan hệ dữ liệu, UI/UX, responsive và edge cases. Không sửa source code hoặc database trực tiếp.

## 1. Kết luận

**NEEDS FIXES**

Ứng dụng tải được và toàn bộ 15 module chính có thể mở. CRUD cơ bản của Lớp học, Học sinh, Giáo viên và Môn học phần lớn hoạt động; tìm kiếm, lọc, sắp xếp, đổi view, chọn hàng loạt và điểm danh đã hoạt động trong các ca được chạy.

Chưa nên phát hành vì còn 3 lỗi High: tạo học phí hàng loạt không hoạt động, chỉnh sửa học sinh có thể làm mất liên kết lớp, và môn học được “xóa mềm” nhưng không xuất hiện trong Thùng rác để khôi phục.

## 2. Test Summary

| Chỉ số | Kết quả |
|---|---:|
| Modules discovered | 15 |
| Modules smoke-tested | 15 |
| Modules functional-tested | 7 |
| Scenarios/checks executed | 83 |
| Critical | 0 |
| High | 3 |
| Medium | 4 |
| Low | 1 |

### Modules discovered/tested

| Module | Mức kiểm thử | Kết quả chính |
|---|---|---|
| Tổng quan | Smoke/read-only | Tải được, số liệu thay đổi theo dữ liệu active |
| Lớp học | Sâu | CRUD, validation, 4 view, search/filter/sort, bulk selection/delete confirmation, responsive |
| Học sinh | Sâu | CRUD, validation, search/filter/sort, quan hệ với lớp, soft delete |
| Giáo viên | Sâu | CRUD, validation, search/filter/sort, môn/khối, soft delete |
| Môn học | Functional | Create, duplicate, validation, delete, Trash |
| Thời khóa biểu | Functional | Tạo ca QA, lọc lớp, liên kết giáo viên/lớp, ảnh hưởng soft delete |
| Điểm danh | Functional | Chọn trạng thái, ghi chú, lưu, refresh, sĩ số theo lớp |
| Học phí | Functional có blocker | Mở form và thử tạo hàng loạt với số âm/hợp lệ; đều bị lỗi API |
| Thanh toán | Smoke/read-only | Danh sách và tổng thu tải được |
| Công nợ | Smoke/read-only | Tổng hợp và danh sách tải được |
| Báo cáo | Smoke/read-only | KPI và bảng doanh thu tải được |
| Outlook | Smoke/read-only | Trang cấu hình tải được; không kích hoạt đồng bộ/ngắt kết nối |
| Người dùng | Smoke/read-only | Danh sách RBAC tải được; chưa test bằng vai trò khác |
| Cài đặt | Smoke/read-only | Trang tải được; không thay đổi cấu hình thật |
| Thùng rác | Functional | Xác minh Student/Class/Teacher; phát hiện Subject không được liệt kê |

## 3. Critical / High Priority Bugs

### BUG-001 — HIGH — Học phí — Không thể tạo học phí hàng loạt

**Precondition:** Có lớp `QA_Test_Class_01_Updated` với học sinh QA đang hoạt động.

**Steps to reproduce:**

1. Mở **Học phí**.
2. Chọn **Tạo học phí hàng loạt**.
3. Chọn lớp `QA_Test_Class_01_Updated`.
4. Giữ kỳ `2026-09`, hạn nộp `2026-09-15` và nhập số tiền hợp lệ `800000`.
5. Nhấn **Tạo khoản thu**.

**Expected result:** Tạo một khoản thu cho học sinh trong lớp, hoặc báo trùng bằng thông báo nghiệp vụ nếu hóa đơn đã tồn tại.

**Actual result:** Form không đóng, không tạo khoản thu và hiển thị lỗi kỹ thuật `base_amount: Field required`. Kết quả giống nhau khi thử số tiền `-1` và `800000`.

**Evidence:** Thông báo lỗi xuất hiện trực tiếp trong modal sau cả hai lần submit; danh sách hóa đơn không có khoản thu cho `QA_Test_Student_01_Updated`.

**Possible cause:** Tên field frontend gửi lên không khớp schema backend (`base_amount` bị thiếu).

**Recommendation:** Đồng bộ request contract giữa frontend/backend; thêm integration test cho bulk-create với lớp có học sinh; hiển thị lỗi nghiệp vụ thân thiện và validation số tiền `> 0` trước khi gọi API.

### BUG-002 — HIGH — Học sinh/Lớp/Điểm danh — Sửa học sinh làm mất liên kết lớp

**Precondition:** `QA_Test_Student_01_Updated` (HS024) đã được gán vào `QA_Test_Class_01_Updated` (LH007); ca học ID 21 hiển thị sĩ số 1 và có HS024.

**Steps to reproduce:**

1. Mở **Học sinh** và chọn sửa HS024.
2. Quan sát nút lớp `QA_Test_Class_01_Updated`: nút không hiển thị trạng thái đang chọn dù quan hệ tồn tại.
3. Chỉ thay đổi ghi chú thành `QA regression note`; không thao tác nút lớp.
4. Nhấn **Lưu thay đổi**.
5. Mở **Điểm danh** cho ca ID 21.

**Expected result:** Thay đổi ghi chú không làm thay đổi lớp của học sinh; sĩ số ca vẫn là 1.

**Actual result:** Liên kết Student↔Class bị xóa; sĩ số ca đổi từ 1 xuống 0 và trang báo “Lớp học này chưa có học sinh nào.” Chọn lại lớp và lưu thì sĩ số trở lại 1.

**Evidence:** Trước khi sửa: bảng điểm danh có HS024 và sĩ số 1. Sau khi chỉ sửa ghi chú: sĩ số 0, không còn dòng HS024. Reproduced ổn định trong cùng phiên.

**Possible cause:** Form edit không hydrate `class_ids`; submit gửi mảng rỗng và backend thay thế toàn bộ quan hệ.

**Recommendation:** Nạp đầy đủ class IDs hiện tại trước khi render form; không cập nhật quan hệ nếu field chưa được tải; thêm regression test “edit scalar field preserves class memberships”.

### BUG-003 — HIGH — Môn học/Thùng rác — Xóa mềm môn học nhưng không thể khôi phục

**Precondition:** Hai bản ghi cùng tên `QA_Test_Subject_01` đã được tạo để kiểm tra duplicate.

**Steps to reproduce:**

1. Tại **Môn học**, nhấn **Xóa vào thùng rác** cho từng bản ghi QA.
2. Xác nhận modal “Môn học sẽ được chuyển vào Thùng rác và có thể khôi phục lại sau.”
3. Mở **Thùng rác**.

**Expected result:** Có nhóm Môn học và hai bản ghi QA với nút **Khôi phục**.

**Actual result:** Hai môn học biến mất khỏi danh sách active, nhưng Thùng rác chỉ có Học sinh, Lớp học và Giáo viên; không có nhóm Môn học hoặc bản ghi `QA_Test_Subject_01`.

**Evidence:** Sau xóa, số kết quả active của `QA_Test_Subject_01` là 0. Nội dung Thùng rác hiển thị `Học sinh (20)`, `Lớp học (6)`, `Giáo viên (6)` và không có Môn học.

**Possible cause:** Trash API/UI chưa hỗ trợ entity Subject, hoặc delete endpoint thực hiện hard delete trong khi UI mô tả soft delete.

**Recommendation:** Bổ sung Subject vào API và giao diện Trash; đảm bảo delete đặt `is_deleted/deleted_at`; thêm test create → soft delete → restore.

## 4. Other Bugs

### BUG-004 — MEDIUM — Lớp học — Chấp nhận và lưu học phí âm

**Precondition:** Mở form tạo lớp.

**Steps to reproduce:**

1. Nhập tên `QA_Test_Class_01`.
2. Nhập học phí `-1`.
3. Nhấn **Tạo lớp** và refresh trang.

**Expected result:** Form chặn submit và yêu cầu học phí lớn hơn hoặc bằng 0.

**Actual result:** Tạo thành công LH007; sau refresh bảng vẫn hiển thị `-1 ₫ / tháng`.

**Evidence:** Giá trị âm tồn tại sau reload. Bản ghi sau đó được sửa về `800000` trước các test tiếp theo.

**Recommendation:** Áp dụng validation frontend và backend (`ge=0` hoặc `gt=0` theo business rule); kiểm tra thêm max value và kiểu số nguyên.

### BUG-005 — MEDIUM — Học sinh/Giáo viên — Không kiểm tra định dạng số điện thoại

**Steps to reproduce:**

1. Tạo học sinh với SĐT phụ huynh `abc`, SĐT học sinh `-1`.
2. Tạo giáo viên với SĐT `abc` và email hợp lệ.
3. Lưu và refresh.

**Expected result:** Chặn dữ liệu không phải số điện thoại hợp lệ và hiển thị hướng dẫn rõ ràng.

**Actual result:** Cả hai bản ghi được tạo. Bảng và trang chi tiết hiển thị nguyên giá trị `abc`/`-1`.

**Evidence:** HS024 hiển thị `abc` và `-1`; GV008 hiển thị `abc`. Email sai định dạng được trình duyệt chặn đúng. Các số điện thoại đã được sửa thành số QA hợp lệ trước khi dọn dữ liệu.

**Recommendation:** Chuẩn hóa và validate ở backend; frontend chỉ cho phép cấu trúc số điện thoại phù hợp, trim khoảng trắng và hiển thị lỗi theo field.

### BUG-006 — MEDIUM — Môn học — Cho phép tạo tên môn học trùng hoàn toàn

**Steps to reproduce:**

1. Tạo môn học `QA_Test_Subject_01`.
2. Tạo lại môn học có cùng tên chính xác.

**Expected result:** Chặn trùng hoặc yêu cầu xác nhận rõ ràng nếu nghiệp vụ cho phép trùng.

**Actual result:** Cả hai bản ghi được tạo thành công; số kết quả tên chính xác là 2.

**Recommendation:** Thêm unique constraint theo tên đã trim/casefold, hoặc bổ sung mã/khối để phân biệt nếu trùng tên là nghiệp vụ hợp lệ.

### BUG-007 — MEDIUM — Lịch/Điểm danh/Tài chính — Soft delete làm mất nhãn lịch sử

**Precondition:** Ca ID 21 liên kết với lớp LH007, giáo viên GV008 và từng có điểm danh HS024.

**Steps to reproduce:**

1. Xóa mềm HS024, GV008 và LH007.
2. Mở lại Thời khóa biểu và Điểm danh ca ID 21.
3. Quan sát thêm các dòng tài chính hiện có liên quan đến các entity đã xóa trước đó.

**Expected result:** Lịch sử vẫn giữ được tên/mã tại thời điểm phát sinh, hoặc hiển thị rõ “đã xóa” kèm định danh để đối soát.

**Actual result:** Ca vẫn tồn tại nhưng tên lớp trở thành `Lớp`, giáo viên thành `Chưa phân công GV`; option ca là `2026-09-15 (17:30 - 19:00) - Lớp - ✓ Đã học`. Điểm danh không còn học sinh. Nhiều dòng Học phí/Thanh toán/Công nợ hiện có cũng hiển thị chung chung `Học sinh` và lớp `-`.

**Recommendation:** Giữ snapshot display name/code trên transaction và lesson/attendance; hoặc cho phép include soft-deleted relations khi đọc lịch sử. Không cascade xóa dữ liệu lịch sử nghiệp vụ.

### BUG-008 — LOW — Responsive — Trang Lớp học bị tràn ngang ở mobile

**Precondition:** Viewport `390×844`.

**Steps to reproduce:**

1. Mở Lớp học ở viewport mobile.
2. Quan sát header, vùng bảng và chiều rộng toàn trang.

**Expected result:** Chỉ container bảng cuộn ngang; body và header vừa viewport.

**Actual result:** `documentElement.clientWidth = 385`, `scrollWidth = 408`; trang có thanh cuộn ngang toàn cục và phần header bên phải bị cắt. Modal tạo lớp vẫn vừa màn hình và dùng được.

**Recommendation:** Đặt `overflow-x: hidden` cho shell, `min-width: 0` cho flex children và giữ `overflow-x: auto` riêng cho table container; kiểm tra nút header ở breakpoint dưới 400px.

## 5. Các chức năng đã PASS trong phạm vi kiểm thử

- Tất cả route sidebar tải được, không gặp blank page/404/loading vô hạn.
- Browser Back/Forward hoạt động đúng giữa Cài đặt và Thùng rác; refresh giữ dữ liệu đã tạo/cập nhật.
- Lớp học: required tên lớp; create/read/update; tìm kiếm không phân biệt hoa thường; no-result state; sort hai chiều; Table/List/Kanban/Gallery; select one/select all/deselect; bulk delete có confirmation và đã hủy an toàn.
- Học sinh và Giáo viên: create/read/update; required name; email giáo viên sai định dạng bị chặn; search lowercase/partial; no-result; filter trạng thái; sort hai chiều.
- Môn học: required name; create; single-delete có confirmation.
- Thời khóa biểu: tạo ca QA liên kết đúng lớp/giáo viên; ca xuất hiện trong tuần và trong selector Điểm danh.
- Điểm danh: đổi trạng thái sang `Vắng không phép`, thêm ghi chú `QA_Test_Attendance_01`, lưu và reload vẫn giữ trạng thái/ghi chú.
- Tìm kiếm toàn hệ thống: từ khóa `Toán` trả về lớp `Toán 9A - cơ bản (LH006)`; click kết quả điều hướng đến `/classes?id=6` và lọc đúng record.
- Desktop `1440×900` và tablet `768×1024` không có overflow toàn trang; sidebar mobile chuyển thành hamburger; modal tạo lớp dùng được ở mobile.
- Console không ghi nhận error/warning trong phiên kiểm thử.

## 6. Untested / Partially Tested Areas

- Không kiểm thử đăng nhập/đăng xuất, session timeout và reset mật khẩu.
- RBAC chưa được xác minh bằng tài khoản Giáo viên/Kế toán/Nhân viên.
- Không nhấn **Đồng bộ ngay** hoặc **Ngắt kết nối Outlook** vì sẽ tác động tài khoản Microsoft thật.
- Không ghi nhận thanh toán thật, không sửa/xóa hóa đơn có sẵn; bulk tuition bị blocker BUG-001.
- Import/Export Excel chưa kiểm tra nội dung file; không có file import QA được cung cấp.
- Không xóa vĩnh viễn dữ liệu trong Thùng rác.
- Restore chỉ quan sát UI, chưa thực hiện end-to-end.
- Recurring timetable, conflict detection, double-submit/race condition và pagination chưa kiểm tra đầy đủ.
- Chưa chạy cross-browser, performance, accessibility chuyên sâu, security/authorization API và kiểm thử đồng thời nhiều người dùng.
- Responsive sâu mới tập trung trang Lớp học; các trang tài chính có bảng rộng chưa kiểm tra đủ trên mobile.

## 7. Dữ liệu QA và trạng thái sau kiểm thử

- `QA_Test_Student_01_Updated` (HS024): đã chuyển vào Thùng rác, có thể khôi phục.
- `QA_Test_Class_01_Updated` (LH007): đã chuyển vào Thùng rác, có thể khôi phục.
- `QA_Test_Teacher_01_Updated` (GV008): đã chuyển vào Thùng rác, có thể khôi phục.
- Hai môn `QA_Test_Subject_01`: đã xóa khỏi danh sách active nhưng không xuất hiện trong Thùng rác do BUG-003.
- Ca học QA ID 21 vẫn còn trong lịch nhưng đã mất nhãn lớp/giáo viên do BUG-007; giao diện không cung cấp thao tác xóa ca trong phạm vi đã quan sát.
- Không sửa hoặc xóa bất kỳ bản ghi có vẻ là dữ liệu thật.

## 8. Release Recommendation

Chặn release cho đến khi sửa và retest BUG-001, BUG-002 và BUG-003. Sau khi sửa, ưu tiên regression theo chuỗi:

1. Student ↔ Class → Schedule → Attendance.
2. Teacher ↔ Subject/Class → Schedule.
3. Class → bulk tuition → payment → debt → report.
4. Soft delete → historical display → restore.

Khi ba lỗi High đã PASS và không phát sinh regression, trạng thái phù hợp tiếp theo là **READY FOR RETEST**; chỉ cân nhắc **READY FOR RELEASE** sau khi hoàn tất RBAC, payment và import/export.
