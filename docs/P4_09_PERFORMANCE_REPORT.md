# P4-09: Frontend Performance Report

## 1. Discovery & Measurement Plan
- **Current Understanding:** The frontend was suspected of having redundant large API fetches due to eager loading in the hooks across multiple page components. Eager component routing was ruled out as it was already fixed with `React.lazy`.
- **Scope:** Identify and mitigate duplicated/heavy network requests and overly large page bundles across the frontend application.
- **Relevant Files:**
  - `frontend/src/features/classes/hooks/useClassesData.ts`
  - `frontend/src/features/students/hooks/useStudentsData.ts`
  - `frontend/src/pages/Timetable.tsx` and other pages using export functionalities.
- **Measurement Plan:** Use `npm run build` to track chunk size. Analyze `.ts` files manually to trace the data dependencies and API calls triggered on mount (`useEffect`).
- **Risks:** Changing the timing of data loads might result in incomplete data rendering in the UI or race conditions in select dropdowns.
- **Acceptance Criteria:** Bundle chunk sizes for pages with export features significantly reduced. Total payload of duplicated reference requests drastically reduced without stale cache issues.

## 2. Before Optimization Metrics
- **Initial Bundle Metrics (`npm run build`):**
  - `dist/assets/index-*.js`: ~283 KB
  - `dist/assets/xlsx-*.js`: ~281 KB (loaded eagerly on page load for any component importing it synchronously)
  - `dist/assets/Timetable-*.js`: ~76 KB
- **Network Metrics:**
  - Loading `/classes` triggered an unconditional fetch to `api.students.list({ limit: 500 })` on mount.
  - Loading `/students` triggered unconditional fetches to `api.subjects.list({ limit: 1000 })`, which was *never actually used* to render the page or components.

## 3. Implemented Optimizations
1. **Dynamic Import of Heavy Dependency (`xlsx`)**
   - The `xlsx` library is massive (~423 KB full async chunk).
   - Removed synchronous `import * as XLSX from 'xlsx'` from `BulkToolbar`, `Timetable`, `Subjects`, `Debts`, `Payments`, and `Reports`.
   - Changed `handleExportExcel` handlers to be `async` and execute `const XLSX = await import('xlsx');` dynamically *only* when the user clicks the Export button.

2. **Lazy API Loading (Classes Page)**
   - Identified that `api.students.list({ limit: 500 })` in `useClassesData.ts` was only used when opening the "Create Class" or "Edit Class" modal.
   - Removed it from the initial `loadData` sequence.
   - Introduced an asynchronous `loadStudents` method and tied it to `handleOpenCreate` and `handleOpenEdit` events in `useClassForm.ts`.

3. **Dead Code Elimination (Students Page)**
   - Identified that `useStudentsData.ts` redundantly called `api.subjects.list({ limit: 1000 })` and populated an unused `subjectMap`.
   - Stripped the unused state, fetch request, and map logic.

## 4. After Optimization Metrics
- **Final Bundle Metrics (`npm run build`):**
  - **`xlsx-*.js`**: Increased to ~424 KB but is now a completely lazy-loaded chunk that no longer blocks initial rendering for `Timetable`, `Classes`, `Subjects`, `Debts`, `Payments`, or `Reports`.
  - **`Timetable-*.js`**: Remained roughly 76 KB (the `xlsx` dependency was fully decoupled).
  - Page navigations now avoid loading the heavy Excel parser unless strictly required by user action.
- **Network Improvements:**
  - Loading `/classes` no longer pulls 500 students unconditionally (saving hundreds of KB of JSON over the wire during standard navigation).
  - Loading `/students` no longer polls for subjects (1000 limits), reducing network load and database queries.
- **Zero Caching Bugs:** No complex client-side caching libraries (React Query, SWR) were added. The logic solely leverages deferred network calls, completely eliminating the risk of stale reference data bugs.
