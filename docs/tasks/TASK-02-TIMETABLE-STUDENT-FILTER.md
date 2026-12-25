# TASK-02: Bộ Lọc "Học Sinh" Đa Năng Kèm Ô Tìm Kiếm Nhanh Trong Thời Khóa Biểu (Timetable)

- **Mã nhiệm vụ:** `TASK-02`
- **Phân hệ:** Thời khóa biểu & Lịch học (`timetable`, `lessons`, `filters`)
- **Trạng thái:** Gate 4 (Đã hoàn thành & Đã ghép / Completed & Merged)
- **Ngày khởi tạo:** 2026-11-04
- **Đầu mối điều phối:** Leader

---

## 1. Bối cảnh & Mục tiêu nghiệp vụ (Business Context)

### 1.1. Nỗi đau hiện tại (Current Pain Point)
- Trên giao diện **Thời khóa biểu (Timetable)** hiện tại (`frontend/src/pages/Timetable.tsx`), thanh công cụ (`TimetableToolbar.tsx`) và hook lọc (`useTimetableFilters.ts`) đã hỗ trợ lọc theo:
  - Lớp học (`classOptions`)
  - Khối lớp (`gradeOptions`)
  - Môn học (`subjectOptions`)
  - Giáo viên (`teacherOptions`)
  - Trạng thái ca học (`statusOptions`: Đã lên lịch, Hoàn thành, Đã hủy...)
  - Hình thức học (`modeOptions`: Trực tiếp, Trực tuyến)
- **Thiếu sót nghiêm trọng:** Chưa có bộ lọc theo **"Học sinh"**. Khi phụ huynh hoặc học sinh hỏi: *"Tuần này/hôm nay con tôi có những ca học nào?"*, người quản lý trung tâm hoặc giáo vụ buộc phải tra cứu thủ công học sinh đó thuộc những lớp nào, rồi chọn từng lớp để xem lịch, rất mất thời gian và dễ nhầm lẫn.

### 1.2. Mục tiêu giải pháp (Target Objective)
- Bổ sung bộ lọc **"Học sinh" (Student Filter)** đa năng ngay trên thanh công cụ Thời khóa biểu (`TimetableToolbar.tsx`).
- Bộ lọc có tích hợp **ô tìm kiếm nhanh (Quick Search)** theo tên hoặc mã học sinh (search-as-you-type).
- Hỗ trợ chọn lọc một hoặc nhiều học sinh cùng lúc (Multi-select) kèm số lượng ca học tương ứng (`count`).
- **Logic đối soát học sinh với ca học (Lesson Matching Logic):**
  - Một ca học (`Lesson`) được coi là thuộc về học sinh nếu:
    1. Học sinh có trong danh sách phân công trực tiếp của ca học (`lesson.student_ids` chứa `student.id` thông qua `LessonStudent`).
    2. HOẶC học sinh đang ghi danh hoạt động trong lớp học của ca đó (`StudentClass.status == 'active'` của `lesson.class_id`), áp dụng cho các ca học chưa có phân công cá nhân riêng biệt.
- Áp dụng bộ lọc đồng bộ trên toàn bộ các chế độ xem: **Lưới thời gian (TimeGridView)**, **Tuần (WeekView)**, **Ngày (DayView)**, **Tháng (MonthView)**, và **Danh sách (TimetableListView)**.

---

## 2. Tiêu chí nghiệm thu (Acceptance Criteria - AC)

- [x] **AC-1 (Dropdown lọc Học sinh trên Toolbar):**
  - Hiển thị dropdown bộ lọc "Học sinh" bên cạnh các bộ lọc Lớp/Giáo viên/Môn học trên `TimetableToolbar.tsx`.
  - Có ô nhập tìm kiếm nhanh bên trong dropdown (gõ tên học sinh hoặc mã học sinh để lọc tức thì danh sách lựa chọn).
  - Hiển thị số ca học tương ứng (`count`) bên cạnh tên từng học sinh.
- [x] **AC-2 (Khả năng lọc đa năng & chính xác):**
  - Chọn 1 hoặc nhiều học sinh: Lịch thời khóa biểu chỉ hiển thị các ca học mà các học sinh đã chọn tham gia.
  - Xử lý chính xác cả ca học có snapshot `LessonStudent` riêng và ca học chung của lớp.
- [x] **AC-3 (Đồng bộ các View & URL/State):**
  - Hoạt động mượt mà trên tất cả 5 chế độ xem của Timetable (Lưới, Tuần, Ngày, Tháng, Danh sách).
  - Tương thích tốt với các bộ lọc khác (Lớp, Môn, Giáo viên, Trạng thái) theo logic giao nhau (AND).
  - Nút "Xóa bộ lọc" (Clear filters) đặt lại bộ lọc học sinh về mặc định.
- [x] **AC-4 (Backend API linh hoạt - Tùy chọn):**
  - Endpoint `GET /lessons` hỗ trợ nhận query parameter `student_id` (nếu cần tải dữ liệu server-side hoặc cho portal học sinh).
- [x] **AC-5 (Bảo vệ dữ liệu & Kiểm thử an toàn):**
  - Không phá vỡ bất kỳ tính năng hiện có nào của Timetable.
  - Cơ sở dữ liệu sản xuất `backend/edumanager.db` tuyệt đối không bị thay đổi trong quá trình test. Pass 100% test suite.

---

## 3. Bản đồ tác động kỹ thuật dự kiến (Technical Blast Radius)

### Frontend
- `frontend/src/features/timetable/hooks/useTimetableFilters.ts`:
  - Tiếp nhận danh sách `students` từ `useTimetableData.ts`.
  - Khai báo state `selectedStudentIds`.
  - Tính toán `studentOptions` với nhãn tên, mã học sinh, và số lượng buổi học `count`.
  - Bổ sung logic lọc `filteredLessons`: kiểm tra học sinh thuộc `lesson.student_ids` hoặc thuộc lớp của ca học.
- `frontend/src/features/timetable/components/TimetableToolbar.tsx`:
  - Thêm component `FilterDropdown` cho Học sinh (hỗ trợ search placeholder: *"Tìm học sinh..."*).
- `frontend/src/pages/Timetable.tsx`:
  - Truyền `students` từ hook dữ liệu sang hook bộ lọc và thanh công cụ.

### Backend (Additive & Safe)
- `backend/app/routes/lessons_read.py`:
  - Bổ sung tham số `student_id: Optional[int] = None` cho route `get_lessons` để lọc các bài học có `LessonStudent` hoặc `StudentClass` tương ứng.

---

## 4. Nhật ký tiến độ 4 Gate (Progress Tracker)

| Điểm kiểm soát | Trạng thái | Người thực hiện | Bằng chứng / Ghi chú |
|---|---|---|---|
| **Gate 0: Khởi tạo nhiệm vụ** | ✅ HOÀN THÀNH | Leader | Đã lập file `TASK-02-TIMETABLE-STUDENT-FILTER.md` |
| **Gate 1: Duyệt Kế hoạch Kỹ thuật** | ✅ ĐÃ DUYỆT | Planner $\rightarrow$ Leader | Đã duyệt kế hoạch (Thuật toán 3 tầng isStudentInLesson, Set O(1), API additive) |
| **Gate 2: Duyệt Mã nguồn & Test nội bộ** | ✅ ĐÃ DUYỆT | Builder $\rightarrow$ Leader | Đã triển khai frontend Toolbar + hook, backend student_id filter, 5 test cases |
| **Gate 3: Thẩm định Độc lập & QA** | ✅ ĐÃ NGHIỆM THU | Verifier $\rightarrow$ Leader | 600/600 pytest pass; SHA-256 edumanager.db bất biến; build exit 0; GUI pass toàn bộ |
| **Gate 4: Nghiệm thu Người dùng & Ghép Git**| ✅ ĐÃ GHÉP | Leader $\rightarrow$ Người dùng | Người dùng đã ra lệnh "ĐỒNG Ý GHÉP"; Leader đã commit Git |

---

## 5. Kế hoạch Kỹ thuật Chi tiết (Detailed Technical Plan) - Gate 1

### 5.1. Phân tích Luồng Dữ liệu & Logic Đối soát Học sinh - Ca học

#### A. Khảo sát Hiện trạng Luồng Dữ liệu
1. **Dữ liệu Học sinh đã có sẵn:**
   - Trong `frontend/src/features/timetable/hooks/useTimetableData.ts` (dòng 75), hook đã gọi sẵn:
     `api.students.list({ limit: 1000, include_deleted: false })`
     và trả về `students` trong đối tượng kết quả (dòng 138).
   - Trong `frontend/src/pages/Timetable.tsx` (dòng 152), `students` đã được lấy ra từ `useTimetableData()` nhưng **chưa được truyền** vào `useTimetableFilters`.
2. **Dữ liệu Lớp học & Học sinh:**
   - Mỗi lớp học `ClassItem` trả về từ API backend (`backend/app/routes/classes.py`) đã có sẵn danh sách `cls.student_ids` (chứa ID của các học sinh đang ghi danh hoạt động `StudentClass.status == 'active'`).
3. **Dữ liệu Ca học (`Lesson`):**
   - Mỗi đối tượng `Lesson` trả về từ API backend (`backend/app/routes/lessons_read.py`) có thuộc tính:
     - `lesson.class_id`: ID của lớp học.
     - `lesson.student_ids`: Mảng các ID học sinh được phân công trực tiếp vào ca học qua bảng liên kết `LessonStudent`.
     - `lesson.makeup_for_lesson_id`: ID của bài học gốc (nếu là ca học bù).

#### B. Thuật toán Đối soát Khớp Ca học (`isStudentInLesson`)
Để xác định một ca học `lesson` có thuộc về một học sinh `studentId` hay không, hệ thống áp dụng thuật toán 2 tầng chặt chẽ:

```mermaid
flowchart TD
    Start(["Kiểm tra: Ca học l có thuộc về Học sinh S?"]) --> CheckDirect{"l.student_ids có chứa S.id?"}
    
    CheckDirect -->|Có| Match(["✅ Khớp ca học"])
    CheckDirect -->|Không| CheckMakeup{"l có phải là ca học bù?\n(l.makeup_for_lesson_id != null)"}
    
    CheckMakeup -->|Đúng (Ca học bù)| NoMatch(["❌ Không khớp\n(Học bù chỉ tính cho học sinh được chỉ định)"])
    CheckMakeup -->|Sai (Ca thường)| CheckClass{"Lớp của ca học (cls.id == l.class_id)\ncó chứa S.id trong cls.student_ids?"}
    
    CheckClass -->|Có| Match
    CheckClass -->|Không| NoMatch
```

- **Quy tắc phân loại:**
  1. **Tầng 1 (Gán trực tiếp snapshot `LessonStudent`):**
     Nếu `lesson.student_ids` tồn tại và chứa `studentId` $\rightarrow$ Khớp!
  2. **Tầng 2 (Bảo vệ ca học bù - Makeup Isolation):**
     Nếu đây là ca học bù (`lesson.makeup_for_lesson_id != null`), ca này chỉ dành riêng cho những học sinh đã chỉ định trong `lesson.student_ids`. **Tuyệt đối không** mở rộng sang các học sinh khác trong lớp.
  3. **Tầng 3 (Ghi danh theo lớp học - Class Roster Fallback):**
     Với ca học lớp thông thường, nếu học sinh thuộc danh sách học sinh hoạt động của lớp (`cls.student_ids.includes(studentId)`) $\rightarrow$ Khớp!
     *(Bao quát trường hợp ca học được tạo từ chuỗi lặp chưa kịp đồng bộ snapshot hoặc học sinh mới vào lớp).*

#### C. Tối ưu Hiệu năng Tìm kiếm ($O(1)$ Lookup Optimization)
Trong trường hợp trung tâm có hàng trăm học sinh và hàng nghìn ca học:
- Tránh chạy vòng lặp lồng nhau $O(M \times N)$ liên tục trong hàm filter.
- Xây dựng bảng tra cứu nhanh bằng `Set`:
  ```typescript
  // Map classId -> Set<studentId> để kiểm tra thuộc lớp trong O(1)
  const classStudentSetMap = useMemo(() => {
    const map = new Map<number, Set<number>>();
    classes.forEach((c) => {
      map.set(c.id, new Set(c.student_ids || []));
    });
    return map;
  }, [classes]);
  ```
- Kiểm tra tính toán `count` (số ca học của từng học sinh) chỉ tính 1 lần khi `lessons` hoặc `classes` thay đổi, giúp giao diện phản hồi tức thì dưới 16ms (chuẩn 60fps).

---

### 5.2. Thiết kế Giao diện & Trải nghiệm Người dùng (UI/UX Breakdown)

#### A. Vị trí Đặt Bộ lọc trên `TimetableToolbar.tsx`
Bộ lọc Học sinh được đặt ngay sau bộ lọc **Lớp học** và trước bộ lọc **Khối lớp** bên trong menu `FilterDropdown`:
1. Khoảng ngày học (Date Range)
2. Lớp học (`MultiSelectSection<number>`)
3. 👉 **Học sinh (`MultiSelectSection<number>`)** *(Mới)*
4. Khối lớp (`MultiSelectSection<number | string>`)
5. Môn học (`MultiSelectSection<number>`)
6. Giáo viên (`MultiSelectSection<number | string>`)
7. Trạng thái (`MultiSelectSection<string>`)
8. Hình thức (`MultiSelectSection<string>`)

#### B. Trải nghiệm Tương tác bên trong Section Học sinh
Component `MultiSelectSection<number>` có sẵn từ `frontend/src/components/MultiSelectFilter.tsx` cung cấp đầy đủ các tiện ích:
- **Tiêu đề & Trạng thái mở rộng:** Nhãn `"Học sinh"`, hiển thị số lượng đang chọn trên tổng số: `[Đã chọn / Tổng số]` (ví dụ: `2/150`).
- **Nút thao tác nhanh:** `"Chọn tất cả"` và `"Bỏ chọn"` (tự động disable khi trạng thái phù hợp).
- **Ô tìm kiếm nhanh (Search-as-you-type):**
  - Placeholder: `"Tìm mã hoặc tên học sinh..."`
  - Tự động lọc danh sách lựa chọn khi người dùng gõ ký tự (tìm kiếm không phân biệt hoa thường, khớp cả Họ tên và Mã học sinh).
  - Có nút `X` xóa nhanh từ khóa tìm kiếm.
- **Danh sách lựa chọn cuộn mượt:**
  - Mỗi mục hiển thị: Checkbox, Họ và tên học sinh (chữ đậm), Mã học sinh (font monospace màu xám, ví dụ: `HS042`).
  - **Badge số ca học (`count`):** Hiển thị số lượng ca học trong kỳ đang xem mà học sinh đó tham gia (ví dụ: `[8]`). Giúp người quản lý nhận biết ngay học sinh nào có lịch học trong tuần/tháng này.

#### C. Hành vi Lọc Đa năng (Multi-select) & Kết hợp Bộ lọc
- **Logic nội bộ:** Khi chọn nhiều học sinh ($S_1, S_2$), ca học hiển thị nếu thuộc về $S_1$ **HOẶC** $S_2$ (`OR` logic giữa các học sinh được chọn).
- **Logic giao thoa:** Kết hợp với các bộ lọc khác (Lớp, Giáo viên, Môn học, Trạng thái) theo nguyên tắc **VÀ (`AND` logic)**. Ví dụ: Chọn học sinh A + Giáo viên B $\rightarrow$ Chỉ hiện các ca học của học sinh A do Giáo viên B dạy.
- **Đếm bộ lọc hoạt động (`activeFilterCount`):** Tự động tăng thêm 1 khi có ít nhất 1 học sinh được chọn.
- **Nút "Xóa tất cả bộ lọc" (`handleClearAllFilters`):** Đặt lại `selectedStudentIds = []`.

#### D. Đồng bộ trên cả 5 Chế độ Xem (Seamless View Synchronization)
Do kiến trúc của EduManager điều phối toàn bộ việc lọc ca học qua hàm trung tâm `filterLesson(l: Lesson)`:
- Cả 5 chế độ xem:
  1. `TimeGridView` (Lưới thời gian)
  2. `WeekView` (Theo tuần)
  3. `DayView` (Theo ngày)
  4. `MonthView` (Theo tháng)
  5. `TimetableListView` (Danh sách chi tiết)
  đều nhận hàm `filterLesson` từ hook `useTimetableFilters`.
- Khi bộ lọc học sinh thay đổi, cả 5 chế độ xem lập tức hiển thị đồng bộ mà không cần phải can thiệp sửa đổi từng view riêng biệt.

---

### 5.3. Khả năng Tương thích Backend API (`backend/app/routes/lessons_read.py`)

#### A. Đánh giá Kiến trúc Client-side vs Server-side
- **Client-side Filtering (Trọng tâm trải nghiệm):**
  Thời khóa biểu EduManager tải toàn bộ ca học của kỳ xem hiện tại vào bộ nhớ client. Việc lọc phía client mang lại tốc độ tức thì (0ms latency), không gây giật lag hoặc tải lại trang khi người dùng tích chọn checkbox.
- **Server-side Filtering (Bổ sung an toàn & mở rộng):**
  Bổ sung tham số `student_id: Optional[int] = None` vào route `GET /lessons` tại `lessons_read.py`:
  - Phục vụ các tình huống truy vấn đặc thù (như Parent Portal, Student Portal hoặc ứng dụng di động trong tương lai chỉ cần tải đúng lịch của 1 học sinh).
  - Hoàn toàn tùy chọn (Optional, default `None`), đảm bảo 100% tương thích ngược, không ảnh hưởng bất kỳ luồng gọi API nào hiện có.

#### B. Đặc tả Logic Backend Endpoint `GET /lessons`
```python
@router.get("", response_model=List[LessonResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
@router.get("/", response_model=List[LessonResponse], dependencies=[Depends(permission_checker("VIEW_ACADEMIC"))])
def get_lessons(
    date: Optional[date] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    class_id: Optional[int] = None,
    teacher_id: Optional[int] = None,
    student_id: Optional[int] = None,  # MỚI: Bổ sung tham số lọc theo học sinh
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ...
    if student_id:
        # Lấy danh sách các lớp mà học sinh đang active
        student_class_ids = [
            r[0] for r in db.query(StudentClass.class_id).filter(
                StudentClass.student_id == student_id,
                StudentClass.status == "active",
                StudentClass.deleted_at.is_(None)
            ).all()
        ]
        # Lọc ca học: Có trong LessonStudent HOẶC (thuộc lớp active và không phải ca học bù của người khác)
        query = query.filter(
            sa.or_(
                Lesson.id.in_(
                    db.query(LessonStudent.lesson_id).filter(
                        LessonStudent.student_id == student_id,
                        LessonStudent.deleted_at.is_(None)
                    )
                ),
                sa.and_(
                    Lesson.class_id.in_(student_class_ids),
                    Lesson.makeup_for_lesson_id.is_(None)
                )
            )
        )
```

---

### 5.4. Trình tự Triển khai (Step-by-Step Implementation Flow)

| Bước | Phân hệ | File thực hiện | Nhiệm vụ cụ thể |
|---|---|---|---|
| **B-1** | Backend API | `backend/app/routes/lessons_read.py` | Thêm tham số `student_id: Optional[int] = None` vào `get_lessons` với query đối soát `LessonStudent` + `StudentClass`. |
| **B-2** | Backend QA | `backend/tests/test_timetable_student_filter.py` | Viết bộ 5 test cases kiểm thử query backend trên DB sandbox `edumanager_pytest.db`. |
| **B-3** | Frontend Hook | `frontend/src/features/timetable/hooks/useTimetableFilters.ts` | Nhận `students` từ params; khai báo `selectedStudentIds`; tính toán `studentOptions` kèm `count`; triển khai `isStudentInLesson` trong `filterLesson`; cập nhật `activeFilterCount` và `handleClearAllFilters`. |
| **B-4** | Frontend Toolbar | `frontend/src/features/timetable/components/TimetableToolbar.tsx` | Nhận `studentOptions`, `selectedStudentIds`, `onStudentIdsChange`; render `MultiSelectSection<number>` cho Học sinh. |
| **B-5** | Frontend Page | `frontend/src/pages/Timetable.tsx` | Truyền `students` từ `useTimetableData` sang `useTimetableFilters` và truyền các props sang `TimetableToolbar`. |
| **B-6** | Frontend Verification | `frontend/src/` | Chạy type-check (`npm run build`) và kiểm thử tương tác trên 5 view của Thời khóa biểu. |

---

### 5.5. Chiến lược Kiểm thử & Bảo vệ Dữ liệu (Test Strategy & Zero Data Loss)

#### A. Danh mục 5 Kịch bản Kiểm thử Backend (`backend/tests/test_timetable_student_filter.py`)
1. `test_get_lessons_filter_by_student_direct_assignment`: Tạo ca học có gán trực tiếp học sinh qua `LessonStudent` $\rightarrow$ Gọi API `GET /lessons?student_id=X` trả về đúng ca học đó.
2. `test_get_lessons_filter_by_student_class_enrollment`: Tạo ca học thường của lớp mà học sinh ghi danh `StudentClass` (không tạo `LessonStudent`) $\rightarrow$ Gọi API trả về đúng ca học.
3. `test_get_lessons_filter_makeup_lesson_isolation`: Ca học bù của học sinh A $\rightarrow$ Học sinh B (cùng lớp) gọi API không nhìn thấy ca bù này.
4. `test_get_lessons_filter_inactive_student_excluded`: Học sinh đã thôi học hoặc rút khỏi lớp (`status == 'withdrawn'`) không hiển thị ca học lớp đó.
5. `test_get_lessons_no_student_filter_preserves_all`: Không truyền `student_id` $\rightarrow$ Trả về đầy đủ tất cả ca học như cũ (đảm bảo tính tương thích ngược 100%).

#### B. Kịch bản Kiểm thử Frontend (Unit & Component Test)
1. **Kiểm thử logic `isStudentInLesson`:**
   - Khớp qua `lesson.student_ids`.
   - Khớp qua `cls.student_ids`.
   - Chặn ca học bù đối với học sinh không được gán.
2. **Kiểm thử Multi-select:**
   - Chọn 1 học sinh: Chỉ hiện ca của học sinh đó.
   - Chọn 2 học sinh: Hiện ca của học sinh 1 HOẶC học sinh 2.
   - Chọn học sinh kết hợp với lọc Giáo viên / Môn học: Thỏa mãn đồng thời cả 2 điều kiện.
3. **Kiểm thử Tìm kiếm nhanh (Quick Search):**
   - Nhập chuỗi tìm kiếm trong dropdown học sinh: Danh sách options lọc tức thì theo tên và mã học sinh.
4. **Kiểm thử Nút "Xóa bộ lọc":**
   - Click "Xóa tất cả bộ lọc": `selectedStudentIds` quay về rỗng, hiển thị lại toàn bộ lịch.

#### C. Kỷ luật Bảo vệ Database Tuyệt đối (Zero-Data-Loss Harness)
- Biến môi trường bắt buộc: `DATABASE_URL=sqlite:///./edumanager_pytest.db` cho toàn bộ quá trình kiểm thử.
- Đối soát mã băm SHA-256 của `backend/edumanager.db` trước và sau test run, cam kết 0% biến động dữ liệu sản xuất.

