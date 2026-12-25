# EduManager v2.0 — Operator Runbook

> **Target Audience:** DevOps engineers, system administrators, and developers operating or deploying EduManager v2.0.  
> **Repository Architecture:** FastAPI (Python 3.12) + React 19 (Vite/TypeScript) + SQLite (Dev) / PostgreSQL (Staging).  
> **Status:** Production-Prepared (Local/SQLite verified; Docker/PostgreSQL statically verified, runtime blocked on local host).

---

## 1. Current Verified Environment & Limitations

| Component | Status | Operational Note |
|-----------|--------|------------------|
| **Backend API** | VERIFIED | FastAPI on Uvicorn. 577/577 unit/integration tests passing. |
| **Frontend SPA** | VERIFIED | Vite + React 19 + TypeScript. Typecheck and build passing. |
| **Primary Database (Dev)** | VERIFIED | SQLite in WAL mode (`edumanager.db`). Alembic head: `a9b8c7d6e5f4`. |
| **Staging DB (PostgreSQL)** | STATIC PASS | Dialect compatibility verified in code. **RUNTIME BLOCKED** on current host (no Docker daemon). |
| **Containerization (Docker)** | CONFIG PASS | `docker-compose.yml` configured. **RUNTIME BLOCKED** on current host. |
| **Outlook Sync** | UNIT PASS | Multi-worker state & CSRF protection verified. Real Microsoft OAuth E2E **NOT VERIFIED**. |
| **E2E Browser Tests** | VERIFIED | Playwright Chromium suite: 123/123 passing on isolated SQLite and local ports. |

---

## 2. Environment Setup & Configuration

Configuration is loaded from environment variables or a `.env` file in the working directory.

### 2.1 Local Backend Configuration (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:

```bash
# Working Directory: backend
cp .env.example .env
```

| Variable | Required | Default / Example | Purpose |
|----------|----------|-------------------|---------|
| `DATABASE_URL` | YES | `sqlite:///./edumanager.db` | Connection string. Use `postgresql://user:pass@host:5432/db` for Postgres. |
| `SECRET_KEY` | YES | *(min 32 chars random string)* | JWT signing key. **Must be >= 32 characters**. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | NO | `480` (8 hours) | JWT token lifespan. |
| `REFRESH_TOKEN_EXPIRE_DAYS` | NO | `30` | Rotating refresh-session lifetime. The raw refresh token is held only in an HttpOnly cookie. |
| `AUTH_COOKIE_SECURE` | NO | `true` in production | Forces HTTPS-only refresh cookies. Keep `false` only for local HTTP development. |
| `REDIS_URL` | NO | *(Redis URL)* | Shared login rate limiting for multi-instance deployments. If configured, readiness requires Redis. |
| `RATE_LIMIT_REDIS_PREFIX` | NO | `edumanager:rate-limit` | Prefix for hashed Redis rate-limit keys. |
| `DEMO_MODE` | NO | `true` | Seeds sample tutoring data on startup if `true`. Set to `false` in production. |
| `CORS_ORIGINS` | YES | `http://localhost:5173,http://localhost` | Comma-separated list of allowed web origins. |
| `LOG_LEVEL` | NO | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`. |
| `LOG_FORMAT` | NO | `text` | Use `text` for development, `json` for production log aggregators. |
| `MICROSOFT_CLIENT_ID` | NO | *(Azure App Client ID)* | Required only for Outlook Calendar sync. |
| `MICROSOFT_CLIENT_SECRET` | NO | *(Azure App Secret)* | Required only for Outlook Calendar sync. |
| `MICROSOFT_TENANT_ID` | NO | `common` | Azure tenant identifier. |
| `MICROSOFT_REDIRECT_URI` | NO | `http://localhost:8000/api/outlook/connect/callback` | OAuth redirect URI registered in Azure. |
| `ENCRYPTION_KEY` | NO | *(Fernet base64 key)* | Required to encrypt Outlook tokens in DB. Generate with: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `ZALO_ENABLED` | NO | `false` | Keeps Zalo tuition notifications disabled until the official provider contract is configured and tested. |
| `ZALO_API_BASE_URL` | NO | *(full provider send endpoint)* | Endpoint for the selected official Zalo OA/ZBS integration. Do not guess this value. |
| `ZALO_ACCESS_TOKEN` | NO | *(secret)* | Provider credential; never commit or log it. |
| `ZALO_TEMPLATE_ID` | NO | *(approved template ID)* | Approved tuition-notification template used by the provider. |
| `ZALO_TEMPLATE_TAG` | NO | *(optional)* | Optional provider/template metadata. |
| `ZALO_REQUEST_TIMEOUT_SECONDS` | NO | `15` | Timeout for one provider request. |

> [!CAUTION]
> Never commit `.env` or real secrets to version control. Keep `ENCRYPTION_KEY` safe; if lost, stored Outlook tokens cannot be decrypted.

### Kiểm tra Browser E2E

Bộ test E2E mô phỏng hành vi người dùng trên trình duyệt (Playwright).

**Môi trường:**
- **Thư mục làm việc:** `frontend`
- **Lệnh:** `npm run test:e2e`
- **Framework:** Playwright
- **Trình duyệt:** Chromium
- **Database:** Sử dụng DB E2E hoàn toàn độc lập (`backend/edumanager_e2e.db`).

*Lưu ý: Lệnh `test:e2e` tự động dọn dẹp E2E DB, chạy migration, tạo dữ liệu mẫu, và khởi chạy webserver/api cục bộ. Nó KHÔNG ảnh hưởng đến `edumanager.db` thực tế.*

---

## 3. Local Startup Sequence

### Step 1: Backend API

Open **Terminal 1**:

```powershell
# Working Directory: backend
# 1. Activate virtual environment (if using venv)
# .\venv\Scripts\Activate.ps1

# 2. Install dependencies (first time only)
pip install -r requirements.txt -r requirements-dev.txt

# 3. Start development server
uvicorn app.main:app --reload --port 8000
```

*Production ASGI recommendation:*
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --limit-max-requests 10000 --limit-concurrency 1000
```
*(Note: `--limit-max-requests` recycles worker processes to avoid memory leaks. It does not limit request body size).*

### Step 2: Frontend Client

Open **Terminal 2**:

```powershell
# Working Directory: frontend
# 1. Install dependencies from the lockfile (first time only)
npm ci

# 2. Start Vite dev server
npm run dev
```

The application is now accessible at:
- **Frontend:** `http://localhost:5173`
- **Backend API Docs:** `http://localhost:8000/docs`
- **Default Admin Account:** `admin` / `admin123` (when `DEMO_MODE=true`)

---

## 4. Health Checks & Process State

EduManager exposes a health check endpoint:

```bash
curl -i http://localhost:8000/health
```

### Interpretation:
- **HTTP 200 `{"status": "ok"}`:** Application process is running **AND** database connectivity check (`SELECT 1`) succeeded.
- **HTTP 503 `{"status": "error", "detail": "Database unavailable"}`:** Process is running, but the database connection failed or is locked.

> [!IMPORTANT]
> The backend employs a **START-DEGRADED** resilience model. If the database is unreachable on boot, startup logs an error without crashing immediately. Inspect `/health` to confirm true operational health.

---

## 5. Database Migrations (Alembic)

All schema changes are tracked linearly with Alembic.

### Common Migration Commands

Always execute from the `backend/` directory:

```bash
# Working Directory: backend

# View current database revision
python -m alembic current

# View latest migration head in code
python -m alembic heads

# View migration history
python -m alembic history --verbose

# Apply all pending migrations
python -m alembic upgrade head
```

Current revision head: `a9b8c7d6e5f4 (head)`.

---

## 6. Pre-Migration Backup Checklist

Before applying migrations (`alembic upgrade head`) to any non-ephemeral environment:

- [ ] **1. Identify Target:** Verify `DATABASE_URL` in `.env` points to the intended target database.
- [ ] **2. Check Current Revision:** Run `python -m alembic current`.
- [ ] **3. Take Online Backup:** Run `python scripts/backup_sqlite.py`.
- [ ] **4. Validate Backup:** Verify script reports `Backup validation passed` and integrity is `ok`.
- [ ] **5. Apply Migration:** Run `python -m alembic upgrade head`.
- [ ] **6. Verify Revision:** Confirm `python -m alembic current` matches `heads`.
- [ ] **7. Check Health:** `curl http://localhost:8000/health` must return `200`.
- [ ] **8. Rollback Strategy:** If migration fails, **do NOT run `alembic downgrade`** against a dirty DB. Restore the pre-migration backup.

---

## 7. Backup & Restore Operations

> Complete specification details are in [BACKUP_RESTORE.md](file:///docs/BACKUP_RESTORE.md).

### 7.1 Creating an Online Backup (SQLite)

SQLite in WAL mode must **NEVER** be copied using raw filesystem copy commands (`cp`, `xcopy`) while the backend is active. Use the verified backup script:

```bash
# Working Directory: backend
python scripts/backup_sqlite.py
```
- Backups are written to `backend/backups/edumanager_<YYYYMMDD_HHMMSS>.sqlite`.
- Runs `PRAGMA integrity_check`, validates `alembic_version`, and counts records.

### 7.2 Testing a Restore Safely (Non-Destructive)

To test a backup file without touching your active database:

```bash
# Working Directory: backend
python scripts/restore_sqlite.py backups/<backup_file>.sqlite ./temp_test.db
```

### 7.3 Emergency Restore (Destructive)

To restore a backup directly over the active database:

```bash
# Working Directory: backend
# 1. Stop backend service
# 2. Overwrite active database with validated backup:
python scripts/restore_sqlite.py backups/<backup_file>.sqlite ./edumanager.db --force
# 3. Start backend service
```

> [!CAUTION]
> The `--force` flag completely replaces the target database file and wipes associated `-wal` and `-shm` files. Only use during verified recovery operations.

---

## 8. Logging & Observability

EduManager features structured logging configured via `LOG_FORMAT` in `.env`.

### Log Formats
- `LOG_FORMAT=text` *(default)*: Human-readable timestamped logs for local console inspection.
- `LOG_FORMAT=json`: Structured JSON containing `timestamp`, `level`, `logger`, `message`, `req` (Request ID), `method`, `path`, `status_code`, `duration_ms`.

### Tracing with `X-Request-ID`
Every incoming request receives or generates an `X-Request-ID`:
- Returned in HTTP response header: `X-Request-ID: <uuid>`
- Attached to all server-side log entries for that request.
- Use `grep <request-id>` in log aggregators to isolate full request lifecycles.
- **Privacy Protection:** Authorization tokens and raw request bodies are never logged.

---

## 9. Common HTTP Status Codes

| Code | Meaning in EduManager | Operational Action |
|------|-----------------------|--------------------|
| **401 Unauthorized** | Token missing, expired, or invalid. | Direct user to login (`/auth/login`). |
| **403 Forbidden** | Role lacks required permission. | User lacks RBAC privilege. Expected if a teacher accesses `/trash` or `/tuition`. |
| **413 Payload Too Large** | Request body or import file exceeded limit. | Upload exceeds 10 MiB limit or request payload exceeds envelope. Reduce file size. |
| **422 Unprocessable** | Payload validation failed or bulk rows exceeded 10,000. | Inspect client payload structure; split bulk import into batches <= 10,000. |
| **500 Internal Error** | Unhandled exception. | Check application logs using `X-Request-ID`. Stack traces are hidden from clients. |
| **503 Unavailable** | Database unreachable during `/health`. | Database connection failed or file is locked. Check DB process/path. |

---

## 10. Upload & Import Resilience Safeguards

1. **Raw File Import Guard (`/import/parse-file`):**
   - Capped at **10 MiB** (10,485,760 bytes).
   - Enforced by bounded streaming read (`MAX_IMPORT_FILE_SIZE_BYTES + 1`).
   - Oversized files are rejected immediately with HTTP 413 before parsing.
2. **Global Request Size Advisory (`RequestSizeMiddleware`):**
   - Inspects `Content-Length` header for POST/PUT/PATCH.
   - Rejects requests exceeding **12 MiB** (10 MiB limit + 2 MiB multipart buffer) with HTTP 413.
   - *Note: Content-Length check is an early rejection optimization. It does not replace authoritative endpoint reads.*
3. **Bulk JSON Import Guard (`/import/*`):**
   - Capped at **10,000 rows** per bulk payload (`BulkImportPayload`).
   - Rejects payloads with > 10,000 items with HTTP 422 before any database transactions begin.

---

## 11. Role-Based Access Control (RBAC) Matrix

Backend endpoints strictly enforce the following permission matrix:

| Module / Endpoint | Admin | Accountant | Teacher | Staff |
|-------------------|:-----:|:----------:|:-------:|:-----:|
| **Core (Students, Classes, Lessons, Attendance)** | ALLOW | ALLOW | ALLOW | ALLOW |
| **Tuition & Payments (`/tuition/*`)** | ALLOW | ALLOW | DENY (403) | DENY (403) |
| **Trash & Restore (`/trash/*`)** | ALLOW | DENY (403) | DENY (403) | DENY (403) |
| **Bulk File Import (`/import/*`)** | ALLOW | DENY (403) | DENY (403) | DENY (403) |
| **Outlook Settings (`/outlook/*`)** | ALLOW | DENY (403) | DENY (403) | DENY (403) |

---

## 12. Microsoft Outlook Integration Notes

- Settings are configured under `/outlook` (Admin only).
- OAuth state uses database persistence (`outlook_oauth_state`) with multi-worker safety, 10-minute TTL, and single-use consumption to prevent CSRF.
- Tokens stored in `outlook_tokens` are AES-encrypted using `ENCRYPTION_KEY`.
- *Status:* Unit/integration tested with mocks. Real Microsoft Graph live synchronization requires Azure app registration credentials.

---

## 13. Tuition Notifications via Zalo (MVP)

For immediate manual use without any Zalo connection, the Tuition student
summary includes **Báo thu phí**. It prepares an editable message containing
the period's tuition total, paid amount, remaining amount, lesson/attendance
counts and absences when attendance data exists; the operator can copy it and
send it through any channel.

The same screen now provides a controlled manual-notice workflow: default
Vietnamese templates are seeded once, custom templates can be validated and
managed through the tuition API, each generated message is editable before it
is copied, and the notice history stores a non-secret snapshot of the student,
parent, period and message status. Operators can select multiple students,
preview each message, copy them individually or together, and retain the
result as a draft/copied/manual-sent record. This workflow never claims that a
message was delivered to Zalo.

The system now stores the primary parent contact on each student and supports a
safe preview/send flow for tuition reminders:

- `GET /api/tuition/zalo/status` exposes only non-secret provider readiness.
- `POST /api/tuition/reminders/{id}/send` supports `{ "dry_run": true }` for a
  preview and requires `parent_consent_status=granted` for any send attempt.
- The web UI shows pending Zalo reminders under Tuition and keeps the real-send
  action disabled while `ZALO_ENABLED=false` or credentials are incomplete.
- Every real attempt is audit logged; provider message ID and delivery/read
  timestamps are retained when the provider returns them.

Before enabling real delivery, register and approve the selected official Zalo
OA/ZBS template, configure the exact provider send endpoint and credential, then
test with one consenting parent. The current adapter is intentionally disabled
by default and must not be treated as a live Zalo integration until that
provider contract has been verified with real credentials.

For local desktop-only use, keep Zalo disabled and use the preview flow. No
external message is sent in that mode.

---

## 14. Staging / Docker Deployment (Prepared)

> [!WARNING]
> **RUNTIME BLOCKED ON CURRENT LOCAL HOST:** The local host environment lacks a running Docker daemon. The configuration below is prepared and statically verified, but has not been executed end-to-end on this machine.

### Prepared Docker Compose Stack
Defined in `docker-compose.yml`:
- `edumanager-postgres`: PostgreSQL 15 Alpine database container with healthcheck.
- `edumanager-redis`: Redis 7 Alpine with AOF persistence and healthcheck for shared rate limiting.
- `edumanager-backend`: FastAPI backend container running Alembic migrations on startup via `docker-entrypoint.sh`.
- `edumanager-frontend`: Nginx container serving built static SPA assets and proxying `/api` requests.

The backend waits for both PostgreSQL and Redis before starting. SQLite backup files
are mounted from `./backend/backups` so container recreation does not erase local
snapshots. Configure `BACKUP_OFFSITE_DIRECTORY` and `BACKUP_ENCRYPTION_KEY` for an
encrypted copy outside the container host.

### Planned Deployment Commands:
```bash
# Working Directory: repo root
cp .env.docker.example .env
# Copy .env.docker.example to .env and replace every placeholder/password with secure values
docker compose up -d --build
```

---

## 15. PostgreSQL Compatibility (Planned)

> [!WARNING]
> **RUNTIME BLOCKED ON CURRENT LOCAL HOST:** Native PostgreSQL is not installed locally. Code compatibility is verified statically via SQLAlchemy 2.0 dialect abstraction and indexed schema migrations.

### Required Steps to Unblock PostgreSQL Runtime (Task P4-07):
1. Provide a reachable PostgreSQL 15+ instance.
2. Configure `DATABASE_URL=postgresql://user:pass@host:5432/edumanager` in `backend/.env`.
3. Run Alembic upgrade: `python -m alembic upgrade head`.
4. Execute backend test suite against PostgreSQL: `python -m unittest discover -s tests -p "test_*.py"`.
5. Verify all 577 tests pass with PostgreSQL driver (`psycopg2-binary`).

---

## 16. Post-Deployment Smoke Test Checklist

Execute this checklist after any deployment or major migration:

- [ ] **1. Health Endpoint:** `curl -s http://localhost:8000/health` returns `{"status":"ok"}` with HTTP 200.
- [ ] **2. Security Headers:** Response includes `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- [ ] **3. Request Tracing:** Response includes `X-Request-ID` header.
- [ ] **4. User Authentication:** Login as `admin` via `/auth/login` returns valid JWT token.
- [ ] **5. Navigation & RBAC:**
  - Admin sees all sidebar navigation items (Students, Classes, Timetable, Tuition, Trash, Outlook).
  - Non-admin (Teacher) does not see Tuition, Trash, or Outlook navigation.
- [ ] **6. Core Entity Reads:**
  - `GET /students` returns HTTP 200.
  - `GET /classes` returns HTTP 200.
  - `GET /lessons` returns HTTP 200.
- [ ] **7. Upload Rejection:** Sending file > 10 MiB to `/import/parse-file` returns HTTP 413.
- [ ] **8. Clean Log Stream:** No unhandled exceptions (500 errors) in backend log output.

---

## 17. Incident Response & Failure Recovery

### Incident Workflow
```mermaid
flowchart TD
    Alert[Failure Detected] --> StopWrites[1. Suspend active write operations]
    StopWrites --> CheckHealth[2. Check /health & inspect logs with Request-ID]
    CheckHealth --> CheckDB{Is DB reachable & healthy?}
    CheckDB -- No --> CheckLock[Check SQLite lock / disk space / permissions]
    CheckDB -- Yes --> CheckAlembic[3. Run alembic current to verify schema]
    CheckAlembic --> CodeIssue{Is issue pure code bug?}
    CodeIssue -- Yes --> RollbackCode[Roll back backend code deployment]
    CodeIssue -- No --> RestoreBackup[4. Restore pre-migration backup with restore_sqlite.py --force]
    RollbackCode --> Retest[5. Run Smoke Test Checklist]
    RestoreBackup --> Retest
```

### Emergency Contacts & Resources
- **Project Documentation:** `docs/`
- **Backup Location:** `backend/backups/`
- **Database File (Dev):** `backend/edumanager.db`
