import React from 'react';
import { Phone, MapPin } from 'lucide-react';
import { Student, ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { STUDENT_STATUS_BADGES } from './constants';

interface StudentGalleryViewProps {
  students: Student[];
  classMap: Map<number, ClassItem>;
  onView: (st: Student) => void;
  onEdit?: (st: Student) => void;
  onDelete?: (id: number) => void;
}

export const StudentGalleryView: React.FC<StudentGalleryViewProps> = ({
  students,
  classMap,
  onView,
  onEdit,
  onDelete,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {students.map((st) => (
        <div
          key={st.id}
          className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-5 shadow-xs hover:shadow-lg transition space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between">
              <div className="w-12 h-12 rounded-2xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold text-lg shadow-sm">
                {st.full_name.charAt(0)}
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STUDENT_STATUS_BADGES[st.status]?.class}`}>
                {STUDENT_STATUS_BADGES[st.status]?.label}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-mono font-bold text-slate-400">{st.code}</span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{st.full_name}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {[
                  st.grade != null ? `Học sinh khối ${st.grade}` : null,
                  st.gender === 'female'
                    ? 'Nữ'
                    : st.gender === 'male'
                      ? 'Nam'
                      : st.gender === 'other'
                        ? 'Khác'
                        : null,
                ]
                  .filter(Boolean)
                  .join(' • ') || 'Chưa cập nhật khối/giới tính'}
              </p>
              <div className="mt-1 space-y-0.5">
                {(() => {
                  const stClasses = (st.class_ids || [])
                    .map((cid) => classMap.get(cid))
                    .filter((c): c is ClassItem => !!c && !c.deleted_at);
                  if (stClasses.length === 0) return <span className="text-[10px] text-slate-400 italic">Chưa tham gia lớp</span>;
                  return stClasses.slice(0, 3).map((c) => (
                    <div key={c.id} className="text-blue-600 dark:text-blue-400 font-semibold truncate text-[11px]">
                      - {formatClassName(c.name)}
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
              {st.parent_phone && (
                <div className="flex items-center gap-1.5 truncate">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>PH: {st.parent_phone}</span>
                </div>
              )}
              {st.address && (
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <span>{st.address}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onView(st)}
              className="px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition"
            >
              Hồ sơ
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(st)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
              >
                Sửa
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(st.id)}
                className="px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition"
              >
                Xóa
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
