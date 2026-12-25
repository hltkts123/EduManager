# Alembic Database Migrations

This directory manages database schema migrations for EduManager v2.0 using Alembic.

## Supported Commands

Always run these commands from the `backend/` directory:

### 1. Check current migration state
```bash
alembic current
```

### 2. View migration history
```bash
alembic history
alembic heads
```

### 3. Generate a new migration (after modifying SQLAlchemy models in `app/models/`)
```bash
alembic revision --autogenerate -m "description_of_changes"
```
*Note: Always inspect the generated revision file under `alembic/versions/` before applying.*

### 4. Apply migrations
```bash
alembic upgrade head
```

### 5. Rollback migration
```bash
# Rollback one migration step:
alembic downgrade -1

# Rollback to baseline:
alembic downgrade d459a0dcee26
```

### 6. Stamp existing database (without executing DDL)
```bash
alembic stamp head
```
