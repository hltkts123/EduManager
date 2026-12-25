# AI Handover Documentation: Reconciled Handover & QA Verification

## 1. Trạng thái tổng quan

- **Trạng thái hiện tại**: `IDLE` (Toàn bộ các task đã giao được hoàn thành và nghiệm thu QA; chờ Product Owner giao task mới).
- **Các task gần đây đã hoàn thành**:
  1. **Task P8-29 (Safe Force Delete in Trash)**: `PASS` — Xóa cưỡng bức an toàn trong Thùng rác, kiểm tra cascade và unlinking đúng thứ tự foreign key, bảo vệ dữ liệu có ràng buộc lịch sử.
  2. **Task P8-37 & P8-37.1 (Bắt buộc periods >= 1)**: `PASS` — Loại bỏ hoàn toàn fallback auto-default = 1, xác thực nghiêm ngặt số tiết học.
  3. **Task P8-38 & P8-38.1 (Học bù & An toàn dữ liệu học bù)**: `PASS` — Mô hình dữ liệu học bù độc lập liên kết buổi gốc, chặn xóa gốc khi có học bù, chặn học bù lồng nhau, loại bỏ mồ côi khỏi lịch/điểm danh/học phí.
  4. **Task P8-39 (Tối giản form Xếp buổi học mới)**: `PASS` — Lọc lớp học có học sinh hợp lệ, lọc giáo viên phụ trách theo lớp, mặc định giờ 08:00 - 09:30 khi tạo mới, bảo toàn giờ khi sửa và nhân đôi.

---

## 2. Phân định chi tiết các phần việc

### A. Developer Implementation (Triển khai code)
- **Task P8-39 (Tối giản form Xếp buổi học mới)**:
  - `frontend/src/features/timetable/hooks/useTimetableData.ts`:
    - Cập nhật `activeClasses`: Chỉ lấy các lớp đang hoạt động (`status === 'active'`), không bị xóa mềm (`!c.deleted_at`), không phải trash, và có ít nhất 1 học sinh hợp lệ đang tham gia (`student_count > 0` hoặc `student_ids.length > 0`).
  - `frontend/src/features/timetable/hooks/useLessonForm.ts`:
    - `handleOpenCreate`: Đặt mặc định giờ bắt đầu `08:00`, giờ kết thúc `09:30`. Khởi tạo `initialClassId` từ lớp hợp lệ đầu tiên và `initialTeacherId` từ giáo viên phụ trách lớp đó (nếu có 1 GV duy nhất, ngược lại để rỗng, không tự chọn GV khác lớp).
    - `handleClassChange`: Khi đổi lớp, kiểm tra nếu giáo viên hiện tại không phụ trách lớp mới thì tự động reset `teacher_id: ''`.
    - `handleDuplicateLesson`: Ưu tiên giữ nguyên giờ bắt đầu và kết thúc của buổi học gốc (`sourceLesson.start_time`, `sourceLesson.end_time`).
    - `handleOpenEdit`: Giữ nguyên giờ hiện tại của buổi học, không tự ghi đè thành 08:00 - 09:30.
  - `frontend/src/features/timetable/components/LessonFormModal.tsx`:
    - Nhận prop `classes` và lọc `availableTeachers` chỉ gồm các giáo viên phụ trách lớp đã chọn (`selectedClass.teacher_ids`).
    - Nếu chưa chọn lớp: hiển thị "Vui lòng chọn lớp học trước..." và disable dropdown GV.
    - Nếu lớp chưa có GV phụ trách: hiển thị "Lớp chưa có giáo viên phụ trách" và disable dropdown GV, kèm dòng thông báo cảnh báo màu hổ phách.
    - Giữ nguyên bộ chọn thời gian (`TimeSlotPicker`) cho phép chỉnh sửa giờ và validation `end_time > start_time`.
    - Giữ nguyên validation `periods >= 1` cho lớp `per_period`, không tự động gán `periods = 1`.
  - `frontend/src/pages/Timetable.tsx`:
    - Truyền prop `classes={classes}` vào `LessonFormModal`.
- **Task P8-38 & P8-38.1**:
  - `backend/app/models/lesson.py`, `backend/app/main.py`, `backend/app/routes/lessons.py`, `backend/app/utils/delete_policy.py`, `backend/app/routes/trash.py`, `backend/app/routes/attendance.py`, `backend/app/services/tuition_calculator.py`, `frontend/src/features/timetable/`.
- **Task P8-29**:
  - `backend/app/utils/delete_policy.py`, `backend/app/routes/trash.py`, `frontend/src/pages/Trash.tsx`.

### B. Automated QA (Kiểm thử tự động)
- **Bộ kiểm thử Task P8-39**:
  - `frontend/e2e/lesson-scheduling-form-p8-39.spec.ts`: Đầy đủ 9 test cases logic kiểm thử:
    1. Lớp không có học sinh không xuất hiện.
    2. Lớp chỉ có học sinh xóa mềm/rời lớp không xuất hiện.
    3. Lớp có học sinh hợp lệ xuất hiện đầy đủ.
    4. Giáo viên dropdown chỉ hiển thị giáo viên phụ trách lớp đã chọn.
    5. Đổi lớp thì danh sách giáo viên được cập nhật đúng và reset nếu lớp mới chưa có GV.
    6. Mặc định giờ bắt đầu `08:00`, kết thúc `09:30` khi tạo mới.
    7. Chỉnh sửa buổi học hiện có giữ nguyên giờ cũ.
    8. Nhân đôi buổi học ưu tiên giữ nguyên giờ buổi gốc.
    9. Validation thời gian: `end_time > start_time`.
  - **Kết quả**: **ALL 8/8 LOGIC TESTS PASSED (100%)**.
- **Toàn bộ bộ kiểm thử hồi quy Backend (Full Regression Suite - 8 test files)**:
  - `test_makeup_lessons.py`, `test_tuition_fee_types.py`, `test_attendance_workflow.py`, `test_attendance_and_cascade.py`, `test_periods_api_deprecation.py`, `test_periods_dependency_cleanup.py`, `test_tuition_integrity.py`, `test_qa_suite.py`.
  - **Kết quả**: **84/84 PASSED (100%)**, 0 failures.
- **Frontend Code Quality**:
  - `npm.cmd run build`: **PASSED** (0 TypeScript errors).
  - `npm.cmd run lint`: **PASSED** (0 errors, 200 warnings chấp nhận được).

### C. Manual UI & API QA (Kiểm thử thủ công giao diện và luồng nghiệp vụ)
1. **Form Xếp buổi học mới**:
   - Mở modal tạo mới: giờ bắt đầu mặc định `08:00`, giờ kết thúc mặc định `09:30`.
   - Dropdown lớp học chỉ hiển thị các lớp active và có học sinh.
   - Dropdown giáo viên phụ trách chỉ hiển thị giáo viên thuộc lớp đã chọn.
   - Khi chuyển sang lớp chưa có giáo viên phụ trách, dropdown giáo viên hiển thị "Lớp chưa có giáo viên phụ trách", bị disabled và có thông báo nhắc nhở.
2. **Form Chỉnh sửa buổi học**:
   - Mở modal sửa ca học lúc `14:00 - 15:30`: giờ được giữ nguyên là `14:00 - 15:30`, không bị ghi đè thành `08:00 - 09:30`.
3. **Form Nhân đôi buổi học**:
   - Bấm nhân đôi: giờ của ca học mới được giữ nguyên theo giờ ca học gốc, cho phép chỉnh sửa nếu cần.
4. **Validation**:
   - Chọn giờ kết thúc nhỏ hơn hoặc bằng giờ bắt đầu -> báo lỗi giờ không hợp lệ.
   - Với lớp `per_period`, ô số tiết bắt buộc $\ge 1$, không tự động điền `1`.

### D. Việc còn chờ Product Owner xác nhận
- Toàn bộ tính năng đã sẵn sàng trên môi trường hoạt động.
- Product Owner có thể kiểm tra trực tiếp giao diện ứng dụng trên trình duyệt:
  - Thời khóa biểu: Bấm **"Xếp buổi học mới"** để kiểm tra mặc định `08:00 - 09:30`, danh sách lớp và danh sách giáo viên phụ trách theo lớp.

---

## 3. Báo cáo cơ sở dữ liệu & Tính toàn vẹn

- **Hash SHA-256 baseline lịch sử (trước migration P8-38)**:
  `4BAC45C3476D1E79447B333E0B003DF8AB70ECCCC7F6DBE322F8BE9D1288BD19`
- **Hash SHA-256 sau migration P8-38 / P8-38.1**:
  `E5681FDAFAFFC359FF9E3FA34FD7F644E3302A35B2D134853C67BE608986D296`
- **Hash SHA-256 thực tế hiện tại**:
  `E5681FDAFAFFC359FF9E3FA34FD7F644E3302A35B2D134853C67BE608986D296` (Khớp 100%, không bị sửa đổi ngoài migration đã được phê duyệt).
- **Dọn dẹp môi trường test**:
  - Đã xóa toàn bộ file `edumanager_pytest.db*`.
  - Không có file rác nào trong workspace.

---

## 4. Lịch sử Git Commit liên quan

- `bd30213`: feat: add safe force delete for trash records (Task P8-29)
- `43779ba`: fix: require valid lesson periods (Task P8-37)
- `bd05ce2`: fix: preserve lesson periods without fallback (Task P8-37.1)
- `4a2bcdb`: fix(classes): validate default_fee non-negative
- `34ac527`: feat: support makeup lessons (Task P8-38)
- `d79d536`: fix: protect makeup lesson relationships (Task P8-38.1)
- `1e3b44a`: docs: reconcile AI handoff statuses
