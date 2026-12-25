import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  CalendarPlus,
  Check,
  ChevronRight,
  Pencil,
  RotateCcw,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react';
import { Lesson, Teacher } from '../../../types';
import { LessonConflictInfo } from '../conflictDetection';

interface LessonQuickMenuProps {
  lesson: Lesson | null;
  position: { x: number; y: number } | null;
  canEdit: boolean;
  teachers: Teacher[];
  classNameLabel: string;
  conflict?: LessonConflictInfo;
  onClose: () => void;
  onGoAttendance: (lesson: Lesson) => void;
  onQuickAssignTeacher: (lesson: Lesson, teacherId: number | null) => void | Promise<void>;
  onQuickToggleCancel: (lesson: Lesson) => void | Promise<void>;
  onOpenMakeup: (lesson: Lesson) => void;
  onOpenEdit: (lesson: Lesson) => void;
  onOpenDelete?: (lesson: Lesson) => void;
}

export const LessonQuickMenu: React.FC<LessonQuickMenuProps> = ({
  lesson,
  position,
  canEdit,
  teachers,
  classNameLabel,
  conflict,
  onClose,
  onGoAttendance,
  onQuickAssignTeacher,
  onQuickToggleCancel,
  onOpenMakeup,
  onOpenEdit,
  onOpenDelete,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [showTeacherPicker, setShowTeacherPicker] = useState(false);

  useEffect(() => {
    setShowTeacherPicker(false);
  }, [lesson?.id, position?.x, position?.y]);

  useEffect(() => {
    if (!lesson || !position) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [lesson, position, onClose]);

  if (!lesson || !position) return null;

  const isAttended = Boolean(lesson.attendance_recorded || (lesson.attendance_count ?? 0) > 0);
  const isProtected = lesson.status === 'completed' || isAttended;
  const isCancelled = lesson.status === 'cancelled';

  const menuWidth = showTeacherPicker ? 260 : 230;
  const approxHeight = showTeacherPicker ? 360 : 280;
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(12, Math.min(position.x, viewportW - menuWidth - 12));
  const top = Math.max(12, Math.min(position.y, viewportH - approxHeight - 12));

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Thao tác nhanh ${classNameLabel}`}
      style={{ left, top, width: menuWidth }}
      className="fixed z-[70] rounded-2xl border border-slate-200 bg-white p-1.5 text-xs shadow-2xl dark:border-[#3b4f72] dark:bg-[#151e34]"
    >
      <div className="border-b border-slate-100 px-2.5 py-1.5 dark:border-[#30415f]">
        <div className="truncate font-bold text-slate-900 dark:text-slate-100">{classNameLabel}</div>
        <div className="text-[10px] text-slate-400">
          {lesson.start_time.slice(0, 5)} – {lesson.end_time.slice(0, 5)} · {lesson.date}
        </div>
        {conflict && (
          <div className="mt-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {conflict.message}
          </div>
        )}
      </div>

      {showTeacherPicker ? (
        <div className="py-1">
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
            <span>Chọn giáo viên nhanh</span>
            <button
              type="button"
              onClick={() => setShowTeacherPicker(false)}
              className="text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
            >
              Quay lại
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5 px-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                void onQuickAssignTeacher(lesson, null);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <UserX className="h-3.5 w-3.5" />
                Chưa phân công GV
              </span>
              {!lesson.teacher_id && <Check className="h-3.5 w-3.5" />}
            </button>
            {teachers.map((teacher) => {
              const selected = lesson.teacher_id === teacher.id;
              return (
                <button
                  key={teacher.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    void onQuickAssignTeacher(lesson, teacher.id);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition cursor-pointer ${
                    selected
                      ? 'bg-blue-50 font-bold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#1c2944]'
                  }`}
                >
                  <span className="truncate">{teacher.full_name}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-0.5 py-1">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onGoAttendance(lesson);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40 cursor-pointer"
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>Điểm danh ca học</span>
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={isProtected}
                title={isProtected ? 'Ca đã điểm danh hoặc đã học, sửa trong chi tiết nếu cần' : undefined}
                onClick={() => setShowTeacherPicker(true)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <UserCog className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  Đổi giáo viên nhanh
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={isProtected}
                title={isProtected ? 'Không thể hủy/khôi phục nhanh ca đã điểm danh hoặc đã học' : undefined}
                onClick={() => {
                  onClose();
                  void onQuickToggleCancel(lesson);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
              >
                {isCancelled ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Khôi phục buổi học</span>
                  </>
                ) : (
                  <>
                    <Ban className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Hủy buổi học</span>
                  </>
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onClose();
                  onOpenMakeup(lesson);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Tạo lịch học bù</span>
              </button>
            </>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onOpenEdit(lesson);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{canEdit ? 'Chỉnh sửa chi tiết' : 'Xem chi tiết'}</span>
          </button>

          {canEdit && onOpenDelete && (
            <div className="mt-1 border-t border-slate-100 pt-1 dark:border-[#30415f]">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onClose();
                  onOpenDelete(lesson);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa ca học</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
