#!/bin/sh
set -e

echo "Starting EduManager Backend..."

# Wait for PostgreSQL if DATABASE_URL is configured for postgres
if [ -n "$DATABASE_URL" ] && (echo "$DATABASE_URL" | grep -q "postgres"); then
    echo "Checking PostgreSQL connection..."
    python - << 'EOF'
import os
import sys
import time
import psycopg2

db_url = os.getenv("DATABASE_URL")
max_attempts = 30
for attempt in range(1, max_attempts + 1):
    try:
        conn = psycopg2.connect(db_url)
        conn.close()
        print("PostgreSQL is ready!")
        sys.exit(0)
    except Exception as e:
        print(f"Waiting for database (attempt {attempt}/{max_attempts})... {e}")
        time.sleep(1)
print("Timeout waiting for database.")
sys.exit(1)
EOF
fi

export EDUMANAGER_ALLOW_PROD_DB=1

# Run Alembic migrations before starting server
echo "Applying database migrations (Alembic)..."
alembic upgrade head

echo "Migrations completed successfully. Starting application server..."
exec "$@"
