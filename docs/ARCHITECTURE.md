# EduManager v2.0 - Architecture

## 1. System Architecture

EduManager follows a classic Client-Server architecture:
*   **Client:** A Single Page Application (SPA) built with React and Vite.
*   **Server:** A RESTful API built with FastAPI.
*   **Database:** A relational database accessed via SQLAlchemy 2.0 ORM.

Communication between Client and Server happens via HTTP/REST using JSON. The frontend Vite server proxies `/api` requests to the FastAPI backend during development to bypass CORS issues (though CORS is also configured in FastAPI).

## 2. Frontend Architecture (Feature-Sliced Pattern)

Recent refactoring (Phase 2) transitioned the frontend from monolithic "Page" components to a feature-sliced architecture.

### Core Philosophy
1.  **Separation of Concerns:** UI rendering is decoupled from business logic.
2.  **Hooks for Logic:** Form state, validation, CRUD operations, and filtering are encapsulated in custom hooks.
3.  **Dumb Components:** View components (Tables, Boards, Lists) and Modals are mostly presentational, receiving props and event handlers from the parent or hooks.

### Anatomy of a Feature (e.g., `features/classes`)
*   `hooks/useClassesData.ts`: Fetches and caches lists of classes, teachers, and subjects.
*   `hooks/useClassFilters.ts`: Manages search queries, sorting, and view modes.
*   `hooks/useClassForm.ts`: Manages the state of the "Create/Edit Class" form.
*   `components/ClassTableView.tsx`: Presentational table view.
*   `components/ClassFormModal.tsx`: Presentational modal containing the form fields.
*   `pages/Classes.tsx`: The conductor. It imports hooks, passes state down to components, and glues everything together.

## 3. Backend Architecture

The backend follows a typical layered architecture inside the `app/` directory:

*   **Routers (`app/routes/`):** Define the API endpoints (GET, POST, PUT, DELETE). They handle HTTP requests, validate input via Pydantic schemas, and call database operations.
*   **Models (`app/models/`):** SQLAlchemy ORM classes that map directly to database tables.
*   **Schemas (`app/schemas/`):** Pydantic models used for request validation and response serialization.
*   **Database (`app/database.py`):** Configures the SQLAlchemy engine and provides the `get_db` dependency for database sessions.
*   **Middleware (`app/middleware/`):** Includes authentication checks (JWT validation) to protect routes.

## 4. Data Flow Example: Creating a Class

1.  **User Action:** User clicks "+ Tạo lớp mới" in the React UI.
2.  **Frontend State:** `ClassFormModal` opens. User fills details.
3.  **Frontend Hook:** On submit, `useClassForm` calls the API via Axios (`POST /api/classes`).
4.  **Backend Route:** `app.routes.classes.create_class` receives the request.
5.  **Validation:** FastAPI validates the payload against `ClassCreate` (Pydantic schema).
6.  **Database Operation:** The route function creates a new SQLAlchemy `Class_` model instance and commits it to the database using the provided DB session.
7.  **Response:** The created record is serialized via `ClassResponse` schema and sent back to the frontend.
8.  **Frontend Update:** `useClassesData` triggers a re-fetch to update the UI with the new class.
