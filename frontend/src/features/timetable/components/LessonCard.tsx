import React from 'react';
import { Repeat, Video } from 'lucide-react';
import { Lesson, Subject } from '../../../types';
import { OutlookSyncBadge } from '../../../pages/Outlook';
import { getSubjectColor } from '../../../utils/subjectColors';

interface LessonCardProps {
  lesson: Lesson;
  teacherName: string;
  classNameStr: string;
  subject?: Subject;
  onClick: () => void;
}

export const LessonCard: React.FC<LessonCardProps> = ({
  lesson: l,
  teacherName,
  classNameStr,
  subject: sbj,
  onClick,
}) => {
  const isCompleted = l.status === 'completed';
  const isCancelled = l.status === 'cancelled';
  const isRescheduled = l.status === 'rescheduled';
  const statusLabel = isCompleted ? 'Đã học' : isCancelled ? 'Đã hủy' : isRescheduled ? 'Đã dời lịch' : 'Dự kiến';
  const statusBadgeClass = isCompleted
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
    : isCancelled
      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
      : isRescheduled
        ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
  const subjectColor = getSubjectColor(l.subject_id, sbj?.calendar_color);
  const isAttended = Boolean(l.attendance_recorded || (l.attendance_count ?? 0) > 0);

  return (
    <div
      onClick={onClick}
      style={{ borderLeftColor: subjectColor, borderLeftWidth: '5px', borderTopColor: subjectColor, borderTopWidth: '5px', ['--lesson-accent' as string]: subjectColor, opacity: isAttended || isCancelled ? 0.72 : 1 }}
      className={`timetable-lesson-card p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs transition shadow-2xs space-y-1.5 cursor-pointer hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 ${
        isCompleted
          ? 'bg-emerald-50/20 dark:bg-emerald-950/15'
          : isCancelled
            ? 'bg-rose-50/30 dark:bg-rose-950/15'
            : 'bg-slate-50/60 dark:bg-slate-800/40'
      }`}
    >
      {/* Time & Status */}
      <div className="flex items-center justify-between">
        <span
          className="font-mono font-bold text-[11px]"
          style={{ color: subjectColor }}
        >
          {l.start_time.slice(0, 5)} - {l.end_time.slice(0, 5)}
        </span>
        <div className="flex items-center gap-1">
          {l.makeup_for_lesson_id != null && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
              Học bù
            </span>
          )}
          <span
            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${statusBadgeClass}`}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* Class & Subject */}
      <div>
        <div className="font-normal text-slate-900 dark:text-white truncate flex items-center justify-between gap-1">
          <span className="truncate">{classNameStr}</span>
          <div className="flex items-center gap-1 shrink-0">
            {l.series_id && (
              <span title="Buổi học lặp lại theo chuỗi" className="text-blue-500">
                <Repeat className="w-3 h-3" />
              </span>
            )}
            <span className="text-[10px] font-bold px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded-md">
              {l.student_count ?? l.student_ids?.length ?? 0} HS
            </span>
          </div>
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
          {sbj?.name ? (sbj.name + (sbj.deleted_at ? ' (Đã xóa)' : '')) : '-'}
        </div>
      </div>

      {/* Teacher Name */}
      <div className="text-[11px] font-bold flex items-center gap-1" style={{ color: subjectColor }}>
        <span className="w-2 h-2 rounded-full shrink-0 shadow-xs" style={{ backgroundColor: subjectColor }} />
        <span className="truncate">{teacherName}</span>
      </div>

      {/* Location & Online badge */}
      <div className="text-[10px] text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
        <span className="truncate">{l.location || ''}</span>
        {l.mode === 'online' && (
          <span className="text-blue-500 font-bold flex items-center gap-0.5">
            <Video className="w-2.5 h-2.5" /> Online
          </span>
        )}
      </div>

      {/* Outlook Sync Status Badge */}
      <OutlookSyncBadge status={l.outlook_sync_status} error={l.outlook_sync_error} />

      {/* Notes Preview if available */}
      {l.notes && (
        <div className="text-[10px] text-slate-400 italic bg-white/60 dark:bg-slate-900/60 p-1 rounded-md line-clamp-1 border border-slate-100 dark:border-slate-800">
          💬 {l.notes}
        </div>
      )}
    </div>
  );
};
