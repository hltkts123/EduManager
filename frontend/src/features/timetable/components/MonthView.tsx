import React from 'react';
import { Lesson, Subject } from '../../../types';
import { getSubjectColor } from '../../../utils/subjectColors';
import { toLocalDateString } from '../../../utils/dateUtils';
import { TimetablePropertyKey } from '../propertyVisibility';

interface MonthViewProps {
  dayNames: string[];
  loading: boolean;
  monthDays: { date: Date; isCurrentMonth: boolean }[];
  lessons: Lesson[];
  filterLesson: (l: Lesson) => boolean;
  compareLessons: (a: Lesson, b: Lesson) => number;
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  subjects: Subject[];
  visibleProperties: TimetablePropertyKey[];
  onSelectDate: (d: Date) => void;
  onOpenEdit: (l: Lesson) => void;
}

export const MonthView: React.FC<MonthViewProps> = ({
  dayNames,
  loading,
  monthDays,
  lessons,
  filterLesson,
  compareLessons,
  getTeacherName,
  getClassName,
  subjects,
  visibleProperties,
  onSelectDate,
  onOpenEdit,
}) => {
  return (
    <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden shadow-xs">
      <div className="grid grid-cols-7 border-b border-slate-200 dark:border-[#30415f] bg-slate-50 dark:bg-[#1c2944]/75 text-center py-2 text-xs font-normal text-slate-500 dark:text-[#9fb0cc]">
        {dayNames.map((name) => (
          <div key={name}>{name}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-[#30415f]">
        {loading ? (
          Array.from({ length: 35 }).map((_, idx) => (
            <div key={idx} className="min-h-[110px] p-2 animate-pulse space-y-2">
              <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-[#1c2944]" />
              <div className="h-4 bg-slate-100 dark:bg-[#1c2944] rounded-md" />
              <div className="h-4 bg-slate-100 dark:bg-[#1c2944] rounded-md" />
            </div>
          ))
        ) : (
          monthDays.map((item, idx) => {
            const dateStr = toLocalDateString(item.date);
            const isToday = dateStr === toLocalDateString(new Date());
            const dayLessons = lessons
              .filter((l) => l.date === dateStr && filterLesson(l))
              .sort(compareLessons);

            return (
              <div
                key={idx}
                role="button"
                tabIndex={0}
                aria-label={`Xem ngày ${item.date.getDate()}/${item.date.getMonth() + 1} (${dayLessons.length} ca)`}
                onClick={() => onSelectDate(item.date)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectDate(item.date);
                  }
                }}
                style={{ minHeight: 110 + visibleProperties.length * 8 }}
                className={`min-h-[110px] p-1.5 transition cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/85 focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-blue-500 flex flex-col ${
                  !item.isCurrentMonth ? 'opacity-35 bg-slate-50/40 dark:bg-[#151e34]/65' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                      isToday
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 dark:text-[#c1d0e8]'
                    }`}
                  >
                    {item.date.getDate()}
                  </span>
                  {dayLessons.length > 0 && (
                    <span className="text-[10px] font-bold text-slate-400">
                      {dayLessons.length} ca
                    </span>
                  )}
                </div>

                <div
                  className="space-y-1 flex-1 overflow-y-auto"
                  style={{ maxHeight: 70 + visibleProperties.length * 14 }}
                >
                  {dayLessons.slice(0, 3).map((l) => {
                    const subject = subjects.find((candidate) => candidate.id === l.subject_id);
                    const subjectColor = getSubjectColor(l.subject_id, subject?.calendar_color);
                    const isAttended = Boolean(l.attendance_recorded || (l.attendance_count ?? 0) > 0);
                    const show = (property: TimetablePropertyKey) => visibleProperties.includes(property);

                    return (
                      <div
                        key={l.id}
                        data-lesson-id={l.id}
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenEdit(l);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onOpenEdit(l);
                          }
                        }}
                        style={{
                          ['--lesson-accent' as string]: subjectColor,
                          borderLeft: `3px solid ${subjectColor}`,
                          borderTop: `3px solid ${subjectColor}`,
                          color: subjectColor,
                          opacity: isAttended ? 0.72 : 1,
                        }}
                        className="timetable-lesson-card px-1.5 py-0.5 rounded-md text-[11px] font-normal truncate shadow-2xs hover:brightness-110 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        title={`${l.start_time.slice(0, 5)}: ${getClassName(l.class_id)} - ${subject?.name || l.subject_name || 'Chưa có môn'} (GV: ${getTeacherName(l.teacher_id)})`}
                      >
                        <div><span className="font-bold">{l.start_time.slice(0, 5)}</span> {getClassName(l.class_id)}</div>
                        {show('subject') && <div className="truncate text-[9px] font-semibold">{subject?.name || l.subject_name || 'Chưa có môn'}</div>}
                        {show('teacher') && <div className="truncate text-[9px] font-medium">{getTeacherName(l.teacher_id)}</div>}
                        {show('students') && <div className="truncate text-[10px] font-medium">{l.student_count ?? l.student_ids?.length ?? 0} HS</div>}
                        {show('location') && <div className="truncate text-[9px] font-medium">{l.location || (l.mode === 'online' ? 'Online' : 'Chưa có phòng')}</div>}
                        {show('mode') && <div className="truncate text-[9px] font-medium">{l.mode === 'online' ? 'Online' : 'Trực tiếp'}</div>}
                        {show('periods') && <div className="truncate text-[9px] font-medium">{l.periods ? `${l.periods} tiết` : 'Chưa có số tiết'}</div>}
                        {show('status') && <div className="truncate text-[9px] font-medium">{l.status === 'completed' ? 'Đã học' : l.status === 'cancelled' ? 'Đã hủy' : l.status === 'rescheduled' ? 'Đã dời lịch' : 'Dự kiến'}</div>}
                        {show('notes') && l.notes && <div className="truncate text-[9px] font-medium">{l.notes}</div>}
                      </div>
                    );
                  })}
                  {dayLessons.length > 3 && (
                    <div className="text-[9px] font-bold text-slate-400 pl-1">
                      +{dayLessons.length - 3} ca khác...
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
