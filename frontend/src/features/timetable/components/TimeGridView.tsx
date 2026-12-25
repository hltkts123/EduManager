import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Clock, MapPin, MoreVertical, Repeat, Trash2, UserCheck, UserX, Video } from 'lucide-react';
import { Lesson, Student, Subject } from '../../../types';
import { minutesToTime, timeToMinutes } from '../../../utils/timeSlots';
import { toLocalDateString } from '../../../utils/formatters';
import { getSubjectColor } from '../../../utils/subjectColors';
import { LessonConflictInfo, TimetableTimeRangeMode, computeDynamicTimeBounds } from '../conflictDetection';
import { TimetablePropertyKey } from '../propertyVisibility';
import { compareLessonsBySlotOrder } from '../slotOrder';

export type ResourceTargetMeta =
  | { type: 'teacher'; teacherId: number | null; label: string }
  | { type: 'location'; location: string | null; mode: 'online' | 'offline'; label: string };

export interface TimeGridColumn {
  id: string;
  date: string;
  label: string;
  subLabel: string;
  lessons: Lesson[];
  isToday?: boolean;
  headerVariant?: 'default' | 'day-summary';
  resourceMeta?: ResourceTargetMeta;
  onCreate?: () => void;
}

interface TimeGridViewProps {
  columns: TimeGridColumn[];
  loading: boolean;
  canEdit?: boolean;
  students?: Student[];
  subjects?: Subject[];
  visibleProperties: TimetablePropertyKey[];
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  timeRangeMode?: TimetableTimeRangeMode;
  conflictMap?: Map<number, LessonConflictInfo>;
  highlightedLessonId?: number | null;
  onOpenCreate?: (dateStr?: string, startTime?: string, endTime?: string) => void;
  onOpenEdit: (lesson: Lesson) => void;
  onOpenDelete?: (lesson: Lesson) => void;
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

interface DragPreview {
  columnId: string;
  date: string;
  start: number;
  end: number;
  duplicate: boolean;
  resourceLabel?: string;
}

interface PositionedLesson {
  lesson: Lesson;
  column: number;
  totalColumns: number;
  top: number;
  height: number;
  peers: Lesson[];
}

const HOUR_HEIGHT = 56;
const SLOT_MINUTES = 30;

const getLessonInterval = (lesson: Lesson) => ({
  start: timeToMinutes(lesson.start_time),
  end: Math.max(timeToMinutes(lesson.end_time), timeToMinutes(lesson.start_time) + 30),
});

/**
 * Groups transitively-overlapping lessons, then assigns each lesson a column.
 * This keeps simultaneous classes visible instead of letting one card hide another.
 */
const positionLessons = (
  lessons: Lesson[],
  gridStartMinutes: number,
  gridEndMinutes: number,
  slotOrder?: Record<string, number>,
): PositionedLesson[] => {
  const sorted = [...lessons].sort((a, b) => {
    const aInterval = getLessonInterval(a);
    const bInterval = getLessonInterval(b);
    return (
      aInterval.start - bInterval.start ||
      aInterval.end - bInterval.end ||
      compareLessonsBySlotOrder(a, b, slotOrder)
    );
  });

  const groups: Lesson[][] = [];
  let currentGroup: Lesson[] = [];
  let currentGroupEnd = -1;

  sorted.forEach((lesson) => {
    const interval = getLessonInterval(lesson);
    if (currentGroup.length === 0 || interval.start < currentGroupEnd) {
      currentGroup.push(lesson);
      currentGroupEnd = Math.max(currentGroupEnd, interval.end);
    } else {
      groups.push(currentGroup);
      currentGroup = [lesson];
      currentGroupEnd = interval.end;
    }
  });
  if (currentGroup.length > 0) groups.push(currentGroup);

  return groups.flatMap((group) => {
    const active: Array<{ lesson: Lesson; column: number }> = [];
    const placements: Array<{ lesson: Lesson; column: number }> = [];

    group.forEach((lesson) => {
      const start = getLessonInterval(lesson).start;
      for (let i = active.length - 1; i >= 0; i -= 1) {
        if (getLessonInterval(active[i].lesson).end <= start) active.splice(i, 1);
      }

      const usedColumns = new Set(active.map((item) => item.column));
      let column = 0;
      while (usedColumns.has(column)) column += 1;
      const placement = { lesson, column };
      active.push(placement);
      placements.push(placement);
    });

    const totalColumns = Math.max(...placements.map((item) => item.column + 1), 1);
    const peers = placements.map((item) => item.lesson);
    return placements.map(({ lesson, column }) => {
      const interval = getLessonInterval(lesson);
      const visibleStart = Math.max(interval.start, gridStartMinutes);
      const visibleEnd = Math.min(interval.end, gridEndMinutes);
      return {
        lesson,
        column,
        totalColumns,
        top: ((visibleStart - gridStartMinutes) / 60) * HOUR_HEIGHT + 3,
        height: Math.max(30, ((visibleEnd - visibleStart) / 60) * HOUR_HEIGHT - 6),
        peers,
      };
    });
  });
};

const formatHour = (minutes: number) => minutesToTime(minutes);

const TimeGridEvent: React.FC<{
  item: PositionedLesson;
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  studentNameMap: Map<number, string>;
  subjectMap: Map<number, Subject>;
  visibleProperties: TimetablePropertyKey[];
  conflict?: LessonConflictInfo;
  onOpenEdit: (lesson: Lesson) => void;
  onOpenDelete?: (lesson: Lesson) => void;
  onOpenQuickMenu?: (lesson: Lesson, x: number, y: number) => void;
  onPointerDown: (lesson: Lesson, event: React.PointerEvent<HTMLDivElement>) => void;
  isDragging: boolean;
  isHighlighted?: boolean;
  isSwapTarget: boolean;
  swapSameSlot: boolean;
  onQuickSwap?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  isClickSuppressed: () => boolean;
}> = ({ item, getTeacherName, getClassName, studentNameMap, subjectMap, visibleProperties, conflict, onOpenEdit, onOpenDelete, onOpenQuickMenu, onPointerDown, isDragging, isHighlighted = false, isSwapTarget, swapSameSlot, onQuickSwap, isClickSuppressed }) => {
  const navigate = useNavigate();
  const { lesson } = item;
  const subject = lesson.subject_id != null ? subjectMap.get(lesson.subject_id) : undefined;
  const subjectColor = getSubjectColor(lesson.subject_id, subject?.calendar_color);
  const studentNames = (lesson.student_ids || [])
    .map((studentId) => studentNameMap.get(studentId))
    .filter((name): name is string => Boolean(name));
  const studentLabel = studentNames.length > 0
    ? studentNames.length <= 2
      ? studentNames.join(', ')
      : `${studentNames.slice(0, 2).join(', ')} +${studentNames.length - 2}`
    : lesson.student_count
      ? `${lesson.student_count} HS`
      : 'Chưa có học sinh';
  const isCompleted = lesson.status === 'completed';
  const isCancelled = lesson.status === 'cancelled';
  const isAttended = Boolean(lesson.attendance_recorded || (lesson.attendance_count ?? 0) > 0);
  const isUnassignedTeacher = !lesson.teacher_id && !isCancelled && lesson.status !== 'rescheduled';
  const show = (property: TimetablePropertyKey) => visibleProperties.includes(property);
  const displayHeight = Math.max(item.height, 48 + visibleProperties.length * 14);
  const left = `${(item.column * 100) / item.totalColumns}%`;
  const width = `${100 / item.totalColumns}%`;
  const isOverlap = item.totalColumns >= 2;

  return (
    <div
      className={`absolute ${isHighlighted ? 'z-30' : 'z-10'} px-0.5`}
      style={{ top: item.top, height: displayHeight, left, width }}
    >
      <div
        role="button"
        tabIndex={0}
        data-lesson-id={lesson.id}
        onClick={(event) => {
          event.stopPropagation();
          if (isClickSuppressed()) {
            event.preventDefault();
            return;
          }
          onOpenEdit(lesson);
        }}
        onContextMenu={(event) => {
          if (!onOpenQuickMenu) return;
          event.preventDefault();
          event.stopPropagation();
          onOpenQuickMenu(lesson, event.clientX, event.clientY);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenEdit(lesson);
          }
        }}
        title={[
          `${lesson.start_time.slice(0, 5)} - ${lesson.end_time.slice(0, 5)} · ${getClassName(lesson.class_id)} · ${getTeacherName(lesson.teacher_id)}`,
          conflict?.message,
        ].filter(Boolean).join('\n')}
        className={`timetable-lesson-card group relative h-full w-full touch-none cursor-grab select-none overflow-hidden rounded-lg border border-white/70 ${isOverlap ? 'p-1' : 'p-1.5'} text-left shadow-xs transition hover:z-50 hover:min-w-[170px] hover:shadow-xl focus:outline-hidden focus:ring-2 focus:ring-blue-400 active:cursor-grabbing ${
          isDragging ? 'z-40 scale-[1.01] cursor-grabbing shadow-lg ring-2 ring-blue-400/70' : ''
        } ${
          isSwapTarget ? 'z-40 scale-[1.02] ring-2 ring-amber-500 bg-amber-50/95 dark:bg-amber-950/60 shadow-lg' : ''
        } ${
          isHighlighted
            ? 'z-30 ring-2 ring-rose-500 ring-offset-2 ring-offset-white dark:ring-offset-[#151e34] shadow-lg animate-pulse'
            : conflict
              ? 'ring-1 ring-rose-400/80 dark:ring-rose-500/70'
              : ''
        } ${
          isCompleted ? 'bg-emerald-100/90 dark:bg-emerald-950/80' : isCancelled ? 'bg-rose-50/80 dark:bg-rose-950/35' : 'bg-white/95 dark:bg-[#1c2944]/95'
        }`}
        aria-grabbed={isDragging}
        onPointerDown={(event) => onPointerDown(lesson, event)}
        style={{
          borderLeftColor: subjectColor,
          borderLeftWidth: isOverlap ? 3 : 5,
          borderTopColor: subjectColor,
          borderTopWidth: isOverlap ? 3 : 5,
          ['--lesson-accent' as string]: subjectColor,
          opacity: isAttended || isCancelled ? 0.72 : 1,
        }}
      >
        {isSwapTarget && (
          <div className="pointer-events-none absolute inset-x-1 top-1 z-20 flex justify-center">
            <span className="inline-flex items-center gap-1 rounded bg-amber-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">
              <ArrowLeftRight className="h-2.5 w-2.5" />
              {swapSameSlot ? 'Thả đổi trái/phải' : 'Thả hoán đổi lịch'}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-1">
          <span className={`flex min-w-0 items-center truncate font-mono font-black ${isOverlap ? 'text-[10px] leading-tight' : 'text-[11px]'}`} style={{ color: subjectColor }}>
            <span className={`truncate ${isCancelled ? 'line-through' : ''}`}>{lesson.start_time.slice(0, 5)} - {lesson.end_time.slice(0, 5)}</span>
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            {conflict && (
              <span
                title={conflict.message}
                aria-label={conflict.message}
                className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-700 dark:bg-rose-950/80 dark:text-rose-300"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {!isOverlap && <span>Trùng</span>}
              </span>
            )}
            {isUnassignedTeacher && (
              <span
                title="Chưa phân công giáo viên"
                aria-label="Chưa phân công giáo viên"
                className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950/80 dark:text-amber-300"
              >
                <UserX className="h-2.5 w-2.5" />
                {!isOverlap && <span>Thiếu GV</span>}
              </span>
            )}
            {isOverlap && (
              <span
                title={isAttended ? 'Đã điểm danh' : 'Chưa điểm danh'}
                className={`h-2 w-2 rounded-full ${isAttended ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
              />
            )}
            {lesson.makeup_for_lesson_id != null && (
              <span className="rounded-full border border-amber-300 bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                Bù
              </span>
            )}
            {lesson.series_id && <Repeat className="h-3 w-3 text-blue-500" />}
            {onOpenQuickMenu && (
              <button
                type="button"
                aria-label="Menu thao tác nhanh"
                title="Thao tác nhanh (... hoặc chuột phải)"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  onOpenQuickMenu(lesson, rect.left, rect.bottom + 4);
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#26395d] dark:hover:text-slate-100 cursor-pointer"
              >
                <MoreVertical className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {show('subject') && (
          <div className={`mt-0.5 truncate text-[10px] font-semibold text-slate-600 dark:text-[#c1d0e8]${isOverlap ? ' leading-tight' : ''}`}>
            {subject?.name || lesson.subject_name || 'Chưa có môn'}
          </div>
        )}
        {show('teacher') && (
          <div className={`mt-1 flex items-center gap-1 truncate text-[10px] font-bold${isOverlap ? ' leading-tight' : ''}`} style={{ color: subjectColor }}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: subjectColor }} />
            <span className="truncate">{getTeacherName(lesson.teacher_id)}</span>
          </div>
        )}
        {show('students') && (
          <div className={`mt-1 truncate font-bold text-slate-700 dark:text-[#dbe5f5] ${isOverlap ? 'text-[10px] leading-tight' : 'text-[12px]'}`} title={studentNames.join(', ')}>
            <span className="truncate">{studentLabel}</span>
          </div>
        )}
        {show('location') && !isOverlap && (
          <div className="mt-1 flex items-center gap-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]">
            {lesson.mode === 'online' ? <Video className="h-3 w-3 shrink-0" /> : <MapPin className="h-3 w-3 shrink-0" />}
            <span className="truncate">{lesson.mode === 'online' ? 'Online' : lesson.location || 'Phòng học'}</span>
          </div>
        )}
        {show('mode') && !isOverlap && (
          <div className="mt-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]">
            Hình thức: {lesson.mode === 'online' ? 'Online' : 'Trực tiếp'}
          </div>
        )}
        {show('periods') && !isOverlap && (
          <div className="mt-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]">
            Số tiết: {lesson.periods ?? 'Chưa nhập'}
          </div>
        )}
        {show('status') && !isOverlap && (
          <div className="mt-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]">
            Trạng thái: {lesson.status === 'completed' ? 'Đã học' : lesson.status === 'cancelled' ? 'Đã hủy' : lesson.status === 'rescheduled' ? 'Đã dời lịch' : 'Dự kiến'}
          </div>
        )}
        {show('attendance') && !isOverlap && (
          <div className="mt-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]">
            Điểm danh: {isAttended ? 'Đã điểm danh' : 'Chưa điểm danh'}
          </div>
        )}
        {show('notes') && lesson.notes && (
          <div className="mt-1 truncate text-[9px] text-slate-400 dark:text-[#8296b7]" title={lesson.notes}>
            Ghi chú: {lesson.notes}
          </div>
        )}

        <div className="absolute bottom-1 right-1 hidden items-center gap-1 group-hover:flex group-focus-within:flex">
          {isOverlap && onQuickSwap && (
            <button
              type="button"
              aria-label="Đổi vị trí trái phải"
              title="Đổi vị trí trái ↔ phải"
              onClick={(event) => {
                event.stopPropagation();
                onQuickSwap(event);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onQuickSwap(event as unknown as React.MouseEvent<HTMLButtonElement>);
                }
              }}
              className="rounded-md p-1 bg-white/90 dark:bg-[#1c2944]/90 text-blue-600 shadow-xs hover:bg-blue-50 hover:text-blue-700 dark:text-indigo-300 dark:hover:bg-indigo-950/60 transition"
            >
              <ArrowLeftRight className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            aria-label="Điểm danh ca học"
            title="Điểm danh ca học này"
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/attendance?lesson_id=${lesson.id}`);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                navigate(`/attendance?lesson_id=${lesson.id}`);
              }
            }}
            className="rounded-md p-1 bg-white/90 dark:bg-[#1c2944]/90 text-emerald-600 shadow-xs hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 transition"
          >
            <UserCheck className="h-3 w-3" />
          </button>
          {onOpenDelete && (
            <button
              type="button"
              aria-label="Xóa ca học"
              title="Xóa ca học"
              onClick={(event) => {
                event.stopPropagation();
                onOpenDelete(lesson);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenDelete(lesson);
                }
              }}
              className="rounded-md p-1 bg-white/90 dark:bg-[#1c2944]/90 text-slate-400 shadow-xs hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 transition"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const TimeGridView: React.FC<TimeGridViewProps> = ({
  columns,
  loading,
  canEdit = true,
  students,
  subjects,
  visibleProperties,
  getTeacherName,
  getClassName,
  timeRangeMode = 'auto',
  conflictMap,
  highlightedLessonId,
  onOpenCreate,
  onOpenEdit,
  onOpenDelete,
  onOpenQuickMenu,
  onMoveLesson,
  onDuplicateLesson,
  slotOrder,
  onSwapLessons,
}) => {
  const [now, setNow] = React.useState(() => new Date());
  const [selectedSlot, setSelectedSlot] = React.useState<{
    columnId: string;
    start: number;
    end: number;
  } | null>(null);
  const gridScrollRef = React.useRef<HTMLDivElement>(null);
  const topScrollRef = React.useRef<HTMLDivElement>(null);
  const headerContentRef = React.useRef<HTMLDivElement>(null);
  const [showHorizontalScrollbar, setShowHorizontalScrollbar] = React.useState(false);
  const [draggingLessonId, setDraggingLessonId] = React.useState<number | null>(null);
  const [dragPreview, setDragPreview] = React.useState<DragPreview | null>(null);
  const [swapTargetId, setSwapTargetId] = React.useState<number | null>(null);
  const gridContentRef = React.useRef<HTMLDivElement>(null);
  const pendingDragRef = React.useRef<{
    lesson: Lesson;
    sourceColumnId: string;
    pointerId: number;
    startX: number;
    startY: number;
    duplicate: boolean;
  } | null>(null);
  const dragSessionRef = React.useRef<{
    lesson: Lesson;
    sourceColumnId: string;
    pointerId: number;
    duration: number;
    duplicate: boolean;
  } | null>(null);
  const dragPreviewRef = React.useRef<DragPreview | null>(null);
  const swapTargetIdRef = React.useRef<number | null>(null);
  const suppressClickRef = React.useRef(false);

  const allColumnLessons = React.useMemo(
    () => columns.flatMap((col) => col.lessons),
    [columns],
  );
  const { startMinutes: gridStartMinutes, endMinutes: gridEndMinutes } = React.useMemo(
    () => computeDynamicTimeBounds(allColumnLessons, timeRangeMode),
    [allColumnLessons, timeRangeMode],
  );
  const gridHeight = ((gridEndMinutes - gridStartMinutes) / 60) * HOUR_HEIGHT;

  const hours = Array.from(
    { length: (gridEndMinutes - gridStartMinutes) / 60 + 1 },
    (_, index) => gridStartMinutes + index * 60,
  );
  const gridColumns = `72px repeat(${columns.length}, minmax(${columns.length === 1 ? 560 : 175}px, 1fr))`;
  const minWidth = columns.length === 1 ? 700 : Math.max(1170, 72 + columns.length * 185);
  const [gridWidth, setGridWidth] = React.useState(minWidth);

  React.useEffect(() => {
    const scrollContainer = gridScrollRef.current;
    if (!scrollContainer) return;

    const updateScrollbarVisibility = () => {
      const nextWidth = Math.max(minWidth, scrollContainer.clientWidth);
      setGridWidth((currentWidth) => currentWidth === nextWidth ? currentWidth : nextWidth);
      setShowHorizontalScrollbar(nextWidth > scrollContainer.clientWidth + 1);
    };

    updateScrollbarVisibility();
    window.addEventListener('resize', updateScrollbarVisibility);
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(updateScrollbarVisibility)
      : null;
    resizeObserver?.observe(scrollContainer);

    return () => {
      window.removeEventListener('resize', updateScrollbarVisibility);
      resizeObserver?.disconnect();
    };
  }, [minWidth, columns.length]);

  const syncHorizontalScroll = (source: HTMLDivElement, target: HTMLDivElement | null) => {
    if (target && target.scrollLeft !== source.scrollLeft) {
      target.scrollLeft = source.scrollLeft;
    }
    if (headerContentRef.current) {
      headerContentRef.current.style.transform = `translateX(-${source.scrollLeft}px)`;
    }
  };
  const currentDateKey = toLocalDateString(now);
  const currentTimeMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const showCurrentTime = columns.some((column) => column.date === currentDateKey)
    && currentTimeMinutes >= gridStartMinutes
    && currentTimeMinutes <= gridEndMinutes;
  const currentTimeTop = (currentTimeMinutes - gridStartMinutes) * (HOUR_HEIGHT / 60);

  React.useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const hasAutoScrolledRef = React.useRef(false);

  // Mở lưới là cuộn tới vùng có ca học thật, chỉ 1 lần sau lần tải đầu tiên.
  React.useEffect(() => {
    if (loading || hasAutoScrolledRef.current || !gridScrollRef.current) return;

    let earliest = 14 * 60;
    let hasLessons = false;
    for (const col of columns) {
      for (const l of col.lessons) {
        const [h, m] = String(l.start_time).split(':').map(Number);
        if (!isNaN(h)) {
          const mins = h * 60 + (m || 0);
          if (mins < earliest) earliest = mins;
          hasLessons = true;
        }
      }
    }

    const targetMinutes = Math.max(gridStartMinutes, (hasLessons ? earliest : 13 * 60) - 30);
    const targetTop = ((targetMinutes - gridStartMinutes) / 60) * HOUR_HEIGHT;

    gridScrollRef.current.scrollTop = targetTop;
    hasAutoScrolledRef.current = true;
  }, [loading, columns, gridStartMinutes]);

  const getSlotFromEvent = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetY = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    const rawMinutes = gridStartMinutes + (offsetY / HOUR_HEIGHT) * 60;
    const start = Math.min(
      gridEndMinutes - SLOT_MINUTES,
      Math.max(gridStartMinutes, Math.floor(rawMinutes / SLOT_MINUTES) * SLOT_MINUTES),
    );
    return { start, end: start + SLOT_MINUTES };
  };

  const setCurrentDragPreview = (preview: DragPreview | null) => {
    dragPreviewRef.current = preview;
    setDragPreview(preview);
  };

  const getDropTarget = React.useCallback((clientX: number, clientY: number, duration: number, duplicate: boolean): DragPreview | null => {
    const gridContent = gridContentRef.current;
    if (!gridContent || columns.length === 0) return null;

    const rect = gridContent.getBoundingClientRect();
    const columnWidth = (rect.width - 72) / columns.length;
    if (columnWidth <= 0) return null;

    const localX = clientX - rect.left;
    const columnIndex = Math.floor((localX - 72) / columnWidth);
    if (columnIndex < 0 || columnIndex >= columns.length) return null;

    const localY = Math.max(0, Math.min(gridHeight, clientY - rect.top));
    const rawStart = gridStartMinutes + (localY / HOUR_HEIGHT) * 60;
    const maxStart = Math.max(gridStartMinutes, gridEndMinutes - duration);
    const start = Math.min(
      maxStart,
      Math.max(gridStartMinutes, Math.floor(rawStart / SLOT_MINUTES) * SLOT_MINUTES),
    );

    const col = columns[columnIndex];
    return {
      columnId: col.id,
      date: col.date,
      start,
      end: start + duration,
      duplicate,
      resourceLabel: col.resourceMeta?.label,
    };
  }, [columns, gridEndMinutes, gridHeight, gridStartMinutes]);

  const clearPendingDrag = React.useCallback(() => {
    pendingDragRef.current = null;
  }, []);

  const setCurrentSwapTarget = React.useCallback((targetId: number | null) => {
    swapTargetIdRef.current = targetId;
    setSwapTargetId((prev) => (prev === targetId ? prev : targetId));
  }, []);

  const findSwapTargetLessonId = React.useCallback(
    (clientX: number, clientY: number, sourceLessonId: number): number | null => {
      if (!onSwapLessons || typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
        return null;
      }
      const elements = document.elementsFromPoint(clientX, clientY);
      for (const el of elements) {
        const card = el instanceof Element ? el.closest('[data-lesson-id]') : null;
        if (!card) continue;
        const rawId = card.getAttribute('data-lesson-id');
        const targetId = rawId ? Number(rawId) : NaN;
        if (Number.isFinite(targetId) && targetId !== sourceLessonId) {
          return targetId;
        }
      }
      return null;
    },
    [onSwapLessons],
  );

  const finishDrag = React.useCallback(() => {
    clearPendingDrag();
    dragSessionRef.current = null;
    setDraggingLessonId(null);
    setCurrentDragPreview(null);
    setCurrentSwapTarget(null);
  }, [clearPendingDrag, setCurrentSwapTarget]);

  const startDrag = React.useCallback((pending: NonNullable<typeof pendingDragRef.current>, event: PointerEvent) => {
    const duration = Math.max(
      SLOT_MINUTES,
      Math.min(gridEndMinutes - gridStartMinutes, timeToMinutes(pending.lesson.end_time) - timeToMinutes(pending.lesson.start_time)),
    );
    dragSessionRef.current = {
      lesson: pending.lesson,
      sourceColumnId: pending.sourceColumnId,
      pointerId: pending.pointerId,
      duration,
      duplicate: pending.duplicate,
    };
    suppressClickRef.current = true;
    setDraggingLessonId(pending.lesson.id);
    const hoveredTargetId = !pending.duplicate
      ? findSwapTargetLessonId(event.clientX, event.clientY, pending.lesson.id)
      : null;
    setCurrentSwapTarget(hoveredTargetId);
    setCurrentDragPreview(hoveredTargetId ? null : getDropTarget(event.clientX, event.clientY, duration, pending.duplicate));
  }, [findSwapTargetLessonId, getDropTarget, gridEndMinutes, gridStartMinutes, setCurrentSwapTarget]);

  const handleWindowPointerMove = React.useCallback((event: PointerEvent) => {
    const active = dragSessionRef.current;
    const pending = pendingDragRef.current;
    const pointerId = active?.pointerId ?? pending?.pointerId;
    if (pointerId == null || pointerId !== event.pointerId) return;

    if (!active && pending) {
      // Allow the user to press Ctrl/Command just after pressing the mouse
      // button; this is more forgiving than sampling the modifier once.
      pending.duplicate = pending.duplicate || event.ctrlKey || event.metaKey;
      const distance = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
      if (distance < 6) return;
      startDrag(pending, event);
    }

    const currentDrag = dragSessionRef.current;
    if (!currentDrag) return;
    event.preventDefault();
    const hoveredTargetId = !currentDrag.duplicate
      ? findSwapTargetLessonId(event.clientX, event.clientY, currentDrag.lesson.id)
      : null;
    setCurrentSwapTarget(hoveredTargetId);
    setCurrentDragPreview(hoveredTargetId ? null : getDropTarget(event.clientX, event.clientY, currentDrag.duration, currentDrag.duplicate));
  }, [findSwapTargetLessonId, getDropTarget, setCurrentSwapTarget, startDrag]);

  const positionedByColumn = React.useMemo(
    () => columns.map((column) => ({
      column,
      positionedLessons: positionLessons(column.lessons, gridStartMinutes, gridEndMinutes, slotOrder),
    })),
    [columns, gridStartMinutes, gridEndMinutes, slotOrder],
  );

  const handleWindowPointerUp = React.useCallback((event: PointerEvent) => {
    const active = dragSessionRef.current;
    const pending = pendingDragRef.current;
    const pointerId = active?.pointerId ?? pending?.pointerId;
    if (pointerId == null || pointerId !== event.pointerId) return;

    if (active) {
      event.preventDefault();
      const preview = dragPreviewRef.current;
      const dropSwapId = swapTargetIdRef.current;
      const { lesson, sourceColumnId, duplicate } = active;
      finishDrag();
      if (!duplicate && dropSwapId !== null && onSwapLessons) {
        let targetItem: PositionedLesson | undefined;
        for (const col of positionedByColumn) {
          const found = col.positionedLessons.find((p) => p.lesson.id === dropSwapId);
          if (found) {
            targetItem = found;
            break;
          }
        }
        if (targetItem) {
          const isSameSlot = targetItem.lesson.date === lesson.date
            && targetItem.lesson.start_time.slice(0, 5) === lesson.start_time.slice(0, 5)
            && targetItem.lesson.end_time.slice(0, 5) === lesson.end_time.slice(0, 5);
          void onSwapLessons(lesson, targetItem.lesson, isSameSlot, targetItem.peers);
        }
      } else if (preview) {
        const targetColumn = columns.find((c) => c.id === preview.columnId);
        const targetStart = minutesToTime(preview.start);
        const targetEnd = minutesToTime(preview.end);
        const isSamePosition = preview.columnId === sourceColumnId
          && preview.date === lesson.date
          && targetStart === lesson.start_time.slice(0, 5)
          && targetEnd === lesson.end_time.slice(0, 5);

        if (duplicate) {
          void onDuplicateLesson?.(lesson, preview.date, targetStart, targetEnd);
        } else if (!isSamePosition && onMoveLesson) {
          void onMoveLesson(lesson, preview.date, targetStart, targetEnd, targetColumn?.resourceMeta);
        }
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      return;
    }

    clearPendingDrag();
  }, [clearPendingDrag, columns, finishDrag, onDuplicateLesson, onMoveLesson, onSwapLessons, positionedByColumn]);

  React.useEffect(() => {
    window.addEventListener('pointermove', handleWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
      clearPendingDrag();
    };
  }, [clearPendingDrag, handleWindowPointerMove, handleWindowPointerUp]);

  const handleLessonPointerDown = React.useCallback((lesson: Lesson, sourceColumnId: string, event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || draggingLessonId !== null) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    const duplicate = event.ctrlKey || event.metaKey;
    if (!duplicate && (lesson.status === 'completed' || lesson.attendance_recorded || (lesson.attendance_count ?? 0) > 0)) return;
    clearPendingDrag();
    const pending = {
      lesson,
      sourceColumnId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      duplicate,
    };
    pendingDragRef.current = pending;
  }, [clearPendingDrag, draggingLessonId]);

  const studentNameMap = React.useMemo(
    () => new Map((students || []).map((student) => [student.id, student.full_name])),
    [students],
  );
  const subjectMap = React.useMemo(
    () => new Map((subjects || []).map((subject) => [subject.id, subject])),
    [subjects],
  );
  const renderGridHeader = () => (
    <div
      className="grid border-b border-slate-200 bg-slate-50 dark:border-[#30415f] dark:bg-[#1c2944]"
      style={{ gridTemplateColumns: gridColumns }}
    >
      <div className="flex min-h-[54px] items-center justify-center border-r border-slate-200 px-2 text-center text-[10px] font-black uppercase tracking-wide text-slate-400 dark:border-[#30415f]">
        Thời gian
      </div>
      {columns.map((column) => (
        <div
          key={column.id}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-1 border-r border-slate-200 px-3 py-1.5 text-center last:border-r-0 dark:border-[#30415f] ${
            column.isToday ? 'bg-blue-50 dark:bg-[#1d3263]/40' : ''
          }`}
        >
          {column.headerVariant === 'day-summary' ? (
            <div className="w-full text-center">
              <div className={`text-sm font-normal ${column.isToday ? 'text-blue-700 dark:text-[#a9bcff]' : 'text-slate-900 dark:text-[#eef4ff]'}`}>
                {column.label}, {column.subLabel}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-[#9fb0cc]">
                Tổng cộng <span className="font-bold text-blue-600 dark:text-[#8fa9ff]">{column.lessons.length} ca học</span> trong ngày
              </div>
            </div>
          ) : (
            <>
              <div className="flex w-full items-center justify-center gap-1.5 text-center">
                <span className={`text-xs font-normal ${column.isToday ? 'text-blue-700 dark:text-[#a9bcff]' : 'text-slate-800 dark:text-[#eef4ff]'}`}>
                  {column.label}
                </span>
                <span className="shrink-0 rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-[#2b3b5c] dark:text-[#c1d0e8]">
                  {column.lessons.length} ca
                </span>
              </div>
              <div className="text-center text-[10px] font-normal text-slate-400">{column.subLabel}</div>
            </>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-[#30415f] dark:bg-[#151e34]">
      {showHorizontalScrollbar && (
        <div
          ref={topScrollRef}
          className="h-3 overflow-x-auto overflow-y-hidden border-b border-slate-200 bg-slate-50/90 dark:border-[#30415f] dark:bg-[#1c2944]/90"
          onScroll={(event) => syncHorizontalScroll(event.currentTarget, gridScrollRef.current)}
          aria-label="Cuộn ngang thời khoá biểu"
        >
          <div style={{ width: gridWidth, height: 1 }} />
        </div>
      )}

      <div className="shrink-0 overflow-x-auto overflow-y-hidden border-b border-slate-200 bg-slate-50 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-[#30415f] dark:bg-[#1c2944]">
        <div style={{ width: gridWidth }}>
          <div ref={headerContentRef} style={{ willChange: 'transform' }}>
            {renderGridHeader()}
          </div>
        </div>
      </div>

      <div
        ref={gridScrollRef}
        className="min-h-0 flex-1 overflow-auto"
        onScroll={(event) => syncHorizontalScroll(event.currentTarget, topScrollRef.current)}
      >
        <div style={{ width: gridWidth }}>
          <div ref={gridContentRef} className="relative grid" style={{ gridTemplateColumns: gridColumns, minHeight: gridHeight }}>
            <div className="border-r border-slate-200 bg-slate-50/70 dark:border-[#30415f] dark:bg-[#10182b]/70">
              {hours.map((hour) => (
                <div
                  key={hour}
                  className="flex items-start justify-center border-b border-slate-200/80 px-0 pt-1 text-center text-[10px] font-bold text-slate-400 dark:border-[#30415f]/80"
                  style={{ height: HOUR_HEIGHT }}
                >
                  {formatHour(hour)}
                </div>
              ))}
            </div>

            {positionedByColumn.map(({ column, positionedLessons }) => {
              const isCurrentDayColumn = column.date === currentDateKey;
              return (
                <div
                  key={column.id}
                  className={`relative border-r border-slate-200 last:border-r-0 dark:border-[#30415f] ${column.isToday ? 'bg-blue-50/20 dark:bg-[#1d3263]/20' : 'bg-white dark:bg-[#151e34]'}`}
                  style={{ height: gridHeight }}
                  onClick={(event) => {
                    const slot = getSlotFromEvent(event);
                    setSelectedSlot({ columnId: column.id, ...slot });
                  }}
                  onDoubleClick={(event) => {
                    if (!canEdit || !onOpenCreate) return;
                    const slot = getSlotFromEvent(event);
                    setSelectedSlot({ columnId: column.id, ...slot });
                    onOpenCreate(column.date, minutesToTime(slot.start));
                  }}
                >
                  {selectedSlot?.columnId === column.id && (
                    <div
                      className="pointer-events-none absolute inset-x-1 z-[5] rounded-md border border-blue-400 bg-blue-200/45 shadow-xs dark:border-indigo-400 dark:bg-indigo-500/25"
                      style={{
                        top: (selectedSlot.start - gridStartMinutes) * (HOUR_HEIGHT / 60) + 1,
                        height: SLOT_MINUTES * (HOUR_HEIGHT / 60) - 2,
                      }}
                    />
                  )}

                  {dragPreview?.columnId === column.id && (
                    <div
                      className={`pointer-events-none absolute inset-x-1 z-20 rounded-lg border-2 border-dashed shadow-md ${
                        dragPreview.duplicate
                          ? 'border-violet-500 bg-violet-400/20 dark:border-violet-400 dark:bg-indigo-500/20'
                          : 'border-blue-500 bg-blue-400/20 dark:border-indigo-300 dark:bg-indigo-500/20'
                      }`}
                      style={{
                        top: (dragPreview.start - gridStartMinutes) * (HOUR_HEIGHT / 60) + 3,
                        height: Math.max(30, ((dragPreview.end - dragPreview.start) / 60) * HOUR_HEIGHT - 6),
                      }}
                    >
                      <span className={`absolute left-1 top-1 rounded px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm ${
                        dragPreview.duplicate ? 'bg-violet-600' : 'bg-blue-600'
                      }`}>
                        {dragPreview.duplicate ? 'Thả để nhân đôi' : dragPreview.resourceLabel ? `Chuyển → ${dragPreview.resourceLabel}` : 'Thả để đổi lịch'} · {minutesToTime(dragPreview.start)} - {minutesToTime(dragPreview.end)}
                      </span>
                    </div>
                  )}

                  {hours.map((hour) => (
                    <React.Fragment key={hour}>
                      <div
                        className="pointer-events-none absolute inset-x-0 border-t border-slate-200/80 dark:border-[#30415f]/80"
                        style={{ top: (hour - gridStartMinutes) * (HOUR_HEIGHT / 60) }}
                      />
                      {hour < gridEndMinutes && (
                        <div
                          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-100 dark:border-[#30415f]/50"
                          style={{ top: (hour - gridStartMinutes) * (HOUR_HEIGHT / 60) + HOUR_HEIGHT / 2 }}
                        />
                      )}
                    </React.Fragment>
                  ))}

                  {showCurrentTime && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 z-30"
                      style={{ top: currentTimeTop }}
                    >
                      <div className={`absolute inset-x-0 top-0 border-t-2 ${
                        isCurrentDayColumn ? 'border-rose-500/90' : 'border-dashed border-rose-400/70'
                      }`} />
                      {isCurrentDayColumn && (
                        <span className="absolute left-0 top-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-rose-500 shadow-sm dark:border-[#151e34]" />
                      )}
                    </div>
                  )}

                  {!loading && column.lessons.length === 0 && (
                    <div className="pointer-events-none absolute inset-x-0 top-8 text-center text-[11px] italic text-slate-300 dark:text-[#7186a6]">
                      Trống ca dạy
                    </div>
                  )}

                  {positionedLessons.map((item) => {
                    const activeDragLesson = draggingLessonId !== null
                      ? columns.flatMap((c) => c.lessons).find((l) => l.id === draggingLessonId)
                      : undefined;
                    const isSwapTarget = swapTargetId === item.lesson.id;
                    const swapSameSlot = Boolean(
                      activeDragLesson
                      && activeDragLesson.date === item.lesson.date
                      && activeDragLesson.start_time.slice(0, 5) === item.lesson.start_time.slice(0, 5)
                      && activeDragLesson.end_time.slice(0, 5) === item.lesson.end_time.slice(0, 5),
                    );
                    const handleQuickSwap = canEdit && onSwapLessons && item.peers.length >= 2
                      ? () => {
                          const myIdx = item.peers.findIndex((p) => p.id === item.lesson.id);
                          const neighborIdx = myIdx + 1 < item.peers.length ? myIdx + 1 : myIdx - 1;
                          const neighbor = item.peers[neighborIdx];
                          if (neighbor) {
                            void onSwapLessons(item.lesson, neighbor, true, item.peers);
                          }
                        }
                      : undefined;
                    return (
                      <TimeGridEvent
                        key={item.lesson.id}
                        item={item}
                        studentNameMap={studentNameMap}
                        subjectMap={subjectMap}
                        visibleProperties={visibleProperties}
                        conflict={conflictMap?.get(item.lesson.id)}
                        getTeacherName={getTeacherName}
                        getClassName={getClassName}
                        onOpenEdit={onOpenEdit}
                        onOpenDelete={canEdit ? onOpenDelete : undefined}
                        onOpenQuickMenu={onOpenQuickMenu}
                        onPointerDown={canEdit && (onMoveLesson || onSwapLessons) ? (les, ev) => handleLessonPointerDown(les, column.id, ev) : () => {}}
                        isDragging={draggingLessonId === item.lesson.id}
                        isHighlighted={highlightedLessonId === item.lesson.id}
                        isSwapTarget={isSwapTarget}
                        swapSameSlot={swapSameSlot}
                        onQuickSwap={handleQuickSwap}
                        isClickSuppressed={() => suppressClickRef.current}
                      />
                    );
                  })}
                </div>
              );
            })}

            {loading && (
              <div className="absolute inset-0 z-40 grid place-items-center bg-white/65 backdrop-blur-[1px] dark:bg-[#151e34]/90">
                <div className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-500 shadow-md dark:bg-[#1c2944] dark:text-[#c1d0e8]">
                  Đang tải lịch học...
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[10px] text-slate-400 dark:border-[#30415f] dark:bg-[#1c2944]/55">
        <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> Lưới 30 phút</span>
        <span className="inline-flex items-center gap-1"><UserCheck className="h-3 w-3" /> Bấm vào ca để chỉnh sửa</span>
        <span>Nhấn giữ ca rồi kéo để đổi ngày/giờ</span>
        <span>Kéo ca này thả lên ca khác để đổi trái/phải hoặc hoán đổi lịch</span>
        <span>Ctrl + nhấn giữ chuột trái rồi kéo để nhân đôi ca</span>
        <span>Nhấp đúp vùng trống để xếp ca mới</span>
        <span>Ca trùng giờ tự chia cột để không che nhau</span>
      </div>
    </div>
  );
};
