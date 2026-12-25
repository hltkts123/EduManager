import { describe, expect, it } from 'vitest';
import {
  parseTimeToSeconds,
  timeToSeconds,
  sortLessonsChronologically,
} from '../utils/timeSlots';

describe('Schedule Chronological Sorting', () => {
  it('sorts unsorted lessons within a day chronologically', () => {
    const input = [
      { id: 1, date: '2026-09-20', start_time: '17:00', end_time: '18:30' },
      { id: 2, date: '2026-09-20', start_time: '14:00', end_time: '15:30' },
      { id: 3, date: '2026-09-20', start_time: '15:30', end_time: '17:00' },
      { id: 4, date: '2026-09-20', start_time: '20:00', end_time: '21:30' },
      { id: 5, date: '2026-09-20', start_time: '15:30', end_time: '16:30' },
    ];

    const sorted = sortLessonsChronologically(input);
    expect(sorted.map((l) => `${l.start_time} - ${l.end_time}`)).toEqual([
      '14:00 - 15:30',
      '15:30 - 16:30',
      '15:30 - 17:00',
      '17:00 - 18:30',
      '20:00 - 21:30',
    ]);
  });

  it('sorts identical start_time by shorter end_time first then id ASC', () => {
    const input = [
      { id: 1, date: '2026-09-20', start_time: '08:00', end_time: '10:00' },
      { id: 2, date: '2026-09-20', start_time: '08:00', end_time: '09:00' },
      { id: 3, date: '2026-09-20', start_time: '08:00', end_time: '09:30' },
    ];
    expect(sortLessonsChronologically(input).map((l) => l.id)).toEqual([2, 3, 1]);

    const tieInput = [
      { id: 105, date: '2026-09-20', start_time: '14:00', end_time: '15:30' },
      { id: 12, date: '2026-09-20', start_time: '14:00', end_time: '15:30' },
      { id: 48, date: '2026-09-20', start_time: '14:00', end_time: '15:30' },
    ];
    expect(sortLessonsChronologically(tieInput).map((l) => l.id)).toEqual([12, 48, 105]);
  });

  it('handles multi-day inputs, HH:mm:ss format, immutability, and nullish values safely', () => {
    const multiDayInput = [
      { id: 1, date: '2026-09-22', start_time: '14:00', end_time: '15:30' },
      { id: 2, date: '2026-09-21', start_time: '18:00', end_time: '19:30' },
      { id: 3, date: '2026-09-21', start_time: '08:00', end_time: '09:30' },
      { id: 4, date: '2026-09-22', start_time: '09:00', end_time: '10:30' },
    ];
    expect(sortLessonsChronologically(multiDayInput).map((l) => l.id)).toEqual([3, 2, 4, 1]);

    const original = [
      { id: 2, start_time: '18:00:00', end_time: '19:30:00' },
      { id: 1, start_time: '08:00:15', end_time: '09:30:00' },
    ];
    const snapshot = JSON.stringify(original);
    const sorted = sortLessonsChronologically(original);
    expect(sorted.map((l) => l.id)).toEqual([1, 2]);
    expect(JSON.stringify(original)).toBe(snapshot);

    const nullish = [
      { id: 1, start_time: null, end_time: null },
      { id: 2, start_time: '09:00', end_time: '10:30' },
      { id: 3, start_time: '', end_time: '' },
      { id: 4, start_time: '08:00', end_time: '09:30' },
      { id: 5, start_time: undefined, end_time: undefined },
    ];
    expect(sortLessonsChronologically(nullish).slice(0, 2).map((l) => l.id)).toEqual([4, 2]);
    expect(parseTimeToSeconds('14:00:15')).toBe(14 * 3600 + 15);
    expect(parseTimeToSeconds('')).toBeNull();
    expect(timeToSeconds('08:15')).toBe(8 * 3600 + 15 * 60);
    expect(timeToSeconds(null)).toBe(0);
  });
});
