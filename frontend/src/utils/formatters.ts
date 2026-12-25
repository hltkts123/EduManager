/**
 * Formats class name for consistent display across EduManager v2.0:
 * 1. Removes leading '[LHxxx]' code prefix (if present).
 * 2. Removes leading 'Lớp ' / 'lớp ' prefix (if present).
 *
 * Examples:
 * - 'Lớp Toán 8A' -> 'Toán 8A'
 * - '[LH173] Lớp Toán 8A' -> 'Toán 8A'
 * - '[LH001] Toán 9A' -> 'Toán 9A'
 * - 'Toán 8A' -> 'Toán 8A'
 */
export function formatClassName(name?: string | null): string {
  if (!name) return '';
  let clean = name.trim();
  clean = clean.replace(/^\[[a-zA-Z0-9_-]+\]\s*/i, '');
  clean = clean.replace(/^lớp\s+/i, '');
  return clean.trim();
}

export function formatCurrency(amount?: number | null): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(amount || 0));
}

export { formatDate, formatDateTime, parseDateToISO, formatWeekday, formatWeekdayShort, toLocalDateString } from './dateUtils';
