import React, { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Copy,
  Repeat,
  AlertTriangle,
  Loader2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { Lesson, ClassItem, Teacher, Subject, Student } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { formatDate, getWeekdayFromDate } from '../../../utils/dateUtils';
import { TimeSlotPicker } from '../../../components/TimeSlotPicker';
import { DatePicker } from '../../../components/DatePicker';
import { Modal } from '../../../components/Modal';
import { ConfirmModal } from '../../../components/ConfirmModal';
import { LessonRecurrenceSection } from './LessonRecurrenceSection';
import { LessonStudentSelector } from './LessonStudentSelector';

interface LessonFormModalProps {
  isOpen: boolean;
  editingLesson: Lesson | null;
  canEdit?: boolean;
  isSubmitting?: boolean;
  isFormDirty?: boolean;
  isDuplicateMode?: boolean;
  isMakeupMode?: boolean;
  makeupForLesson?: Lesson | null;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
  onDelete?: (lesson: Lesson) => void;
  onDuplicate?: () => void;
  onMakeupLesson?: () => void;

  // Recurrence settings
  updateScope: 'single' | 'following' | 'all_series';
  setUpdateScope: (scope: 'single' | 'following' | 'all_series') => void;
  recurrenceType: 'none' | 'daily' | 'weekly' | 'monthly';
  setRecurrenceType: React.Dispatch<React.SetStateAction<'none' | 'daily' | 'weekly' | 'monthly'>> | ((type: 'none' | 'daily' | 'weekly' | 'monthly') => void);
  repeatStartDate: string;
  setRepeatStartDate: (date: string) => void;
  setRepeatStartDateChanged: (changed: boolean) => void;
  repeatInterval: number;
  setRepeatInterval: (interval: number) => void;
  repeatDays: number[];
  setRepeatDays: React.Dispatch<React.SetStateAction<number[]>>;
  endType: 'never' | 'until_date' | 'after_count';
  setEndType: React.Dispatch<React.SetStateAction<'never' | 'until_date' | 'after_count'>> | ((type: 'never' | 'until_date' | 'after_count') => void);
  repeatUntil: string;
  setRepeatUntil: (date: string) => void;
  repeatCount: number;
  setRepeatCount: (count: number) => void;
  previewDates: string[];
  isPreviewLoading: boolean;
  onPreviewRecurrence: () => void;

  // Form data
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  scheduleConflicts?: any[];
  conflictLoading?: boolean;
  setIsFormDirty: (dirty: boolean) => void;

  // Options & dependencies
  activeClasses: ClassItem[];
  classes?: ClassItem[];
  subjects: Subject[];
  activeTeachers: Teacher[];
  allTeachers?: Teacher[];
  onClassChange: (classId: string) => void;
  getSubjectColor: (subjectId?: number) => string;

  // Students in class
  classStudents: Student[];
  loadingStudents: boolean;
  selectedStudentIds: number[];
  setSelectedStudentIds: React.Dispatch<React.SetStateAction<number[]>>;
  studentSearch: string;
  setStudentSearch: (search: string) => void;
  onSyncStudents?: () => void;
  confirmDialog?: {
    title: string;
    message: string;
    confirmText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null;
  onCloseConfirmDialog?: () => void;
}

export const LessonFormModal: React.FC<LessonFormModalProps> = ({
  isOpen,
  editingLesson,
  canEdit = true,
  isSubmitting = false,
  isFormDirty = false,
  isDuplicateMode = false,
  isMakeupMode = false,
  makeupForLesson,
  onClose,
  onSave,
  onDelete,
  onDuplicate,
  onMakeupLesson,
  updateScope: _updateScope,
  setUpdateScope: _setUpdateScope,
  recurrenceType,
  setRecurrenceType,
  repeatStartDate,
  setRepeatStartDate,
  setRepeatStartDateChanged,
  repeatInterval,
  setRepeatInterval,
  repeatDays,
  setRepeatDays,
  endType,
  setEndType,
  repeatUntil,
  setRepeatUntil,
  repeatCount,
  setRepeatCount,
  previewDates,
  isPreviewLoading,
  onPreviewRecurrence,
  formData,
  setFormData,
  scheduleConflicts = [],
  conflictLoading = false,
  setIsFormDirty,
  activeClasses,
  classes = [],
  subjects,
  activeTeachers,
  allTeachers,
  onClassChange,
  getSubjectColor,
  classStudents,
  loadingStudents,
  selectedStudentIds,
  setSelectedStudentIds,
  studentSearch,
  setStudentSearch,
  onSyncStudents,
  confirmDialog,
  onCloseConfirmDialog,
}) => {
  const navigate = useNavigate();
  const titleId = useId();
  const idPrefix = useId();
  const [pendingNavLessonId, setPendingNavLessonId] = useState<number | null>(null);

  const selectedClass = useMemo(() => {
    return activeClasses.find((c) => String(c.id) === String(formData.class_id))
      || classes.find((c) => String(c.id) === String(formData.class_id));
  }, [activeClasses, classes, formData.class_id]);

  const formClasses = useMemo(() => {
    const availableClasses = !editingLesson?.class_id || activeClasses.some((c) => c.id === editingLesson.class_id)
      ? activeClasses
      : (() => {
          const oldClass = classes.find((c) => c.id === editingLesson.class_id);
          return oldClass ? [oldClass, ...activeClasses] : activeClasses;
        })();
    return [...availableClasses].sort((a, b) => {
      const nameComparison = formatClassName(a.name).localeCompare(
        formatClassName(b.name),
        'vi',
        { sensitivity: 'base', numeric: true },
      );
      return nameComparison || a.id - b.id;
    });
  }, [activeClasses, editingLesson, classes]);

  const teacherPool = allTeachers && allTeachers.length > 0 ? allTeachers : activeTeachers;
  const effectiveSubjectId = Number(formData.subject_id || selectedClass?.subject_ids?.[0] || editingLesson?.subject_id || 0) || undefined;
  const effectiveTeacherId = Number(formData.teacher_id || selectedClass?.teacher_ids?.[0] || editingLesson?.teacher_id || 0) || undefined;
  const selectedSubject = subjects.find((subject) => subject.id === effectiveSubjectId);
  const selectedTeacher = teacherPool.find((teacher) => teacher.id === effectiveTeacherId);
  const isPerPeriod = selectedClass?.fee_type === 'per_period';

  if (!isOpen) return null;

  const isReadOnly = !canEdit;

  const handleOpenAttendance = () => {
    if (!editingLesson) return;
    if (isFormDirty && canEdit) {
      setPendingNavLessonId(editingLesson.id);
      return;
    }
    navigate(`/attendance?lesson_id=${editingLesson.id}`);
    onClose();
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        closeOnBackdrop={false}
        ariaLabelledBy={titleId}
        backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
        panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-2xl w-full p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar className="w-5 h-5 text-blue-600 dark:text-[#8fa9ff]" aria-hidden="true" />
            <h3 id={titleId} className="font-bold text-base text-slate-900 dark:text-[#f4f7ff]">
              {isReadOnly
                ? 'Chi tiết buổi học'
                : isMakeupMode
                ? `Tạo buổi học bù cho ca học ngày ${formatDate(makeupForLesson?.date)}`
                : isDuplicateMode
                ? 'Nhân đôi buổi học'
                : editingLesson
                ? (editingLesson.makeup_for_lesson_id ? 'Chỉnh sửa ca học bù' : 'Chỉnh sửa ca học')
                : 'Xếp buổi học mới'}
            </h3>
            {(isMakeupMode || editingLesson?.makeup_for_lesson_id != null) && (
              <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-full text-[11px] font-bold">
                Học bù
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => { if (isReadOnly) { e.preventDefault(); return; } onSave(e); }} className="space-y-4 text-xs">
          {/* MAKEUP LESSON INFO BANNER */}
          {isMakeupMode && makeupForLesson && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-2xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <span>Thông tin ca học gốc:</span>
                <span>Ngày {formatDate(makeupForLesson.date)} ({makeupForLesson.start_time.slice(0, 5)} - {makeupForLesson.end_time.slice(0, 5)})</span>
              </div>
              <div className="text-[11px] text-amber-700 dark:text-amber-400">
                Buổi học bù sẽ được tạo độc lập và liên kết với ca học gốc. Danh sách học sinh mặc định kế thừa từ ca học gốc, bạn có thể bỏ chọn từng học sinh không tham gia học bù.
              </div>
            </div>
          )}

          {!isReadOnly && conflictLoading && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:border-[#30415f] dark:bg-[#1c2944] dark:text-[#9fb0cc]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" /> Đang kiểm tra trùng giáo viên, lớp và phòng...
            </div>
          )}
          {!isReadOnly && !conflictLoading && scheduleConflicts.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                Có {scheduleConflicts.length} ca trùng thời gian (giáo viên, lớp, phòng hoặc học sinh; chỉ cảnh báo, vẫn có thể lưu)
              </div>
              <ul className="mt-1 space-y-0.5 pl-5 list-disc">
                {scheduleConflicts.slice(0, 4).map((conflict: any) => (
                  <li key={`${conflict.lesson_id}-${conflict.conflict_types?.join('-')}`}>
                    {conflict.message} {conflict.start_time} - {conflict.end_time}
                  </li>
                ))}
                {scheduleConflicts.length > 4 && (
                  <li className="list-none font-semibold">+{scheduleConflicts.length - 4} ca trùng khác</li>
                )}
              </ul>
            </div>
          )}

          {/* Main Form Fields */}
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            {/* Class */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-class`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Lớp học *
              </label>
              <select
                id={`${idPrefix}-class`}
                value={formData.class_id}
                disabled={isReadOnly || isMakeupMode || editingLesson?.makeup_for_lesson_id != null}
                onChange={(e) => onClassChange(e.target.value)}
                className="box-border h-10 w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] font-medium cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                required
              >
                <option value="">Chọn lớp học...</option>
                {formClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassName(c.name)}
                  </option>
                ))}
              </select>
            </div>

            {/* Teacher */}
            <div className="space-y-1">
              <span className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Giáo viên
              </span>
              <div className="box-border flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-medium text-slate-800 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]">
                {selectedTeacher
                  ? `${selectedTeacher.full_name} (${selectedTeacher.code})${selectedTeacher.deleted_at ? ' — Đã xóa' : ''}`
                  : editingLesson?.teacher_name || 'Lớp chưa có giáo viên'}
              </div>
              {selectedClass && (selectedClass.teacher_ids || []).length > 1 && (
                <p className="text-[10px] text-slate-400">Đang dùng giáo viên chính được gán cho lớp.</p>
              )}
            </div>

            {/* Subject */}
            <div className="space-y-1">
              <div className="flex h-4 items-center justify-between text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                <span>Môn học</span>
                {effectiveSubjectId && (
                  <span className="flex items-center gap-1 text-[11px] font-bold" style={{ color: getSubjectColor(effectiveSubjectId) }}>
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: getSubjectColor(effectiveSubjectId) }}
                    />
                    Màu lịch
                  </span>
                )}
              </div>
              <div className="box-border flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-medium text-slate-800 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]">
                {selectedSubject ? selectedSubject.name : editingLesson?.subject_name || 'Lớp chưa có môn học'}
              </div>
            </div>

            {/* Date */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-date`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Ngày học *
              </label>
              <DatePicker
                value={formData.date}
                required
                disabled={isReadOnly}
                ariaLabel="Ngày học"
                inputVariant="form"
                onChange={(newDate) => {
                  setFormData((prev: any) => ({ ...prev, date: newDate }));
                  setIsFormDirty(true);
                  if (newDate && (!editingLesson?.series_id || isDuplicateMode)) {
                    setRepeatStartDate(newDate);
                    const wd = getWeekdayFromDate(newDate);
                    setRepeatDays((prev) => (prev.length <= 1 ? [wd] : prev.includes(wd) ? prev : [...prev, wd]));
                  }
                }}
                inputClassName="text-slate-800 dark:text-[#dbe5f5]"
              />
            </div>

            {/* Time slot */}
            <div className="sm:col-span-2 grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
              <TimeSlotPicker
                inline
                disabled={isReadOnly}
                startTime={formData.start_time}
                endTime={formData.end_time}
                onChangeStartTime={(newStart) => {
                  setFormData((prev: any) => ({ ...prev, start_time: newStart }));
                  setIsFormDirty(true);
                }}
                onChangeEndTime={(newEnd) => {
                  setFormData((prev: any) => ({ ...prev, end_time: newEnd }));
                  setIsFormDirty(true);
                }}
              />
            </div>

            {/* Periods (P0-1: required for per_period classes, optional otherwise) */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-periods`} className="flex h-4 items-center justify-between text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                <span>Số tiết {isPerPeriod ? '*' : ''}</span>
                {isPerPeriod && (
                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">Bắt buộc (tính theo tiết)</span>
                )}
              </label>
              <input
                id={`${idPrefix}-periods`}
                type="number"
                min={1}
                step={1}
                required={isPerPeriod}
                disabled={isReadOnly}
                placeholder={isPerPeriod ? 'VD: 2 (bắt buộc)' : 'VD: 2 (tùy chọn)'}
                value={formData.periods ?? ''}
                onChange={(e) => {
                  setFormData((prev: any) => ({ ...prev, periods: e.target.value }));
                  setIsFormDirty(true);
                }}
                className={`box-border h-10 w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] font-medium disabled:opacity-60 ${
                  isPerPeriod && !formData.periods
                    ? 'border-amber-400 dark:border-amber-600'
                    : 'border-slate-200 dark:border-[#3b4f72]'
                }`}
              />
            </div>

            {/* Mode (Offline / Online) */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-mode`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Hình thức học
              </label>
              <select
                id={`${idPrefix}-mode`}
                disabled={isReadOnly}
                value={formData.mode || 'offline'}
                onChange={(e) => {
                  setFormData((prev: any) => ({ ...prev, mode: e.target.value }));
                  setIsFormDirty(true);
                }}
                className="box-border h-10 w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] font-medium cursor-pointer disabled:opacity-60"
              >
                <option value="offline">Trực tiếp (Offline)</option>
                <option value="online">Trực tuyến (Online)</option>
              </select>
            </div>

            {/* Location or Online Link */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-location`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                {formData.mode === 'online' ? 'Link học trực tuyến' : 'Phòng học / Địa điểm'}
              </label>
              {formData.mode === 'online' ? (
                <input
                  id={`${idPrefix}-location`}
                  type="url"
                  disabled={isReadOnly}
                  placeholder="https://meet.google.com/... hoặc Zoom/Teams"
                  value={formData.online_link || ''}
                  onChange={(e) => {
                    setFormData((prev: any) => ({ ...prev, online_link: e.target.value }));
                    setIsFormDirty(true);
                  }}
                  className="box-border h-10 w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] disabled:opacity-60"
                />
              ) : (
                <input
                  id={`${idPrefix}-location`}
                  type="text"
                  disabled={isReadOnly}
                  placeholder="VD: Phòng 101"
                  value={formData.location || ''}
                  onChange={(e) => {
                    setFormData((prev: any) => ({ ...prev, location: e.target.value }));
                    setIsFormDirty(true);
                  }}
                  className="box-border h-10 w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] disabled:opacity-60"
                />
              )}
            </div>

            {/* Status (editable when editing existing lesson) */}
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-status`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Trạng thái
              </label>
              <select
                id={`${idPrefix}-status`}
                disabled={isReadOnly}
                value={formData.status || 'scheduled'}
                onChange={(e) => {
                  setFormData((prev: any) => ({ ...prev, status: e.target.value }));
                  setIsFormDirty(true);
                }}
                className="box-border h-10 w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] font-medium cursor-pointer disabled:opacity-60"
              >
                <option value="scheduled">Dự kiến</option>
                <option value="completed">Đã học</option>
                <option value="cancelled">Đã hủy</option>
                <option value="rescheduled">Đã dời lịch</option>
              </select>
            </div>

            {/* Notes */}
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor={`${idPrefix}-notes`} className="flex h-4 items-center text-xs font-semibold leading-4 text-slate-700 dark:text-[#c1d0e8]">
                Ghi chú buổi học
              </label>
              <textarea
                id={`${idPrefix}-notes`}
                rows={2}
                disabled={isReadOnly}
                placeholder="Ghi chú nội dung giảng dạy, dặn dò..."
                value={formData.notes || ''}
                onChange={(e) => {
                  setFormData((prev: any) => ({ ...prev, notes: e.target.value }));
                  setIsFormDirty(true);
                }}
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] resize-y disabled:opacity-60"
              />
            </div>

            {/* Recurrence toggle */}
            {!isReadOnly && (!editingLesson || !editingLesson.series_id || isDuplicateMode) && !isMakeupMode && editingLesson?.makeup_for_lesson_id == null && (
              <div className="sm:col-span-2 flex items-center pt-0.5 pb-0.5">
                <button
                  type="button"
                  aria-pressed={recurrenceType !== 'none'}
                  onClick={() => {
                    const isNowActive = recurrenceType !== 'none';
                    if (isNowActive) {
                      setRecurrenceType('none');
                    } else {
                      setRecurrenceType('weekly');
                      if (formData.date) {
                        setRepeatDays([getWeekdayFromDate(formData.date)]);
                      }
                    }
                    setIsFormDirty(true);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    recurrenceType !== 'none'
                      ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                      : 'bg-slate-100 dark:bg-[#1c2944] text-slate-700 dark:text-[#c1d0e8] hover:bg-slate-200 dark:hover:bg-[#26395d] border border-slate-200 dark:border-[#3b4f72]'
                  }`}
                >
                  <Repeat className={`w-3.5 h-3.5 ${recurrenceType !== 'none' ? 'text-white' : 'text-blue-600 dark:text-[#8fa9ff]'}`} />
                  <span>Định kỳ</span>
                </button>
              </div>
            )}

            {/* Extracted Recurrence Configuration Section */}
            {!isMakeupMode && editingLesson?.makeup_for_lesson_id == null && (
              <LessonRecurrenceSection
                editingLesson={editingLesson}
                disabled={isReadOnly}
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
                onPreviewRecurrence={onPreviewRecurrence}
                formDate={formData.date}
                onUpdateFormDate={(newDate) => setFormData((prev: any) => ({ ...prev, date: newDate }))}
                setIsFormDirty={setIsFormDirty}
              />
            )}
          </div>

          {/* Extracted Students Multi-Select Section */}
          <LessonStudentSelector
            editingLesson={editingLesson}
            isDuplicateMode={isDuplicateMode}
            canEdit={canEdit}
            classStudents={classStudents}
            loadingStudents={loadingStudents}
            selectedStudentIds={selectedStudentIds}
            setSelectedStudentIds={setSelectedStudentIds}
            studentSearch={studentSearch}
            setStudentSearch={setStudentSearch}
            setIsFormDirty={setIsFormDirty}
            onSyncStudents={onSyncStudents}
          />

          {/* Action buttons */}
          <div className="flex w-full items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-[#30415f] flex-wrap">
            {editingLesson && !isDuplicateMode && !isMakeupMode ? (
              <div className="flex min-w-0 items-center gap-2 flex-wrap">
                {canEdit && onDelete && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onDelete(editingLesson)}
                    className="w-28 sm:w-32 shrink-0 justify-center px-3 py-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl font-bold flex items-center gap-1 transition cursor-pointer text-xs sm:text-sm disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa</span>
                  </button>
                )}
                {canEdit && onDuplicate && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onDuplicate}
                    className="w-28 sm:w-32 shrink-0 justify-center px-3 py-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer border border-blue-200 dark:border-blue-800 text-xs sm:text-sm disabled:opacity-50"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nhân đôi</span>
                  </button>
                )}
                {canEdit && onMakeupLesson && editingLesson.makeup_for_lesson_id == null && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onMakeupLesson}
                    className="w-28 sm:w-32 shrink-0 justify-center px-3 py-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer border border-amber-200 dark:border-amber-800 text-xs sm:text-sm disabled:opacity-50"
                    title="Tạo buổi học bù cho ca học này"
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Học bù</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenAttendance}
                  className="w-28 sm:w-32 shrink-0 justify-center px-3 py-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer border border-emerald-200 dark:border-emerald-800 text-xs sm:text-sm"
                  title="Mở màn hình điểm danh cho ca học này"
                >
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Điểm danh</span>
                </button>
              </div>
            ) : <div />}

            <div className="ml-auto flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-slate-500 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] font-semibold cursor-pointer text-xs sm:text-sm disabled:opacity-50"
              >
                {isReadOnly ? 'Đóng' : 'Hủy'}
              </button>
              {!isReadOnly && (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition shadow-xs cursor-pointer text-xs sm:text-sm disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {isSubmitting
                      ? 'Đang lưu...'
                      : isMakeupMode
                      ? 'Tạo buổi học bù'
                      : isDuplicateMode
                      ? 'Tạo buổi học mới'
                      : editingLesson
                      ? 'Lưu'
                      : 'Xếp lịch ngay'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </form>
      </Modal>

      {confirmDialog && onCloseConfirmDialog && (
        <ConfirmModal
          isOpen
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmText={confirmDialog.confirmText}
          isDestructive={confirmDialog.isDestructive}
          onConfirm={confirmDialog.onConfirm}
          onClose={onCloseConfirmDialog}
        />
      )}

      {pendingNavLessonId !== null && (
        <ConfirmModal
          isOpen
          title="Rời biểu mẫu chưa lưu?"
          message="Bạn có thay đổi chưa lưu cho buổi học này. Chuyển sang màn hình Điểm danh sẽ hủy các thay đổi chưa lưu."
          confirmText="Bỏ thay đổi & Điểm danh"
          isDestructive
          onConfirm={() => {
            const targetId = pendingNavLessonId;
            setPendingNavLessonId(null);
            setIsFormDirty(false);
            navigate(`/attendance?lesson_id=${targetId}`);
            onClose();
          }}
          onClose={() => setPendingNavLessonId(null)}
        />
      )}
    </>
  );
};
