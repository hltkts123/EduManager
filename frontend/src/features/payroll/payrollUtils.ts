import { toLocalDateString } from '../../utils/dateUtils';

export interface MonthBounds {
  startDate: string;
  endDate: string;
  period: string;
}

/**
 * Compute exact local YYYY-MM-DD start and end dates for the month containing `referenceDate`.
 * Uses `new Date(year, month + 1, 0)` directly to avoid day 29-31 rollover bugs
 * (e.g., calling `setMonth(month + 1)` on Jan 31 skips February into March).
 */
export const getMonthBounds = (referenceDate: Date = new Date()): MonthBounds => {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0);
  const period = `${year}-${String(month + 1).padStart(2, '0')}`;
  return {
    startDate: toLocalDateString(start),
    endDate: toLocalDateString(end),
    period,
  };
};

/**
 * Compute YYYY-MM-DD start and end dates for a `YYYY-MM` period string.
 * Optionally clamps `endDate` to `maxDate` (YYYY-MM-DD) when `maxDate` falls earlier.
 */
export const getPeriodBounds = (period: string, maxDate?: string): MonthBounds | null => {
  const match = period.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return null;
  const startDate = `${period}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const rawEndDate = `${period}-${String(lastDay).padStart(2, '0')}`;
  const endDate = maxDate && rawEndDate > maxDate ? maxDate : rawEndDate;
  return {
    startDate,
    endDate: endDate < startDate ? startDate : endDate,
    period,
  };
};
