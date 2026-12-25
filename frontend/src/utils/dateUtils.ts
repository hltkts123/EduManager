/**
 * Shared Date Formatting Utility for EduManager
 *
 * Requirements:
 * - Display & input standard: dd/mm/yyyy (e.g. 28/09/2026)
 * - Safe against timezone shift bugs (prevents UTC offset shifting days)
 * - Handles ISO strings (YYYY-MM-DD, YYYY-MM-DDTHH:mm:ss), Date objects, timestamps
 * - Returns clean empty string or fallback for invalid dates
 */

/**
 * Formats date into dd/mm/yyyy string (e.g. 28/09/2026).
 * Avoids timezone drift by parsing YYYY-MM-DD substrings directly.
 */
export function formatDate(dateInput?: string | Date | null): string {
  if (!dateInput) return '';

  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (!trimmed) return '';

    // Direct match for YYYY-MM-DD or YYYY/MM/DD prefix (common ISO from API)
    const ymdMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (ymdMatch) {
      const year = ymdMatch[1];
      const month = ymdMatch[2].padStart(2, '0');
      const day = ymdMatch[3].padStart(2, '0');
      return `${day}/${month}/${year}`;
    }

    // Direct match for DD/MM/YYYY or DD-MM-YYYY already formatted
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmyMatch) {
      const day = dmyMatch[1].padStart(2, '0');
      const month = dmyMatch[2].padStart(2, '0');
      const year = dmyMatch[3];
      return `${day}/${month}/${year}`;
    }

    // Fallback parsing as Date object
    const d = new Date(trimmed);
    if (isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }

  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) return '';
    const day = String(dateInput.getDate()).padStart(2, '0');
    const month = String(dateInput.getMonth() + 1).padStart(2, '0');
    const year = dateInput.getFullYear();
    return `${day}/${month}/${year}`;
  }

  return '';
}

/**
 * Returns a local calendar date as YYYY-MM-DD without converting through UTC.
 * This is important for date-only values used by the timetable: in Vietnam,
 * Date#toISOString() can shift a local midnight to the previous UTC day.
 */
export function toLocalDateString(dateInput?: Date | null): string {
  if (!dateInput || isNaN(dateInput.getTime())) return '';
  const year = dateInput.getFullYear();
  const month = String(dateInput.getMonth() + 1).padStart(2, '0');
  const day = String(dateInput.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTodayString(): string {
  return toLocalDateString(new Date());
}

/**
 * Safely shifts a Date by deltaMonths without day-29..31 rollover (e.g. Jan 31 + 1 -> Feb 28/29).
 */
export function shiftMonthSafe(dateInput: Date, deltaMonths: number): Date {
  const targetYear = dateInput.getFullYear();
  const targetMonthIndex = dateInput.getMonth() + deltaMonths;
  const firstOfTarget = new Date(targetYear, targetMonthIndex, 1);
  const maxDay = getDaysInMonth(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1);
  const clampedDay = Math.min(dateInput.getDate(), maxDay);
  return new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), clampedDay);
}

/**
 * Parse a YYYY-MM-DD calendar date (or Date) into a local midnight Date without UTC shift.
 */
export function parseLocalDate(dateInput?: Date | string | null): Date | null {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) return null;
    return new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate());
  }
  const trimmed = String(dateInput).trim();
  const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(year, month - 1, day);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day) {
      return parsed;
    }
  }
  const vnMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (vnMatch) {
    const day = Number(vnMatch[1]);
    const month = Number(vnMatch[2]);
    const year = Number(vnMatch[3]);
    const parsed = new Date(year, month - 1, day);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day) {
      return parsed;
    }
  }
  const fallback = new Date(trimmed);
  if (isNaN(fallback.getTime())) return null;
  return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate());
}

/**
 * Formats date and time into dd/mm/yyyy HH:mm
 */
export function formatDateTime(dateInput?: string | Date | null, includeSeconds = false): string {
  if (!dateInput) return '';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  if (includeSeconds) {
    const seconds = String(d.getSeconds()).padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
  }
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

/**
 * Checks whether a given year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  if (isNaN(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
}

/**
 * Returns the number of days in a given month (month: 1-12).
 */
export function getDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 0;
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if ([4, 6, 9, 11].includes(month)) {
    return 30;
  }
  return 31;
}

/**
 * Validates day, month, year numbers.
 */
export function isValidDMY(day: number, month: number, year: number): boolean {
  if (isNaN(day) || isNaN(month) || isNaN(year)) return false;
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  const maxDays = getDaysInMonth(year, month);
  return day >= 1 && day <= maxDays;
}

/**
 * Validates a dd/mm/yyyy or d/m/yyyy string.
 * Returns { isValid: boolean; iso: string; error?: string }
 */
export function validateDMYString(input?: string | null): { isValid: boolean; iso: string; error?: string } {
  if (!input) return { isValid: true, iso: '' };
  const trimmed = input.trim();
  if (!trimmed) return { isValid: true, iso: '' };

  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!dmyMatch) {
    return { isValid: false, iso: '', error: 'Định dạng ngày phải là dd/mm/yyyy' };
  }

  const day = parseInt(dmyMatch[1], 10);
  const month = parseInt(dmyMatch[2], 10);
  const year = parseInt(dmyMatch[3], 10);

  if (month < 1 || month > 12) {
    return { isValid: false, iso: '', error: 'Tháng không hợp lệ (1 - 12)' };
  }

  const maxDays = getDaysInMonth(year, month);
  if (day < 1 || day > maxDays) {
    if (month === 2 && day === 29) {
      return { isValid: false, iso: '', error: `Năm ${year} không phải năm nhuận (tháng 2 chỉ có 28 ngày)` };
    }
    return { isValid: false, iso: '', error: `Tháng ${month} chỉ có tối đa ${maxDays} ngày` };
  }

  if (year < 1900 || year > 2100) {
    return { isValid: false, iso: '', error: 'Năm phải từ 1900 đến 2100' };
  }

  const dayStr = String(day).padStart(2, '0');
  const monthStr = String(month).padStart(2, '0');
  const yearStr = String(year);

  return { isValid: true, iso: `${yearStr}-${monthStr}-${dayStr}` };
}

/**
 * Parses user input date (accepts dd/mm/yyyy or yyyy-mm-dd) to ISO YYYY-MM-DD
 * Returns empty string if date is invalid (e.g. 31/02/2026).
 */
export function parseDateToISO(input?: string | null): string {
  if (!input) return '';
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Match DD/MM/YYYY or D/M/YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (!isValidDMY(day, month, year)) return '';
    const dayStr = String(day).padStart(2, '0');
    const monthStr = String(month).padStart(2, '0');
    return `${year}-${monthStr}-${dayStr}`;
  }

  // Match YYYY-MM-DD
  const ymdMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (!isValidDMY(day, month, year)) return '';
    const monthStr = String(month).padStart(2, '0');
    const dayStr = String(day).padStart(2, '0');
    return `${year}-${monthStr}-${dayStr}`;
  }

  return '';
}

/**
 * Formats date to Vietnamese weekday name (e.g. 'Thứ Hai', 'Chủ Nhật')
 */
export function formatWeekday(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  let d: Date;
  if (typeof dateInput === 'string') {
    const ymd = dateInput.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (ymd) {
      d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    } else {
      d = new Date(dateInput);
    }
  } else {
    d = dateInput;
  }
  if (isNaN(d.getTime())) return '';
  const day = d.getDay();
  const names = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return names[day];
}

/**
 * Formats a date as a short Vietnamese weekday (e.g. "Thứ 7" or "Chủ Nhật").
 */
export function formatWeekdayShort(dateInput?: string | Date | null): string {
  const day = getWeekdayFromDate(dateInput);
  return day === 0 ? 'Chủ Nhật' : `Thứ ${day + 1}`;
}

/**
 * Safely extracts weekday index (0=Sun, 1=Mon, ..., 6=Sat) without timezone drift.
 */
export function getWeekdayFromDate(dateInput?: string | Date | null): number {
  if (!dateInput) return 1;
  let d: Date | null = null;
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (ymd) {
      d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    } else {
      const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
      if (dmy) {
        d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
      } else {
        d = new Date(trimmed);
      }
    }
  } else if (dateInput instanceof Date) {
    d = dateInput;
  }
  if (!d || isNaN(d.getTime())) return 1;
  return d.getDay();
}
