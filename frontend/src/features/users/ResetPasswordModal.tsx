import React, { FormEvent, useEffect, useId, useState } from 'react';
import { Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { ManagedUserItem } from './UserFormModal';
import { validatePasswordPolicy } from './userValidation';

interface ResetPasswordModalProps {
  user: ManagedUserItem | null;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (userId: number, newPassword: string) => Promise<void>;
}

export const ResetPasswordModal: React.FC<ResetPasswordModalProps> = ({
  user,
  submitting,
  onClose,
  onConfirm,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setError(null);
  }, [user]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || submitting) return;
    const policyErr = validatePasswordPolicy(newPassword);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu không khớp.');
      return;
    }
    setError(null);
    await onConfirm(user.id, newPassword);
  };

  return (
    <Modal
      isOpen={Boolean(user)}
      onClose={onClose}
      disableClose={submitting}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-[#141a28] shadow-2xl border border-slate-200 dark:border-[#405070] overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#34415e] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-base font-black text-slate-900 dark:text-indigo-50">
              Đặt lại mật khẩu
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9fb0cc]">
              Tài khoản: <span className="font-mono font-bold">{user?.username}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng hộp thoại đặt lại mật khẩu"
          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="space-y-4 p-5 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor={`${idPrefix}-new`} className="block font-bold text-slate-700 dark:text-[#d8e0ef]">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                id={`${idPrefix}-new`}
                required
                autoFocus
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 8 ký tự, gồm cả chữ và số"
                className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] pl-3 pr-10 py-2.5 text-xs outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={`${idPrefix}-confirm`} className="block font-bold text-slate-700 dark:text-[#d8e0ef]">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              id={`${idPrefix}-confirm`}
              required
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            />
          </div>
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
            {submitting ? 'Đang lưu...' : 'Xác nhận đặt lại'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
