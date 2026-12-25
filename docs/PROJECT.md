# EduManager v2.0 - Project Memory

## 1. Project Overview
EduManager v2.0 is a comprehensive management system for tutoring centers and educational facilities. It provides Notion/Airtable-style flexible views, bulk actions, and deep management of students, teachers, classes, scheduling, attendance, and tuition.

## 2. Technology Stack

### Backend
*   **Language:** Python 3.12+
*   **Framework:** FastAPI
*   **ORM:** SQLAlchemy 2.0 (synchronous operations with SQLite)
*   **Database:** SQLite (default for development: `backend/edumanager.db`), PostgreSQL ready.
*   **Data Validation:** Pydantic >= 2.0
*   **Authentication:** JWT (python-jose, passlib)
*   **Dependencies:** Listed in `backend/requirements.txt` (fastapi, uvicorn, sqlalchemy, alembic, etc.)

### Frontend
*   **Framework:** React 19 (via Vite)
*   **Language:** TypeScript
*   **Styling:** Tailwind CSS 4
*   **Icons:** Lucide React
*   **Routing:** React Router DOM v7
*   **Data Fetching:** Axios
*   **Dependencies:** Listed in `frontend/package.json`

## 3. Directory Structure

```text
edu-manager/
├── backend/
│   ├── app/
│   │   ├── middleware/      # Auth and request interceptors
│   │   ├── models/          # SQLAlchemy DB models
│   │   ├── routes/          # FastAPI API endpoints
│   │   ├── schemas/         # Pydantic validation schemas
│   │   ├── services/        # Business logic (if extracted)
│   │   ├── utils/           # Helper functions
│   │   ├── database.py      # DB connection setup
│   │   └── main.py          # FastAPI application entry point
│   ├── migrations/          # Alembic migrations
│   ├── seed/                # Initial demo data generation
│   ├── tests/               # Python unittest files
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/             # Axios clients and API wrappers
│   │   ├── components/      # Shared/Global UI components (Buttons, Modals, Views)
│   │   ├── context/         # React Context (Auth, Theme)
│   │   ├── features/        # Feature-sliced modules (classes, students, timetable)
│   │   │   └── [feature]/
│   │   │       ├── components/  # Feature-specific UI
│   │   │       ├── hooks/       # Feature-specific business logic & forms
│   │   │       └── types.ts     # Feature-specific types
│   │   ├── hooks/           # Global React hooks
│   │   ├── pages/           # Page components representing routes
│   │   ├── types/           # Global TypeScript definitions
│   │   └── utils/           # Helper functions
│   ├── package.json
│   └── vite.config.ts
├── docs/                    # Project documentation (Memory)
└── start.bat                # 1-click startup script
```

## 4. Key Conventions

### Frontend Conventions
*   **Feature-Sliced Design:** Complex pages (Classes, Students, Timetable) are broken down into features. Logic is placed in custom hooks (e.g., `useClassForm.ts`, `useClassesData.ts`), UI is separated into presentation views (e.g., `ClassTableView.tsx`) and modals (`ClassFormModal.tsx`).
*   **State Management:** Local state via `useState`, complex logic isolated in custom hooks.
*   **Styling:** Tailwind CSS utility classes.

### Backend Conventions
*   **Soft Delete:** Most models implement soft delete (using `deleted_at` column) to allow recovery via a Trash module.
*   **Error Handling:** Custom exception handlers in `main.py` translate Pydantic errors into Vietnamese for the frontend.
*   **Standardized Responses:** API endpoints should return consistent JSON structures.

## 5. Quick Start Commands

*   **1-Click Start:** Run `start.bat` from the root directory.
*   **Manual Backend:** `cd backend && python -m uvicorn app.main:app --reload --port 8000`
*   **Manual Frontend:** `cd frontend && npm run dev` (Runs on `http://localhost:5173`)
