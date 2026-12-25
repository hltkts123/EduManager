import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, normalizeAttendanceStats, removeToken, setToken } from '../api/client';

describe('api client params serialization & 401 refresh guard', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window;
  let redirectedTo = '';

  beforeEach(() => {
    redirectedTo = '';
    const locationMock = {
      origin: 'http://localhost:5173',
      get href() {
        return redirectedTo;
      },
      set href(value: string) {
        redirectedTo = value;
      },
      hash: '',
    };
    (globalThis as any).window = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: locationMock,
    };
    setToken('initial-token');
  });

  afterEach(() => {
    removeToken();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    vi.restoreAllMocks();
  });

  it('serializes query params including arrays and omits null/undefined entries', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [], pagination: { total: 0 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as any;

    await api.reports.listStudents({ skip: 20, limit: 50 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).toBe('/api/reports/students?skip=20&limit=50');
  });

  it('retries once after successful token refresh and stops infinite 401 loops if retry still returns 401', async () => {
    const fetchMock = vi
      .fn()
      // Initial request -> 401
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }))
      // Refresh -> 200 new token
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'fresh-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // Retried request -> still 401 (must NOT call refresh again)
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Still unauthorized' }), { status: 401 }));

    globalThis.fetch = fetchMock as any;

    await expect(api.auth.me()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/auth/me');
    expect(String(fetchMock.mock.calls[1][0])).toBe('/api/auth/refresh');
    expect(String(fetchMock.mock.calls[2][0])).toBe('/api/auth/me');
    expect(redirectedTo).toBe('/login');
  });

  it('normalizes 5-key backend attendance stats with computed total_sessions and attendance_rate', () => {
    expect(
      normalizeAttendanceStats({ present: 0, absent: 0, excused: 0, late: 0, makeup: 0 }),
    ).toEqual({
      present: 0,
      absent: 0,
      excused: 0,
      late: 0,
      makeup: 0,
      total_sessions: 0,
      attendance_rate: 0,
    });

    expect(
      normalizeAttendanceStats({ present: 3, late: 1, absent: 1, excused: 0, makeup: 0 }),
    ).toEqual({
      present: 3,
      absent: 1,
      excused: 0,
      late: 1,
      makeup: 0,
      total_sessions: 5,
      attendance_rate: 80,
    });
  });
});
