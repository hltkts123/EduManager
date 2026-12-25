import React from 'react';
import { Lesson, Student, Subject } from '../../../types';
import { TimeGridView, TimeGridColumn, ResourceTargetMeta } from './TimeGridView';
import { LessonConflictInfo, TimetableTimeRangeMode } from '../conflictDetection';
import { formatDate, toLocalDateString } from '../../../utils/formatters';
import { TimetablePropertyKey } from '../propertyVisibility';

interface WeekViewProps {
  weekDays: Date[];
  dayNames: string[];
  lessons: Lesson[];
  loading: boolean;
  canEdit?: boolean;
  students: Student[];
  filterLesson: (l: Lesson) => boolean;
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  subjects: Subject[];
  visibleProperties: TimetablePropertyKey[];
  timeRangeMode?: TimetableTimeRangeMode;
  conflictMap?: Map<number, LessonConflictInfo>;
  highlightedLessonId?: number | null;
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

export const WeekView: React.FC<WeekViewProps> = ({
  weekDays,
  dayNames,
  lessons,
  loading,
  canEdit = true,
  students,
  filterLesson,
  getTeacherName,
  getClassName,
  subjects,
  visibleProperties,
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
  const todayStr = toLocalDateString(new Date());
  const columns: TimeGridColumn[] = weekDays.map((dayDate, index) => {
    const dateStr = toLocalDateString(dayDate);
    return {
      id: dateStr,
      date: dateStr,
      label: dayNames[index],
      subLabel: formatDate(dayDate),
      isToday: dateStr === todayStr,
      lessons: lessons.filter((lesson) => lesson.date === dateStr && filterLesson(lesson)),
      onCreate: canEdit && onOpenCreate ? () => onOpenCreate(dateStr) : undefined,
    };
  });

  return (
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
  );
};
