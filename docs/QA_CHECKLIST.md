# EduManager — AI QA Checklist

Checklist ngắn dùng cùng `docs/AI_HANDOFF.md`. Quy tắc đầy đủ nằm trong `docs/AI_WORKFLOW.md` và `docs/qa/AI-HANDOFF-PROTOCOL.md`.

## Trước khi triển khai

- [ ] Đọc `docs/AI_HANDOFF.md`, `docs/CURRENT_STATE.md` và các tài liệu liên quan.
- [ ] Requirement do Product Owner quyết định đã rõ.
- [ ] Acceptance criteria có thể kiểm tra được.
- [ ] Đã khai báo planned files và out of scope.
- [ ] Đã xác định dữ liệu, migration, credential hoặc external service có rủi ro.

## Kiểm tra của Antigravity

- [ ] Tái hiện hoặc xác nhận root cause trước khi sửa.
- [ ] Chỉ sửa trong scope; không sửa test để làm xanh suite.
- [ ] Không ghi vào production DB; dùng DB test cô lập.
- [ ] Chạy kiểm tra phù hợp và ghi nguyên lệnh/kết quả:
  - [ ] Backend targeted test.
  - [ ] `python qa_safe.py backend` hoặc gate phù hợp.
  - [ ] Frontend typecheck/build.
  - [ ] Lint nếu có phạm vi áp dụng.
  - [ ] Browser E2E cho thay đổi UI.
- [ ] Kiểm tra migration chain nếu có thay đổi schema.
- [ ] Phân biệt rõ `PASS`, `BLOCKED` và `NOT VERIFIED`.
- [ ] Cập nhật Developer Report trong `docs/AI_HANDOFF.md`.

## Kiểm tra QA của ChatGPT

- [ ] Đọc diff và report; không chỉ dựa vào lời mô tả của developer.
- [ ] Retest đúng precondition, steps và dữ liệu được ghi trong handoff.
- [ ] Kiểm tra acceptance criteria và regression trực tiếp liên quan.
- [ ] Với UI, có evidence từ thao tác trình duyệt hoặc Playwright.
- [ ] Với PostgreSQL, Docker, Outlook hoặc dịch vụ ngoài, báo runtime riêng; mock không thay thế E2E thật.
- [ ] Ghi Actual result, evidence, trạng thái từng AC và quyết định QA.
- [ ] Chỉ ChatGPT QA đánh dấu `PASS`.

## Handoff tối thiểu phải có

- Handoff ID và trạng thái.
- Requirement, acceptance criteria, planned files và out of scope.
- Root cause, files changed và implementation summary.
- Lệnh kiểm tra thực tế, số lượng test và verification level.
- Retest steps, expected result và regression đã kiểm tra.
- Known risks, migration notes và phần chưa kiểm tra.
- Next action rõ ràng.
