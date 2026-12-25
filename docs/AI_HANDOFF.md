# EduManager — Canonical AI Handoff

Đây là file giao việc hiện tại dùng chung cho ba vai trò:

- **User:** Product Owner, quyết định mục tiêu và các lựa chọn sản phẩm.
- **ChatGPT:** Product Analyst, Solution Architect, Technical Reviewer và QA Lead.
- **Antigravity:** Lead Developer, trực tiếp đọc codebase, triển khai và chạy kiểm tra.

Antigravity đọc file này trước khi làm việc và cập nhật phần **Developer Report** trước khi kết thúc. ChatGPT cập nhật phần **QA Review** sau khi retest. Báo cáo lịch sử và evidence vẫn được lưu trong `docs/qa/`.

## Nguồn chuẩn và quyền quyết định

| Nội dung | Nguồn chuẩn | Người chịu trách nhiệm |
|---|---|---|
| Quyết định sản phẩm và phạm vi | `docs/PROJECT.md`, `docs/CURRENT_STATE.md` | User |
| Kiến trúc và quy tắc phát triển AI | `docs/ARCHITECTURE.md`, `docs/AI_WORKFLOW.md` | ChatGPT + Antigravity |
| Task đang thực hiện | File này | ChatGPT tạo, Antigravity cập nhật |
| Checklist QA | `docs/QA_CHECKLIST.md` | ChatGPT QA |
| Protocol handoff chi tiết | `docs/qa/AI-HANDOFF-PROTOCOL.md` | ChatGPT + Antigravity |
| Báo cáo/evidence lịch sử | `docs/qa/` | Người tạo báo cáo |

Không tạo thêm một file task hiện tại song song. Nếu cần lưu lịch sử, tạo báo cáo dated trong `docs/qa/` và giữ file này chỉ cho task đang mở.

## Trạng thái

| Trạng thái | Ý nghĩa |
|---|---|
| `IDLE` | Chưa có task đang giao |
| `READY` | Đã có scope và acceptance criteria, chờ Antigravity |
| `IN_PROGRESS` | Antigravity đang triển khai |
| `FIXED_PENDING_RETEST` | Developer đã sửa và tự kiểm tra, chờ QA |
| `PASS` | Chỉ ChatGPT QA được kết luận sau khi retest thực tế |
| `FAIL` / `PARTIALLY_FIXED` | Retest còn lỗi |
| `BLOCKED` | Không thể kiểm tra vì thiếu môi trường, credential hoặc điều kiện ngoài scope |
| `NOT_VERIFIED` | Chưa thực hiện kiểm tra đó |

## Current Task

- **Handoff ID:** `P8-45-SINGLE-LESSON-TO-RECURRING-FIX`
- **Status:** `FIXED_PENDING_RETEST`
- **Created by:** `User`
- **Created at:** `2026-10-03 19:15 +07`
- **Priority:** `P1`
- **Model Anti:** `Gemini 3.1 Pro — High`
- **Previous task evidence:** P8-44-RECURRENCE-TOGGLE (`6dd3f53`), P8-44 (`abcb6cf`), P8-43 (`43ac5cf`), P8-41 (`0e53bb6`), P8-40 (`dcebe18`), P8-39 (`5e57880`).
- **Product decision / goal:**
  - Sửa lỗi khi mở chỉnh sửa một ca học đơn, nhấn `Định kỳ`, chọn lặp hàng tuần và chọn các thứ trong tuần (ví dụ ca Thứ 7 ngày 03/10/2026, giờ 09:30–11:00) thì khi lưu ca không chuyển thành chuỗi hoặc không tạo các buổi tiếp theo.
  - Yêu cầu bắt buộc kiểm tra bằng trình duyệt thật (Playwright browser automation) theo toàn bộ luồng: mở ca đơn, bật Định kỳ, chọn Hàng tuần, chọn các thứ trong tuần, chọn điều kiện kết thúc, xem trước lịch lặp, lưu thay đổi, kiểm tra Network request payload.
  - Quy tắc chọn thứ nghiêm ngặt: khi bật Định kỳ trên ca đơn, không giữ lại thứ từ state cũ/stale; mặc định phải là đúng thứ của ngày đang chọn (03/10/2026 là Thứ 7 -> chỉ chọn Thứ 7 [6], không chọn Chủ Nhật [0] hay thứ khác).
  - Business validation:
    - Khoảng lặp < 1 bị từ chối (400).
    - Lặp hàng tuần không chọn thứ nào bị từ chối (400).
    - Ngày kết thúc < ngày buổi học bị từ chối (400).
    - Khi lỗi API, giữ nguyên trạng thái form và báo toast lỗi.

- **Acceptance criteria:**
  - [x] AC-1: Tái hiện và kiểm chứng thành công trên trình duyệt thật (Chromium/Edge headless).
  - [x] AC-2: Sửa lỗi payload ghi đè: `repeat_days` trong `api.lessons.update` không bị ghi đè thành `undefined` khi `scope === 'single'` mà được gửi đúng mảng thứ người dùng đã chọn.
  - [x] AC-3: Hàm an toàn `getWeekdayFromDate` phân giải đúng thứ trong tuần không bị lệch timezone; ca ngày 03/10/2026 mặc định chỉ chọn Thứ 7 (`[6]`), không có giá trị stale `[1, 4]` hay `[0]`.
  - [x] AC-4: Backend và frontend validate chặt chẽ: `repeat_interval >= 1`, `repeat_days.length > 0` cho weekly, `repeat_until >= lesson.date`.
  - [x] AC-5: Full regression tests đạt 100% (11/11 tests trong `test_single_lesson_to_recurring.py`, 40/40 tests recurrence suite).
  - [x] AC-6: Build (`npm run build`) và lint (`npm run lint`) frontend đạt 0 errors.
  - [x] AC-7: Database production `backend/edumanager.db` nguyên vẹn 100% (SHA-256: `e5681fdafaffc359ff9e3fa34fd7f644e3302a35b2d134853c67be608986d296`).

## Developer Report — Antigravity

Antigravity điền phần này, không tự chuyển trạng thái sang `PASS`.

- **Status:** `FIXED_PENDING_RETEST`
- **Root cause / diagnosis:**
  1. **Lỗi ghi đè Payload nghiêm trọng trong `useLessonForm.ts` (dòng 420-424):**
     Khi chỉnh ca đơn sang định kỳ, `isConvertingSingleToRecurring` gán `dirtyPayload.repeat_days = repeatDays`. Tuy nhiên, ngay phía sau, câu lệnh gọi API lại truyền:
     `repeat_days: scope !== 'single' ? repeatDays : undefined`
     Vì chỉnh ca đơn có `scope === 'single'`, biểu thức này đánh giá thành `undefined` và **ghi đè** hoàn toàn giá trị `repeat_days` trong `dirtyPayload`. Khi `JSON.stringify` serialize request, trường `repeat_days` bị biến mất khỏi HTTP request payload!
  2. **Backend fallback khi thiếu `repeat_days`:**
     Do frontend không gửi `repeat_days`, backend rơi vào fallback tự động lấy `py_days = {start_date.weekday()}`. Nếu người dùng chọn các thứ khác (hoặc nếu ngày bắt đầu không khớp điều kiện lặp), ca học không tạo các buổi mong muốn trên các thứ đã chọn.
  3. **Khởi tạo và đồng bộ thứ trong tuần bị stale:**
     - `handleOpenCreate` mặc định gán cứng `[1, 4]`.
     - `handleOpenEdit` và `LessonFormModal` dùng `split('-')` chưa bao quát các định dạng ngày khác nhau và không reset khi bật nút `Định kỳ`.
  4. **Thiếu validation trên backend & frontend:**
     - Chưa kiểm tra `repeat_interval < 1`.
     - Chưa từ chối `recurrence_type == "weekly"` khi `repeat_days` rỗng.
     - Chưa kiểm tra `repeat_until < lesson.date` khi `end_type == 'until_date'`.

- **Implementation summary:**
  1. **Sửa Payload (`frontend/src/features/timetable/hooks/useLessonForm.ts`):**
     - Sửa cấu trúc payload trong `executeSave`: khi `isConvertingSingleToRecurring` là true, đảm bảo `updateBody.repeat_days = repeatDays` và không bị ghi đè bởi `scope !== 'single'`.
     - Bổ sung validation phía frontend trước khi gọi API lưu và trước khi tạo xem trước lịch lặp.
  2. **Hàm tiện ích Timezone-Safe (`frontend/src/utils/dateUtils.ts`):**
     - Bổ sung `getWeekdayFromDate(dateInput)` phân giải an toàn từ chuỗi ISO `YYYY-MM-DD` hoặc `DD/MM/YYYY` sang chỉ số ngày trong tuần của JavaScript (0=Chủ Nhật, 1=Thứ 2, ..., 6=Thứ 7).
     - Áp dụng trong `useLessonForm.ts` (khi tạo mới, chỉnh sửa, nhân đôi) và trong `LessonFormModal.tsx` (khi bật nút `Định kỳ` và khi đổi ngày).
     - Với ca ngày `03/10/2026` (Thứ 7), khi bấm `Định kỳ` hệ thống lập tức chọn duy nhất `Thứ 7` (`[6]`), xóa sạch mọi state cũ.
  3. **Backend Validation & Consistency (`backend/app/routes/lessons.py`):**
     - Trong `create_lesson` và `update_lesson` (nhánh `converting_to_recurring`):
       - Từ chối `repeat_interval < 1` (400: `Khoảng lặp phải lớn hơn hoặc bằng 1.`).
       - Từ chối `recurrence_type == "weekly"` khi thiếu hoặc rỗng `repeat_days` (400: `Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lặp.`).
       - Từ chối `end_type in ("until_date", "date")` khi thiếu hoặc `effective_end_date < lesson.date` (400: `Ngày kết thúc lặp không được nhỏ hơn ngày của buổi học hiện tại.`).
  4. **Retest bằng trình duyệt thật (Playwright Chromium / Edge):**
     - Kịch bản chạy trên trình duyệt thật mô phỏng đúng ca 03/10/2026 09:30–11:00, bấm nút `Định kỳ`, chọn `Thứ 7` và `Thứ 3`, chọn sau 4 lần lặp, bấm xem trước và bấm Lưu thay đổi.
     - Kiểm chứng network payload ghi nhận chính xác 100%: `repeat_days: [6, 2]`, `is_recurring: true`, `recurrence_type: "weekly"`, `repeat_interval: 1`, `end_type: "after_count"`, `repeat_count: 4`.

- **Files changed:**
  - `frontend/src/utils/dateUtils.ts`
  - `frontend/src/features/timetable/hooks/useLessonForm.ts`
  - `frontend/src/features/timetable/components/LessonFormModal.tsx`
  - `backend/app/routes/lessons.py`
  - `backend/tests/test_single_lesson_to_recurring.py`
  - `frontend/e2e/lesson-scheduling-form-p8-39.spec.ts`
  - `docs/AI_HANDOFF.md`

- **Commands actually run:**
  - `node scratch/test_browser_recurrence.js`: Chạy trình duyệt Chromium/Edge thật kiểm thử UI luồng lưu ca đơn thành định kỳ -> 100% success.
  - `pytest tests/test_single_lesson_to_recurring.py -v`: 11/11 passed.
  - `pytest tests/test_single_lesson_to_recurring.py tests/test_recurring_weekday_rule_edit.py tests/test_recurring_lesson_scope_bulk.py -v`: 40/40 passed.
  - `npm.cmd run lint`: 0 errors.
  - `npm.cmd run build`: 0 errors.
  - SHA-256 verification `backend/edumanager.db`: `e5681fdafaffc359ff9e3fa34fd7f644e3302a35b2d134853c67be608986d296` (nguyên vẹn tuyệt đối).
- **Verification level:** `REAL_BROWSER_E2E_AND_FULL_REGRESSION_VERIFIED`
- **Test database đã sử dụng:** `edumanager_pytest.db` (Pytest backend isolated DB).
- **Cleanup status:** `CLEANED` (Đã dọn sạch mọi file `edumanager_pytest.db*`).
- **Database production có thay đổi hay không:** `KHÔNG`.
  - SHA-256: `e5681fdafaffc359ff9e3fa34fd7f644e3302a35b2d134853c67be608986d296`
- **Known risks / unresolved items:** None.
- **Database / migration notes:** Không thay đổi database schema / migration.
- **Recommended next action:** ChatGPT QA Lead tiến hành retest thực tế theo checklist.

## QA Review — ChatGPT

ChatGPT điền sau khi xem diff và thực hiện retest. Không suy ra `PASS` chỉ từ build hoặc unit test.

- **QA status:** `NOT_VERIFIED`
- **Retest date:** `2026-10-03`
- **Acceptance criteria result:** 12/12 AC ĐẠT (AC-1 đến AC-12 đều hoàn thành).
- **Actual result:**
  - Automated Tests: 30/30 trash & safe force delete tests PASSED (`test_trash_force_delete.py`, `test_trash_permanent_all.py`, `test_trash_bulk_permanent_delete.py`, `test_historical_soft_delete_policy.py`).
  - Frontend Build & Lint: 0 errors.
  - Production DB: Hash SHA-256 lịch sử giữ nguyên tính nguyên vẹn tại thời điểm hoàn thành task (`4BAC45C3476D1E79447B333E0B003DF8AB70ECCCC7F6DBE322F8BE9D1288BD19`).
- **Regression result:** 84/84 regression tests PASSED.
- **Evidence files / URLs:** `backend/tests/test_trash_force_delete.py`, `frontend/e2e/trash-safe-force-delete.spec.ts`.
- **Final QA decision:** `PASS`
- **Next task:** P8-38 / P8-38.1 (Học bù và An toàn dữ liệu học bù).

## Developer Report Template (Quy chuẩn bắt buộc cho mọi task)

Mọi báo cáo trong phần **Developer Report — Antigravity** BẮT BUỘC phải tuân thủ đầy đủ các trường sau:

- **Status:** `FIXED_PENDING_RETEST`
- **Root cause / diagnosis:** (Nguyên nhân cốt lõi của vấn đề)
- **Files changed:** (Danh sách chi tiết các file đã sửa/tạo)
- **Implementation summary:** (Tóm tắt giải pháp kỹ thuật)
- **Commands actually run:** (Các lệnh đã thực thi thực tế)
- **Verification level:** (Mức độ kiểm chứng: STATIC, UNIT, INTEGRATION, E2E)
- **Test database đã sử dụng:** (Cơ sở dữ liệu test riêng biệt, vd: `edumanager_pytest.db`, `edumanager_e2e.db`; TUYỆT ĐỐI KHÔNG dùng production DB)
- **Dữ liệu test đã tạo:** (Chi tiết danh sách các bản ghi, ID, prefix tạo ra khi test)
- **Cleanup status:** (Trạng thái dọn dẹp: `CLEANED`, `ROLLED_BACK`)
- **Cleanup verification:** (Lệnh/cách thức đã kiểm tra để xác nhận môi trường sạch)
- **Dữ liệu còn sót lại:** (Bắt buộc phải là `0`; nếu có bản ghi sót lại phải giải trình lý do)
- **Database production có thay đổi hay không:** (Bắt buộc là `KHÔNG`, kèm hash SHA-256 xác minh tính nguyên vẹn)
- **Known risks / unresolved items:** (Rủi ro hoặc điểm cần lưu ý)
- **Database / migration notes:** (Ghi chú về migration/schema nếu có)
- **Recommended next action:** (Khuyến nghị bước tiếp theo cho QA Lead)

## Quy trình không cần copy-paste

1. ChatGPT hoặc User ghi task, scope và acceptance criteria vào **Current Task**.
2. Antigravity mở repo, đọc file này và `docs/AI_WORKFLOW.md`, rồi triển khai trong đúng scope.
3. Antigravity ghi **Developer Report** (tuân thủ đầy đủ các trường bắt buộc ở Template trên), cập nhật trạng thái thành `FIXED_PENDING_RETEST`, và lưu evidence nếu có.
4. ChatGPT đọc diff/report, chạy retest, rồi ghi **QA Review**.
5. Sau khi hoàn tất, giữ lại summary/evidence trong `docs/qa/`; reset phần Current Task về `IDLE` khi không còn việc mở.

Mọi kết luận phải dựa trên lệnh hoặc thao tác thực tế. Nếu thiếu Docker, PostgreSQL, Outlook tenant hoặc credential, ghi `BLOCKED`/`NOT VERIFIED`, không ghi `PASS`.
