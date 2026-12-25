import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeftRight, RefreshCw, Undo2 } from 'lucide-react';
import { api } from '../api/client';
import { getStorageItem, setStorageItem } from '../utils/safeStorage';
import { Lesson } from '../types';
import { useToast } from '../components/useToast';
import { ImportModal, FieldDefinition } from '../components/ImportModal';
import { BulkToolbar } from '../components/BulkToolbar';
import { BulkEditModal } from '../features/timetable/components/BulkEditModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { Modal } from '../components/Modal';
import { useRowSelection } from '../hooks/useRowSelection';
import { usePermissions } from '../utils/permissions';
import { formatClassName, formatDate } from '../utils/formatters';
import { getLocalTodayString, parseLocalDate, shiftMonthSafe, toLocalDateString } from '../utils/dateUtils';
import { SortOption } from '../components/SortDropdown';
import { useTimetableData } from '../features/timetable/hooks/useTimetableData';
import { useTimetableFilters } from '../features/timetable/hooks/useTimetableFilters';
import { useLessonForm } from '../features/timetable/hooks/useLessonForm';
import {
  TimetableToolbar,
  WeekView,
  DayView,
  DayLayoutMode,
  ResourceTargetMeta,
  MonthView,
  TimetableListView,
  LessonFormModal,
  LessonDeleteModal,
  ScopeConfirmModal,
  LessonQuickMenu,
  HolidayCancelModal,
  CopyWeekModal,
} from '../features/timetable/components';
import {
  computeLessonConflicts,
  getConflictNavigationSlots,
  pickNextConflictTarget,
  TimetableTimeRangeMode,
} from '../features/timetable/conflictDetection';
import { exportWeekScheduleToExcel, printWeekSchedule } from '../features/timetable/weekExport';
import {
  DEFAULT_TIMETABLE_PROPERTIES,
  TIMETABLE_PROPERTY_DEFINITIONS,
  TIMETABLE_PROPERTY_STORAGE_KEY,
  TimetablePropertyKey,
  TimetableViewMode,
} from '../features/timetable/propertyVisibility';
import { loadTimetableSlotOrder, swapLessonSlotOrder } from '../features/timetable/slotOrder';

const lessonImportFields: FieldDefinition[] = [
  { key: 'class_name', label: 'Lớp học', required: true, aliases: ['lớp', 'tên lớp', 'class', 'class name'] },
  { key: 'teacher_name', label: 'Giáo viên', aliases: ['giáo viên', 'thầy cô', 'teacher', 'teacher name'] },
  { key: 'subject_name', label: 'Môn học', aliases: ['môn', 'môn học', 'subject'] },
  { key: 'date', label: 'Ngày học', type: 'date', required: true, aliases: ['ngày', 'ngày học', 'date'] },
  { key: 'start_time', label: 'Giờ bắt đầu', required: true, aliases: ['giờ bắt đầu', 'bắt đầu', 'start', 'start time'] },
  { key: 'end_time', label: 'Giờ kết thúc', required: true, aliases: ['giờ kết thúc', 'kết thúc', 'end', 'end time'] },
  { key: 'location', label: 'Phòng học', aliases: ['phòng', 'phòng học', 'location', 'room'] },
  { key: 'mode', label: 'Hình thức', aliases: ['hình thức', 'mode', 'online/offline'] },
  { key: 'notes', label: 'Ghi chú', aliases: ['ghi chú', 'notes'] },
];

export type TimetableSortField =
  | 'date'
  | 'start_time'
  | 'class_name'
  | 'student_count'
  | 'subject_name'
  | 'teacher_name'
  | 'location'
  | 'status';

const TIMETABLE_SORT_OPTIONS: SortOption<TimetableSortField>[] = [
  {
    key: 'date',
    label: 'Ngày học',
    ascShort: 'Cũ → Mới',
    descShort: 'Mới → Cũ',
    ascLabel: 'Từ trước đến nay (Tăng dần)',
    descLabel: 'Từ nay về trước (Giảm dần)',
  },
  {
    key: 'start_time',
    label: 'Giờ học',
    ascShort: 'Sớm → Muộn',
    descShort: 'Muộn → Sớm',
    ascLabel: 'Từ sáng đến tối (Tăng dần)',
    descLabel: 'Từ tối về sáng (Giảm dần)',
  },
  {
    key: 'class_name',
    label: 'Lớp học',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'student_count',
    label: 'Sĩ số',
    ascShort: 'Ít → Nhiều',
    descShort: 'Nhiều → Ít',
    ascLabel: 'Sĩ số tăng dần',
    descLabel: 'Sĩ số giảm dần',
  },
  {
    key: 'subject_name',
    label: 'Môn học',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'teacher_name',
    label: 'Giáo viên',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'location',
    label: 'Địa điểm',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'status',
    label: 'Trạng thái',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
];

const getInitialPropertyVisibility = (): Record<TimetableViewMode, TimetablePropertyKey[]> => {
  const fallback = { ...DEFAULT_TIMETABLE_PROPERTIES };
  if (typeof window === 'undefined') return fallback;

  try {
    const stored = JSON.parse(getStorageItem(TIMETABLE_PROPERTY_STORAGE_KEY) || '{}') as Partial<Record<TimetableViewMode, TimetablePropertyKey[]>>;
    const validKeys = new Set(TIMETABLE_PROPERTY_DEFINITIONS.map((property) => property.key));
    return (Object.keys(fallback) as TimetableViewMode[]).reduce((result, mode) => {
      const storedKeys = stored[mode];
      result[mode] = Array.isArray(storedKeys)
        ? storedKeys.filter((key): key is TimetablePropertyKey => validKeys.has(key))
        : fallback[mode];
      return result;
    }, {} as Record<TimetableViewMode, TimetablePropertyKey[]>);
  } catch {
    return fallback;
  }
};

const TIMETABLE_TIMERANGE_STORAGE_KEY = 'edumanager.timetable.timeRangeMode';

const getInitialTimeRangeMode = (): TimetableTimeRangeMode => {
  if (typeof window === 'undefined') return 'auto';
  return getStorageItem(TIMETABLE_TIMERANGE_STORAGE_KEY) === 'full' ? 'full' : 'auto';
};

export const Timetable: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const { toast, clearToasts } = useToast();
  const { can, canImport } = usePermissions();
  const canManageAcademic = can('MANAGE_ACADEMIC');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'week' | 'day' | 'month' | 'list'>(() => {
    const v = searchParams.get('view');
    return v === 'day' || v === 'week' || v === 'month' || v === 'list' ? v : 'week';
  });
  const [currentDate, setCurrentDate] = useState<Date>(() => {
    const parsed = parseLocalDate(searchParams.get('date'));
    return parsed || new Date();
  });
  const [timeRangeMode, setTimeRangeMode] = useState<TimetableTimeRangeMode>(getInitialTimeRangeMode);
  const [dayLayoutMode, setDayLayoutMode] = useState<DayLayoutMode>('combined');
  const [quickMenu, setQuickMenu] = useState<{ lesson: Lesson; x: number; y: number } | null>(null);
  const [isHolidayCancelOpen, setIsHolidayCancelOpen] = useState(false);
  const [isHolidayCancelling, setIsHolidayCancelling] = useState(false);
  const [isCopyWeekOpen, setIsCopyWeekOpen] = useState(false);
  const [undoHolidayCancel, setUndoHolidayCancel] = useState<{
    date: string;
    cancelledCount: number;
    snapshots: Array<{ lesson_id: number; previous_status: string; previous_notes?: string | null }>;
  } | null>(null);
  const [isUndoingHoliday, setIsUndoingHoliday] = useState(false);
  const undoHolidayTimerRef = useRef<number | null>(null);

  // Date-windowed fetch for calendar views (3-month buffer centered on currentDate);
  // list mode fetches full list (or explicit user range).
  const fetchWindow = useMemo(() => {
    if (viewMode === 'list') return {};
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month + 2, 0);
    return {
      startDate: toLocalDateString(start),
      endDate: toLocalDateString(end),
    };
  }, [viewMode, currentDate]);

  const {
    lessons, setLessons,
    classes, setClasses,
    teachers, setTeachers,
    subjects,
    students,
    loading, error, loadData,
    activeClasses, activeTeachers,
    getTeacher, getSubjectColor,
    getClassName, getTeacherName,
  } = useTimetableData(fetchWindow);
  const [propertyVisibility, setPropertyVisibility] = useState<Record<TimetableViewMode, TimetablePropertyKey[]>>(getInitialPropertyVisibility);
  const [slotOrder, setSlotOrder] = useState<Record<string, number>>(loadTimetableSlotOrder);
  const [pendingSwap, setPendingSwap] = useState<{ lessonA: Lesson; lessonB: Lesson } | null>(null);
  const [swapScope, setSwapScope] = useState<'single' | 'following' | 'all'>('single');
  const [isSwapping, setIsSwapping] = useState(false);
  const [undoMove, setUndoMove] = useState<{
    lessonId: number;
    label?: string;
    isResourceChange?: boolean;
    previous: {
      date: string;
      start_time: string;
      end_time: string;
      teacher_id?: number | null;
      location?: string | null;
      mode?: string | null;
    };
    current: { date: string; start_time: string; end_time: string };
  } | null>(null);
  const [conflictNavIndex, setConflictNavIndex] = useState<number | null>(null);
  const [pendingScrollLessonId, setPendingScrollLessonId] = useState<number | null>(null);
  const [highlightedLessonId, setHighlightedLessonId] = useState<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const undoMoveTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (undoMoveTimerRef.current !== null) {
      window.clearTimeout(undoMoveTimerRef.current);
      undoMoveTimerRef.current = null;
    }
    if (undoHolidayTimerRef.current !== null) {
      window.clearTimeout(undoHolidayTimerRef.current);
      undoHolidayTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setStorageItem(TIMETABLE_TIMERANGE_STORAGE_KEY, timeRangeMode);
  }, [timeRangeMode]);

  const conflictMap = useMemo(() => computeLessonConflicts(lessons), [lessons]);
  const conflictLessonIds = useMemo(() => new Set(conflictMap.keys()), [conflictMap]);
  const conflictNavigationSlots = useMemo(
    () => getConflictNavigationSlots(lessons, conflictLessonIds),
    [lessons, conflictLessonIds],
  );

  useEffect(() => {
    setStorageItem(TIMETABLE_PROPERTY_STORAGE_KEY, JSON.stringify(propertyVisibility));
  }, [propertyVisibility]);

  const visibleProperties = propertyVisibility[viewMode];
  const handleVisiblePropertiesChange = (properties: TimetablePropertyKey[]) => {
    setPropertyVisibility((current) => ({ ...current, [viewMode]: properties }));
  };

  const {
    selectedIds, setSelectedIds,
    handleRowClick, handleSelectAll, isAllSelected,
  } = useRowSelection<Lesson>();
  const [isBulkDeleteConfirm, setIsBulkDeleteConfirm] = useState(false);

  const {
    searchQuery, setSearchQuery,
    quickFilter, setQuickFilter,
    quickFilterCounts,
    selectedClassIds, setSelectedClassIds,
    selectedGrades, setSelectedGrades,
    selectedSubjectIds, setSelectedSubjectIds,
    selectedTeacherIds, setSelectedTeacherIds,
    selectedStatuses, setSelectedStatuses,
    selectedModes, setSelectedModes,
    selectedStudentIds: filterSelectedStudentIds,
    setSelectedStudentIds: setFilterSelectedStudentIds,
    filterDateFrom, setFilterDateFrom,
    filterDateTo, setFilterDateTo,
    sortField, setSortField,
    sortDirection, setSortDirection,
    handleHeaderSort,
    classOptions, gradeOptions, subjectOptions, teacherOptions, statusOptions, modeOptions,
    studentOptions,
    activeFilterCount, handleClearAllFilters,
    filterLesson, compareLessons,
  } = useTimetableFilters({
    lessons, classes, teachers, subjects, students, activeClasses, activeTeachers, conflictLessonIds,
  });

  // Sync deep-link query params (e.g. /timetable?unassigned=1&date=2026-12-05)
  const queryUnassigned = searchParams.get('unassigned');
  const queryDate = searchParams.get('date');
  const queryView = searchParams.get('view');
  useEffect(() => {
    if (queryUnassigned === '1') {
      setQuickFilter('unassigned');
    }
    if (queryDate) {
      const parsed = parseLocalDate(queryDate);
      if (parsed) setCurrentDate(parsed);
    }
    if (queryView === 'day' || queryView === 'week' || queryView === 'month' || queryView === 'list') {
      setViewMode(queryView);
    }
  }, [queryUnassigned, queryDate, queryView, setQuickFilter]);

  // Scroll to jumped-to conflicting lesson after view/date switch finishes loading
  useEffect(() => {
    if (pendingScrollLessonId === null || loading) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-lesson-id="${pendingScrollLessonId}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      setHighlightedLessonId(pendingScrollLessonId);
      setPendingScrollLessonId(null);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedLessonId((current) => (current === pendingScrollLessonId ? null : current));
        highlightTimerRef.current = null;
      }, 2800);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pendingScrollLessonId, loading, viewMode, currentDate, lessons]);

  // Compute week days for current week (Monday to Sunday)
  const weekDays = useMemo(() => {
    const curr = new Date(currentDate);
    const day = curr.getDay();
    const diff = curr.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(curr.setDate(diff));

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      days.push(d);
    }
    return days;
  }, [currentDate]);

  // Compute month calendar cells (35 or 42 cells)
  const monthDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    let startDayOfWeek = firstDayOfMonth.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const days = [];
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      days.push({ date: d, isCurrentMonth: false });
    }
    for (let i = 1; i <= lastDayOfMonth.getDate(); i++) {
      const d = new Date(year, month, i);
      days.push({ date: d, isCurrentMonth: true });
    }
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(year, month + 1, i);
      days.push({ date: d, isCurrentMonth: false });
    }
    return days;
  }, [currentDate]);

  const handlePrev = () => {
    if (viewMode === 'month') {
      setCurrentDate((prev) => shiftMonthSafe(prev, -1));
      return;
    }
    const d = new Date(currentDate);
    if (viewMode === 'day') d.setDate(d.getDate() - 1);
    else if (viewMode === 'week') d.setDate(d.getDate() - 7);
    setCurrentDate(d);
  };

  const handleNext = () => {
    if (viewMode === 'month') {
      setCurrentDate((prev) => shiftMonthSafe(prev, 1));
      return;
    }
    const d = new Date(currentDate);
    if (viewMode === 'day') d.setDate(d.getDate() + 1);
    else if (viewMode === 'week') d.setDate(d.getDate() + 7);
    setCurrentDate(d);
  };

  // Prune selectedIds that are no longer visible under active filters or data window
  useEffect(() => {
    if (selectedIds.length === 0) return;
    const visibleIdSet = new Set(lessons.filter(filterLesson).map((l) => l.id));
    const pruned = selectedIds.filter((id) => visibleIdSet.has(id));
    if (pruned.length !== selectedIds.length) {
      setSelectedIds(pruned);
    }
  }, [lessons, filterLesson, selectedIds, setSelectedIds]);

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleMoveLesson = async (
    lesson: Lesson,
    date: string,
    startTime: string,
    endTime: string,
    resourceTarget?: ResourceTargetMeta,
  ) => {
    if (lesson.status === 'completed' || lesson.attendance_recorded || (lesson.attendance_count ?? 0) > 0) {
      toast('Không thể đổi lịch ca đã học hoặc đã điểm danh.', 'error');
      return;
    }

    const teacherChanged =
      resourceTarget?.type === 'teacher' && (lesson.teacher_id ?? null) !== resourceTarget.teacherId;
    const locationChanged =
      resourceTarget?.type === 'location' &&
      ((lesson.mode || 'offline') !== resourceTarget.mode ||
        (lesson.location || null) !== resourceTarget.location);
    const timeChanged =
      lesson.date !== date || lesson.start_time.slice(0, 5) !== startTime || lesson.end_time.slice(0, 5) !== endTime;

    if (!timeChanged && !teacherChanged && !locationChanged) {
      return;
    }

    const previousLesson = { ...lesson };
    const optimisticPatch: Partial<Lesson> = { date, start_time: startTime, end_time: endTime };
    if (resourceTarget?.type === 'teacher') {
      optimisticPatch.teacher_id = resourceTarget.teacherId ?? undefined;
    } else if (resourceTarget?.type === 'location') {
      optimisticPatch.mode = resourceTarget.mode;
      optimisticPatch.location = resourceTarget.location ?? undefined;
    }

    setLessons((currentLessons) => currentLessons.map((currentLesson) => (
      currentLesson.id === lesson.id ? { ...currentLesson, ...optimisticPatch } : currentLesson
    )));

    const scheduleUndo = (label: string, isResourceChange: boolean) => {
      setUndoMove({
        lessonId: lesson.id,
        label,
        isResourceChange,
        previous: {
          date: lesson.date,
          start_time: lesson.start_time.slice(0, 5),
          end_time: lesson.end_time.slice(0, 5),
          teacher_id: lesson.teacher_id ?? null,
          location: lesson.location ?? null,
          mode: lesson.mode || 'offline',
        },
        current: { date, start_time: startTime, end_time: endTime },
      });
      if (undoMoveTimerRef.current !== null) {
        window.clearTimeout(undoMoveTimerRef.current);
      }
      undoMoveTimerRef.current = window.setTimeout(() => {
        undoMoveTimerRef.current = null;
        setUndoMove((currentUndo) => currentUndo?.lessonId === lesson.id ? null : currentUndo);
      }, 10_000);
    };

    try {
      if (teacherChanged || locationChanged) {
        const changes: Record<string, unknown> = {
          ...(timeChanged ? { start_time: startTime, end_time: endTime } : {}),
        };
        if (resourceTarget?.type === 'teacher') {
          changes.teacher_id = resourceTarget.teacherId;
        } else if (resourceTarget?.type === 'location') {
          changes.mode = resourceTarget.mode;
          changes.location = resourceTarget.location;
        }
        await api.lessons.bulkUpdate({ lesson_ids: [lesson.id], changes });
        await loadData();
        const label =
          resourceTarget?.type === 'teacher'
            ? `Đã chuyển ca học sang ${resourceTarget.label}${timeChanged ? ` (${startTime}–${endTime})` : ''}.`
            : `Đã chuyển ca học sang ${resourceTarget?.label}${timeChanged ? ` (${startTime}–${endTime})` : ''}.`;
        scheduleUndo(label, true);
        toast(label, 'success');
        window.dispatchEvent(new Event('notifications-updated'));
        return;
      }

      const updatedLesson = await api.lessons.update(lesson.id, {
        date,
        start_time: startTime,
        end_time: endTime,
        update_scope: 'single',
      });
      setLessons((currentLessons) => currentLessons.map((currentLesson) => (
        currentLesson.id === lesson.id ? { ...currentLesson, ...updatedLesson } : currentLesson
      )));
      const moveLabel = `Đã chuyển ca học sang ${formatDate(new Date(`${date}T00:00:00`))}, ${startTime} - ${endTime}.`;
      scheduleUndo(moveLabel, false);
      toast(moveLabel, 'success');
    } catch (error: any) {
      setLessons((currentLessons) => currentLessons.map((currentLesson) => (
        currentLesson.id === lesson.id ? previousLesson : currentLesson
      )));
      toast(error?.message || 'Không thể đổi lịch ca học.', 'error');
    }
  };

  const handleUndoMove = async () => {
    const action = undoMove;
    if (!action) return;
    if (undoMoveTimerRef.current !== null) {
      window.clearTimeout(undoMoveTimerRef.current);
      undoMoveTimerRef.current = null;
    }
    setUndoMove(null);
    try {
      if (action.isResourceChange) {
        await api.lessons.bulkUpdate({
          lesson_ids: [action.lessonId],
          changes: {
            start_time: action.previous.start_time,
            end_time: action.previous.end_time,
            teacher_id: action.previous.teacher_id ?? null,
            location: action.previous.location ?? null,
            mode: action.previous.mode || 'offline',
          },
        });
        await loadData();
      } else {
        const restored = await api.lessons.update(action.lessonId, {
          date: action.previous.date,
          start_time: action.previous.start_time,
          end_time: action.previous.end_time,
          update_scope: 'single',
        });
        setLessons((currentLessons) => currentLessons.map((currentLesson) => (
          currentLesson.id === action.lessonId ? { ...currentLesson, ...restored } : currentLesson
        )));
      }
      window.dispatchEvent(new Event('notifications-updated'));
      toast('Đã hoàn tác thay đổi lịch học.', 'success');
    } catch (error: any) {
      setUndoMove(action);
      toast(error?.message || 'Không thể hoàn tác thay đổi lịch học.', 'error');
    }
  };

  const executeSwap = async (
    lessonA: Lesson,
    lessonB: Lesson,
    scope: 'single' | 'following' | 'all',
  ) => {
    setIsSwapping(true);
    try {
      const result = await api.lessons.swap({
        lesson_a_id: lessonA.id,
        lesson_b_id: lessonB.id,
        scope,
      });
      await loadData(true);
      setPendingSwap(null);
      toast(
        `Đã hoán đổi lịch (${result.swapped_count} buổi): ${getClassName(lessonA.class_id)} ↔ ${getClassName(lessonB.class_id)}.`,
        'success',
      );
    } catch (error: any) {
      toast(error?.message || 'Không thể hoán đổi lịch học.', 'error');
    } finally {
      setIsSwapping(false);
    }
  };

  const handleSwapLessons = async (
    lessonA: Lesson,
    lessonB: Lesson,
    isSameSlot: boolean,
    groupPeers: Lesson[],
  ) => {
    if (isSameSlot) {
      setSlotOrder((current) => swapLessonSlotOrder(current, lessonA, lessonB, groupPeers));
      toast(
        `Đã đổi vị trí hiển thị: ${getClassName(lessonA.class_id)} ↔ ${getClassName(lessonB.class_id)}.`,
        'success',
      );
      return;
    }

    const isProtected = (item: Lesson) =>
      item.status === 'completed' || Boolean(item.attendance_recorded) || (item.attendance_count ?? 0) > 0;
    if (isProtected(lessonA) || isProtected(lessonB)) {
      toast('Không thể hoán đổi lịch với ca đã hoàn thành hoặc đã điểm danh.', 'error');
      return;
    }

    if (lessonA.series_id || lessonB.series_id) {
      setSwapScope('single');
      setPendingSwap({ lessonA, lessonB });
      return;
    }

    await executeSwap(lessonA, lessonB, 'single');
  };


  const {
    isScopeConfirmOpen, setIsScopeConfirmOpen, executeSave,
    isFormOpen, isFormDirty, setIsFormDirty,
    editingLesson,
    deleteModalLesson, setDeleteModalLesson,
    deleteScope, setDeleteScope,
    classStudents,
    selectedStudentIds, setSelectedStudentIds,
    studentSearch, setStudentSearch,
    loadingStudents,
    recurrenceType, setRecurrenceType,
    repeatStartDate, setRepeatStartDate,
    repeatStartDateChanged,
    setRepeatStartDateChanged,
    repeatInterval, setRepeatInterval,
    repeatDays, setRepeatDays,
    endType, setEndType,
    repeatUntil, setRepeatUntil,
    repeatCount, setRepeatCount,
    updateScope, setUpdateScope,
    previewDates,
    isPreviewLoading,
    isSubmitting,
    isDeleting,
    formData, setFormData,
    scheduleConflicts,
    conflictLoading,
    handleClassChange,
    handleOpenCreate,
    handleOpenEdit,
    handleCloseLessonForm,
    handlePreviewRecurrence,
    handleSaveLesson,
    handleOpenDelete,
    handleDeleteLesson,
    handleBulkDelete,
    handleSyncStudents,
    isDuplicateMode,
    handleDuplicateLesson,
    handleDuplicateLessonAt,
    isMakeupMode,
    makeupForLesson,
    handleMakeupLesson,
    confirmDialog,
    closeConfirmDialog,
  } = useLessonForm({
    toast, clearToasts, loadData, selectedIds, setSelectedIds: setSelectedIds as any,
    lessons, classes, setClasses, setTeachers,
    currentDate, activeClasses, setIsBulkDeleteConfirm
  });

  // Export Excel
  const handleExportExcel = async () => {
    const selectedLessons = lessons.filter((l) => selectedIds.includes(l.id));
    const data = selectedLessons.map((l) => {
      const cls = classes.find((c) => c.id === l.class_id);
      const tch = getTeacher(l.teacher_id);
      const sbj = subjects.find((s) => s.id === l.subject_id);
      return {
        'Ngày học': formatDate(l.date),
        'Giờ bắt đầu': l.start_time.slice(0, 5),
        'Giờ kết thúc': l.end_time.slice(0, 5),
        'Lớp học': formatClassName(cls?.name) || '',
        'Môn học': sbj?.name || '',
        'Giáo viên': tch?.full_name || '',
        'Phòng học': l.location || '',
        'Hình thức': l.mode === 'online' ? 'Online' : 'Offline',
        'Trạng thái': l.status === 'completed' ? 'Đã học' : l.status === 'cancelled' ? 'Đã hủy' : l.status === 'rescheduled' ? 'Đã dời lịch' : 'Dự kiến',
        'Ghi chú': l.notes || '',
      };
    });
    const { exportRowsToXlsx } = await import('../utils/excelExport');
    await exportRowsToXlsx(data, `ThoiKhoaBieu_${getLocalTodayString()}.xlsx`, 'ThoiKhoaBieu');
    toast(`Đã xuất ${data.length} buổi học sang file Excel!`, 'success');
  };

  const getWeekOrVisibleLessons = () => {
    const filtered = lessons.filter(filterLesson);
    if (viewMode === 'day') {
      const target = toLocalDateString(currentDate);
      return filtered.filter((l) => l.date === target);
    }
    if (viewMode === 'week' && weekDays.length === 7) {
      const start = toLocalDateString(weekDays[0]);
      const end = toLocalDateString(weekDays[6]);
      return filtered.filter((l) => l.date >= start && l.date <= end);
    }
    return filtered;
  };

  const getWeekPrintTitle = () => {
    const teacherNote =
      selectedTeacherIds.length === 1
        ? ` — GV: ${getTeacherName(selectedTeacherIds[0] === 'none' ? undefined : Number(selectedTeacherIds[0]))}`
        : '';
    if (viewMode === 'day') {
      return `Lịch dạy ngày ${formatDate(currentDate)}${teacherNote}`;
    }
    if (viewMode === 'week' && weekDays.length === 7) {
      return `Thời khóa biểu tuần ${formatDate(weekDays[0])} – ${formatDate(weekDays[6])}${teacherNote}`;
    }
    return `Thời khóa biểu${teacherNote}`;
  };

  const handleExportWeek = async () => {
    const targetLessons = getWeekOrVisibleLessons();
    if (targetLessons.length === 0) {
      toast('Không có buổi học nào trong khung đang xem để xuất Excel.', 'info');
      return;
    }
    const count = await exportWeekScheduleToExcel({
      lessons: targetLessons,
      subjects,
      getClassName,
      getTeacherName,
      titleLabel: getWeekPrintTitle(),
      fileName: `LichTuan_${toLocalDateString(weekDays[0] || currentDate)}.xlsx`,
    });
    toast(`Đã xuất ${count} buổi học sang file Excel!`, 'success');
  };

  const handlePrintWeek = () => {
    const targetLessons = getWeekOrVisibleLessons();
    printWeekSchedule({
      lessons: targetLessons,
      subjects,
      getClassName,
      getTeacherName,
      titleLabel: getWeekPrintTitle(),
      subtitle: `Tổng cộng ${targetLessons.length} buổi học`,
    });
  };

  const handleQuickAssignTeacher = async (lesson: Lesson, teacherId: number | null) => {
    try {
      await api.lessons.bulkUpdate({
        lesson_ids: [lesson.id],
        changes: { teacher_id: teacherId },
      });
      await loadData();
      window.dispatchEvent(new Event('notifications-updated'));
      toast(
        teacherId ? `Đã đổi giáo viên sang ${getTeacherName(teacherId)}.` : 'Đã bỏ phân công giáo viên.',
        'success',
      );
    } catch (err: any) {
      toast(err?.message || 'Không thể đổi giáo viên cho buổi học này.', 'error');
    }
  };

  const handleQuickToggleCancel = async (lesson: Lesson) => {
    const nextStatus = lesson.status === 'cancelled' ? 'scheduled' : 'cancelled';
    try {
      await api.lessons.bulkUpdate({
        lesson_ids: [lesson.id],
        changes: { status: nextStatus },
      });
      await loadData();
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));
      toast(
        nextStatus === 'cancelled' ? 'Đã hủy buổi học.' : 'Đã khôi phục buổi học về Dự kiến.',
        'success',
      );
    } catch (err: any) {
      toast(err?.message || 'Không thể cập nhật trạng thái buổi học.', 'error');
    }
  };

  const handleHolidayCancelConfirm = async (date: string, reason: string) => {
    if (isHolidayCancelling) return;
    try {
      setIsHolidayCancelling(true);
      const res = await api.lessons.cancelDay({ date, reason: reason.trim() || undefined });
      setIsHolidayCancelOpen(false);
      await loadData(true);
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));

      const extraNote = res.skipped_protected_count > 0
        ? ` (giữ nguyên ${res.skipped_protected_count} buổi đã điểm danh)`
        : '';
      toast(`Đã hủy ${res.cancelled_count} buổi ngày ${formatDate(date)}${extraNote}.`, 'success');

      if (res.undo_snapshots.length > 0) {
        if (undoHolidayTimerRef.current !== null) {
          window.clearTimeout(undoHolidayTimerRef.current);
        }
        setUndoHolidayCancel({
          date: res.date,
          cancelledCount: res.cancelled_count,
          snapshots: res.undo_snapshots,
        });
        undoHolidayTimerRef.current = window.setTimeout(() => {
          undoHolidayTimerRef.current = null;
          setUndoHolidayCancel(null);
        }, 10_000);
      }
    } catch (err: any) {
      toast(err?.message || 'Không thể hủy lịch ngày đã chọn.', 'error');
    } finally {
      setIsHolidayCancelling(false);
    }
  };

  const handleUndoHolidayCancel = async () => {
    if (!undoHolidayCancel || isUndoingHoliday) return;
    if (undoHolidayTimerRef.current !== null) {
      window.clearTimeout(undoHolidayTimerRef.current);
      undoHolidayTimerRef.current = null;
    }
    const payload = undoHolidayCancel;
    setUndoHolidayCancel(null);
    setIsUndoingHoliday(true);
    try {
      await api.lessons.undoCancelDay({ snapshots: payload.snapshots });
      await loadData(true);
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      window.dispatchEvent(new Event('notifications-updated'));
      toast(`Đã hoàn tác hủy lịch ngày ${formatDate(payload.date)}.`, 'success');
    } catch (err: any) {
      setUndoHolidayCancel(payload);
      toast(err?.message || 'Không thể hoàn tác hủy lịch nghỉ lễ.', 'error');
    } finally {
      setIsUndoingHoliday(false);
    }
  };

  const dayNames = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <TimetableToolbar
        onOpenImport={canImport && canManageAcademic ? () => setIsImportModalOpen(true) : undefined}
        onOpenCreate={canManageAcademic ? () => handleOpenCreate() : undefined}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        currentDate={currentDate}
        weekDays={weekDays}
        onPrev={handlePrev}
        onToday={handleToday}
        onNext={handleNext}
        onDateChange={setCurrentDate}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilterCount={activeFilterCount}
        onClearAllFilters={handleClearAllFilters}
        filterDateFrom={filterDateFrom}
        onFilterDateFromChange={setFilterDateFrom}
        filterDateTo={filterDateTo}
        onFilterDateToChange={setFilterDateTo}
        classOptions={classOptions}
        selectedClassIds={selectedClassIds}
        onClassIdsChange={setSelectedClassIds}
        studentOptions={studentOptions}
        selectedStudentIds={filterSelectedStudentIds}
        onStudentIdsChange={setFilterSelectedStudentIds}
        gradeOptions={gradeOptions}
        selectedGrades={selectedGrades}
        onGradesChange={setSelectedGrades}
        subjectOptions={subjectOptions}
        selectedSubjectIds={selectedSubjectIds}
        onSubjectIdsChange={setSelectedSubjectIds}
        teacherOptions={teacherOptions}
        selectedTeacherIds={selectedTeacherIds}
        onTeacherIdsChange={setSelectedTeacherIds}
        statusOptions={statusOptions}
        selectedStatuses={selectedStatuses}
        onStatusesChange={setSelectedStatuses}
        modeOptions={modeOptions}
        selectedModes={selectedModes}
        onModesChange={setSelectedModes}
        sortField={sortField}
        sortDirection={sortDirection}
        onSortChange={(field, direction) => {
          setSortField(field);
          setSortDirection(direction);
        }}
        sortOptions={TIMETABLE_SORT_OPTIONS}
        visibleProperties={visibleProperties}
        onVisiblePropertiesChange={handleVisiblePropertiesChange}
        quickFilter={quickFilter}
        onQuickFilterChange={(next) => {
          if (searchParams.get('unassigned') && next !== 'unassigned') {
            setSearchParams({}, { replace: true });
          }

          if (next !== 'conflicts') {
            setConflictNavIndex(null);
            setPendingScrollLessonId(null);
            setHighlightedLessonId(null);
            setQuickFilter(next);
            return;
          }

          const hasOtherFilters = activeFilterCount > (quickFilter !== 'all' ? 1 : 0);
          if (hasOtherFilters) {
            const visibleConflictsNow = quickFilter === 'conflicts'
              ? conflictNavigationSlots.filter((lesson) => filterLesson(lesson))
              : [];
            if (quickFilter !== 'conflicts' || visibleConflictsNow.length === 0) {
              handleClearAllFilters();
            }
          }

          setQuickFilter('conflicts');

          const target = pickNextConflictTarget(
            conflictNavigationSlots,
            quickFilter === 'conflicts' ? conflictNavIndex : null,
            getLocalTodayString(),
          );
          if (!target) {
            setConflictNavIndex(null);
            setPendingScrollLessonId(null);
            return;
          }

          setConflictNavIndex(target.slotIndex);
          const parsedDate = parseLocalDate(target.lesson.date);
          if (parsedDate) {
            setCurrentDate(parsedDate);
          }
          setPendingScrollLessonId(target.lesson.id);
          const dateLabel = parsedDate ? formatDate(parsedDate) : target.lesson.date;
          toast(
            `Đang xem lịch trùng ${target.slotIndex + 1}/${target.totalSlots} (${dateLabel} · ${target.lesson.start_time.slice(0, 5)})`,
            'info',
          );
        }}
        quickFilterCounts={quickFilterCounts}
        timeRangeMode={timeRangeMode}
        onTimeRangeModeChange={setTimeRangeMode}
        canManageAcademic={canManageAcademic}
        onExportWeek={() => void handleExportWeek()}
        onPrintWeek={handlePrintWeek}
        onOpenHolidayCancel={() => setIsHolidayCancelOpen(true)}
        onOpenCopyWeek={() => setIsCopyWeekOpen(true)}
      />

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-bold text-white hover:bg-rose-700 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Thử lại
          </button>
        </div>
      )}

      {viewMode === 'week' && (
        <WeekView
          weekDays={weekDays}
          dayNames={dayNames}
          lessons={lessons}
          loading={loading}
          canEdit={canManageAcademic}
          students={students}
          filterLesson={filterLesson}
          getTeacherName={getTeacherName}
          getClassName={getClassName}
          subjects={subjects}
          visibleProperties={visibleProperties}
          timeRangeMode={timeRangeMode}
          conflictMap={conflictMap}
          highlightedLessonId={highlightedLessonId}
          onOpenCreate={canManageAcademic ? handleOpenCreate : undefined}
          onOpenEdit={handleOpenEdit}
          onOpenDelete={canManageAcademic ? handleOpenDelete : undefined}
          onOpenQuickMenu={(lesson, x, y) => setQuickMenu({ lesson, x, y })}
          onMoveLesson={canManageAcademic ? handleMoveLesson : undefined}
          onDuplicateLesson={canManageAcademic ? handleDuplicateLessonAt : undefined}
          slotOrder={slotOrder}
          onSwapLessons={canManageAcademic ? handleSwapLessons : undefined}
        />
      )}

      {viewMode === 'day' && (
        <DayView
          currentDate={currentDate}
          lessons={lessons}
          loading={loading}
          canEdit={canManageAcademic}
          students={students}
          teachers={activeTeachers}
          filterLesson={filterLesson}
          getTeacherName={getTeacherName}
          getClassName={getClassName}
          subjects={subjects}
          visibleProperties={visibleProperties}
          timeRangeMode={timeRangeMode}
          conflictMap={conflictMap}
          highlightedLessonId={highlightedLessonId}
          dayLayoutMode={dayLayoutMode}
          onDayLayoutModeChange={setDayLayoutMode}
          onOpenCreate={canManageAcademic ? handleOpenCreate : undefined}
          onOpenEdit={handleOpenEdit}
          onOpenDelete={canManageAcademic ? handleOpenDelete : undefined}
          onOpenQuickMenu={(lesson, x, y) => setQuickMenu({ lesson, x, y })}
          onMoveLesson={canManageAcademic ? handleMoveLesson : undefined}
          onDuplicateLesson={canManageAcademic ? handleDuplicateLessonAt : undefined}
          slotOrder={slotOrder}
          onSwapLessons={canManageAcademic ? handleSwapLessons : undefined}
        />
      )}

      {viewMode === 'month' && (
        <MonthView
          dayNames={dayNames}
          loading={loading}
          monthDays={monthDays}
          lessons={lessons}
          filterLesson={filterLesson}
          compareLessons={compareLessons}
          getTeacherName={getTeacherName}
          getClassName={getClassName}
          subjects={subjects}
          visibleProperties={visibleProperties}
          onSelectDate={(d) => {
            setCurrentDate(d);
            setViewMode('day');
          }}
          onOpenEdit={handleOpenEdit}
        />
      )}

      {viewMode === 'list' && (
        <TimetableListView
          lessons={lessons}
          loading={loading}
          canEdit={canManageAcademic}
          subjects={subjects}
          selectedIds={selectedIds}
          onSelectRow={handleRowClick}
          onSelectAll={handleSelectAll}
          isAllSelected={isAllSelected}
          sortField={sortField}
          sortDirection={sortDirection}
          onHeaderSort={handleHeaderSort}
          filterLesson={filterLesson}
          compareLessons={compareLessons}
          getTeacherName={getTeacherName}
          getClassName={getClassName}
          visibleProperties={visibleProperties}
          onOpenEdit={handleOpenEdit}
          onOpenDelete={canManageAcademic ? handleOpenDelete : undefined}
        />
      )}

      {undoMove && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-blue-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 shadow-xl dark:border-[#405070] dark:bg-[#1b2740] dark:text-slate-100">
          <span>{undoMove.label || 'Đã đổi lịch một buổi học.'}</span>
          <button type="button" onClick={() => void handleUndoMove()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 cursor-pointer">
            <Undo2 className="h-3.5 w-3.5" />
            Hoàn tác
          </button>
        </div>
      )}

      {undoHolidayCancel && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-rose-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 shadow-xl dark:border-rose-800/70 dark:bg-[#1b2740] dark:text-slate-100">
          <span>Đã hủy {undoHolidayCancel.cancelledCount} buổi ngày {formatDate(undoHolidayCancel.date)}.</span>
          <button
            type="button"
            disabled={isUndoingHoliday}
            onClick={() => void handleUndoHolidayCancel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Hoàn tác
          </button>
        </div>
      )}

      <LessonQuickMenu
        lesson={quickMenu?.lesson || null}
        position={quickMenu ? { x: quickMenu.x, y: quickMenu.y } : null}
        canEdit={canManageAcademic}
        teachers={activeTeachers}
        classNameLabel={quickMenu ? getClassName(quickMenu.lesson.class_id) : ''}
        conflict={quickMenu ? conflictMap.get(quickMenu.lesson.id) : undefined}
        onClose={() => setQuickMenu(null)}
        onGoAttendance={(lesson) => navigate(`/attendance?lesson_id=${lesson.id}`)}
        onQuickAssignTeacher={handleQuickAssignTeacher}
        onQuickToggleCancel={handleQuickToggleCancel}
        onOpenMakeup={(lesson) => handleMakeupLesson(lesson)}
        onOpenEdit={handleOpenEdit}
        onOpenDelete={canManageAcademic ? handleOpenDelete : undefined}
      />

      <HolidayCancelModal
        isOpen={isHolidayCancelOpen}
        defaultDate={currentDate}
        lessons={lessons}
        submitting={isHolidayCancelling}
        onClose={() => setIsHolidayCancelOpen(false)}
        onConfirm={handleHolidayCancelConfirm}
      />

      <CopyWeekModal
        isOpen={isCopyWeekOpen}
        sourceWeekStart={weekDays[0] || currentDate}
        teachers={activeTeachers}
        initialTeacherId={
          selectedTeacherIds.length === 1 && selectedTeacherIds[0] !== 'none'
            ? Number(selectedTeacherIds[0])
            : undefined
        }
        onClose={() => setIsCopyWeekOpen(false)}
        onSuccess={({ createdCount, skippedCount, targetWeekStart }) => {
          setIsCopyWeekOpen(false);
          const parsedTarget = parseLocalDate(targetWeekStart);
          if (parsedTarget) setCurrentDate(parsedTarget);
          void loadData(true);
          window.dispatchEvent(new Event('notifications-updated'));
          toast(
            `Đã sao chép ${createdCount} buổi sang tuần ${formatDate(targetWeekStart)}${skippedCount > 0 ? ` (bỏ qua ${skippedCount} buổi trùng)` : ''}.`,
            'success',
          );
        }}
      />

      
      {/* Scope Confirm Modal */}
      {editingLesson && (
        <ScopeConfirmModal
          isOpen={isScopeConfirmOpen}
          onClose={() => setIsScopeConfirmOpen(false)}
          onConfirm={async (scope: 'single' | 'following' | 'all_series') => { await executeSave(scope); setIsScopeConfirmOpen(false); }}
          lesson={editingLesson}
          newRepeatDays={repeatDays}
          newStartDate={repeatStartDate}
          newDate={formData.date}
          newStartDateChanged={repeatStartDateChanged}
          newStartTime={formData.start_time}
          newEndTime={formData.end_time}
          newTeacherId={formData.teacher_id ? Number(formData.teacher_id) : undefined}
          newClassId={formData.class_id ? Number(formData.class_id) : undefined}
          newRecurrenceType={recurrenceType === 'none' ? null : recurrenceType}
          newRepeatInterval={repeatInterval}
          newEndType={endType}
          newRepeatUntil={repeatUntil}
          newRepeatCount={repeatCount}
        />
      )}

      {/* Bulk Edit Modal */}
      <BulkEditModal
        isOpen={isBulkEditOpen}
        onClose={() => setIsBulkEditOpen(false)}
        selectedIds={selectedIds}
        onSuccess={() => {
          setIsBulkEditOpen(false);
          setSelectedIds([]);
          loadData();
          window.dispatchEvent(new CustomEvent('attendance-updated'));
        }}
      />

      {/* Add / Edit Lesson Modal */}
      <LessonFormModal
        isOpen={isFormOpen}
        editingLesson={editingLesson}
        canEdit={canManageAcademic}
        isSubmitting={isSubmitting}
        isFormDirty={isFormDirty}
        isDuplicateMode={isDuplicateMode}
        isMakeupMode={isMakeupMode}
        makeupForLesson={makeupForLesson}
        onClose={handleCloseLessonForm}
        onSave={handleSaveLesson}
        onDelete={canManageAcademic ? handleOpenDelete : undefined}
        onDuplicate={canManageAcademic ? handleDuplicateLesson : undefined}
        onMakeupLesson={canManageAcademic ? handleMakeupLesson : undefined}
        updateScope={updateScope}
        setUpdateScope={setUpdateScope}
        recurrenceType={recurrenceType}
        setRecurrenceType={setRecurrenceType}
        repeatStartDate={repeatStartDate}
        setRepeatStartDate={setRepeatStartDate}
        setRepeatStartDateChanged={setRepeatStartDateChanged}
        repeatInterval={repeatInterval}
        setRepeatInterval={setRepeatInterval}
        repeatDays={repeatDays}
        setRepeatDays={setRepeatDays}
        endType={endType}
        setEndType={setEndType}
        repeatUntil={repeatUntil}
        setRepeatUntil={setRepeatUntil}
        repeatCount={repeatCount}
        setRepeatCount={setRepeatCount}
        previewDates={previewDates}
        isPreviewLoading={isPreviewLoading}
        onPreviewRecurrence={handlePreviewRecurrence}
        formData={formData}
        setFormData={setFormData}
        scheduleConflicts={scheduleConflicts}
        conflictLoading={conflictLoading}
        setIsFormDirty={setIsFormDirty}
        activeClasses={activeClasses}
        classes={classes}
        subjects={subjects}
        activeTeachers={activeTeachers}
        allTeachers={teachers}
        onClassChange={handleClassChange}
        getSubjectColor={getSubjectColor}
        classStudents={classStudents}
        loadingStudents={loadingStudents}
        selectedStudentIds={selectedStudentIds}
        setSelectedStudentIds={setSelectedStudentIds}
        studentSearch={studentSearch}
        setStudentSearch={setStudentSearch}
        onSyncStudents={canManageAcademic ? handleSyncStudents : undefined}
        confirmDialog={confirmDialog}
        onCloseConfirmDialog={closeConfirmDialog}
      />

      {/* Delete Confirmation Modal */}
      <LessonDeleteModal
        deleteModalLesson={deleteModalLesson}
        deleteScope={deleteScope}
        setDeleteScope={setDeleteScope}
        deleting={isDeleting}
        onClose={() => setDeleteModalLesson(null)}
        onConfirm={handleDeleteLesson}
      />

      {/* Import Modal */}
      {canImport && canManageAcademic && (
        <ImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onSuccess={(importedDates?: string[]) => {
            setIsImportModalOpen(false);
            setSelectedClassIds([]);
            void loadData(true);
            if (importedDates && importedDates.length > 0) {
              const firstDate = parseLocalDate(importedDates[0]);
              if (firstDate) {
                setCurrentDate(firstDate);
              }
            }
          }}
          module="lessons"
          title="Import Lịch học từ File (PDF, HTML, MD, CSV, Excel)"
          fields={lessonImportFields}
        />
      )}

      {/* Bulk Action Toolbar */}
      <BulkToolbar
        selectedCount={selectedIds.length}
        onClearSelection={() => setSelectedIds([])}
        onExport={handleExportExcel}
        onBulkEdit={canManageAcademic ? () => setIsBulkEditOpen(true) : undefined}
        onDelete={canManageAcademic ? () => setIsBulkDeleteConfirm(true) : undefined}
      />

      {/* Bulk Delete Confirm Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteConfirm}
        title={`Xóa ${selectedIds.length} buổi học đã chọn?`}
        message="Các buổi học được chọn sẽ được chuyển vào Thùng rác và có thể khôi phục lại sau."
        confirmText="Xác nhận xóa tất cả"
        isDestructive={true}
        onConfirm={handleBulkDelete}
        onClose={() => setIsBulkDeleteConfirm(false)}
      />

      {/* Recurring Swap Scope Modal */}
      <Modal
        isOpen={Boolean(pendingSwap)}
        onClose={() => {
          if (!isSwapping) setPendingSwap(null);
        }}
        disableClose={isSwapping}
        backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
        panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4"
      >
        {pendingSwap && (
          <>
            <div className="flex items-center gap-2 text-blue-700 dark:text-indigo-300">
              <ArrowLeftRight className="w-5 h-5" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Hoán đổi lịch học</h3>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#30415f] bg-slate-50 dark:bg-[#1c2944]/60 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                {getClassName(pendingSwap.lessonA.class_id)} ({pendingSwap.lessonA.date} · {pendingSwap.lessonA.start_time.slice(0, 5)}–{pendingSwap.lessonA.end_time.slice(0, 5)})
              </div>
              <div className="text-center text-amber-600 font-bold">⇄</div>
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                {getClassName(pendingSwap.lessonB.class_id)} ({pendingSwap.lessonB.date} · {pendingSwap.lessonB.start_time.slice(0, 5)}–{pendingSwap.lessonB.end_time.slice(0, 5)})
              </div>
            </div>
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-700 dark:text-slate-300">Phạm vi áp dụng:</div>
              {[
                { value: 'single', label: 'Chỉ 2 buổi học này' },
                { value: 'following', label: 'Từ ngày này trở đi trong chuỗi lặp' },
                { value: 'all', label: 'Toàn bộ chuỗi lặp (chưa điểm danh)' },
              ].map((opt) => (
                <label
                  key={opt.value}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-[#30415f] px-3 py-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1c2944]/40"
                >
                  <input
                    type="radio"
                    name="swap-scope"
                    value={opt.value}
                    checked={swapScope === opt.value}
                    onChange={() => setSwapScope(opt.value as 'single' | 'following' | 'all')}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-700 dark:text-slate-200">{opt.label}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-[#30415f]">
              <button
                type="button"
                disabled={isSwapping}
                onClick={() => setPendingSwap(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSwapping}
                onClick={() => void executeSwap(pendingSwap.lessonA, pendingSwap.lessonB, swapScope)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {isSwapping ? 'Đang đổi...' : 'Xác nhận hoán đổi'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};
