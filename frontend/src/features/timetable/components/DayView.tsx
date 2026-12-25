import React from 'react';
import { Columns3, DoorOpen, Users } from 'lucide-react';
import { Lesson, Student, Subject, Teacher } from '../../../types';
import { TimeGridView, TimeGridColumn, ResourceTargetMeta } from './TimeGridView';
import { LessonConflictInfo, TimetableTimeRangeMode } from '../conflictDetection';
import { formatDate, formatWeekday, toLocalDateString } from '../../../utils/formatters';
import { TimetablePropertyKey } from '../propertyVisibility';

export type DayLayoutMode = 'combined' | 'teacher' | 'location';

interface DayViewProps {
  currentDate: Date;
  lessons: Lesson[];
  loading: boolean;
  canEdit?: boolean;
  students: Student[];
  teachers?: Teacher[];
  filterLesson: (l: Lesson) => boolean;
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  subjects: Subject[];
  visibleProperties: TimetablePropertyKey[];
  timeRangeMode?: TimetableTimeRangeMode;
  conflictMap?: Map<number, LessonConflictInfo>;
  highlightedLessonId?: number | null;
  dayLayoutMode?: DayLayoutMode;
  onDayLayoutModeChange?: (mode: DayLayoutMode) => void;
  onOpenCreate?: (dateStr?: string, startTime?: string, endTime?: string) => void;
  onOpenEdit: (l: Lesson) => void;
  onOpenDelete?: (l: Lesson) => void;
  onOpenQuickMenu?: (lesson: Lesson, x: number, y: number) => void;
  onMoveLesson?: (
    lesson: Lesson,
    date: string,
    startTime: string,
    endTime: string,
    resourceTarget?: ResourceTargetMeta,
  ) => void | Promise<void>;
  onDuplicateLesson?: (lesson: Lesson, date: string, startTime: string, endTime: string) => void | Promise<void>;
  slotOrder?: Record<string, number>;
  onSwapLessons?: (source: Lesson, target: Lesson, isSameSlot: boolean, groupPeers: Lesson[]) => void | Promise<void>;
}

export const DayView: React.FC<DayViewProps> = ({
  currentDate,
  lessons,
  loading,
  canEdit = true,
  students,
  teachers = [],
  filterLesson,
  getTeacherName,
  getClassName,
  subjects,
  visibleProperties,
  timeRangeMode = 'auto',
  conflictMap,
  highlightedLessonId,
  dayLayoutMode = 'combined',
  onDayLayoutModeChange,
  onOpenCreate,
  onOpenEdit,
  onOpenDelete,
  onOpenQuickMenu,
  onMoveLesson,
  onDuplicateLesson,
  slotOrder,
  onSwapLessons,
}) => {
  const currentDateStr = toLocalDateString(currentDate);
  const isToday = currentDateStr === toLocalDateString(new Date());
  const dayLessons = lessons.filter((lesson) => lesson.date === currentDateStr && filterLesson(lesson));

  const columns: TimeGridColumn[] = React.useMemo(() => {
    if (dayLayoutMode === 'teacher') {
      const lessonsByTeacher = new Map<number | 'none', Lesson[]>();
      for (const lesson of dayLessons) {
        const key = lesson.teacher_id ?? 'none';
        const list = lessonsByTeacher.get(key);
        if (list) list.push(lesson);
        else lessonsByTeacher.set(key, [lesson]);
      }

      // Show teachers scheduled today first, then remaining active teachers so drag targets exist
      const sortedTeachers = [...teachers]
        .filter((t) => !t.deleted_at)
        .sort((a, b) => {
          const aCount = lessonsByTeacher.get(a.id)?.length || 0;
          const bCount = lessonsByTeacher.get(b.id)?.length || 0;
          if ((aCount > 0) !== (bCount > 0)) return aCount > 0 ? -1 : 1;
          return a.full_name.localeCompare(b.full_name, 'vi');
        });

      const cols: TimeGridColumn[] = sortedTeachers.map((teacher) => ({
        id: `teacher-${teacher.id}`,
        date: currentDateStr,
        label: teacher.full_name,
        subLabel: teacher.code || 'Giáo viên',
        isToday,
        lessons: lessonsByTeacher.get(teacher.id) || [],
        resourceMeta: { type: 'teacher', teacherId: teacher.id, label: teacher.full_name },
        onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
      }));

      cols.unshift({
        id: 'teacher-none',
        date: currentDateStr,
        label: 'Chưa phân công GV',
        subLabel: 'Kéo thả để bỏ/gán GV',
        isToday,
        lessons: lessonsByTeacher.get('none') || [],
        resourceMeta: { type: 'teacher', teacherId: null, label: 'Chưa phân công GV' },
        onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
      });

      return cols;
    }

    if (dayLayoutMode === 'location') {
      const onlineLessons: Lesson[] = [];
      const unassignedRoomLessons: Lesson[] = [];
      const byRoom = new Map<string, Lesson[]>();
      const roomLabels = new Map<string, string>();

      for (const lesson of dayLessons) {
        if (lesson.mode === 'online') {
          onlineLessons.push(lesson);
        } else if (!lesson.location || !lesson.location.trim()) {
          unassignedRoomLessons.push(lesson);
        } else {
          const raw = lesson.location.trim();
          const key = raw.toLocaleLowerCase('vi');
          if (!roomLabels.has(key)) roomLabels.set(key, raw);
          const list = byRoom.get(key);
          if (list) list.push(lesson);
          else byRoom.set(key, [lesson]);
        }
      }

      // Include rooms known across the loaded lessons window so users have empty room targets to drag into
      for (const lesson of lessons) {
        if (lesson.mode !== 'online' && lesson.location && lesson.location.trim()) {
          const raw = lesson.location.trim();
          const key = raw.toLocaleLowerCase('vi');
          if (!roomLabels.has(key)) {
            roomLabels.set(key, raw);
            byRoom.set(key, []);
          }
        }
      }

      const sortedRoomKeys = Array.from(roomLabels.keys()).sort((a, b) => {
        const aCnt = byRoom.get(a)?.length || 0;
        const bCnt = byRoom.get(b)?.length || 0;
        if ((aCnt > 0) !== (bCnt > 0)) return aCnt > 0 ? -1 : 1;
        return (roomLabels.get(a) || a).localeCompare(roomLabels.get(b) || b, 'vi', { numeric: true });
      });

      const cols: TimeGridColumn[] = sortedRoomKeys.map((key) => {
        const label = roomLabels.get(key) || key;
        return {
          id: `room-${key}`,
          date: currentDateStr,
          label,
          subLabel: 'Phòng học',
          isToday,
          lessons: byRoom.get(key) || [],
          resourceMeta: { type: 'location', location: label, mode: 'offline', label },
          onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
        };
      });

      cols.push({
        id: 'room-online',
        date: currentDateStr,
        label: 'Online',
        subLabel: 'Học trực tuyến',
        isToday,
        lessons: onlineLessons,
        resourceMeta: { type: 'location', location: null, mode: 'online', label: 'Online' },
        onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
      });

      cols.unshift({
        id: 'room-none',
        date: currentDateStr,
        label: 'Chưa xếp phòng',
        subLabel: 'Trực tiếp',
        isToday,
        lessons: unassignedRoomLessons,
        resourceMeta: { type: 'location', location: null, mode: 'offline', label: 'Chưa xếp phòng' },
        onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
      });

      return cols;
    }

    return [
      {
        id: currentDateStr,
        date: currentDateStr,
        label: formatWeekday(currentDate),
        subLabel: formatDate(currentDate),
        isToday,
        lessons: dayLessons,
        headerVariant: 'day-summary',
        onCreate: canEdit && onOpenCreate ? () => onOpenCreate(currentDateStr) : undefined,
      },
    ];
  }, [canEdit, currentDate, currentDateStr, dayLayoutMode, dayLessons, isToday, lessons, onOpenCreate, teachers]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {onDayLayoutModeChange && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] shadow-2xs dark:border-[#30415f] dark:bg-[#151e34]">
          <div className="flex items-center gap-1.5 font-bold text-slate-500 dark:text-[#9fb0cc]">
            <span>Bố cục ngày {formatDate(currentDate)}:</span>
            <span className="text-slate-800 dark:text-slate-100">{dayLessons.length} ca</span>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-[#1c2944]" role="group" aria-label="Bố cục ngày">
            {([
              { key: 'combined', label: 'Gộp chung', icon: Columns3 },
              { key: 'teacher', label: 'Theo Giáo viên', icon: Users },
              { key: 'location', label: 'Theo Phòng học', icon: DoorOpen },
            ] as const).map(({ key, label, icon: Icon }) => {
              const active = dayLayoutMode === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDayLayoutModeChange(key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-bold transition cursor-pointer ${
                    active
                      ? 'bg-white text-blue-600 shadow-2xs dark:bg-[#2b3b5c] dark:text-[#8fa9ff]'
                      : 'text-slate-600 hover:text-slate-900 dark:text-[#9fb0cc] dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <TimeGridView
        columns={columns}
        loading={loading}
        canEdit={canEdit}
        students={students}
        subjects={subjects}
        visibleProperties={visibleProperties}
        getTeacherName={getTeacherName}
        getClassName={getClassName}
        timeRangeMode={timeRangeMode}
        conflictMap={conflictMap}
        highlightedLessonId={highlightedLessonId}
        onOpenCreate={onOpenCreate}
        onOpenEdit={onOpenEdit}
        onOpenDelete={onOpenDelete}
        onOpenQuickMenu={onOpenQuickMenu}
        onMoveLesson={onMoveLesson}
        onDuplicateLesson={onDuplicateLesson}
        slotOrder={slotOrder}
        onSwapLessons={onSwapLessons}
      />
    </div>
  );
};
