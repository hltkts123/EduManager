import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client';
import { Lesson, ClassItem, Teacher } from '../../../types';
import { validateTimeSlot } from '../../../utils/timeSlots';
import { getWeekdayFromDate, toLocalDateString } from '../../../utils/dateUtils';
import { fetchAllPages } from '../../../utils/pagination';
import {
  buildInheritedLessonForm,
  buildInitialLessonForm,
  mapClassModeToLessonMode,
  resolveClassSelectionChange,
} from '../lessonFormHelpers';

export { mapClassModeToLessonMode };

interface UseLessonFormParams {
  toast: any;
  clearToasts?: () => void;
  loadData: () => Promise<void>;
  selectedIds: number[];
  setSelectedIds: React.Dispatch<React.SetStateAction<number[]>>;
  lessons: Lesson[];
  classes: ClassItem[];
  setClasses: React.Dispatch<React.SetStateAction<ClassItem[]>>;
  setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
  currentDate: Date;
  activeClasses: ClassItem[];
  setIsBulkDeleteConfirm: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useLessonForm = ({
  toast,
  clearToasts,
  loadData,
  selectedIds,
  setSelectedIds,
  lessons,
  classes,
  setClasses,
  setTeachers,
  currentDate,
  activeClasses,
  setIsBulkDeleteConfirm,
}: UseLessonFormParams) => {
  // Modal states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const editingLessonId = editingLesson?.id;
  const [isDuplicateMode, setIsDuplicateMode] = useState(false);
  const [isMakeupMode, setIsMakeupMode] = useState(false);
  const [makeupForLesson, setMakeupForLesson] = useState<Lesson | null>(null);
  const [deleteModalLesson, setDeleteModalLesson] = useState<Lesson | null>(null);
  const [deleteScope, setDeleteScope] = useState<'single' | 'following' | 'all_series'>('single');
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const closeConfirmDialog = useCallback(() => setConfirmDialog(null), []);

  // Student selection state inside modal
  const [classStudents, setClassStudents] = useState<any[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Recurrence state inside modal (Teams style)
  const [recurrenceType, setRecurrenceType] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [repeatStartDate, setRepeatStartDate] = useState<string>(toLocalDateString(new Date()));
  const [repeatStartDateChanged, setRepeatStartDateChanged] = useState(false);
  const [repeatInterval, setRepeatInterval] = useState<number>(1);
  const [repeatDays, setRepeatDays] = useState<number[]>([1, 4]); // T2, T5 default
  const [endType, setEndType] = useState<'never' | 'until_date' | 'after_count'>('never');
  const [repeatUntil, setRepeatUntil] = useState<string>('');
  const [repeatCount, setRepeatCount] = useState<number>(10);
  const [updateScope, setUpdateScope] = useState<'single' | 'following' | 'all_series'>('single');
  const [isScopeConfirmOpen, setIsScopeConfirmOpen] = useState(false);
  const [previewDates, setPreviewDates] = useState<string[]>([]);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form data for creating/editing
  const [formData, setFormData] = useState<any>({
    class_id: '',
    subject_id: '',
    teacher_id: '',
    date: toLocalDateString(new Date()),
    start_time: '17:30',
    end_time: '19:00',
    periods: '',
    mode: 'offline',
    location: '',
    online_link: '',
    notes: '',
    status: 'scheduled',
  });

  const [scheduleConflicts, setScheduleConflicts] = useState<any[]>([]);
  const [conflictLoading, setConflictLoading] = useState(false);
  const mountedRef = useRef(false);
  const conflictRequestGeneration = useRef(0);
  const studentLoadGeneration = useRef(0);
  const formRequestGeneration = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      conflictRequestGeneration.current += 1;
      studentLoadGeneration.current += 1;
      formRequestGeneration.current += 1;
    };
  }, []);

  // Conflict detection is advisory: parallel classes are valid, but the user
  // should see collisions by teacher, class, or room before saving.
  const checkConflicts = useCallback(async () => {
    const requestGeneration = ++conflictRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === conflictRequestGeneration.current;

    if (!isFormOpen || !formData.date || !formData.start_time || !formData.end_time || !formData.class_id) {
      if (isCurrentRequest()) setScheduleConflicts([]);
      return [];
    }
    const selectedClass = activeClasses.find((item) => String(item.id) === String(formData.class_id))
      || classes.find((item) => String(item.id) === String(formData.class_id));
    const teacherId = Number(formData.teacher_id || selectedClass?.teacher_ids?.[0]) || undefined;
    if (isCurrentRequest()) setConflictLoading(true);
    try {
      const response = await api.lessons.checkConflicts({
        date: formData.date,
        start_time: formData.start_time,
        end_time: formData.end_time,
        teacher_id: teacherId,
        class_id: Number(formData.class_id),
        location: formData.location || undefined,
        student_ids: selectedStudentIds,
        exclude_id: editingLessonId,
      });
      const conflicts = response.conflicts || [];
      if (!isCurrentRequest()) return [];
      setScheduleConflicts(conflicts);
      return conflicts;
    } catch (error) {
      console.error('Không thể kiểm tra trùng lịch:', error);
      if (isCurrentRequest()) setScheduleConflicts([]);
      return [];
    } finally {
      if (isCurrentRequest()) setConflictLoading(false);
    }
  }, [activeClasses, classes, editingLessonId, formData.class_id, formData.date, formData.end_time, formData.location, formData.start_time, formData.teacher_id, isFormOpen, selectedStudentIds]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void checkConflicts(); }, 250);
    return () => window.clearTimeout(timer);
  }, [checkConflicts]);

  // Auto-invalidate recurrence preview whenever rule parameters change
  useEffect(() => {
    setPreviewDates([]);
  }, [
    recurrenceType,
    repeatStartDate,
    repeatInterval,
    repeatDays,
    endType,
    repeatUntil,
    repeatCount,
    formData.date,
    formData.start_time,
    formData.end_time,
  ]);

  // Load active students for a class
  const loadStudentsForClass = async (classId: number, targetLessonId?: number) => {
    const requestGeneration = ++studentLoadGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === studentLoadGeneration.current;

    if (!classId) {
      if (isCurrentRequest()) {
        setClassStudents([]);
        setSelectedStudentIds([]);
        setLoadingStudents(false);
      }
      return;
    }
    try {
      if (isCurrentRequest()) setLoadingStudents(true);
      const stList = await api.classes.getStudents(classId);
      if (!isCurrentRequest()) return;
      const activeStList = (stList || []).filter((s: any) => !s.deleted_at && s.status !== 'inactive');
      setClassStudents(activeStList);

      if (targetLessonId) {
        // Edit mode: load assigned students for this lesson
        const assigned = await api.lessons.getStudents(targetLessonId);
        if (!isCurrentRequest()) return;
        const assignedIds = (assigned || []).map((s: any) => s.id);
        setSelectedStudentIds(assignedIds);
      } else {
        // Create mode: select all active students in class by default
        const activeIds = activeStList.map((s: any) => s.id);
        setSelectedStudentIds(activeIds);
      }
    } catch (err) {
      console.error('Error loading class students:', err);
    } finally {
      if (isCurrentRequest()) setLoadingStudents(false);
    }
  };

  // Handle class change in modal: reset and reload students
  const handleClassChange = (newClassId: string) => {
    const resolved = resolveClassSelectionChange(newClassId, classes, activeClasses);

    setFormData((prev: any) => ({
      ...prev,
      class_id: resolved.class_id,
      subject_id: resolved.subject_id,
      teacher_id: resolved.teacher_id,
      location: resolved.location,
      mode: resolved.mode,
    }));
    setIsFormDirty(true);
    setSelectedStudentIds([]);
    if (newClassId) {
      loadStudentsForClass(Number(newClassId));
    } else {
      studentLoadGeneration.current += 1;
      setClassStudents([]);
      setSelectedStudentIds([]);
      setLoadingStudents(false);
    }
  };

  // Open Create Modal (fetch fresh classes and teachers so new classes appear immediately)
  const handleOpenCreate = async (presetDate?: string, presetStartTime?: string, presetEndTime?: string) => {
    const requestGeneration = ++formRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === formRequestGeneration.current;
    studentLoadGeneration.current += 1;
    setEditingLesson(null);
    setIsDuplicateMode(false);
    setIsMakeupMode(false);
    setMakeupForLesson(null);
    setIsFormDirty(false);

    try {
      const [allClasses, allTeachers] = await Promise.all([
        fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit, include_deleted: false })),
        fetchAllPages(({ skip, limit }) => api.teachers.list({ skip, limit, include_deleted: false })),
      ]);
      if (!isCurrentRequest()) return;
      const freshClasses = allClasses.filter((c: any) => {
        if (c.deleted_at) return false;
        if (c.status !== 'active') return false;
        if (c.name.toLowerCase().includes('trash')) return false;
        const studentCount = (c.student_ids && c.student_ids.length > 0)
          ? c.student_ids.length
          : (c.student_count || 0);
        return studentCount > 0;
      });
      const freshTeachers = allTeachers.filter((t: any) => !t.deleted_at && !t.full_name.toLowerCase().includes('trash'));
      setClasses(prev => {
        const map = new Map(prev.map(c => [c.id, c]));
        freshClasses.forEach((c: any) => map.set(c.id, c));
        return Array.from(map.values());
      });
      setTeachers(prev => {
        const map = new Map(prev.map(t => [t.id, t]));
        freshTeachers.forEach((t: any) => map.set(t.id, t));
        return Array.from(map.values());
      });
    } catch (err) {
      console.error('Error refreshing classes:', err);
      if (!isCurrentRequest()) return;
    }

    if (!isCurrentRequest()) return;

    const initialDate = presetDate || toLocalDateString(currentDate);
    const nextForm = buildInitialLessonForm({
      date: initialDate,
      startTime: presetStartTime,
      endTime: presetEndTime,
    });
    const initialClassId = nextForm.class_id;

    setFormData(nextForm);
    setRecurrenceType('none');
    setRepeatStartDate(initialDate);
    setRepeatStartDateChanged(false);
    setRepeatInterval(1);
    setRepeatDays([getWeekdayFromDate(initialDate)]);
    setEndType('never');
    setRepeatUntil('');
    setRepeatCount(10);
    setPreviewDates([]);
    setStudentSearch('');
    setIsFormOpen(true);

    if (initialClassId) {
      loadStudentsForClass(Number(initialClassId));
    } else {
      setClassStudents([]);
      setSelectedStudentIds([]);
      setLoadingStudents(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = async (lesson: Lesson) => {
    const requestGeneration = ++formRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === formRequestGeneration.current;
    clearToasts?.();
    let editableLesson = lesson;
    try {
      const latestLesson = await api.lessons.get(lesson.id);
      if (latestLesson?.id) {
        editableLesson = { ...lesson, ...latestLesson };
      }
    } catch {
      // Keep the already loaded lesson when refreshing its details fails.
    }

    if (!isCurrentRequest()) return;

    setEditingLesson(editableLesson);
    setIsDuplicateMode(false);
    setIsMakeupMode(false);
    setMakeupForLesson(null);
    setIsFormDirty(false);
    setFormData(
      buildInheritedLessonForm({
        sourceLesson: editableLesson,
        classes,
        activeClasses,
      }),
    );
    const seriesLessons = editableLesson.series_id
      ? lessons.filter((l) => l.series_id === editableLesson.series_id && !l.deleted_at)
      : [];
    const recurrenceMetadataCandidates = [editableLesson, ...seriesLessons];
    const savedEndSource = recurrenceMetadataCandidates.find(
      (item) => item.recurrence_end_type && item.recurrence_end_type !== 'never',
    ) || recurrenceMetadataCandidates.find(
      (item) => item.recurrence_end_date || item.recurrence_end_count,
    ) || editableLesson;
    const savedEndType = savedEndSource.recurrence_end_type;
    const savedEndDate = savedEndSource.recurrence_end_date || editableLesson.recurrence_end_date;
    const savedEndCount = savedEndSource.recurrence_end_count || editableLesson.recurrence_end_count;
    const recurrenceParts = (editableLesson.recurrence_rule || '').split(':');
    const recurrenceTypeFromRule = editableLesson.recurrence_type || recurrenceParts[0];
    const existingRecurrenceType = ['daily', 'weekly', 'monthly'].includes(recurrenceTypeFromRule || '')
      ? recurrenceTypeFromRule as 'daily' | 'weekly' | 'monthly'
      : 'weekly';
    const existingEndType = savedEndType === 'count'
      ? 'after_count'
      : savedEndType === 'date'
      ? 'until_date'
      : savedEndType === 'never' && savedEndDate
      ? 'until_date'
      : savedEndType || (savedEndCount ? 'after_count' : 'never');
    const parsedRepeatInterval = Number(editableLesson.repeat_interval || recurrenceParts[1] || 1);

    setRecurrenceType(editableLesson.series_id ? existingRecurrenceType : 'none');
    setUpdateScope('single');
    setPreviewDates([]);
    setStudentSearch('');
    setRepeatInterval(editableLesson.series_id && parsedRepeatInterval > 0 ? parsedRepeatInterval : 1);
    const seriesStartDate = editableLesson.series_id
      ? lessons
          .filter((l) => l.series_id === editableLesson.series_id && !l.deleted_at)
          .map((l) => l.date)
          .sort()[0] || editableLesson.date
      : editableLesson.date;
    setRepeatStartDate(seriesStartDate);
    setRepeatStartDateChanged(false);
    setEndType(editableLesson.series_id ? existingEndType as 'never' | 'until_date' | 'after_count' : 'never');
    setRepeatUntil(editableLesson.series_id && savedEndDate ? savedEndDate.slice(0, 10) : '');
    setRepeatCount(editableLesson.series_id && savedEndCount ? savedEndCount : 10);

    // If recurring lesson, extract existing repeat days of the series
    if (editableLesson.series_id) {
      let daysFound: number[] = [];
      if (editableLesson.recurrence_rule && editableLesson.recurrence_rule.includes(':')) {
        const parts = editableLesson.recurrence_rule.split(':');
        if (parts.length >= 3 && parts[2]) {
          const parsed = parts[2].split(',').map((x: string) => Number(x)).filter((n: number) => !isNaN(n));
          if (parsed.length > 0) {
            daysFound = parsed.map((d: number) => (d === 7 ? 0 : d));
          }
        }
      }
      if (daysFound.length === 0) {
        const daysSet = new Set<number>();
        seriesLessons.forEach((l) => {
          const parts = l.date.split('-').map(Number);
          if (parts.length === 3) {
            const dt = new Date(parts[0], parts[1] - 1, parts[2]);
            daysSet.add(dt.getDay()); // 0=Sun, 1=Mon, ..., 6=Sat
          }
        });
        if (daysSet.size > 0) {
          daysFound = Array.from(daysSet);
        } else {
          const parts = editableLesson.date.split('-').map(Number);
          const dt = new Date(parts[0], parts[1] - 1, parts[2]);
          daysFound = [dt.getDay()];
        }
      }
      setRepeatDays(daysFound.sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)));
    } else {
      setRepeatDays([getWeekdayFromDate(editableLesson.date)]);
    }

    setIsFormOpen(true);

    loadStudentsForClass(editableLesson.class_id, editableLesson.id);
  };

  const resetLessonForm = useCallback(() => {
    formRequestGeneration.current += 1;
    studentLoadGeneration.current += 1;
    setIsFormOpen(false);
    setEditingLesson(null);
    setIsDuplicateMode(false);
    setIsMakeupMode(false);
    setMakeupForLesson(null);
    setIsFormDirty(false);
  }, []);

  // Close form with confirmation if dirty
  const handleCloseLessonForm = () => {
    if (isFormDirty) {
      setConfirmDialog({
        title: 'Hủy thay đổi chưa lưu',
        message: 'Bạn có thay đổi chưa lưu. Bạn có chắc chắn muốn huỷ?',
        confirmText: 'Huỷ thay đổi',
        isDestructive: true,
        onConfirm: () => {
          resetLessonForm();
        },
      });
      return;
    }
    resetLessonForm();
  };

  // Live preview for recurring lessons
  const handlePreviewRecurrence = async () => {
    if (previewDates.length > 0) {
      setPreviewDates([]);
      return;
    }

    const timeValidation = validateTimeSlot(formData.start_time, formData.end_time);
    if (!timeValidation.isValid) {
      toast(timeValidation.error || 'Giờ học không hợp lệ', 'error');
      return;
    }

    if (repeatInterval < 1) {
      toast('Khoảng lặp phải lớn hơn hoặc bằng 1.', 'error');
      return;
    }
    const recurrenceStart = repeatStartDate || formData.date;
    if (endType === 'until_date' && (!repeatUntil || repeatUntil < recurrenceStart)) {
      toast('Ngày kết thúc lặp không được nhỏ hơn ngày bắt đầu chu kỳ.', 'error');
      return;
    }
    if (recurrenceType === 'weekly' && (!repeatDays || repeatDays.length === 0)) {
      toast('Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lặp.', 'error');
      return;
    }

    const requestGeneration = formRequestGeneration.current;
    try {
      setIsPreviewLoading(true);
      const res = await api.lessons.previewRecurring({
        date: recurrenceStart,
        start_time: formData.start_time,
        end_time: formData.end_time,
        recurrence_type: recurrenceType,
        repeat_interval: repeatInterval,
        repeat_days: repeatDays,
        end_type: endType,
        repeat_until: repeatUntil || null,
        repeat_count: repeatCount,
      });
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current || !isFormOpen) return;
      const totalCount = res.total_occurrences || res.total_count || res.occurrences?.length || (res.preview_dates?.length) || 0;
      const formattedDates = (res.occurrences && res.occurrences.length > 0)
        ? res.occurrences.map((o: any) => `${o.weekday_name}, ${o.date} (${o.time_str})`)
        : (res.preview_dates || []);
      setPreviewDates(formattedDates);
      toast(`Đã tạo xem trước ${totalCount} buổi học trong chuỗi.`, 'info');
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) {
        toast(err.message || 'Lỗi khi tạo xem trước lịch lặp', 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) setIsPreviewLoading(false);
    }
  };

  // Save (Create / Update)
  
  const executeSave = async (scope: 'single' | 'following' | 'all_series') => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const requestGeneration = formRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === formRequestGeneration.current;
    const periodsVal = formData.periods !== '' && formData.periods !== undefined && formData.periods !== null
      ? Number(formData.periods)
      : null;
    const effectivePayloadDate = recurrenceType !== 'none' && !editingLesson?.series_id
      ? (repeatStartDate || formData.date)
      : (editingLesson?.series_id
        ? ((scope === 'all_series' || repeatStartDateChanged)
          ? (repeatStartDate || formData.date)
          : formData.date)
        : formData.date);
    const payload: any = {
      ...formData,
      date: effectivePayloadDate,
      periods: periodsVal,
      class_id: Number(formData.class_id),
      teacher_id: formData.teacher_id ? Number(formData.teacher_id) : null,
      subject_id: formData.subject_id ? Number(formData.subject_id) : null,
      student_ids: selectedStudentIds,
    };
    if (isMakeupMode && makeupForLesson) {
      payload.makeup_for_lesson_id = makeupForLesson.id;
    }
    try {
      const wasDuplicate = isDuplicateMode;
      const wasMakeup = isMakeupMode;
      if (editingLesson) {
        const dirtyPayload: any = {};
        if (scope === 'single') {
          Object.assign(dirtyPayload, payload);
        } else {
          for (const key of Object.keys(payload)) {
            if (key === 'student_ids') continue;
            const newVal = (payload as any)[key];
            const oldVal = (editingLesson as any)[key];
            if (newVal !== oldVal) {
              dirtyPayload[key] = newVal;
            }
          }
          const oldStudents = [...(editingLesson.student_ids || [])].sort().join(',');
          const newStudents = [...selectedStudentIds].sort().join(',');
          if (oldStudents !== newStudents) {
            dirtyPayload.student_ids = selectedStudentIds;
          }
        }

        // If editing a single lesson and user chose recurrence
        const isConvertingSingleToRecurring = !editingLesson.series_id && recurrenceType !== 'none';
        if (isConvertingSingleToRecurring) {
          dirtyPayload.is_recurring = true;
          dirtyPayload.recurrence_type = recurrenceType;
          dirtyPayload.repeat_interval = repeatInterval;
          dirtyPayload.repeat_days = repeatDays;
          dirtyPayload.end_type = endType;
          dirtyPayload.repeat_until = endType === 'until_date' ? (repeatUntil || null) : null;
          dirtyPayload.recurrence_end_date = endType === 'until_date' ? (repeatUntil || null) : null;
          dirtyPayload.repeat_count = endType === 'after_count' ? repeatCount : null;
          dirtyPayload.end_count = endType === 'after_count' ? repeatCount : null;
        }

        // Existing recurring series use the same recurrence editor as creation.
        // Apply its settings only when the user chooses to update the series
        // or the occurrences that follow the edited lesson.
        if (editingLesson.series_id && scope !== 'single') {
          dirtyPayload.recurrence_type = recurrenceType;
          dirtyPayload.repeat_interval = repeatInterval;
          dirtyPayload.end_type = endType;
          dirtyPayload.repeat_until = endType === 'until_date' ? (repeatUntil || null) : null;
          dirtyPayload.recurrence_end_date = endType === 'until_date' ? (repeatUntil || null) : null;
          dirtyPayload.repeat_count = endType === 'after_count' ? repeatCount : null;
          dirtyPayload.end_count = endType === 'after_count' ? repeatCount : null;
        }

        const updateBody: any = {
          ...dirtyPayload,
          update_scope: scope,
        };
        if (isConvertingSingleToRecurring || scope !== 'single') {
          updateBody.repeat_days = repeatDays;
        }

        await api.lessons.update(editingLesson.id, updateBody);
        await loadData();
        if (!isCurrentRequest()) return;
        setIsFormDirty(false);
        setIsFormOpen(false);
        setEditingLesson(null);
        setIsMakeupMode(false);
        setMakeupForLesson(null);
        window.dispatchEvent(new CustomEvent('attendance-updated'));
        toast(
          isConvertingSingleToRecurring
            ? 'Đã chuyển thành chuỗi buổi học lặp thành công!'
            : 'Cập nhật thông tin buổi học thành công!',
          'success'
        );
      } else if (recurrenceType !== 'none') {
        await api.lessons.createRecurring({
          ...payload,
          is_recurring: true,
          recurrence_type: recurrenceType,
          repeat_interval: repeatInterval,
          repeat_days: repeatDays,
          end_type: endType,
          repeat_until: endType === 'until_date' ? (repeatUntil || null) : null,
          repeat_count: endType === 'after_count' ? repeatCount : null,
        });
        await loadData();
        if (!isCurrentRequest()) return;
        setIsFormDirty(false);
        setIsFormOpen(false);
        setEditingLesson(null);
        setIsDuplicateMode(false);
        setIsMakeupMode(false);
        setMakeupForLesson(null);
        window.dispatchEvent(new CustomEvent('attendance-updated'));
        toast(wasDuplicate ? 'Đã nhân đôi thành chuỗi buổi học lặp thành công!' : 'Đã tạo chuỗi buổi học lặp thành công!', 'success');
      } else {
        await api.lessons.create(payload);
        await loadData();
        if (!isCurrentRequest()) return;
        setIsFormDirty(false);
        setIsFormOpen(false);
        setEditingLesson(null);
        setIsDuplicateMode(false);
        setIsMakeupMode(false);
        setMakeupForLesson(null);
        window.dispatchEvent(new CustomEvent('attendance-updated'));
        toast(
          wasMakeup
            ? 'Đã tạo buổi học bù thành công!'
            : wasDuplicate
            ? 'Đã nhân đôi buổi học thành công!'
            : 'Đã thêm buổi học mới thành công!',
          'success'
        );
      }
    } catch (err: any) {
      if (isCurrentRequest()) toast(err.message || 'Lỗi khi lưu lịch học', 'error');
    } finally {
      if (mountedRef.current) setIsSubmitting(false);
    }
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.class_id) {
      toast('Vui lòng chọn lớp học', 'error');
      return;
    }

    const selectedClass = classes.find((c) => c.id === Number(formData.class_id)) || activeClasses.find((c) => c.id === Number(formData.class_id));
    if (!selectedClass?.subject_ids?.length) {
      toast('Lớp học chưa được gán môn học. Vui lòng cập nhật môn học trong phần Lớp học trước.', 'error');
      return;
    }
    if (!selectedClass.teacher_ids?.length) {
      toast('Lớp học chưa được gán giáo viên. Vui lòng cập nhật giáo viên trong phần Lớp học trước.', 'error');
      return;
    }
    const isPerPeriod = selectedClass?.fee_type === 'per_period';

    if (isPerPeriod) {
      if (formData.periods === '' || formData.periods === undefined || formData.periods === null) {
        toast('Số tiết phải là số nguyên lớn hơn hoặc bằng 1.', 'error');
        return;
      }
      const periodsNum = Number(formData.periods);
      if (!Number.isInteger(periodsNum) || periodsNum < 1 || String(formData.periods).includes('.')) {
        toast('Số tiết phải là số nguyên lớn hơn hoặc bằng 1.', 'error');
        return;
      }
    } else if (formData.periods !== '' && formData.periods !== undefined && formData.periods !== null) {
      const periodsNum = Number(formData.periods);
      if (!Number.isInteger(periodsNum) || periodsNum < 1 || String(formData.periods).includes('.')) {
        toast('Số tiết phải là số nguyên lớn hơn hoặc bằng 1.', 'error');
        return;
      }
    }

    const timeValidation = validateTimeSlot(formData.start_time, formData.end_time);
    if (!timeValidation.isValid) {
      toast(timeValidation.error || 'Giờ học không hợp lệ', 'error');
      return;
    }

    // Validate recurrence settings for creation, conversion and recurring edits.
    if (recurrenceType !== 'none') {
      if (repeatInterval < 1) {
        toast('Khoảng lặp phải lớn hơn hoặc bằng 1.', 'error');
        return;
      }
      const recurrenceStart = repeatStartDate || formData.date;
      if (endType === 'until_date' && (!repeatUntil || repeatUntil < recurrenceStart)) {
        toast('Ngày kết thúc lặp không được nhỏ hơn ngày bắt đầu chu kỳ.', 'error');
        return;
      }
      if (recurrenceType === 'weekly' && (!repeatDays || repeatDays.length === 0)) {
        toast('Vui lòng chọn ít nhất một thứ trong tuần cho chuỗi lặp.', 'error');
        return;
      }
    }

    // Intercept save if editing a recurring lesson
    if (editingLesson && editingLesson.series_id) {
      setIsScopeConfirmOpen(true);
      return;
    }

    // Normal save for non-recurring lessons or new creations
    executeSave('single');
  };

  // Duplicate Lesson (V1: single occurrence duplicate into independent scheduled lesson)
  const handleDuplicateLesson = () => {
    if (!editingLesson) return;
    const sourceLesson = editingLesson;
    setEditingLesson(null);
    setIsDuplicateMode(true);
    setFormData((prev: any) =>
      buildInheritedLessonForm({
        sourceLesson,
        classes,
        activeClasses,
        date: prev.date || sourceLesson.date,
        onlineLink: prev.online_link || sourceLesson.online_link || '',
        notes: prev.notes || sourceLesson.notes || '',
        status: 'scheduled',
      }),
    );
    setRecurrenceType('none');
    setRepeatStartDate(formData.date || sourceLesson.date);
    setRepeatStartDateChanged(false);
    setRepeatInterval(1);
    setEndType('never');
    setRepeatUntil('');
    setRepeatCount(10);
    setRepeatDays([getWeekdayFromDate(sourceLesson.date)]);
    setUpdateScope('single');
    setIsFormDirty(true);
    toast('Đã chuyển sang chế độ nhân đôi buổi học. Vui lòng chỉnh sửa ngày/giờ và nhấn "Tạo buổi học mới".', 'info');
  };

  // Duplicate directly from the timetable grid. This creates one independent
  // occurrence at the drop position and deliberately does not copy the series.
  const handleDuplicateLessonAt = async (
    sourceLesson: Lesson,
    date: string,
    startTime: string,
    endTime: string,
  ) => {
    const isMounted = () => mountedRef.current;
    const sourceClass = classes.find((c) => c.id === sourceLesson.class_id)
      || activeClasses.find((c) => c.id === sourceLesson.class_id);
    const inheritedSubjectId = sourceLesson.subject_id || sourceClass?.subject_ids?.[0];
    const inheritedTeacherId = sourceLesson.teacher_id || sourceClass?.teacher_ids?.[0];
    const inheritedMode = mapClassModeToLessonMode(sourceLesson.mode || sourceClass?.mode);

    let studentIds = sourceLesson.student_ids;
    if (studentIds === undefined) {
      try {
        const assignedStudents = await api.lessons.getStudents(sourceLesson.id);
        if (!isMounted()) return;
        studentIds = (assignedStudents || []).map((student: any) => student.id);
      } catch (error: any) {
        if (isMounted()) toast(error?.message || 'Không thể tải danh sách học sinh để nhân đôi ca học.', 'error');
        return;
      }
    }

    try {
      await api.lessons.create({
        class_id: sourceLesson.class_id,
        subject_id: inheritedSubjectId ? Number(inheritedSubjectId) : null,
        teacher_id: inheritedTeacherId ? Number(inheritedTeacherId) : null,
        date,
        start_time: startTime,
        end_time: endTime,
        periods: sourceLesson.periods ?? null,
        mode: inheritedMode,
        location: sourceLesson.location || sourceClass?.location || null,
        online_link: sourceLesson.online_link || null,
        status: 'scheduled',
        notes: sourceLesson.notes || null,
        student_ids: studentIds || [],
      });
      await loadData();
      if (!isMounted()) return;
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      toast(`Đã nhân đôi ca học sang ${date}, ${startTime} - ${endTime}.`, 'success');
    } catch (error: any) {
      if (isMounted()) toast(error?.message || 'Không thể nhân đôi ca học.', 'error');
    }
  };

  // Makeup Lesson (Creates an independent makeup lesson linked to original lesson)
  const handleMakeupLesson = (explicitSource?: Lesson | unknown) => {
    const isLessonObj = Boolean(
      explicitSource && typeof explicitSource === 'object' && 'id' in explicitSource && 'class_id' in explicitSource,
    );
    const sourceLesson = isLessonObj ? (explicitSource as Lesson) : editingLesson;
    if (!sourceLesson) return;
    setEditingLesson(null);
    setIsDuplicateMode(false);
    setIsMakeupMode(true);
    setMakeupForLesson(sourceLesson);
    setFormData((prev: any) =>
      buildInheritedLessonForm({
        sourceLesson,
        classes,
        activeClasses,
        date: isLessonObj ? sourceLesson.date : (prev.date || sourceLesson.date),
        onlineLink: isLessonObj ? (sourceLesson.online_link || '') : (prev.online_link || sourceLesson.online_link || ''),
        notes: `Học bù cho ca học ngày ${sourceLesson.date}`,
        status: 'scheduled',
      }),
    );
    setRecurrenceType('none');
    setRepeatStartDate(sourceLesson.date);
    setRepeatStartDateChanged(false);
    setEndType('never');
    setRepeatUntil('');
    setUpdateScope('single');
    setIsFormDirty(true);
    if (isLessonObj) {
      setIsFormOpen(true);
      loadStudentsForClass(sourceLesson.class_id, sourceLesson.id);
    }
    toast('Đã chuyển sang chế độ tạo buổi học bù. Vui lòng chọn ngày/giờ học bù, danh sách học sinh và nhấn "Tạo buổi học bù".', 'info');
  };

  // Open delete modal
  const handleOpenDelete = (lesson: Lesson) => {
    setDeleteModalLesson(lesson);
    setDeleteScope('single');
  };

  // Delete Lesson
  const handleDeleteLesson = async () => {
    if (!deleteModalLesson || isDeleting) return;
    setIsDeleting(true);
    const requestGeneration = formRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === formRequestGeneration.current;
    try {
      const res: any = await api.lessons.delete(deleteModalLesson.id, {
        delete_scope: deleteModalLesson.series_id ? deleteScope : 'single',
      });
      if (!isCurrentRequest()) return;
      const preserved = Number(res?.preserved_protected_count || 0);
      const deletedCount = Number(res?.deleted_count || 1);
      if (preserved > 0) {
        toast(
          `Đã xóa ${deletedCount} buổi học (bảo vệ giữ nguyên ${preserved} buổi đã điểm danh/hoàn tất).`,
          'success',
        );
      } else {
        toast('Đã xóa buổi học thành công!', 'success');
      }
      setDeleteModalLesson(null);
      resetLessonForm();
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      void loadData();
    } catch (err: any) {
      if (isCurrentRequest()) toast(err.message || 'Lỗi khi xóa buổi học', 'error');
    } finally {
      if (mountedRef.current) setIsDeleting(false);
    }
  };

  // Bulk Delete Lessons
  const handleBulkDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    const requestGeneration = formRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration === formRequestGeneration.current;
    try {
      await api.lessons.bulkDelete(selectedIds);
      if (!isCurrentRequest()) return;
      toast(`Đã chuyển ${selectedIds.length} buổi học vào Thùng rác!`, 'success');
      setSelectedIds([]);
      setIsBulkDeleteConfirm(false);
      window.dispatchEvent(new CustomEvent('attendance-updated'));
      void loadData();
    } catch (err: any) {
      if (isCurrentRequest()) toast(err.message || 'Lỗi khi xóa hàng loạt', 'error');
    } finally {
      if (mountedRef.current) setIsDeleting(false);
    }
  };

  const executeSyncStudents = async () => {
    if (!editingLesson) return;

    try {
      const updatedStudents = await api.lessons.syncStudentsFromClass(editingLesson.id);
      if (!mountedRef.current) return;
      setSelectedStudentIds(updatedStudents.map((s: any) => s.id));
      toast('Đã đồng bộ học sinh thành công!', 'success');
      setIsFormDirty(true);
      // Reload class students to ensure they are available in the UI
      loadStudentsForClass(editingLesson.class_id, editingLesson.id);
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi đồng bộ học sinh', 'error');
    }
  };

  const handleSyncStudents = () => {
    if (!editingLesson) return;
    setConfirmDialog({
      title: 'Đồng bộ danh sách học sinh',
      message: 'Bạn có chắc chắn muốn đồng bộ danh sách học sinh từ lớp? Danh sách học sinh của ca học này sẽ bị thay thế hoàn toàn.',
      confirmText: 'Đồng bộ',
      onConfirm: executeSyncStudents,
    });
  };


  return {
    isFormOpen, setIsFormOpen,
    isFormDirty, setIsFormDirty,
    editingLesson, setEditingLesson,
    deleteModalLesson, setDeleteModalLesson,
    deleteScope, setDeleteScope,
    classStudents, setClassStudents,
    selectedStudentIds, setSelectedStudentIds,
    studentSearch, setStudentSearch,
    loadingStudents, setLoadingStudents,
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
      isScopeConfirmOpen, setIsScopeConfirmOpen,
    previewDates, setPreviewDates,
    isPreviewLoading, setIsPreviewLoading,
    isSubmitting,
    isDeleting,
    formData, setFormData,
    checkConflicts,
    scheduleConflicts,
    conflictLoading,
    loadStudentsForClass,
    handleClassChange,
    handleOpenCreate,
    handleOpenEdit,
    handleCloseLessonForm,
    handlePreviewRecurrence,
    handleSaveLesson,
    executeSave,
    handleOpenDelete,
    handleDeleteLesson,
    handleBulkDelete,
    handleSyncStudents,
    isDuplicateMode,
    setIsDuplicateMode,
    handleDuplicateLesson,
    handleDuplicateLessonAt,
    isMakeupMode,
    setIsMakeupMode,
    makeupForLesson,
    setMakeupForLesson,
    handleMakeupLesson,
    confirmDialog,
    closeConfirmDialog,
  };
};
