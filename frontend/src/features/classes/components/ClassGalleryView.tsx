import React from 'react';
import { GraduationCap, MapPin, Video } from 'lucide-react';
import { ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';

interface ClassGalleryViewProps {
  classes: ClassItem[];
  onViewDetail: (c: ClassItem) => void;
  onEdit?: (c: ClassItem) => void;
  onDelete?: (id: number) => void;
  formatMoney: (amount: number) => string;
  statusBadges: Record<string, { label: string; class: string }>;
}

export const ClassGalleryView: React.FC<ClassGalleryViewProps> = ({
  classes,
  onViewDetail,
  onEdit,
  onDelete,
  formatMoney,
  statusBadges,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {classes.map((cls) => (
        <div
          key={cls.id}
          className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-5 shadow-xs hover:shadow-lg transition space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between">
              <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-lg shadow-sm">
                <GraduationCap className="w-6 h-6" />
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadges[cls.status]?.class || 'bg-slate-100 text-slate-800'}`}>
                {statusBadges[cls.status]?.label || cls.status}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-mono font-bold text-slate-400">{cls.code}</span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff] mt-0.5">{formatClassName(cls.name)}</h3>
              <p className="text-xs font-black text-blue-600 dark:text-[#8fa9ff] mt-1">
                {formatMoney(cls.default_fee || 0)}
                <span className="text-[10px] text-slate-400 font-normal">
                  /{cls.fee_type === 'per_session' ? 'buổi' : cls.fee_type === 'per_period' ? 'tiết' : 'tháng'}
                </span>
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-[#30415f] text-[11px] text-slate-600 dark:text-[#c1d0e8] space-y-1">
              {cls.location && (
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <span>{cls.location}</span>
                </div>
              )}
              {cls.online_link && (
                <div className="flex items-center gap-1.5 truncate text-blue-600">
                  <Video className="w-3.5 h-3.5" />
                  <span className="truncate">Học online Teams/Meet</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1 pt-3 border-t border-slate-100 dark:border-[#30415f]">
            <button
              type="button"
              onClick={() => onViewDetail(cls)}
              className="px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-[#284584]/60 rounded-lg transition"
            >
              Chi tiết
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(cls)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] rounded-lg transition"
              >
                Sửa
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(cls.id)}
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
