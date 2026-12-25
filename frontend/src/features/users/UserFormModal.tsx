import React, { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Permission } from '../../utils/permissions';
import {
  ALL_PERMISSION_OPTIONS,
  getDefaultPermissionsForRole,
  getRoleLabel,
  UserRole,
  validatePasswordPolicy,
  validateUsernamePolicy,
} from './userValidation';

export interface ManagedUserItem {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: string;
  teacher_id?: number | null;
  student_id?: number | null;
  permissions?: string[] | null;
  is_active: boolean;
  is_locked?: boolean;
  last_login?: string | null;
  created_at: string;
}

export interface UserFormValues {
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  teacher_id: number | null;
  student_id: number | null;
  password: string;
  is_active: boolean;
  permissions: string[] | null;
}

interface OptionPerson {
  id: number;
  code: string;
  full_name: string;
  status?: string;
}

interface UserFormModalProps {
  isOpen: boolean;
  editingUser: ManagedUserItem | null;
  currentUserId?: number;
  initialValues: UserFormValues;
  availableTeachers: OptionPerson[];
  students: OptionPerson[];
  canViewAcademic: boolean;
  saving: boolean;
  onClose: () => void;
  onSubmit: (values: UserFormValues) => Promise<void>;
}

const ROLE_OPTIONS: UserRole[] = ['admin', 'teacher', 'accountant', 'staff', 'parent'];
const SELF_PROTECTED_ADMIN_PERMS: Permission[] = ['MANAGE_USERS', 'VIEW_USERS', 'VIEW_SYSTEM'];
const PERMISSION_GROUPS = ['Tổng quan & Học vụ', 'Tài chính', 'Hệ thống & Quản trị'] as const;

export const UserFormModal: React.FC<UserFormModalProps> = ({
  isOpen,
  editingUser,
  currentUserId,
  initialValues,
  availableTeachers,
  students,
  canViewAcademic,
  saving,
  onClose,
  onSubmit,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const [form, setForm] = useState<UserFormValues>(initialValues);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const isSelf = Boolean(editingUser && currentUserId && editingUser.id === currentUserId);

  useEffect(() => {
    if (!isOpen) return;
    setForm(initialValues);
    setConfirmPassword('');
    setFormError(null);
  }, [isOpen, initialValues]);

  const groupedPermissions = useMemo(
    () =>
      PERMISSION_GROUPS.map((group) => ({
        group,
        items: ALL_PERMISSION_OPTIONS.filter((opt) => opt.group === group),
      })),
    [],
  );

  const handleRoleChange = (nextRole: UserRole) => {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      teacher_id: nextRole === 'teacher' ? prev.teacher_id : null,
      student_id: nextRole === 'parent' ? prev.student_id : null,
      permissions: prev.permissions !== null ? getDefaultPermissionsForRole(nextRole) : null,
    }));
  };

  const togglePermission = (perm: Permission, checked: boolean) => {
    if (isSelf && form.role === 'admin' && !checked && SELF_PROTECTED_ADMIN_PERMS.includes(perm)) {
      setFormError('Không thể tự gỡ quyền quản trị cốt lõi của chính mình.');
      return;
    }
    setFormError(null);
    setForm((prev) => {
      const current = prev.permissions || [];
      const next = checked
        ? Array.from(new Set([...current, perm]))
        : current.filter((item) => item !== perm);
      return { ...prev, permissions: next };
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    if (!form.full_name.trim()) {
      setFormError('Họ và tên không được để trống.');
      return;
    }
    if (!form.email.trim()) {
      setFormError('Email không được để trống.');
      return;
    }
    if (!editingUser) {
      const usernameErr = validateUsernamePolicy(form.username);
      if (usernameErr) {
        setFormError(usernameErr);
        return;
      }
      const passwordErr = validatePasswordPolicy(form.password);
      if (passwordErr) {
        setFormError(passwordErr);
        return;
      }
      if (form.password !== confirmPassword) {
        setFormError('Xác nhận mật khẩu không khớp.');
        return;
      }
    } else if (form.password) {
      const passwordErr = validatePasswordPolicy(form.password);
      if (passwordErr) {
        setFormError(passwordErr);
        return;
      }
      if (form.password !== confirmPassword) {
        setFormError('Xác nhận mật khẩu mới không khớp.');
        return;
      }
    }

    setFormError(null);
    await onSubmit(form);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      disableClose={saving}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-[#141a28] shadow-2xl border border-slate-200 dark:border-[#405070] overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#34415e] px-5 py-4 shrink-0">
        <div>
          <h2 id={titleId} className="text-base font-black text-slate-900 dark:text-indigo-50">
            {editingUser ? `Sửa tài khoản (${editingUser.username})` : 'Tạo tài khoản mới'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#aab8d0] mt-0.5">
            Thiết lập thông tin đăng nhập, liên kết hồ sơ và tùy chỉnh đủ 16 quyền hệ thống.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          aria-label="Đóng hộp thoại tài khoản"
          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col min-h-0 flex-1">
        <div className="overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5">
          {/* Left column: account fields */}
          <div className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-fullname`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Họ và tên <span className="text-rose-500">*</span>
                </label>
                <input
                  id={`${idPrefix}-fullname`}
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-email`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Email <span className="text-rose-500">*</span>
                </label>
                <input
                  id={`${idPrefix}-email`}
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-username`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Tên đăng nhập <span className="text-rose-500">*</span>
                </label>
                <input
                  id={`${idPrefix}-username`}
                  required={!editingUser}
                  disabled={Boolean(editingUser)}
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  placeholder="vd: nguyen.van.a"
                  className="w-full rounded-xl border border-slate-200 disabled:opacity-60 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs font-mono outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-role`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Chức vụ
                </label>
                <select
                  id={`${idPrefix}-role`}
                  value={form.role}
                  disabled={isSelf}
                  title={isSelf ? 'Không thể tự đổi chức vụ của chính mình' : undefined}
                  onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-200 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                >
                  {ROLE_OPTIONS.map((role) => (
                    <option key={role} value={role}>
                      {getRoleLabel(role)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {form.role === 'teacher' && (
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-teacher`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Giáo viên liên kết <span className="text-rose-500">*</span>
                </label>
                <select
                  id={`${idPrefix}-teacher`}
                  required
                  disabled={!canViewAcademic || availableTeachers.length === 0}
                  value={form.teacher_id ?? ''}
                  onChange={(e) => setForm({ ...form, teacher_id: e.target.value ? Number(e.target.value) : null })}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500 disabled:opacity-60"
                >
                  <option value="">
                    {!canViewAcademic
                      ? '-- Cần quyền Xem học vụ để chọn giáo viên --'
                      : availableTeachers.length === 0
                        ? '-- Không còn giáo viên chưa gắn tài khoản --'
                        : '-- Chọn giáo viên --'}
                  </option>
                  {availableTeachers.map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.full_name} ({teacher.code})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                  Mỗi giáo viên chỉ được gắn với một tài khoản duy nhất.
                </p>
              </div>
            )}

            {form.role === 'parent' && (
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-student`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Học sinh liên kết <span className="text-rose-500">*</span>
                </label>
                <select
                  id={`${idPrefix}-student`}
                  required
                  disabled={!canViewAcademic || students.length === 0}
                  value={form.student_id ?? ''}
                  onChange={(e) => setForm({ ...form, student_id: e.target.value ? Number(e.target.value) : null })}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500 disabled:opacity-60"
                >
                  <option value="">
                    {!canViewAcademic
                      ? '-- Cần quyền Xem học vụ để chọn học sinh --'
                      : students.length === 0
                        ? '-- Chưa có học sinh đang học --'
                        : '-- Chọn học sinh --'}
                  </option>
                  {students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.full_name} ({student.code})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                  Tài khoản phụ huynh chỉ xem được lịch học và điểm danh của học sinh này.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-password`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  {editingUser ? 'Mật khẩu mới (để trống nếu không đổi)' : 'Mật khẩu *'}
                </label>
                <input
                  id={`${idPrefix}-password`}
                  required={!editingUser}
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Tối thiểu 8 ký tự, gồm chữ và số"
                  className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-confirm-password`} className="block text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
                  Xác nhận mật khẩu {(!editingUser || form.password) && <span className="text-rose-500">*</span>}
                </label>
                <input
                  id={`${idPrefix}-confirm-password`}
                  required={!editingUser || Boolean(form.password)}
                  disabled={Boolean(editingUser && !form.password)}
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu"
                  className="w-full rounded-xl border border-slate-200 disabled:opacity-50 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-[#d8e0ef] cursor-pointer">
              <input
                type="checkbox"
                disabled={isSelf}
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
              />
              <span>Cho phép đăng nhập</span>
            </label>
          </div>

          {/* Right column: integrated 16-permission editor */}
          <div className="rounded-2xl border border-slate-200 dark:border-[#34415e] bg-slate-50/70 dark:bg-[#0f1626] p-4 flex flex-col space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-indigo-50">
                  Quyền truy cập ({ALL_PERMISSION_OPTIONS.length} quyền)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                  Mặc định dùng bộ quyền của chức vụ <strong>{getRoleLabel(form.role)}</strong>.
                </p>
              </div>
              <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-[#d8e0ef] cursor-pointer">
              <input
                type="checkbox"
                checked={form.permissions !== null}
                onChange={(e) =>
                  setForm({
                    ...form,
                    permissions: e.target.checked ? getDefaultPermissionsForRole(form.role) : null,
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />
              <span>Tùy chỉnh quyền riêng</span>
            </label>

            {form.permissions === null ? (
              <div className="rounded-xl border border-slate-200 dark:border-[#34415e] bg-white dark:bg-[#141a28] p-3 text-[11px] leading-relaxed text-slate-600 dark:text-[#c0cbe0]">
                Đang áp dụng bộ quyền mặc định ({getDefaultPermissionsForRole(form.role).length} quyền) cho chức vụ{' '}
                <strong>{getRoleLabel(form.role)}</strong>.
              </div>
            ) : (
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {groupedPermissions.map(({ group, items }) => (
                  <div key={group} className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#8fa0bb]">
                      {group}
                    </div>
                    {items.map((opt) => {
                      const lockedSelf =
                        isSelf && form.role === 'admin' && SELF_PROTECTED_ADMIN_PERMS.includes(opt.key);
                      const checked = Boolean(form.permissions?.includes(opt.key));
                      return (
                        <label
                          key={opt.key}
                          className={`flex items-start gap-2 rounded-xl border border-slate-200/80 dark:border-[#34415e] bg-white dark:bg-[#141a28] px-2.5 py-2 text-[11px] ${
                            lockedSelf ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:border-blue-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={lockedSelf}
                            checked={checked}
                            onChange={(e) => togglePermission(opt.key, e.target.checked)}
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-blue-600"
                          />
                          <span className="font-semibold text-slate-700 dark:text-[#d8e0ef] leading-tight">
                            {opt.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {form.permissions !== null && (
              <button
                type="button"
                onClick={() => setForm({ ...form, permissions: null })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-white dark:bg-[#141a28] px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-[#c0cbe0] hover:bg-slate-100 dark:hover:bg-[#202a3d]"
              >
                Khôi phục quyền mặc định theo chức vụ
              </button>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 dark:border-[#34415e] px-5 py-4 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-[#c0cbe0] dark:hover:bg-[#2a3550] disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Đang lưu...' : 'Lưu tài khoản'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
