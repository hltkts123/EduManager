import React, { useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MapPin,
  MessageCircle,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  Users,
  Video,
} from 'lucide-react';
import { ClassItem, Lesson, Student, Subject } from '../../types';
import { getSubjectColor } from '../../utils/subjectColors';
import { formatClassName } from '../../utils/formatters';
import { buildZaloChatUrl } from '../../utils/parentContact';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../utils/vietnameseSearch';
import { getEffectiveCounts } from './attendanceStatusUtils';
import type { AttendanceLockStatus, SaveIndicatorState } from './AttendanceStudentTable';

export type AttendanceMap = Record<number, { status: string; notes: string }>;
export type DayLessonFilter = 'all' | 'unmarked' | 'absent' | 'done';

const ATTENDANCE_STATUS_OPTIONS = [
  { value: 'present', label: 'Có mặt', color: 'bg-emerald-600 text-white shadow-xs' },
  { value: 'late', label: 'Đi muộn', color: 'bg-indigo-600 text-white shadow-xs' },
  { value: 'absent', label: 'Vắng', color: 'bg-rose-600 text-white shadow-xs' },
  { value: 'excused', label: 'Có phép', color: 'bg-amber-600 text-white shadow-xs' },
];

interface AttendanceDayLessonListProps {
  selectedDate: string;
  todayStr: string;
  lessons: Lesson[];
  loadingLessons: boolean;
  lessonsError: string | null;
  onRetryLessons: () => void;
  classMap: Map<number, ClassItem>;
  subjectMap: Map<number, Subject>;
  studentsByLesson: Record<number, Student[]>;
  attendanceByLesson: Record<number, AttendanceMap>;
  lockStatusByLesson: Record<number, AttendanceLockStatus | null>;
  saveStateByLesson: Record<number, SaveIndicatorState>;
  saveErrorByLesson: Record<number, string | null>;
  canManageAttendance: boolean;
  dayFilter: DayLessonFilter;
  onDayFilterChange: (filter: DayLessonFilter) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  collapsedLessonIds: Set<number>;
  onToggleCollapse: (lessonId: number) => void;
  onCollapseAllDone: (doneIds: number[]) => void;
  onExpandAll: () => void;
  focusedLessonId: number | null;
  onStatusChange: (lessonId: number, studentId: number, status: string) => void;
  onNotesChange: (lessonId: number, studentId: number, notes: string) => void;
  onNotesBlur: (lessonId: number) => void;
  onMarkLessonPresentAll: (lessonId: number) => void;
  onRequestResetLesson: (lessonId: number) => void;
  onRetryLessonSave: (lessonId: number) => void;
  onCopyZaloNotice: (lesson: Lesson, student: Student, status: 'absent' | 'late' | 'excused', notes: string) => void;
}

export const AttendanceDayLessonList: React.FC<AttendanceDayLessonListProps> = ({
  selectedDate,
  todayStr,
  lessons,
  loadingLessons,
  lessonsError,
  onRetryLessons,
  classMap,
  subjectMap,
  studentsByLesson,
  attendanceByLesson,
  lockStatusByLesson,
  saveStateByLesson,
  saveErrorByLesson,
  canManageAttendance,
  dayFilter,
  onDayFilterChange,
  searchQuery,
  onSearchQueryChange,
  collapsedLessonIds,
  onToggleCollapse,
  onCollapseAllDone,
  onExpandAll,
  focusedLessonId,
  onStatusChange,
  onNotesChange,
  onNotesBlur,
  onMarkLessonPresentAll,
  onRequestResetLesson,
  onRetryLessonSave,
  onCopyZaloNotice,
}) => {
  const normalizedQuery = useMemo(() => normalizeVietnameseSearch(searchQuery), [searchQuery]);

  const enrichedLessons = useMemo(() => {
    return lessons.map((les) => {
      const cls = classMap.get(les.class_id);
      const subject = subjectMap.get(les.subject_id || 0);
      const subjectColor = getSubjectColor(les.subject_id, subject?.calendar_color);
      const classTitle = formatClassName(cls?.name || les.class_name) || `Lớp #${les.class_id}`;
      const subjectName = les.subject_name || subject?.name || '';
      const timeRange = `${les.start_time?.slice(0, 5)}–${les.end_time?.slice(0, 5)}`;
      const roster = studentsByLesson[les.id] || [];
      const attMap = attendanceByLesson[les.id] || {};
      const lockStatus = lockStatusByLesson[les.id] || null;
      const { totalStudents: fallbackTotal } = getEffectiveCounts(les, cls);
      const totalStudents = roster.length > 0 ? roster.length : fallbackTotal;

      let presentCount = 0;
      let lateCount = 0;
      let absentCount = 0;
      let excusedCount = 0;
      let unmarkedCount = 0;

      if (roster.length > 0) {
        roster.forEach((st) => {
          const stStatus = attMap[st.id]?.status || 'unmarked';
          if (stStatus === 'present') presentCount += 1;
          else if (stStatus === 'late') lateCount += 1;
          else if (stStatus === 'absent') absentCount += 1;
          else if (stStatus === 'excused') excusedCount += 1;
          else unmarkedCount += 1;
        });
      } else {
        const markedFallback = les.attendance_count ?? 0;
        presentCount = markedFallback;
        unmarkedCount = Math.max(0, totalStudents - markedFallback);
      }

      const markedCount = Math.max(0, totalStudents - unmarkedCount);
      const isInactive = les.status === 'cancelled' || les.status === 'rescheduled';
      const isDone = isInactive || (totalStudents > 0 ? unmarkedCount === 0 : Boolean(les.attendance_recorded));

      const isCancelled = les.status === 'cancelled';
      const isRescheduled = les.status === 'rescheduled';
      const isFuture = Boolean(les.date && les.date > todayStr);
      const isClassDeleted = cls?.deleted_at != null;
      const isPaidLocked = Boolean(lockStatus && !lockStatus.can_edit);
      const isEditingDisabled = !canManageAttendance || isCancelled || isRescheduled || isFuture || isClassDeleted || isPaidLocked;

      const blockedReason = isCancelled
        ? 'Buổi học này đã bị hủy, không thể điểm danh.'
        : isRescheduled
        ? 'Buổi học này đã được dời lịch, không thể điểm danh.'
        : isFuture
        ? 'Buổi học diễn ra trong tương lai, không thể điểm danh trước.'
        : isClassDeleted
        ? 'Lớp học của buổi học này đã bị xóa mềm, không thể điểm danh.'
        : isPaidLocked
        ? lockStatus?.warning_message || 'Kỳ học đã ghi nhận thu học phí. Chỉ Quản trị viên mới được sửa điểm danh.'
        : !canManageAttendance
        ? 'Tài khoản của bạn chỉ có quyền xem điểm danh.'
        : null;

      return {
        les,
        cls,
        subjectColor,
        classTitle,
        subjectName,
        timeRange,
        roster,
        attMap,
        lockStatus,
        totalStudents,
        markedCount,
        unmarkedCount,
        absentCount,
        presentCount,
        lateCount,
        excusedCount,
        isInactive,
        isDone,
        isEditingDisabled,
        blockedReason,
      };
    });
  }, [lessons, classMap, subjectMap, studentsByLesson, attendanceByLesson, lockStatusByLesson, todayStr, canManageAttendance]);

  const dayTotals = useMemo(() => {
    let totalStudents = 0;
    let unmarkedStudents = 0;
    let absentStudents = 0;
    let doneLessons = 0;
    const doneLessonIds: number[] = [];

    enrichedLessons.forEach((item) => {
      totalStudents += item.totalStudents;
      unmarkedStudents += item.unmarkedCount;
      absentStudents += item.absentCount;
      if (item.isDone) {
        doneLessons += 1;
        doneLessonIds.push(item.les.id);
      }
    });

    return {
      totalLessons: enrichedLessons.length,
      totalStudents,
      unmarkedStudents,
      absentStudents,
      doneLessons,
      doneLessonIds,
    };
  }, [enrichedLessons]);

  const visibleLessons = useMemo(() => {
    return enrichedLessons
      .map((item) => {
        if (dayFilter === 'done' && !item.isDone) return null;
        if (dayFilter === 'unmarked' && item.unmarkedCount === 0) return null;
        if (dayFilter === 'absent' && item.absentCount === 0) return null;

        const lessonHeaderHaystack = `${item.timeRange} ${item.classTitle} ${item.subjectName} ${item.les.location || ''}`;
        const headerMatchesQuery = !normalizedQuery || matchesVietnameseSearch(lessonHeaderHaystack, normalizedQuery);

        const filteredRoster = item.roster.filter((st) => {
          const stStatus = item.attMap[st.id]?.status || 'unmarked';
          if (dayFilter === 'unmarked' && stStatus !== 'unmarked') return false;
          if (dayFilter === 'absent' && stStatus !== 'absent') return false;
          if (normalizedQuery && !headerMatchesQuery) {
            if (!matchesVietnameseSearch(`${st.full_name} ${st.code}`, normalizedQuery)) {
              return false;
            }
          }
          return true;
        });

        if (normalizedQuery && !headerMatchesQuery && filteredRoster.length === 0) {
          return null;
        }
        if ((dayFilter === 'unmarked' || dayFilter === 'absent') && filteredRoster.length === 0) {
          return null;
        }

        return { ...item, visibleRoster: filteredRoster };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [enrichedLessons, dayFilter, normalizedQuery]);

  const areAllDoneCollapsed = dayTotals.doneLessonIds.length > 0
    && dayTotals.doneLessonIds.every((id) => collapsedLessonIds.has(id));

  const renderZaloButton = (lesson: Lesson, student: Student, status: string, notes: string) => {
    if (status !== 'absent' && status !== 'late' && status !== 'excused') {
      return null;
    }
    const hasZalo = Boolean(buildZaloChatUrl(student.parent_phone));
    const tooltip = hasZalo
      ? `Sao chép & mở Zalo phụ huynh (${student.parent_phone})`
      : 'Chưa có SĐT phụ huynh — bấm để sao chép nội dung';
    return (
      <button
        type="button"
        onClick={() => onCopyZaloNotice(lesson, student, status, notes)}
        title={tooltip}
        aria-label={tooltip}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition shrink-0 cursor-pointer ${
          hasZalo
            ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70'
            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-[#30415f] dark:bg-[#1c2944] dark:text-[#aab8d0] dark:hover:bg-[#26395d]'
        }`}
      >
        <MessageCircle className="h-3 w-3" aria-hidden="true" />
        <span>Zalo</span>
      </button>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Unified Day Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-[#30415f] dark:bg-[#151e34] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-[#c1d0e8] mr-1">
            Buổi học trong ngày
          </span>

          {lessons.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc nhanh các ca học trong ngày">
              {([
                {
                  key: 'all' as const,
                  label: `Tất cả (${dayTotals.totalLessons} ca · ${dayTotals.totalStudents} HS)`,
                },
                {
                  key: 'unmarked' as const,
                  label: `Chưa ĐD (${dayTotals.unmarkedStudents})`,
                },
                {
                  key: 'absent' as const,
                  label: `Vắng (${dayTotals.absentStudents})`,
                },
                {
                  key: 'done' as const,
                  label: `Đã xong (${dayTotals.doneLessons} ca)`,
                },
              ]).map((pill) => {
                const isActive = dayFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onDayFilterChange(pill.key)}
                    className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      isActive
                        ? 'border-blue-500 bg-blue-600 text-white shadow-2xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#c1d0e8] dark:hover:bg-[#26395d]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {lessons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dayTotals.doneLessonIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (areAllDoneCollapsed) onExpandAll();
                  else onCollapseAllDone(dayTotals.doneLessonIds);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
              >
                {areAllDoneCollapsed ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Mở tất cả ca</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Gập {dayTotals.doneLessonIds.length} ca đã xong</span>
                  </>
                )}
              </button>
            )}

            <div className="relative flex-1 sm:flex-none sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label="Tìm buổi học hoặc học sinh trong ngày"
                placeholder="Tìm lớp, tên HS, giờ học..."
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-slate-800 dark:text-[#dbe5f5] focus:outline-hidden focus:border-blue-400"
              />
            </div>
          </div>
        )}
      </div>

      {/* States & Grouped Lesson Cards */}
      {lessonsError ? (
        <div role="alert" className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-2xl text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{lessonsError}</span>
          <button
            type="button"
            onClick={onRetryLessons}
            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      ) : loadingLessons ? (
        <div className="p-10 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-white dark:bg-[#151e34] text-center text-xs font-bold text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-600" />
          Đang tải danh sách ca học và điểm danh trong ngày...
        </div>
      ) : lessons.length === 0 ? (
        <div className="p-8 rounded-2xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20 text-center text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Không có buổi học nào trong ngày này.</span>
        </div>
      ) : visibleLessons.length === 0 ? (
        <div className="p-10 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-white dark:bg-[#151e34] text-center text-xs font-medium text-slate-500">
          Không tìm thấy buổi học hoặc học sinh nào phù hợp bộ lọc.
        </div>
      ) : (
        <div
          className="space-y-3"
          aria-label={`Danh sách ${visibleLessons.length} buổi học ngày ${selectedDate}`}
        >
          {visibleLessons.map((item) => {
            const {
              les,
              subjectColor,
              classTitle,
              subjectName,
              timeRange,
              visibleRoster,
              attMap,
              lockStatus,
              totalStudents,
              markedCount,
              unmarkedCount,
              isDone,
              isEditingDisabled,
              blockedReason,
            } = item;

            const isCollapsed = collapsedLessonIds.has(les.id);
            const isFocused = focusedLessonId === les.id;
            const saveState = saveStateByLesson[les.id] || 'idle';
            const saveError = saveErrorByLesson[les.id] || null;

            const statusBadge = les.status === 'cancelled'
              ? { label: 'Đã hủy', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' }
              : les.status === 'rescheduled'
              ? { label: 'Đã dời lịch', cls: 'bg-slate-200 text-slate-700 dark:bg-[#2b3b5c] dark:text-[#c1d0e8]' }
              : isDone && totalStudents > 0
              ? { label: `✓ Xong ${markedCount}/${totalStudents}`, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' }
              : totalStudents > 0
              ? {
                  label: markedCount > 0 ? `Còn ${unmarkedCount}/${totalStudents} chưa ĐD` : `Chưa ĐD (${totalStudents} HS)`,
                  cls: markedCount > 0
                    ? 'bg-blue-100 text-blue-700 dark:bg-[#1d3263]/70 dark:text-[#a9bcff]'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
                }
              : { label: '0 HS', cls: 'bg-slate-100 text-slate-600 dark:bg-[#2b3b5c] dark:text-[#c1d0e8]' };

            return (
              <section
                key={les.id}
                id={`attendance-lesson-${les.id}`}
                className={`rounded-2xl border bg-white shadow-xs dark:bg-[#151e34] overflow-hidden transition ${
                  isFocused
                    ? 'border-blue-500 ring-2 ring-blue-500/20 dark:border-indigo-300'
                    : 'border-slate-200 dark:border-[#30415f]'
                }`}
                style={{ borderLeftWidth: 4, borderLeftColor: subjectColor }}
              >
                {/* Lesson Group Header */}
                <div
                  className={`px-4 py-2.5 bg-slate-50/70 dark:bg-[#1a253d]/65 ${
                    isCollapsed ? '' : 'border-b border-slate-100 dark:border-[#30415f]'
                  } flex flex-wrap items-center justify-between gap-2.5`}
                >
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => onToggleCollapse(les.id)}
                    className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1 cursor-pointer focus:outline-hidden"
                    title={`${classTitle} · ${timeRange} (${isCollapsed ? 'Nhấn để mở' : 'Nhấn để gập'})`}
                  >
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-lg bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] text-slate-700 dark:text-[#dbe5f5] shrink-0">
                      {timeRange}
                    </span>
                    <span className="font-black text-sm text-slate-900 dark:text-[#f4f7ff] truncate">
                      {classTitle}
                    </span>
                    {subjectName && (
                      <span className="text-xs font-medium text-slate-500 dark:text-[#9fb0cc] truncate">
                        · {subjectName}
                      </span>
                    )}
                    {les.mode === 'online' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-100 text-blue-700 dark:bg-[#1d3263] dark:text-[#a9bcff] shrink-0">
                        <Video className="w-3 h-3" aria-hidden="true" /> Online
                      </span>
                    ) : les.location ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-[#1c2944] dark:text-[#c1d0e8] shrink-0">
                        <MapPin className="w-3 h-3" aria-hidden="true" /> {les.location}
                      </span>
                    ) : null}
                    {les.makeup_for_lesson_id != null && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300 shrink-0">
                        Học bù #{les.makeup_for_lesson_id}
                      </span>
                    )}
                    {les.series_id && (
                      <span title="Ca học định kỳ" className="shrink-0 text-blue-500">
                        <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    )}
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                    {totalStudents > 0 && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc] shrink-0">
                        <Users className="w-3 h-3" aria-hidden="true" /> {totalStudents} HS
                      </span>
                    )}
                  </button>

                  {/* Right Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {saveState === 'saving' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-[#8fa9ff]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang lưu...
                      </span>
                    )}
                    {saveState === 'saved' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Đã lưu
                      </span>
                    )}
                    {saveState === 'error' && (
                      <button
                        type="button"
                        onClick={() => onRetryLessonSave(les.id)}
                        title={saveError || 'Lưu thất bại'}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold cursor-pointer"
                      >
                        <AlertCircle className="w-3.5 h-3.5" /> Lưu lỗi · Thử lại
                      </button>
                    )}

                    {canManageAttendance && !isEditingDisabled && unmarkedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onMarkLessonPresentAll(les.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-bold transition shadow-2xs cursor-pointer"
                        title="Đánh dấu Có mặt cho các học sinh chưa điểm danh trong ca này"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Có mặt cả ca</span>
                      </button>
                    )}

                    {canManageAttendance && !isEditingDisabled && markedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onRequestResetLesson(les.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70 cursor-pointer"
                        title="Đặt lại điểm danh ca này về Chưa ĐD"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Đặt lại</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() => onToggleCollapse(les.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 transition dark:border-[#3b4f72] dark:bg-[#151e34] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
                    >
                      <span>{isCollapsed ? 'Mở' : 'Gập'}</span>
                      {isCollapsed ? (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Inline Content */}
                {!isCollapsed && (
                  <>
                    {blockedReason ? (
                      <div role="alert" className="mx-4 mt-3 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2 font-medium">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{blockedReason}</span>
                      </div>
                    ) : lockStatus?.has_paid_invoices && lockStatus.warning_message ? (
                      <div role="status" className="mx-4 mt-3 p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2 font-medium">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{lockStatus.warning_message}</span>
                      </div>
                    ) : null}

                    {visibleRoster.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        {item.roster.length === 0
                          ? 'Lớp học chưa có học sinh nào được ghi danh.'
                          : 'Không có học sinh nào trong ca phù hợp bộ lọc hiện tại.'}
                      </div>
                    ) : (
                      <>
                        {/* Desktop Inline Table (>= md) */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50/70 dark:bg-[#1c2944]/70 border-b border-slate-100 dark:border-[#30415f] text-slate-500 dark:text-[#9fb0cc] font-bold uppercase tracking-wider text-[10px]">
                              <tr>
                                <th scope="col" className="px-4 py-2 w-10 text-center whitespace-nowrap">#</th>
                                <th scope="col" className="px-3 py-2 min-w-[200px] whitespace-nowrap">Học sinh</th>
                                <th scope="col" className="px-3 py-2 text-center whitespace-nowrap">
                                  Điểm danh <span className="normal-case font-medium opacity-75">(bấm lại để hủy)</span>
                                </th>
                                <th scope="col" className="px-4 py-2 min-w-[220px]">Ghi chú & Báo PH</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
                              {visibleRoster.map((st, idx) => {
                                const currentStatus = attMap[st.id]?.status || 'unmarked';
                                const currentNotes = attMap[st.id]?.notes || '';
                                return (
                                  <tr key={st.id} className="hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 transition">
                                    <td className="px-4 py-2.5 text-center text-slate-400 font-mono whitespace-nowrap">{idx + 1}</td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                      <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">{st.full_name}</div>
                                    </td>
                                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                      <div
                                        className="inline-flex items-center gap-1 bg-slate-100 dark:bg-[#1c2944] p-1 rounded-xl"
                                        role="group"
                                        aria-label={`Điểm danh cho ${st.full_name}`}
                                      >
                                        {ATTENDANCE_STATUS_OPTIONS.map((opt) => {
                                          const isSelected = currentStatus === opt.value;
                                          return (
                                            <button
                                              key={opt.value}
                                              type="button"
                                              aria-pressed={isSelected}
                                              disabled={isEditingDisabled}
                                              title={isSelected ? 'Bấm lại để đưa về Chưa ĐD' : `Chấm ${opt.label}`}
                                              onClick={() => onStatusChange(les.id, st.id, opt.value)}
                                              className={`px-2.5 py-1.5 text-xs font-bold whitespace-nowrap rounded-lg transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                                isSelected
                                                  ? opt.color
                                                  : 'text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-200 dark:hover:bg-[#2b3b5c]'
                                              }`}
                                            >
                                              {opt.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </td>
                                    <td className="px-4 py-2.5 min-w-[220px]">
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="text"
                                          disabled={isEditingDisabled}
                                          aria-label={`Ghi chú điểm danh cho ${st.full_name}`}
                                          placeholder="Ghi chú buổi học..."
                                          value={currentNotes}
                                          onChange={(e) => onNotesChange(les.id, st.id, e.target.value)}
                                          onBlur={() => onNotesBlur(les.id)}
                                          className="min-w-[120px] flex-1 px-2.5 py-1.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-lg text-xs text-slate-700 dark:text-[#c1d0e8] focus:outline-hidden focus:border-blue-400 disabled:opacity-50 disabled:cursor-not-allowed"
                                        />
                                        {renderZaloButton(les, st, currentStatus, currentNotes)}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Card View (< md) */}
                        <div className="md:hidden divide-y divide-slate-100 dark:divide-[#30415f] attendance-mobile-list">
                          {visibleRoster.map((st, idx) => {
                            const currentStatus = attMap[st.id]?.status || 'unmarked';
                            const currentNotes = attMap[st.id]?.notes || '';

                            return (
                              <div
                                key={st.id}
                                data-testid={`attendance-card-${st.id}`}
                                className="p-3.5 space-y-2.5 bg-white dark:bg-[#151e34]"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-[#1c2944] text-slate-500 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                                      {idx + 1}
                                    </span>
                                    <div className="min-w-0">
                                      <h4 className="font-bold text-sm text-slate-900 dark:text-[#f4f7ff] truncate">
                                        {st.full_name}
                                      </h4>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {renderZaloButton(les, st, currentStatus, currentNotes)}
                                    <span
                                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                                        currentStatus === 'present'
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                          : currentStatus === 'late'
                                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                          : currentStatus === 'absent'
                                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                          : currentStatus === 'excused'
                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                          : 'bg-slate-100 text-slate-700 dark:bg-[#1c2944] dark:text-[#c1d0e8]'
                                      }`}
                                    >
                                      {currentStatus === 'present'
                                        ? 'Có mặt'
                                        : currentStatus === 'late'
                                        ? 'Đi muộn'
                                        : currentStatus === 'absent'
                                        ? 'Vắng'
                                        : currentStatus === 'excused'
                                        ? 'Có phép'
                                        : 'Chưa ĐD'}
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-[#1c2944]/80 rounded-xl">
                                  {ATTENDANCE_STATUS_OPTIONS.map((opt) => {
                                    const isSelected = currentStatus === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        aria-pressed={isSelected}
                                        disabled={isEditingDisabled}
                                        onClick={() => onStatusChange(les.id, st.id, opt.value)}
                                        className={`min-h-[42px] py-1.5 px-1 text-xs font-bold rounded-lg transition flex items-center justify-center text-center select-none active:scale-95 disabled:opacity-50 cursor-pointer ${
                                          isSelected
                                            ? opt.color
                                            : 'text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-200 dark:hover:bg-[#2b3b5c]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>

                                <input
                                  type="text"
                                  disabled={isEditingDisabled}
                                  aria-label={`Ghi chú điểm danh cho ${st.full_name}`}
                                  placeholder="Ghi chú buổi học (lý do vắng...)"
                                  value={currentNotes}
                                  onChange={(e) => onNotesChange(les.id, st.id, e.target.value)}
                                  onBlur={() => onNotesBlur(les.id)}
                                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs text-slate-700 dark:text-[#c1d0e8] focus:outline-hidden min-h-[38px] disabled:opacity-50 disabled:cursor-not-allowed"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
