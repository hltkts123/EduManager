import { describe, expect, it } from 'vitest';
import { parseLocalDate, shiftMonthSafe, toLocalDateString } from '../utils/dateUtils';
import { buildInheritedLessonForm } from '../features/timetable/lessonFormHelpers';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';
import { hasPermission } from '../utils/permissions';
import {
  compareLessonsBySlotOrder,
  getLessonOrderKey,
  swapLessonSlotOrder,
} from '../features/timetable/slotOrder';
import { buildLessonAbsenceNoticeText } from '../utils/parentContact';
import { computeWeekDayDotStatus } from '../features/attendance/attendanceStatusUtils';
import type { ClassItem, Lesson, User } from '../types';

describe('Module 2 — Date & Month Navigation Helpers', () => {
  it('shiftMonthSafe clamps day 31 without rolling over into March', () => {
    expect(toLocalDateString(shiftMonthSafe(new Date(2026, 0, 31), 1))).toBe('2026-02-28');
    expect(toLocalDateString(shiftMonthSafe(new Date(2028, 0, 31), 1))).toBe('2028-02-29');
    expect(toLocalDateString(shiftMonthSafe(new Date(2026, 2, 31), -1))).toBe('2026-02-28');
    expect(toLocalDateString(shiftMonthSafe(new Date(2026, 11, 31), 2))).toBe('2027-02-28');
    expect(toLocalDateString(shiftMonthSafe(new Date(2026, 0, 31), 2))).toBe('2026-03-31');
  });

  it('parseLocalDate keeps YYYY-MM-DD exact in local timezone without UTC shift', () => {
    const parsed = parseLocalDate('2026-05-01');
    expect(parsed).not.toBeNull();
    expect(toLocalDateString(parsed)).toBe('2026-05-01');
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(4);
    expect(parsed?.getDate()).toBe(1);
  });
});

describe('Module 2 — Lesson Form Inheritance Precedence (P0-2)', () => {
  const sampleClass: ClassItem = {
    id: 10,
    code: 'LH010',
    name: 'Toán 9A',
    status: 'active',
    mode: 'offline',
    location: 'Phòng 101',
    subject_ids: [1, 2],
    teacher_ids: [100, 200],
  };

  it('prioritizes sourceLesson teacher, subject, mode, location and periods over sourceClass defaults', () => {
    const sourceLesson: Lesson = {
      id: 55,
      class_id: 10,
      subject_id: 2,
      teacher_id: 200,
      date: '2026-05-10',
      start_time: '18:00:00',
      end_time: '19:30:00',
      periods: 2,
      mode: 'online',
      location: 'Zoom Room B',
      online_link: 'https://meet.example.com/abc',
      status: 'scheduled',
      notes: 'Buổi ôn thi',
    };

    const form = buildInheritedLessonForm({
      sourceLesson,
      classes: [sampleClass],
      date: '2026-05-12',
    });

    expect(form.class_id).toBe('10');
    expect(form.subject_id).toBe('2');
    expect(form.teacher_id).toBe('200');
    expect(form.mode).toBe('online');
    expect(form.location).toBe('Zoom Room B');
    expect(form.periods).toBe('2');
    expect(form.date).toBe('2026-05-12');
    expect(form.start_time).toBe('18:00');
    expect(form.end_time).toBe('19:30');
  });

  it('falls back to sourceClass defaults when sourceLesson fields are missing', () => {
    const sourceLesson: Lesson = {
      id: 56,
      class_id: 10,
      subject_id: undefined,
      teacher_id: undefined,
      date: '2026-05-10',
      start_time: '08:00',
      end_time: '09:30',
      status: 'scheduled',
    };

    const form = buildInheritedLessonForm({
      sourceLesson,
      classes: [sampleClass],
    });

    expect(form.subject_id).toBe('1');
    expect(form.teacher_id).toBe('100');
    expect(form.mode).toBe('offline');
    expect(form.location).toBe('Phòng 101');
    expect(form.periods).toBe('');
  });
});

describe('Module 2 — Diacritic-Insensitive Vietnamese Search', () => {
  it('matches Vietnamese teacher, student, and class names without diacritics', () => {
    expect(normalizeVietnameseSearch('Đặng Quốc Đạt')).toBe('dang quoc dat');
    expect(matchesVietnameseSearch('Lớp Toán 9A — Nguyễn Thị Ánh', 'nguyen thi anh')).toBe(true);
    expect(matchesVietnameseSearch('Trần Đức Anh — Bù buổi 12/05', 'duc anh')).toBe(true);
    expect(matchesVietnameseSearch('Trần Đức Anh — Bù buổi 12/05', 'bu buoi')).toBe(true);
    expect(matchesVietnameseSearch('Tiếng Anh Giao Tiếp', 'toan')).toBe(false);
  });
});

describe('Module 2 — RBAC Permission Matrix for Timetable, Attendance & Outlook', () => {
  const makeUser = (role: User['role'], permissions?: User['permissions']): User => ({
    id: 1,
    username: `u_${role}`,
    role,
    is_active: true,
    permissions: permissions ?? null,
  });

  it('grants teacher attendance management but not timetable management or outlook management', () => {
    const teacher = makeUser('teacher');
    expect(hasPermission(teacher, 'VIEW_ACADEMIC')).toBe(true);
    expect(hasPermission(teacher, 'MANAGE_ATTENDANCE')).toBe(true);
    expect(hasPermission(teacher, 'MANAGE_ACADEMIC')).toBe(false);
    expect(hasPermission(teacher, 'MANAGE_OUTLOOK')).toBe(false);
  });

  it('grants staff academic & attendance management but not outlook management', () => {
    const staff = makeUser('staff');
    expect(hasPermission(staff, 'MANAGE_ACADEMIC')).toBe(true);
    expect(hasPermission(staff, 'MANAGE_ATTENDANCE')).toBe(true);
    expect(hasPermission(staff, 'MANAGE_OUTLOOK')).toBe(false);
  });

  it('grants admin full outlook view and management', () => {
    const admin = makeUser('admin');
    expect(hasPermission(admin, 'VIEW_OUTLOOK')).toBe(true);
    expect(hasPermission(admin, 'MANAGE_OUTLOOK')).toBe(true);
  });

  it('supports VIEW_OUTLOOK-only custom permission without MANAGE_OUTLOOK', () => {
    const viewer = makeUser('staff', ['VIEW_DASHBOARD', 'VIEW_OUTLOOK']);
    expect(hasPermission(viewer, 'VIEW_OUTLOOK')).toBe(true);
    expect(hasPermission(viewer, 'MANAGE_OUTLOOK')).toBe(false);
  });

  it('denies attendance management for accountant and parent by default', () => {
    expect(hasPermission(makeUser('accountant'), 'MANAGE_ATTENDANCE')).toBe(false);
    expect(hasPermission(makeUser('parent'), 'MANAGE_ATTENDANCE')).toBe(false);
    expect(hasPermission(makeUser('parent'), 'VIEW_ACADEMIC')).toBe(false);
  });
});

describe('Module 2 — Overlapping Slot Order Persistence', () => {
  const mkLesson = (id: number, class_id: number, series_id?: string): Lesson => ({
    id,
    class_id,
    series_id,
    date: '2026-12-03',
    start_time: '20:00',
    end_time: '21:30',
    mode: 'offline',
    status: 'scheduled',
  });

  it('prefers series key over class key and lesson id', () => {
    expect(getLessonOrderKey(mkLesson(10, 5, 'ser-abc'))).toBe('series:ser-abc');
    expect(getLessonOrderKey(mkLesson(10, 5))).toBe('class:5');
  });

  it('swaps overlapping lessons and preserves order across future occurrences in the series', () => {
    const vanW1 = mkLesson(101, 10, 'series-van');
    const anhW1 = mkLesson(102, 20, 'series-anh');
    const vanW2 = mkLesson(201, 10, 'series-van');
    const anhW2 = mkLesson(202, 20, 'series-anh');

    expect(compareLessonsBySlotOrder(vanW1, anhW1, {})).toBeLessThan(0);

    const nextOrder = swapLessonSlotOrder({}, vanW1, anhW1, [vanW1, anhW1]);
    expect(compareLessonsBySlotOrder(vanW1, anhW1, nextOrder)).toBeGreaterThan(0);
    // Future week occurrences share the same series key and follow the swapped order automatically
    expect(compareLessonsBySlotOrder(vanW2, anhW2, nextOrder)).toBeGreaterThan(0);
  });
});

describe('Module 2 — Zalo Lesson Absence Notice Builder', () => {
  it('formats absent, late, and excused parent notices accurately', () => {
    const absentMsg = buildLessonAbsenceNoticeText({
      studentName: 'Minh Anh',
      studentCode: 'HS101',
      parentName: 'Chị Hương',
      className: 'TOAN 9A',
      dateStr: '04/12/2026',
      startTime: '18:30:00',
      endTime: '20:00:00',
      status: 'absent',
      notes: 'Nghỉ ốm',
    });
    expect(absentMsg).toContain('Chị Hương');
    expect(absentMsg).toContain('Minh Anh (HS101)');
    expect(absentMsg).toContain('vắng mặt');
    expect(absentMsg).toContain('TOAN 9A');
    expect(absentMsg).toContain('18:30–20:00');
    expect(absentMsg).toContain('Nghỉ ốm');

    const lateMsg = buildLessonAbsenceNoticeText({
      studentName: 'Tuấn',
      className: 'VAN 8A',
      dateStr: '04/12/2026',
      status: 'late',
    });
    expect(lateMsg).toContain('đi muộn');
    expect(lateMsg).toContain('VAN 8A');
  });
});

describe('Module 2 — Attendance Week Day Dot Status', () => {
  const classMap = new Map<number, ClassItem>([
    [1, { id: 1, name: 'TOAN 9A', fee_type: 'per_session', default_fee: 150000, status: 'active', student_count: 5 }],
  ]);
  const makeLesson = (overrides: Partial<Lesson>): Lesson => ({
    id: 1,
    class_id: 1,
    date: '2026-12-09',
    start_time: '08:00:00',
    end_time: '09:30:00',
    mode: 'offline',
    status: 'scheduled',
    student_count: 5,
    attendance_count: 0,
    ...overrides,
  });

  it('distinguishes complete (green), missing (red), upcoming (blue), and empty days', () => {
    expect(computeWeekDayDotStatus('2026-12-09', [], '2026-12-09', '10:00', classMap)).toBe('none');

    // Past day with all lessons fully marked -> complete
    expect(
      computeWeekDayDotStatus(
        '2026-12-08',
        [makeLesson({ date: '2026-12-08', attendance_count: 5, attendance_recorded: true })],
        '2026-12-09',
        '10:00',
        classMap,
      ),
    ).toBe('complete');

    // Past day with missing or partial attendance -> missing (red)
    expect(
      computeWeekDayDotStatus(
        '2026-12-08',
        [makeLesson({ date: '2026-12-08', attendance_count: 3, attendance_recorded: true })],
        '2026-12-09',
        '10:00',
        classMap,
      ),
    ).toBe('missing');

    // Today with a lesson that has already started and lacks attendance -> missing (red)
    expect(
      computeWeekDayDotStatus(
        '2026-12-09',
        [
          makeLesson({ id: 1, start_time: '08:00:00', attendance_count: 5, attendance_recorded: true }),
          makeLesson({ id: 2, start_time: '09:00:00', attendance_count: 0 }),
        ],
        '2026-12-09',
        '10:00',
        classMap,
      ),
    ).toBe('missing');

    // Today where remaining unmarked lessons haven't started yet -> upcoming (blue)
    expect(
      computeWeekDayDotStatus(
        '2026-12-09',
        [
          makeLesson({ id: 1, start_time: '08:00:00', attendance_count: 5, attendance_recorded: true }),
          makeLesson({ id: 2, start_time: '14:00:00', attendance_count: 0 }),
        ],
        '2026-12-09',
        '10:00',
        classMap,
      ),
    ).toBe('upcoming');

    // Future day -> upcoming (blue)
    expect(
      computeWeekDayDotStatus(
        '2026-12-10',
        [makeLesson({ date: '2026-12-10', start_time: '08:00:00', attendance_count: 0 })],
        '2026-12-09',
        '10:00',
        classMap,
      ),
    ).toBe('upcoming');
  });
});
