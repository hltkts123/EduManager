import React from 'react';
import { ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';

interface ClassBoardViewProps {
  classes: ClassItem[];
  onViewDetail: (c: ClassItem) => void;
  formatMoney: (amount: number) => string;
  statusBadges: Record<string, { label: string; class: string }>;
}

export const ClassBoardView: React.FC<ClassBoardViewProps> = ({
  classes,
  onViewDetail,
  formatMoney,
  statusBadges,
}) => {
  const hasArchived = classes.some((c) => c.status === 'archived');
  const columns = hasArchived ? ['active', 'paused', 'ended', 'archived'] : ['active', 'paused', 'ended'];

  return (
    <div className={`grid grid-cols-1 ${hasArchived ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'} gap-4`}>
      {columns.map((statusKey) => {
        const columnClasses = classes.filter((c) => c.status === statusKey);
        return (
          <div
            key={statusKey}
            className="bg-slate-100/70 dark:bg-[#151e34]/85 border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${statusBadges[statusKey]?.class}`}>
                {statusBadges[statusKey]?.label}
              </span>
              <span className="text-xs font-semibold text-slate-400">({columnClasses.length})</span>
            </div>

            <div className="space-y-2.5">
              {columnClasses.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  className="w-full text-left bg-white dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl p-3.5 shadow-xs space-y-2 cursor-pointer hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition"
                  onClick={() => onViewDetail(cls)}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold text-slate-400">{cls.code}</span>
                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                      {formatMoney(cls.default_fee || 0)}
                    </span>
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">{formatClassName(cls.name)}</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    📍 {cls.location || (cls.online_link ? 'Online' : 'Chưa có địa điểm')}
                  </p>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
