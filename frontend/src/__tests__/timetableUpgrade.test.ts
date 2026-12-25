import { describe, expect, it } from 'vitest';
import {
  computeDynamicTimeBounds,
  computeLessonConflicts,
  getConflictNavigationSlots,
  pickNextConflictTarget,
} from '../features/timetable/conflictDetection';
import { Lesson } from '../types';

const makeLesson = (overrides: Partial<Lesson>): Lesson => ({
  id: 1,
  class_id: 10,
  teacher_id: 20,
  subject_id: 30,
  date: '2026-12-07',
  start_time: '17:00',
  end_time: '18:30',
  mode: 'offline',
  location: 'P101',
  status: 'scheduled',
  ...overrides,
});

describe('computeLessonConflicts', () => {
  it('flags overlapping teacher and physical room conflicts while ignoring cancelled and online rooms', () => {
    const lessons: Lesson[] = [
      makeLesson({ id: 1, class_id: 10, teacher_id: 20, location: 'P101', start_time: '17:00', end_time: '18:30', student_ids: [101] }),
      // Overlaps #1 on teacher 20 and student 101, different room
      makeLesson({ id: 2, class_id: 11, teacher_id: 20, location: 'P102', start_time: '18:00', end_time: '19:30', student_ids: [101] }),
      // Overlaps #1 on physical room p101 (case-insensitive), different teacher
      makeLesson({ id: 3, class_id: 12, teacher_id: 21, location: ' p101 ', start_time: '17:30', end_time: '19:00', student_ids: [102] }),
      // Cancelled lesson must not trigger conflicts
      makeLesson({ id: 4, class_id: 10, teacher_id: 20, location: 'P101', start_time: '17:00', end_time: '18:30', status: 'cancelled' }),
      // Online lessons sharing generic location string do not trigger location conflict
      makeLesson({ id: 5, class_id: 13, teacher_id: 22, mode: 'online', location: 'Zoom', start_time: '20:00', end_time: '21:30' }),
      makeLesson({ id: 6, class_id: 14, teacher_id: 23, mode: 'online', location: 'Zoom', start_time: '20:00', end_time: '21:30' }),
    ];

    const map = computeLessonConflicts(lessons);
    expect(map.get(1)?.types).toEqual(expect.arrayContaining(['teacher', 'student', 'location']));
    expect(map.get(2)?.types).toEqual(expect.arrayContaining(['teacher', 'student']));
    expect(map.get(3)?.types).toEqual(['location']);
    expect(map.has(4)).toBe(false);
    expect(map.has(5)).toBe(false);
    expect(map.has(6)).toBe(false);
  });
});

describe('computeDynamicTimeBounds', () => {
  it('defaults to 13:00-22:00 in auto mode for afternoon/evening schedules and expands with 1h padding', () => {
    const afternoonOnly = [
      makeLesson({ id: 1, start_time: '17:00', end_time: '18:30' }),
      makeLesson({ id: 2, start_time: '19:00', end_time: '20:30' }),
    ];
    expect(computeDynamicTimeBounds(afternoonOnly, 'auto')).toEqual({
      startMinutes: 13 * 60,
      endMinutes: 22 * 60,
    });

    const withMorningAndLate = [
      makeLesson({ id: 3, start_time: '08:30', end_time: '10:00' }),
      makeLesson({ id: 4, start_time: '20:30', end_time: '22:00' }),
    ];
    expect(computeDynamicTimeBounds(withMorningAndLate, 'auto')).toEqual({
      startMinutes: 7 * 60,
      endMinutes: 23 * 60,
    });

    expect(computeDynamicTimeBounds(afternoonOnly, 'full')).toEqual({
      startMinutes: 6 * 60,
      endMinutes: 23 * 60,
    });
  });
});

describe('conflict navigation helpers', () => {
  it('deduplicates side-by-side conflicting lessons in the same slot and sorts chronologically', () => {
    const lessons: Lesson[] = [
      makeLesson({ id: 10, date: '2026-12-12', start_time: '19:00', end_time: '20:30' }),
      makeLesson({ id: 11, date: '2026-12-12', start_time: '19:00', end_time: '20:30' }),
      makeLesson({ id: 5, date: '2026-12-08', start_time: '17:00:00', end_time: '18:30:00' }),
      makeLesson({ id: 6, date: '2026-12-08', start_time: '17:00:00', end_time: '18:30:00' }),
      makeLesson({ id: 7, date: '2026-12-09', start_time: '15:30', end_time: '17:00' }),
    ];
    const conflictIds = new Set([5, 6, 10, 11]);
    const slots = getConflictNavigationSlots(lessons, conflictIds);
    expect(slots.map((l) => l.id)).toEqual([5, 10]);
  });

  it('picks the earliest upcoming conflict first, falls back to index 0 when all are past, and cycles on repeated clicks', () => {
    const slots: Lesson[] = [
      makeLesson({ id: 1, date: '2026-12-05', start_time: '17:00', end_time: '18:30' }),
      makeLesson({ id: 2, date: '2026-12-10', start_time: '18:00', end_time: '19:30' }),
      makeLesson({ id: 3, date: '2026-12-14', start_time: '19:00', end_time: '20:30' }),
    ];

    expect(pickNextConflictTarget([], null, '2026-12-09')).toBeNull();

    // First click on 2026-12-09 skips past conflict (Dec 5) and jumps to Dec 10 (index 1)
    const first = pickNextConflictTarget(slots, null, '2026-12-09');
    expect(first?.lesson.id).toBe(2);
    expect(first?.slotIndex).toBe(1);
    expect(first?.totalSlots).toBe(3);

    // Second click advances to index 2 (Dec 14)
    const second = pickNextConflictTarget(slots, 1, '2026-12-09');
    expect(second?.lesson.id).toBe(3);
    expect(second?.slotIndex).toBe(2);

    // Third click wraps around to index 0 (Dec 5)
    const third = pickNextConflictTarget(slots, 2, '2026-12-09');
    expect(third?.lesson.id).toBe(1);
    expect(third?.slotIndex).toBe(0);

    // When all conflicts are earlier than reference date, starts at index 0
    const pastFallback = pickNextConflictTarget(slots, null, '2026-12-20');
    expect(pastFallback?.lesson.id).toBe(1);
    expect(pastFallback?.slotIndex).toBe(0);
  });
});
