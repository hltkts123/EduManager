import React from 'react';
import { Plus, RotateCcw, SearchX } from 'lucide-react';

interface EntityEmptyStateProps {
  entityName: string;
  hasAnyRecords: boolean;
  hasActiveFilters: boolean;
  onClearFilters?: () => void;
  onCreate?: () => void;
  createLabel?: string;
}

export const EntityEmptyState: React.FC<EntityEmptyStateProps> = ({
  entityName,
  hasAnyRecords,
  hasActiveFilters,
  onClearFilters,
  onCreate,
  createLabel,
}) => {
  const isFilteredEmpty = hasAnyRecords || hasActiveFilters;

  return (
    <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-10 sm:p-12 text-center space-y-3">
      <div className="mx-auto w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 text-slate-400 flex items-center justify-center">
        <SearchX className="w-5 h-5" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
          {isFilteredEmpty
            ? `Không tìm thấy ${entityName} nào khớp với bộ lọc hiện tại`
            : `Chưa có ${entityName} nào trong hệ thống`}
        </p>
        <p className="text-xs text-slate-400">
          {isFilteredEmpty
            ? 'Hãy thử điều chỉnh từ khóa tìm kiếm hoặc xóa bớt điều kiện lọc.'
            : `Bắt đầu bằng cách tạo ${entityName} đầu tiên để quản lý trên hệ thống.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {isFilteredEmpty && onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Xóa bộ lọc</span>
          </button>
        )}
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{createLabel || `Thêm ${entityName} mới`}</span>
          </button>
        )}
      </div>
    </div>
  );
};
