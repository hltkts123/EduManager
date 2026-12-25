import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Repeat, Edit2, Trash2 } from 'lucide-react';
import { Lesson, Subject } from '../../../types';
import { TimetableSortField } from '../../../pages/Timetable';
import { SortDirection } from '../../../components/SortDropdown';
import { OutlookSyncBadge } from '../../../pages/Outlook';
import { formatDate } from '../../../utils/formatters';
import { getSubjectColor } from '../../../utils/subjectColors';
import { TimetablePropertyKey } from '../propertyVisibility';

const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [20, 50, 100];

interface TimetableListViewProps {
  lessons: Lesson[];
  loading: boolean;
  canEdit?: boolean;
  subjects: Subject[];
  selectedIds: number[];
  onSelectRow: (id: number, e: React.MouseEvent, all: Lesson[]) => void;
  onSelectAll: (checked: boolean, all: Lesson[]) => void;
  isAllSelected: (all: Lesson[]) => boolean;
  sortField: TimetableSortField | null;
  sortDirection: SortDirection;
  onHeaderSort: (field: TimetableSortField) => void;
  filterLesson: (l: Lesson) => boolean;
  compareLessons: (a: Lesson, b: Lesson) => number;
  getTeacherName: (id?: number) => string;
  getClassName: (id?: number) => string;
  visibleProperties: TimetablePropertyKey[];
  onOpenEdit: (l: Lesson) => void;
  onOpenDelete?: (l: Lesson) => void;
}

export const TimetableListView: React.FC<TimetableListViewProps> = ({
  lessons,
  loading,
  canEdit = true,
  subjects,
  selectedIds,
  onSelectRow,
  onSelectAll,
  isAllSelected,
  sortField,
  sortDirection,
  onHeaderSort,
  filterLesson,
  compareLessons,
  getTeacherName,
  getClassName,
  visibleProperties,
  onOpenEdit,
  onOpenDelete,
}) => {
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [isCustomPageSize, setIsCustomPageSize] = useState(false);
  const [customPageSize, setCustomPageSize] = useState(String(DEFAULT_PAGE_SIZE));
  const [currentPage, setCurrentPage] = useState(1);

  // Strictly deduplicate by lesson id to avoid repeating rows
  const uniqueLessons = useMemo(
    () => Array.from(new Map(lessons.map((l) => [l.id, l])).values()),
    [lessons]
  );
  const filteredListLessons = useMemo(
    () => uniqueLessons.filter(filterLesson).sort(compareLessons),
    [uniqueLessons, filterLesson, compareLessons]
  );
  const totalPages = Math.max(1, Math.ceil(filteredListLessons.length / pageSize));
  const visiblePage = Math.min(currentPage, totalPages);
  const pageStart = (visiblePage - 1) * pageSize;
  const paginatedListLessons = filteredListLessons.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const handlePageSizeChange = (value: string) => {
    if (value === 'custom') {
      setIsCustomPageSize(true);
      setCustomPageSize(String(pageSize));
      setCurrentPage(1);
      return;
    }

    const nextPageSize = Number(value);
    if (!Number.isInteger(nextPageSize) || nextPageSize <= 0) return;
    setIsCustomPageSize(false);
    setPageSize(nextPageSize);
    setCurrentPage(1);
  };

  const handleCustomPageSizeChange = (value: string) => {
    setCustomPageSize(value);
    const nextPageSize = Number(value);
    if (!Number.isInteger(nextPageSize) || nextPageSize <= 0) return;
    setPageSize(nextPageSize);
    setCurrentPage(1);
  };

  const show = (property: TimetablePropertyKey) => visibleProperties.includes(property);
  const columnCount = 5 + visibleProperties.length;
  const isAllLessonsSelected = isAllSelected(paginatedListLessons);
  const isSomeLessonSelected = paginatedListLessons.some((lesson) => selectedIds.includes(lesson.id)) && !isAllLessonsSelected;

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-[#30415f] dark:bg-[#151e34]">
      <table className="w-full min-w-max text-left text-xs">
        <thead className="bg-slate-50 dark:bg-[#1c2944] border-b border-slate-200 dark:border-[#30415f] text-[10px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
          <tr>
            <th className="p-3.5 w-10">
              <input
                type="checkbox"
                aria-label="Chọn tất cả buổi học trên trang này"
                checked={isAllLessonsSelected}
                ref={(element) => {
                  if (element) element.indeterminate = isSomeLessonSelected;
                }}
                onChange={(e) => onSelectAll(e.target.checked, paginatedListLessons)}
                className="select-all-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
              />
            </th>
            <th
              onClick={() => onHeaderSort('date')}
              className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
            >
              <div className="flex items-center gap-1">
                <span>Ngày</span>
                {sortField === 'date' && (
                  <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                )}
              </div>
            </th>
            <th
              onClick={() => onHeaderSort('start_time')}
              className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
            >
              <div className="flex items-center gap-1">
                <span>Giờ học</span>
                {sortField === 'start_time' && (
                  <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                )}
              </div>
            </th>
            <th
              onClick={() => onHeaderSort('class_name')}
              className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
            >
              <div className="flex items-center gap-1">
                <span>Lớp học</span>
                {sortField === 'class_name' && (
                  <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                )}
              </div>
            </th>
            {show('students') && (
              <th
                onClick={() => onHeaderSort('student_count')}
                className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Sĩ số</span>
                  {sortField === 'student_count' && (
                    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            )}
            {show('subject') && (
              <th
                onClick={() => onHeaderSort('subject_name')}
                className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Môn học</span>
                  {sortField === 'subject_name' && (
                    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            )}
            {show('teacher') && (
              <th
                onClick={() => onHeaderSort('teacher_name')}
                className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Giáo viên</span>
                  {sortField === 'teacher_name' && (
                    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            )}
            {show('location') && (
              <th
                onClick={() => onHeaderSort('location')}
                className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Địa điểm</span>
                  {sortField === 'location' && (
                    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            )}
            {show('mode') && <th className="p-3.5">Hình thức</th>}
            {show('periods') && <th className="p-3.5">Số tiết</th>}
            {show('status') && (
              <th
                onClick={() => onHeaderSort('status')}
                className="p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/60 transition select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Trạng thái</span>
                  {sortField === 'status' && (
                    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            )}
            {show('attendance') && <th className="p-3.5">Điểm danh</th>}
            {show('notes') && <th className="p-3.5">Ghi chú</th>}
            <th className="p-3.5 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
          {loading ? (
            Array.from({ length: 5 }).map((_, idx) => (
              <tr key={idx} className="animate-pulse">
                <td colSpan={columnCount} className="p-4">
                  <div className="h-5 bg-slate-100 dark:bg-slate-800 rounded-lg" />
                </td>
              </tr>
            ))
          ) : filteredListLessons.length === 0 ? (
            <tr>
              <td colSpan={columnCount} className="p-12 text-center text-slate-400">
                Không có ca học nào phù hợp với bộ lọc hiện tại.
              </td>
            </tr>
          ) : (
            paginatedListLessons.map((l) => {
              const isSelected = selectedIds.includes(l.id);
              const sbj = subjects.find((s) => s.id === l.subject_id);
              const subjectColor = getSubjectColor(l.subject_id, sbj?.calendar_color);
              const isAttended = Boolean(l.attendance_recorded || (l.attendance_count ?? 0) > 0);

              return (
                <tr
                  key={l.id}
                  style={{ borderLeftColor: subjectColor, borderLeftWidth: '4px', opacity: isAttended ? 0.6 : 1 }}
                  className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                    isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                  }`}
                >
                  <td className="p-3.5">
                    <input
                      type="checkbox"
                      aria-label={`Chọn buổi học ${getClassName(l.class_id)} ngày ${formatDate(l.date)}`}
                      checked={isSelected}
                      onClick={(e) => onSelectRow(l.id, e, filteredListLessons)}
                      onChange={() => {}}
                      className="row-selection-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                    />
                  </td>
                  <td className="p-3.5 font-mono font-bold text-slate-700 dark:text-slate-300">
                    {formatDate(l.date)}
                  </td>
                  <td className="p-3.5 font-mono font-bold" style={{ color: subjectColor }}>
                    {l.start_time.slice(0, 5)} - {l.end_time.slice(0, 5)}
                  </td>
                  <td className="p-3.5 font-normal text-slate-900 dark:text-white">
                    <div className="flex items-center gap-1.5">
                      <span>{getClassName(l.class_id)}</span>
                      {l.series_id && (
                        <span title="Chuỗi lặp" className="text-blue-500">
                          <Repeat className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </td>
                  {show('students') && (
                    <td className="p-3.5 text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300">
                        {l.student_count ?? l.student_ids?.length ?? 0} HS
                      </span>
                    </td>
                  )}
                  {show('subject') && (
                    <td className="p-3.5 text-slate-600 dark:text-slate-300">
                      {sbj?.name ? (sbj.name + (sbj.deleted_at ? ' (Đã xóa)' : '')) : '-'}
                    </td>
                  )}
                  {show('teacher') && (
                    <td className="p-3.5">
                      <div
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold"
                        style={{
                          backgroundColor: `${subjectColor}18`,
                          color: subjectColor,
                        }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
                          style={{ backgroundColor: subjectColor }}
                        />
                        <span>{getTeacherName(l.teacher_id)}</span>
                      </div>
                    </td>
                  )}
                  {show('location') && (
                    <td className="p-3.5 text-slate-500">
                      {l.location || (l.mode === 'online' ? 'Online' : '-')}
                    </td>
                  )}
                  {show('mode') && (
                    <td className="p-3.5 text-slate-500">
                      {l.mode === 'online' ? 'Online Teams / Meet' : 'Offline trực tiếp'}
                    </td>
                  )}
                  {show('periods') && (
                    <td className="p-3.5 text-slate-500">
                      {l.periods ?? '-'}
                    </td>
                  )}
                  {show('status') && (
                    <td className="p-3.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {l.makeup_for_lesson_id != null && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                            Học bù
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            l.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : l.status === 'cancelled'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                : l.status === 'rescheduled'
                                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {l.status === 'completed'
                            ? 'Đã học'
                            : l.status === 'cancelled'
                              ? 'Đã hủy'
                              : l.status === 'rescheduled'
                                ? 'Đã dời lịch'
                                : 'Dự kiến'}
                        </span>
                        <OutlookSyncBadge status={l.outlook_sync_status} error={l.outlook_sync_error} />
                      </div>
                    </td>
                  )}
                  {show('attendance') && (
                    <td className="p-3.5 text-slate-500">
                      {isAttended ? 'Đã điểm danh' : 'Chưa điểm danh'}
                    </td>
                  )}
                  {show('notes') && (
                    <td className="max-w-xs p-3.5 text-slate-500" title={l.notes || undefined}>
                      <span className="line-clamp-2">{l.notes || '-'}</span>
                    </td>
                  )}

                  <td className="p-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        to={`/attendance?lesson_id=${l.id}`}
                        className="text-blue-600 dark:text-[#8fa9ff] hover:underline font-bold text-xs cursor-pointer"
                      >
                        Điểm danh
                      </Link>
                      <button
                        type="button"
                        onClick={() => onOpenEdit(l)}
                        aria-label={canEdit ? 'Sửa buổi học' : 'Xem chi tiết buổi học'}
                        className="text-slate-400 hover:text-blue-600 dark:hover:text-white p-1 cursor-pointer"
                        title={canEdit ? 'Sửa' : 'Xem chi tiết'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      {canEdit && onOpenDelete && (
                        <button
                          type="button"
                          onClick={() => onOpenDelete(l)}
                          aria-label="Xóa buổi học"
                          className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span>Hiển thị</span>
          <select
            value={isCustomPageSize ? 'custom' : String(pageSize)}
            onChange={(e) => handlePageSizeChange(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            aria-label="Số buổi học mỗi trang"
          >
            {PAGE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
            <option value="custom">Tùy chọn</option>
          </select>
          {isCustomPageSize && (
            <input
              type="number"
              min={1}
              step={1}
              value={customPageSize}
              onChange={(e) => handleCustomPageSizeChange(e.target.value)}
              onBlur={() => {
                if (!customPageSize || Number(customPageSize) <= 0) {
                  setCustomPageSize(String(pageSize));
                }
              }}
              className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              aria-label="Số buổi học tùy chọn mỗi trang"
            />
          )}
          <span>buổi/trang</span>
        </div>

        <span>
          {filteredListLessons.length > 0
            ? `Hiển thị ${pageStart + 1}-${Math.min(pageStart + pageSize, filteredListLessons.length)} / ${filteredListLessons.length} buổi học`
            : '0 buổi học'}
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={visiblePage <= 1}
            onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
            className="rounded-lg p-1.5 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-slate-700"
            title="Trang trước"
            aria-label="Trang trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-16 px-2 text-center font-semibold">
            Trang {visiblePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={visiblePage >= totalPages}
            onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
            className="rounded-lg p-1.5 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-slate-700"
            title="Trang sau"
            aria-label="Trang sau"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
