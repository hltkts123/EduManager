import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Lesson, Student } from '../../types';

const ATTENDANCE_STATUS_OPTIONS = [
  { value: 'present', label: 'Có mặt', color: 'bg-emerald-600 text-white shadow-xs' },
  { value: 'late', label: 'Đi muộn', color: 'bg-indigo-600 text-white shadow-xs' },
  { value: 'absent', label: 'Vắng', color: 'bg-rose-600 text-white shadow-xs' },
  { value: 'excused', label: 'Có phép', color: 'bg-amber-600 text-white shadow-xs' },
];

export type SaveIndicatorState = 'idle' | 'saving' | 'saved' | 'error';

export interface AttendanceLockStatus {
  lesson_id: number;
  period: string;
  has_paid_invoices: boolean;
  paid_invoice_count: number;
  can_edit: boolean;
  warning_message: string | null;
}

interface AttendanceStudentTableProps {
  lessons: Lesson[];
  selectedLesson: Lesson | null;
  lessonTitle: string;
  lessonSubtitle: string;
  lessonColor?: string;
  students: Student[];
  filteredStudents: Student[];
  attendanceMap: Record<number, { status: string; notes: string }>;
  loading: boolean;
  detailError: string | null;
  onRetryDetail: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  filterStatus: string;
  onFilterStatusChange: (status: string) => void;
  isEditingDisabled: boolean;
  canManageAttendance: boolean;
  blockedReason: string | null;
  lockStatus: AttendanceLockStatus | null;
  saveState: SaveIndicatorState;
  saveError: string | null;
  onRetrySave: () => void;
  onStatusChange: (studentId: number, status: string) => void;
  onNotesChange: (studentId: number, notes: string) => void;
  onNotesBlur: () => void;
  onMarkLessonPresentAll: () => void;
  onRequestResetLesson: () => void;
  hasNextUnattended: boolean;
  onGoToNextUnattended: () => void;
  onCopyZaloNotice: (student: Student, status: 'absent' | 'late' | 'excused', notes: string) => void;
}

export const AttendanceStudentTable: React.FC<AttendanceStudentTableProps> = ({
  lessons,
  selectedLesson,
  lessonTitle,
  lessonSubtitle,
  lessonColor = '#2563eb',
  students,
  filteredStudents,
  attendanceMap,
  loading,
  detailError,
  onRetryDetail,
  searchQuery,
  onSearchChange,
  filterStatus,
  onFilterStatusChange,
  isEditingDisabled,
  canManageAttendance,
  blockedReason,
  lockStatus,
  saveState,
  saveError,
  onRetrySave,
  onStatusChange,
  onNotesChange,
  onNotesBlur,
  onMarkLessonPresentAll,
  onRequestResetLesson,
  hasNextUnattended,
  onGoToNextUnattended,
  onCopyZaloNotice,
}) => {
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let unmarkedCount = 0;

  students.forEach((st) => {
    const status = attendanceMap[st.id]?.status || 'unmarked';
    if (status === 'present') presentCount += 1;
    else if (status === 'late') lateCount += 1;
    else if (status === 'absent') absentCount += 1;
    else if (status === 'excused') excusedCount += 1;
    else unmarkedCount += 1;
  });

  const markedCount = students.length - unmarkedCount;
  const completionPct = students.length > 0 ? Math.round((markedCount / students.length) * 100) : 0;

  const toggleStatusFilter = (key: string) => {
    if (key === 'all') {
      onFilterStatusChange('all');
      return;
    }
    onFilterStatusChange(filterStatus === key ? 'all' : key);
  };

  const renderZaloButton = (student: Student, currentStatus: string, currentNotes: string) => {
    if (currentStatus !== 'absent' && currentStatus !== 'late' && currentStatus !== 'excused') {
      return null;
    }
    return (
      <button
        type="button"
        onClick={() => onCopyZaloNotice(student, currentStatus, currentNotes)}
        title="Sao chép tin nhắn Zalo báo phụ huynh"
        aria-label={`Sao chép tin nhắn Zalo cho ${student.full_name}`}
        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70 shrink-0 cursor-pointer"
      >
        <MessageCircle className="h-3 w-3" aria-hidden="true" />
        <span>Zalo</span>
      </button>
    );
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-[#30415f] dark:bg-[#151e34] flex flex-col">
      {/* Minimal 1-Row Lesson Header + Progress Bar */}
      {selectedLesson && (
        <div className="px-4 pt-3.5 pb-3 border-b border-slate-100 dark:border-[#30415f] space-y-2.5 bg-slate-50/40 dark:bg-[#1a253d]/50">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: lessonColor }}
                />
                <h2 className="text-base font-black text-slate-900 dark:text-[#f4f7ff] truncate">
                  {lessonTitle}
                </h2>
                {selectedLesson.makeup_for_lesson_id != null && (
                  <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-full text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    Học bù #{selectedLesson.makeup_for_lesson_id}
                  </span>
                )}
                {students.length > 0 && (
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      markedCount >= students.length
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-blue-100 text-blue-700 dark:bg-[#1d3263]/70 dark:text-[#a9bcff]'
                    }`}
                  >
                    {markedCount}/{students.length} ({completionPct}%)
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-slate-500 dark:text-[#9fb0cc] mt-0.5 truncate">
                {lessonSubtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
              {/* Inline Student Search */}
              <div className="relative flex-1 sm:flex-none sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Tìm học sinh theo tên hoặc mã"
                  placeholder="Tìm tên, mã HS..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden focus:border-blue-400 text-slate-800 dark:text-[#dbe5f5]"
                />
              </div>
            </div>
          </div>

          {/* Thin Progress Bar */}
          {students.length > 0 && (
            <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-[#233252] overflow-hidden" aria-hidden="true">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${completionPct}%` }}
              />
            </div>
          )}

          {/* Blocked or Paid-Period Warning Banner */}
          {blockedReason ? (
            <div role="alert" className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{blockedReason}</span>
            </div>
          ) : lockStatus?.has_paid_invoices && lockStatus.warning_message ? (
            <div role="status" className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{lockStatus.warning_message}</span>
            </div>
          ) : null}
        </div>
      )}

      {/* Table Content — Starts Immediately Below Header */}
      {detailError ? (
        <div role="alert" className="p-8 text-center space-y-3">
          <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">{detailError}</div>
          <button
            type="button"
            onClick={onRetryDetail}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Tải lại danh sách
          </button>
        </div>
      ) : loading ? (
        <div className="p-12 text-center text-xs font-bold text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-600" />
          Đang tải dữ liệu điểm danh...
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-400">
          {lessons.length === 0
            ? 'Không có buổi học nào trong ngày này.'
            : !selectedLesson
            ? 'Vui lòng chọn một buổi học để điểm danh.'
            : students.length === 0
            ? 'Lớp học chưa có học sinh nào được ghi danh.'
            : 'Không tìm thấy học sinh phù hợp với bộ lọc.'}
        </div>
      ) : (
        <>
          {/* Desktop Table View (>= md) */}
          <div
            tabIndex={0}
            role="region"
            aria-label={`Bảng điểm danh ${lessonTitle}`}
            className="hidden md:block overflow-x-auto focus:outline-hidden"
          >
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#1c2944] border-b border-slate-200 dark:border-[#30415f] text-slate-500 dark:text-[#9fb0cc] font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th scope="col" className="px-3 py-2.5 w-10 text-center whitespace-nowrap">#</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">Học sinh</th>
                  <th scope="col" className="px-2.5 py-2.5 text-center whitespace-nowrap">
                    Trạng thái <span className="normal-case font-medium opacity-75">(bấm lại để hủy)</span>
                  </th>
                  <th scope="col" className="px-3 py-2.5 min-w-[190px]">Ghi chú & Báo PH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
                {filteredStudents.map((st, idx) => {
                  const currentStatus = attendanceMap[st.id]?.status || 'unmarked';
                  const currentNotes = attendanceMap[st.id]?.notes || '';

                  return (
                    <tr key={st.id} className="hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 transition">
                      <td className="px-3 py-2.5 text-center text-slate-400 font-mono whitespace-nowrap">{idx + 1}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">{st.full_name}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {st.code}
                          {currentStatus === 'unmarked' && (
                            <span className="font-sans text-slate-400 dark:text-[#7f93b2]"> · Chưa ĐD</span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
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
                                onClick={() => onStatusChange(st.id, opt.value)}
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
                      <td className="px-3 py-2.5 min-w-[190px]">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            disabled={isEditingDisabled}
                            aria-label={`Ghi chú điểm danh cho ${st.full_name}`}
                            placeholder="Ghi chú buổi học..."
                            value={currentNotes}
                            onChange={(e) => onNotesChange(st.id, e.target.value)}
                            onBlur={onNotesBlur}
                            className="min-w-[100px] flex-1 px-2.5 py-1.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-lg text-xs text-slate-700 dark:text-[#c1d0e8] focus:outline-hidden focus:border-blue-400 disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                          {renderZaloButton(st, currentStatus, currentNotes)}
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
            {filteredStudents.map((st, idx) => {
              const currentStatus = attendanceMap[st.id]?.status || 'unmarked';
              const currentNotes = attendanceMap[st.id]?.notes || '';

              return (
                <div
                  key={st.id}
                  data-testid={`attendance-card-${st.id}`}
                  className="p-4 space-y-3 bg-white dark:bg-[#151e34] transition hover:bg-slate-50/50 dark:hover:bg-[#1c2944]/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-[#1c2944] text-slate-500 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm text-slate-900 dark:text-[#f4f7ff] truncate">
                          {st.full_name}
                        </h4>
                        <span className="font-mono text-[11px] text-slate-400 font-semibold">
                          {st.code}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {renderZaloButton(st, currentStatus, currentNotes)}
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
                          onClick={() => onStatusChange(st.id, opt.value)}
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

                  <div>
                    <input
                      type="text"
                      disabled={isEditingDisabled}
                      aria-label={`Ghi chú điểm danh cho ${st.full_name}`}
                      placeholder="Ghi chú buổi học (lý do vắng...)"
                      value={currentNotes}
                      onChange={(e) => onNotesChange(st.id, e.target.value)}
                      onBlur={onNotesBlur}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs text-slate-700 dark:text-[#c1d0e8] focus:outline-hidden min-h-[38px] disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Bottom Action & Inline Status Filter Bar */}
      {selectedLesson && (
        <div className="sticky bottom-0 z-10 px-4 py-3 bg-slate-50/95 dark:bg-[#1a253d]/95 backdrop-blur-xs border-t border-slate-200/80 dark:border-[#30415f] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          {/* Left: Inline Clickable Status Counts + Save Indicator */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {students.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1" role="group" aria-label="Lọc nhanh theo trạng thái">
                <button
                  type="button"
                  aria-pressed={filterStatus === 'all'}
                  onClick={() => toggleStatusFilter('all')}
                  className={`font-bold cursor-pointer transition ${
                    filterStatus === 'all'
                      ? 'text-blue-600 dark:text-[#8fa9ff] underline underline-offset-4'
                      : 'text-slate-600 dark:text-[#9fb0cc] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Tất cả: {students.length}
                </button>
                <span className="text-slate-300 dark:text-[#44587b]" aria-hidden="true">·</span>
                <button
                  type="button"
                  aria-pressed={filterStatus === 'present'}
                  onClick={() => toggleStatusFilter('present')}
                  className={`font-bold cursor-pointer transition text-emerald-600 dark:text-emerald-400 ${
                    filterStatus === 'present' ? 'underline underline-offset-4' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  Có mặt: {presentCount}
                </button>
                <span className="text-slate-300 dark:text-[#44587b]" aria-hidden="true">·</span>
                <button
                  type="button"
                  aria-pressed={filterStatus === 'late'}
                  onClick={() => toggleStatusFilter('late')}
                  className={`font-bold cursor-pointer transition text-indigo-600 dark:text-indigo-400 ${
                    filterStatus === 'late' ? 'underline underline-offset-4' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  Muộn: {lateCount}
                </button>
                <span className="text-slate-300 dark:text-[#44587b]" aria-hidden="true">·</span>
                <button
                  type="button"
                  aria-pressed={filterStatus === 'absent'}
                  onClick={() => toggleStatusFilter('absent')}
                  className={`font-bold cursor-pointer transition text-rose-600 dark:text-rose-400 ${
                    filterStatus === 'absent' ? 'underline underline-offset-4' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  Vắng: {absentCount}
                </button>
                <span className="text-slate-300 dark:text-[#44587b]" aria-hidden="true">·</span>
                <button
                  type="button"
                  aria-pressed={filterStatus === 'excused'}
                  onClick={() => toggleStatusFilter('excused')}
                  className={`font-bold cursor-pointer transition text-amber-600 dark:text-amber-400 ${
                    filterStatus === 'excused' ? 'underline underline-offset-4' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  Phép: {excusedCount}
                </button>
                <span className="text-slate-300 dark:text-[#44587b]" aria-hidden="true">·</span>
                <button
                  type="button"
                  aria-pressed={filterStatus === 'unmarked'}
                  onClick={() => toggleStatusFilter('unmarked')}
                  className={`font-bold cursor-pointer transition ${
                    filterStatus === 'unmarked'
                      ? 'text-blue-600 dark:text-[#8fa9ff] underline underline-offset-4'
                      : 'text-slate-600 dark:text-[#9fb0cc] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Chưa ĐD: {unmarkedCount}
                </button>
              </div>
            )}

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
                onClick={onRetrySave}
                title={saveError || 'Lưu thất bại'}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold cursor-pointer"
              >
                <AlertCircle className="w-3.5 h-3.5" /> Lưu lỗi · Thử lại
              </button>
            )}
          </div>

          {/* Right: Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManageAttendance && !isEditingDisabled && markedCount > 0 && (
              <button
                type="button"
                onClick={onRequestResetLesson}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70 cursor-pointer"
                title="Đặt lại toàn bộ học sinh buổi này về Chưa ĐD"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt lại</span>
              </button>
            )}
            {canManageAttendance && students.length > 0 && !isEditingDisabled && (
              <button
                type="button"
                disabled={unmarkedCount === 0}
                onClick={onMarkLessonPresentAll}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white px-3 py-1.5 text-xs font-bold transition shadow-xs cursor-pointer disabled:cursor-not-allowed"
                title="Đánh dấu Có mặt cho các học sinh chưa điểm danh trong buổi học này"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Có mặt tất cả ({unmarkedCount})</span>
              </button>
            )}
            {hasNextUnattended && (
              <button
                type="button"
                onClick={onGoToNextUnattended}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold transition shadow-xs cursor-pointer"
                title="Chuyển nhanh tới buổi học tiếp theo chưa hoàn tất điểm danh"
              >
                <span>Ca chưa ĐD tiếp</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
