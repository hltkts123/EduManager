import React, { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Sparkles,
  Lock,
  User,
  ArrowRight,
  Sun,
  Moon,
  Shield,
  Mail,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useTheme } from '../context/useTheme';
import { useToast } from '../components/useToast';
import { api } from '../api/client';
import { hasPermission } from '../utils/permissions';
import { validatePasswordPolicy } from '../features/users/userValidation';

const getDefaultRouteForUser = (user: { role?: string; permissions?: string[] | null } | null) => {
  if (!user) return '/';
  if (user.role === 'teacher') return '/teacher-portal';
  if (user.role === 'parent') return '/parent-portal';
  if (hasPermission(user as any, 'VIEW_DASHBOARD')) return '/';
  return '/settings';
};

export const Login: React.FC = () => {
  const { user, login } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { toast } = useToast();
  const navigate = useNavigate();

  const loginUsernameId = useId();
  const loginPasswordId = useId();
  const loginOtpId = useId();
  const setupUsernameId = useId();
  const setupFullNameId = useId();
  const setupEmailId = useId();
  const setupPasswordId = useId();
  const setupConfirmId = useId();
  const setupBootstrapId = useId();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupFullName, setSetupFullName] = useState('Quản trị viên');
  const [setupEmail, setSetupEmail] = useState('admin@edumanager.vn');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupBootstrapToken, setSetupBootstrapToken] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const isDesktopApp = Boolean(window.eduManagerDesktop?.getBootstrapToken);

  // Redirect already authenticated users away from /login
  useEffect(() => {
    if (user) {
      navigate(getDefaultRouteForUser(user), { replace: true });
    }
  }, [navigate, user]);

  // Trang đăng nhập chỉ hiện form thường khi backend báo đã có tài khoản.
  useEffect(() => {
    let cancelled = false;
    api.auth.setupStatus()
      .then((res) => {
        if (cancelled) return;
        if (res.needs_setup) setNeedsSetup(true);
      })
      .catch(() => {
        if (!cancelled) setNeedsSetup(false);
      })
      .finally(() => {
        if (!cancelled) setCheckingSetup(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);
    const pwErr = validatePasswordPolicy(setupPassword);
    if (pwErr) {
      setSetupError(pwErr);
      toast(pwErr, 'error');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      const msg = 'Xác nhận mật khẩu không khớp.';
      setSetupError(msg);
      toast(msg, 'error');
      return;
    }
    setSetupLoading(true);
    try {
      const desktopToken = await window.eduManagerDesktop?.getBootstrapToken?.();
      const bootstrapToken = desktopToken || setupBootstrapToken.trim() || undefined;
      await api.auth.registerInitialAdmin(
        {
          username: setupUsername.trim(),
          full_name: setupFullName.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
          role: 'admin',
        },
        bootstrapToken,
      );
      toast('Khởi tạo tài khoản quản trị thành công!', 'success');
      await login({ username: setupUsername.trim(), password: setupPassword });
      navigate('/', { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể khởi tạo tài khoản quản trị';
      setSetupError(msg);
      toast(msg, 'error');
    } finally {
      setSetupLoading(false);
    }
  };

  const setupFieldClass =
    'w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 placeholder:text-slate-400';

  const renderSetupWizard = () => (
    <form onSubmit={handleSetupSubmit} className="space-y-4">
      <div className="space-y-1.5 text-center">
        <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">Khởi tạo Quản trị viên</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
          Thiết lập tài khoản quản trị ban đầu cho trung tâm gia sư
        </p>
      </div>

      {setupError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{setupError}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor={setupUsernameId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tên đăng nhập</label>
        <input
          id={setupUsernameId}
          type="text"
          autoComplete="username"
          value={setupUsername}
          onChange={(e) => setSetupUsername(e.target.value)}
          placeholder="admin"
          className={setupFieldClass}
          required
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={setupFullNameId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Họ và tên</label>
        <input
          id={setupFullNameId}
          type="text"
          autoComplete="name"
          value={setupFullName}
          onChange={(e) => setSetupFullName(e.target.value)}
          placeholder="Tên người quản trị"
          className={setupFieldClass}
          required
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={setupEmailId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Email</label>
        <div className="relative">
          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={setupEmailId}
            type="email"
            autoComplete="email"
            value={setupEmail}
            onChange={(e) => setSetupEmail(e.target.value)}
            placeholder="admin@edumanager.vn"
            className={`${setupFieldClass} pl-10`}
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={setupPasswordId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Mật khẩu quản trị</label>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={setupPasswordId}
            type="password"
            autoComplete="new-password"
            value={setupPassword}
            onChange={(e) => setSetupPassword(e.target.value)}
            placeholder="Tối thiểu 8 ký tự, có chữ và số"
            className={`${setupFieldClass} pl-10`}
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={setupConfirmId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Xác nhận mật khẩu</label>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={setupConfirmId}
            type="password"
            autoComplete="new-password"
            value={setupConfirmPassword}
            onChange={(e) => setSetupConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu"
            className={`${setupFieldClass} pl-10`}
            required
          />
        </div>
      </div>

      {!isDesktopApp && (
        <div className="space-y-1.5">
          <label htmlFor={setupBootstrapId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Mã khởi tạo (Bootstrap Token)
          </label>
          <div className="relative">
            <Shield className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id={setupBootstrapId}
              type="password"
              autoComplete="off"
              value={setupBootstrapToken}
              onChange={(e) => setSetupBootstrapToken(e.target.value)}
              placeholder="Nhập BOOTSTRAP_TOKEN nếu chạy production (Docker/Web)"
              className={`${setupFieldClass} pl-10`}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Để trống nếu môi trường development không yêu cầu.
          </p>
        </div>
      )}

      <button
        type="submit"
        disabled={setupLoading}
        className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl transition shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        {setupLoading ? (
          <span>Đang khởi tạo...</span>
        ) : (
          <>
            <Shield className="w-4 h-4" />
            <span>Khởi tạo hệ thống &amp; Bắt đầu</span>
          </>
        )}
      </button>
    </form>
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!username.trim() || !password) {
      const msg = 'Vui lòng nhập tên đăng nhập và mật khẩu.';
      setLoginError(msg);
      toast(msg, 'error');
      return;
    }
    setLoading(true);
    try {
      await login({ username: username.trim(), password, ...(otp ? { otp } : {}) });
      toast('Đăng nhập thành công!', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Đăng nhập thất bại';
      setLoginError(msg);
      toast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-white flex items-center justify-center p-4 relative overflow-hidden transition-colors duration-200">
      {/* Top-right theme toggle */}
      <div className="absolute top-5 right-5 z-20">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Chuyển sang chế độ Sáng' : 'Chuyển sang chế độ Tối'}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition shadow-xs cursor-pointer"
        >
          {isDark ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              <span>Chế độ Sáng</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-500" />
              <span>Chế độ Tối</span>
            </>
          )}
        </button>
      </div>

      {/* Background glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[calc(100vw-2rem)] h-[calc(100vw-2rem)] max-w-[500px] max-h-[500px] bg-blue-600/15 rounded-full blur-3xl pointer-events-none" />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-8 relative z-10 space-y-6">
        {/* Logo */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 mx-auto flex items-center justify-center text-white shadow-lg shadow-blue-500/30">
            <Sparkles className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">EduManager</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Hệ thống quản lý trung tâm gia sư hiện đại</p>
        </div>

        {/* Demo badge is opt-in and never shown in production builds. */}
        {!checkingSetup && !needsSetup && import.meta.env.DEV && import.meta.env.VITE_SHOW_DEMO_CREDENTIALS === 'true' && (
          <div className="bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded-2xl p-3.5 text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between">
            <div>
              <p className="font-bold text-blue-700 dark:text-blue-300">Tài khoản demo có sẵn:</p>
              <p className="text-slate-600 dark:text-slate-400">admin / admin123 (Toàn quyền)</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setUsername('admin');
                setPassword('admin123');
                setLoginError(null);
              }}
              className="px-2.5 py-1 text-[11px] font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-500 transition cursor-pointer"
            >
              Điền nhanh
            </button>
          </div>
        )}

        {/* Form */}
        {checkingSetup ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Đang kiểm tra trạng thái hệ thống...</span>
          </div>
        ) : needsSetup ? (
          renderSetupWizard()
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {loginError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor={loginUsernameId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tên đăng nhập</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id={loginUsernameId}
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setLoginError(null);
                  }}
                  placeholder="Nhập tên đăng nhập"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 placeholder:text-slate-400"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={loginPasswordId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Mật khẩu</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id={loginPasswordId}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLoginError(null);
                  }}
                  placeholder="Nhập mật khẩu"
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 placeholder:text-slate-400"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={loginOtpId} className="text-xs font-semibold text-slate-700 dark:text-slate-300">Mã 2 bước hoặc mã khôi phục (nếu đã bật)</label>
              <input
                id={loginOtpId}
                inputMode="text"
                autoComplete="one-time-code"
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/[^0-9a-z-]/gi, '').slice(0, 32));
                  setLoginError(null);
                }}
                placeholder="Nhập mã 6 số hoặc mã khôi phục"
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 placeholder:text-slate-400"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl transition shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <span>Đang đăng nhập...</span>
              ) : (
                <>
                  <span>Đăng nhập hệ thống</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        <div className="text-center text-[11px] text-slate-500 dark:text-slate-400">
          FastAPI Backend + React Frontend • Quản lý trung tâm đào tạo
        </div>
      </div>
    </div>
  );
};
