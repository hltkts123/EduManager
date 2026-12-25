import { Lesson } from '../../types';
import { compareLessonsChronologically, timeToMinutes } from '../../utils/timeSlots';

export type LessonConflictType = 'teacher' | 'location' | 'class' | 'student';

export interface LessonConflictInfo {
  types: LessonConflictType[];
  message: string;
  peerIds: number[];
}

export type TimetableTimeRangeMode = 'auto' | 'full';

const FULL_START_MINUTES = 6 * 60;
const FULL_END_MINUTES = 23 * 60;
const DEFAULT_AUTO_START_MINUTES = 13 * 60;
const DEFAULT_AUTO_END_MINUTES = 22 * 60;

const CONFLICT_LABELS: Record<LessonConflictType, string> = {
  teacher: 'trùng giáo viên',
  location: 'trùng phòng học',
  class: 'trùng lớp học',
  student: 'trùng học sinh',
};

/**
 * Scan lessons grouped by date in O(n * k) (where k is lessons per day) to flag
 * overlapping active lessons sharing teacher, physical room, class, or students.
 */
export function computeLessonConflicts(lessons: Lesson[]): Map<number, LessonConflictInfo> {
  const byDate = new Map<string, Lesson[]>();
  for (const lesson of lessons) {
    if (!lesson.date || lesson.status === 'cancelled' || lesson.status === 'rescheduled') continue;
    const list = byDate.get(lesson.date);
    if (list) list.push(lesson);
    else byDate.set(lesson.date, [lesson]);
  }

  const acc = new Map<number, { types: Set<LessonConflictType>; peerIds: Set<number> }>();
  const recordConflict = (lessonId: number, peerId: number, types: LessonConflictType[]) => {
    let entry = acc.get(lessonId);
    if (!entry) {
      entry = { types: new Set<LessonConflictType>(), peerIds: new Set<number>() };
      acc.set(lessonId, entry);
    }
    entry.peerIds.add(peerId);
    for (const type of types) entry.types.add(type);
  };

  for (const dayLessons of byDate.values()) {
    if (dayLessons.length < 2) continue;
    for (let i = 0; i < dayLessons.length; i++) {
      const a = dayLessons[i];
      const aStart = timeToMinutes(a.start_time);
      const aEnd = Math.max(timeToMinutes(a.end_time), aStart + 30);
      const aLoc = a.mode !== 'online' ? (a.location || '').trim().toLocaleLowerCase('vi') : '';
      const aStudents = a.student_ids && a.student_ids.length > 0 ? new Set(a.student_ids) : null;

      for (let j = i + 1; j < dayLessons.length; j++) {
        const b = dayLessons[j];
        const bStart = timeToMinutes(b.start_time);
        const bEnd = Math.max(timeToMinutes(b.end_time), bStart + 30);
        if (aStart >= bEnd || bStart >= aEnd) continue;

        const pairTypes: LessonConflictType[] = [];
        if (a.teacher_id != null && b.teacher_id != null && a.teacher_id === b.teacher_id) {
          pairTypes.push('teacher');
        }
        const bLoc = b.mode !== 'online' ? (b.location || '').trim().toLocaleLowerCase('vi') : '';
        if (aLoc && bLoc && aLoc === bLoc) {
          pairTypes.push('location');
        }
        if (a.class_id != null && b.class_id != null && a.class_id === b.class_id) {
          pairTypes.push('class');
        }
        if (aStudents && b.student_ids && b.student_ids.length > 0) {
          if (b.student_ids.some((sid) => aStudents.has(sid))) {
            pairTypes.push('student');
          }
        }

        if (pairTypes.length > 0) {
          recordConflict(a.id, b.id, pairTypes);
          recordConflict(b.id, a.id, pairTypes);
        }
      }
    }
  }

  const result = new Map<number, LessonConflictInfo>();
  for (const [lessonId, entry] of acc.entries()) {
    const types = Array.from(entry.types);
    const labelText = types.map((t) => CONFLICT_LABELS[t]).join(', ');
    result.set(lessonId, {
      types,
      peerIds: Array.from(entry.peerIds),
      message: `Cảnh báo: ${labelText} (${entry.peerIds.size} ca trùng giờ)`,
    });
  }
  return result;
}

/**
 * Compute visible grid vertical time bounds (`startMinutes` .. `endMinutes`).
 * `auto` compresses empty morning hours to 13:00-22:00 unless lessons extend outside,
 * adding +-1h padding snapped to whole hours inside [06:00, 23:00].
 */
export function computeDynamicTimeBounds(
  lessons: Lesson[],
  mode: TimetableTimeRangeMode,
): { startMinutes: number; endMinutes: number } {
  if (mode === 'full') {
    return { startMinutes: FULL_START_MINUTES, endMinutes: FULL_END_MINUTES };
  }

  let startMinutes = DEFAULT_AUTO_START_MINUTES;
  let endMinutes = DEFAULT_AUTO_END_MINUTES;

  for (const lesson of lessons) {
    const start = timeToMinutes(lesson.start_time);
    const end = Math.max(timeToMinutes(lesson.end_time), start + 30);
    if (start < 14 * 60) {
      const paddedStart = Math.max(FULL_START_MINUTES, Math.floor(start / 60) * 60 - 60);
      startMinutes = Math.min(startMinutes, paddedStart);
    }
    if (end > 21 * 60) {
      const paddedEnd = Math.min(FULL_END_MINUTES, Math.ceil(end / 60) * 60 + 60);
      endMinutes = Math.max(endMinutes, paddedEnd);
    }
  }

  return { startMinutes, endMinutes };
}

export interface ConflictNavigationTarget {
  lesson: Lesson;
  slotKey: string;
  slotIndex: number;
  totalSlots: number;
}

/**
 * Return one representative lesson per distinct conflicting `(date, start_time)` slot
 * in chronological order so clicking "Trùng lịch" jumps slot-by-slot instead of getting stuck
 * between side-by-side cards in the same time slot.
 */
export function getConflictNavigationSlots(lessons: Lesson[], conflictIds: Set<number>): Lesson[] {
  const conflicting = lessons
    .filter((lesson) => conflictIds.has(lesson.id))
    .sort(compareLessonsChronologically);

  const seenSlots = new Set<string>();
  const slots: Lesson[] = [];
  for (const lesson of conflicting) {
    const slotKey = `${lesson.date}|${lesson.start_time.slice(0, 5)}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);
    slots.push(lesson);
  }
  return slots;
}

/**
 * Pick the next conflicting time slot to navigate to.
 * On first click (`currentSlotIndex === null`), prefers the earliest conflict `>= referenceDateStr`,
 * falling back to the first chronological conflict slot if all conflicts are earlier.
 */
export function pickNextConflictTarget(
  slots: Lesson[],
  currentSlotIndex: number | null,
  referenceDateStr: string,
): ConflictNavigationTarget | null {
  if (slots.length === 0) return null;

  let nextIndex: number;
  if (currentSlotIndex !== null && currentSlotIndex >= 0 && currentSlotIndex < slots.length) {
    nextIndex = (currentSlotIndex + 1) % slots.length;
  } else {
    const upcomingIndex = slots.findIndex((lesson) => lesson.date >= referenceDateStr);
    nextIndex = upcomingIndex >= 0 ? upcomingIndex : 0;
  }

  const lesson = slots[nextIndex];
  return {
    lesson,
    slotKey: `${lesson.date}|${lesson.start_time.slice(0, 5)}`,
    slotIndex: nextIndex,
    totalSlots: slots.length,
  };
}
