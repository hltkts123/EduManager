import { describe, expect, it } from 'vitest';
import { ClassItem, Lesson, Teacher } from '../types';
import {
  buildInheritedLessonForm,
  buildInitialLessonForm,
  filterActiveClassesForScheduling,
  filterActiveTeachersForScheduling,
  getAvailableTeachersForClass,
  mapClassModeToLessonMode,
  resolveClassSelectionChange,
} from '../features/timetable/lessonFormHelpers';
import { getWeekdayFromDate } from '../utils/dateUtils';
import { validateTimeSlot } from '../utils/timeSlots';

const makeClass = (overrides: Partial<ClassItem>): ClassItem => ({
  id: 1,
  code: 'C001',
  name: 'Toán 10A',
  mode: 'offline',
  status: 'active',
  default_fee: 100000,
  fee_type: 'per_session',
  ...overrides,
});

const makeTeacher = (overrides: Partial<Teacher>): Teacher => ({
  id: 101,
  code: 'GV001',
  full_name: 'Nguyễn Văn A',
  teaching_mode: 'both',
  status: 'active',
  ...overrides,
});

const makeLesson = (overrides: Partial<Lesson>): Lesson => ({
  id: 10,
  class_id: 1,
  date: '2026-10-10',
  start_time: '14:00:00',
  end_time: '15:30:00',
  mode: 'offline',
  status: 'scheduled',
  ...overrides,
});

describe('lessonFormHelpers (real production scheduling helpers)', () => {
  it('filters active scheduling classes and teachers consistently', () => {
    const classes: ClassItem[] = [
      makeClass({ id: 1, name: 'Lớp Trống', student_count: 0, student_ids: [] }),
      makeClass({ id: 2, name: 'TOAN-9A', student_count: 5, student_ids: [1, 2] }),
      makeClass({ id: 3, name: 'ANH-7C', status: 'ended', student_count: 10, student_ids: [3] }),
      makeClass({ id: 4, name: 'LY-9D', deleted_at: '2026-10-01', student_count: 5, student_ids: [4] }),
      makeClass({ id: 5, name: 'Trash Class', student_count: 3, student_ids: [5] }),
    ];

    expect(filterActiveClassesForScheduling(classes).map((c) => c.id)).toEqual([2]);

    const teachers: Teacher[] = [
      makeTeacher({ id: 101, full_name: 'Nguyễn Văn A', status: 'active' }),
      makeTeacher({ id: 102, full_name: 'Trần Thị B', status: 'active' }),
      makeTeacher({ id: 103, full_name: 'Lê Văn C', deleted_at: '2026-10-01' }),
      makeTeacher({ id: 104, full_name: 'Phạm Thị D', status: 'inactive' }),
    ];
    const activeTeachers = filterActiveTeachersForScheduling(teachers);
    expect(activeTeachers.map((t) => t.id)).toEqual([101, 102]);
    expect(getAvailableTeachersForClass(classes[0], activeTeachers)).toEqual([]);
    expect(
      getAvailableTeachersForClass(makeClass({ teacher_ids: [101, 103, 104] }), activeTeachers).map((t) => t.id),
    ).toEqual([101]);
  });

  it('inherits room, mode, teacher, and subject when changing class and clears missing location', () => {
    const classes = [
      makeClass({ id: 1, name: 'Toán 10A', location: 'Phòng 204, Cơ sở 1', teacher_ids: [101], subject_ids: [11], mode: 'offline' }),
      makeClass({ id: 2, name: 'Văn 11B', location: null, teacher_ids: [], subject_ids: [], mode: 'online' }),
    ];

    const first = resolveClassSelectionChange('1', classes);
    expect(first.location).toBe('Phòng 204, Cơ sở 1');
    expect(first.teacher_id).toBe('101');
    expect(first.subject_id).toBe('11');
    expect(first.mode).toBe('offline');

    const cleared = resolveClassSelectionChange('2', classes);
    expect(cleared.location).toBe('');
    expect(cleared.teacher_id).toBe('');
    expect(cleared.subject_id).toBe('');
    expect(cleared.mode).toBe('online');
    expect(mapClassModeToLessonMode('ONLINE')).toBe('online');
    expect(mapClassModeToLessonMode(undefined)).toBe('offline');
  });

  it('builds create, edit, duplicate, and makeup forms while preserving stored lesson room', () => {
    const initial = buildInitialLessonForm({ date: '2026-10-05' });
    expect(initial.class_id).toBe('');
    expect(initial.start_time).toBe('08:00');
    expect(initial.end_time).toBe('09:30');
    expect(initial.periods).toBe('');
    expect(initial.location).toBe('');

    const classes = [makeClass({ id: 1, location: 'Phòng 204, Cơ sở 1' })];
    const edited = buildInheritedLessonForm({
      sourceLesson: makeLesson({ location: 'Phòng A99', start_time: '14:30:00', end_time: '16:00:00' }),
      classes,
    });
    expect(edited.location).toBe('Phòng A99');
    expect(edited.start_time).toBe('14:30');
    expect(edited.end_time).toBe('16:00');

    const makeup = buildInheritedLessonForm({
      sourceLesson: makeLesson({ id: 30, date: '2026-10-20', location: null }),
      classes: [makeClass({ id: 1, location: null })],
      date: '2026-10-22',
      notes: 'Học bù cho ca học ngày 2026-10-20',
      status: 'scheduled',
    });
    expect(makeup.location).toBe('');
    expect(makeup.date).toBe('2026-10-22');
    expect(makeup.notes).toContain('Học bù cho ca học ngày 2026-10-20');
  });

  it('validates weekdays and time ranges using production utilities', () => {
    expect(getWeekdayFromDate('2026-10-03')).toBe(6);
    expect(getWeekdayFromDate('03/10/2026')).toBe(6);
    expect(getWeekdayFromDate('2026-10-05')).toBe(1);
    expect(getWeekdayFromDate('2026-10-04')).toBe(0);

    expect(validateTimeSlot('08:00', '09:30').isValid).toBe(true);
    expect(validateTimeSlot('09:30', '08:00').isValid).toBe(false);
    expect(validateTimeSlot('08:00', '08:00').isValid).toBe(false);
  });
});
