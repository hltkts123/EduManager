import React from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  MapPin,
  RefreshCw,
  Repeat,
  Search,
  Users,
  Video,
} from 'lucide-react';
import { ClassItem, Lesson, Subject } from '../../types';
import { DatePicker } from '../../components/DatePicker';
import { getSubjectColor } from '../../utils/subjectColors';
import { formatClassName } from '../../utils/formatters';
import {
  getEffectiveCounts,
  type WeekDayDotStatus,
  type WeekDaySummary,
} from './attendanceStatusUtils';

const getDotClassName = (status: WeekDayDotStatus, isSelected: boolean): string => {
  if (status === 'none') return 'bg-transparent';
  if (status === 'complete') {
    return isSelected
      ? 'bg-emerald-300 ring-1 ring-emerald-950/25'
      : 'bg-emerald-500 dark:bg-emerald-400';
  }
  if (status === 'missing') {
    return isSelected
      ? 'bg-rose-300 ring-1 ring-rose-950/25'
      : 'bg-rose-500 dark:bg-rose-400';
  }
  // upcoming (chưa học): giữ màu xanh dương như hiện tại
  return isSelected
    ? 'bg-blue-100 dark:bg-blue-100'
    : 'bg-blue-500 dark:bg-blue-400';
};

const getDotStatusLabel = (status: WeekDayDotStatus): string => {
  if (status === 'complete') return 'Đã điểm danh đầy đủ';
  if (status === 'missing') return 'Chưa điểm danh / điểm danh thiếu';
  if (status === 'upcoming') return 'Chưa tới giờ học';
  return 'Không có buổi học';
};

interface AttendanceDateBarProps {
  selectedDate: string;
  todayStr: string;
  weekDays: WeekDaySummary[];
  onDateChange: (date: string) => void;
  onShiftDate: (offset: number) => void;
}

export const AttendanceDateBar: React.FC<AttendanceDateBarProps> = ({
  selectedDate,
  todayStr,
  weekDays,
  onDateChange,
  onShiftDate,
}) => {
  return (
    <section
      aria-label="Chọn ngày điểm danh"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-[#30415f] dark:bg-[#151e34] space-y-2.5"
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Left: Expanded Date Picker Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label
            htmlFor="attendance-date-picker"
            className="text-xs font-bold text-slate-700 dark:text-[#c1d0e8] flex items-center gap-1.5 mr-1"
          >
            <Calendar className="w-4 h-4 text-blue-600" aria-hidden="true" />
            <span>Chọn ngày</span>
          </label>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onShiftDate(-1)}
              aria-label="Ngày trước"
              title="Lùi lại 1 ngày"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 dark:border-[#3b4f72] dark:bg-[#151e34] dark:text-[#c1d0e8] dark:hover:border-indigo-300 dark:hover:bg-[#284584]/60 dark:hover:text-[#b0c1ff] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="w-[215px] sm:w-[235px]">
              <DatePicker
                id="attendance-date-picker"
                value={selectedDate}
                onChange={onDateChange}
                placeholder="dd/mm/yyyy"
                className="w-full"
                ariaLabel="Chọn ngày điểm danh"
                showWeekday
              />
            </div>
            <button
              type="button"
              onClick={() => onShiftDate(1)}
              aria-label="Ngày sau"
              title="Tiến tới 1 ngày"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 dark:border-[#3b4f72] dark:bg-[#151e34] dark:text-[#c1d0e8] dark:hover:border-indigo-300 dark:hover:bg-[#284584]/60 dark:hover:text-[#b0c1ff] cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onDateChange(todayStr)}
            className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50/70 text-xs font-bold text-blue-700 hover:bg-blue-100 transition dark:border-[#38518a] dark:bg-[#1d3263]/60 dark:text-[#a9bcff] dark:hover:bg-[#284584]/80 cursor-pointer"
          >
            Hôm nay
          </button>
        </div>

        {/* Right: Spacious 7-Day Strip with 3-Color Attendance Status Dots */}
        <div className="flex-1 min-w-0 xl:max-w-3xl">
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {weekDays.map((w) => {
              const statusText = getDotStatusLabel(w.dotStatus);
              return (
                <button
                  key={w.iso}
                  type="button"
                  aria-pressed={w.isSelected}
                  aria-label={`Ngày ${w.dayNumber}/${w.month}, ${w.count} ca học, ${statusText}`}
                  onClick={() => onDateChange(w.iso)}
                  className={`flex flex-col items-center justify-center py-2 px-1 sm:px-2 rounded-xl border text-center transition cursor-pointer ${
                    w.isSelected
                      ? 'border-blue-500 bg-blue-600 text-white font-bold shadow-xs'
                      : w.isToday
                      ? 'border-blue-300 bg-blue-50 text-blue-700 font-bold dark:border-[#38518a] dark:bg-[#1d3263]/60 dark:text-[#a9bcff]'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:bg-slate-50 dark:border-[#30415f] dark:bg-[#151e34] dark:text-[#c1d0e8]'
                  }`}
                  title={`Ngày ${w.dayNumber}/${w.month} (${w.count} ca) — ${statusText}`}
                >
                  <div className="flex items-center justify-center gap-1 leading-none">
                    <span className={`text-[11px] font-semibold ${w.isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-[#8fa3c2]'}`}>
                      {w.label}
                    </span>
                    <span className="text-xs sm:text-sm font-extrabold">{w.dayNumber}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-center gap-1">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full shrink-0 ${getDotClassName(w.dotStatus, w.isSelected)}`}
                    />
                    <span
                      className={`hidden sm:inline text-[10px] font-semibold leading-none ${
                        w.isSelected
                          ? 'text-blue-100'
                          : w.count > 0
                          ? 'text-slate-500 dark:text-[#9fb0cc]'
                          : 'text-slate-300 dark:text-[#5c7091]'
                      }`}
                    >
                      {w.count} ca
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[11px] font-medium text-slate-500 dark:text-[#9fb0cc]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400" aria-hidden="true" />
          Đã điểm danh đủ
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500 dark:bg-rose-400" aria-hidden="true" />
          Chưa ĐD / thiếu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-blue-500 dark:bg-blue-400" aria-hidden="true" />
          Chưa học
        </span>
      </div>
    </section>
  );
};

const getLessonAttendanceStatus = (lesson: Lesson, totalStudents: number) => {
  const markedCount = lesson.attendance_count ?? 0;

  if (lesson.status === 'cancelled') {
    return {
      label: 'Đã hủy',
      done: true,
      inactive: true,
      className: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    };
  }
  if (lesson.status === 'rescheduled') {
    return {
      label: 'Đã dời lịch',
      done: true,
      inactive: true,
      className: 'bg-slate-200 text-slate-700 dark:bg-[#2b3b5c] dark:text-[#c1d0e8]',
    };
  }
  if (markedCount === 0) {
    return {
      label: 'Chưa ĐD',
      done: false,
      inactive: false,
      className: 'bg-slate-100 text-slate-600 dark:bg-[#2b3b5c] dark:text-[#c1d0e8]',
    };
  }
  if (totalStudents > 0 && markedCount >= totalStudents) {
    return {
      label: `Xong ${markedCount}/${totalStudents}`,
      done: true,
      inactive: false,
      className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    };
  }
  return {
    label: totalStudents > 0 ? `ĐD ${markedCount}/${totalStudents}` : 'Đã ĐD',
    done: totalStudents === 0 && Boolean(lesson.attendance_recorded || markedCount > 0),
    inactive: false,
    className: 'bg-blue-100 text-blue-700 dark:bg-[#1d3263]/70 dark:text-[#a9bcff]',
  };
};

interface AttendanceLessonSidebarProps {
  selectedDate: string;
  lessons: Lesson[];
  filteredLessons: Lesson[];
  selectedLessonId: string;
  selectedLesson: Lesson | null;
  onSelectLesson: (id: string) => void;
  lessonSearchQuery: string;
  onLessonSearchChange: (q: string) => void;
  lessonFilterStatus: 'all' | 'attended' | 'unattended';
  onLessonFilterStatusChange: (status: 'all' | 'attended' | 'unattended') => void;
  loadingLessons: boolean;
  lessonsError: string | null;
  onRetryLessons: () => void;
  subjectMap: Map<number, Subject>;
  classMap: Map<number, ClassItem>;
  studentMap: Map<number, string>;
}

export const AttendanceLessonSidebar: React.FC<AttendanceLessonSidebarProps> = ({
  selectedDate,
  lessons,
  filteredLessons,
  selectedLessonId,
  selectedLesson,
  onSelectLesson,
  lessonSearchQuery,
  onLessonSearchChange,
  lessonFilterStatus,
  onLessonFilterStatusChange,
  loadingLessons,
  lessonsError,
  onRetryLessons,
  subjectMap,
  classMap,
  studentMap,
}) => {
  const renderLessonCard = (les: Lesson) => {
    const cls = classMap.get(les.class_id);
    const { effectiveStudentIds, totalStudents } = getEffectiveCounts(les, cls);
    const attendanceStatus = getLessonAttendanceStatus(les, totalStudents);
    const isSelected = String(les.id) === selectedLessonId;
    const subject = subjectMap.get(les.subject_id || 0);
    const subjectColor = getSubjectColor(les.subject_id, subject?.calendar_color);
    const classLabel = formatClassName(cls?.name || les.class_name) || `Lớp #${les.class_id}`;

    const studentNames = effectiveStudentIds
      .map((id) => studentMap.get(id))
      .filter((n): n is string => Boolean(n));
    const studentTooltip = studentNames.length > 0
      ? studentNames.join(', ')
      : totalStudents > 0
      ? `${totalStudents} học sinh`
      : 'Chưa có học sinh';

    return (
      <button
        key={les.id}
        type="button"
        aria-pressed={isSelected}
        onClick={() => onSelectLesson(String(les.id))}
        className={`group flex w-full flex-col gap-1 rounded-xl border p-2.5 text-left text-xs transition cursor-pointer ${
          isSelected
            ? 'border-blue-500 bg-blue-50/90 ring-2 ring-blue-500/25 shadow-xs dark:border-indigo-300 dark:bg-[#1d3263]/65'
            : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 dark:border-[#3b4f72] dark:bg-[#151e34] dark:hover:border-[#6a82ad]'
        }`}
        style={{
          borderLeftWidth: 4,
          borderLeftColor: subjectColor,
        }}
        title={`${classLabel} · ${les.start_time?.slice(0, 5)}–${les.end_time?.slice(0, 5)} | ${studentTooltip}`}
      >
        {/* Row 1: Class + Subject + Status Badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-bold text-slate-900 dark:text-[#eef4ff] truncate">
              {classLabel}
            </span>
            {(les.subject_name || subject?.name) && (
              <span className="text-[11px] font-medium text-slate-500 dark:text-[#9fb0cc] truncate shrink-0">
                · {les.subject_name || subject?.name}
              </span>
            )}
          </div>
          <span className={`inline-flex shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-bold ${attendanceStatus.className}`}>
            {attendanceStatus.label}
          </span>
        </div>

        {/* Row 2: Time + Mode/Location + Student Count */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#9fb0cc]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-slate-700 dark:text-[#c1d0e8] shrink-0">
              {les.start_time?.slice(0, 5)}–{les.end_time?.slice(0, 5)}
            </span>
            {les.mode === 'online' ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700 dark:bg-[#1d3263] dark:text-[#a9bcff] shrink-0">
                <Video className="w-2.5 h-2.5" aria-hidden="true" /> Online
              </span>
            ) : les.location ? (
              <span className="inline-flex items-center gap-0.5 truncate">
                <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{les.location}</span>
              </span>
            ) : null}
            {les.makeup_for_lesson_id != null && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
                Bù
              </span>
            )}
            {les.series_id && (
              <span title="Ca học định kỳ" className="shrink-0">
                <Repeat className="w-3 h-3 text-blue-500" aria-hidden="true" />
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-[#c1d0e8] shrink-0">
            <Users className="w-3 h-3 text-slate-400" aria-hidden="true" />
            {totalStudents > 0 ? `${totalStudents} HS` : '0 HS'}
          </span>
        </div>
      </button>
    );
  };

  const pendingLessons: Lesson[] = [];
  const completedLessons: Lesson[] = [];
  if (lessonFilterStatus === 'all') {
    filteredLessons.forEach((les) => {
      const cls = classMap.get(les.class_id);
      const { totalStudents } = getEffectiveCounts(les, cls);
      const status = getLessonAttendanceStatus(les, totalStudents);
      if (status.done) {
        completedLessons.push(les);
      } else {
        pendingLessons.push(les);
      }
    });
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700 dark:text-[#c1d0e8]">
          Buổi học trong ngày
        </span>
        <span className="text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc]">
          {filteredLessons.length}/{lessons.length} ca
        </span>
      </div>

      {/* Search & 3-Tab Filter */}
      {lessons.length > 0 && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              aria-label="Tìm buổi học trong ngày"
              placeholder="Tìm lớp, học sinh, giờ học..."
              value={lessonSearchQuery}
              onChange={(e) => onLessonSearchChange(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-slate-800 dark:text-[#dbe5f5] focus:outline-hidden focus:border-blue-400"
            />
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#1c2944]">
            {([
              { key: 'all', label: 'Tất cả' },
              { key: 'unattended', label: 'Chưa xong' },
              { key: 'attended', label: 'Đã ĐD' },
            ] as const).map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={lessonFilterStatus === item.key}
                onClick={() => onLessonFilterStatusChange(item.key)}
                className={`py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  lessonFilterStatus === item.key
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-[#9fb0cc] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {lessonsError ? (
        <div role="alert" className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <span className="truncate">{lessonsError}</span>
          <button
            type="button"
            onClick={onRetryLessons}
            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      ) : loadingLessons ? (
        <div className="p-3 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs font-semibold text-slate-500 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
          <span>Đang tải danh sách ca học...</span>
        </div>
      ) : lessons.length === 0 ? (
        <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Không có buổi học nào trong ngày này.</span>
        </div>
      ) : filteredLessons.length === 0 ? (
        <div className="p-3 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs font-medium text-slate-500 text-center">
          Không tìm thấy ca học nào phù hợp bộ lọc.
        </div>
      ) : (
        <div
          className="max-h-[600px] space-y-3 overflow-y-auto pr-0.5"
          aria-label={`Danh sách ${filteredLessons.length} buổi học ngày ${selectedDate}`}
        >
          {lessonFilterStatus === 'all' ? (
            <>
              {pendingLessons.length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Chưa xong ({pendingLessons.length})
                  </div>
                  <div className="space-y-1.5">
                    {pendingLessons.map(renderLessonCard)}
                  </div>
                </div>
              )}

              {completedLessons.length > 0 && (
                <div className={`space-y-1.5 ${pendingLessons.length > 0 ? 'pt-2 border-t border-slate-100 dark:border-[#30415f]' : ''}`}>
                  <div className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Đã điểm danh xong ({completedLessons.length})
                  </div>
                  <div className="space-y-1.5 opacity-90">
                    {completedLessons.map(renderLessonCard)}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              {filteredLessons.map(renderLessonCard)}
            </div>
          )}
        </div>
      )}

      {selectedLesson?.makeup_for_lesson_id != null && (
        <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 font-semibold pt-1">
          <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-full text-[10px] font-bold">
            Học bù
          </span>
          <span className="truncate">Liên kết ca học gốc #{selectedLesson.makeup_for_lesson_id}</span>
        </div>
      )}
    </div>
  );
};
