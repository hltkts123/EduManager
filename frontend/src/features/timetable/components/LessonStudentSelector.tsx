import React, { useMemo } from 'react';
import { Search, Users } from 'lucide-react';
import { Lesson, Student } from '../../../types';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';

interface LessonStudentSelectorProps {
  editingLesson: Lesson | null;
  isDuplicateMode?: boolean;
  canEdit?: boolean;
  classStudents: Student[];
  loadingStudents: boolean;
  selectedStudentIds: number[];
  setSelectedStudentIds: React.Dispatch<React.SetStateAction<number[]>>;
  studentSearch: string;
  setStudentSearch: (search: string) => void;
  setIsFormDirty: (dirty: boolean) => void;
  onSyncStudents?: () => void;
}

export const LessonStudentSelector: React.FC<LessonStudentSelectorProps> = ({
  editingLesson,
  isDuplicateMode = false,
  canEdit = true,
  classStudents,
  loadingStudents,
  selectedStudentIds,
  setSelectedStudentIds,
  studentSearch,
  setStudentSearch,
  setIsFormDirty,
  onSyncStudents,
}) => {
  const isRosterLocked = !canEdit || (Boolean(editingLesson?.attendance_recorded) && !isDuplicateMode);

  const filteredStudents = useMemo(() => {
    const normalized = normalizeVietnameseSearch(studentSearch);
    if (!normalized) return classStudents;
    return classStudents.filter(
      (s) =>
        matchesVietnameseSearch(s.full_name, normalized)
        || matchesVietnameseSearch(s.code, normalized)
        || matchesVietnameseSearch(s.student_phone, normalized),
    );
  }, [classStudents, studentSearch]);

  const handleSelectAllStudents = () => {
    if (isRosterLocked) return;
    setSelectedStudentIds(classStudents.map((s) => s.id));
    setIsFormDirty(true);
  };

  const handleDeselectAllStudents = () => {
    if (isRosterLocked) return;
    setSelectedStudentIds([]);
    setIsFormDirty(true);
  };

  const handleToggleStudent = (studentId: number) => {
    if (isRosterLocked) return;
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId],
    );
    setIsFormDirty(true);
  };

  return (
    <div className="p-3.5 bg-slate-50 dark:bg-[#1c2944]/60 rounded-2xl border border-slate-200 dark:border-[#30415f] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" aria-hidden="true" />
          <span className="font-bold text-slate-900 dark:text-[#f4f7ff]">Học sinh</span>
          <span className="px-2 py-0.5 bg-blue-100 dark:bg-[#1d3263] text-blue-700 dark:text-[#a9bcff] rounded-full font-bold text-[11px]">
            Đã chọn {selectedStudentIds.length}/{classStudents.length} học sinh
          </span>
        </div>

        {canEdit && (
          <div className="flex items-center gap-2">
            {editingLesson?.attendance_recorded && !isDuplicateMode ? (
              <span className="text-[11px] font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/30 dark:text-rose-300 px-2 py-1 rounded-lg border border-rose-100 dark:border-rose-900/50">
                Không thể sửa do đã điểm danh
              </span>
            ) : (
              <>
                {editingLesson && !isDuplicateMode && editingLesson.makeup_for_lesson_id == null && onSyncStudents && (
                  <>
                    <button
                      type="button"
                      onClick={onSyncStudents}
                      className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      Đồng bộ học sinh từ lớp
                    </button>
                    <span className="text-slate-300 dark:text-[#3b4f72]">|</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleSelectAllStudents}
                  className="text-[11px] font-bold text-blue-600 dark:text-[#8fa9ff] hover:underline cursor-pointer"
                >
                  Chọn tất cả
                </button>
                <span className="text-slate-300 dark:text-[#3b4f72]">|</span>
                <button
                  type="button"
                  onClick={handleDeselectAllStudents}
                  className="text-[11px] font-bold text-slate-500 dark:text-[#9fb0cc] hover:underline cursor-pointer"
                >
                  Bỏ chọn
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {classStudents.length > 4 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="text"
            aria-label="Tìm học sinh trong buổi học"
            placeholder="Tìm theo tên hoặc mã học sinh (hỗ trợ không dấu)..."
            value={studentSearch}
            onChange={(e) => setStudentSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs text-slate-800 dark:text-[#dbe5f5] focus:outline-hidden"
          />
        </div>
      )}

      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
        {loadingStudents ? (
          <div className="text-center py-4 text-slate-400 text-xs animate-pulse">
            Đang tải danh sách học sinh của lớp...
          </div>
        ) : classStudents.length === 0 ? (
          <div className="text-center py-4 text-slate-400 text-xs italic">
            Lớp học chưa có học sinh nào.
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="text-center py-4 text-slate-400 text-xs italic">
            Không tìm thấy học sinh phù hợp.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {filteredStudents.map((st) => {
              const isChecked = selectedStudentIds.includes(st.id);
              return (
                <label
                  key={st.id}
                  className={`flex items-center justify-between p-2 rounded-xl border transition text-xs ${
                    isRosterLocked ? 'cursor-default' : 'cursor-pointer'
                  } ${
                    isChecked
                      ? 'bg-blue-50/70 dark:bg-[#1d3263]/40 border-blue-200 dark:border-[#38518a]'
                      : 'bg-white dark:bg-[#151e34] border-slate-200 dark:border-[#30415f] opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isRosterLocked}
                      aria-label={`Chọn học sinh ${st.full_name}`}
                      onChange={() => handleToggleStudent(st.id)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <div className="truncate">
                      <span className="font-bold text-slate-800 dark:text-[#dbe5f5] truncate">
                        {st.full_name}
                      </span>
                      <span className="text-[10px] text-slate-400 ml-1.5 font-mono">
                        ({st.code})
                      </span>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
