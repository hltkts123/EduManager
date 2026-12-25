# EduManager v2.0 — Phase 5 Plan
## Operational Workflows, Productivity & Reporting

> Planning document created after **Phase 4 Checkpoint #3 — PASS** (`36cc971`).
> Phase 4 Classification: COMPLETE WITH EXTERNAL RUNTIME BLOCKER.

---

## 1. Phase 5 Objective

Shift focus from system architecture and hardening to **user workflow quality, center operations, productivity, and reporting**. Phase 5 aims to solve practical, day-to-day problems for a tutoring center operator, including payroll tracking, parent communication, auditability, and mobile usability for teachers.

---

## 2. Current Baseline (End of Phase 4)

- **Class/Student/Teacher Management:** Full CRUD, assignment, filtering, pagination.
- **Academic:** Timetable, recurring lessons, attendance tracking.
- **Financial:** Tuition invoices, payments, debts, bulk creation.
- **System:** Imports (Excel/CSV, 10MiB limit), RBAC, views, dashboard.
- **Testing:** 121 Backend tests, 9 Chromium E2E tests.
- **Resilience:** Global request size limits, DB health checks, 403 recovery, deduplicated toasts, lazy-loaded performance chunks.

---

## 3. Product Gaps & Real-World Needs

1. **Teacher Payroll:** Centers pay teachers based on completed lessons, but currently, operators must manually count sessions or export the whole timetable and pivot the data.
2. **Parent Communication:** No simple way to generate a "Student Progress Report" (combining attendance, remarks, and debts) to send to parents.
3. **Receipt Generation:** Financial records exist, but there is no printable "Receipt" format for walk-in parent payments.
4. **Audit Visibility:** The backend records `audit_logs`, but admins have no UI to see *who* deleted a payment or changed a class.
5. **Mobile Attendance:** Teachers often take attendance on their phones. Dense data tables struggle on small screens.
6. **Semester Transition:** End-of-term bulk archiving of classes is manual and tedious.

---

## 4. Task Backlog

### TASK P5-01 — Teacher Payroll & Session Summary
**Priority:** P0
**Problem:** Calculating teacher pay requires manual work.
**Scope:** 
- Backend API: `GET /teachers/payroll?start_date=&end_date=` aggregating completed lessons and calculated hours/pay.
- Frontend: New "Payroll" tab or page for Accountant/Admin.
**Dependencies:** None.
**DB Schema Impact:** None (aggregates existing `lessons` and `teachers`).
**Risk Level:** LOW (Read-only data).
**Verification:** Unit tests for calculation accuracy.
**Recommended Model:** Claude Sonnet Thinking (Financial logic)

### TASK P5-02 — Tuition Receipt Printing (DONE)
**Priority:** P1
**Problem:** Parents paying cash need a physical or PDF-printable receipt.
**Scope:** 
- Frontend only: A print-optimized CSS view (`@media print`) and a "Print Receipt" button on the Payment history modal.
**Dependencies:** None.
**DB Schema Impact:** None.
**Risk Level:** LOW.
**Verification:** UI visual check.
**Recommended Model:** Gemini Flash

### TASK P5-03 — Mobile-Optimized Attendance Entry (DONE)
**Priority:** P1
**Problem:** Teachers struggle to tap small table rows on mobile phones during class.
**Scope:** 
- Frontend only: Refactor the `AttendanceModal` and `Timetable` views to use responsive card layouts on `max-width: 768px`.
**Dependencies:** None.
**DB Schema Impact:** None.
**Risk Level:** LOW.
**Verification:** Browser dev-tools mobile emulation check. E2E attendance test remains passing.
**Recommended Model:** Gemini Flash

###- [x] **P5-04: System Activity & Audit Log Viewer**
  - **Goal**: Add minimal, reliable system activity/audit log capability for traceability.
  - **Status**: COMPLETED
  - **Key Features**:
    - Centralized `audit_logs` table (`id, user_id, action, entity, metadata`).
    - Explicit transaction-bound logging hooks.
    - Admin-only log viewer UI.Log" page.
**Dependencies:** None.
**DB Schema Impact:** None (table `audit_logs` already exists).
**Risk Level:** LOW.
**Verification:** E2E test verifying Admin can view logs and Teacher cannot.
**Recommended Model:** Gemini Flash

### TASK P5-05 — Student Progress Report (Printable) (DONE)
**Priority:** P1
**Problem:** Centers need to report attendance and homework progress to parents.
**Scope:** 
- Backend API: `GET /reports/student-progress?student_id=&start_date=&end_date=` returning factual academic summary and session history.
- Frontend: A printable "Student Report" view aggregating the student's recent attendance and homework notes without inventing scores.
**Dependencies:** None.
**DB Schema Impact:** None.
**Risk Level:** LOW.
**Verification:** 12 backend unit tests + Playwright E2E Test 13.
**Recommended Model:** Gemini Flash

### TASK P5-06 — Bulk Class Archiving (Semester Rollover)
**Priority:** P2
**Problem:** Archiving dozens of classes at the end of a semester is tedious.
**Scope:** 
- Backend API: `POST /classes/bulk-archive` (changes status to 'ended').
- Frontend: Add "Archive Selected" to the Class bulk toolbar.
**Dependencies:** None.
**DB Schema Impact:** None.
**Risk Level:** MEDIUM.
**Verification:** Backend unit tests ensuring students are properly detached or classes are marked ended safely.
**Recommended Model:** Claude Sonnet Thinking

---

## 5. Implementation Waves

**Wave 1: Financial & Core Operations (P0 / P1)**
- P5-01: Teacher Payroll
- P5-02: Tuition Receipt Printing
*(Followed by Audit Checkpoint #1)*

**Wave 2: Academic UX & Reporting (P1)**
- P5-03: Mobile-Optimized Attendance
- P5-05: Student Progress Report
*(Followed by Audit Checkpoint #2)*

**Wave 3: System Admin & Bulk Ops (P2)**
- P5-04: Audit Log Viewer
- P5-06: Bulk Class Archiving
*(Followed by Full Phase 5 Final Audit) - PASS*

---

## 6. Regression Audit Schedule

- **Audit Checkpoint #1:** After Wave 1 (P5-01, P5-02). Focus: Financial data integrity.
  - **Status:** PASS
  - **Wave 1:** COMPLETE
- **Audit Checkpoint #2:** After Wave 2 (P5-03, P5-05). Focus: UI/UX regressions on mobile and desktop.
  - **Status:** PASS
  - **Wave 2:** COMPLETE
  - **Next tasks:** P5-04 and P5-06
- **Full Phase 5 Final Audit:** After Wave 3. Focus: RBAC and data safety.

---

## 7. External Infrastructure Track

These tasks represent unverified infrastructure from Phase 3/4. They **DO NOT** block Phase 5 product development and should be addressed asynchronously when the local host environment permits.

1. **Docker Runtime Validation (P4-07)**: Verify `docker-compose.yml`.
2. **PostgreSQL Runtime Validation (P4-07)**: Verify Alembic and backend tests against a live PG 15 DB.
3. **Outlook Live E2E**: Verify real Microsoft OAuth flow.

*Note: Any database schema changes in Phase 5 must use Alembic and be verified against SQLite. PostgreSQL compatibility remains statically verified.*

---

## 8. Definition of Phase 5 Complete

- All P0 and P1 tasks implemented and verified.
- E2E tests added for Payroll and Progress Reporting.
- Backend coverage remains 100% of new business logic.
- No regressions in auth, RBAC, or performance.
- External infrastructure track retained as a documented blocker or resolved.


## Final Status
PHASE 5: VERIFIED COMPLETE
SAFE TO BEGIN: Phase 6 planning
