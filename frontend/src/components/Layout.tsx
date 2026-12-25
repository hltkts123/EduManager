import React, { Suspense, useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  GraduationCap,
  Users,
  UserCheck,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  Banknote,
  Receipt,
  BarChart3,
  CalendarSync,
  ShieldCheck,
  Settings,
  Trash2,
  Search,
  Moon,
  Sun,
  LogOut,
  Menu,
  X,
  Plus,
  Sparkles,
  Activity,
  Download,
  Bell,
  AlertTriangle,
  CircleCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useTheme } from '../context/useTheme';
import { api } from '../api/client';
import { getStorageItem, setStorageItem } from '../utils/safeStorage';
import { hasAnyPermission, hasPermission, Permission } from '../utils/permissions';
import { GlobalCreateType, GlobalQuickCreate } from './GlobalQuickCreate';
import { GlobalSearchModal } from '../features/layout/GlobalSearchModal';
import { getRoleLabel } from '../features/users/userValidation';
import { EXPECTED_API_CONTRACT_VERSION } from '../config/app';
import { useToast } from './useToast';

export const Layout: React.FC = () => {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const { isDark, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const isOnline = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener('online', onStoreChange);
      window.addEventListener('offline', onStoreChange);
      return () => {
        window.removeEventListener('online', onStoreChange);
        window.removeEventListener('offline', onStoreChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );

  // Global search state
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; kind: string; severity: string; title: string; message: string; href: string }>>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const notificationRefreshGeneration = useRef(0);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);
  const [desktopNotificationPermission, setDesktopNotificationPermission] = useState<'default' | 'granted' | 'denied' | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const canViewDashboard = hasPermission(user, 'VIEW_DASHBOARD');
  const notificationStorageKey = user ? `edumanager.notifications.read.${user.id}` : '';
  const unreadNotifications = notifications.filter((notification) => !readNotificationIds.includes(notification.id));

  // Quick add dropdown
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [globalCreateType, setGlobalCreateType] = useState<GlobalCreateType | null>(null);
  const canQuickCreate = hasPermission(user, 'MANAGE_ACADEMIC');

  // Fail early with a useful message when a packaged frontend is paired with
  // an older backend binary. This prevents opaque errors such as "Not Found"
  // when a newer screen calls a route the old backend does not expose.
  useEffect(() => {
    let active = true;
    void api.system.health().then((health) => {
      if (!active) return;
      const hasContract = Boolean(health.api_contract_version);
      const hasRequiredCapabilities = ['versioned-health', 'user-management'].every((capability) =>
        health.capabilities?.includes(capability),
      );
      if (!hasContract || health.api_contract_version !== EXPECTED_API_CONTRACT_VERSION || !hasRequiredCapabilities) {
        toast(
          'Frontend và backend không cùng phiên bản. Vui lòng khởi động lại đúng bản EduManager mới nhất.',
          'error',
        );
      }
    }).catch(() => {
      // Authentication/API requests provide the normal connection error. Do
      // not show a duplicate warning while the backend is still starting.
    });
    return () => { active = false; };
  }, [toast]);

  useEffect(() => {
    const handleGlobalShortcut = (event: KeyboardEvent) => {
      const isSearchShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (isSearchShortcut && canViewDashboard) {
        event.preventDefault();
        setShowNotifications(false);
        setShowQuickAdd(false);
        setShowSearchModal(true);
        return;
      }
      if (event.key === 'Escape') {
        setShowNotifications(false);
        setShowQuickAdd(false);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, [canViewDashboard]);

  useEffect(() => {
    if (!showNotifications && !showQuickAdd) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (showNotifications && notificationsRef.current && target && !notificationsRef.current.contains(target)) {
        setShowNotifications(false);
      }
      if (showQuickAdd && quickAddRef.current && target && !quickAddRef.current.contains(target)) {
        setShowQuickAdd(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [showNotifications, showQuickAdd]);

  useEffect(() => {
    if (!notificationStorageKey) {
      setReadNotificationIds([]);
      return;
    }
    try {
      const saved = JSON.parse(getStorageItem(notificationStorageKey) || '[]');
      setReadNotificationIds(Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : []);
    } catch {
      setReadNotificationIds([]);
    }
  }, [notificationStorageKey]);

  const refreshNotifications = useCallback(() => {
    if (!canViewDashboard) {
      setNotifications([]);
      return;
    }
    const generation = ++notificationRefreshGeneration.current;
    void api.dashboard.getNotifications().then((result) => {
      const incoming = result.data || [];
      // Polling can overlap when a request is slow. Only the newest response
      // may update the shell, otherwise an older response can resurrect stale
      // notifications after a newer request has already completed.
      if (generation === notificationRefreshGeneration.current) {
        setNotifications(incoming);
        if (desktopNotificationPermission === 'granted' && document.hidden) {
          const seenKey = user ? `edumanager.notifications.seen.${user.id}` : '';
          let seen: string[] = [];
          if (seenKey) {
            try {
              const stored = JSON.parse(getStorageItem(seenKey) || '[]');
              seen = Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : [];
            } catch {
              // A malformed browser-storage entry must not break the
              // notification refresh loop; it is safe to start fresh.
              seen = [];
            }
          }
          const fresh = incoming.filter((notification) => !seen.includes(notification.id));
          fresh.slice(0, 3).forEach((notification) => {
            new window.Notification(notification.title, { body: notification.message, tag: notification.id });
          });
          if (seenKey) setStorageItem(seenKey, JSON.stringify(Array.from(new Set([...seen, ...incoming.map((notification) => notification.id)])).slice(-200)));
        }
      }
    }).catch(() => {
      if (generation === notificationRefreshGeneration.current) setNotifications([]);
    });
  }, [canViewDashboard, desktopNotificationPermission, user]);

  useEffect(() => {
    if (!canViewDashboard) {
      setNotifications([]);
      return;
    }
    refreshNotifications();
    const handleNotificationsUpdated = () => {
      void refreshNotifications();
    };
    window.addEventListener('notifications-updated', handleNotificationsUpdated);
    const timer = window.setInterval(() => { void refreshNotifications(); }, 60_000);
    return () => {
      // Invalidate an in-flight response when the user, route, or refresh
      // callback changes. The request itself may finish naturally, but it can
      // no longer mutate this layout instance.
      notificationRefreshGeneration.current += 1;
      window.removeEventListener('notifications-updated', handleNotificationsUpdated);
      window.clearInterval(timer);
    };
  }, [canViewDashboard, location.pathname, refreshNotifications, user?.id]);

  const markNotificationsRead = (ids: string[]) => {
    if (!notificationStorageKey || ids.length === 0) return;
    const next = Array.from(new Set([...readNotificationIds, ...ids])).slice(-200);
    setReadNotificationIds(next);
    setStorageItem(notificationStorageKey, JSON.stringify(next));
  };

  const enableDesktopNotifications = async () => {
    if (!('Notification' in window)) {
      setDesktopNotificationPermission('unsupported');
      return;
    }
    const permission = await window.Notification.requestPermission();
    setDesktopNotificationPermission(permission);
    if (permission === 'granted') toast('Đã bật thông báo trên máy tính.', 'success');
    else toast('Trình duyệt chưa cho phép thông báo trên máy tính.', 'info');
  };

  interface NavItem {
    path: string;
    label: string;
    icon: React.ElementType;
    permission?: Permission;
    anyPermission?: Permission[];
    visible?: boolean;
  }

  interface NavGroup {
    title: string;
    items: NavItem[];
  }

  const rawNavGroups: NavGroup[] = [
    {
      title: 'ĐIỀU HÀNH',
      items: [
        { path: '/', label: 'Tổng quan', icon: LayoutDashboard, permission: 'VIEW_DASHBOARD' },
        { path: '/teacher-portal', label: 'Cổng giáo viên', icon: ClipboardCheck, permission: 'VIEW_DASHBOARD', visible: user?.role === 'teacher' },
        { path: '/parent-portal', label: 'Cổng phụ huynh', icon: Users, permission: 'VIEW_DASHBOARD', visible: user?.role === 'parent' },
        { path: '/timetable', label: 'Thời khóa biểu', icon: CalendarDays, permission: 'VIEW_ACADEMIC' },
        { path: '/attendance', label: 'Điểm danh', icon: ClipboardCheck, permission: 'VIEW_ACADEMIC' },
        { path: '/classes', label: 'Lớp học', icon: GraduationCap, permission: 'VIEW_ACADEMIC' },
        { path: '/students', label: 'Học sinh', icon: Users, permission: 'VIEW_ACADEMIC' },
        { path: '/teachers', label: 'Giáo viên', icon: UserCheck, permission: 'VIEW_ACADEMIC' },
        { path: '/subjects', label: 'Môn học', icon: BookOpen, permission: 'VIEW_ACADEMIC' },
      ],
    },
    {
      title: 'TÀI CHÍNH',
      items: [
        { path: '/tuition', label: 'Học phí', icon: CreditCard, permission: 'VIEW_FINANCIAL' },
        { path: '/payments', label: 'Thanh toán', icon: Banknote, permission: 'VIEW_FINANCIAL' },
        { path: '/debts', label: 'Công nợ', icon: Receipt, permission: 'VIEW_FINANCIAL' },
        { path: '/payroll', label: 'Bảng lương', icon: Banknote, permission: 'VIEW_FINANCIAL' },
        { path: '/reports', label: 'Báo cáo', icon: BarChart3, permission: 'VIEW_FINANCIAL' },
      ],
    },
    {
      title: 'HỆ THỐNG',
      items: [
        { path: '/outlook', label: 'Outlook', icon: CalendarSync, anyPermission: ['VIEW_OUTLOOK', 'MANAGE_OUTLOOK'] },
        { path: '/users', label: 'Người dùng', icon: ShieldCheck, permission: 'MANAGE_USERS' },
        { path: '/settings', label: 'Cài đặt', icon: Settings },
        { path: '/updates', label: 'Cập nhật', icon: Download, permission: 'VIEW_SYSTEM' },
        { path: '/trash', label: 'Thùng rác', icon: Trash2, anyPermission: ['VIEW_TRASH', 'MANAGE_TRASH'] },
        { path: '/audit-logs', label: 'Nhật ký hoạt động', icon: Activity, permission: 'VIEW_AUDIT' },
      ],
    },
  ];

  const navGroups = rawNavGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.visible === false) return false;
      if (item.anyPermission && item.anyPermission.length > 0) {
        return hasAnyPermission(user, item.anyPermission);
      }
      if (item.permission) {
        return hasPermission(user, item.permission);
      }
      return true;
    }),
  })).filter((group) => group.items.length > 0);


  return (
    <div className="h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg"
      >
        Chuyển đến nội dung chính
      </a>
      {/* Mobile backdrop */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* SIDEBAR */}
      <aside
        id="mobile-navigation"
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700 flex flex-col transition-transform duration-200 ease-in-out lg:translate-x-0 print:hidden ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo Header */}
        <div className="h-16 flex items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="font-black text-base tracking-tight text-slate-900 dark:text-slate-50">EduManager</div>
          </div>
          <button
            type="button"
            aria-label="Đóng menu điều hướng"
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nav Links */}
        <div className="flex-1 overflow-y-auto px-3 pt-3 pb-8 space-y-4">
          {navGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                {group.title}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.path;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={() => setIsSidebarOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                      isActive
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                    <span className="flex-1">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}
        </div>

        {/* User Card & Logout */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          <div className="flex items-center justify-between p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {user?.full_name ? user.full_name.charAt(0).toUpperCase() : 'A'}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                  {user?.full_name || 'Quản trị viên'}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate font-semibold">
                  {getRoleLabel(user?.role)}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Đăng xuất"
              onClick={() => void logout()}
              className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition"
              title="Đăng xuất"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-w-0 min-h-0 dark:bg-slate-950">
        {/* TOP NAVBAR */}
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-3 sm:px-6 flex items-center justify-between sticky top-0 z-30 shadow-xs print:hidden">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              aria-controls="mobile-navigation"
              aria-expanded={isSidebarOpen}
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search trigger */}
            {canViewDashboard && (
              <div className="relative min-w-0">
                <button
                  type="button"
                  aria-label="Mở tìm kiếm"
                  onClick={() => {
                    setShowNotifications(false);
                    setShowQuickAdd(false);
                    setShowSearchModal(true);
                  }}
                  className="flex items-center gap-2 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-400 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 transition w-32 sm:w-60 md:w-80"
                >
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="flex-1 text-left truncate">Tìm kiếm...</span>
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-500">
                    Ctrl K
                  </kbd>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {canViewDashboard && (
              <div ref={notificationsRef} className={showNotifications ? 'relative z-50' : 'relative'}>
                <button
                  type="button"
                  aria-label="Thông báo"
                  aria-haspopup="true"
                  aria-expanded={showNotifications}
                  onClick={() => {
                    setShowQuickAdd(false);
                    setShowNotifications((value) => !value);
                  }}
                  className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications.length > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[9px] font-black leading-4 text-white">{unreadNotifications.length > 9 ? '9+' : unreadNotifications.length}</span>}
                </button>
                {showNotifications && (
                  <div role="region" aria-label="Bảng thông báo" className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-700">
                      <span className="text-xs font-black text-slate-900 dark:text-slate-50">Thông báo</span>
                      <div className="flex items-center gap-2"><span className="text-[10px] font-semibold text-slate-400">{unreadNotifications.length} chưa đọc</span>{unreadNotifications.length > 0 && <button type="button" onClick={() => markNotificationsRead(unreadNotifications.map((notification) => notification.id))} className="text-[10px] font-bold text-blue-600 hover:underline dark:text-blue-400">Đánh dấu đã đọc</button>}</div>
                    </div>
                    {desktopNotificationPermission === 'default' && <button type="button" onClick={() => void enableDesktopNotifications()} className="flex w-full items-center gap-2 border-b border-slate-100 px-4 py-2 text-left text-[10px] font-bold text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-300 dark:hover:bg-slate-700/60"><Bell className="h-3.5 w-3.5" />Bật thông báo trên máy tính</button>}
                    {desktopNotificationPermission === 'denied' && <div className="border-b border-slate-100 px-4 py-2 text-[10px] text-slate-400 dark:border-slate-700">Thông báo máy tính đang bị chặn trong trình duyệt.</div>}
                    {notifications.length === 0 ? (
                      <div className="flex items-center gap-2 px-4 py-6 text-xs text-slate-500 dark:text-slate-400"><CircleCheck className="h-4 w-4 text-emerald-500" /> Không có thông báo mới.</div>
                    ) : (
                      <div className="max-h-80 overflow-y-auto">
                        {notifications.map((notification) => (
                          <button
                            type="button"
                            key={notification.id}
                            onClick={() => { markNotificationsRead([notification.id]); setShowNotifications(false); navigate(notification.href); }}
                            className={`flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-700/60 ${readNotificationIds.includes(notification.id) ? 'opacity-60' : ''}`}
                          >
                            <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${notification.severity === 'danger' ? 'text-rose-500' : 'text-amber-500'}`} />
                            <span className="min-w-0"><span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{notification.title}</span><span className="mt-0.5 block text-[11px] leading-4 text-slate-500 dark:text-slate-400">{notification.message}</span></span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {/* Dark Mode Toggle */}
            <button
              type="button"
              aria-label={isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
              aria-pressed={isDark}
              onClick={toggleTheme}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer shadow-xs"
              title={isDark ? 'Đang ở chế độ Tối (Nhấp để chuyển sang Sáng)' : 'Đang ở chế độ Sáng (Nhấp để chuyển sang Tối)'}
            >
              {isDark ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline text-[11px]">Sáng</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-indigo-500" />
                  <span className="hidden sm:inline text-[11px]">Tối</span>
                </>
              )}
            </button>

            {/* Quick Add Button: teachers and accountants are read-only for this area. */}
            {canQuickCreate && <div ref={quickAddRef} className="relative">
              <button
                type="button"
                aria-label="Tạo mới"
                aria-haspopup="menu"
                aria-expanded={showQuickAdd}
                onClick={() => {
                  setShowNotifications(false);
                  setShowQuickAdd((prev) => !prev);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Tạo mới</span>
              </button>

              {showQuickAdd && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl py-2 z-50 animate-in fade-in duration-150"
                  onClick={() => setShowQuickAdd(false)}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setGlobalCreateType('student')}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center gap-2"
                  >
                    <Users className="w-4 h-4 text-blue-500" />
                    <span>Thêm học sinh mới</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setGlobalCreateType('class')}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center gap-2"
                  >
                    <GraduationCap className="w-4 h-4 text-indigo-500" />
                    <span>Tạo lớp học mới</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setGlobalCreateType('teacher')}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center gap-2"
                  >
                    <UserCheck className="w-4 h-4 text-emerald-500" />
                    <span>Thêm giáo viên</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setGlobalCreateType('lesson')}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center gap-2"
                  >
                    <CalendarDays className="w-4 h-4 text-amber-500" />
                    <span>Xếp buổi học mới</span>
                  </button>
                </div>
              )}
            </div>}
          </div>
        </header>

        {/* MAIN PAGE VIEW */}
        <main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col p-4 sm:p-6 overflow-y-auto overflow-x-hidden min-w-0 dark:bg-slate-950">
          {!isOnline && (
            <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0" />
              Đang ngoại tuyến. Các thay đổi mới sẽ được gửi khi kết nối được khôi phục.
            </div>
          )}
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-24 text-slate-400">
                <div className="flex flex-col items-center gap-2.5">
                  <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Đang tải trang...</span>
                </div>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* GLOBAL QUICK CREATE MODAL */}
      {globalCreateType && (
        <GlobalQuickCreate
          type={globalCreateType}
          onClose={() => setGlobalCreateType(null)}
        />
      )}

      {/* GLOBAL SEARCH MODAL */}
      {canViewDashboard && (
        <GlobalSearchModal
          isOpen={showSearchModal}
          onClose={() => setShowSearchModal(false)}
        />
      )}
    </div>
  );
};
