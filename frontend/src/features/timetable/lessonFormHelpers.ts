import { ClassItem, Lesson, Teacher } from '../../types';
import { computeAdjustedEndTime } from '../../utils/timeSlots';

export function mapClassModeToLessonMode(classMode?: string | null): 'online' | 'offline' {
  if (!classMode) return 'offline';
  const norm = classMode.toLowerCase().trim();
  if (norm === 'online') return 'online';
  if (norm === 'offline') return 'offline';
  return 'offline';
}

export function filterActiveClassesForScheduling(classes: ClassItem[]): ClassItem[] {
  return classes.filter((c) => {
    if (c.deleted_at) return false;
    if (c.status !== 'active') return false;
    if (c.name.toLowerCase().includes('trash')) return false;
    const studentCount = c.student_ids && c.student_ids.length > 0
      ? c.student_ids.length
      : (c.student_count || 0);
    return studentCount > 0;
  });
}

export function filterActiveTeachersForScheduling(teachers: Teacher[]): Teacher[] {
  return teachers.filter(
    (t) => !t.deleted_at && t.status !== 'inactive' && !t.full_name.toLowerCase().includes('trash'),
  );
}

export function getAvailableTeachersForClass(
  selectedClass: Pick<ClassItem, 'teacher_ids'> | null | undefined,
  activeTeachers: Teacher[],
): Teacher[] {
  if (!selectedClass) return [];
  const classTeacherIds = selectedClass.teacher_ids || [];
  return activeTeachers.filter((teacher) => classTeacherIds.includes(teacher.id));
}

export function resolveClassSelectionChange(
  newClassId: string,
  classes: ClassItem[],
  activeClasses: ClassItem[] = [],
) {
  const selectedClass =
    classes.find((c) => String(c.id) === String(newClassId))
    || activeClasses.find((c) => String(c.id) === String(newClassId));
  const assignedSubjectIds = selectedClass?.subject_ids || [];
  const assignedTeacherIds = selectedClass?.teacher_ids || [];

  return {
    selectedClass,
    class_id: newClassId,
    subject_id: assignedSubjectIds.length > 0 ? String(assignedSubjectIds[0]) : '',
    teacher_id: assignedTeacherIds.length > 0 ? String(assignedTeacherIds[0]) : '',
    location: selectedClass?.location || '',
    mode: mapClassModeToLessonMode(selectedClass?.mode),
  };
}

export function buildInitialLessonForm(params: {
  date: string;
  startTime?: string;
  endTime?: string;
}) {
  const startTime = params.startTime || '08:00';
  const endTime = params.endTime || computeAdjustedEndTime(startTime, undefined, 90);
  return {
    class_id: '',
    subject_id: '',
    teacher_id: '',
    date: params.date,
    start_time: startTime,
    end_time: endTime,
    periods: '',
    mode: mapClassModeToLessonMode(undefined),
    location: '',
    online_link: '',
    notes: '',
    status: 'scheduled',
  };
}

export function buildInheritedLessonForm(params: {
  sourceLesson: Lesson;
  classes: ClassItem[];
  activeClasses?: ClassItem[];
  date?: string;
  onlineLink?: string;
  notes?: string;
  status?: string;
}) {
  const { sourceLesson, classes, activeClasses = [] } = params;
  const sourceClass =
    classes.find((c) => c.id === sourceLesson.class_id)
    || activeClasses.find((c) => c.id === sourceLesson.class_id);
  const inheritedSubjectId = sourceLesson.subject_id || sourceClass?.subject_ids?.[0];
  const inheritedTeacherId = sourceLesson.teacher_id || sourceClass?.teacher_ids?.[0];
  const inheritedMode = mapClassModeToLessonMode(sourceLesson.mode || sourceClass?.mode);
  const inheritedLocation = sourceLesson.location || sourceClass?.location || '';

  return {
    class_id: String(sourceLesson.class_id),
    subject_id: inheritedSubjectId ? String(inheritedSubjectId) : '',
    teacher_id: inheritedTeacherId ? String(inheritedTeacherId) : '',
    date: params.date ?? sourceLesson.date,
    start_time: sourceLesson.start_time.slice(0, 5),
    end_time: sourceLesson.end_time.slice(0, 5),
    periods:
      sourceLesson.periods !== undefined && sourceLesson.periods !== null
        ? String(sourceLesson.periods)
        : '',
    mode: inheritedMode,
    location: inheritedLocation,
    online_link: params.onlineLink ?? (sourceLesson.online_link || ''),
    notes: params.notes ?? (sourceLesson.notes || ''),
    status: params.status ?? (sourceLesson.status || 'scheduled'),
  };
}
