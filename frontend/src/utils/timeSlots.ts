/**
 * Time Slot utilities for EduManager tutoring center schedules.
 * Generates 30-minute intervals for Start Time and dependent End Times with duration labels.
 */

export interface TimeOption {
  value: string; // 'HH:mm', e.g. '06:00', '14:30'
  label: string; // Display text, e.g. '06:00' or '15:30 (1,5 giờ)'
  durationMinutes?: number;
  durationLabel?: string;
  isLegacy?: boolean;
}

export const START_TIME_MIN = '06:00';
export const START_TIME_MAX = '22:30';
export const END_TIME_MAX = '23:00';

export interface LessonTimeSortable {
  id?: number | null;
  date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
}

export function timeToMinutes(timeStr?: string | null): number {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(':');
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

/**
 * Safely parse a time string ('HH:mm', 'HH:mm:ss', etc.) into total seconds from midnight.
 * Returns null if string is invalid, null, undefined, or empty.
 */
export function parseTimeToSeconds(timeStr?: string | null): number | null {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.trim()) {
    return null;
  }
  const parts = timeStr.trim().split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const s = parseInt(parts[2], 10) || 0;
  if (isNaN(h) || isNaN(m)) {
    return null;
  }
  return h * 3600 + m * 60 + s;
}

export function timeToSeconds(timeStr?: string | null): number {
  const sec = parseTimeToSeconds(timeStr);
  return sec ?? 0;
}

/**
 * Comparator for schedule lessons according to EduManager business rules:
 * 1. Date ASC (if dates differ)
 * 2. start_time ASC
 * 3. if start_time is equal: end_time ASC (shorter / earlier end time first)
 * 4. if both are equal: stable deterministic tie-breaker (id ASC)
 *
 * Robust against:
 * - HH:mm and HH:mm:ss formats
 * - null, undefined, or empty strings (placed at the end)
 * - does not mutate objects
 */
export function compareLessonsChronologically(
  a: LessonTimeSortable,
  b: LessonTimeSortable
): number {
  // If dates differ and both are provided, sort by date ASC
  if (a.date && b.date && a.date !== b.date) {
    return a.date.localeCompare(b.date);
  } else if (a.date && !b.date) {
    return -1;
  } else if (!a.date && b.date) {
    return 1;
  }

  // 1. start_time ASC
  const startA = parseTimeToSeconds(a.start_time);
  const startB = parseTimeToSeconds(b.start_time);
  if (startA !== null && startB !== null) {
    if (startA !== startB) return startA - startB;
  } else if (startA !== null) {
    return -1;
  } else if (startB !== null) {
    return 1;
  }

  // 2. end_time ASC
  const endA = parseTimeToSeconds(a.end_time);
  const endB = parseTimeToSeconds(b.end_time);
  if (endA !== null && endB !== null) {
    if (endA !== endB) return endA - endB;
  } else if (endA !== null) {
    return -1;
  } else if (endB !== null) {
    return 1;
  }

  // 3. Stable deterministic tie-breaker: id ASC
  return (a.id ?? 0) - (b.id ?? 0);
}

/**
 * Immutably sorts lessons chronologically. Does NOT mutate the input array.
 */
export function sortLessonsChronologically<T extends LessonTimeSortable>(lessons: T[]): T[] {
  return [...lessons].sort(compareLessonsChronologically);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(totalMinutes, 24 * 60 - 1));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

export function formatDuration(minutes: number): string {
  if (minutes <= 0) return '0 giờ';
  const hours = minutes / 60;
  if (minutes % 60 === 0) {
    return `${hours} giờ`;
  }
  // Format with comma in Vietnamese, e.g. 1,5 giờ, 0,5 giờ
  const formatted = hours.toFixed(1).replace('.', ',');
  return `${formatted} giờ`;
}

/**
 * Generate standard 30-minute start time slots from 06:00 to 22:30.
 * If currentValue is not on the 30-minute grid (e.g. '09:41'), it is cleanly included
 * as a legacy option so data is never lost.
 */
export function generateStartTimeOptions(currentValue?: string): TimeOption[] {
  const options: TimeOption[] = [];
  const minMin = timeToMinutes(START_TIME_MIN);
  const maxMin = timeToMinutes(START_TIME_MAX);

  const cleanCurrent = currentValue ? currentValue.slice(0, 5) : '';
  const currentMinutes = cleanCurrent ? timeToMinutes(cleanCurrent) : -1;
  let currentFound = false;

  for (let m = minMin; m <= maxMin; m += 30) {
    const timeVal = minutesToTime(m);
    if (cleanCurrent && timeVal === cleanCurrent) {
      currentFound = true;
    }
    options.push({
      value: timeVal,
      label: timeVal,
    });
  }

  // If current value is legacy (e.g. '09:41') and not on grid, insert it in sorted order
  if (cleanCurrent && !currentFound) {
    const legacyOpt: TimeOption = {
      value: cleanCurrent,
      label: `${cleanCurrent} (Hiện tại)`,
      isLegacy: true,
    };
    const insertIdx = options.findIndex((o) => timeToMinutes(o.value) > currentMinutes);
    if (insertIdx === -1) {
      options.push(legacyOpt);
    } else {
      options.splice(insertIdx, 0, legacyOpt);
    }
  }

  return options;
}

/**
 * Generate end time slots strictly AFTER startTime.
 * Labels include time and duration: e.g. '15:30 (1,5 giờ)'.
 * If currentEndValue is valid and not on grid, it is cleanly included.
 */
export function generateEndTimeOptions(
  startTime?: string,
  currentEndValue?: string,
  maxSessionHours: number = 6
): TimeOption[] {
  if (!startTime) return [];

  const cleanStart = startTime.slice(0, 5);
  const startMinutes = timeToMinutes(cleanStart);
  const cleanEnd = currentEndValue ? currentEndValue.slice(0, 5) : '';
  const currentEndMinutes = cleanEnd ? timeToMinutes(cleanEnd) : -1;

  const endMaxLimit = timeToMinutes(END_TIME_MAX);
  const maxEndMinutes = Math.min(startMinutes + maxSessionHours * 60, endMaxLimit);

  const options: TimeOption[] = [];
  let currentEndFound = false;

  // Next 30-minute interval after startTime
  const remainder = startMinutes % 30;
  const firstSlotMinutes = remainder === 0 ? startMinutes + 30 : startMinutes + (30 - remainder);

  for (let m = firstSlotMinutes; m <= maxEndMinutes; m += 30) {
    const timeVal = minutesToTime(m);
    const duration = m - startMinutes;
    const durLabel = formatDuration(duration);

    if (cleanEnd && timeVal === cleanEnd) {
      currentEndFound = true;
    }

    options.push({
      value: timeVal,
      label: `${timeVal} (${durLabel})`,
      durationMinutes: duration,
      durationLabel: durLabel,
    });
  }

  // Support legacy or custom current end time if > startTime
  if (cleanEnd && currentEndMinutes > startMinutes && !currentEndFound) {
    const duration = currentEndMinutes - startMinutes;
    const durLabel = formatDuration(duration);
    const legacyOpt: TimeOption = {
      value: cleanEnd,
      label: `${cleanEnd} (${durLabel})`,
      durationMinutes: duration,
      durationLabel: durLabel,
      isLegacy: true,
    };

    const insertIdx = options.findIndex((o) => timeToMinutes(o.value) > currentEndMinutes);
    if (insertIdx === -1) {
      options.push(legacyOpt);
    } else {
      options.splice(insertIdx, 0, legacyOpt);
    }
  }

  return options;
}

/**
 * When start time changes, compute a valid end time:
 * - If old end time is still strictly greater than new start time, can keep it or preserve duration.
 * - If old end time <= new start time, MUST adjust:
 *   resets to new start time + previous duration (or default 90 min) capped at END_TIME_MAX.
 */
export function computeAdjustedEndTime(
  newStartTime: string,
  oldEndTime?: string,
  previousDurationMinutes: number = 90
): string {
  const newStartMin = timeToMinutes(newStartTime);
  const oldEndMin = oldEndTime ? timeToMinutes(oldEndTime) : 0;

  // If old end time is already <= new start time, adjust
  if (!oldEndTime || oldEndMin <= newStartMin) {
    const targetMin = Math.min(newStartMin + previousDurationMinutes, timeToMinutes(END_TIME_MAX));
    // If targetMin is <= newStartMin (e.g. at 22:30), at least + 30m if possible
    if (targetMin <= newStartMin) {
      return minutesToTime(Math.min(newStartMin + 30, 24 * 60 - 1));
    }
    return minutesToTime(targetMin);
  }

  // If old end time is still after new start time, it's valid
  return oldEndTime.slice(0, 5);
}

/**
 * Validation helper
 */
export function validateTimeSlot(
  startTime?: string,
  endTime?: string
): { isValid: boolean; error?: string } {
  if (!startTime || !startTime.trim()) {
    return { isValid: false, error: 'Vui lòng chọn giờ bắt đầu.' };
  }
  if (!endTime || !endTime.trim()) {
    return { isValid: false, error: 'Vui lòng chọn giờ kết thúc.' };
  }
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  if (endMin <= startMin) {
    return {
      isValid: false,
      error: 'Giờ kết thúc phải sau giờ bắt đầu (không được trùng hoặc sớm hơn).',
    };
  }
  return { isValid: true };
}
