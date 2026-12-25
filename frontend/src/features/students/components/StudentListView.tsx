import React from 'react';
import { Edit2, Trash2 } from 'lucide-react';
import { Student, ClassItem, Teacher } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { STUDENT_STATUS_BADGES } from './constants';

interface StudentListViewProps {
  students: Student[];
  classMap: Map<number, ClassItem>;
  getTeachersForClass: (cls?: ClassItem | null) => Teacher[];
  onView: (st: Student) => void;
  onEdit?: (st: Student) => void;
  onDelete?: (id: number) => void;
}

export const StudentListView: React.FC<StudentListViewProps> = ({
  students,
  classMap,
  getTeachersForClass,
  onView,
  onEdit,
  onDelete,
}) => {
  return (
    <div className="space-y-2">
      {students.map((st) => (
        <div
          key={st.id}
          className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-xl p-3.5 flex items-center justify-between shadow-xs hover:border-blue-300 dark:hover:border-blue-500 transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold text-xs">
              {st.full_name.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-slate-400">{st.code}</span>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">{st.full_name}</h4>
                {st.grade != null && (
                  <span className="text-[10px] font-bold text-slate-500">Khối {st.grade}</span>
                )}
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${STUDENT_STATUS_BADGES[st.status]?.class}`}>
                  {STUDENT_STATUS_BADGES[st.status]?.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-3">
                <span>PH: {st.parent_phone || 'Chưa có SĐT'}</span>
                {st.address && <span>📍 {st.address}</span>}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                {(() => {
                  const stClasses = (st.class_ids || [])
                    .map((cid) => classMap.get(cid))
                    .filter((c): c is ClassItem => !!c && !c.deleted_at);
                  if (stClasses.length === 0) {
                    return <span className="text-[10px] text-slate-400 italic">Chưa tham gia lớp</span>;
                  }
                  const sortedStClasses = [...stClasses].sort((a, b) =>
                    formatClassName(a.name).localeCompare(formatClassName(b.name), 'vi', { sensitivity: 'base', numeric: true })
                  );
                  return sortedStClasses.map((cls) => {
                    const teachers = getTeachersForClass(cls);
                    const teacherTitle = teachers.length > 0
                      ? `Giáo viên: ${teachers.map((t) => t.full_name).join(', ')}`
                      : 'Chưa phân công giáo viên';
                    return (
                      <span
                        key={cls.id}
                        className="px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 rounded font-semibold text-[10px]"
                        title={`${formatClassName(cls.name)} — ${teacherTitle}`}
                      >
                        {formatClassName(cls.name)}
                      </span>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onView(st)}
              className="px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition"
            >
              Hồ sơ
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(st)}
                title="Chỉnh sửa"
                aria-label={`Chỉnh sửa ${st.full_name}`}
                className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(st.id)}
                title="Xóa vào thùng rác"
                aria-label={`Xóa ${st.full_name}`}
                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
