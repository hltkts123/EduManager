# EduManager v2.0 Phase 3 Plan

## Current Understanding

EduManager v2.0 has successfully completed its Phase 2 and 2.5 architecture refactor. The backend is a FastAPI + SQLAlchemy application currently running on SQLite. The frontend is a React + Vite application implementing Feature-Sliced Design (FSD) with custom hooks (`useStudentsData`, `useLessonForm`, etc.) as the authoritative sources of state. 

The project is at a Release Candidate state (`0c45faace153a969f53ed9dd808693ffcd39dae0`). Frontend typechecks, builds, and 78/78 backend tests pass.

**Production-readiness gaps & key risks:**
1. **Database:** The system uses SQLite with ad-hoc `ALTER TABLE` scripts instead of a robust Alembic migration pipeline. Moving to PostgreSQL for production is a major risk point requiring schema and constraint validation.
2. **Outlook Integration:** OAuth state (`state` parameter to prevent CSRF) is stored in an in-memory dictionary in Python. This will instantly break in a multi-worker production environment (e.g., Gunicorn/Uvicorn with >1 worker).
3. **Deployment:** No containerization, reverse proxy configs, or structured environment variables for frontend API endpoints exist.
4. **Observability:** Lack of structured logging makes debugging production issues (like failed Outlook syncs) difficult.

## Phase 3 Goals

Phase 3 is strictly focused on optimizing the application and making it production-ready. 
**In Scope:** PostgreSQL migration, Alembic setup, multi-worker readiness (OAuth state), deployment config (Docker), logging, security audits, and targeted UI/UX polish.
**Out of Scope:** Major feature expansions, UI redesigns, replacing the core stack.

## Production Blockers

**P0 (Critical):**
- In-memory OAuth state prevents multi-worker deployments.
- Lack of Alembic makes schema management in production dangerous.
- SQLite is not suitable for concurrent production workloads; PostgreSQL compatibility must be verified.

## P1 Readiness Improvements

- Containerization (Dockerfile & docker-compose) for consistent environments.
- Frontend environment variables (`VITE_API_BASE_URL`) rather than hardcoded `/api` paths.
- Proper CORS configuration and proxy header handling in FastAPI.
- Database backups strategy.

## P2 Optimizations

- Database indexes on frequently queried columns (e.g., `lessons.date`).
- Structured JSON logging for the backend.
- Error boundary and consistent loading states on the frontend.

## Quick Wins

1. **Move OAuth State to DB (P0, Low Effort):** Replace the in-memory dict with a simple `oauth_states` table to support multi-worker processes instantly.
2. **Initialize Alembic (P0, Low Effort):** Run `alembic init` and map the existing SQLAlchemy metadata to generate a baseline migration.
3. **Frontend Env Vars (P1, Low Effort):** Change hardcoded `'/api'` in `api/client.ts` to `import.meta.env.VITE_API_BASE_URL || '/api'`.
4. **Database Indexes (P2, Low Effort):** Add `index=True` to heavily queried fields like `date`, `class_id`, and `teacher_id` in SQLAlchemy models.
5. **Add Dockerfile (P1, Low Effort):** Create basic Dockerfiles for backend and frontend to standardize the build process.

## Recommended Waves

**Wave 1: Production Safety Foundation**
Focus on fixing blockers that prevent safe deployment.
- DB/Alembic baseline setup.
- Env/Secrets configuration.
- Multi-worker readiness (OAuth state).

**Wave 2: PostgreSQL & Deployment Validation**
Focus on migrating from SQLite to PG and standing up the environment.
- PostgreSQL compatibility testing.
- Docker & Docker Compose setup (App, PG, Nginx).
- Backup & Restore workflow definition.

**Wave 3: Outlook Production Readiness**
Focus on testing the integration in a real-world scenario.
- Live OAuth E2E with Microsoft test tenant.
- Token refresh and retry reliability testing.

**Wave 4: Performance & Observability**
Focus on ensuring the app runs smoothly and is easy to debug.
- Database indexes.
- Structured backend logging.

## Detailed Task List

### TASK P3-01: Initialize Alembic Baseline [COMPLETE]
- **Status:** COMPLETE (Revision: `d459a0dcee26`)
- **Priority:** P0
- **Goal:** Establish a robust database migration system replacing ad-hoc scripts.
- **Why it is needed:** Production databases cannot be mutated via manual script. Alembic is the standard tool.
- **Relevant files:** `backend/alembic.ini`, `backend/alembic/env.py`, `backend/alembic/versions/d459a0dcee26_baseline_schema.py`.
- **Dependencies:** None.
- **Expected changes:** New alembic folder, initial migration script capturing the exact current schema.
- **Risk:** LOW.
- **Possible regressions:** None, if the baseline matches current models exactly.
- **Test plan:** Run `alembic upgrade head` on a fresh SQLite DB, verify schema matches original.
- **Rollback considerations:** Drop DB, revert commit.
- **Definition of Done:** `alembic.ini` configured, `versions/` contains baseline revision, existing DB stamped safely, clean test DB verified, test suite passes 78/78.
- **Recommended Model:** Gemini Flash

### TASK P3-02: Make OAuth State Multi-Worker Safe [COMPLETE]
- **Priority:** P0
- **Goal:** Move Microsoft OAuth state storage from in-memory dictionary to the database.
- **Why it is needed:** A multi-worker API server will drop OAuth callbacks if the callback hits a different worker than the one that generated the state.
- **Relevant files:** `backend/app/routes/outlook.py`, `backend/app/models/microsoft_token.py`.
- **Dependencies:** TASK P3-01 (Alembic).
- **Expected changes:** Create `OAuthState` model, update `_oauth_state_store` logic to use DB CRUD.
- **Risk:** MEDIUM.
- **Possible regressions:** OAuth flow breaking if DB transactions are improperly handled.
- **Test plan:** Manually trigger OAuth flow, verify state is saved to DB and validated correctly on callback.
- **Rollback considerations:** Revert to in-memory dict.
- **Definition of Done:** In-memory `_oauth_state_store` removed, DB table handles states with timestamp expiration.
- **Recommended Model:** Sonnet

### TASK P3-03 - PostgreSQL Compatibility & Staging Configuration [COMPLETE]
**Status**: COMPLETE (Codebase Ready) / BLOCKED (E2E Verification Local Docker)
- **Priority:** P0
- **Goal:** Ensure SQLAlchemy models work with PostgreSQL and configure Staging environments.
- **Why it is needed:** SQLite is insufficient for production load.
- **Relevant files:** `backend/app/database.py`, `backend/requirements.txt`, `backend/.env.example`.
- **Dependencies:** TASK P3-01.
- **Expected changes:** Add psycopg2-binary, configure `DATABASE_URL` environment variables, fix SQLite-specific engine instantiation.
- **Risk:** HIGH.
- **Possible regressions:** Date comparisons failing, foreign key constraint errors.
- **Test plan:** Run 89/89 tests against a running PostgreSQL container.
- **Rollback considerations:** Maintain SQLite as default fallback in `.env`.
- **Definition of Done:** Codebase supports PostgreSQL, Alembic supports it.
- **Recommended Model:** Opus
### TASK P3-04: Deployment Dockerization [COMPLETE]
- **Status:** COMPLETE (Configuration & Static Verification) / BLOCKED (Runtime E2E due to host DOCKER_UNAVAILABLE)
- **Priority:** P1
- **Goal:** Containerize frontend and backend with PostgreSQL staging compose stack.
- **Why it is needed:** Simplifies staging/production deployments and standardizes runtime environment.
- **Relevant files:** `backend/Dockerfile`, `backend/docker-entrypoint.sh`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/.dockerignore`, `frontend/src/api/client.ts`, `docker-compose.yml`, `.env.docker.example`.
- **Dependencies:** None.
- **Completed changes:** Created backend Dockerfile with healthcheck and entrypoint auto-migrations (`alembic upgrade head`). Created multi-stage frontend Dockerfile with Nginx serving static assets and proxying `/api/` to backend. Created root `docker-compose.yml` defining `postgres`, `backend`, and `frontend` with named volume `postgres_data`. Parameterized `VITE_API_BASE_URL` in `src/api/client.ts`. Added `/health` endpoint to FastAPI.
- **Risk:** LOW.
- **Definition of Done:** Containers defined with production-grade caching, healthchecks, and auto-migration; SQLite test suite passes 89/89; frontend builds cleanly.
- **Recommended Model:** Gemini Flash

### TASK P3-05: Database Indexes & Optimization [COMPLETE]
- **Status:** COMPLETE (Revision: `cbb251c63149`)
- **Priority:** P2
- **Goal:** Speed up Timetable, Attendance, Student, and Tuition queries.
- **Why it is needed:** Eliminates full table scans on heavily filtered tables.
- **Relevant files:** `backend/app/models/lesson.py`, `backend/app/models/attendance.py`, `backend/app/models/student.py`, `backend/app/models/tuition.py`, `backend/alembic/versions/cbb251c63149_p3_05_add_targeted_database_indexes.py`.
- **Dependencies:** TASK P3-01.
- **Completed changes:**
  - `lessons`: Added indexes on `date`, `class_id`, `teacher_id`, `series_id`.
  - `attendance`: Added composite index on `(lesson_id, student_id)` and single index on `student_id`.
  - `student_classes`: Added indexes on `student_id`, `class_id`.
  - `tuition_invoices`: Added indexes on `student_id`, `class_id`, `period`.
  - `tuition_payments`: Added indexes on `invoice_id`, `student_id`.
  - Created and applied Alembic migration `cbb251c63149`.
  - Verified `EXPLAIN QUERY PLAN` showing queries converted from `SCAN` to `SEARCH ... USING INDEX`.
  - Verified reversible downgrade and upgrade.
- **Risk:** LOW.
- **Definition of Done:** Indexes applied in DB, verifiable via `EXPLAIN`, backend test suite passes 89/89.
- **Recommended Model:** Gemini Flash

## Dependency Order

1. **TASK P3-01** (Alembic Baseline) -> unlocks DB changes.
2. **TASK P3-02** (OAuth State DB) -> requires Alembic.
3. **TASK P3-05** (Indexes) -> requires Alembic.
4. **TASK P3-03** (PostgreSQL) -> requires robust schema logic.
5. **TASK P3-04** (Dockerization) -> independent, but best tested with PG.

## High-Risk Tasks

- **TASK P3-03 (PostgreSQL Compatibility):** Switching dialects always surfaces hidden assumptions about Dates, Booleans, or JSON column handling. Thorough testing is mandatory.

## Model Recommendation

- TASK P3-01 (Alembic): Gemini Flash
- TASK P3-02 (OAuth State): Sonnet
- TASK P3-03 (PostgreSQL): Opus
- TASK P3-04 (Dockerization): Gemini Flash
- TASK P3-05 (Indexes): Gemini Flash

## Project Memory Updates

CURRENT_STATE.md:
UPDATED (Notes Phase 3 planning completion and links to this plan).

Planning docs:
`docs/PHASE_3_PLAN.md` (Created).

## Recommended Next Task

**TASK P3-01: Initialize Alembic Baseline**
*Why it should be first:* It establishes the foundational safety net (migrations) required before we can execute any other backend optimization tasks (like moving OAuth state to the database or adding performance indexes). Without it, schema changes are risky and unversioned.

### TASK P3-06: Structured Logging & Error Observability [COMPLETE]
- **Status:** COMPLETE
- **Goal:** Introduce production-ready logging and observability.

### FULL PHASE 3 REGRESSION AUDIT - CHECKPOINT 1 [COMPLETE]
- **Status:** COMPLETE
- **Goal:** Verify P3-01 to P3-06 mutual compatibility and regression safety.

### TASK P3-07: Backup & Restore Workflow [COMPLETE]
- **Status:** COMPLETE
- **Goal:** Provide safe SQLite backups and restore functionality.

### TASK P3-08: Resolve PostgreSQL/Docker Runtime Blocker [BLOCKED]
- **Status:** BLOCKED
- **Goal:** Real PostgreSQL runtime E2E verification.
- **Reason:** Host environment lacks Docker daemon, Docker CLI, and native PostgreSQL. Unblocking requires external infrastructure or host admin actions.

### TASK P3-09: Production Security Hardening [COMPLETE]
- **Status:** COMPLETE
- **Goal:** Perform a focused production-security audit and apply minimal, high-value hardening.

### FULL PHASE 3 REGRESSION AUDIT - CHECKPOINT 2 [COMPLETE]
- **Status:** COMPLETE — PASS
- **Goal:** Verify all Phase 3 changes (P3-01 through P3-09) prior to finalizing Phase 3.
- **Result:** All 110 backend tests passed. Frontend build successful. Alembic chain confirmed. RBAC matrix validated. Backup/restore verified. OAuth state verified. P3-08 runtime blocker unchanged.
