import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../components/useToast';
import { copyTextToClipboard } from '../../utils/clipboard';
import { ChangePasswordModal } from '../users/ChangePasswordModal';

export const AccountSecuritySection: React.FC = () => {
  const { user, logout, refreshUser } = useAuth();
  const { toast } = useToast();
  const idPrefix = useId();

  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; otpauth_url: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const [revokePassword, setRevokePassword] = useState('');
  const [revokingSessions, setRevokingSessions] = useState(false);

  const mountedRef = useRef(true);
  const logoutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (logoutTimerRef.current !== null) {
        window.clearTimeout(logoutTimerRef.current);
        logoutTimerRef.current = null;
      }
    };
  }, []);

  const setupTwoFactor = async () => {
    try {
      setTwoFactorBusy(true);
      const result = await api.auth.setupTwoFactor();
      if (mountedRef.current) {
        setTwoFactorSetup(result);
        setTwoFactorCode('');
        setTwoFactorPassword('');
        setCopiedSecret(false);
        toast(result.message, 'info');
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể tạo khóa xác thực 2 bước.', 'error');
    } finally {
      if (mountedRef.current) setTwoFactorBusy(false);
    }
  };

  const cancelTwoFactorSetup = () => {
    setTwoFactorSetup(null);
    setTwoFactorCode('');
    setTwoFactorPassword('');
    setCopiedSecret(false);
  };

  const confirmTwoFactor = async () => {
    if (!twoFactorPassword || !twoFactorCode) {
      toast('Vui lòng nhập mật khẩu hiện tại và mã 6 số.', 'error');
      return;
    }
    try {
      setTwoFactorBusy(true);
      const result = await api.auth.confirmTwoFactor({ password: twoFactorPassword, code: twoFactorCode });
      if (mountedRef.current) {
        toast(result.message, 'success');
        setRecoveryCodes(result.recovery_codes);
        setCopiedRecovery(false);
        setTwoFactorSetup(null);
        setTwoFactorCode('');
        setTwoFactorPassword('');
      }
      await refreshUser();
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể bật xác thực 2 bước.', 'error');
    } finally {
      if (mountedRef.current) setTwoFactorBusy(false);
    }
  };

  const regenerateRecoveryCodes = async () => {
    if (!twoFactorPassword || !twoFactorCode) {
      toast('Vui lòng nhập mật khẩu hiện tại và mã xác thực 2 bước.', 'error');
      return;
    }
    try {
      setTwoFactorBusy(true);
      const result = await api.auth.regenerateRecoveryCodes({ password: twoFactorPassword, code: twoFactorCode });
      if (mountedRef.current) {
        setRecoveryCodes(result.recovery_codes);
        setCopiedRecovery(false);
        setTwoFactorCode('');
        setTwoFactorPassword('');
        toast(result.message, 'success');
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể tạo lại mã khôi phục.', 'error');
    } finally {
      if (mountedRef.current) setTwoFactorBusy(false);
    }
  };

  const disableTwoFactor = async () => {
    if (!twoFactorPassword || !twoFactorCode) {
      toast('Vui lòng nhập mật khẩu hiện tại và mã 6 số hoặc mã khôi phục.', 'error');
      return;
    }
    try {
      setTwoFactorBusy(true);
      const result = await api.auth.disableTwoFactor({ password: twoFactorPassword, code: twoFactorCode.trim() });
      if (mountedRef.current) {
        toast(result.message, 'success');
        setTwoFactorCode('');
        setTwoFactorPassword('');
        setRecoveryCodes(null);
      }
      await refreshUser();
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể tắt xác thực 2 bước.', 'error');
    } finally {
      if (mountedRef.current) setTwoFactorBusy(false);
    }
  };

  const revokeSessions = async () => {
    if (!revokePassword) {
      toast('Hãy nhập mật khẩu hiện tại.', 'error');
      return;
    }
    try {
      setRevokingSessions(true);
      const result = await api.auth.revokeSessions({ current_password: revokePassword });
      if (mountedRef.current) {
        toast(result.message, 'success');
        setRevokePassword('');
        logoutTimerRef.current = window.setTimeout(() => {
          logoutTimerRef.current = null;
          if (mountedRef.current) void logout();
        }, 400);
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể thu hồi phiên đăng nhập.', 'error');
    } finally {
      if (mountedRef.current) setRevokingSessions(false);
    }
  };

  const handleCopySecret = async () => {
    if (!twoFactorSetup?.secret) return;
    try {
      await copyTextToClipboard(twoFactorSetup.secret);
      if (mountedRef.current) {
        setCopiedSecret(true);
        toast('Đã sao chép khóa bí mật 2FA.', 'success');
      }
    } catch {
      if (mountedRef.current) toast('Không thể sao chép tự động, vui lòng bôi đen để copy.', 'info');
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!recoveryCodes?.length) return;
    try {
      await copyTextToClipboard(recoveryCodes.join('\n'));
      if (mountedRef.current) {
        setCopiedRecovery(true);
        toast('Đã sao chép toàn bộ mã khôi phục 2FA.', 'success');
      }
    } catch {
      if (mountedRef.current) toast('Không thể sao chép tự động, vui lòng lưu thủ công.', 'info');
    }
  };

  const handlePasswordChanged = async () => {
    toast('Đã đổi mật khẩu thành công. Vui lòng đăng nhập lại.', 'success');
    await logout();
  };

  return (
    <div id="settings-security" className="bg-white dark:bg-[#141a28] border border-indigo-200 dark:border-indigo-900/60 rounded-3xl p-6 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-[#34415e] pb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Bảo mật tài khoản
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#aab8d0]">
            Đổi mật khẩu cá nhân, bật xác thực 2 bước (2FA) và quản lý phiên đăng nhập trên các thiết bị.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setChangePasswordOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-[#405070] dark:bg-[#202a3d] dark:text-slate-100 dark:hover:bg-[#2a3550] cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          Đổi mật khẩu của tôi
        </button>
      </div>

      {/* 2FA Block */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-800 dark:text-indigo-50">Xác thực 2 bước (Authenticator TOTP)</p>
            <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              Bảo vệ tài khoản bằng mã xác thực 6 số từ Google Authenticator / Microsoft Authenticator.
            </p>
          </div>
          {user?.two_factor_enabled && (
            <span className="inline-flex shrink-0 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              Đang bật
            </span>
          )}
        </div>

        {!user?.two_factor_enabled && !twoFactorSetup && (
          <button
            type="button"
            onClick={() => void setupTwoFactor()}
            disabled={twoFactorBusy}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
          >
            {twoFactorBusy ? 'Đang khởi tạo...' : 'Thiết lập xác thực 2 bước'}
          </button>
        )}

        {twoFactorSetup && (
          <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-800 dark:text-indigo-100">
                1. Nhập khóa bí mật sau vào ứng dụng Authenticator:
              </p>
              <button
                type="button"
                onClick={() => void handleCopySecret()}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-[#141a28] dark:text-indigo-300 dark:hover:bg-indigo-950/50 cursor-pointer"
              >
                {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedSecret ? 'Đã sao chép' : 'Sao chép khóa'}</span>
              </button>
            </div>
            <code className="block break-all rounded-lg bg-white p-2.5 font-mono text-slate-900 dark:bg-[#141a28] dark:text-indigo-100 border border-indigo-100 dark:border-indigo-900/60">
              {twoFactorSetup.secret}
            </code>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-setup-pwd`} className="block font-semibold text-slate-700 dark:text-[#d8e0ef]">
                  Mật khẩu hiện tại
                </label>
                <input
                  id={`${idPrefix}-setup-pwd`}
                  type="password"
                  autoComplete="current-password"
                  value={twoFactorPassword}
                  onChange={(e) => setTwoFactorPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-normal dark:border-[#405070] dark:bg-[#141a28]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-setup-code`} className="block font-semibold text-slate-700 dark:text-[#d8e0ef]">
                  Mã 6 số từ ứng dụng
                </label>
                <input
                  id={`${idPrefix}-setup-code`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono font-normal dark:border-[#405070] dark:bg-[#141a28]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void confirmTwoFactor()}
                disabled={twoFactorBusy}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                {twoFactorBusy ? 'Đang xác nhận...' : 'Xác nhận bật 2 bước'}
              </button>
              <button
                type="button"
                onClick={cancelTwoFactorSetup}
                disabled={twoFactorBusy}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-bold text-slate-700 hover:bg-slate-100 dark:border-[#405070] dark:bg-[#1c263b] dark:text-slate-200 dark:hover:bg-[#263552] disabled:opacity-50"
              >
                Hủy thiết lập
              </button>
            </div>
          </div>
        )}

        {user?.two_factor_enabled && (
          <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-[#34415e] bg-slate-50/70 dark:bg-[#0f1626] p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-manage-pwd`} className="block font-semibold text-slate-700 dark:text-[#d8e0ef]">
                  Mật khẩu hiện tại
                </label>
                <input
                  id={`${idPrefix}-manage-pwd`}
                  type="password"
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu hiện tại"
                  value={twoFactorPassword}
                  onChange={(e) => setTwoFactorPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#405070] dark:bg-[#202a3d]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-manage-code`} className="block font-semibold text-slate-700 dark:text-[#d8e0ef]">
                  Mã 6 số hoặc mã khôi phục
                </label>
                <input
                  id={`${idPrefix}-manage-code`}
                  type="text"
                  autoComplete="one-time-code"
                  placeholder="Nhập mã 6 số hoặc mã khôi phục (vd: ABCD-1234)"
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode(e.target.value.replace(/[^0-9a-z-]/gi, '').slice(0, 32))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono dark:border-[#405070] dark:bg-[#202a3d]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void disableTwoFactor()}
                disabled={twoFactorBusy || !twoFactorPassword || !twoFactorCode}
                className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/80 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70 disabled:opacity-50 cursor-pointer"
              >
                Tắt xác thực 2 bước
              </button>
              <button
                type="button"
                onClick={() => void regenerateRecoveryCodes()}
                disabled={twoFactorBusy || !twoFactorPassword || !twoFactorCode}
                className="rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70 disabled:opacity-50 cursor-pointer"
              >
                Tạo lại mã khôi phục
              </button>
            </div>
          </div>
        )}

        {recoveryCodes && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs dark:border-amber-900/60 dark:bg-amber-950/20 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-amber-900 dark:text-amber-200">
                Mã khôi phục — chỉ hiển thị một lần
              </p>
              <button
                type="button"
                onClick={() => void handleCopyRecoveryCodes()}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-[#141a28] dark:text-amber-300 dark:hover:bg-amber-950/60 cursor-pointer"
              >
                {copiedRecovery ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedRecovery ? 'Đã sao chép' : 'Sao chép tất cả'}</span>
              </button>
            </div>
            <p className="text-amber-800 dark:text-amber-300">
              Lưu các mã này ở nơi an toàn. Mỗi mã chỉ sử dụng được một lần khi mất thiết bị Authenticator.
            </p>
            <code className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-white p-3 font-mono text-slate-900 dark:bg-[#141a28] dark:text-amber-100 border border-amber-200/70 dark:border-amber-900/50">
              {recoveryCodes.map((code) => (
                <span key={code}>{code}</span>
              ))}
            </code>
          </div>
        )}
      </div>

      {/* Revoke Sessions Block */}
      <div className="border-t border-slate-100 pt-4 dark:border-[#34415e]">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-[#d8e0ef] flex items-center gap-1.5">
              <LogOut className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
              Đăng xuất khỏi mọi thiết bị
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              Thu hồi tất cả phiên đang hoạt động; bạn sẽ được yêu cầu đăng nhập lại.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Mật khẩu hiện tại để thu hồi phiên"
              type="password"
              autoComplete="current-password"
              placeholder="Mật khẩu hiện tại"
              value={revokePassword}
              onChange={(e) => setRevokePassword(e.target.value)}
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#405070] dark:bg-[#202a3d]"
            />
            <button
              type="button"
              onClick={() => void revokeSessions()}
              disabled={revokingSessions}
              className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/80 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70 disabled:opacity-50 cursor-pointer"
            >
              {revokingSessions ? 'Đang xử lý...' : 'Thu hồi phiên'}
            </button>
          </div>
        </div>
      </div>

      <ChangePasswordModal
        isOpen={changePasswordOpen}
        userDisplayName={user?.full_name || user?.username}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={handlePasswordChanged}
      />
    </div>
  );
};
