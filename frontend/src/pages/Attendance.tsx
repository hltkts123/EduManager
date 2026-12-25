import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { UserCheck, Undo2, AlertTriangle, CheckCheck, CalendarClock, Check, RefreshCw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { Lesson, Student, Subject, ClassItem } from '../types';
import { useToast } from '../components/useToast';
import { ConfirmModal } from '../components/ConfirmModal';
import { usePermissions } from '../utils/permissions';
import { fetchAllPages } from '../utils/pagination';
import { getLocalTodayString } from '../utils/dateUtils';
import { formatClassName, formatDate } from '../utils/formatters';
import {
  buildLessonAbsenceNoticeText,
  copyAndOpenZaloChat,
  formatZaloActionFeedback,
} from '../utils/parentContact';
import { AttendanceDateBar } from '../features/attendance/AttendanceLessonSidebar';
import {
  AttendanceDayLessonList,
  AttendanceMap,
  DayLessonFilter,
} from '../features/attendance/AttendanceDayLessonList';
import {
  computeWeekDayDotStatus,
  type WeekDaySummary,
} from '../features/attendance/attendanceStatusUtils';
import type { AttendanceLockStatus, SaveIndicatorState } from '../features/attendance/AttendanceStudentTable';

type AttendanceBacklogSummary = {
  total_lessons: number;
  total_days: number;
  oldest_date: string | null;
  newest_date: string | null;
  dates: Array<{ date: string; lesson_count: number }>;
};

const isIsoDateParam = (value: string | null): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));

export const Attendance: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialLessonId = searchParams.get('lesson_id');
  const initialDateParam = searchParams.get('date');

  const { toast } = useToast();
  const { can } = usePermissions();
  const canManageAttendance = can('MANAGE_ATTENDANCE');

  const [todayStr, setTodayStr] = useState<string>(() => getLocalTodayString());
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    isIsoDateParam(initialDateParam) ? initialDateParam : getLocalTodayString(),
  );
  const [backlog, setBacklog] = useState<AttendanceBacklogSummary | null>(null);
  const [isBacklogConfirmOpen, setIsBacklogConfirmOpen] = useState(false);

  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [weekLessons, setWeekLessons] = useState<Lesson[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [lessonsError, setLessonsError] = useState<string | null>(null);
  const [lessonsReloadTick, setLessonsReloadTick] = useState(0);

  const [studentsByLesson, setStudentsByLesson] = useState<Record<number, Student[]>>({});
  const [attendanceByLesson, setAttendanceByLesson] = useState<Record<number, AttendanceMap>>({});
  const [lockStatusByLesson, setLockStatusByLesson] = useState<Record<number, AttendanceLockStatus | null>>({});
  const [saveStateByLesson, setSaveStateByLesson] = useState<Record<number, SaveIndicatorState>>({});
  const [saveErrorByLesson, setSaveErrorByLesson] = useState<Record<number, string | null>>({});

  const [dayFilter, setDayFilter] = useState<DayLessonFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedLessonIds, setCollapsedLessonIds] = useState<Set<number>>(() => new Set());
  const [focusedLessonId, setFocusedLessonId] = useState<number | null>(() =>
    initialLessonId ? Number(initialLessonId) : null,
  );

  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [isBulkPresentConfirmOpen, setIsBulkPresentConfirmOpen] = useState(false);
  const [resetTargetLessonId, setResetTargetLessonId] = useState<number | null>(null);
  const [bulkUndo, setBulkUndo] = useState<{
    action: 'mark_present';
    label: string;
    snapshots: Array<Record<string, any>>;
  } | null>(null);
  const [isUndoingBulk, setIsUndoingBulk] = useState(false);

  const attendanceByLessonRef = useRef<Record<number, AttendanceMap>>({});
  const lastConfirmedByLessonRef = useRef<Record<number, AttendanceMap>>({});
  const pendingRetryByLessonRef = useRef<Record<number, AttendanceMap>>({});
  const saveQueueByLessonRef = useRef<Map<number, Promise<void>>>(new Map());
  const bulkUndoTimerRef = useRef<number | null>(null);
  const activeRequestId = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    const refreshToday = () => {
      const latest = getLocalTodayString();
      setTodayStr((prev) => (prev === latest ? prev : latest));
    };
    window.addEventListener('focus', refreshToday);
    document.addEventListener('visibilitychange', refreshToday);
    return () => {
      mountedRef.current = false;
      activeRequestId.current += 1;
      if (bulkUndoTimerRef.current !== null) {
        window.clearTimeout(bulkUndoTimerRef.current);
      }
      window.removeEventListener('focus', refreshToday);
      document.removeEventListener('visibilitychange', refreshToday);
    };
  }, []);

  // 1a. Load reference metadata once on mount
  useEffect(() => {
    let isMounted = true;
    const loadMetadata = async () => {
      try {
        const [allClasses, fetchedStudents, fetchedSubjects] = await Promise.all([
          fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit, include_deleted: true })),
          fetchAllPages(({ skip, limit }) => api.students.list({ skip, limit, include_deleted: false })),
          fetchAllPages(({ skip, limit }) => api.subjects.list({ skip, limit, include_deleted: false })),
        ]);
        if (!isMounted) return;
        setClasses(allClasses);
        setAllStudents(fetchedStudents);
        setSubjects(fetchedSubjects);
      } catch (err: any) {
        if (isMounted) {
          toast(err?.message || 'Lỗi khi khởi tạo danh mục điểm danh', 'error');
        }
      }
    };
    void loadMetadata();
    return () => {
      isMounted = false;
    };
  }, [toast]);

  // 1b. Resolve initialLessonId independently
  useEffect(() => {
    if (!initialLessonId) return;
    let isMounted = true;
    api.lessons.get(Number(initialLessonId))
      .then((initialLesson) => {
        if (initialLesson && initialLesson.date && isMounted) {
          const lessonDate = String(initialLesson.date).slice(0, 10);
          setSelectedDate(lessonDate);
          setFocusedLessonId(initialLesson.id);
        }
      })
      .catch(() => {
        // Keep current date if initialLessonId does not exist
      });
    return () => {
      isMounted = false;
    };
  }, [initialLessonId]);

  useEffect(() => {
    if (isIsoDateParam(initialDateParam)) {
      setSelectedDate(initialDateParam);
      setFocusedLessonId(null);
    }
  }, [initialDateParam]);

  const refreshBacklog = useCallback(() => {
    void api.attendance.getBacklog()
      .then((res) => {
        if (mountedRef.current) setBacklog(res);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshBacklog();
  }, [lessonsReloadTick, refreshBacklog]);

  const [weekStart, weekEnd] = useMemo(() => {
    if (!selectedDate) return ['', ''];
    const [y, m, d] = selectedDate.split('-').map(Number);
    const current = new Date(y, m - 1, d);
    const day = current.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const mon = new Date(current);
    mon.setDate(current.getDate() + diffToMonday);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return [
      `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`,
      `${sun.getFullYear()}-${String(sun.getMonth() + 1).padStart(2, '0')}-${String(sun.getDate()).padStart(2, '0')}`,
    ];
  }, [selectedDate]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const studentByIdMap = useMemo(() => new Map(allStudents.map((s) => [s.id, s])), [allStudents]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  useEffect(() => {
    if (!weekStart || !weekEnd) return;
    let isMounted = true;
    api.lessons.list({ start_date: weekStart, end_date: weekEnd })
      .then((data: Lesson[]) => {
        if (!isMounted) return;
        setWeekLessons(data || []);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [weekStart, weekEnd, lessonsReloadTick]);

  const weekDays = useMemo<WeekDaySummary[]>(() => {
    if (!weekStart) return [];
    const [y, m, d] = weekStart.split('-').map(Number);
    const mon = new Date(y, m - 1, d);
    const labels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const now = new Date();
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const lessonsByDay = new Map<string, Lesson[]>();
    weekLessons.forEach((les) => {
      const bucket = lessonsByDay.get(les.date);
      if (bucket) bucket.push(les);
      else lessonsByDay.set(les.date, [les]);
    });

    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(mon);
      day.setDate(mon.getDate() + i);
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const dayLessons = lessonsByDay.get(iso) || [];
      return {
        iso,
        dayNumber: day.getDate(),
        month: day.getMonth() + 1,
        label: labels[i],
        count: dayLessons.length,
        isToday: iso === todayStr,
        isSelected: iso === selectedDate,
        dotStatus: computeWeekDayDotStatus(iso, dayLessons, todayStr, nowHHMM, classMap),
      };
    });
  }, [weekStart, weekLessons, todayStr, selectedDate, classMap]);

  // 2. Load all lessons for selectedDate + inline attendance & lock status in parallel
  useEffect(() => {
    if (!selectedDate) {
      setLessons([]);
      setStudentsByLesson({});
      setAttendanceByLesson({});
      setLockStatusByLesson({});
      attendanceByLessonRef.current = {};
      lastConfirmedByLessonRef.current = {};
      return;
    }

    const reqId = ++activeRequestId.current;
    let isMounted = true;
    const isCurrent = () => isMounted && reqId === activeRequestId.current;

    const loadAllForDate = async () => {
      try {
        setLoadingLessons(true);
        setLessonsError(null);
        const data = await api.lessons.list({ date: selectedDate });
        if (!isCurrent()) return;

        const fetchedLessons: Lesson[] = data || [];
        fetchedLessons.sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
        setLessons(fetchedLessons);

        if (fetchedLessons.length === 0) {
          setStudentsByLesson({});
          setAttendanceByLesson({});
          setLockStatusByLesson({});
          attendanceByLessonRef.current = {};
          lastConfirmedByLessonRef.current = {};
          return;
        }

        const perLessonResults = await Promise.all(
          fetchedLessons.map(async (les) => {
            const [stsInitial, existingAtt, lockStatus] = await Promise.all([
              api.lessons.getStudents(les.id).catch(() => [] as Student[]),
              api.attendance.getByLesson(les.id).catch(() => [] as any[]),
              api.attendance.getLockStatus(les.id).catch(() => null),
            ]);

            let sts = stsInitial;
            if ((!sts || sts.length === 0) && les.makeup_for_lesson_id == null) {
              sts = await api.classes.getStudents(les.class_id, false).catch(() => [] as Student[]);
            }

            const roster = [...(sts || [])].filter((s: Student) => !s.deleted_at);
            const existingIds = (existingAtt || []).map((a: any) => a.student_id);
            const missingIds = existingIds.filter((id: number) => !roster.some((s) => s.id === id));
            if (missingIds.length > 0) {
              const extras = await Promise.all(missingIds.map((id: number) => api.students.get(id).catch(() => null)));
              extras.forEach((st) => {
                if (st && !st.deleted_at) roster.push(st);
              });
            }

            const attMap: AttendanceMap = {};
            roster.forEach((st: Student) => {
              const rec = (existingAtt || []).find((a: any) => a.student_id === st.id);
              attMap[st.id] = rec
                ? { status: rec.status, notes: rec.notes || '' }
                : { status: 'unmarked', notes: '' };
            });

            return { lessonId: les.id, roster, attMap, lockStatus };
          }),
        );

        if (!isCurrent()) return;

        const nextStudents: Record<number, Student[]> = {};
        const nextAttendance: Record<number, AttendanceMap> = {};
        const nextConfirmed: Record<number, AttendanceMap> = {};
        const nextLocks: Record<number, AttendanceLockStatus | null> = {};

        perLessonResults.forEach(({ lessonId, roster, attMap, lockStatus }) => {
          nextStudents[lessonId] = roster;
          nextAttendance[lessonId] = attMap;
          nextConfirmed[lessonId] = { ...attMap };
          nextLocks[lessonId] = lockStatus;
        });

        attendanceByLessonRef.current = nextAttendance;
        lastConfirmedByLessonRef.current = nextConfirmed;
        setStudentsByLesson(nextStudents);
        setAttendanceByLesson(nextAttendance);
        setLockStatusByLesson(nextLocks);
        setSaveStateByLesson({});
        setSaveErrorByLesson({});
      } catch (err: any) {
        if (!isCurrent()) return;
        const msg = err?.message || 'Lỗi khi tải danh sách buổi học trong ngày';
        setLessonsError(msg);
        toast(msg, 'error');
        setLessons([]);
      } finally {
        if (isCurrent()) {
          setLoadingLessons(false);
        }
      }
    };

    void loadAllForDate();
    return () => {
      isMounted = false;
    };
  }, [selectedDate, lessonsReloadTick, toast]);

  // Fast fallback roster hydration from metadata if a lesson card opens before metadata settles
  useEffect(() => {
    if (lessons.length === 0 || allStudents.length === 0) return;
    setStudentsByLesson((prev) => {
      let changed = false;
      const next = { ...prev };
      lessons.forEach((les) => {
        if (next[les.id] && next[les.id].length > 0) return;
        const cls = classMap.get(les.class_id);
        const candidateIds = les.student_ids && les.student_ids.length > 0
          ? les.student_ids
          : les.makeup_for_lesson_id == null
          ? cls?.student_ids || []
          : [];
        if (candidateIds.length > 0) {
          const resolved = candidateIds
            .map((id) => studentByIdMap.get(id))
            .filter((s): s is Student => Boolean(s && !s.deleted_at));
          if (resolved.length > 0) {
            next[les.id] = resolved;
            changed = true;
          }
        }
      });
      return changed ? next : prev;
    });
  }, [lessons, allStudents.length, classMap, studentByIdMap]);

  // Ensure linked initialLessonId is expanded and scrolled into view once loaded
  useEffect(() => {
    if (!initialLessonId || loadingLessons) return;
    const targetId = Number(initialLessonId);
    if (!lessons.some((l) => l.id === targetId)) return;
    setFocusedLessonId(targetId);
    setCollapsedLessonIds((prev) => {
      if (!prev.has(targetId)) return prev;
      const next = new Set(prev);
      next.delete(targetId);
      return next;
    });
    const el = document.getElementById(`attendance-lesson-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [initialLessonId, lessons, loadingLessons]);

  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    setCollapsedLessonIds(new Set());
    setFocusedLessonId(null);
    if (initialLessonId || searchParams.get('date')) {
      setSearchParams({}, { replace: true });
    }
  };

  const shiftSelectedDate = (offset: number) => {
    const [year, month, day] = selectedDate.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + offset);
    const nextDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    handleDateChange(nextDate);
  };

  const isLessonEditingDisabled = useCallback((lessonId: number) => {
    if (!canManageAttendance) return true;
    const les = lessons.find((l) => l.id === lessonId);
    if (!les) return true;
    const cls = classMap.get(les.class_id);
    const lock = lockStatusByLesson[lessonId];
    return (
      les.status === 'cancelled'
      || les.status === 'rescheduled'
      || Boolean(les.date && les.date > todayStr)
      || cls?.deleted_at != null
      || Boolean(lock && !lock.can_edit)
    );
  }, [canManageAttendance, classMap, lessons, lockStatusByLesson, todayStr]);

  // Per-lesson serialized save queue with rollback & live week-dot sync
  const enqueueLessonSave = useCallback((lessonId: number, nextMap: AttendanceMap) => {
    const snapshot = { ...nextMap };
    pendingRetryByLessonRef.current[lessonId] = snapshot;

    const saveRequest = async () => {
      if (mountedRef.current) {
        setSaveStateByLesson((prev) => ({ ...prev, [lessonId]: 'saving' }));
        setSaveErrorByLesson((prev) => ({ ...prev, [lessonId]: null }));
      }
      try {
        const records = Object.entries(snapshot).map(([studentId, data]) => ({
          student_id: Number(studentId),
          status: data.status,
          notes: data.notes,
        }));

        await api.attendance.saveBulk({ lesson_id: lessonId, records });
        if (!mountedRef.current) return;

        lastConfirmedByLessonRef.current[lessonId] = snapshot;
        if (pendingRetryByLessonRef.current[lessonId] === snapshot) {
          delete pendingRetryByLessonRef.current[lessonId];
        }
        setSaveStateByLesson((prev) => ({ ...prev, [lessonId]: 'saved' }));
        setSaveErrorByLesson((prev) => ({ ...prev, [lessonId]: null }));

        const markedCount = records.filter((record) => record.status !== 'unmarked').length;
        setLessons((current) => current.map((lesson) => (
          lesson.id === lessonId
            ? { ...lesson, attendance_count: markedCount, attendance_recorded: markedCount > 0 }
            : lesson
        )));
        setWeekLessons((current) => current.map((lesson) => (
          lesson.id === lessonId
            ? { ...lesson, attendance_count: markedCount, attendance_recorded: markedCount > 0 }
            : lesson
        )));
        refreshBacklog();
        window.dispatchEvent(new CustomEvent('attendance-updated', { detail: { lessonId } }));
        window.dispatchEvent(new Event('notifications-updated'));
      } catch (err: any) {
        if (!mountedRef.current) return;
        const msg = err?.message || 'Lỗi tự động lưu điểm danh';
        const rollback = { ...(lastConfirmedByLessonRef.current[lessonId] || {}) };
        attendanceByLessonRef.current[lessonId] = rollback;
        setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: rollback }));
        setSaveStateByLesson((prev) => ({ ...prev, [lessonId]: 'error' }));
        setSaveErrorByLesson((prev) => ({ ...prev, [lessonId]: msg }));
        toast(msg, 'error');
      }
    };

    const prevChain = saveQueueByLessonRef.current.get(lessonId) || Promise.resolve();
    const nextChain = prevChain.catch(() => undefined).then(saveRequest);
    saveQueueByLessonRef.current.set(lessonId, nextChain);
    return nextChain;
  }, [refreshBacklog, toast]);

  const handleStatusChange = useCallback((lessonId: number, studentId: number, status: string) => {
    if (isLessonEditingDisabled(lessonId)) return;
    const currentLessonMap = attendanceByLessonRef.current[lessonId] || {};
    const prevEntry = currentLessonMap[studentId] || { status: 'unmarked', notes: '' };
    const nextStatus = prevEntry.status === status ? 'unmarked' : status;
    const updatedLessonMap: AttendanceMap = {
      ...currentLessonMap,
      [studentId]: { ...prevEntry, status: nextStatus },
    };
    attendanceByLessonRef.current = {
      ...attendanceByLessonRef.current,
      [lessonId]: updatedLessonMap,
    };
    setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: updatedLessonMap }));
    setFocusedLessonId(lessonId);
    void enqueueLessonSave(lessonId, updatedLessonMap);
  }, [enqueueLessonSave, isLessonEditingDisabled]);

  const handleNotesChange = useCallback((lessonId: number, studentId: number, notes: string) => {
    if (isLessonEditingDisabled(lessonId)) return;
    const currentLessonMap = attendanceByLessonRef.current[lessonId] || {};
    const prevEntry = currentLessonMap[studentId] || { status: 'unmarked', notes: '' };
    const updatedLessonMap: AttendanceMap = {
      ...currentLessonMap,
      [studentId]: { ...prevEntry, notes },
    };
    attendanceByLessonRef.current = {
      ...attendanceByLessonRef.current,
      [lessonId]: updatedLessonMap,
    };
    setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: updatedLessonMap }));
  }, [isLessonEditingDisabled]);

  const handleNotesBlur = useCallback((lessonId: number) => {
    if (isLessonEditingDisabled(lessonId)) return;
    const currentMap = attendanceByLessonRef.current[lessonId] || {};
    void enqueueLessonSave(lessonId, currentMap);
  }, [enqueueLessonSave, isLessonEditingDisabled]);

  const handleMarkLessonPresentAll = useCallback((lessonId: number) => {
    if (isLessonEditingDisabled(lessonId)) return;
    const roster = studentsByLesson[lessonId] || [];
    if (roster.length === 0) return;

    const currentLessonMap = attendanceByLessonRef.current[lessonId] || {};
    const updatedLessonMap: AttendanceMap = { ...currentLessonMap };
    let changed = 0;

    roster.forEach((st) => {
      const current = updatedLessonMap[st.id] || { status: 'unmarked', notes: '' };
      if (!current.status || current.status === 'unmarked') {
        updatedLessonMap[st.id] = { ...current, status: 'present' };
        changed += 1;
      }
    });

    if (changed === 0) {
      toast('Tất cả học sinh trong ca này đã được điểm danh.', 'info');
      return;
    }

    attendanceByLessonRef.current = {
      ...attendanceByLessonRef.current,
      [lessonId]: updatedLessonMap,
    };
    setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: updatedLessonMap }));
    setFocusedLessonId(lessonId);
    void enqueueLessonSave(lessonId, updatedLessonMap);
  }, [enqueueLessonSave, isLessonEditingDisabled, studentsByLesson, toast]);

  const handleResetLessonAttendance = useCallback((lessonId: number) => {
    if (isLessonEditingDisabled(lessonId)) return;
    const roster = studentsByLesson[lessonId] || [];
    if (roster.length === 0) return;

    const currentLessonMap = attendanceByLessonRef.current[lessonId] || {};
    const updatedLessonMap: AttendanceMap = {};
    roster.forEach((st) => {
      updatedLessonMap[st.id] = {
        status: 'unmarked',
        notes: currentLessonMap[st.id]?.notes || '',
      };
    });

    attendanceByLessonRef.current = {
      ...attendanceByLessonRef.current,
      [lessonId]: updatedLessonMap,
    };
    setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: updatedLessonMap }));
    void enqueueLessonSave(lessonId, updatedLessonMap);
    toast('Đã đặt lại điểm danh ca học về Chưa ĐD.', 'success');
  }, [enqueueLessonSave, isLessonEditingDisabled, studentsByLesson, toast]);

  const bulkEligibleLessons = useMemo(() => {
    return lessons.filter((lesson) => {
      const cls = classMap.get(lesson.class_id);
      return lesson.status !== 'cancelled'
        && lesson.status !== 'rescheduled'
        && lesson.date <= todayStr
        && cls?.deleted_at == null;
    });
  }, [classMap, lessons, todayStr]);

  const showBulkUndoBanner = useCallback((label: string, snapshots: Array<Record<string, any>>) => {
    if (bulkUndoTimerRef.current !== null) {
      window.clearTimeout(bulkUndoTimerRef.current);
    }
    setBulkUndo({ action: 'mark_present', label, snapshots });
    bulkUndoTimerRef.current = window.setTimeout(() => {
      bulkUndoTimerRef.current = null;
      setBulkUndo(null);
    }, 10_000);
  }, []);

  const runBulkDayPresent = useCallback(async () => {
    if (!canManageAttendance || isBulkUpdating) return;
    if (bulkEligibleLessons.length === 0) {
      toast('Không có buổi học phù hợp để thao tác hàng loạt.', 'info');
      return;
    }

    setIsBulkUpdating(true);
    try {
      const res = await api.attendance.bulkDay({ date: selectedDate, action: 'mark_present' });
      if (!mountedRef.current) return;
      setLessonsReloadTick((t) => t + 1);
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));

      const label = `Đã điểm danh Có mặt ${res.updated_students_count} lượt HS (${res.updated_lessons_count} buổi).`;
      toast(label, 'success');

      if (Array.isArray(res.undo_snapshots) && res.undo_snapshots.length > 0) {
        showBulkUndoBanner(label, res.undo_snapshots);
      }
    } catch (err: any) {
      if (mountedRef.current) {
        toast(err?.message || 'Lỗi khi thực hiện thao tác hàng loạt.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setIsBulkUpdating(false);
      }
    }
  }, [bulkEligibleLessons.length, canManageAttendance, isBulkUpdating, selectedDate, showBulkUndoBanner, toast]);

  const runBulkBacklogAction = useCallback(async () => {
    if (!canManageAttendance || isBulkUpdating || !backlog || backlog.total_lessons === 0) return;

    setIsBulkUpdating(true);
    try {
      const res = await api.attendance.bulkBacklog({ action: 'mark_present' });
      if (!mountedRef.current) return;
      setLessonsReloadTick((t) => t + 1);
      refreshBacklog();
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));

      const label = `Đã điểm danh Có mặt ${res.updated_students_count} lượt HS (${res.updated_lessons_count} buổi tồn đọng).`;
      toast(label, 'success');

      if (Array.isArray(res.undo_snapshots) && res.undo_snapshots.length > 0) {
        showBulkUndoBanner(label, res.undo_snapshots);
      }
    } catch (err: any) {
      if (mountedRef.current) {
        toast(err?.message || 'Lỗi khi xử lý hàng loạt các buổi tồn đọng.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setIsBulkUpdating(false);
      }
    }
  }, [backlog, canManageAttendance, isBulkUpdating, refreshBacklog, showBulkUndoBanner, toast]);

  const handleUndoBulkDay = useCallback(async () => {
    if (!bulkUndo || isUndoingBulk) return;
    if (bulkUndoTimerRef.current !== null) {
      window.clearTimeout(bulkUndoTimerRef.current);
      bulkUndoTimerRef.current = null;
    }
    const payload = bulkUndo;
    setBulkUndo(null);
    setIsUndoingBulk(true);
    try {
      await api.attendance.undoBulkDay({ action: payload.action, snapshots: payload.snapshots });
      if (!mountedRef.current) return;
      setLessonsReloadTick((t) => t + 1);
      refreshBacklog();
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));
      toast('Đã hoàn tác thao tác điểm danh hàng loạt.', 'success');
    } catch (err: any) {
      if (mountedRef.current) {
        setBulkUndo(payload);
        toast(err?.message || 'Không thể hoàn tác thao tác hàng loạt.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setIsUndoingBulk(false);
      }
    }
  }, [bulkUndo, isUndoingBulk, refreshBacklog, toast]);

  const handleCopyZaloNotice = useCallback(async (
    lesson: Lesson,
    student: Student,
    status: 'absent' | 'late' | 'excused',
    notes: string,
  ) => {
    const cls = classMap.get(lesson.class_id);
    const classTitle = formatClassName(cls?.name || lesson.class_name) || `Lớp #${lesson.class_id}`;
    const text = buildLessonAbsenceNoticeText({
      studentName: student.full_name,
      studentCode: student.code,
      parentName: student.parent_name,
      className: classTitle,
      dateStr: formatDate(lesson.date),
      startTime: lesson.start_time,
      endTime: lesson.end_time,
      status,
      notes,
    });
    const result = await copyAndOpenZaloChat(text, student.parent_phone);
    const feedback = formatZaloActionFeedback(result, `phụ huynh em ${student.full_name}`, student.parent_phone);
    toast(feedback.message, feedback.type);
  }, [classMap, toast]);

  const resetLessonObj = resetTargetLessonId
    ? lessons.find((l) => l.id === resetTargetLessonId)
    : null;
  const resetLessonTitle = resetLessonObj
    ? formatClassName(classMap.get(resetLessonObj.class_id)?.name || resetLessonObj.class_name) || `Lớp #${resetLessonObj.class_id}`
    : '';

  return (
    <div className="space-y-4">
      {/* Compact Single-Row Header + Inline Backlog Pill + Day-Wide Bulk Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h1 className="text-xl font-black text-slate-900 dark:text-[#f4f7ff] flex items-center gap-2 shrink-0">
            <UserCheck className="w-6 h-6 text-blue-600" aria-hidden="true" />
            Điểm danh
          </h1>

          {backlog && backlog.total_lessons > 0 && (
            <div
              role="status"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/90 px-3 py-1 text-xs text-amber-950 shadow-2xs dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-100"
              title={`Còn ${backlog.total_lessons} buổi học đã kết thúc chưa điểm danh xong (${backlog.total_days} ngày${backlog.oldest_date && backlog.newest_date ? `: ${formatDate(backlog.oldest_date)} – ${formatDate(backlog.newest_date)}` : ''})`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span className="font-bold">
                Tồn {backlog.total_lessons} buổi chưa ĐD
              </span>
              {backlog.newest_date && (
                <button
                  type="button"
                  onClick={() => handleDateChange(backlog.newest_date!)}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100/80 transition cursor-pointer dark:border-amber-700 dark:bg-[#1b2740] dark:text-amber-200 dark:hover:bg-[#243454]"
                  title={`Chuyển tới ngày gần nhất còn buổi chưa điểm danh (${formatDate(backlog.newest_date)})`}
                >
                  <CalendarClock className="h-3 w-3" aria-hidden="true" />
                  <span>{formatDate(backlog.newest_date)}</span>
                </button>
              )}
              {canManageAttendance && (
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={() => setIsBacklogConfirmOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-50 transition cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3" aria-hidden="true" />
                  <span>{isBulkUpdating ? 'Đang xử lý...' : 'Xử lý nhanh'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {canManageAttendance && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsBulkPresentConfirmOpen(true)}
              disabled={loadingLessons || isBulkUpdating || bulkEligibleLessons.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300 dark:hover:bg-emerald-950/60 cursor-pointer"
              title="Đánh dấu Có mặt cho các học sinh chưa điểm danh trong ngày"
            >
              {isBulkUpdating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>Có mặt cả ngày</span>
            </button>
          </div>
        )}
      </div>

      {/* Expanded Full-Width Date Selector & 7-Day Status Strip */}
      <AttendanceDateBar
        selectedDate={selectedDate}
        todayStr={todayStr}
        weekDays={weekDays}
        onDateChange={handleDateChange}
        onShiftDate={shiftSelectedDate}
      />

      {/* Full-Width All-in-One Grouped Lesson List (Mode 2) */}
      <AttendanceDayLessonList
        selectedDate={selectedDate}
        todayStr={todayStr}
        lessons={lessons}
        loadingLessons={loadingLessons}
        lessonsError={lessonsError}
        onRetryLessons={() => setLessonsReloadTick((t) => t + 1)}
        classMap={classMap}
        subjectMap={subjectMap}
        studentsByLesson={studentsByLesson}
        attendanceByLesson={attendanceByLesson}
        lockStatusByLesson={lockStatusByLesson}
        saveStateByLesson={saveStateByLesson}
        saveErrorByLesson={saveErrorByLesson}
        canManageAttendance={canManageAttendance}
        dayFilter={dayFilter}
        onDayFilterChange={setDayFilter}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        collapsedLessonIds={collapsedLessonIds}
        onToggleCollapse={(lessonId) => {
          setCollapsedLessonIds((prev) => {
            const next = new Set(prev);
            if (next.has(lessonId)) next.delete(lessonId);
            else next.add(lessonId);
            return next;
          });
        }}
        onCollapseAllDone={(doneIds) => {
          setCollapsedLessonIds(new Set(doneIds));
        }}
        onExpandAll={() => {
          setCollapsedLessonIds(new Set());
        }}
        focusedLessonId={focusedLessonId}
        onStatusChange={handleStatusChange}
        onNotesChange={handleNotesChange}
        onNotesBlur={handleNotesBlur}
        onMarkLessonPresentAll={handleMarkLessonPresentAll}
        onRequestResetLesson={(lessonId) => setResetTargetLessonId(lessonId)}
        onRetryLessonSave={(lessonId) => {
          const retryMap = pendingRetryByLessonRef.current[lessonId];
          if (retryMap) {
            attendanceByLessonRef.current[lessonId] = { ...retryMap };
            setAttendanceByLesson((prev) => ({ ...prev, [lessonId]: { ...retryMap } }));
            void enqueueLessonSave(lessonId, retryMap);
          }
        }}
        onCopyZaloNotice={(lesson, student, status, notes) => {
          void handleCopyZaloNotice(lesson, student, status, notes);
        }}
      />

      {/* 10s Floating Undo Bar for Bulk-Day Actions */}
      {bulkUndo && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-blue-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 shadow-xl dark:border-[#405070] dark:bg-[#1b2740] dark:text-slate-100">
          <span>{bulkUndo.label}</span>
          <button
            type="button"
            disabled={isUndoingBulk}
            onClick={() => void handleUndoBulkDay()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Hoàn tác
          </button>
        </div>
      )}

      {/* Confirmation modal for resetting a lesson's attendance */}
      <ConfirmModal
        isOpen={resetTargetLessonId !== null}
        title={`Đặt lại điểm danh lớp ${resetLessonTitle}?`}
        message="Toàn bộ trạng thái điểm danh của buổi học này sẽ được đưa về Chưa ĐD và tính lại học phí tự động (nếu có)."
        confirmText="Xác nhận đặt lại"
        isDestructive={true}
        onConfirm={() => {
          const targetId = resetTargetLessonId;
          setResetTargetLessonId(null);
          if (targetId !== null) handleResetLessonAttendance(targetId);
        }}
        onClose={() => setResetTargetLessonId(null)}
      />

      {/* Confirmation modal for day-wide bulk attendance */}
      <ConfirmModal
        isOpen={isBulkPresentConfirmOpen}
        title={`Điểm danh Có mặt cả ngày (${bulkEligibleLessons.length} buổi)?`}
        message={`Hệ thống sẽ đánh dấu "Có mặt" cho các học sinh CHƯA ĐIỂM DANH trong ${bulkEligibleLessons.length} buổi học hợp lệ của ngày này. Học sinh đã chấm Vắng / Muộn / Phép được giữ nguyên.`}
        confirmText="Xác nhận điểm danh"
        onConfirm={() => {
          setIsBulkPresentConfirmOpen(false);
          void runBulkDayPresent();
        }}
        onClose={() => setIsBulkPresentConfirmOpen(false)}
      />

      <ConfirmModal
        isOpen={isBacklogConfirmOpen}
        title={`Xử lý hàng loạt ${backlog?.total_lessons || 0} buổi tồn đọng?`}
        message={`Hệ thống sẽ đánh dấu "Có mặt" cho các học sinh CHƯA ĐIỂM DANH trong ${backlog?.total_lessons || 0} buổi học đã kết thúc (${backlog?.oldest_date ? formatDate(backlog.oldest_date) : ''} – ${backlog?.newest_date ? formatDate(backlog.newest_date) : ''}). Trạng thái Vắng / Muộn / Có phép đã chấm được giữ nguyên và có thể Hoàn tác ngay sau khi chạy.`}
        confirmText="Xác nhận Có mặt tất cả"
        onConfirm={() => {
          setIsBacklogConfirmOpen(false);
          void runBulkBacklogAction();
        }}
        onClose={() => setIsBacklogConfirmOpen(false)}
      />
    </div>
  );
};

export default Attendance;
