import React, { Suspense, lazy } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/Toast';
import { Layout } from './components/Layout';

// Route-level code splitting with React.lazy
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const TeacherPortal = lazy(() => import('./pages/TeacherPortal').then((m) => ({ default: m.TeacherPortal })));
const ParentPortal = lazy(() => import('./pages/ParentPortal').then((m) => ({ default: m.ParentPortal })));
const Classes = lazy(() => import('./pages/Classes').then((m) => ({ default: m.Classes })));
const Students = lazy(() => import('./pages/Students').then((m) => ({ default: m.Students })));
const Teachers = lazy(() => import('./pages/Teachers').then((m) => ({ default: m.Teachers })));
const Subjects = lazy(() => import('./pages/Subjects').then((m) => ({ default: m.Subjects })));
const Timetable = lazy(() => import('./pages/Timetable').then((m) => ({ default: m.Timetable })));
const Attendance = lazy(() => import('./pages/Attendance').then((m) => ({ default: m.Attendance })));
const Tuition = lazy(() => import('./pages/Tuition').then((m) => ({ default: m.Tuition })));
const Payments = lazy(() => import('./pages/Payments').then((m) => ({ default: m.Payments })));
const Debts = lazy(() => import('./pages/Debts').then((m) => ({ default: m.Debts })));
const Payroll = lazy(() => import('./pages/Payroll').then((m) => ({ default: m.Payroll })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const Outlook = lazy(() => import('./pages/Outlook').then((m) => ({ default: m.Outlook })));
const UsersPage = lazy(() => import('./pages/Users').then((m) => ({ default: m.UsersPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const UpdatesPage = lazy(() => import('./pages/Updates').then((m) => ({ default: m.UpdatesPage })));
const Trash = lazy(() => import('./pages/Trash').then((m) => ({ default: m.Trash })));
const AuditLogs = lazy(() => import('./pages/AuditLogs').then((m) => ({ default: m.AuditLogs })));

import { hasAnyPermission, hasPermission, Permission } from './utils/permissions';
import { ShieldAlert } from 'lucide-react';

const IS_DESKTOP_RUNTIME = import.meta.env?.VITE_DESKTOP === 'true'
  || (typeof window !== 'undefined' && Boolean(window.eduManagerDesktop));
const AppRouter = IS_DESKTOP_RUNTIME ? HashRouter : BrowserRouter;

const PageLoadingFallback: React.FC = () => (
  <div className="flex items-center justify-center py-24 text-slate-400">
    <div className="flex flex-col items-center gap-2.5">
      <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Đang tải trang...</span>
    </div>
  </div>
);

const ForbiddenFallback: React.FC = () => {
  const { user, logout } = useAuth();
  const homeHref = user?.role === 'teacher'
    ? '/teacher-portal'
    : user?.role === 'parent'
      ? '/parent-portal'
      : hasPermission(user, 'VIEW_DASHBOARD')
        ? '/'
        : '/settings';

  return (
    <div className="flex flex-col items-center justify-center h-[60vh] text-slate-500 dark:text-slate-400 gap-3 px-4 text-center">
      <ShieldAlert className="w-16 h-16 text-slate-300 dark:text-slate-600" />
      <h2 className="text-xl font-bold text-slate-700 dark:text-slate-200">Truy cập bị từ chối</h2>
      <p className="text-sm max-w-md">Bạn không có quyền truy cập vào trang này.</p>
      <div className="mt-2 flex items-center gap-2">
        <a
          href={IS_DESKTOP_RUNTIME ? `#${homeHref}` : homeHref}
          className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white transition"
        >
          Về trang chính
        </a>
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
        >
          Đăng xuất
        </button>
      </div>
    </div>
  );
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <div className="w-8 h-8 border-3 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold">Đang khởi động EduManager...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const RoleRoute: React.FC<{
  permission?: Permission;
  anyPermission?: Permission[];
  children: React.ReactNode;
}> = ({ permission, anyPermission, children }) => {
  const { user, isLoading } = useAuth();

  if (isLoading) return <PageLoadingFallback />;

  const allowed = anyPermission
    ? hasAnyPermission(user, anyPermission)
    : permission
      ? hasPermission(user, permission)
      : true;

  if (!allowed) {
    return <ForbiddenFallback />;
  }

  return <>{children}</>;
};

const TeacherRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();

  if (isLoading) return <PageLoadingFallback />;
  if (user?.role !== 'teacher') return <ForbiddenFallback />;
  return <>{children}</>;
};

const ParentRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();

  if (isLoading) return <PageLoadingFallback />;
  if (user?.role !== 'parent') return <ForbiddenFallback />;
  return <>{children}</>;
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <AppRouter>
            <Routes>
              <Route
                path="/login"
                element={
                  <Suspense fallback={<PageLoadingFallback />}>
                    <Login />
                  </Suspense>
                }
              />

              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<RoleRoute permission="VIEW_DASHBOARD"><Dashboard /></RoleRoute>} />
                <Route path="teacher-portal" element={<TeacherRoute><TeacherPortal /></TeacherRoute>} />
                <Route path="parent-portal" element={<ParentRoute><ParentPortal /></ParentRoute>} />
                <Route path="classes" element={<RoleRoute permission="VIEW_ACADEMIC"><Classes /></RoleRoute>} />
                <Route path="students" element={<RoleRoute permission="VIEW_ACADEMIC"><Students /></RoleRoute>} />
                <Route path="teachers" element={<RoleRoute permission="VIEW_ACADEMIC"><Teachers /></RoleRoute>} />
                <Route path="subjects" element={<RoleRoute permission="VIEW_ACADEMIC"><Subjects /></RoleRoute>} />
                <Route path="timetable" element={<RoleRoute permission="VIEW_ACADEMIC"><Timetable /></RoleRoute>} />
                <Route path="attendance" element={<RoleRoute permission="VIEW_ACADEMIC"><Attendance /></RoleRoute>} />
                <Route path="tuition" element={<RoleRoute permission="VIEW_FINANCIAL"><Tuition /></RoleRoute>} />
                <Route path="payments" element={<RoleRoute permission="VIEW_FINANCIAL"><Payments /></RoleRoute>} />
                <Route path="debts" element={<RoleRoute permission="VIEW_FINANCIAL"><Debts /></RoleRoute>} />
                <Route path="payroll" element={<RoleRoute permission="VIEW_FINANCIAL"><Payroll /></RoleRoute>} />
                <Route path="reports" element={<RoleRoute permission="VIEW_FINANCIAL"><Reports /></RoleRoute>} />
                <Route path="outlook" element={<RoleRoute anyPermission={['VIEW_OUTLOOK', 'MANAGE_OUTLOOK']}><Outlook /></RoleRoute>} />
                <Route path="users" element={<RoleRoute permission="MANAGE_USERS"><UsersPage /></RoleRoute>} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="updates" element={<RoleRoute permission="VIEW_SYSTEM"><UpdatesPage /></RoleRoute>} />
                <Route path="trash" element={<RoleRoute anyPermission={['VIEW_TRASH', 'MANAGE_TRASH']}><Trash /></RoleRoute>} />
                <Route path="audit-logs" element={<RoleRoute permission="VIEW_AUDIT"><AuditLogs /></RoleRoute>} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppRouter>
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
