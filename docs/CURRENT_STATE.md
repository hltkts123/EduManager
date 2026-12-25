# EduManager v2.0 - Current State

*This file is the WORKING MEMORY for the project. Keep it concise. Do not use this as a historical log.*

*Last updated: 2026-12-02 — Hoàn tất cả 4 Đợt nâng cấp (Đợt 0 → Đợt 3: TASK-UPG-00A .. TASK-UPG-20) trên nhánh master*

---

## Master Branch

| Field | Value |
|---|---|
| Branch | master |
| Snapshot Backup Branch | `backup/pre-upgrade-2026-12-01` (tạo ngay sau `TASK-UPG-00A`) |
| Working tree | CLEAN — lịch sử commit sạch theo từng `TASK-UPG-*` + `.gitattributes` |

---

## Canonical Safe QA Gates

- **Canonical backend gate:** `python qa_safe.py backend` (chạy toàn bộ backend `pytest` trên DB tạm cách ly `%TEMP%\edumanager_pytest.db` kèm khóa `qa_db_guard.py`)
- **Canonical unit gate:** `python qa_safe.py unit` (chạy Vitest frontend + `node --test` Desktop kèm `qa_db_guard.py`)
- **Frontend static gate:** `cd frontend && npx oxlint && npx tsc -p tsconfig.app.json --noEmit --incremental false && npm run build` (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`)
- **Desktop static/unit gate:** `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/Test-EduManager-Desktop.ps1`
- **Production DB guard (`TASK-UPG-00A`):** `backend/app/database.py` áp dụng cơ chế **fail-closed** (`EDUMANAGER_ALLOW_PROD_DB=1` chỉ cấp từ launcher vận hành thực, chặn tuyệt đối trong ngữ cảnh `pytest`/`unittest`/`QA_RUN_ID`)
- **Known local environment blockers (cần môi trường/chứng thư khi release):** chưa có chứng thư ký số Windows Authenticode để ký NSIS installer, chưa có `docker` CLI cục bộ để chạy `docker compose up/config`, và chưa cài trình duyệt Chromium của Playwright cho `qa_safe.py e2e`.

These commands:
1. Record SHA256 + sizes of `backend/edumanager.db`, `-wal`, `-shm` + row counts (on isolated temp copy in `qa_db_guard.py`)
2. Clean and run isolated tests using disposable `%TEMP%` / `edumanager_pytest.db` / `edumanager_e2e.db`
3. Verify production DB companion files are byte-identical and untouched after the run
4. Acquire `.runtime/qa_safe.lock` to refuse concurrent invocations

---

## Production Database Baseline

| Field | Value |
|---|---|
| File (`edumanager.db`) | `1,798,144` bytes — SHA256 `44B3D6C984FCCC29018A43D90CC45EF08C1E927344444CE3BA7ED8AA4B6BCAE5` |
| File (`edumanager.db-wal`) | `4,210,672` bytes — SHA256 `DB3867C58F2C7260CF05D12834B71CCA8AA0BC727000D9F0F45B3F7CC65CDA59` |
| File (`edumanager.db-shm`) | `32,768` bytes — SHA256 `3C309C3CCE9E95F8CF626A5CF86C7AB54DA6E8E4E3ED246A257B2B748AF38C81` |
| Lessons / LessonStudents | 2,212 / 2,748 |
| Attendance | 402 |
| Payments / Invoices | 47 / 105 |
| Students / Classes / Teachers / Users | 27 / 39 / 12 / 1 |

**No QA run may write to these files. Violation triggers `qa_db_guard.py` abort and fail-closed guard.**

---

## Known Data-Quality Defects (Pre-Existing, Not Repaired)

These defects exist in the recovered production DB and pre-date P7-00:
- NONE. 
  - Unauthorized orphan cleanup was reconciled and adopted after forensic verification (P7-08/P7-09).
  - Later QA contamination of +120/+120 was identified and removed.
  - Production WAL was checkpointed under controlled cleanup.
  - QA production-DB guard was strengthened.

---

## Known Test Failures (Excluded from Safe Suite)

These tests are NOT part of `qa_safe.py all`. They fail against the pytest DB and are pre-existing.

| Test | File | Expected | Got | Classification |
|---|---|---|---|---|
| NONE | | | | All backend tests are now passing 577/577. |

**Impact on app:** NONE.
**Blocks safe QA baseline:** NO. Full backend suite passes 577/577.

---

## Verified Feature Matrix

| Feature | Status | Evidence |
|---|---|---|
| Classes CRUD + filters + sorting | VERIFIED | test_smoke_suite, test_class_grade_derivation |
| Students CRUD + filters + sorting | VERIFIED | test_smoke_suite, test_duplicate_membership |
| Teachers CRUD + filters + sorting | VERIFIED | test_smoke_suite |
| Subjects CRUD + filters + sorting | VERIFIED | test_smoke_suite |
| Timetable / Schedule view | VERIFIED | e2e/schedule-sort.spec.ts (8/8) |
| Student → Class → Teacher → Schedule flow | VERIFIED | test_qa_suite, test_smoke_suite |
| Class grade derivation | VERIFIED | test_class_grade_derivation |
| Duplicate StudentClass prevention | VERIFIED | test_duplicate_membership |
| Post-class reminder refresh | VERIFIED | test_post_class_reminders |
| Recurring lesson scope editing | VERIFIED | test_recurring_lesson_scope_bulk (9/9), test_recurrence_rule_integrity (2/2) |
| Bulk lesson editing | VERIFIED | test_recurring_lesson_scope_bulk |
| Recurring weekday editing | VERIFIED | test_recurring_weekday_rule_edit (20/20), e2e/recurring-weekday-edit.spec.ts (9/9 Chromium) |
| Recurrence repeat_days persistence | VERIFIED | test_recurrence_create (9/9) |
| Pytest DB isolation | VERIFIED | `backend/conftest.py` `DATABASE_URL` override via env |
| Playwright DB isolation | VERIFIED | `frontend/playwright.config.ts` safety guard + `edumanager_e2e.db` |
| QA Safety Harness | VERIFIED | test_safety_harness (19/19), `qa_safe.py all` 4/4 sequential runs PASS |
| Combined QA workflow (`qa_safe all`) | VERIFIED | 3 sequential PASS (58s/62s/67s), plus 1 final confirmation |
| Attendance (mobile + desktop) | VERIFIED | test_attendance_and_cascade, Playwright E2E 13 tests |
| Teacher Payroll summary | VERIFIED | test_payroll, `GET /teachers/payroll/summary` |
| Tuition receipt printing | VERIFIED | `ReceiptModal.tsx`, print CSS |
| Student progress report | VERIFIED | test_student_progress_report, `GET /reports/student-progress` |
| Audit log view | VERIFIED | test (P5-04), `AuditLogs.tsx` |
| Role-aware navigation + RBAC | VERIFIED | test_auth_security (partial), test_security_rbac |
| Import atomicity | VERIFIED | single import request is atomic; fatal failure rolls back the batch; existing data remains unchanged. |
| Outlook OAuth state | VERIFIED | test_outlook_oauth_state |
| DB backup/restore | VERIFIED | test_backup_restore, `docs/BACKUP_RESTORE.md` |
| Tuition 20th Cut-off Projection (TASK-01) | VERIFIED | `test_tuition_projection.py` (12/12), Bulk invoice modal, breakdown actual/projected/deducted |
| Timetable Student Filter (TASK-02) | VERIFIED | `test_timetable_student_filter.py` (5/5), Multi-select student filter with fast search on TimetableToolbar |
| Weekly Summary Reports & Zalo Card (TASK-03) | VERIFIED | `test_weekly_reports.py` (7/7), Center & student weekly summary, customizable Zalo card generator |

---

## Blocked / Partial Infrastructure

| Area | Status | Reason |
|---|---|---|
| Docker runtime | BLOCKED | No Docker daemon on host |
| PostgreSQL E2E | BLOCKED | No Postgres runtime; code is compatible but untested at runtime |
| Outlook live calendar sync | NOT VERIFIED | Requires real Microsoft tenant and OAuth tokens |
| Zalo live message delivery | NOT VERIFIED | Requires an approved official template, provider endpoint and credentials; preview/manual copy flow is available |
| Streaming import chunks | PARTIAL | Currently bounded 10 MB read; chunked streaming not implemented |

---

## Current Product Area Status

| Module | Capability | Verified | Known Issues |
|---|---|---|---|
| Classes | Full CRUD, multi-view, filters, sort, teacher/subject/grade linkage | YES | None |
| Students | Full CRUD, class membership, filters, sort | YES | None |
| Teachers | Full CRUD, subject/grade linkage, payroll summary | YES | None |
| Subjects | Full CRUD, grade linkage, filters | YES | None |
| Timetable | Schedule view, create/edit/delete lessons, recurring series, weekday editing, bulk edit | YES | None |
| Attendance | Mobile + desktop entry, cascade delete, stats | YES | None |
| Tuition/Payments/Invoices | Invoice creation, payment entry, debt summary, receipt print, editable manual tuition notices with templates/history/batch preview | YES | Zalo live delivery still requires official provider credentials/template |
| Parent Portal | Linked-student scope with schedule, attendance and tuition summary | YES | Invitation/activation flow and parent messaging/support workflows remain future work |
| Reports | Student progress report (factual, printable) | YES | No comparative/trend analysis |
| Settings/Auth | Login, JWT, role-based access, user management | YES | None |
| Dashboard | KPIs, today sessions, post-class reminders, alerts | YES | None |

## P8-01, P8-02, P8-03, P8-04, P8-05 LessonStudent Snapshot Behavior
- **Verified Fix (P8-02):** Removed dynamic fallback to `student_classes` when a lesson has 0 `lesson_students`. Empty class snapshots now remain legitimately empty, and later class additions do not retroactively leak into old lessons.
- **Explicit Sync (P8-03):** Lesson snapshots remain immutable unless the user explicitly syncs them from the current class roster. Sync is allowed only for eligible future lessons (not in the past, no attendance recorded). There is no automatic series-wide sync.
- **Roster Protection (P8-04):** A lesson's `LessonStudent` roster is explicitly protected against mutation once attendance is recorded. Attempts to explicitly change `student_ids` or sync from class are rejected with 400 Bad Request. In recurring series edits (`following`, `all_series`), roster mutations are rejected if any sibling in the scope is protected. Additionally, deleting a student or withdrawing them from a class cascades to soft-delete their future unprotected lesson assignments, but safely ignores their historical protected lesson assignments.
- **Derived Student Count (P8-05):** Lesson student count is strictly derived from active `LessonStudent` rows (`deleted_at.is_(None)`). There is no manual student-count source of truth or input field. There is no fallback to `student_classes` count for empty snapshots (empty snapshot => count 0). Any legacy/stored count field is non-authoritative, and table column removal remains deferred to a later migration.
- **Current Behavior:**
  - On lesson creation (single or recurring), active students from `student_classes` are snapshotted into `lesson_students`.
  - Each recurring occurrence receives independent `lesson_students` rows.
  - Adding or removing students from a class later does NOT alter existing `lesson_students` rows.
  - Attendance relies on the union of `lesson_students` and `student_classes`.
  - Tuition invoices depend solely on `student_classes`, not `lesson_students`.
## P8-06 Duplicate Relationship Audit Findings
- **Production Duplicate Counts:**
  - `LessonStudent (lesson_id, student_id)`: 0 active duplicate groups, 0 excess rows, 0 soft-deleted duplicate groups.
  - `StudentClass (class_id, student_id)`: 0 active duplicate groups, 0 excess rows, 0 soft-deleted duplicate groups.
  - `ClassTeacher (class_id, teacher_id)`: 0 active duplicate groups, 0 excess rows, 0 soft-deleted duplicate groups.
- **Current Constraint Status:**
  - DB UNIQUE constraints: NO on all 3 tables (`lesson_students`, `student_classes`, `class_teachers`).
  - Application-level duplicate prevention: PARTIAL (deduplicated during specific saves/syncs, but no database enforcement).
- **Cleanup Risk Classification:**
  - `LessonStudent`: SAFE_TO_COLLAPSE (no incoming FK references; attendance references `(lesson_id, student_id)` directly).
  - `StudentClass`: NEEDS_RULE (active duplicate collapse is safe, but distinct historical enrollment periods with different dates/statuses must not be collapsed blindly).
  - `ClassTeacher`: SAFE_TO_COLLAPSE (pure association table without state or extra attributes).
- **P8-07 Prerequisites:**
  - Zero duplicate rows currently exist in production DB (`edumanager.db`), so no historical data loss or collapse is needed prior to creating UNIQUE indexes/constraints in P8-08.
## P8-07 Duplicate Relationship Cleanup Simulation & Uniqueness Policy
- **Policy Decided:** `SINGLE_RELATIONSHIP_ROW` for `StudentClass`. Application logic inherently relies on a single row per (student_id, class_id) mutating its status and `deleted_at`. Any distinct history is actively destroyed by application update code.
- **Cleanup Strategy:** 
  - `LessonStudent` and `ClassTeacher`: deterministic exact duplicate collapse.
  - `StudentClass`: only equivalent duplicates may auto-collapse in simulation. Conflicting duplicates (differing in status, joined_at, left_at, deleted_at) require STOP/manual review and refuse cleanup.
- **Simulation Results:** Isolated `pytest` tests verified cleanup handles deterministic collapse for `LessonStudent` and `ClassTeacher`, safely collapses equivalent `StudentClass` duplicates, and intentionally REFUSES to resolve ambiguous/conflicting `StudentClass` duplicates (leaving original rows unchanged and rolling back).
- **Production Status:** Production cleanup required: NO. Zero duplicate groups exist currently, meaning an unconditional constraint migration in P8-08 will succeed instantly without running cleanup.
- **P8-08:** Constraints successfully added and imported.

## P8-08 Relationship UNIQUE Constraints
- **Goal Achieved:** Database-level uniqueness applied to `LessonStudent (lesson_id, student_id)`, `StudentClass (class_id, student_id)`, and `ClassTeacher (class_id, teacher_id)`.
- **Methodology:** Used Alembic `Index(..., unique=True)` approach to create portable unique indexes, perfectly avoiding SQLite's brittle table-rebuild requirements for `ALTER TABLE` constraints.
- **Safety Preflight:** The migration script explicitly rejects DBs containing duplicate rows to prevent partial failures and corruption.
- **Import Path Risk Managed:** `backend/app/routes/imports.py` was patched. Standard imports no longer unconditionally `db.add()` duplicate `StudentClass` records when importing repeating rows.
- **Test Integrity:** Implemented `backend/tests/test_relationship_unique_constraints.py` validating constraint rejections and idempotent import behavior against isolated databases.

---


## Next-Task Candidates

> Do NOT start automatically. Require explicit instruction.

---

## Relevant Files

- `qa_safe.py` — canonical QA entrypoint
- `scripts/qa_db_guard.py` — production DB sentinel
- `backend/app/utils/db_safety.py` — DB safety functions
- `backend/tests/test_safety_harness.py` — 19 safety tests
- `backend/tests/test_recurring_weekday_rule_edit.py` — 20 weekday edit tests
- `backend/tests/test_recurrence_rule_integrity.py` — 2 recurrence integrity tests
- `frontend/playwright.config.ts` — Playwright safety config
- `frontend/e2e/recurring-weekday-edit.spec.ts` — 9 Chromium E2E tests
- `docs/AI_WORKFLOW.md` — agent guardrails and ANTI RELIABILITY MODE rules
- `docs/RUNBOOK.md` — operator procedures
- `backend/app/services/tuition_messages.py` — safe default templates and placeholder validation
- `backend/app/routes/tuition.py` — template CRUD and manual notice history API

## P8-09: Historical Soft-Delete Policy

### Hard-Delete Protection Rules
The system enforces strict preservation of historical records. Hard deletions via the trash/permanent endpoints are structurally rejected if dependent historical data exists.
- **Student**: Hard delete refused if any Attendance, TuitionInvoice, TuitionPayment, LessonStudent, or StudentClass history exists.
- **Class**: Hard delete refused if any Lesson, TuitionInvoice, or StudentClass history exists.
- **Lesson**: Hard-delete protection is **NOT CURRENTLY EXPOSED** (Lessons only support soft-delete; no physical delete endpoint exists).
- **LessonStudent (Roster)**: Protected from cascade deletion if the parent entity is permanently removed. Roster immutability is maintained.

### Entities Using Soft Delete / Status
- **Soft Delete (deleted_at)**: Student, Teacher, Class, Subject, Lesson, LessonStudent, StudentClass, Attendance.
- **Status (Business Lifecycle)**: ctive, inactive, withdrawn, paused, ended.

### Exact Allowed Hard-Delete Cases
- An entirely unreferenced **Student** who was created by mistake and has absolutely zero schedule, financial, or enrollment history (no StudentClass rows).
- An entirely unreferenced **Class** with zero scheduled lessons, zero financial history, and zero student enrollment history.
- Soft-deleted entities remain in the database for historical integrity unless explicitly processed by a permanent delete that passes the above checks.

### Known Limitations
- Attendance currently has no dedicated trash/restore UI, relying solely on inline toggles or bulk assignment.
- True DB-level ON DELETE RESTRICT foreign keys are not fully modeled in SQLAlchemy for all relations, relying on application-level guard functions (ensure_can_hard_delete_*) inside API routes.

## Recurrence Architecture (P8-10 Audit)

**Current Recurrence Source of Truth:**
The Lesson table acts as the sole source of truth for both individual occurrence details and series metadata. There is no separate table for a series.

**series_id Semantics:**
- Generated on creation as a random UUID string and duplicated across all occurrences in the series. It acts purely as a grouping abstract ID, with no foreign key constraint or parent entity in the DB.
- **Single edit (update_scope="single"):** Only the specific occurrence is modified. It PRESERVES its series_id and remains attached to the series, even if its fields (like start_time or 	eacher_id) diverge from the rest of the series.
- **Following edit (update_scope="following"):** A completely new series_id ({old_id}_split_{timestamp}) is generated for current and future occurrences, permanently splitting the series identity.
- **Protected detach:** If a protected occurrence (e.g., has attendance) is excluded by a recurrence rule day change, it is detached (series_id set to None) but physically retains the duplicate series metadata like 
ecurrence_rule.

**LessonSeries Justification:**
**YES, justified.** Normalizing recurrence into a LessonSeries entity will simplify series-level identity and eliminate massive data duplication for series-wide fields. However, a LessonSeries entity does NOT eliminate the need for occurrence reconciliation: future edits still require complex logic for protected historical occurrence handling, materialized occurrence reconciliation, LessonStudent snapshots, attendance protection, and individual occurrence overrides.

**Proposed Minimum Model Review:**
- id: SERIES_LEVEL
- class_id: SERIES_DEFAULT
- subject_id: SERIES_DEFAULT
- 	eacher_id: SERIES_DEFAULT (can be overridden on occurrence)
- start_time: SERIES_DEFAULT (can be overridden on occurrence)
- end_time: SERIES_DEFAULT (can be overridden on occurrence)
- 
ecurrence_rule: SERIES_LEVEL
- end_type: SERIES_LEVEL
- end_count: SERIES_LEVEL
- end_date: SERIES_LEVEL
- status: SERIES_DEFAULT (or OCCURRENCE_ONLY for individual lessons)

Occurrence-only fields that must remain on Lesson:
date, 
otes, homework_assigned, homework_notes, 	eacher_pay_rate, outlook_sync_status, outlook_event_id, roster snapshots, and attendance.

**Production Data Status:**
Production currently has 0 Lessons (and therefore 0 recurring lessons, 0 distinct series_ids, 0 split series, 0 null-series with recurrence metadata).
Migration Risk: **LOW** (No data to migrate).

**P8-11 Strategy:**
P8-11 scope is strictly **ADDITIVE**:
- Add LessonSeries model/table.
- Add nullable Lesson.lesson_series_id FK.
- Do NOT remove current recurrence fields from Lesson yet.
- Do NOT switch behavior or APIs yet.
- Current recurrence fields remain the compatibility source of truth until a fully safe, deferred migration in P8-12.



## LessonSeries Additive Implementation (P8-11)
- **Hard Delete Protection**: Database native FK constraints (RESTRICT / NO ACTION) and ORM passive_deletes=True strictly prevent any silent cascade deletions. A referenced LessonSeries hard delete is refused.

- **Model**: LessonSeries entity exists and is configured additively.
- **Foreign Key**: Lesson.lesson_series_id exists but is currently nullable and non-authoritative.
- **Legacy Retention**: Legacy series_id + recurrence metadata remain the source of behavior.
- **Data Safety**: No production backfill has been performed. No behavior routes have been rewritten yet.
- **Next Steps**: P8-12 will incrementaly migrate recurrence create/edit behavior over to LessonSeries.


## Production Schema Migration (P8-11C)
- **Status**: Production SQLite database successfully migrated to Alembic Head (`09bc7d0c67d6`).
- **Safety**: Verified 0 orphaned duplicates before enforcing P8-08 UNIQUE constraints.
- **New Baseline Hash**: `f0f9bf4f8dac93908cc3784e0d1d6fc9a2af6e1153d61f7e14daeb9fc4cf6b8a`
- **Backup**: Pre-migration backup securely stored at `backend/backups/pre_p8_11c_20260928_162328`.
- **Runtime**: `master` is fully compatible and production backend can now safely boot.

### P8-12: Migrate recurrence behavior to LessonSeries (Master)
- **Status:** COMPLETED & VERIFIED
- **Changes:**
  - `create_lesson` natively provisions a single canonical `LessonSeries` record for all occurrences.
  - Legacy fields are still dual-written for backwards compatibility.
  - Single edits remain strictly isolated to occurrences.
  - `following` edits spawn exactly ONE new logical `LessonSeries` segment for eligible occurrences, fully preserving protected history (completed/attended lessons stay attached to original segment).
  - Legacy NULL `lesson_series_id` compatibility is fully maintained (no backdoor backfilling).
- **Verified DB baseline:** `f0f9bf4f8dac93908cc3784e0d1d6fc9a2af6e1153d61f7e14daeb9fc4cf6b8a`
- **Safety check:** All P8-12 behavior, qa_safe backend (48/48), and qa_safe e2e (9/9) tests passed.

### P8-13: Deprecate `periods` from UI
- **Status:** COMPLETED & VERIFIED
- **Changes:**
  - `periods` is deprecated and removed from all normal user-facing lesson/timetable UI (create and edit forms, labels, inputs).
  - Normal create/edit lesson payloads do not include user-controlled `periods`.
  - Backend/API/DB `Lesson.periods` field is still retained for backward compatibility.
  - No database migration was performed; production DB schema and data remain untouched.
  - Legacy lessons with existing `periods` values load and edit cleanly without error or accidental overwriting.
  - `start_time` and `end_time` remain the authoritative visible scheduling source for lesson duration.
  - P8-14 will audit and remove backend business usage of `periods`.
  - P8-15 will audit reports and import/export dependencies on `periods`.


### P8-14: Deprecate periods from API/business logic
- **Status:** COMPLETED
- **Changes:**
  - periods usage was stripped from API request processing (create_lesson, update_lesson). The backend explicitly ignores periods input from clients.
  - Pydantic models LessonBase and LessonUpdate marked periods as deprecated=True.
  - The DB column Lesson.periods and read representations (LessonResponse) are preserved for legacy backward compatibility.
  - Verified 8 distinct deprecation testing scenarios including read compatibility, mutation safety, unrelated updates, and recurring series boundary handling.
  - P8-15 will audit reports and import/export dependencies on periods.

### P8-15: Audit and remove remaining reports/import/export dependency on Lesson.periods
- **Status:** COMPLETED
- **Changes:**
  - Audited full codebase for remaining usages of Lesson.periods.
  - Removed periods parsing dependency from import_lessons endpoint in ackend/app/routes/imports.py. Lesson imports now strictly derive duration from start_time and end_time.
  - Removed implicit periods=2 defaults from ackend/seed/demo_data.py (legacy seed).
  - Verified no export or report endpoint relies on Lesson.periods to compute duration or status.
  - Implemented 	est_periods_dependency_cleanup.py to ensure imports handle missing, malformed, and legacy periods values transparently.
