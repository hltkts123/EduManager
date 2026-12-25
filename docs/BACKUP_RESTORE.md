# EduManager v2.0 - Backup & Restore Workflow

This document defines the safe, reproducible workflow for backing up and restoring the EduManager v2.0 database.

## SQLite Workflow (Local Development / Single-Node)

The SQLite database uses Write-Ahead Logging (WAL). **Never simply copy the `.db` file using `cp` while the application is running**, as this may lead to silent corruption. Always use the provided scripts which leverage the `sqlite3` Backup API.

### How to Create a Backup

Run the backup script from the `backend` directory. It will automatically read your `DATABASE_URL` from `.env`.

```bash
python scripts/backup_sqlite.py
```

- Backups are stored in `backend/backups/`.
- They are timestamped automatically (e.g. `edumanager_20260917_123456.sqlite`).
- The script automatically runs `PRAGMA integrity_check` and verifies the Alembic version. If validation fails, the corrupt backup is automatically deleted.

### How to Verify a Backup

The backup script validates automatically. If you wish to manually verify a backup file:

1. Open it: `sqlite3 backups/your_backup.sqlite`
2. Run integrity check: `PRAGMA integrity_check;` (Must return `ok`)
3. Check Alembic revision: `SELECT version_num FROM alembic_version;`
4. Count data: `SELECT count(*) FROM students;`

### Restore Drill Without Touching Live Data

The application provides a non-destructive drill in **Settings → Data export /
import → Backups → Simulate**. It runs an integrity check, opens the snapshot
read-only, and reports the table list. It does not replace the live database.
The equivalent API is:

```text
POST /api/data-transfer/backups/{filename}/restore-check
```

Run this drill at least once after changing `DATABASE_URL`, the backup directory,
or the encryption key. Encrypted `.db.enc` snapshots require
`BACKUP_ENCRYPTION_KEY` (or `ENCRYPTION_KEY`) to be available to the backend.
The automated regression suite covers both plaintext and encrypted snapshots.

### How to Restore to a Temporary DB (For Testing)

To safely test a restore without overwriting your live database:

```bash
python scripts/restore_sqlite.py backups/your_backup.sqlite ./temp_restore.db
```

### How to Restore in an Emergency (Destructive)

To overwrite your active database with a backup, you must use the `--force` flag.

**WARNING: This will DESTROY all current live data and replace it with the backup.**

```bash
python scripts/restore_sqlite.py backups/your_backup.sqlite ./edumanager.db --force
```

### How to Check Alembic Revision After Restore

After restoring, you must verify that the database schema matches your codebase.

```bash
# Point alembic to the restored DB (if temporary, set DATABASE_URL first)
alembic current
```
The output should match the current migration head `f5a6b7c8d9e0 (head)`. Run `alembic upgrade head` to apply any missing migrations if the backup was older than your codebase.

### What Must NEVER Be Done

- **NEVER** use `cp`, `mv`, or backup software to copy the `edumanager.db` file while the FastAPI server is running (WAL corruption risk).
- **NEVER** restore a backup directly over the live database without validating the backup first.
- **NEVER** downgrade a live database using `alembic downgrade`. If a migration fails, restore from the pre-migration backup instead.
- **NEVER** commit backup files to version control. (The `backups/` directory is git-ignored).

### Offsite Backup Configuration

For a mounted OneDrive/Google Drive or another protected sync directory, set:

```dotenv
BACKUP_OFFSITE_DIRECTORY=D:\EduManager\offsite-backups
BACKUP_ENCRYPTION_KEY=<Fernet-key>
LOCAL_BACKUP_ENCRYPTION=true
```

The offsite copy is encrypted as `.db.enc`; do not point it at a shared folder
without a Fernet key. After configuring it, create one manual backup and run
the read-only drill against the resulting file before relying on the schedule.

---

## PostgreSQL Workflow (Staging / Production)

When EduManager is deployed using Docker and PostgreSQL, the SQLite scripts will explicitly abort. PostgreSQL requires its own native tooling.

### Creating a Backup

Execute `pg_dump` inside the `postgres` container.

```bash
docker exec -t edumanager-postgres pg_dump -U postgres -d edumanager -F c > backups/edumanager_staging_backup.dump
```

### Restoring a Backup

```bash
# 1. Stop the backend to prevent active writes
docker-compose stop backend

# 2. Drop and recreate the database (or use clean/create flags)
docker exec -t edumanager-postgres dropdb -U postgres edumanager
docker exec -t edumanager-postgres createdb -U postgres edumanager

# 3. Restore the dump
docker exec -i edumanager-postgres pg_restore -U postgres -d edumanager < backups/edumanager_staging_backup.dump

# 4. Restart backend
docker-compose start backend
```

*Note: PostgreSQL runtime execution is currently BLOCKED locally as no Docker daemon is available on the host. The above commands are static workflow definitions.*

---

## Pre-Migration Backup Workflow

Always follow this exact sequence before running `alembic upgrade head` in production or staging:

1. **BACKUP**: Create a backup using the appropriate method (SQLite script or `pg_dump`).
2. **VALIDATE BACKUP**: Ensure the backup file is valid and readable.
3. **RUN MIGRATION**: Execute `alembic upgrade head`.
4. **VERIFY APPLICATION**: Start the application and verify core functionality.
5. **ROLLBACK (If needed)**: If verification fails, do NOT `alembic downgrade`. Instead, restore the validated backup.
