import { Permission, ROLE_PERMISSIONS } from '../../utils/permissions';
import { User } from '../../types';

export type UserRole = NonNullable<User['role']>;

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Quản trị viên',
  teacher: 'Giáo viên',
  accountant: 'Kế toán',
  staff: 'Nhân viên học vụ',
  parent: 'Phụ huynh',
};

export const getRoleLabel = (role?: string | null): string => {
  if (!role) return 'Người dùng';
  return ROLE_LABELS[role] || role;
};

export interface PermissionOptionItem {
  key: Permission;
  label: string;
  group: 'Tổng quan & Học vụ' | 'Tài chính' | 'Hệ thống & Quản trị';
}

// Complete 16/16 system permissions matching backend/app/services/permissions.py
export const ALL_PERMISSION_OPTIONS: PermissionOptionItem[] = [
  { key: 'VIEW_DASHBOARD', label: 'Xem tổng quan', group: 'Tổng quan & Học vụ' },
  { key: 'VIEW_ACADEMIC', label: 'Xem nghiệp vụ học tập', group: 'Tổng quan & Học vụ' },
  { key: 'MANAGE_ACADEMIC', label: 'Sửa lớp, học sinh, GV & lịch học', group: 'Tổng quan & Học vụ' },
  { key: 'MANAGE_ATTENDANCE', label: 'Điểm danh buổi học', group: 'Tổng quan & Học vụ' },
  { key: 'VIEW_OUTLOOK', label: 'Xem đồng bộ Outlook', group: 'Tổng quan & Học vụ' },
  { key: 'MANAGE_OUTLOOK', label: 'Đồng bộ & cấu hình Outlook', group: 'Tổng quan & Học vụ' },

  { key: 'VIEW_FINANCIAL', label: 'Xem học phí & báo cáo tài chính', group: 'Tài chính' },
  { key: 'MANAGE_TUITION', label: 'Thu & điều chỉnh học phí', group: 'Tài chính' },

  { key: 'VIEW_SYSTEM', label: 'Xem cài đặt & chẩn đoán hệ thống', group: 'Hệ thống & Quản trị' },
  { key: 'VIEW_USERS', label: 'Xem danh sách tài khoản', group: 'Hệ thống & Quản trị' },
  { key: 'MANAGE_USERS', label: 'Quản lý tài khoản & phân quyền', group: 'Hệ thống & Quản trị' },
  { key: 'MANAGE_IMPORT', label: 'Nhập dữ liệu (Excel/CSV)', group: 'Hệ thống & Quản trị' },
  { key: 'MANAGE_DATA', label: 'Sao lưu, xuất & khôi phục dữ liệu', group: 'Hệ thống & Quản trị' },
  { key: 'VIEW_TRASH', label: 'Xem Thùng rác', group: 'Hệ thống & Quản trị' },
  { key: 'MANAGE_TRASH', label: 'Khôi phục & xóa vĩnh viễn Thùng rác', group: 'Hệ thống & Quản trị' },
  { key: 'VIEW_AUDIT', label: 'Xem nhật ký hệ thống (Audit)', group: 'Hệ thống & Quản trị' },
];

export const getDefaultPermissionsForRole = (role: UserRole): Permission[] => {
  return [...(ROLE_PERMISSIONS[role] || [])];
};

/**
 * Matches backend/app/schemas/user.py:_validate_password exactly:
 * - No whitespace characters
 * - At least 8 characters
 * - At most 72 UTF-8 bytes
 * - Must contain both at least one letter and at least one digit
 */
export const validatePasswordPolicy = (password: string): string | null => {
  if (!password) return 'Mật khẩu không được để trống.';
  if (/\s/.test(password)) return 'Mật khẩu không được chứa khoảng trắng.';
  if (password.length < 8) return 'Mật khẩu phải có ít nhất 8 ký tự.';
  const byteLength = new TextEncoder().encode(password).length;
  if (byteLength > 72) return 'Mật khẩu không được vượt quá 72 byte.';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Mật khẩu phải có cả chữ cái và chữ số.';
  }
  return null;
};

export const USERNAME_REGEX = /^[a-z0-9._-]{3,50}$/;

export const validateUsernamePolicy = (username: string): string | null => {
  const cleaned = username.trim().toLowerCase();
  if (!cleaned) return 'Tên đăng nhập không được để trống.';
  if (!USERNAME_REGEX.test(cleaned)) {
    return 'Tên đăng nhập chỉ gồm chữ thường, chữ số và ký tự . _ - (3–50 ký tự).';
  }
  return null;
};
