import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserRoundX,
} from 'lucide-react';
import { api } from '../api/client';
import { usePermissions } from '../utils/permissions';
import { useAuth } from '../context/useAuth';
import { formatDateTime } from '../utils/formatters';
import { useToast } from '../components/useToast';
import { ConfirmModal } from '../components/ConfirmModal';
import { PaginationBar } from '../components/PaginationBar';
import { useClientPagination } from '../hooks/useClientPagination';
import { getRoleLabel, UserRole } from '../features/users/userValidation';
import { ManagedUserItem, UserFormModal, UserFormValues } from '../features/users/UserFormModal';
import { ResetPasswordModal } from '../features/users/ResetPasswordModal';
import { ChangePasswordModal } from '../features/users/ChangePasswordModal';

const roleMeta: Record<UserRole, { label: string; description: string; badge: string }> = {
  admin: {
    label: 'Quản trị viên',
    description: 'Toàn quyền hệ thống: dữ liệu, học phí, cấu hình và phân quyền.',
    badge: 'bg-blue-100 text-blue-800 dark:bg-indigo-950 dark:text-indigo-300',
  },
  teacher: {
    label: 'Giáo viên',
    description: 'Quản lý nghiệp vụ giảng dạy, lớp, lịch và điểm danh được cấp quyền.',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  },
  accountant: {
    label: 'Kế toán',
    description: 'Quản lý học phí, thanh toán và các báo cáo tài chính.',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  },
  staff: {
    label: 'Nhân viên học vụ',
    description: 'Xem và cập nhật hồ sơ học sinh, lớp học và thời khóa biểu.',
    badge: 'bg-slate-100 text-slate-800 dark:bg-[#202a3d] dark:text-[#c0cbe0]',
  },
  parent: {
    label: 'Phụ huynh',
    description: 'Chỉ xem lịch học và điểm danh của học sinh được liên kết.',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
  },
};

const emptyForm: UserFormValues = {
  username: '',
  email: '',
  full_name: '',
  role: 'staff',
  teacher_id: null,
  student_id: null,
  password: '',
  is_active: true,
  permissions: null,
};

const getRoleMeta = (role: string) => roleMeta[role as UserRole] || { ...roleMeta.staff, label: getRoleLabel(role) };
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.');

export const UsersPage: React.FC = () => {
  const { user: currentUser, can } = usePermissions();
  const { refreshUser, logout } = useAuth();
  const { toast } = useToast();
  const canViewAcademic = can('VIEW_ACADEMIC');

  const [users, setUsers] = useState<ManagedUserItem[]>([]);
  const [teacherAccounts, setTeacherAccounts] = useState<ManagedUserItem[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUserItem | null>(null);
  const [formInitialValues, setFormInitialValues] = useState<UserFormValues>(emptyForm);
  const [teachers, setTeachers] = useState<Array<{ id: number; code: string; full_name: string; status?: string }>>([]);
  const [students, setStudents] = useState<Array<{ id: number; code: string; full_name: string; status?: string }>>([]);
  const [saving, setSaving] = useState(false);

  const [resetUser, setResetUser] = useState<ManagedUserItem | null>(null);
  const [resetting, setResetting] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<ManagedUserItem | null>(null);

  const mountedRef = useRef(false);
  const usersRequestGeneration = useRef(0);
  const teacherAccountsGen = useRef(0);
  const teachersRequestGeneration = useRef(0);
  const studentsRequestGeneration = useRef(0);
  const mutationGeneration = useRef(0);

  const pagination = useClientPagination(users, `${search}|${roleFilter}|${statusFilter}`, 25);

  const availableTeachers = useMemo(() => {
    const linkedTeacherIds = new Set(
      teacherAccounts
        .filter((account) => account.role === 'teacher' && account.id !== editingUser?.id && account.teacher_id)
        .map((account) => account.teacher_id as number),
    );
    return teachers.filter((teacher) => !linkedTeacherIds.has(teacher.id) || teacher.id === formInitialValues.teacher_id);
  }, [editingUser?.id, formInitialValues.teacher_id, teacherAccounts, teachers]);

  const loadTeacherAccounts = useCallback(async () => {
    const generation = ++teacherAccountsGen.current;
    try {
      const response = await api.users.list({ role: 'teacher', limit: 200 });
      if (!mountedRef.current || generation !== teacherAccountsGen.current) return;
      setTeacherAccounts(response.data as ManagedUserItem[]);
    } catch {
      // Non-blocking helper query for teacher dropdown uniqueness
    }
  }, []);

  const loadUsers = useCallback(async (showSpinner = true) => {
    const requestGeneration = ++usersRequestGeneration.current;
    if (!mountedRef.current) return;
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    try {
      const response = await api.users.list({
        search: search.trim() || undefined,
        role: roleFilter || undefined,
        is_active: statusFilter === '' ? undefined : statusFilter === 'active',
        limit: 200,
      });
      if (!mountedRef.current || requestGeneration !== usersRequestGeneration.current) return;
      setUsers(response.data as ManagedUserItem[]);
      setLoadError(null);
    } catch (error) {
      if (mountedRef.current && requestGeneration === usersRequestGeneration.current) {
        const msg = errorMessage(error);
        setLoadError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === usersRequestGeneration.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [roleFilter, search, statusFilter, toast]);

  useEffect(() => {
    mountedRef.current = true;
    void loadTeacherAccounts();
    return () => {
      mountedRef.current = false;
      usersRequestGeneration.current += 1;
      teacherAccountsGen.current += 1;
      teachersRequestGeneration.current += 1;
      studentsRequestGeneration.current += 1;
      mutationGeneration.current += 1;
    };
  }, [loadTeacherAccounts]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadUsers();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  const loadTeachers = useCallback(async () => {
    if (!canViewAcademic) return;
    const requestGeneration = ++teachersRequestGeneration.current;
    try {
      const response = await api.teachers.list({ status: 'active', limit: 200 });
      if (!mountedRef.current || requestGeneration !== teachersRequestGeneration.current) return;
      setTeachers(
        (response.data as Array<{ id: number; code: string; full_name: string; status?: string }>).sort((a, b) =>
          a.full_name.localeCompare(b.full_name, 'vi'),
        ),
      );
    } catch (error) {
      if (mountedRef.current && requestGeneration === teachersRequestGeneration.current) {
        toast(errorMessage(error), 'error');
      }
    }
  }, [canViewAcademic, toast]);

  const loadStudents = useCallback(async () => {
    if (!canViewAcademic) return;
    const requestGeneration = ++studentsRequestGeneration.current;
    try {
      const response = await api.students.list({ status: 'active', limit: 500 });
      if (!mountedRef.current || requestGeneration !== studentsRequestGeneration.current) return;
      setStudents(
        (response.data as Array<{ id: number; code: string; full_name: string; status?: string }>).sort((a, b) =>
          a.full_name.localeCompare(b.full_name, 'vi'),
        ),
      );
    } catch (error) {
      if (mountedRef.current && requestGeneration === studentsRequestGeneration.current) {
        toast(errorMessage(error), 'error');
      }
    }
  }, [canViewAcademic, toast]);

  useEffect(() => {
    if (!canViewAcademic) return;
    void loadTeachers();
    void loadStudents();
  }, [canViewAcademic, loadStudents, loadTeachers]);

  const openCreate = () => {
    setEditingUser(null);
    setFormInitialValues({ ...emptyForm });
    setFormOpen(true);
    void loadTeacherAccounts();
    if (canViewAcademic) {
      void loadTeachers();
      void loadStudents();
    }
  };

  const openEdit = (account: ManagedUserItem) => {
    setEditingUser(account);
    setFormInitialValues({
      username: account.username,
      email: account.email,
      full_name: account.full_name,
      role: (account.role in roleMeta ? account.role : 'staff') as UserRole,
      teacher_id: account.teacher_id ?? null,
      student_id: account.student_id ?? null,
      password: '',
      is_active: account.is_active,
      permissions: account.permissions ?? null,
    });
    setFormOpen(true);
    void loadTeacherAccounts();
    if (canViewAcademic) {
      void loadTeachers();
      void loadStudents();
    }
  };

  const handleSave = async (values: UserFormValues) => {
    const requestGeneration = ++mutationGeneration.current;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        email: values.email.trim(),
        full_name: values.full_name.trim(),
        role: values.role,
        teacher_id: values.role === 'teacher' ? values.teacher_id : null,
        student_id: values.role === 'parent' ? values.student_id : null,
        is_active: values.is_active,
        permissions: values.permissions,
      };
      if (values.password) payload.password = values.password;

      if (editingUser) {
        await api.users.update(editingUser.id, payload);
        if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
        toast('Đã cập nhật tài khoản.', 'success');
        if (editingUser.id === currentUser?.id) {
          await refreshUser();
        }
      } else {
        await api.users.create({
          ...payload,
          username: values.username.trim().toLowerCase(),
          password: values.password,
        });
        if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
        toast('Đã tạo tài khoản mới.', 'success');
      }
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      setFormOpen(false);
      await Promise.all([loadUsers(false), loadTeacherAccounts()]);
    } catch (error) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(errorMessage(error), 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        setSaving(false);
      }
    }
  };

  const confirmToggleUser = async () => {
    if (!toggleTarget) return;
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.users.update(toggleTarget.id, { is_active: !toggleTarget.is_active });
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(toggleTarget.is_active ? 'Đã vô hiệu hóa tài khoản.' : 'Đã kích hoạt tài khoản.', 'success');
      await Promise.all([loadUsers(false), loadTeacherAccounts()]);
    } catch (error) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(errorMessage(error), 'error');
      }
      throw error;
    }
  };

  const handleReset = async (userId: number, newPassword: string) => {
    const requestGeneration = ++mutationGeneration.current;
    setResetting(true);
    try {
      await api.users.resetPassword(userId, newPassword);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã đặt lại mật khẩu.', 'success');
      setResetUser(null);
    } catch (error) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(errorMessage(error), 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        setResetting(false);
      }
    }
  };

  const handleUnlock = async (account: ManagedUserItem) => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.users.unlock(account.id);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã mở khóa tài khoản.', 'success');
      await loadUsers(false);
    } catch (error) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(errorMessage(error), 'error');
      }
    }
  };

  const handlePasswordChanged = async () => {
    toast('Đã đổi mật khẩu thành công. Vui lòng đăng nhập lại.', 'success');
    await logout();
  };

  const summary = useMemo(
    () => ({
      total: users.length,
      active: users.filter((account) => account.is_active).length,
      inactive: users.filter((account) => !account.is_active).length,
    }),
    [users],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            Người dùng &amp; Phân quyền (RBAC)
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setChangePasswordOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-[#405070] px-3 py-2 text-xs font-bold text-slate-700 dark:text-[#d8e0ef] hover:bg-slate-50 dark:hover:bg-[#2a3550]"
          >
            <KeyRound className="w-4 h-4" /> Đổi mật khẩu của tôi
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Tạo tài khoản
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {(Object.keys(roleMeta) as UserRole[]).map((role) => {
          const meta = roleMeta[role];
          return (
            <div
              key={role}
              className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${meta.badge}`}>{meta.label}</span>
                <Shield className="w-4 h-4 text-slate-400" aria-hidden="true" />
              </div>
              <p className="text-xs text-slate-600 dark:text-[#c0cbe0] leading-relaxed">{meta.description}</p>
            </div>
          );
        })}
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers(true)}
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
          >
            Thử lại
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-100 dark:border-[#34415e] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold text-slate-900 dark:text-indigo-50 uppercase tracking-wider">
                Danh sách tài khoản ({summary.total})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-1">
                {summary.active} hoạt động · {summary.inactive} vô hiệu hóa
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadUsers(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#405070] px-3 py-2 text-xs font-bold text-slate-700 dark:text-[#d8e0ef] hover:bg-slate-50 dark:hover:bg-[#202a3d] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Làm mới
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_180px_180px] gap-2">
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
              <input
                aria-label="Tìm kiếm tài khoản"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm theo tên, tên đăng nhập hoặc email..."
                className="w-full rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] py-2.5 pl-9 pr-3 text-xs outline-none focus:border-blue-500"
              />
            </label>
            <select
              aria-label="Lọc theo chức vụ"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            >
              <option value="">Tất cả chức vụ</option>
              {(Object.keys(roleMeta) as UserRole[]).map((role) => (
                <option key={role} value={role}>
                  {roleMeta[role].label}
                </option>
              ))}
            </select>
            <select
              aria-label="Lọc theo trạng thái tài khoản"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#405070] bg-slate-50 dark:bg-[#202a3d] px-3 py-2.5 text-xs outline-none focus:border-blue-500"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="active">Đang hoạt động</option>
              <option value="inactive">Vô hiệu hóa</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#202a3d] border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
              <tr>
                <th className="p-3.5">Họ và tên</th>
                <th className="p-3.5">Tài khoản</th>
                <th className="p-3.5">Email</th>
                <th className="p-3.5">Chức vụ</th>
                <th className="p-3.5">Liên kết</th>
                <th className="p-3.5">Đăng nhập gần nhất</th>
                <th className="p-3.5">Trạng thái</th>
                <th className="p-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : pagination.paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500">
                    Không tìm thấy tài khoản phù hợp.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((account) => {
                  const meta = getRoleMeta(account.role);
                  const isSelf = account.id === currentUser?.id;
                  const isLocked = Boolean(account.is_locked);
                  const linkedTeacher = teachers.find((teacher) => teacher.id === account.teacher_id);
                  const linkedStudent = students.find((student) => student.id === account.student_id);
                  return (
                    <tr key={account.id} className="hover:bg-slate-50/80 dark:hover:bg-[#2a3550]/40">
                      <td className="p-3.5 font-bold text-slate-900 dark:text-indigo-50">
                        {account.full_name}
                        {isSelf && <span className="ml-2 text-[10px] font-normal text-blue-600 dark:text-blue-400">(Bạn)</span>}
                      </td>
                      <td className="p-3.5">
                        <div className="font-mono text-slate-700 dark:text-[#d8e0ef]">{account.username}</div>
                        <div className="text-[10px] text-slate-400">ID #{account.id}</div>
                      </td>
                      <td className="p-3.5 text-slate-600 dark:text-[#c0cbe0]">{account.email}</td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badge}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-600 dark:text-[#c0cbe0]">
                        {linkedTeacher ? (
                          <>
                            <span className="font-semibold">{linkedTeacher.full_name}</span>
                            <span className="block text-[10px] text-slate-400">{linkedTeacher.code}</span>
                          </>
                        ) : linkedStudent ? (
                          <>
                            <span className="font-semibold">{linkedStudent.full_name}</span>
                            <span className="block text-[10px] text-slate-400">{linkedStudent.code}</span>
                          </>
                        ) : account.teacher_id ? (
                          <span className="text-slate-400">GV #{account.teacher_id}</span>
                        ) : account.student_id ? (
                          <span className="text-slate-400">HS #{account.student_id}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3.5 font-mono text-slate-500 dark:text-[#9fb0cc]">
                        {account.last_login ? formatDateTime(account.last_login) : 'Chưa đăng nhập'}
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              account.is_active
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            }`}
                          >
                            {account.is_active ? 'Hoạt động' : 'Vô hiệu hóa'}
                          </span>
                          {isLocked && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px] font-bold">
                              Tạm khóa
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(account)}
                            title="Sửa tài khoản"
                            aria-label={`Sửa tài khoản ${account.username}`}
                            className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-indigo-950"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetUser(account)}
                            title="Đặt lại mật khẩu"
                            aria-label={`Đặt lại mật khẩu cho ${account.username}`}
                            className="rounded-lg p-2 text-slate-500 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-950"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => void handleUnlock(account)}
                              title="Mở khóa tài khoản"
                              aria-label={`Mở khóa tài khoản ${account.username}`}
                              className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950"
                            >
                              <UserCheck className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setToggleTarget(account)}
                            disabled={isSelf}
                            title={
                              isSelf
                                ? 'Không thể tự vô hiệu hóa tài khoản'
                                : account.is_active
                                  ? 'Vô hiệu hóa'
                                  : 'Kích hoạt'
                            }
                            aria-label={
                              account.is_active
                                ? `Vô hiệu hóa tài khoản ${account.username}`
                                : `Kích hoạt tài khoản ${account.username}`
                            }
                            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-rose-950"
                          >
                            {account.is_active ? <UserRoundX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PaginationBar
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        totalItems={pagination.totalItems}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
        itemLabel="tài khoản"
      />

      <UserFormModal
        isOpen={formOpen}
        editingUser={editingUser}
        currentUserId={currentUser?.id}
        initialValues={formInitialValues}
        availableTeachers={availableTeachers}
        students={students}
        canViewAcademic={canViewAcademic}
        saving={saving}
        onClose={() => !saving && setFormOpen(false)}
        onSubmit={handleSave}
      />

      <ResetPasswordModal
        user={resetUser}
        submitting={resetting}
        onClose={() => !resetting && setResetUser(null)}
        onConfirm={handleReset}
      />

      <ChangePasswordModal
        isOpen={changePasswordOpen}
        userDisplayName={currentUser?.full_name || currentUser?.username}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={handlePasswordChanged}
      />

      <ConfirmModal
        isOpen={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? 'Vô hiệu hóa tài khoản' : 'Kích hoạt tài khoản'}
        message={
          toggleTarget
            ? `Bạn có chắc muốn ${toggleTarget.is_active ? 'vô hiệu hóa' : 'kích hoạt'} tài khoản “${toggleTarget.username}” (${toggleTarget.full_name}) không?${
                toggleTarget.is_active ? ' Tất cả phiên đăng nhập hiện tại của tài khoản này sẽ bị thu hồi.' : ''
              }`
            : ''
        }
        confirmText={toggleTarget?.is_active ? 'Vô hiệu hóa' : 'Kích hoạt'}
        isDestructive={Boolean(toggleTarget?.is_active)}
        onConfirm={confirmToggleUser}
        onClose={() => setToggleTarget(null)}
      />
    </div>
  );
};
