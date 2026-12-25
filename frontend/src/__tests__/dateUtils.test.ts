import { describe, expect, it } from 'vitest';
import {
  formatDate,
  getLocalTodayString,
  getWeekdayFromDate,
  parseLocalDate,
  toLocalDateString,
} from '../utils/dateUtils';

describe('dateUtils local calendar helpers (UTC+7 safe)', () => {
  it('formats local dates without shifting day across UTC boundary', () => {
    const localLateNight = new Date(2026, 9, 15, 0, 15, 0);
    expect(toLocalDateString(localLateNight)).toBe('2026-10-15');
    expect(toLocalDateString(null)).toBe('');
    expect(getLocalTodayString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('parses YYYY-MM-DD, DD/MM/YYYY, and ISO timestamps safely', () => {
    const parsedIso = parseLocalDate('2026-10-03');
    expect(parsedIso?.getFullYear()).toBe(2026);
    expect(parsedIso?.getMonth()).toBe(9);
    expect(parsedIso?.getDate()).toBe(3);

    const parsedVn = parseLocalDate('03/10/2026');
    expect(parsedVn?.getFullYear()).toBe(2026);
    expect(parsedVn?.getMonth()).toBe(9);
    expect(parsedVn?.getDate()).toBe(3);

    expect(parseLocalDate('invalid-date')).toBeNull();
    expect(formatDate('2026-10-03')).toBe('03/10/2026');
    expect(getWeekdayFromDate('2026-10-03')).toBe(6);
  });
});
