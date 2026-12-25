# EduManager v2.0 — AI Development Workflow

## Purpose

This document defines mandatory rules for AI-assisted development of EduManager v2.0.

These rules apply to all future implementation, refactor, migration, production-readiness, debugging, and QA tasks.

The goal is to prevent:

- false PASS results
- silent regressions
- destructive database changes
- scope creep
- duplicate architecture
- unverified infrastructure claims
- secret leakage
- uncontrolled accumulation of technical risk

## 1. Execution Evidence Rule

Do NOT mark a capability PASS based only on:

- static code inspection
- successful compilation
- successful build
- reasoning that the code "should work"

when runtime verification is required.

Use:

PASS

only when the relevant behavior was actually executed and verified.

Use:

BLOCKED

when verification requires unavailable:

- infrastructure
- credentials
- external services
- hardware
- environment

Use:

NOT VERIFIED

when execution is intentionally outside the current task scope.

Never convert BLOCKED or NOT VERIFIED into PASS based on inference.

## 2. Test Levels Must Be Reported Separately

Passing automated tests does not automatically prove the entire feature works.

Distinguish between:

- Static Verification
- Unit Test
- Integration Test
- Runtime Smoke Test
- End-to-End Test

Report them separately when relevant.

Do not write:

"fully verified"

unless all verification levels required by the task were actually executed.

## 3. Preserve Previously Verified Functionality

Before modifying an existing module:

identify the previously verified behavior that must remain unchanged.

After implementation:

retest:

- the affected functionality
- directly related regression paths

Do not assume previous PASS status remains valid after touching the same:

- code
- schema
- configuration
- integration

## 4. No Parallel Sources of Truth

When introducing or integrating:

- hooks
- services
- state management
- configuration
- database models
- migration systems
- deployment configuration

do not leave an obsolete implementation active in parallel unless there is a documented transitional reason.

After successful migration:

identify and safely remove obsolete duplicate logic.

## 5. Database Safety

For any database task:

- never modify an already-applied Alembic migration without a demonstrated and documented reason
- prefer a new corrective migration
- never perform destructive downgrade/reset/drop operations against real development or user databases
- use isolated temporary databases for destructive migration testing
- preserve existing data
- verify upgrade and rollback behavior where applicable

If an operation risks data loss:

STOP before execution.

Report the risk.

### LUẬT BẮT BUỘC: DỌN DẸP DỮ LIỆU TEST (MANDATORY TEST DATA CLEANUP RULES)

Mọi task phát triển, kiểm thử, refactor hoặc bảo trì BẮT BUỘC phải tuân thủ nghiêm ngặt 6 nguyên tắc dọn dẹp dữ liệu test dưới đây nhằm ngăn chặn triệt để tình trạng tích tụ rác dữ liệu làm sai lệch logic nghiệp vụ hoặc báo cáo:

1. **Tuyệt đối cô lập môi trường test (Absolute Test Environment Isolation):**
   - Mọi automated test (unit, integration, e2e, smoke) BẮT BUỘC phải thực thi trên cơ sở dữ liệu test riêng biệt (ví dụ: `edumanager_pytest.db`, `edumanager_e2e.db`, hoặc SQLite in-memory / temporary DB).
   - **TUYỆT ĐỐI KHÔNG** tạo, sửa, ghi hoặc xóa dữ liệu test trên production database (`backend/edumanager.db`).
   - Mọi kết nối test phải trỏ tường minh vào test database qua biến môi trường `DATABASE_URL`.

2. **Dọn dẹp triệt để dữ liệu tạo ra (Mandatory Complete Cleanup / Teardown):**
   - Mọi bản ghi fixture, entity tạo ra phục vụ test (kể cả có tiền tố `QA-`, `TEST-`,...) PHẢI được dọn dẹp sạch sẽ (delete / rollback / reset) ngay sau khi test kết thúc.
   - Bắt buộc áp dụng cơ chế tự động dọn dẹp an toàn: `tearDownClass`, `teardown`, context managers, transaction rollback, hoặc fixture cleanup (`pytest.fixture` with `yield`).
   - **Cơ chế chống lỗi (Guaranteed Teardown):** Ngay cả khi test thất bại (assertion error, unhandled exception), khối dọn dẹp (try/finally, `addCleanup`) vẫn BẮT BUỘC phải chạy để ngăn chặn rò rỉ dữ liệu rác (orphan records).

3. **Kỷ luật thứ tự xóa và ràng buộc toàn vẹn (Cascade / FK Cleanup Discipline):**
   - Khi dọn dẹp dữ liệu test có quan hệ, PHẢI xóa theo đúng thứ tự tôn trọng khóa ngoại (FK):
     - Xóa bảng phụ thuộc/quan hệ trước: `Attendance`, `LessonStudent`, `StudentClass`, `ClassTeacher`, `ClassSubject`, `LessonSeries`,...
     - Xóa bảng cha/chính sau: `Lesson`, `Class_`, `Student`, `Teacher`, `Subject`,...
   - **Không xóa ẩu:** Tuyệt đối không dùng câu lệnh xóa diện rộng thiếu điều kiện (như `DELETE FROM lessons WHERE class_id = ...`) làm xóa nhầm dữ liệu khác. Chỉ xóa đích danh các ID đã thu thập hoặc có tiền tố kiểm thử xác định.

4. **Xác minh dọn dẹp (Cleanup Verification & Integrity Sentinel):**
   - Sau khi test suite chạy xong, phải kiểm tra xác nhận môi trường test sạch: số bản ghi rác còn sót lại = 0.
   - Bắt buộc kiểm tra hash SHA-256 của production database `backend/edumanager.db` trước và sau mỗi task để đảm bảo cơ sở dữ liệu production không bị thay đổi dù chỉ 1 byte.

5. **Cấm sửa logic sản phẩm để né dữ liệu test bẩn (No Logic Tweaks for Dirty Data):**
   - Tuyệt đối KHÔNG sửa production code, query, filter hay business logic chỉ để che giấu, lọc bỏ hoặc thích ứng với dữ liệu rác từ các lần test trước để lại.
   - Mọi dữ liệu rác phải được xử lý và dọn dẹp từ gốc trong hạ tầng test, không đưa workaround vào code sản phẩm.

6. **Minh bạch và Báo cáo bắt buộc (Mandatory Reporting):**
   - Mọi báo cáo bàn giao (Developer Report trong `docs/AI_HANDOFF.md`) BẮT BUỘC phải ghi nhận đầy đủ 6 trường dữ liệu dọn dẹp:
     1. Test database đã sử dụng
     2. Dữ liệu test đã tạo
     3. Cleanup status (Đã dọn dẹp hoàn tất hay chưa)
     4. Cleanup verification (Lệnh/cách thức kiểm chứng dọn dẹp)
     5. Dữ liệu còn sót lại (Phải là 0; nếu có phải báo rõ lý do)
     6. Database production có thay đổi hay không (Kèm hash SHA-256 xác minh)

## 6. Migration Chain Verification

After every schema-changing task:

verify the Alembic chain.

At minimum check:

- alembic heads
- alembic history
- current revision

When practical:

fresh temporary DB
→ upgrade base to head
→ verify expected schema

Do not assume previous migrations remain valid after new schema changes.

## 7. Cross-Dialect Verification

SQLite PASS does NOT imply PostgreSQL PASS.

Always report PostgreSQL status separately as:

- STATIC COMPATIBILITY PASS
- RUNTIME PASS
- BLOCKED
- NOT VERIFIED

Never report PostgreSQL Runtime PASS unless PostgreSQL was actually used.

## 8. External Service Verification

The same verification rule applies to:

- Microsoft Outlook
- Docker
- PostgreSQL
- deployment environments
- third-party APIs

Mocks and unit tests verify internal logic only.

They do not replace real E2E verification when E2E is required.

## 9. Secret and Privacy Safety

Never:

- commit real secrets
- log access tokens
- log refresh tokens
- log passwords
- log client secrets
- expose Authorization headers
- expose full database credentials
- persist authorization codes unnecessarily

Before PASS:

review changed:

- logs
- configs
- environment examples
- Docker files
- deployment files

for accidental sensitive data.

## 10. Strict Scope Control

Implement only the requested task.

Do not perform:

"while I'm here"

refactors.

Do not:

- redesign unrelated modules
- rename unrelated files
- broadly reformat the repository
- upgrade unrelated dependencies
- add unrelated infrastructure
- add unrelated features

If another issue is discovered:

record it as:

FOLLOW-UP

unless it directly blocks the current task.

## 11. Minimal Fix Rule

When a regression is found:

REPRODUCE
→ ROOT CAUSE
→ MINIMAL FIX
→ TARGETED RETEST
→ RELATED REGRESSION TEST

Do not respond to a small bug with a broad rewrite.

## 12. Git Checkpoint Safety

Before implementation:

record:

- git status
- git diff
- current branch
- current HEAD

Before commit:

review:

- git status
- git diff
- staged files

Confirm:

- no unrelated files
- no secrets
- no accidental generated artifacts

Each completed implementation task should have an isolated checkpoint commit.

## 13. Project Memory Discipline

Always update CURRENT_STATE.md when task status materially changes.

Update other Project Memory files ONLY when:

- architecture changed
- database schema changed
- stable business rules changed
- deployment architecture changed
- an accepted long-term engineering decision changed

Avoid documentation churn.

## 14. No False Completion

Do not use statements such as:

- fully production ready
- completely verified
- deployment ready
- zero risks

unless evidence actually supports them.

Always list remaining:

- BLOCKED verification
- NOT VERIFIED areas
- technical debt
- external dependencies

## 15. Regression Checkpoint Rule

Do not continue architectural or production-readiness implementation indefinitely.

After approximately 3 completed implementation tasks since the last full regression audit:

recommend:

FULL PHASE REGRESSION AUDIT

before additional architectural work.

Recommend it earlier when:

- multiple high-risk tasks were completed
- authentication architecture changed
- database migrations accumulated
- deployment configuration changed
- major cross-cutting infrastructure changed

The audit must NOT introduce new features.

Its purpose is to verify accumulated changes work together.

## 16. High-Risk Change Rule

Treat these as HIGH RISK:

- database dialect migration
- database schema redesign
- authentication/security architecture
- OAuth/token architecture
- recurrence logic
- financial integrity
- bulk data migration
- destructive operations

For high-risk tasks:

- split implementation into smaller stages
- test after each stage
- do not continue past a failed checkpoint
- prefer reversible changes

## 17. Blocker Honesty

An external blocker is an acceptable result.

If verification requires unavailable infrastructure:

report:

BLOCKED

and include:

- exact blocker
- what was verified
- what remains unverified
- minimum action required to unblock it

Never treat static inspection as equivalent to runtime verification.

## 18. Before Every Task

Before coding:

1. Read `docs/AI_HANDOFF.md` for the current task, scope and acceptance criteria.
2. Read this file.
3. Read required bootstrap/context files.
4. Read CURRENT_STATE.md.
5. Read only relevant planning documentation.
6. Determine exact task scope.
7. Inspect only relevant source files.
8. Preserve repository architecture and conventions.

Before implementation, briefly report:

- Current understanding
- Scope
- Relevant files
- Implementation plan
- Risks / possible regressions
- Acceptance criteria

Then implement.

## 19. After Every Task

After implementation:

- verify affected functionality
- run relevant tests
- run typecheck/lint/build where applicable
- run related regression checks
- inspect git diff
- update the Developer Report in `docs/AI_HANDOFF.md`
- update CURRENT_STATE.md
- update other Project Memory only when justified

Final report must include:

- What changed
- Files changed
- Tests performed
- Verification level
- Result
- Known issues
- BLOCKED / NOT VERIFIED items
- Project Memory updates
- Commit
- Recommended next task

## 20. Regression Audit Check

Before recommending the next implementation task:

review:

CURRENT_STATE.md
and
PHASE_3_PLAN.md

Determine how many production-readiness implementation tasks have been completed since the last Full Phase Regression Audit.

If approximately 3 tasks have accumulated,
or multiple high-risk tasks have changed:

recommend:

Full Phase Regression Audit

instead of another implementation task.

## TASK SCOPE SAFETY CONTRACT

The following rules are mandatory for ALL future AI coding tasks.
The goal is to prevent modifying unrelated files, fixing unrelated bugs during another task, changing unrelated tests to make suites pass, hiding regressions, committing scope creep, and mixing multiple fixes into one commit.

### 1. Task File Whitelist

Before editing anything, determine the expected file scope.

Report:

```markdown
## Planned Files

Files expected to change:
- ...

Files that must NOT change:
- ...
```

If an additional file becomes necessary during implementation:

STOP before editing it.

Explain:
- why the file is needed
- whether it is inside task scope
- whether the task should be expanded

Do not silently expand scope.

### 2. No Unrelated Fixes

If any unrelated bug, failing test, warning, broken feature, stale data, or suspicious behavior is discovered:

DO NOT FIX IT automatically.

Record it as:

```markdown
UNRELATED ISSUE FOUND

- File/module: ...
- Symptom: ...
- Reproduction if known: ...
- Severity: ...
- Blocks current task: YES / NO
```

Then continue current task only if safe.

If it blocks verification:
STOP and return `NEEDS REVIEW`.

Do not combine unrelated fixes into the current commit.

### 3. Test Failure Safety

A failing test must NOT automatically be edited.

When an existing test fails:

First classify the failure:
- **A. Current task caused regression:** fix production code within current task scope.
- **B. Existing unrelated failure:** do not fix it in current task.
- **C. Test environment/data contamination:** restore test environment/data safely.
- **D. Test itself appears incorrect:** do NOT modify the test automatically. Report why the test appears wrong and STOP for review.
- **E. Unknown:** STOP and investigate before changing code.

Never change an existing test merely to make the suite green.

### 4. Tests Are Specifications

Existing regression tests are treated as project specifications unless the task explicitly authorizes changing them.

Do not:
- weaken assertions
- remove assertions
- skip tests
- mark tests xfail
- change fixtures
- change expected values

unless the current task specifically requires it and the reason is documented.

### 5. No Drive-By Improvements

Do not make opportunistic improvements such as:
- refactoring nearby code
- sorting another screen
- renaming unrelated variables
- formatting unrelated files
- adding convenience scripts
- changing package.json
- changing backend while fixing frontend
- changing docs unrelated to the task

unless explicitly required.

"While I am here" changes are prohibited.

### 6. Change Budget

Prefer the smallest correct implementation.

Before editing, estimate:
```markdown
Expected files changed:
N
```

If actual changed files exceeds expected scope materially:
STOP and review why.

A small bug fix should not unexpectedly modify many unrelated modules.

### 7. Pre-Commit Scope Audit

Before every commit run:
```bash
git status
git diff --stat
git diff
```

Then classify EVERY changed file:
- `IN SCOPE` or `OUT OF SCOPE`

Required:
`OUT OF SCOPE = 0`

If any out-of-scope file exists:
restore it before commit.

Do not commit until scope is clean.

### 8. Git Staging Safety

Never use broad staging blindly for focused tasks.

Avoid:
```bash
git add .
git add -A
```

Prefer explicit paths:
```bash
git add path/to/file1 path/to/file2
```

Before commit run:
```bash
git diff --staged --stat
git diff --staged
```

Verify every staged hunk belongs to current task.

### 9. Data Safety

Do not modify real/dev data merely to make tests pass.

Tests should use:
- isolated test DB
- fixtures
- temporary records

If test data contamination is found:
clean the test environment.

Do not alter production/business logic to accommodate dirty test data.
All test executions must strictly comply with the 6 mandatory rules in "LUẬT BẮT BUỘC: DỌN DẸP DỮ LIỆU TEST" (Section 5).

### 10. Cross-Layer Safety

- **Frontend task:** Do not modify backend unless explicitly required.
- **Backend task:** Do not modify frontend unless explicitly required.
- **Docs task:** Do not modify runtime code.
- **Test task:** Do not modify production behavior unless explicitly requested.

If cross-layer change becomes necessary:
STOP and report it before editing.

### 11. Stop Conditions

Immediately STOP and report before continuing if:
- unrelated existing test fails
- required change expands outside declared scope
- migration is unexpectedly required
- database schema behavior is unclear
- existing test appears wrong
- production data may be affected
- unrelated module needs modification
- unknown process/environment issue affects verification
- task requires changing more architecture than expected

Do not improvise around these conditions.

### 12. Final Verification Matrix

Every task final report must include:

```markdown
## Scope Audit

Expected changed files:
...

Actual changed files:
...

Unexpected files:
NONE / list

Unrelated fixes included:
NO / YES

Existing tests modified:
NO / YES

If YES:
explicit authorization:
YES / NO

## Verification

Targeted test:
PASS / FAIL

Regression test:
PASS / FAIL / BLOCKED

Typecheck:
PASS / FAIL / N/A

Build:
PASS / FAIL / N/A

## Git

git diff reviewed:
YES / NO

git diff --staged reviewed:
YES / NO

Only in-scope files staged:
YES / NO

Working tree:
CLEAN / DIRTY
```

### 13. PASS Rule

A task may only report PASS if ALL are true:
- requested behavior implemented
- acceptance criteria pass
- no unexplained regression
- no unrelated file changes
- no unrelated test changes
- no test weakened to make suite pass
- staged diff reviewed
- commit contains only task scope
- working tree clean

Otherwise:
`NEEDS FIX` or `BLOCKED`

Never report PASS just because build/tests are green.

### 14. Discovered Issue Handoff

If an unrelated issue is discovered, include at the end:

```markdown
## Follow-up Issue

Title:
...

Module:
...

Observed:
...

Evidence:
...

Suggested next task:
...
```

Do NOT implement it automatically.

## Current Project-Specific Reminder

At the current project state:

Phase 3 has already accumulated several implementation tasks:

- P3-01 Alembic Baseline
- P3-02 Outlook OAuth persistent state
- P3-03 PostgreSQL compatibility work
- P3-04 Dockerization
- P3-05 Database indexes

P3-03 PostgreSQL runtime E2E remains BLOCKED because PostgreSQL/Docker
runtime has not yet been available on the host.

Therefore:

After at most ONE additional production-readiness implementation task,
stop recommending more implementation work and recommend:

FULL PHASE 3 REGRESSION AUDIT

unless an urgent blocker must be fixed first.


## ANTI RELIABILITY MODE
This section contains mandatory rules to ensure correctness and safety during agentic QA workflows.

- **PLAN -> IMPLEMENT -> VERIFY:** Work must flow through Phase 1 (Plan), Phase 2 (Implement), and Phase 3 (Verify). Do not mix ongoing patching into a run being presented as final verification. If verification fails, return `NEEDS FIX` and start a new implementation loop.
- **No test weakening:** Never weaken assertions, remove tests, skip tests, or modify fixtures simply to make the suite green unless explicitly authorized.
- **Final-result-wins rule:** If an earlier test passed but the final fresh run fails, the TASK STATUS = `NEEDS FIX`. No report may claim `VERIFIED` based on older evidence. Command result always wins.
- **UI behavior requires browser evidence:** Feature functionality verified by Playwright E2E is mandatory for UI work.
- **No-self-approval rule:** The AI agent must never state that an artifact is approved, deploy is approved, or merge is approved, and must not declare "no further action is needed" unless the user explicitly approved it.
- **Two-attempt stop rule:** If you make 2 failed implementation attempts, you must STOP and re-diagnose. Do not keep thrashing code changes.
- **No production DB writes during QA:** Automated QA/test/debug must NEVER modify the production database `edumanager.db`.
- **Temporary artifact cleanup:** Temporary reports, debug scripts, and outputs must be cleaned up before task completion.
- **Exact evidence required before PASS:** A task must report exact requested evidence metrics (e.g., hash checksums, test counts) before claiming `PASS`.

## Canonical Safe QA Gates

The canonical safe QA commands for testing and regression gates are:

- **Canonical fast gate:** `python qa_safe.py backend` (focused backend suite)
- **Canonical full backend gate:** `python qa_safe.py backend-full` (entire backend pytest suite; baseline 231 passed / 0 failed)
- **Canonical browser gate:** `python qa_safe.py e2e` (browser regression via Playwright)
- **Canonical combined gate:** `python qa_safe.py all` (normal safe QA orchestration)

All gates enforce strict isolation against disposable databases (`edumanager_pytest.db` / `edumanager_e2e.db`) with baseline and post-test production DB integrity verification (`qa_db_guard.py`).
