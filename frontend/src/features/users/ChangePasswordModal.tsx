import React, { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { api } from '../../api/client';
import { validatePasswordPolicy } from './userValidation';

interface ChangePasswordModalProps {
  isOpen: boolean;
  userDisplayName?: string;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  isOpen,
  userDisplayName,
  onClose,
  onSuccess,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const mountedRef = useRef(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
    setError(null);
  }, [isOpen]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!currentPassword) {
      setError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    const policyErr = validatePasswordPolicy(newPassword);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (newPassword === currentPassword) {
      setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await api.auth.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (!mountedRef.current) return;
      onClose();
      await onSuccess();
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu. Vui lòng thử lại.');
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      disableClose={submitting}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-[#141a28] shadow-2xl border border-slate-200 dark:border-[#405070] overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#34415e] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 flex items-center justify-center">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-base font-black text-slate-900 dark:text-indigo-50">
              Đổi mật khẩu của tôi
            </h2>
            {userDisplayName && (
              <p className="text-xs text-slate-500 dark:text-[#9fb0cc]">
                Tài khoản: {userDisplayName}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng hộp thoại đổi mật khẩu"
          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="space-y-3.5 p-5 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor={`${idPrefix}-current`} className="block font-bold text-slate-700 dark:text-[#d8e0ef]">
              Mật khẩu hiện tại <span className="text-rose-500">*</span>
            </label>
            <input
              id={`${idPrefix}-current`}
              required
              autoFocus
              type={showPasswords ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor={`${idPrefix}-new`} className="block font-bold text-slate-700 dark:text-[#d8e0ef]">
                Mật khẩu mới <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPasswords ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}</span>
              </button>
            </div>
            <input
              id={`${idPrefix}-new`}
              required
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự, gồm cả chữ và số"
              className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${idPrefix}-confirm`} className="block font-bold text-slate-700 dark:text-[#d8e0ef]">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              id={`${idPrefix}-confirm`}
              required
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            />
          </div>

          <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
            Sau khi đổi mật khẩu, tất cả phiên đăng nhập sẽ được thu hồi để bảo mật và bạn cần đăng nhập lại.
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 dark:border-[#34415e] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-[#c0cbe0] dark:hover:bg-[#2a3550] disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Đang lưu...' : 'Đổi mật khẩu'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
