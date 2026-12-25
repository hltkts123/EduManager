# EduManager

EduManager is an open-source management system for small tutoring centres and classes. It brings students, teachers, classes, timetables, attendance, tuition, payments, debts, payroll, and reports into one self-hosted application.

The project is currently used in real operations by one tutoring centre with 3 teachers and 50 students. It was made public in December 2026 so other small centres can self-host, inspect, and adapt it instead of building their own management tools.

![EduManager dashboard with demo data](docs/screenshots/dashboard.png)

## Features

- **Students, teachers, subjects, and classes** with table, list, Kanban, and card views
- **Timetables** by day, week, month, or list, including recurring lessons and conflict detection
- **Attendance** with present, absent, excused, late, and make-up states
- **Tuition and finance** with invoices, partial payments, debts, payroll, and reports
- **Dashboard and global search** for daily centre operations
- **Role-based access** for administrators, teachers, accountants, and staff
- **Data import/export, backup, and restore** tools
- **Optional Microsoft Outlook/Teams calendar integration**
- **Windows desktop shell** built with Electron, plus a web deployment option

## Screenshots

The screenshots below use the built-in demo seed data. They do not contain data from the centre that uses EduManager in production.

### Weekly timetable

![EduManager weekly timetable with demo data](docs/screenshots/timetable.png)

### Tuition management

![EduManager tuition management with demo data](docs/screenshots/tuition.png)

For a step-by-step first run, see [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md).

## Quick start for development

Requirements:

- Python 3.11 or newer
- Node.js 20 or newer

### 1. Start the backend

```bash
cd backend
cp .env.example .env
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

On Windows PowerShell, activate the virtual environment with:

```powershell
.venv\Scripts\Activate.ps1
```

Before using a real database, replace the example `SECRET_KEY` in `backend/.env` with a random local value and never commit that file.

For a disposable demo database, set:

```env
DEMO_MODE=true
```

Demo mode seeds sample teachers, classes, students, lessons, attendance, and tuition data. The demo administrator is `admin` with password `admin123`. Use those credentials only for a local demo database, never for production.

The API documentation is available at <http://localhost:8000/docs>.

### 2. Start the frontend

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>.

## Windows desktop build

EduManager includes an Electron shell for Windows. It starts its own FastAPI backend and stores the database under `%APPDATA%\EduManager\data`.

```powershell
cd desktop
npm install
npm run dist:win
```

The installer is written to `desktop\release\`.

## Tests

Backend regression tests use an isolated database:

```bash
cd backend
pytest -q
```

Frontend checks:

```bash
cd frontend
npm run lint
npm run build
```

Browser end-to-end tests:

```bash
cd frontend
npm run test:e2e
```

## Project status

EduManager v2.0.0 is the first public release. The interface and documentation are currently Vietnamese-first; English documentation and broader onboarding for small centres are active roadmap items. See [ROADMAP.md](ROADMAP.md).

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md), check the open issues, and never commit real student, teacher, financial, or credential data.

## Security

Please read [SECURITY.md](SECURITY.md) before reporting a vulnerability.

## License

EduManager is released under the [MIT License](LICENSE).
