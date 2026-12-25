# Getting started with EduManager

This guide is for a small tutoring centre evaluating EduManager for the first time. Start with the disposable demo database, look around, and only move to a real database after you understand the workflow.

## Before you begin

You need:

- Python 3.11 or newer
- Node.js 20 or newer
- Git

EduManager has two development processes:

- FastAPI backend on port 8000
- React/Vite frontend on port 5173

## 1. Download the project

```bash
git clone https://github.com/hltkts123/EduManager.git
cd EduManager
```

## 2. Prepare the backend

```bash
cd backend
cp .env.example .env
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

On Windows PowerShell, activate the virtual environment with:

```powershell
.venv\Scripts\Activate.ps1
```

Open `backend/.env` and make these changes for the demo:

```env
DEMO_MODE=true
AUTH_COOKIE_SECURE=false
```

Replace `SECRET_KEY` with a random local value of at least 32 characters. Never commit `backend/.env`.

## 3. Start the backend

```bash
python -m uvicorn app.main:app --reload --port 8000
```

Leave this terminal running. The API documentation is at <http://localhost:8000/docs>.

## 4. Start the frontend

Open a second terminal:

```bash
cd EduManager/frontend
npm ci
npm run dev
```

Open <http://localhost:5173>.

## 5. Sign in to the demo

Use the demo-only account:

- Username: `admin`
- Password: `admin123`

The demo database contains sample teachers, classes, students, lessons, attendance, and tuition records. Do not use the demo account or demo database for real centre data.

## 6. What to try first

1. Open the dashboard and check today's lessons.
2. Open the timetable and switch between day, week, month, and list views.
3. Open attendance for a lesson.
4. Open tuition and inspect invoices, payments, and debts.
5. Create a test class and a test student.
6. Export the demo data from Settings to see the backup format.

## Moving from demo to real data

When you are ready for real use:

1. Stop the backend.
2. Use a new database instead of reusing the demo database.
3. Set `DEMO_MODE=false`.
4. Set a strong random `SECRET_KEY`.
5. Create the first administrator through the setup flow.
6. Configure backups before entering real student or financial data.
7. Keep database files, `.env` files, exports, and screenshots containing real data out of Git.

## Common problems

### The frontend opens but cannot load data

Check that the backend terminal is still running and that <http://localhost:8000/docs> opens.

### Port 8000 or 5173 is already in use

Stop the older EduManager process, or start the service on another port and update the frontend/API configuration consistently.

### The demo account does not work

Confirm `DEMO_MODE=true` was set before the backend first created the demo database. If you previously started with demo mode disabled, use a fresh disposable demo database rather than deleting a database that contains real data.

### I found a confusing setup step

Please open a GitHub issue and describe your operating system, the step where you got stuck, the command you ran, and the error message. Remove passwords, tokens, student data, and other secrets before posting.
