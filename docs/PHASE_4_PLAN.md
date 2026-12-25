# EduManager v2.0 — Phase 4 Plan
## Product Polish, UX, Resilience & Operational Completion

> Planning document created after **Phase 3 Checkpoint #2 — PASS** (`5c9381c`).
> Do NOT modify task statuses manually. Use AI task updates only.

---

## Current Understanding

### Frontend Architecture
- **Framework:** React + TypeScript (Vite), route-level code splitting via `React.lazy`
- **Routing:** React Router v6. `ProtectedRoute` checks `user !== null` only — NOT role.
- **Auth state:** `AuthContext.tsx` exposes `user.role` (`admin|teacher|accountant|staff`). Role is available everywhere.
- **Navigation:** `Layout.tsx` renders all nav items unconditionally. Every role sees `/trash`, `/tuition`, `/outlook`, `/users` even though backend returns 403 for unauthorized roles.
- **Error handling:** `client.ts` handles 401 (redirect to `/login`). No 403 handler exists. A 403 from the backend throws a generic JS Error.
- **No permission helper exists.** No `usePermission()`, no `PermissionGate`, no role-aware route guard.

### Backend Architecture
- **Framework:** FastAPI + SQLAlchemy 2.0 + SQLite WAL
- **Security:** JWT (HS256), bcrypt, centralized `role_checker` RBAC — fully enforced (P3-09 PASS)
- **Import:** `await file.read()` — no file-size cap, no content-type enforcement
- **Pagination:** Students, Classes, Teachers are paginated. Lessons: all matching rows returned.
- **Health:** `/health` endpoint exists

### Database / Migration State
- Alembic head: `cbb251c63149`, linear, verified
- 22 targeted indexes, no schema drift

### Deployment State
- Docker config: EXISTS — RUNTIME BLOCKED
- PostgreSQL: STATIC PASS — RUNTIME BLOCKED
- P3-08: BLOCKED

### Test State
- Backend: 110/110 PASS
- Frontend: typecheck PASS, build PASS
- E2E browser tests: NONE

---

## Phase 4 Objective

Move EduManager from **technically stable and production-prepared** to **polished, operationally verifiable, and comfortable for daily tutoring-center use.**

---

## What Phase 4 Should NOT Include

- Auth redesign (JWT/bcrypt/roles correct and verified)
- Backend RBAC redesign (matrix verified correct in Audit #2)
- New major business features or domain entities
- Database schema changes (unless a confirmed bug demands it)
- New external integrations (email, SMS, Slack, analytics)
- Broad frontend refactoring without specific evidence
- Enterprise infrastructure (Redis, Celery, S3, CDN, WAF)
- Phase 3 rework (Alembic, backup, indexes, observability complete)
- UX redesign for aesthetic reasons only

---

## Verified RBAC Matrix (from Audit #2 — DO NOT CHANGE)

| Role | /trash | /import | /outlook | /tuition |
|------|--------|---------|----------|----------|
| admin | ALLOW | ALLOW | ALLOW | ALLOW |
| accountant | DENY | DENY | DENY | ALLOW |
| teacher | DENY | DENY | DENY | DENY |
| unauthenticated | DENY | DENY | DENY | DENY |

---

## Remaining Verified Follow-ups from Phase 3

1. **Frontend has no 403 UI** — unauthorized users see all nav items; 403 API response surfaces as crash/generic error — P0
2. **Import loads entire file into RAM** — no file-size guard; LOW severity, justified fix — P1
3. **PostgreSQL/Docker runtime BLOCKED** — no code changes needed; environment action required — P2

---

## Recommended Waves

### Wave 1 — Permission & User Experience (P0/P1)
P4-01, P4-02, P4-03
Followed by: FULL PHASE 4 REGRESSION AUDIT #1

### Wave 2 — Resilience & Import Safety (P1)
P4-04, P4-05
Followed by: FULL PHASE 4 REGRESSION AUDIT #2

### Wave 3 — Operational Verification (P1/P2)
P4-06, P4-07

### Wave 4 — E2E Coverage & Performance (P2/P3)
P4-08, P4-09
Followed by: FULL PHASE 4 REGRESSION AUDIT #3

---

## Regression Audit Schedule

| After | Audit |
|-------|-------|
| Wave 1 (P4-01 through P4-03) | FULL PHASE 4 REGRESSION AUDIT #1 (PASS) |
| Wave 2 (P4-04, P4-05) | FULL PHASE 4 REGRESSION AUDIT #2 (PASS) |
| PostgreSQL available (P4-07) | RUNTIME VALIDATION AUDIT |
| Wave 4 (P4-08, P4-09) | FULL PHASE 4 REGRESSION AUDIT #3 |

Default: audit after every 3 implementation tasks, or earlier if auth/UX/financial behavior changes.

---

## Detailed Task List

---

### TASK P4-01 — Frontend Permission Helper & Role-Aware Navigation

**Status:** COMPLETE
**Priority:** P0
**Risk:** MEDIUM
**Effort:** MEDIUM

#### Goal
Create a centralized permission utility and use it to hide nav items and action buttons the current user's role cannot access. Add a 403 fallback for page-level access denial.

#### Evidence / Why Needed
- `Layout.tsx` renders all nav items unconditionally. A teacher sees `/trash`, `/tuition`, `/outlook`, `/users` — the backend returns 403 for all of these.
- `AuthContext.tsx` already exposes `user.role`. No permission helper exists.
- `ProtectedRoute` checks only `user !== null`, not role.
- 403 from backend throws a generic JS Error — no dedicated handling.
- Backend remains authoritative; frontend filtering is for usability only.

#### Scope
- Create `frontend/src/utils/permissions.ts` mapping role to allowed capabilities
- Update `Layout.tsx` nav items to conditionally show/hide by permission
- Add role-aware route guard or update `ProtectedRoute` to redirect forbidden routes
- Add minimal `ForbiddenPage` component
- Update `client.ts` to handle 403 with a toast notification (no redirect, no logout)

#### Relevant Files
- `frontend/src/App.tsx`
- `frontend/src/context/AuthContext.tsx`
- `frontend/src/components/Layout.tsx`
- `frontend/src/api/client.ts`
- NEW: `frontend/src/utils/permissions.ts`
- NEW: `frontend/src/pages/Forbidden.tsx` (or inline component)

#### Dependencies
None.

#### Expected Changes
Frontend: `permissions.ts`, `Layout.tsx`, `App.tsx`, `client.ts`
Backend: No changes
Database: No changes
Infrastructure: No changes

#### Verification Plan
- Static: TypeScript compiles, permission map covers all verified RBAC roles
- Unit: Test `permissions.ts` for each role
- Integration: admin sees all nav items; teacher does not see tuition/trash/outlook/users nav; accountant sees tuition but not trash/outlook/users
- E2E: P4-08 (follow-up)

#### Acceptance Criteria
- `admin` sees all sidebar items and can navigate to all pages
- `accountant` sees tuition pages but not trash/outlook/users
- `teacher` does not see trash, tuition, outlook, users nav items
- Direct URL navigation to forbidden route redirects with a message
- 403 API response triggers toast, not crash
- All 110 backend tests still pass
- Frontend typecheck and build pass

#### Rollback Strategy
Revert `permissions.ts`, `Layout.tsx` nav changes, `client.ts` 403 handler.

#### Recommended Model
**Claude Sonnet Thinking** — cross-cutting auth/UX behavior requiring consistent role modeling.

---

### TASK P4-02 — Action-Level Permission Guards

**Status:** COMPLETE
**Priority:** P1
**Risk:** LOW
**Effort:** SMALL

#### Goal
Hide action buttons and form triggers that non-authorized roles cannot use, using `permissions.ts` from P4-01.

#### Evidence / Why Needed
P4-01 handles page/route visibility. Within shared pages (Students, Classes, Teachers), action buttons (Import, Delete, Bulk) may remain visible to lower roles.

#### Scope
- Inspect shared pages for role-restricted action buttons
- Apply `usePermission()` to hide confirmed role-restricted actions
- Do NOT redesign page layouts

#### Relevant Files
- `frontend/src/pages/Students.tsx`
- `frontend/src/pages/Teachers.tsx`
- `frontend/src/pages/Classes.tsx`
- `frontend/src/pages/Timetable.tsx`
- `frontend/src/utils/permissions.ts` (from P4-01)

#### Dependencies
P4-01 must be complete.

#### Expected Changes
Frontend: Conditional rendering on action buttons in shared pages.
Backend: No changes

#### Acceptance Criteria
- Import/Delete buttons hidden for unauthorized roles
- Authorized roles retain full access to permitted actions
- No regression in admin/accountant workflows
- Typecheck and build pass

#### Rollback Strategy
Remove conditional rendering on buttons.

#### Recommended Model
**Gemini Flash**

---

### TASK P4-03 — Frontend 403 Error Recovery & Toast Integration

**Status:** COMPLETE
**Priority:** P1
**Risk:** LOW
**Effort:** SMALL

#### Goal
Ensure remaining 403 API responses produce a recoverable UX — a toast notification, not a crash.

#### Evidence / Why Needed
`client.ts` handles 401 but not 403. Any 403 from the backend throws a generic JS Error.

#### Scope
Update `client.ts` 403 branch → show Vietnamese toast: "Ban khong co quyen truy cap tinh nang nay." Do NOT redirect or log out.

#### Relevant Files
- `frontend/src/api/client.ts`
- `frontend/src/components/Toast.tsx`

#### Dependencies
P4-01 (establishes consistent error handling pattern).

#### Expected Changes
Frontend: ~5-line addition to `client.ts`.

#### Acceptance Criteria
- 403 → toast notification, no crash, no logout
- All other status codes unchanged

#### Rollback Strategy
Remove the 403 branch from `client.ts`.

#### Recommended Model
**Gemini Flash**

---

### TASK P4-04 — Import File Size Guard

**Status:** COMPLETE
**Priority:** P1
**Risk:** LOW
**Effort:** SMALL

#### Goal
Add a server-side (10 MB max) and client-side file size check to the import flow.

#### Evidence / Why Needed
`/import/parse-file` uses `await file.read()` with no size cap. Tutoring center import files are < 1 MB in practice. No guard exists in `ImportModal.tsx`.

#### Scope
- Backend: reject `UploadFile` if `file.size > 10 MB` with HTTP 413 before reading
- Frontend: `ImportModal.tsx` rejects file before upload if > 10 MB

#### Relevant Files
- `backend/app/routes/imports.py`
- `frontend/src/components/ImportModal.tsx`

#### Dependencies
None.

#### Expected Changes
Backend: size check before `await file.read()`
Frontend: client-side size validation in upload handler

#### Acceptance Criteria
- Files <= 10 MB proceed normally
- Files > 10 MB rejected with 413 (server) and clear error message (client)
- All existing import tests still pass

#### Rollback Strategy
Remove size checks.

#### Recommended Model
**Gemini Flash**

---

### TASK P4-05 — Backend Request Size & Resilience Hardening

**Status:** COMPLETE
**Priority:** P1
**Risk:** LOW
**Effort:** SMALL

#### Goal
Add lightweight server-level body size limits and a startup DB connectivity check.

#### Evidence / Why Needed
- No explicit JSON body size limit — a large non-file POST has no server-level cap.
- If SQLite DB is inaccessible at startup, exception is unhandled (no structured error message).

#### Scope
- Add startup DB connectivity check with clear log message on failure
- Add body size limit (10 MB) via middleware or Uvicorn config recommendation
- Document Uvicorn flags in `.env.example`

#### Relevant Files
- `backend/app/main.py`
- `backend/.env.example`
- `docker-compose.yml`

#### Dependencies
None.

#### Acceptance Criteria
- DB connectivity verified on startup; clear log error if inaccessible
- Large non-file POST (> 10 MB JSON) rejected with 413
- Normal requests unaffected

#### Rollback Strategy
Remove startup check and body size middleware.

#### Recommended Model
**Gemini Flash**

---

### TASK P4-06 — Operator Runbook

**Status:** COMPLETE
**Priority:** P1
**Risk:** NONE
**Effort:** SMALL

#### Goal
Create `docs/RUNBOOK.md` — a unified operator guide covering startup, migration, backup, restore, health check, log inspection, and common recovery steps.

#### Evidence / Why Needed
`docs/BACKUP_RESTORE.md` exists but no unified day-1 operator guide exists. An operator must currently read multiple separate docs.

#### Scope
New `docs/RUNBOOK.md`. Cross-links existing docs. No code changes.

#### Expected Changes
Documentation only: `docs/RUNBOOK.md`

#### Acceptance Criteria
- Covers startup, migration, backup, restore, health, logs, recovery
- A new operator can perform a full startup-to-backup cycle using only the runbook
- No code changes; no test regressions

#### Rollback Strategy
Delete `docs/RUNBOOK.md`.

#### Recommended Model
**Gemini Flash**

---

### TASK P4-07 — PostgreSQL / Docker Runtime Unblocking Path

**Status:** PENDING (BLOCKED — external environment required)
**Priority:** P2
**Risk:** HIGH if rushed
**Effort:** LARGE (external environment action)

#### Goal
Define and execute the minimum steps to move P3-03, P3-04, and P3-08 from RUNTIME BLOCKED to PASS.

#### Evidence / Why Needed
P3-08 blocked because host lacks Docker CLI, daemon, WSL2, and PostgreSQL. Static verification is complete. Runtime verification requires external infrastructure.

#### Minimum Required Evidence

| Task | Minimum Evidence |
|------|-----------------|
| P3-03 RUNTIME PASS | Backend tests pass against real PostgreSQL instance |
| P3-04 RUNTIME PASS | `docker compose up` — all containers healthy — migrations run — tests pass |
| P3-08 PASS | Both P3-03 and P3-04 runtime verified |

#### Recommended Approaches (in priority order)
1. Docker Desktop + WSL2 (solo deployment) — user installs, runs `docker compose up`, verifies
2. GitHub Actions with PostgreSQL service (CI) — automated per-PR
3. External staging server (Linux with Docker)

#### Acceptance Criteria
- All three containers start and pass healthchecks
- `alembic current` == `cbb251c63149`
- All 110+ backend tests pass against PostgreSQL

IMPORTANT: Do NOT mark P3-08 PASS without real runtime evidence. Do NOT attempt environment hacks.

#### Recommended Model
**Claude Sonnet Thinking**

---

### TASK P4-08 — Minimal E2E Test Suite (Playwright)

**Status:** COMPLETE
**Priority:** P2
**Risk:** LOW
**Effort:** MEDIUM

#### Goal
Add a minimal Playwright browser E2E test suite covering 7 critical user journeys.

#### Evidence / Why Needed
No browser-level tests exist. After P4-01, role-aware nav behavior cannot be verified without a browser test. Unit tests cannot catch full-stack route -> render -> permission flows.

#### Scope
Install Playwright (dev dependency). Cover these 7 journeys:
1. Login -> redirect to dashboard
2. Wrong password -> error message
3. Admin creates student -> appears in list
4. Teacher cannot see Trash nav item
5. Accountant can see Tuition nav item
6. 403 API response -> toast appears (no crash)
7. Import: reject file > 10 MB (requires P4-04)

#### Relevant Files
- NEW: `e2e/` directory at repo root
- NEW: `playwright.config.ts`
- Dev dependency: `@playwright/test`

#### Dependencies
P4-01, P4-04.

#### Acceptance Criteria
- All 7 E2E scenarios pass headlessly
- Tests are isolated
- No production code changes required
- Existing backend and frontend tests unchanged

#### Rollback Strategy
Delete `e2e/` directory and `playwright.config.ts`.

#### Recommended Model
**Claude Sonnet Thinking**

---

### TASK P4-09 — Frontend Performance Assessment & Targeted Optimization

**Status:** COMPLETE
**Priority:** P3
**Risk:** MEDIUM
**Effort:** MEDIUM (varies by finding)

#### Goal
Measure actual frontend render performance for Students, Classes, Timetable with realistic data. Apply targeted optimizations only where measurement confirms a real problem.

#### Evidence / Why Needed
Timetable is the most complex component (75.97 kB gzipped). No performance measurements have been taken. Students/Classes use pagination — likely fine. MEASURE FIRST.

#### Scope
Phase 1 (Mandatory): Profile with React DevTools on realistic data.
Phase 2 (Conditional): Fix only confirmed issues where profiling shows > 20% improvement.
Do NOT apply virtualization unless list renders > 200 rows without pagination.

#### Classification
MEASURE FIRST — specific optimizations are NOT JUSTIFIED without measurements.

#### Dependencies
P4-08 (E2E baseline for regression safety before optimizing).

#### Acceptance Criteria
- Only apply changes where profiling confirms measurable improvement
- No visual regressions
- Existing tests pass

#### Rollback Strategy
Revert any memo/useMemo additions.

#### Recommended Model
**Claude Sonnet Thinking**

---

## Runtime Blockers

### PostgreSQL
Current: STATIC PASS / RUNTIME BLOCKED
Path to PASS: P4-07 (requires Docker Desktop or equivalent environment)
Do NOT mark PASS without runtime evidence.

### Docker
Current: CONFIG PASS / RUNTIME BLOCKED
Path to PASS: P4-07 (same as PostgreSQL)
Do NOT mark PASS without runtime evidence.

### Outlook Real Microsoft E2E
Current: UNIT/INTEGRATION PASS (state, expiry, CSRF verified)
Real OAuth E2E: NOT VERIFIED
Recommendation: Not required for Phase 4. Document as operational prerequisite in Runbook (P4-06). Manual smoke test sufficient if Azure app is configured.

---

## Tasks Explicitly NOT Recommended

| Task | Reason |
|------|--------|
| Auth system redesign | Correct and verified |
| Backend RBAC redesign | Role matrix verified correct in Audit #2 |
| New business entities (rooms, exams) | Out of scope |
| Redis / Celery / S3 / CDN | Over-engineering for this scale |
| Full streaming import | 10 MB cap is sufficient for realistic use |
| Real-time WebSocket | No use case established |
| Multi-tenancy | Not in project scope |
| Payment gateway integration | Not in project scope |
| Password reset / email flow | No email service configured |
| Full E2E coverage of all pages | ROI drops sharply past critical journeys |
| Full list virtualization | Pagination exists; Timetable not yet measured |
| Broad datetime.utcnow() deprecation fix | Not a correctness issue in Python 3.12 |

---

## Model Assignment

| Task | Model |
|------|-------|
| P4-01 Frontend Permission Helper & Navigation | Claude Sonnet Thinking |
| P4-02 Action-Level Permission Guards | Gemini Flash |
| P4-03 Frontend 403 Error Recovery | Gemini Flash |
| P4-04 Import File Size Guard | Gemini Flash |
| P4-05 Backend Request Size Hardening | Gemini Flash |
| P4-06 Operator Runbook | Gemini Flash |
| P4-07 PostgreSQL/Docker Runtime Unblocking | Claude Sonnet Thinking |
| P4-08 Minimal E2E Test Suite | Claude Sonnet Thinking |
| P4-09 Frontend Performance Assessment | Claude Sonnet Thinking |

---

## Recommended First Task

**P4-01 — Frontend Permission Helper & Role-Aware Navigation**

Reason: Only P0 task. Creates `permissions.ts` which P4-02 and P4-03 depend on. Self-contained (no backend changes). Regression risk is manageable (backend remains authoritative). Closes the most visible production usability gap.

Do NOT begin P4-01 without:
- Reading this plan
- Reading `docs/AI_WORKFLOW.md`
- Confirming the verified RBAC matrix from Audit #2

STOP. Do NOT implement Phase 4.
