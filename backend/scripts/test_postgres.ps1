# scripts/test_postgres.ps1
# This script sets the DATABASE_URL to a PostgreSQL instance and runs Alembic migrations
# and the backend test suite.

# Default PostgreSQL URL if not provided
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/edumanager_test"

Write-Host "Running Alembic migrations against PostgreSQL..."
alembic upgrade head
if ($LASTEXITCODE -ne 0) {
    Write-Error "Alembic migrations failed against PostgreSQL!"
    exit 1
}

Write-Host "Running backend tests against PostgreSQL..."
python -m unittest discover tests
if ($LASTEXITCODE -ne 0) {
    Write-Error "Backend tests failed against PostgreSQL!"
    exit 1
}

Write-Host "PostgreSQL compatibility verified successfully!"
