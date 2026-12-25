import { useState, useMemo, useCallback } from 'react';
import { Lesson, ClassItem, Teacher, Subject, Student } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { MultiSelectOption } from '../../../components/MultiSelectFilter';
import { SortDirection } from '../../../components/SortDropdown';
import { TimetableSortField } from '../../../pages/Timetable';
import { compareLessonsChronologically, parseTimeToSeconds } from '../../../utils/timeSlots';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';

export type TimetableQuickFilter = 'all' | 'unassigned' | 'unattended' | 'conflicts' | 'makeup';

interface UseTimetableFiltersParams {
  lessons: Lesson[];
  classes: ClassItem[];
  teachers: Teacher[];
  subjects: Subject[];
  students: Student[];
  activeClasses: ClassItem[];
  activeTeachers: Teacher[];
  conflictLessonIds?: Set<number>;
}

export const useTimetableFilters = ({
  lessons,
  classes,
  teachers,
  subjects,
  students,
  activeClasses: _activeClasses,
  activeTeachers: _activeTeachers,
  conflictLessonIds,
}: UseTimetableFiltersParams) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<TimetableQuickFilter>('all');
  const [selectedClassIds, setSelectedClassIds] = useState<number[]>([]);
  const [selectedGrades, setSelectedGrades] = useState<(number | string)[]>([]);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<number[]>([]);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<(number | string)[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedModes, setSelectedModes] = useState<string[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');

  const [sortField, setSortField] = useState<TimetableSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const handleHeaderSort = (field: TimetableSortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else {
      setSortField(null);
      setSortDirection('asc');
    }
  };

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Map classId -> Set<studentId> để tra cứu ghi danh lớp trong O(1)
  const classStudentSetMap = useMemo(() => {
    const map = new Map<number, Set<number>>();
    classes.forEach((c) => {
      map.set(c.id, new Set(c.student_ids || []));
    });
    return map;
  }, [classes]);

  // Single-pass aggregation across lessons so dropdown counts stay O(N) instead of O(N*M).
  const lessonCounts = useMemo(() => {
    const byClass = new Map<number, number>();
    const byGrade = new Map<number, number>();
    let noGrade = 0;
    const bySubject = new Map<number, number>();
    const byTeacher = new Map<number, number>();
    let noTeacher = 0;
    const byStatus = new Map<string, number>();
    const byMode = new Map<string, number>();
    const byStudent = new Map<number, number>();

    for (const lesson of lessons) {
      if (lesson.class_id != null) {
        byClass.set(lesson.class_id, (byClass.get(lesson.class_id) ?? 0) + 1);
      }

      const cls = lesson.class_id != null ? classMap.get(lesson.class_id) : undefined;
      const clsGrades = (cls?.grades || []).map(Number);
      if (clsGrades.length === 0) {
        noGrade += 1;
      } else {
        const seenGrades = new Set<number>();
        for (const grade of clsGrades) {
          if (!seenGrades.has(grade)) {
            seenGrades.add(grade);
            byGrade.set(grade, (byGrade.get(grade) ?? 0) + 1);
          }
        }
      }

      if (lesson.subject_id != null) {
        bySubject.set(lesson.subject_id, (bySubject.get(lesson.subject_id) ?? 0) + 1);
      }

      if (!lesson.teacher_id) {
        noTeacher += 1;
      } else {
        byTeacher.set(lesson.teacher_id, (byTeacher.get(lesson.teacher_id) ?? 0) + 1);
      }

      if (lesson.status) {
        byStatus.set(lesson.status, (byStatus.get(lesson.status) ?? 0) + 1);
      }

      if (lesson.mode) {
        byMode.set(lesson.mode, (byMode.get(lesson.mode) ?? 0) + 1);
      }

      // Same 2-tier student attribution as isStudentInLesson.
      const snapshotIds = lesson.student_ids || [];
      if (snapshotIds.length > 0) {
        const counted = new Set<number>();
        for (const studentId of snapshotIds) {
          if (!counted.has(studentId)) {
            counted.add(studentId);
            byStudent.set(studentId, (byStudent.get(studentId) ?? 0) + 1);
          }
        }
        if (lesson.makeup_for_lesson_id == null && lesson.class_id !== undefined) {
          const classStudents = classStudentSetMap.get(lesson.class_id);
          if (classStudents) {
            for (const studentId of classStudents) {
              if (!counted.has(studentId)) {
                counted.add(studentId);
                byStudent.set(studentId, (byStudent.get(studentId) ?? 0) + 1);
              }
            }
          }
        }
      } else if (lesson.makeup_for_lesson_id == null && lesson.class_id !== undefined) {
        const classStudents = classStudentSetMap.get(lesson.class_id);
        if (classStudents) {
          for (const studentId of classStudents) {
            byStudent.set(studentId, (byStudent.get(studentId) ?? 0) + 1);
          }
        }
      }
    }

    return {
      byClass,
      byGrade,
      noGrade,
      bySubject,
      byTeacher,
      noTeacher,
      byStatus,
      byMode,
      byStudent,
    };
  }, [lessons, classMap, classStudentSetMap]);

  const classOptions = useMemo(() => {
    return classes
      .filter((cls) => !cls.deleted_at)
      .map((cls) => ({
        value: cls.id,
        label: formatClassName(cls.name),
        subLabel: cls.code,
        count: lessonCounts.byClass.get(cls.id) ?? 0,
      }));
  }, [classes, lessonCounts]);

  const gradeOptions = useMemo(() => {
    const list: MultiSelectOption<number | string>[] = Array.from({ length: 12 }, (_, i) => i + 1).map((g) => ({
      value: g,
      label: `Khối ${g}`,
      count: lessonCounts.byGrade.get(g) ?? 0,
    }));
    if (lessonCounts.noGrade > 0) {
      list.push({ value: 'none', label: 'Chưa phân khối', count: lessonCounts.noGrade });
    }
    return list;
  }, [lessonCounts]);

  const subjectOptions = useMemo(() => {
    return subjects
      .filter((s) => !s.deleted_at)
      .map((sbj) => ({
        value: sbj.id,
        label: sbj.name,
        count: lessonCounts.bySubject.get(sbj.id) ?? 0,
      }));
  }, [subjects, lessonCounts]);

  const teacherOptions = useMemo(() => {
    const list: MultiSelectOption<number | string>[] = teachers
      .filter((t) => !t.deleted_at)
      .map((t) => ({
        value: t.id,
        label: t.full_name,
        subLabel: t.code,
        count: lessonCounts.byTeacher.get(t.id) ?? 0,
      }));
    if (lessonCounts.noTeacher > 0) {
      list.push({ value: 'none', label: 'Chưa phân công', count: lessonCounts.noTeacher });
    }
    return list;
  }, [teachers, lessonCounts]);

  const statusOptions = useMemo(() => [
    { value: 'scheduled', label: 'Dự kiến', count: lessonCounts.byStatus.get('scheduled') ?? 0 },
    { value: 'completed', label: 'Đã học', count: lessonCounts.byStatus.get('completed') ?? 0 },
    { value: 'cancelled', label: 'Đã hủy', count: lessonCounts.byStatus.get('cancelled') ?? 0 },
    { value: 'rescheduled', label: 'Học bù/Đổi lịch', count: lessonCounts.byStatus.get('rescheduled') ?? 0 },
  ], [lessonCounts]);

  const modeOptions = useMemo(() => [
    { value: 'offline', label: 'Học trực tiếp', count: lessonCounts.byMode.get('offline') ?? 0 },
    { value: 'online', label: 'Học online', count: lessonCounts.byMode.get('online') ?? 0 },
  ], [lessonCounts]);

  // Đối soát học sinh - ca học (2 tầng):
  // 1. Gán trực tiếp qua snapshot LessonStudent (lesson.student_ids).
  // 2. Ca học bù chỉ dành cho học sinh được chỉ định, không mở rộng theo lớp.
  // 3. Ca thường: khớp nếu học sinh đang ghi danh active trong lớp của ca học.
  const isStudentInLesson = useCallback((studentId: number, lesson: Lesson): boolean => {
    if (lesson.student_ids && lesson.student_ids.length > 0) {
      if (lesson.student_ids.includes(studentId)) return true;
      if (lesson.makeup_for_lesson_id != null) return false;
    } else if (lesson.makeup_for_lesson_id != null) {
      // Ca bù không có snapshot phân công: không thể xác định người học, loại để an toàn
      return false;
    }
    const classStudents = lesson.class_id !== undefined ? classStudentSetMap.get(lesson.class_id) : undefined;
    return !!classStudents && classStudents.has(studentId);
  }, [classStudentSetMap]);

  const studentOptions = useMemo<MultiSelectOption<number>[]>(() => {
    return students
      .filter((s) => !s.deleted_at)
      .map((st) => ({
        value: st.id,
        label: st.full_name,
        subLabel: st.code,
        count: lessonCounts.byStudent.get(st.id) ?? 0,
      }));
  }, [students, lessonCounts]);

  const quickFilterCounts = useMemo(() => {
    let unassigned = 0;
    let unattended = 0;
    let conflicts = 0;
    let makeup = 0;
    for (const lesson of lessons) {
      if (lesson.status !== 'cancelled' && lesson.status !== 'rescheduled') {
        if (!lesson.teacher_id) unassigned += 1;
        const isAttended = Boolean(lesson.attendance_recorded || (lesson.attendance_count ?? 0) > 0);
        if (!isAttended && lesson.status !== 'completed') unattended += 1;
      }
      if (conflictLessonIds?.has(lesson.id)) conflicts += 1;
      if (lesson.makeup_for_lesson_id != null) makeup += 1;
    }
    return {
      total: lessons.length,
      unassigned,
      unattended,
      conflicts,
      makeup,
    };
  }, [lessons, conflictLessonIds]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (quickFilter !== 'all') count++;
    if (selectedClassIds.length > 0) count++;
    if (selectedGrades.length > 0) count++;
    if (selectedSubjectIds.length > 0) count++;
    if (selectedTeacherIds.length > 0) count++;
    if (selectedStatuses.length > 0) count++;
    if (selectedModes.length > 0) count++;
    if (selectedStudentIds.length > 0) count++;
    if (filterDateFrom || filterDateTo) count++;
    return count;
  }, [
    quickFilter,
    selectedClassIds,
    selectedGrades,
    selectedSubjectIds,
    selectedTeacherIds,
    selectedStatuses,
    selectedModes,
    selectedStudentIds,
    filterDateFrom,
    filterDateTo,
  ]);

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setQuickFilter('all');
    setSelectedClassIds([]);
    setSelectedGrades([]);
    setSelectedSubjectIds([]);
    setSelectedTeacherIds([]);
    setSelectedStatuses([]);
    setSelectedModes([]);
    setSelectedStudentIds([]);
    setFilterDateFrom('');
    setFilterDateTo('');
  };

  const selectedClassSet = useMemo(() => new Set(selectedClassIds), [selectedClassIds]);
  const selectedSubjectSet = useMemo(() => new Set(selectedSubjectIds), [selectedSubjectIds]);
  const selectedStatusSet = useMemo(() => new Set(selectedStatuses), [selectedStatuses]);
  const selectedModeSet = useMemo(() => new Set(selectedModes), [selectedModes]);
  const normalizedSearch = normalizeVietnameseSearch(searchQuery);

  const filterLesson = useCallback((l: Lesson) => {
    const cls = l.class_id != null ? classMap.get(l.class_id) : undefined;
    const teacher = l.teacher_id != null ? teacherMap.get(l.teacher_id) : undefined;
    const subject = l.subject_id != null ? subjectMap.get(l.subject_id) : undefined;
    const matchesSearch =
      normalizedSearch === '' ||
      matchesVietnameseSearch(
        [
          cls?.code,
          formatClassName(cls?.name),
          teacher?.code,
          teacher?.full_name,
          subject?.name,
          l.location,
          l.notes,
        ]
          .filter(Boolean)
          .join(' '),
        normalizedSearch,
      );

    const matchesClass = selectedClassSet.size === 0 || (l.class_id !== undefined && selectedClassSet.has(l.class_id));
    const matchesSubject = selectedSubjectSet.size === 0 || (l.subject_id !== undefined && selectedSubjectSet.has(l.subject_id));
    const matchesTeacher =
      selectedTeacherIds.length === 0 ||
      selectedTeacherIds.some((id) => (id === 'none' ? !l.teacher_id : l.teacher_id === Number(id)));
    const matchesStatus = selectedStatusSet.size === 0 || (l.status !== undefined && selectedStatusSet.has(l.status));
    const matchesMode = selectedModeSet.size === 0 || (l.mode !== undefined && selectedModeSet.has(l.mode));
    // OR logic giữa các học sinh được chọn; AND với các bộ lọc khác
    const matchesStudent =
      selectedStudentIds.length === 0 || selectedStudentIds.some((id) => isStudentInLesson(id, l));

    let matchesGrade = true;
    if (selectedGrades.length > 0) {
      const clsGrades = (cls?.grades || []).map(Number);
      matchesGrade = selectedGrades.some((g) => {
        if (g === 'none') return clsGrades.length === 0;
        return clsGrades.includes(Number(g));
      });
    }

    let matchesDate = true;
    if (filterDateFrom) matchesDate = matchesDate && l.date >= filterDateFrom;
    if (filterDateTo) matchesDate = matchesDate && l.date <= filterDateTo;

    let matchesQuick = true;
    if (quickFilter === 'unassigned') {
      matchesQuick = !l.teacher_id && l.status !== 'cancelled' && l.status !== 'rescheduled';
    } else if (quickFilter === 'unattended') {
      const isAttended = Boolean(l.attendance_recorded || (l.attendance_count ?? 0) > 0);
      matchesQuick = !isAttended && l.status !== 'completed' && l.status !== 'cancelled' && l.status !== 'rescheduled';
    } else if (quickFilter === 'conflicts') {
      matchesQuick = Boolean(conflictLessonIds?.has(l.id));
    } else if (quickFilter === 'makeup') {
      matchesQuick = l.makeup_for_lesson_id != null;
    }

    return (
      matchesSearch &&
      matchesQuick &&
      matchesClass &&
      matchesSubject &&
      matchesTeacher &&
      matchesStatus &&
      matchesMode &&
      matchesStudent &&
      matchesGrade &&
      matchesDate
    );
  }, [
    classMap,
    teacherMap,
    subjectMap,
    normalizedSearch,
    quickFilter,
    conflictLessonIds,
    selectedClassSet,
    selectedSubjectSet,
    selectedTeacherIds,
    selectedStatusSet,
    selectedModeSet,
    selectedStudentIds,
    selectedGrades,
    filterDateFrom,
    filterDateTo,
    isStudentInLesson,
  ]);

  const getTeacherName = useCallback((teacherId?: number | null | undefined) => {
    const t = teacherId != null ? teacherMap.get(teacherId) : undefined;
    if (!t) return 'Chưa phân công GV';
    return t.full_name + (t.deleted_at ? ' (Đã xóa)' : '');
  }, [teacherMap]);

  const getClassName = useCallback((classId?: number | null | undefined) => {
    const c = classId != null ? classMap.get(classId) : undefined;
    if (!c) return classId ? `#${classId}` : '';
    const cleanName = formatClassName(c.name);
    return `${cleanName}${c.deleted_at ? ' (Đã xóa)' : ''}`;
  }, [classMap]);

  const compareLessons = useCallback((a: Lesson, b: Lesson) => {
    const tieBreak = (a.id ?? 0) - (b.id ?? 0);
    if (!sortField) {
      return compareLessonsChronologically(a, b);
    }

    if (sortField === 'start_time') {
      const secA = parseTimeToSeconds(a.start_time);
      const secB = parseTimeToSeconds(b.start_time);
      let comp = 0;
      if (secA !== null && secB !== null) {
        comp = secA - secB;
      } else if (secA !== null) {
        comp = -1;
      } else if (secB !== null) {
        comp = 1;
      }
      if (comp !== 0) return sortDirection === 'asc' ? comp : -comp;

      // Secondary tie-breaker for identical start_time: end_time ASC
      const endA = parseTimeToSeconds(a.end_time);
      const endB = parseTimeToSeconds(b.end_time);
      if (endA !== null && endB !== null && endA !== endB) {
        return endA - endB;
      }
      return tieBreak;
    }

    const isValEmpty = (val: any) =>
      val === null || val === undefined || (typeof val === 'string' && val.trim() === '');
    const getFieldVal = (l: Lesson) => {
      if (sortField === 'date') return l.date;
      if (sortField === 'student_count') return l.student_count ?? 0;
      if (sortField === 'class_name') return getClassName(l.class_id);
      if (sortField === 'subject_name') {
        return (l.subject_id != null ? subjectMap.get(l.subject_id)?.name : undefined) || '';
      }
      if (sortField === 'teacher_name') return getTeacherName(l.teacher_id);
      if (sortField === 'location') return l.location || '';
      if (sortField === 'status') return l.status;
      return '';
    };

    const valA = getFieldVal(a);
    const valB = getFieldVal(b);
    const emptyA = isValEmpty(valA);
    const emptyB = isValEmpty(valB);

    if (emptyA && emptyB) return tieBreak;
    if (emptyA) return 1;
    if (emptyB) return -1;

    let comp = 0;
    if (typeof valA === 'number' && typeof valB === 'number') {
      comp = valA - valB;
    } else {
      comp = String(valA || '').localeCompare(String(valB || ''), 'vi', { sensitivity: 'base', numeric: true });
    }
    if (comp !== 0) return sortDirection === 'asc' ? comp : -comp;

    // Tie-break same values (e.g. same date or teacher) with chronological order
    const chrono = compareLessonsChronologically(a, b);
    return chrono !== 0 ? chrono : tieBreak;
  }, [sortField, sortDirection, getClassName, subjectMap, getTeacherName]);

  return {
    searchQuery, setSearchQuery,
    quickFilter, setQuickFilter,
    quickFilterCounts,
    selectedClassIds, setSelectedClassIds,
    selectedGrades, setSelectedGrades,
    selectedSubjectIds, setSelectedSubjectIds,
    selectedTeacherIds, setSelectedTeacherIds,
    selectedStatuses, setSelectedStatuses,
    selectedModes, setSelectedModes,
    selectedStudentIds, setSelectedStudentIds,
    filterDateFrom, setFilterDateFrom,
    filterDateTo, setFilterDateTo,
    sortField, setSortField,
    sortDirection, setSortDirection,
    handleHeaderSort,
    classOptions,
    gradeOptions,
    subjectOptions,
    teacherOptions,
    statusOptions,
    modeOptions,
    studentOptions,
    activeFilterCount,
    handleClearAllFilters,
    filterLesson,
    compareLessons,
  };
};
