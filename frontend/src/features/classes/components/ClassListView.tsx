import React from 'react';
import { GraduationCap, Edit2, Trash2 } from 'lucide-react';
import { ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';

interface ClassListViewProps {
  classes: ClassItem[];
  onViewDetail: (c: ClassItem) => void;
  onEdit?: (c: ClassItem) => void;
  onDelete?: (id: number) => void;
  formatMoney: (amount: number) => string;
  statusBadges: Record<string, { label: string; class: string }>;
}

export const ClassListView: React.FC<ClassListViewProps> = ({
  classes,
  onViewDetail,
  onEdit,
  onDelete,
  formatMoney,
  statusBadges,
}) => {
  return (
    <div className="space-y-2">
      {classes.map((cls) => (
        <div
          key={cls.id}
          className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-xl p-3.5 flex items-center justify-between shadow-xs hover:border-blue-300 dark:hover:border-indigo-400 transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-slate-400">{cls.code}</span>
                <h4 className="text-xs font-bold text-slate-900 dark:text-[#f4f7ff]">{formatClassName(cls.name)}</h4>
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${statusBadges[cls.status]?.class || 'bg-slate-100 text-slate-800'}`}>
                  {statusBadges[cls.status]?.label || cls.status}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5 flex items-center gap-3">
                <span>Học phí: {formatMoney(cls.default_fee || 0)}</span>
                {cls.location && <span>📍 {cls.location}</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onViewDetail(cls)}
              className="px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-[#8fa9ff] hover:bg-blue-50 dark:hover:bg-[#284584]/60 rounded-lg transition"
            >
              Chi tiết
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(cls)}
                title="Chỉnh sửa"
                aria-label={`Chỉnh sửa ${formatClassName(cls.name)}`}
                className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(cls.id)}
                title="Xóa vào thùng rác"
                aria-label={`Xóa ${formatClassName(cls.name)}`}
                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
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
