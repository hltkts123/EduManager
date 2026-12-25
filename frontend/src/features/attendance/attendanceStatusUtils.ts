import { ClassItem, Lesson } from '../../types';

export type WeekDayDotStatus = 'none' | 'complete' | 'missing' | 'upcoming';

export interface WeekDaySummary {
  iso: string;
  dayNumber: number;
  month: number;
  label: string;
  count: number;
  isToday: boolean;
  isSelected: boolean;
  dotStatus: WeekDayDotStatus;
}

export const getEffectiveCounts = (lesson: Lesson, cls?: ClassItem) => {
  const effectiveStudentIds =
    lesson.student_ids && lesson.student_ids.length > 0
      ? lesson.student_ids
      : lesson.makeup_for_lesson_id == null
      ? cls?.student_ids || []
      : [];
  const totalStudents =
    lesson.student_count ||
    (lesson.makeup_for_lesson_id == null
      ? cls?.student_count || effectiveStudentIds.length
      : 0);
  const markedCount = lesson.attendance_count ?? 0;
  return { effectiveStudentIds, totalStudents, markedCount };
};

export const computeWeekDayDotStatus = (
  dayIso: string,
  dayLessons: Lesson[],
  todayStr: string,
  nowHHMM: string,
  classMap: Map<number, ClassItem>,
): WeekDayDotStatus => {
  const activeLessons = dayLessons.filter((les) => {
    if (les.status === 'cancelled' || les.status === 'rescheduled') return false;
    const cls = classMap.get(les.class_id);
    return cls?.deleted_at == null;
  });
  if (activeLessons.length === 0) return 'none';

  const isComplete = (les: Lesson) => {
    const cls = classMap.get(les.class_id);
    const { totalStudents, markedCount } = getEffectiveCounts(les, cls);
    return totalStudents > 0 ? markedCount >= totalStudents : Boolean(les.attendance_recorded || markedCount > 0);
  };

  if (activeLessons.every(isComplete)) {
    return 'complete';
  }

  const hasStarted = (les: Lesson) => {
    if (dayIso < todayStr) return true;
    if (dayIso > todayStr) return false;
    const startHHMM = (les.start_time || '').slice(0, 5);
    return Boolean(startHHMM && startHHMM <= nowHHMM);
  };

  if (activeLessons.some((les) => !isComplete(les) && hasStarted(les))) {
    return 'missing';
  }

  return 'upcoming';
};
