import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api } from '../../../api/client';
import { Lesson, ClassItem, Teacher, Subject, Student } from '../../../types';
import { useToast } from '../../../components/useToast';
import { formatClassName } from '../../../utils/formatters';
import { fetchAllPages } from '../../../utils/pagination';
import { sortLessonsChronologically } from '../../../utils/timeSlots';
import { getSubjectColor } from '../../../utils/subjectColors';
import {
  filterActiveClassesForScheduling,
  filterActiveTeachersForScheduling,
} from '../lessonFormHelpers';

/**
 * A makeup lesson is the attended occurrence of its original lesson.
 *
 * The API normally returns this effective state already. Keep the same small
 * normalization in the timetable client as a safety net for an already-open
 * backend/packaged build that may still return only the makeup attendance.
 * This does not copy attendance records or change tuition data; it only makes
 * the original timetable card display as completed.
 */
function applyMakeupAttendanceToOriginals(items: Lesson[]): Lesson[] {
  const makeupAttendance = new Map<number, number>();

  for (const lesson of items) {
    if (lesson.makeup_for_lesson_id == null) continue;

    const count = Math.max(lesson.attendance_count ?? 0, lesson.attendance_recorded ? 1 : 0);
    if (count <= 0) continue;

    const current = makeupAttendance.get(lesson.makeup_for_lesson_id) ?? 0;
    makeupAttendance.set(lesson.makeup_for_lesson_id, Math.max(current, count));
  }

  return items.map((lesson) => {
    if (lesson.makeup_for_lesson_id != null) return lesson;

    const makeupCount = makeupAttendance.get(lesson.id) ?? 0;
    const ownCount = Math.max(lesson.attendance_count ?? 0, lesson.attendance_recorded ? 1 : 0);
    if (makeupCount <= ownCount) return lesson;

    return {
      ...lesson,
      attendance_count: makeupCount,
      attendance_recorded: true,
    };
  });
}

export interface UseTimetableDataOptions {
  startDate?: string;
  endDate?: string;
  skipLessons?: boolean;
  skipStudents?: boolean;
}

export function useTimetableData(options: UseTimetableDataOptions = {}) {
  const { startDate, endDate, skipLessons = false, skipStudents = false } = options;
  const { toast } = useToast();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(false);
  const dataRequestGeneration = useRef(0);
  const metadataLoadedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      dataRequestGeneration.current += 1;
    };
  }, []);

  const loadData = useCallback(async (forceMetadata = false) => {
    const requestGeneration = ++dataRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === dataRequestGeneration.current;
    try {
      if (isCurrentRequest()) {
        setLoading(true);
        setError(null);
      }
      const needMetadata = forceMetadata || !metadataLoadedRef.current;
      const lessonPromise = skipLessons
        ? Promise.resolve<Lesson[]>([])
        : api.lessons.list({
            ...(startDate ? { start_date: startDate } : {}),
            ...(endDate ? { end_date: endDate } : {}),
          });

      if (needMetadata) {
        const [lesRes, allClasses, allTeachers, allSubjects, allStudents] = await Promise.all([
          lessonPromise,
          fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit, include_deleted: false })),
          fetchAllPages(({ skip, limit }) => api.teachers.list({ skip, limit, include_deleted: false })),
          fetchAllPages(({ skip, limit }) => api.subjects.list({ skip, limit, include_deleted: false })),
          skipStudents
            ? Promise.resolve<Student[]>([])
            : fetchAllPages(({ skip, limit }) => api.students.list({ skip, limit, include_deleted: false })),
        ]);
        if (!isCurrentRequest()) return;
        metadataLoadedRef.current = true;
        if (!skipLessons) {
          const normalizedLessons = applyMakeupAttendanceToOriginals(lesRes || []);
          setLessons(sortLessonsChronologically(normalizedLessons));
        }
        setClasses(allClasses);
        setTeachers(allTeachers);
        setSubjects(allSubjects);
        if (!skipStudents) {
          setStudents(allStudents);
        }
      } else {
        const lesRes = await lessonPromise;
        if (!isCurrentRequest()) return;
        if (!skipLessons) {
          const normalizedLessons = applyMakeupAttendanceToOriginals(lesRes || []);
          setLessons(sortLessonsChronologically(normalizedLessons));
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Lỗi khi tải thời khóa biểu';
      if (isCurrentRequest()) {
        setError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [endDate, skipLessons, skipStudents, startDate, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Filter classes for scheduling dropdowns: must be active, not deleted, not trash, and have at least 1 valid student
  const activeClasses = useMemo(() => filterActiveClassesForScheduling(classes), [classes]);

  const activeTeachers = useMemo(() => filterActiveTeachersForScheduling(teachers), [teachers]);


  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Helper: Get Teacher and Color
  const getTeacher = useCallback((teacherId?: number) => {
    return teacherId != null ? teacherMap.get(teacherId) : undefined;
  }, [teacherMap]);

  const getClassName = useCallback((classId?: number) => {
    const c = classId != null ? classMap.get(classId) : undefined;
    if (!c) return classId ? `Lớp #${classId}` : '';
    const cleanName = formatClassName(c.name);
    return cleanName + (c.deleted_at ? ' (Đã xóa)' : '');
  }, [classMap]);

  const getTeacherName = useCallback((teacherId?: number) => {
    const t = getTeacher(teacherId);
    if (!t) return 'Chưa phân công GV';
    return t.full_name + (t.deleted_at ? ' (Đã xóa)' : '');
  }, [getTeacher]);

  return {
    // states
    lessons, setLessons,
    classes, setClasses,
    teachers, setTeachers,
    subjects, setSubjects,
    students,
    loading,
    error,
    // actions
    loadData,
    // computed
    activeClasses,
    activeTeachers,
    // helpers
    getTeacher,
    getSubjectColor: (subjectId?: number) => {
      const subject = subjectId != null ? subjectMap.get(subjectId) : undefined;
      return getSubjectColor(subjectId, subject?.calendar_color);
    },
    getClassName,
    getTeacherName,
  };
}
