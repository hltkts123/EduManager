// API client for EduManager backend
import { parseApiError, ParsedApiError } from '../utils/errorHandler';
import { showToast } from '../components/toastService';
import {
  AttendanceRecord,
  AttendanceStatsSummary,
  ClassItem,
  ClassSummary,
  Lesson,
  MutationResponse,
  OrganizationSettings,
  PaginatedResponse,
  PaginationMeta,
  SavedViewConfig,
  Student,
  StudentBulkEnrollResult,
  StudentBulkPromoteResult,
  StudentProfile,
  StudentProgressReportResponse,
  StudentSummary,
  StudentTransferResult,
  Subject,
  SubjectSummary,
  Teacher,
  TeacherProfile,
  TeacherSummary,
  TrashMutationResponse,
  TuitionInvoice,
  TuitionPayment,
  User,
} from '../types';
import { removeSessionStorageItem, removeStorageItem } from '../utils/safeStorage';
import { requireSuccessfulMutation } from '../utils/mutationResult';

export function normalizeAttendanceStats(
  stats?: Partial<AttendanceStatsSummary & { makeup?: number }> | null,
): AttendanceStatsSummary & { makeup: number } {
  const present = Number(stats?.present ?? 0);
  const absent = Number(stats?.absent ?? 0);
  const excused = Number(stats?.excused ?? 0);
  const late = Number(stats?.late ?? 0);
  const makeup = Number(stats?.makeup ?? 0);
  const computedTotal = present + absent + excused + late + makeup;
  const total_sessions =
    typeof stats?.total_sessions === 'number' && Number.isFinite(stats.total_sessions)
      ? stats.total_sessions
      : computedTotal;
  const attended = present + late + makeup;
  const attendance_rate =
    typeof stats?.attendance_rate === 'number' && Number.isFinite(stats.attendance_rate)
      ? stats.attendance_rate
      : total_sessions > 0
        ? Math.round((attended / total_sessions) * 1000) / 10
        : 0;
  return { present, absent, excused, late, makeup, total_sessions, attendance_rate };
}

export interface ApiError extends Error {
  response: Response;
  status: number;
  requestId?: string;
  isForbidden: boolean;
  data: unknown;
  parsed: ParsedApiError;
}

let lastForbiddenToastTime = 0;
const FORBIDDEN_TOAST_DEBOUNCE_MS = 2000;

export const triggerForbiddenToast = (msg = 'Bạn không có quyền thực hiện thao tác này.') => {
  const now = Date.now();
  if (now - lastForbiddenToastTime > FORBIDDEN_TOAST_DEBOUNCE_MS) {
    lastForbiddenToastTime = now;
    showToast(msg, 'error');
  }
};

const IS_DESKTOP = import.meta.env?.VITE_DESKTOP === 'true'
  || (typeof window !== 'undefined' && Boolean(window.eduManagerDesktop));
const API_BASE = (() => {
  const envBase = import.meta.env?.VITE_API_BASE_URL;
  if (envBase) return envBase;
  if (
    IS_DESKTOP
    && typeof window !== 'undefined'
    && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(window.location.origin)
  ) {
    return '';
  }
  return '/api';
})();
const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const FILE_REQUEST_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MESSAGE = 'Yêu cầu mất quá nhiều thời gian. Vui lòng thử lại.';
const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);
const READ_RETRY_DELAYS_MS = [250, 750];

const authExpiredListeners = new Set<() => void>();

export const onAuthExpired = (listener: () => void): (() => void) => {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
};

const redirectToLogin = () => {
  if (IS_DESKTOP) {
    window.location.hash = '/login';
  } else if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    window.location.href = '/login';
  }
};

const handleAuthExpired = () => {
  removeToken();
  authExpiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never let a subscriber error interrupt auth cleanup.
    }
  });
  redirectToLogin();
};

// Access tokens live only in memory. The refresh token is an HttpOnly cookie,
// so browser JavaScript cannot read either credential from persistent storage.
let memoryToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export const getToken = () => memoryToken;
export const setToken = (token: string) => { memoryToken = token; };
export const removeToken = () => {
  memoryToken = null;
  // Remove credentials written by older versions without ever using them.
  removeSessionStorageItem('token');
  removeStorageItem('token');
  removeStorageItem('user');
};

// Clear legacy browser credentials as soon as the new client loads. Existing
// sessions are recovered through the HttpOnly refresh cookie instead.
removeSessionStorageItem('token');
removeStorageItem('token');
removeStorageItem('user');

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined | Array<string | number | boolean>>;
  timeoutMs?: number;
  _retried?: boolean;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = timeoutMs > 0 ? new AbortController() : undefined;
  let timeoutHandle: number | undefined;
  if (controller) timeoutHandle = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(input, {
      credentials: 'include',
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new Error(REQUEST_TIMEOUT_MESSAGE);
    }
    throw error;
  } finally {
    if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
  }
}

export const refreshAccessToken = async (): Promise<string | null> => {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const response = await fetchWithTimeout(
        `${API_BASE}/auth/refresh`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      if (!response.ok) return null;
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token) return null;
      setToken(data.access_token);
      return data.access_token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
};

const wait = (milliseconds: number) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, milliseconds);
});

async function fetchWithReadRetry(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const method = String(init.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  const maxAttempts = canRetry ? READ_RETRY_DELAYS_MS.length + 1 : 1;
  const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : 0;
  const remainingTimeout = () => (deadline > 0 ? Math.max(1, deadline - Date.now()) : 0);
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const attemptTimeout = deadline > 0 ? remainingTimeout() : timeoutMs;
      const response = await fetchWithTimeout(input, init, attemptTimeout);
      if (canRetry && RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxAttempts - 1) {
        response.body?.cancel();
        const delay = deadline > 0
          ? Math.min(READ_RETRY_DELAYS_MS[attempt], Math.max(0, deadline - Date.now()))
          : READ_RETRY_DELAYS_MS[attempt];
        if (delay <= 0) throw new Error(REQUEST_TIMEOUT_MESSAGE);
        await wait(delay);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      const isTimeout = error instanceof Error && error.message === REQUEST_TIMEOUT_MESSAGE;
      if (!canRetry || isTimeout || attempt >= maxAttempts - 1) throw error;
      const delay = deadline > 0
        ? Math.min(READ_RETRY_DELAYS_MS[attempt], Math.max(0, deadline - Date.now()))
        : READ_RETRY_DELAYS_MS[attempt];
      if (delay <= 0) throw new Error(REQUEST_TIMEOUT_MESSAGE);
      await wait(delay);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Không thể kết nối đến máy chủ.');
}

async function readWithTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return operation;

  let timeoutHandle: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = window.setTimeout(() => reject(new Error(REQUEST_TIMEOUT_MESSAGE)), timeoutMs);
  });

  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
  }
}

const createApiError = (response: Response, errorData: unknown): ApiError => {
  const parsed = parseApiError({ data: errorData, status: response.status, response });
  if (response.status === 403) {
    triggerForbiddenToast(parsed.message || 'Bạn không có quyền thực hiện thao tác này.');
  }

  const reqIdHeader = response.headers.get('x-request-id');
  const dataReqId =
    errorData && typeof errorData === 'object' && 'request_id' in errorData && typeof errorData.request_id === 'string'
      ? errorData.request_id
      : undefined;
  const error = Object.assign(new Error(parsed.message), {
    response,
    status: response.status,
    requestId: reqIdHeader || dataReqId,
    isForbidden: response.status === 403,
    data: errorData,
    parsed,
  }) as ApiError;
  return error;
};

const getDownloadFilename = (contentDisposition: string): string | undefined => {
  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.replace(/^"|"$/g, ''));
    } catch {
      // Fall back to the plain filename when a server sends malformed encoding.
    }
  }
  return contentDisposition.match(/filename="?([^";]+)"?/i)?.[1];
};

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const token = getToken();
  const { timeoutMs, params, _retried = false, ...fetchOptions } = options;
  // Normalize all supported Fetch header shapes (plain object, Headers, or
  // tuples) so case-insensitive operations such as removing Content-Type for
  // FormData always behave consistently.
  const headers = new Headers(options.headers);
  const isFormDataBody = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  // Let the browser add the multipart boundary for uploads. Sending
  // application/json here makes FastAPI reject the file body before parsing it.
  if (isFormDataBody) {
    headers.delete('Content-Type');
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let requestUrl = `${API_BASE}${endpoint}`;
  if (params) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        value.forEach((item) => {
          if (item !== undefined && item !== null) query.append(key, String(item));
        });
      } else {
        query.set(key, String(value));
      }
    });
    const qs = query.toString();
    if (qs) {
      requestUrl += (requestUrl.includes('?') ? '&' : '?') + qs;
    }
  }

  // Prevent a broken local API or network from leaving a page in a permanent
  // loading state. Callers can override the limit or pass 0 for long jobs.
  const effectiveTimeoutMs = timeoutMs === undefined ? DEFAULT_REQUEST_TIMEOUT_MS : timeoutMs;
  const response = await fetchWithReadRetry(requestUrl, { ...fetchOptions, headers }, effectiveTimeoutMs);

  if (!response.ok) {
    if (response.status === 401 && !_retried && endpoint !== '/auth/login' && endpoint !== '/auth/refresh') {
      const refreshed = await refreshAccessToken();
      if (refreshed) return request<T>(endpoint, { ...options, _retried: true });
    }
    // Do not redirect from /auth/refresh (normal anonymous startup) or
    // /auth/login (wrong password or 2FA OTP returns 401 and must stay on form).
    if (response.status === 401 && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      handleAuthExpired();
    }
    const errorData = await readWithTimeout(response.json(), effectiveTimeoutMs).catch(() => ({ detail: response.statusText }));
    throw createApiError(response, errorData);
  }

  return readWithTimeout(response.json(), effectiveTimeoutMs);
}

async function requestMutation<T extends { ok?: boolean; message?: string }>(
  endpoint: string,
  options: RequestOptions,
  fallbackMessage: string,
): Promise<T> {
  return requireSuccessfulMutation(await request<T>(endpoint, options), fallbackMessage);
}

async function requestFile(endpoint: string): Promise<{ blob: Blob; filename?: string }> {
  const token = getToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  let response = await fetchWithTimeout(`${API_BASE}${endpoint}`, { headers }, FILE_REQUEST_TIMEOUT_MS);

  if (response.status === 401 && await refreshAccessToken()) {
    const freshToken = getToken();
    response = await fetchWithTimeout(
      `${API_BASE}${endpoint}`,
      { headers: freshToken ? { Authorization: `Bearer ${freshToken}` } : {} },
      FILE_REQUEST_TIMEOUT_MS,
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      handleAuthExpired();
    }
    const errorData = await readWithTimeout(response.json(), FILE_REQUEST_TIMEOUT_MS).catch(() => ({ detail: response.statusText }));
    throw createApiError(response, errorData);
  }

  const disposition = response.headers.get('content-disposition') || '';
  const filename = getDownloadFilename(disposition);
  return { blob: await readWithTimeout(response.blob(), FILE_REQUEST_TIMEOUT_MS), filename };
}

async function uploadFile<T>(endpoint: string, file: File): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const formData = new FormData();
  formData.append('file', file);
  let response = await fetchWithTimeout(
    `${API_BASE}${endpoint}`,
    { method: 'POST', headers, body: formData },
    FILE_REQUEST_TIMEOUT_MS,
  );

  if (response.status === 401 && await refreshAccessToken()) {
    const freshToken = getToken();
    response = await fetchWithTimeout(
      `${API_BASE}${endpoint}`,
      {
        method: 'POST',
        headers: freshToken ? { Authorization: `Bearer ${freshToken}` } : {},
        body: formData,
      },
      FILE_REQUEST_TIMEOUT_MS,
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      handleAuthExpired();
    }
    const errorData = await readWithTimeout(response.json(), FILE_REQUEST_TIMEOUT_MS).catch(() => ({ detail: response.statusText }));
    throw createApiError(response, errorData);
  }

  return readWithTimeout(response.json(), FILE_REQUEST_TIMEOUT_MS);
}

export const api = {
  // Auth
  auth: {
    login: (body: { username: string; password: string; otp?: string }) =>
      request<{ access_token: string; token_type: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    refresh: () =>
      request<{ access_token: string; token_type: string }>('/auth/refresh', { method: 'POST' }),
    logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
    me: () => request<User>('/auth/me'),
    getMe: () => request<User>('/auth/me'),
    changePassword: (body: { current_password: string; new_password: string }) =>
      request<{ message: string }>('/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
    revokeSessions: (body: { current_password: string }) =>
      request<{ message: string }>('/auth/revoke-sessions', { method: 'POST', body: JSON.stringify(body) }),
    setupTwoFactor: () => request<{ secret: string; otpauth_url: string; message: string }>('/auth/2fa/setup', { method: 'POST' }),
    confirmTwoFactor: (body: { password: string; code: string }) => request<{ enabled: boolean; recovery_codes: string[]; message: string }>('/auth/2fa/confirm', { method: 'POST', body: JSON.stringify(body) }),
    disableTwoFactor: (body: { password: string; code: string }) => request<{ enabled: boolean; message: string }>('/auth/2fa/disable', { method: 'POST', body: JSON.stringify(body) }),
    regenerateRecoveryCodes: (body: { password: string; code: string }) => request<{ recovery_codes: string[]; message: string }>('/auth/2fa/recovery-codes', { method: 'POST', body: JSON.stringify(body) }),
    setupStatus: () => request<{ needs_setup: boolean }>('/auth/setup-status'),
    registerInitialAdmin: (body: Record<string, unknown>, bootstrapToken?: string) =>
      request<{ access_token?: string; user?: User; message?: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: bootstrapToken ? { 'X-EduManager-Bootstrap-Token': bootstrapToken } : undefined,
      }),
  },

  system: {
    health: () => request<{
      status: string;
      service: string;
      app_version?: string;
      api_contract_version?: string;
      schema_version?: string;
      capabilities?: string[];
    }>('/health'),
    diagnostics: () => request<Record<string, any>>('/system/diagnostics'),
    createBackup: () => request<{ success: boolean; filename: string; size_bytes: number; created_at: string }>('/system/backup', { method: 'POST' }),
  },

  // User accounts and role management (admin only on the backend)
  users: {
    list: (params: { skip?: number; limit?: number; search?: string; role?: string; is_active?: boolean } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 50) });
      if (params.search) q.append('search', params.search);
      if (params.role) q.append('role', params.role);
      if (params.is_active !== undefined) q.append('is_active', String(params.is_active));
      return request<PaginatedResponse<User>>(`/users/?${q}`);
    },
    get: (id: number) => request<User>(`/users/${id}`),
    create: (body: Record<string, unknown>) => request<User>('/users/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<User>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    resetPassword: (id: number, password: string) =>
      request<{ message: string }>(`/users/${id}/password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
    unlock: (id: number) => request<{ message: string }>(`/users/${id}/unlock`, { method: 'POST' }),
  },

  // Teachers
  teachers: {
    summary: () => request<TeacherSummary>('/teachers/summary'),
    list: (params: {
      skip?: number;
      limit?: number;
      search?: string;
      status?: string;
      statuses?: string[];
      teaching_mode?: string;
      teaching_modes?: string[];
      subject_ids?: number[];
      sort_by?: string;
      sort_order?: string;
      include_deleted?: boolean;
    } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 100) });
      if (params.search) q.append('search', params.search);
      if (params.statuses && params.statuses.length > 0) q.append('statuses', params.statuses.join(','));
      else if (params.status) q.append('status', params.status);
      if (params.teaching_modes && params.teaching_modes.length > 0) q.append('teaching_modes', params.teaching_modes.join(','));
      else if (params.teaching_mode) q.append('teaching_mode', params.teaching_mode);
      if (params.subject_ids && params.subject_ids.length > 0) q.append('subject_ids', params.subject_ids.join(','));
      if (params.sort_by) q.append('sort_by', params.sort_by);
      if (params.sort_order) q.append('sort_order', params.sort_order);
      if (params.include_deleted) q.append('include_deleted', 'true');
      return request<PaginatedResponse<Teacher>>(`/teachers/?${q}`);
    },
    get: (id: number) => request<Teacher>(`/teachers/${id}`),
    getProfile: (id: number) => request<TeacherProfile>(`/teachers/${id}/profile`),
    create: (body: Record<string, unknown>) => request<Teacher>('/teachers/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<Teacher>(`/teachers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: number) => requestMutation<MutationResponse & { future_scheduled_lessons?: number; warning?: string | null }>(`/teachers/${id}`, { method: 'DELETE' }, 'Không thể xóa giáo viên.'),
    bulkDelete: (ids: number[]) => requestMutation<MutationResponse>('/teachers/bulk-delete', { method: 'POST', body: JSON.stringify(ids) }, 'Không thể xóa các giáo viên đã chọn.'),
    bulkUpdateStatus: (ids: number[], status: string) =>
      requestMutation<MutationResponse & { count?: number; status?: string }>(
        '/teachers/bulk-status',
        { method: 'POST', body: JSON.stringify({ ids, status }) },
        'Không thể cập nhật trạng thái giáo viên.',
      ),
    getClasses: (id: number) => request<ClassItem[]>(`/teachers/${id}/classes`),
    getPayrollSummary: (params: { start_date: string; end_date: string; teacher_id?: number }) => {
      const q = new URLSearchParams({ start_date: params.start_date, end_date: params.end_date });
      if (params.teacher_id) q.append('teacher_id', String(params.teacher_id));
      return request<Record<string, any>>(`/teachers/payroll/summary?${q}`);
    },
    getPayrollDetail: (teacherId: number, params: { start_date: string; end_date: string }) => {
      const q = new URLSearchParams({ start_date: params.start_date, end_date: params.end_date });
      return request<{
        teacher_id: number;
        teacher_code?: string | null;
        teacher_name: string;
        teacher_phone?: string | null;
        start_date: string;
        end_date: string;
        session_count: number;
        total_minutes: number;
        total_pay: number;
        sessions: Array<{
          lesson_id: number;
          date: string;
          start_time: string;
          end_time: string;
          class_name: string;
          subject_name?: string | null;
          minutes: number;
          hourly_rate?: number | null;
          pay_amount: number;
        }>;
      }>(`/teachers/${teacherId}/payroll/detail?${q}`);
    },
  },

  // Classes
  classes: {
    summary: () => request<ClassSummary>('/classes/summary'),
    list: (params: {
      skip?: number;
      limit?: number;
      search?: string;
      status?: string;
      statuses?: string[];
      mode?: string;
      modes?: string[];
      teacher_ids?: number[];
      subject_ids?: number[];
      grades?: number[];
      capacity_state?: 'full' | 'available';
      sort_by?: string;
      sort_order?: string;
      include_deleted?: boolean;
    } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 100) });
      if (params.search) q.append('search', params.search);
      if (params.statuses && params.statuses.length > 0) q.append('statuses', params.statuses.join(','));
      else if (params.status) q.append('status', params.status);
      if (params.modes && params.modes.length > 0) q.append('modes', params.modes.join(','));
      else if (params.mode) q.append('mode', params.mode);
      if (params.teacher_ids && params.teacher_ids.length > 0) q.append('teacher_ids', params.teacher_ids.join(','));
      if (params.subject_ids && params.subject_ids.length > 0) q.append('subject_ids', params.subject_ids.join(','));
      if (params.grades && params.grades.length > 0) q.append('grades', params.grades.join(','));
      if (params.capacity_state) q.append('capacity_state', params.capacity_state);
      if (params.sort_by) q.append('sort_by', params.sort_by);
      if (params.sort_order) q.append('sort_order', params.sort_order);
      if (params.include_deleted) q.append('include_deleted', 'true');
      return request<PaginatedResponse<ClassItem>>(`/classes/?${q}`);
    },
    get: (id: number) => request<ClassItem>(`/classes/${id}`),
    create: (body: Record<string, unknown>) => request<ClassItem>('/classes/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<ClassItem>(`/classes/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    clone: (id: number, body: { name?: string; copy_students?: boolean } = {}) =>
      request<ClassItem>(`/classes/${id}/clone`, { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: number) => requestMutation<MutationResponse>(`/classes/${id}`, { method: 'DELETE' }, 'Không thể xóa lớp học.'),
    bulkDelete: (ids: number[]) => requestMutation<MutationResponse>('/classes/bulk-delete', { method: 'POST', body: JSON.stringify(ids) }, 'Không thể xóa các lớp học đã chọn.'),
    getStudents: (id: number, includeDeleted?: boolean) => {
      const q = new URLSearchParams();
      if (includeDeleted) q.append('include_deleted', 'true');
      return request<Student[]>(`/classes/${id}/students?${q}`);
    },
    getLessons: (id: number) => request<Lesson[]>(`/classes/${id}/lessons`),
    getAttendanceStats: (id: number) =>
      request<AttendanceStatsSummary>(`/classes/${id}/attendance-stats`).then(normalizeAttendanceStats),
    addStudent: (classId: number, studentId: number, forceOverCapacity = false) =>
      request<MutationResponse & { already_enrolled?: boolean; over_capacity_warning?: string | null }>(
        `/classes/${classId}/students/${studentId}`,
        { method: 'POST', body: JSON.stringify({ force_over_capacity: forceOverCapacity }) },
      ),
    removeStudent: (classId: number, studentId: number) => requestMutation<MutationResponse>(`/classes/${classId}/students/${studentId}`, { method: 'DELETE' }, 'Không thể xóa học sinh khỏi lớp.'),
  },

  // Students
  students: {
    summary: () => request<StudentSummary>('/students/summary'),
    list: (params: {
      skip?: number;
      limit?: number;
      search?: string;
      status?: string;
      statuses?: string[];
      grade?: number;
      grades?: number[];
      class_id?: number;
      class_ids?: number[];
      student_ids?: number[];
      unassigned_class?: boolean;
      enrolled_this_month?: boolean;
      sort_by?: string;
      sort_order?: string;
      include_deleted?: boolean;
    } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 100) });
      if (params.search) q.append('search', params.search);
      if (params.statuses && params.statuses.length > 0) q.append('statuses', params.statuses.join(','));
      else if (params.status) q.append('status', params.status);
      if (params.grades && params.grades.length > 0) q.append('grades', params.grades.join(','));
      else if (params.grade) q.append('grade', String(params.grade));
      if (params.class_ids && params.class_ids.length > 0) q.append('class_ids', params.class_ids.join(','));
      else if (params.class_id) q.append('class_id', String(params.class_id));
      if (params.student_ids && params.student_ids.length > 0) q.append('student_ids', params.student_ids.join(','));
      if (params.unassigned_class) q.append('unassigned_class', 'true');
      if (params.enrolled_this_month) q.append('enrolled_this_month', 'true');
      if (params.sort_by) q.append('sort_by', params.sort_by);
      if (params.sort_order) q.append('sort_order', params.sort_order);
      if (params.include_deleted) q.append('include_deleted', 'true');
      return request<PaginatedResponse<Student>>(`/students/?${q}`);
    },
    get: (id: number) => request<Student>(`/students/${id}`),
    getProfile: (id: number) =>
      request<StudentProfile>(`/students/${id}/profile`).then((profile) => ({
        ...profile,
        attendance_stats: normalizeAttendanceStats(profile.attendance_stats),
      })),
    getInvoices: (id: number) => request<TuitionInvoice[]>(`/students/${id}/invoices`),
    create: (body: Record<string, unknown>) => request<Student>('/students/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<Student>(`/students/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: number) => requestMutation<MutationResponse>(`/students/${id}`, { method: 'DELETE' }, 'Không thể xóa học sinh.'),
    bulkDelete: (ids: number[]) => requestMutation<MutationResponse>('/students/bulk-delete', { method: 'POST', body: JSON.stringify(ids) }, 'Không thể xóa các học sinh đã chọn.'),
    bulkUpdateStatus: (ids: number[], status: string) =>
      requestMutation<MutationResponse & { count?: number; status?: string }>(
        '/students/bulk-status',
        { method: 'POST', body: JSON.stringify({ ids, status }) },
        'Không thể cập nhật trạng thái học sinh.',
      ),
    transfer: (id: number, body: { from_class_id: number; to_class_id: number; force_over_capacity?: boolean; note?: string }) =>
      request<StudentTransferResult>(`/students/${id}/transfer`, { method: 'POST', body: JSON.stringify(body) }),
    bulkEnroll: (body: { student_ids: number[]; class_id: number; force_over_capacity?: boolean }) =>
      request<StudentBulkEnrollResult>('/students/bulk-enroll', { method: 'POST', body: JSON.stringify(body) }),
    bulkPromote: (body: { student_ids: number[]; grade12_action: 'keep' | 'graduate_inactive' }) =>
      request<StudentBulkPromoteResult>('/students/bulk-promote', { method: 'POST', body: JSON.stringify(body) }),
    getClasses: (id: number) => request<ClassItem[]>(`/students/${id}/classes`),
  },

  // Subjects
  subjects: {
    summary: () => request<SubjectSummary>('/subjects/summary'),
    list: (params: {
      skip?: number;
      limit?: number;
      search?: string;
      status?: string;
      statuses?: string[];
      unassigned_only?: boolean;
      sort_by?: string;
      sort_order?: string;
      include_deleted?: boolean;
    } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 100) });
      if (params.search) q.append('search', params.search);
      if (params.statuses && params.statuses.length > 0) q.append('statuses', params.statuses.join(','));
      else if (params.status) q.append('status', params.status);
      if (params.unassigned_only) q.append('unassigned_only', 'true');
      if (params.sort_by) q.append('sort_by', params.sort_by);
      if (params.sort_order) q.append('sort_order', params.sort_order);
      if (params.include_deleted) q.append('include_deleted', 'true');
      return request<PaginatedResponse<Subject>>(`/subjects/?${q}`);
    },
    get: (id: number) => request<Subject>(`/subjects/${id}`),
    create: (body: Record<string, unknown>) => request<Subject>('/subjects/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<Subject>(`/subjects/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: number) => requestMutation<MutationResponse>(`/subjects/${id}`, { method: 'DELETE' }, 'Không thể xóa môn học.'),
    bulkDelete: (ids: number[]) => requestMutation<MutationResponse>('/subjects/bulk-delete', { method: 'POST', body: JSON.stringify(ids) }, 'Không thể xóa các môn học đã chọn.'),
  },

  // Lessons
  lessons: {
    list: (params: { date?: string; start_date?: string; end_date?: string; class_id?: number; teacher_id?: number; skip?: number; limit?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.date) q.append('date', params.date);
      if (params.start_date) q.append('start_date', params.start_date);
      if (params.end_date) q.append('end_date', params.end_date);
      if (params.class_id) q.append('class_id', String(params.class_id));
      if (params.teacher_id) q.append('teacher_id', String(params.teacher_id));
      if (params.skip !== undefined) q.append('skip', String(params.skip));
      if (params.limit !== undefined) q.append('limit', String(params.limit));
      return request<Lesson[]>(`/lessons/?${q}`);
    },
    get: (id: number) => request<Lesson>(`/lessons/${id}`),
    getStudents: (id: number) => request<Student[]>(`/lessons/${id}/students`),
    create: (body: Record<string, unknown>) => request<Lesson>('/lessons/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Record<string, unknown>) => request<Lesson>(`/lessons/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    updateHomework: (id: number, body: { homework_assigned: boolean; homework_notes?: string | null }) =>
      request<Lesson>(`/lessons/${id}/homework`, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: (id: number, params: { delete_scope?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.delete_scope) q.append('delete_scope', params.delete_scope);
      return requestMutation<MutationResponse>(`/lessons/${id}?${q}`, { method: 'DELETE' }, 'Không thể xóa buổi học.');
    },
    bulkDelete: (ids: number[]) => requestMutation<MutationResponse>('/lessons/bulk-delete', { method: 'POST', body: JSON.stringify(ids) }, 'Không thể xóa các buổi học đã chọn.'),
    bulkUpdate: (data: { lesson_ids: number[]; changes: Record<string, unknown> }) => request<Record<string, any>>('/lessons/bulk', { method: 'PATCH', body: JSON.stringify(data) }),
    createRecurring: (body: Record<string, unknown>) => request<Lesson[] | Record<string, any>>('/lessons/recurring', { method: 'POST', body: JSON.stringify(body) }),
    previewRecurring: (body: Record<string, unknown>) => request<{ dates?: string[]; conflicts?: unknown[]; [key: string]: any }>('/lessons/preview-recurring', { method: 'POST', body: JSON.stringify(body) }),
    previewScope: (id: number, body: Record<string, unknown>) => request<any>(`/lessons/${id}/preview-scope`, { method: 'POST', body: JSON.stringify(body) }),
    checkConflicts: (params: { date?: string; start_time?: string; end_time?: string; teacher_id?: number; class_id?: number; location?: string; student_ids?: number[]; exclude_id?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.date) q.append('date', params.date);
      if (params.start_time) q.append('start_time', params.start_time);
      if (params.end_time) q.append('end_time', params.end_time);
      if (params.teacher_id) q.append('teacher_id', String(params.teacher_id));
      if (params.class_id) q.append('class_id', String(params.class_id));
      if (params.location) q.append('location', params.location);
      for (const studentId of params.student_ids || []) q.append('student_ids', String(studentId));
      if (params.exclude_id) q.append('exclude_id', String(params.exclude_id));
      return request<{ conflicts: any[]; total: number; criteria: Record<string, unknown> }>(`/lessons/conflicts?${q}`);
    },
    syncStudentsFromClass: (id: number) => request<Student[]>(`/lessons/${id}/sync-students-from-class`, { method: 'POST' }),
    swap: (body: { lesson_a_id: number; lesson_b_id: number; scope?: 'single' | 'following' | 'all' }) =>
      request<{ swapped_count: number; scope: string; lesson_a: Lesson; lesson_b: Lesson }>('/lessons/swap', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    cancelDay: (body: { date: string; reason?: string }) =>
      request<{
        date: string;
        cancelled_count: number;
        skipped_protected_count: number;
        undo_snapshots: Array<{ lesson_id: number; previous_status: string; previous_notes?: string | null }>;
      }>('/lessons/cancel-day', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    undoCancelDay: (body: {
      snapshots: Array<{ lesson_id: number; previous_status: string; previous_notes?: string | null }>;
    }) =>
      request<{ ok: boolean; restored_count: number }>('/lessons/cancel-day/undo', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    previewCopyWeek: (body: {
      source_week_start: string;
      target_week_start: string;
      teacher_id?: number;
      class_id?: number;
      skip_conflicts?: boolean;
    }) =>
      request<{
        source_count: number;
        will_create_count: number;
        conflict_count: number;
        items: Array<{
          source_lesson_id: number;
          source_date: string;
          target_date: string;
          start_time: string;
          end_time: string;
          class_id: number;
          class_name: string;
          teacher_id?: number | null;
          teacher_name: string;
          location?: string | null;
          mode: string;
          has_conflict: boolean;
          conflict_message?: string | null;
        }>;
      }>('/lessons/copy-week/preview', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    copyWeek: (body: {
      source_week_start: string;
      target_week_start: string;
      teacher_id?: number;
      class_id?: number;
      skip_conflicts?: boolean;
    }) =>
      request<{ created_count: number; skipped_conflict_count: number; created_ids: number[] }>('/lessons/copy-week', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  },

  // Attendance
  attendance: {
    getByLesson: (lessonId: number) => request<AttendanceRecord[]>(`/attendance/lesson/${lessonId}`),
    getLockStatus: (lessonId: number) =>
      request<{
        lesson_id: number;
        period: string;
        has_paid_invoices: boolean;
        paid_invoice_count: number;
        can_edit: boolean;
        warning_message: string | null;
      }>(`/attendance/lesson/${lessonId}/lock-status`),
    saveBulk: (body: { lesson_id: number; records: Array<{ student_id: number; status: string; notes?: string }> }) =>
      request<AttendanceRecord[]>('/attendance/bulk', { method: 'POST', body: JSON.stringify(body) }),
    bulkDay: (body: { date: string; action: 'mark_present' | 'assign_homework' }) =>
      request<{
        action: 'mark_present' | 'assign_homework';
        date: string;
        updated_lessons_count: number;
        updated_students_count: number;
        skipped_lessons_count: number;
        undo_snapshots: Array<Record<string, any>>;
      }>('/attendance/bulk-day', { method: 'POST', body: JSON.stringify(body) }),
    undoBulkDay: (body: { action: 'mark_present' | 'assign_homework'; snapshots: Array<Record<string, any>> }) =>
      request<{ ok: boolean; restored_lessons_count: number }>('/attendance/bulk-day/undo', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    getBacklog: () =>
      request<{
        total_lessons: number;
        total_days: number;
        oldest_date: string | null;
        newest_date: string | null;
        dates: Array<{ date: string; lesson_count: number }>;
      }>('/attendance/backlog'),
    bulkBacklog: (body: { date_from?: string; date_to?: string; action?: 'mark_present' } = {}) =>
      request<{
        action: 'mark_present';
        updated_lessons_count: number;
        updated_students_count: number;
        skipped_lessons_count: number;
        date_from: string;
        date_to: string;
        undo_snapshots: Array<Record<string, any>>;
      }>('/attendance/bulk-backlog', { method: 'POST', body: JSON.stringify({ action: 'mark_present', ...body }) }),
    getStats: (studentId?: number, classId?: number) => {
      const q = new URLSearchParams();
      if (studentId) q.append('student_id', String(studentId));
      if (classId) q.append('class_id', String(classId));
      return request<Record<string, any>>(`/attendance/stats?${q}`).then(normalizeAttendanceStats);
    },
  },

  // Tuition
  tuition: {
    syncPeriod: (params: { period: string; class_id?: number }) => {
      const q = new URLSearchParams({ period: params.period });
      if (params.class_id) q.append('class_id', String(params.class_id));
      return request<{ ok: boolean; period: string; class_id?: number | null; updated: boolean }>(
        `/tuition/periods/sync?${q}`,
        { method: 'POST' },
      );
    },
    listInvoices: (params: { period?: string; class_id?: number; status?: string; student_id?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.period) q.append('period', params.period);
      if (params.class_id) q.append('class_id', String(params.class_id));
      if (params.status) q.append('status', params.status);
      if (params.student_id) q.append('student_id', String(params.student_id));
      return request<TuitionInvoice[]>(`/tuition/invoices?${q}`);
    },
    getStudentsSummary: (params: { period?: string; class_id?: number; search?: string; status?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.period) q.append('period', params.period);
      if (params.class_id) q.append('class_id', String(params.class_id));
      if (params.search) q.append('search', params.search);
      if (params.status) q.append('status', params.status);
      return request<any[]>(`/tuition/students/summary?${q}`);
    },
    previewBulkInvoices: (body: { period: string; class_id?: number; base_amount?: number; due_date?: string; cutoff_day?: number }) =>
      request<Record<string, any>>('/tuition/invoices/preview-bulk', { method: 'POST', body: JSON.stringify(body) }),
    createInvoice: (body: Record<string, unknown>) => request<TuitionInvoice>('/tuition/invoices', { method: 'POST', body: JSON.stringify(body) }),
    updateInvoice: (id: number, body: { base_amount?: number; discount?: number; surcharge?: number; due_date?: string | null; notes?: string | null }) =>
      request<TuitionInvoice>(`/tuition/invoices/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    bulkCreateInvoices: (body: { class_id?: number; period: string; base_amount?: number; amount?: number; due_date?: string; notes?: string; cutoff_day?: number }) =>
      request<{ message: string; count: number; created_count?: number; already_exists?: number; skipped_count?: number; skipped_classes?: string[]; total_created_amount?: number }>('/tuition/invoices/bulk-create', { method: 'POST', body: JSON.stringify(body) }),
    deleteInvoice: (id: number) => requestMutation<MutationResponse>(`/tuition/invoices/${id}`, { method: 'DELETE' }, 'Không thể xóa hóa đơn học phí.'),
    listPayments: (invoiceId?: number, studentId?: number, params?: { skip?: number; limit?: number }) => {
      const q = new URLSearchParams();
      if (invoiceId) q.append('invoice_id', String(invoiceId));
      if (studentId) q.append('student_id', String(studentId));
      if (params?.skip !== undefined) q.append('skip', String(params.skip));
      if (params?.limit !== undefined) q.append('limit', String(params.limit));
      return request<TuitionPayment[]>(`/tuition/payments?${q}`);
    },
    deletePayment: (id: number) => requestMutation<MutationResponse>(`/tuition/payments/${id}`, { method: 'DELETE' }, 'Không thể hủy giao dịch thanh toán.'),
    recordPayment: (body: Record<string, unknown>) => request<TuitionPayment>('/tuition/payments', { method: 'POST', body: JSON.stringify(body) }),
    recordConsolidatedPayment: (body: { student_id: number; amount: number; method: string; content?: string; notes?: string; invoice_id?: number; period?: string }) =>
      request<Record<string, any>>('/tuition/payments/consolidated', { method: 'POST', body: JSON.stringify(body) }),
    recordBulkPayments: (body: { student_ids: number[]; period: string; method: string; content?: string; notes?: string }) =>
      request<{
        period: string;
        paid_students_count: number;
        payments_count: number;
        total_amount: number;
        skipped_count: number;
        skipped: Array<{ student_id: number; student_name?: string; reason: string }>;
        details: Array<Record<string, any>>;
      }>('/tuition/payments/bulk', { method: 'POST', body: JSON.stringify(body) }),
    recordBulkInvoicePayments: (body: { invoice_ids: number[]; method: string; content?: string; notes?: string }) =>
      request<{
        paid_invoices_count: number;
        payments_count: number;
        total_amount: number;
        skipped_count: number;
        skipped: Array<{ invoice_id: number; reason: string }>;
      }>('/tuition/payments/bulk-invoices', { method: 'POST', body: JSON.stringify(body) }),
    voidBulkPayments: (body: { student_ids: number[]; period: string; reason?: string }) =>
      request<{
        period: string;
        voided_students_count: number;
        voided_payments_count: number;
        total_amount: number;
        skipped_count: number;
        skipped: Array<{ student_id: number; student_name?: string; reason: string }>;
        details: Array<Record<string, any>>;
      }>('/tuition/payments/bulk-void', { method: 'POST', body: JSON.stringify(body) }),
    getPaymentReceipt: (id: number) => request<Record<string, any>>(`/tuition/payments/${id}/receipt`),
    downloadPaymentReceipt: (id: number) => requestFile(`/tuition/payments/${id}/receipt/html`),
    getPaymentReconciliation: (params: { status?: string; provider?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.status) q.append('status', params.status);
      if (params.provider) q.append('provider', params.provider);
      return request<Record<string, any>>(`/tuition/payments/reconciliation?${q}`);
    },
    reconcilePayment: (body: { payment_id: number; external_reference: string; provider?: string; confirmed_amount?: number }) =>
      request<Record<string, any>>('/tuition/payments/reconcile', { method: 'POST', body: JSON.stringify(body) }),
    createPaymentIntent: (body: { invoice_id: number; amount: number; provider?: string; expires_in_minutes?: number }) =>
      request<Record<string, any>>('/tuition/payment-intents', { method: 'POST', body: JSON.stringify(body) }),
    getPaymentIntent: (token: string) => request<Record<string, any>>(`/tuition/payment-intents/${encodeURIComponent(token)}`),
    markPaymentIntentPaid: (token: string, body: { external_reference: string; confirmed_amount?: number }) =>
      request<Record<string, any>>(`/tuition/payment-intents/${encodeURIComponent(token)}/mark-paid`, { method: 'POST', body: JSON.stringify(body) }),
    listReminders: (params: { status?: string; channel?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.status) q.append('status', params.status);
      if (params.channel) q.append('channel', params.channel);
      return request<any[]>(`/tuition/reminders?${q}`);
    },
    previewReminders: (asOf?: string) => request<Record<string, any>>(`/tuition/reminders/preview${asOf ? `?as_of=${encodeURIComponent(asOf)}` : ''}`, { method: 'POST' }),
    generateReminders: (params: { as_of?: string; channels?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.as_of) q.append('as_of', params.as_of);
      if (params.channels) q.append('channels', params.channels);
      return request<Record<string, any>>(`/tuition/reminders/generate?${q}`, { method: 'POST' });
    },
    getZaloStatus: () => request<{ enabled: boolean; configured: boolean; has_credentials: boolean; has_template: boolean; message: string }>('/tuition/zalo/status'),
    sendReminder: (id: number, body: { dry_run?: boolean } = {}) =>
      request<Record<string, any>>(`/tuition/reminders/${id}/send`, { method: 'POST', body: JSON.stringify(body) }),
    listMessageTemplates: () => request<any[]>('/tuition/message-templates'),
    createMessageTemplate: (body: { name: string; category?: string; content: string; is_default?: boolean }) =>
      request<Record<string, any>>('/tuition/message-templates', { method: 'POST', body: JSON.stringify(body) }),
    updateMessageTemplate: (id: number, body: { name?: string; category?: string; content?: string; is_default?: boolean; is_active?: boolean }) =>
      request<Record<string, any>>(`/tuition/message-templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    deleteMessageTemplate: (id: number) => requestMutation<MutationResponse>(`/tuition/message-templates/${id}`, { method: 'DELETE' }, 'Không thể xóa mẫu tin học phí.'),
    restoreDefaultMessageTemplates: () => request<Record<string, any>>('/tuition/message-templates/restore-defaults', { method: 'POST' }),
    listNoticeHistory: (params: { period?: string; student_id?: number; status?: string; limit?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.period) q.append('period', params.period);
      if (params.student_id) q.append('student_id', String(params.student_id));
      if (params.status) q.append('status', params.status);
      if (params.limit) q.append('limit', String(params.limit));
      return request<any[]>(`/tuition/notices/history?${q}`);
    },
    createNoticeHistory: (body: { student_id: number; period: string; template_id?: number; content: string; status?: string; note?: string }) =>
      request<Record<string, any>>('/tuition/notices/history', { method: 'POST', body: JSON.stringify(body) }),
    createNoticeHistoryBulk: (items: Array<{ student_id: number; period: string; template_id?: number; content: string; status?: string; note?: string }>) =>
      request<Record<string, any>>('/tuition/notices/history/bulk', { method: 'POST', body: JSON.stringify({ items }) }),
    updateNoticeHistory: (id: number, body: { content?: string; status?: string; note?: string }) =>
      request<Record<string, any>>(`/tuition/notices/history/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    getDebts: (params: { skip?: number; limit?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.skip !== undefined) q.append('skip', String(params.skip));
      if (params.limit !== undefined) q.append('limit', String(params.limit));
      const qs = q.toString();
      return request<TuitionInvoice[]>(`/tuition/debts${qs ? `?${qs}` : ''}`);
    },
    previewPeriodData: (body: { period: string }) =>
      request<Record<string, any>>('/tuition/period-data/preview', { method: 'POST', body: JSON.stringify(body) }),
    archivePeriodData: (body: {
      period: string;
      include_tuition: boolean;
      include_attendance: boolean;
      confirm: boolean;
      confirmation: string;
    }) => request<Record<string, any>>('/tuition/period-data/archive', { method: 'POST', body: JSON.stringify(body) }),
    restorePeriodData: (body: {
      period: string;
      include_tuition: boolean;
      include_attendance: boolean;
      confirm: boolean;
    }) => request<Record<string, any>>('/tuition/period-data/restore', { method: 'POST', body: JSON.stringify(body) }),
  },

  // Dashboard
  dashboard: {
    getStats: () => request<Record<string, any>>('/dashboard/stats'),
    getTodaySessions: () => request<any[]>('/dashboard/today-sessions'),
    getTeacherOverview: () => request<any>('/dashboard/teacher-overview'),
    getParentOverview: () => request<any>('/dashboard/parent-overview'),
    getAlerts: () => request<Record<string, any>>('/dashboard/alerts'),
    getNotifications: () => request<{ data: Array<{ id: string; kind: string; severity: string; title: string; message: string; href: string }>; unread_count: number }>('/dashboard/notifications', { timeoutMs: 10_000 }),
    getReminders: () => request<{ total_needing_attention: number; pending_attendance_count: number; pending_homework_count: number; completed_count: number; lessons: any[] }>('/dashboard/reminders'),
  },

  // Global Search
  search: {
    query: (q: string) => request<Record<string, any>>(`/search/?q=${encodeURIComponent(q)}`),
  },

  // Trash
  trash: {
    list: () => request<Record<string, any>>('/trash/'),
    restore: (module: string, id: number) => request<MutationResponse>(`/trash/restore/${module}/${id}`, { method: 'POST' }),
    permanentDelete: (module: string, id: number) => request<MutationResponse>(`/trash/permanent/${module}/${id}`, { method: 'DELETE' }),
    bulkPermanentDelete: (module: string, ids: number[]) => request<TrashMutationResponse>(`/trash/permanent-bulk/${module}`, { method: 'POST', body: JSON.stringify(ids) }),
    permanentAll: (module: string) => request<TrashMutationResponse>(`/trash/permanent-all/${module}`, { method: 'POST' }),
    forceDeletePreview: (module: string, ids: number[]) => request<Record<string, any>>(`/trash/force-delete/preview/${module}`, { method: 'POST', body: JSON.stringify(ids) }),
    forceDeleteExecute: (module: string, ids: number[]) => request<Record<string, any>>(`/trash/force-delete/execute/${module}`, { method: 'POST', body: JSON.stringify(ids) }),
    cleanupPreview: () => request<Record<string, any>>('/trash/cleanup/preview', { method: 'POST' }),
    cleanupExecute: () => request<Record<string, any>>('/trash/cleanup/execute', { method: 'POST' }),
  },

  // Saved Views
  views: {
    list: (module: string) => request<SavedViewConfig[]>(`/views/${module}`),
    save: (body: SavedViewConfig) => request<SavedViewConfig>('/views/', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: number, body: Partial<SavedViewConfig>) => request<SavedViewConfig>(`/views/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: number) => requestMutation<MutationResponse>(`/views/${id}`, { method: 'DELETE' }, 'Không thể xóa chế độ xem.'),
  },

  // Import
  import: {
    parseFile: (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return request<Record<string, any>>('/import/parse-file', {
        method: 'POST',
        body: formData,
      });
    },
    importModule: (module: string, rows: Record<string, unknown>[]) =>
      request<Record<string, any>>(`/import/${module}`, {
        method: 'POST',
        body: JSON.stringify({ rows }),
      }),
  },

  // Full business-data backup. Authentication secrets and OAuth tokens are excluded by the backend.
  dataTransfer: {
    export: () => requestFile('/data-transfer/export'),
    preview: (file: File) => uploadFile<{
      format: string;
      version: number;
      exported_at?: string;
      total_rows: number;
      tables: Record<string, number>;
      table_details?: Record<string, { rows: number; existing: number; new: number; updated: number }>;
      would_create?: number;
      would_update?: number;
      excluded_tables: string[];
    }>('/data-transfer/preview', file),
    import: (file: File) => uploadFile<{ total_rows: number; created: Record<string, number>; updated: Record<string, number>; message?: string }>('/data-transfer/import', file),
    listBackups: () => request<{ data: Array<{ filename: string; size_bytes: number; modified_at: string; valid: boolean; integrity: string }> }>('/data-transfer/backups'),
    verifyBackup: (filename: string) => request<Record<string, any>>(`/data-transfer/backups/${encodeURIComponent(filename)}/verify`, { method: 'POST' }),
    restoreCheck: (filename: string) => request<{ filename: string; valid: boolean; ready: boolean; integrity: string; tables: string[]; table_count?: number }>(`/data-transfer/backups/${encodeURIComponent(filename)}/restore-check`, { method: 'POST' }),
    restoreBackup: (filename: string) => request<Record<string, any>>(`/data-transfer/backups/${encodeURIComponent(filename)}/restore`, { method: 'POST' }),
  },

  // Outlook
  outlook: {
    getStatus: () => request<Record<string, any>>('/outlook/status'),
    initiateConnect: (clientMode?: 'web' | 'desktop') => {
      const q = clientMode ? `?client_mode=${encodeURIComponent(clientMode)}` : '';
      return request<{ authorization_url: string; state: string }>(`/outlook/connect/initiate${q}`);
    },
    disconnect: () => request<MutationResponse>('/outlook/connect/disconnect', { method: 'POST' }),
    listCalendars: () => request<{ calendars: Array<{ id: string; name: string; is_default: boolean }> }>('/outlook/calendars'),
    selectCalendar: (calendarId: string, calendarName: string) => {
      const q = new URLSearchParams({ calendar_id: calendarId, calendar_name: calendarName });
      return request<MutationResponse>(`/outlook/calendar/select?${q}`, { method: 'POST' });
    },
    sync: (params: { start_date?: string; end_date?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.start_date) q.append('start_date', params.start_date);
      if (params.end_date) q.append('end_date', params.end_date);
      return request<Record<string, any>>(`/outlook/sync?${q}`, { method: 'POST' });
    },
    retryFailed: () => request<MutationResponse>('/outlook/retry-failed', { method: 'POST' }),
  },

  // Reports
  reports: {
    listStudents: (params: { skip?: number; limit?: number } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 1000) });
      return request<PaginatedResponse<Student>>(`/reports/students?${q}`);
    },
    getStudentProgress: (params: { student_id: number; start_date: string; end_date: string }) => {
      const q = new URLSearchParams({
        student_id: String(params.student_id),
        start_date: params.start_date,
        end_date: params.end_date,
      });
      return request<StudentProgressReportResponse>(`/reports/student-progress?${q}`);
    },
    getFinanceSummary: (params: { start_date: string; end_date: string }) => {
      const q = new URLSearchParams(params);
      return request<Record<string, any>>(`/reports/finance-summary?${q}`);
    },
    getTeacherPerformance: (params: { start_date: string; end_date: string }) => {
      const q = new URLSearchParams(params);
      return request<Record<string, any>>(`/reports/teacher-performance?${q}`);
    },
    getManagementOverview: (params: { start_date: string; end_date: string }) => {
      const q = new URLSearchParams(params);
      return request<Record<string, any>>(`/reports/management-overview?${q}`);
    },
    getWeeklyCenterReport: (params: { start_date: string; end_date: string }) => {
      const q = new URLSearchParams(params);
      return request<Record<string, any>>(`/reports/weekly/center?${q}`);
    },
    getWeeklyStudentReport: (params: { student_id: number; start_date: string; end_date: string }) => {
      const q = new URLSearchParams({
        student_id: String(params.student_id),
        start_date: params.start_date,
        end_date: params.end_date,
      });
      return request<any>(`/reports/weekly/student?${q}`);
    },
  },
  audit: {
    list: (params: { skip?: number; limit?: number; action?: string; entity_type?: string; user_id?: number; start_date?: string; end_date?: string } = {}) => {
      const q = new URLSearchParams({ skip: String(params.skip || 0), limit: String(params.limit || 20) });
      if (params.action) q.append('action', params.action);
      if (params.entity_type) q.append('entity_type', params.entity_type);
      if (params.user_id) q.append('user_id', String(params.user_id));
      if (params.start_date) q.append('start_date', params.start_date);
      if (params.end_date) q.append('end_date', params.end_date);
      return request<{ data: any[]; pagination: PaginationMeta }>(`/audit-logs?${q}`);
    }
  },
  settings: {
    getOrganization: () => request<OrganizationSettings>('/settings/organization'),
    updateOrganization: (data: Partial<OrganizationSettings>) =>
      request<OrganizationSettings>('/settings/organization', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },
};

export const previewBulkArchive = async (class_ids: number[]) => {
  return request<{ selected_classes: number; affected_memberships: number; affected_future_lessons: number }>('/classes/bulk-archive/preview', {
    method: 'POST',
    body: JSON.stringify({ class_ids })
  });
};

export const bulkArchiveClasses = async (class_ids: number[]) => {
  return request<Record<string, any>>('/classes/bulk-archive', {
    method: 'POST',
    body: JSON.stringify({ class_ids })
  });
};
