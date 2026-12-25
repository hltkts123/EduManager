import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  Permission,
  ROLE_PERMISSIONS,
} from '../utils/permissions';
import {
  ALL_PERMISSION_OPTIONS,
  getDefaultPermissionsForRole,
  getRoleLabel,
  validatePasswordPolicy,
  validateUsernamePolicy,
} from '../features/users/userValidation';
import { api, onAuthExpired, removeToken, setToken } from '../api/client';
import { parseApiError } from '../utils/errorHandler';
import { isNewerVersion } from '../services/updateService';
import { copyTextToClipboard } from '../utils/clipboard';
import { User } from '../types';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 1,
  username: 'admin',
  email: 'admin@edumanager.local',
  full_name: 'Quản trị viên',
  role: 'admin',
  is_active: true,
  permissions: null,
  ...overrides,
});

describe('Module 1 permissions & validation', () => {
  it('supports all 16 permissions for admin and handles custom permissions=[] vs null', () => {
    expect(ALL_PERMISSION_OPTIONS).toHaveLength(16);
    const uniqueKeys = new Set(ALL_PERMISSION_OPTIONS.map((o) => o.key));
    expect(uniqueKeys.size).toBe(16);

    const adminWithDefaults = makeUser({ role: 'admin', permissions: null });
    ALL_PERMISSION_OPTIONS.forEach((opt) => {
      expect(hasPermission(adminWithDefaults, opt.key)).toBe(true);
    });
    expect(hasAllPermissions(adminWithDefaults, ROLE_PERMISSIONS.admin)).toBe(true);

    const emptyCustomAdmin = makeUser({ role: 'admin', permissions: [] });
    expect(hasPermission(emptyCustomAdmin, 'VIEW_DASHBOARD')).toBe(false);
    expect(hasAnyPermission(emptyCustomAdmin, ['VIEW_SYSTEM', 'VIEW_AUDIT'])).toBe(false);

    const scopedStaff = makeUser({ role: 'staff', permissions: ['VIEW_SYSTEM'] });
    expect(hasAnyPermission(scopedStaff, ['VIEW_SYSTEM', 'MANAGE_TRASH'])).toBe(true);
    expect(hasAllPermissions(scopedStaff, ['VIEW_SYSTEM', 'MANAGE_TRASH'])).toBe(false);
  });

  it('enforces exact backend password and username policies and translates roles', () => {
    expect(validatePasswordPolicy('')).toBeTruthy();
    expect(validatePasswordPolicy('short1')).toBeTruthy();
    expect(validatePasswordPolicy('alllettersonly')).toBeTruthy();
    expect(validatePasswordPolicy('1234567890')).toBeTruthy();
    expect(validatePasswordPolicy('Pass withspace1')).toBeTruthy();
    expect(validatePasswordPolicy('a'.repeat(72) + '1')).toBeTruthy();
    expect(validatePasswordPolicy('ValidPass123')).toBeNull();

    expect(validateUsernamePolicy('ab')).toBeTruthy();
    expect(validateUsernamePolicy('invalid user!')).toBeTruthy();
    expect(validateUsernamePolicy('Nguyen.Van_A-1')).toBeNull();

    expect(getRoleLabel('admin')).toBe('Quản trị viên');
    expect(getRoleLabel('accountant')).toBe('Kế toán');
    expect(getRoleLabel('parent')).toBe('Phụ huynh');
    expect(getDefaultPermissionsForRole('teacher')).toEqual<Permission[]>(['VIEW_DASHBOARD', 'VIEW_ACADEMIC', 'MANAGE_ATTENDANCE']);
  });
});

describe('Module 1 API client 401/onAuthExpired, errorHandler, updateService & clipboard', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window;
  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let redirectedTo = '';

  beforeEach(() => {
    redirectedTo = '';
    const locationMock = {
      origin: 'http://localhost:5173',
      get href() {
        return redirectedTo;
      },
      set href(val: string) {
        redirectedTo = val;
      },
      hash: '',
    };
    (globalThis as any).window = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: locationMock,
    };
  });

  afterEach(() => {
    removeToken();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;
    if (originalNavigatorDescriptor) {
      Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
    }
    vi.restoreAllMocks();
  });

  it('does NOT fire onAuthExpired or redirect on /auth/login 401 (preserves 2FA form)', async () => {
    const expiredListener = vi.fn();
    const unsubscribe = onAuthExpired(expiredListener);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Mã xác thực 2 bước không đúng.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as any;

    await expect(api.auth.login({ username: 'admin', password: 'Password123' })).rejects.toThrow('Mã xác thực 2 bước không đúng.');
    expect(expiredListener).not.toHaveBeenCalled();
    expect(redirectedTo).toBe('');
    unsubscribe();
  });

  it('fires onAuthExpired on protected 401 when refresh fails', async () => {
    setToken('expired-token');
    const expiredListener = vi.fn();
    const unsubscribe = onAuthExpired(expiredListener);

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'No refresh' }), { status: 401 })) as any;

    await expect(api.auth.me()).rejects.toThrow();
    expect(expiredListener).toHaveBeenCalledTimes(1);
    expect(redirectedTo).toBe('/login');
    unsubscribe();
  });

  it('parses FastAPI errors to clean Vietnamese messages and never leaks [object Object]', () => {
    const err403 = parseApiError({ status: 403, data: { detail: 'Not enough permissions' } });
    expect(err403.message).toBe('Bạn không có quyền thực hiện thao tác này.');

    const err404 = parseApiError({ status: 404, data: { detail: 'Not Found' } });
    expect(err404.message).toContain('404');

    const errCorrupt = parseApiError({ message: '[object Object]' });
    expect(errCorrupt.message).not.toContain('[object Object]');
  });

  it('compares semantic and prerelease versions in updateService', () => {
    expect(isNewerVersion('2.0.1', '2.0.0')).toBe(true);
    expect(isNewerVersion('2.0.0', '2.0.0')).toBe(false);
    expect(isNewerVersion('2.1.0', '2.1.0-rc.1')).toBe(true);
    expect(isNewerVersion('2.1.0-beta.2', '2.1.0-beta.1')).toBe(true);
  });

  it('copies text using navigator.clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText } },
      configurable: true,
    });
    await copyTextToClipboard('secret-code');
    expect(writeText).toHaveBeenCalledWith('secret-code');
  });
});
