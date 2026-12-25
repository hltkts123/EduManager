import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, UserPlus, X } from 'lucide-react';
import { api } from '../api/client';
import { Modal } from './Modal';
import { useToast } from './useToast';
import { generateTemporaryPassword, suggestAccountUsername } from '../utils/parentContact';
import { copyTextToClipboard } from '../utils/clipboard';
import { validatePasswordPolicy, validateUsernamePolicy } from '../features/users/userValidation';

interface QuickCreateAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  role: 'parent' | 'teacher';
  targetId: number;
  targetCode?: string;
  defaultFullName: string;
  defaultEmail?: string | null;
  onCreated: () => void;
}

export const QuickCreateAccountModal: React.FC<QuickCreateAccountModalProps> = ({
  isOpen,
  onClose,
  role,
  targetId,
  targetCode,
  defaultFullName,
  defaultEmail,
  onCreated,
}) => {
  const { toast } = useToast();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const usernameId = `${idPrefix}-username`;
  const fullNameId = `${idPrefix}-fullname`;
  const emailId = `${idPrefix}-email`;
  const passwordId = `${idPrefix}-password`;

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdInfo, setCreatedInfo] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prefix = role === 'parent' ? 'ph' : 'gv';
    const suggested = suggestAccountUsername(prefix, targetCode, defaultFullName);
    setUsername(suggested);
    setFullName(role === 'parent' ? `Phụ huynh ${defaultFullName}` : defaultFullName);
    setEmail(defaultEmail || `${suggested}@edumanager.local`);
    setPassword(generateTemporaryPassword(12));
    setCreatedInfo(null);
    setCopied(false);
  }, [isOpen, role, targetCode, defaultFullName, defaultEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const usernameErr = validateUsernamePolicy(username);
    if (usernameErr) {
      toast(usernameErr, 'error');
      return;
    }
    if (!email.trim() || !fullName.trim()) {
      toast('Vui lòng nhập đầy đủ họ tên và email.', 'error');
      return;
    }
    const passwordErr = validatePasswordPolicy(password);
    if (passwordErr) {
      toast(passwordErr, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        username: username.trim().toLowerCase(),
        email: email.trim(),
        full_name: fullName.trim(),
        password,
        role,
        is_active: true,
      };
      if (role === 'parent') {
        payload.student_id = targetId;
      } else {
        payload.teacher_id = targetId;
      }
      await api.users.create(payload);
      if (!mountedRef.current) return;
      setCreatedInfo({ username: username.trim().toLowerCase(), password });
      toast(
        role === 'parent'
          ? 'Đã tạo tài khoản Phụ huynh liên kết thành công!'
          : 'Đã tạo tài khoản Giáo viên liên kết thành công!',
        'success',
      );
      onCreated();
    } catch (err: any) {
      if (mountedRef.current) {
        toast(err.message || 'Không thể tạo tài khoản liên kết.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdInfo) return;
    const text = `Tài khoản đăng nhập EduManager (${role === 'parent' ? 'Phụ huynh' : 'Giáo viên'}):\n- Tên đăng nhập: ${createdInfo.username}\n- Mật khẩu tạm: ${createdInfo.password}`;
    try {
      await copyTextToClipboard(text);
      if (!mountedRef.current) return;
      setCopied(true);
      toast('Đã sao chép thông tin đăng nhập!', 'success');
    } catch {
      if (mountedRef.current) {
        toast('Không thể sao chép tự động, vui lòng bôi đen và copy thủ công.', 'info');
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
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">
              {role === 'parent' ? 'Tạo tài khoản Phụ huynh' : 'Tạo tài khoản Giáo viên'}
            </h3>
            <p className="text-[11px] text-slate-400">
              Liên kết trực tiếp với {role === 'parent' ? 'học sinh' : 'giáo viên'} {defaultFullName}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {createdInfo ? (
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
            <p className="font-bold text-emerald-700 dark:text-emerald-300">
              Tạo tài khoản thành công! Vui lòng sao chép và gửi cho người dùng:
            </p>
            <div className="font-mono bg-white dark:bg-[#1c2944] p-3 rounded-xl border border-emerald-200 dark:border-[#3b4f72] space-y-1 text-slate-800 dark:text-[#f4f7ff]">
              <div>
                <span className="text-slate-400">Tên đăng nhập: </span>
                <strong>{createdInfo.username}</strong>
              </div>
              <div>
                <span className="text-slate-400">Mật khẩu tạm: </span>
                <strong>{createdInfo.password}</strong>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Đã sao chép' : 'Sao chép thông tin'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1c2944] text-slate-700 dark:text-[#dbe5f5] font-semibold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor={usernameId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Tên đăng nhập <span className="text-rose-500">*</span>
            </label>
            <input
              id={usernameId}
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={fullNameId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Họ và tên hiển thị <span className="text-rose-500">*</span>
            </label>
            <input
              id={fullNameId}
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={emailId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Email <span className="text-rose-500">*</span>
            </label>
            <input
              id={emailId}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              required
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor={passwordId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Mật khẩu tạm <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setPassword(generateTemporaryPassword(12))}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-[#8fa9ff] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sinh ngẫu nhiên</span>
              </button>
            </div>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id={passwordId}
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                required
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#30415f]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#26395d] font-semibold disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
