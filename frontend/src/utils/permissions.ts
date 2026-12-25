import { User } from '../types';
import { useAuth } from '../context/useAuth';

export type Permission = 
  | 'VIEW_DASHBOARD'
  | 'VIEW_ACADEMIC' // Classes, Students, Teachers, Subjects, Timetable, Attendance
  | 'VIEW_FINANCIAL' // Tuition, Payments, Debts, Reports
  | 'VIEW_SYSTEM' // Settings
  | 'VIEW_USERS' // Users
  | 'VIEW_OUTLOOK'
  | 'VIEW_TRASH'
  | 'VIEW_AUDIT'
  | 'MANAGE_IMPORT'
  | 'MANAGE_USERS'
  | 'MANAGE_DATA'
  | 'MANAGE_TRASH'
  | 'MANAGE_TUITION'
  | 'MANAGE_OUTLOOK'
  | 'MANAGE_ACADEMIC'
  | 'MANAGE_ATTENDANCE';

export const ROLE_PERMISSIONS: Record<NonNullable<User['role']>, Permission[]> = {
  admin: [
    'VIEW_DASHBOARD',
    'VIEW_ACADEMIC',
    'VIEW_FINANCIAL',
    'VIEW_SYSTEM',
    'VIEW_USERS',
    'VIEW_OUTLOOK',
    'VIEW_TRASH',
    'VIEW_AUDIT',
    'MANAGE_IMPORT',
    'MANAGE_USERS',
    'MANAGE_DATA',
    'MANAGE_TRASH',
    'MANAGE_TUITION',
    'MANAGE_OUTLOOK',
    'MANAGE_ACADEMIC',
    'MANAGE_ATTENDANCE',
  ],
  accountant: [
    'VIEW_DASHBOARD',
    'VIEW_FINANCIAL',
    'MANAGE_TUITION',
  ],
  teacher: [
    'VIEW_DASHBOARD',
    'VIEW_ACADEMIC',
    'MANAGE_ATTENDANCE',
  ],
  staff: [
    'VIEW_DASHBOARD',
    'VIEW_ACADEMIC',
    'MANAGE_ACADEMIC',
    'MANAGE_ATTENDANCE',
  ],
  parent: [
    'VIEW_DASHBOARD',
  ],
};

/**
 * Check if a user has a specific permission based on their role.
 * If the user is null or undefined, returns false.
 */
export const hasPermission = (user: User | null | undefined, permission: Permission): boolean => {
  if (!user || !user.role) return false;
  if (user.permissions !== null && user.permissions !== undefined) {
    return user.permissions.includes(permission);
  }
  const permissions = ROLE_PERMISSIONS[user.role];
  return permissions ? permissions.includes(permission) : false;
};

/**
 * Check if a user has ANY of the specified permissions.
 */
export const hasAnyPermission = (user: User | null | undefined, permissions: Permission[]): boolean => {
  if (!user || !user.role) return false;
  if (user.permissions !== null && user.permissions !== undefined) return permissions.some((permission) => user.permissions?.includes(permission));
  const userPermissions = ROLE_PERMISSIONS[user.role];
  if (!userPermissions) return false;
  return permissions.some((p) => userPermissions.includes(p));
};

/**
 * Check if a user has ALL of the specified permissions.
 */
export const hasAllPermissions = (user: User | null | undefined, permissions: Permission[]): boolean => {
  if (!user || !user.role) return false;
  if (user.permissions !== null && user.permissions !== undefined) return permissions.every((permission) => user.permissions?.includes(permission));
  const userPermissions = ROLE_PERMISSIONS[user.role];
  if (!userPermissions) return false;
  return permissions.every((p) => userPermissions.includes(p));
};

/**
 * React hook to access user permission helpers directly in components.
 */
export const usePermissions = () => {
  const { user } = useAuth();
  return {
    user,
    can: (permission: Permission) => hasPermission(user, permission),
    canAny: (permissions: Permission[]) => hasAnyPermission(user, permissions),
    canAll: (permissions: Permission[]) => hasAllPermissions(user, permissions),
    canImport: hasPermission(user, 'MANAGE_IMPORT'),
    canManageTrash: hasPermission(user, 'MANAGE_TRASH'),
    canManageTuition: hasPermission(user, 'MANAGE_TUITION'),
    canManageOutlook: hasPermission(user, 'MANAGE_OUTLOOK'),
  };
};
