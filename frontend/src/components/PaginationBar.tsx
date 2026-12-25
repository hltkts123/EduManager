import React, { useId } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZE_OPTIONS } from '../hooks/useClientPagination';

interface PaginationBarProps {
  page: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  itemLabel?: string;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  totalPages,
  pageSize,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
  itemLabel = 'mục',
}) => {
  const selectId = useId();
  if (totalItems === 0) return null;

  const getVisiblePages = (): (number | 'ellipsis')[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | 'ellipsis')[] = [1];
    if (page > 3) pages.push('ellipsis');
    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);
    for (let p = start; p <= end; p++) pages.push(p);
    if (page < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-white dark:bg-[#151e34] px-4 py-3 text-xs shadow-xs">
      <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-[#c1d0e8]">
        <span>
          Hiển thị <strong className="text-slate-900 dark:text-white">{startIndex}–{endIndex}</strong> /{' '}
          <strong className="text-slate-900 dark:text-white">{totalItems}</strong> {itemLabel}
        </span>
        <div className="flex items-center gap-1.5">
          <label htmlFor={selectId} className="text-slate-500 dark:text-[#9fb0cc]">
            Mỗi trang:
          </label>
          <select
            id={selectId}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-[#3b4f72] bg-slate-50 dark:bg-[#1c2944] px-2 py-1 text-xs font-semibold text-slate-700 dark:text-[#f4f7ff] focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {totalPages > 1 && (
        <nav aria-label="Phân trang" className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Trang trước"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#3b4f72] bg-slate-50 dark:bg-[#1c2944] px-2.5 py-1.5 font-semibold text-slate-700 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Trước</span>
          </button>

          {getVisiblePages().map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1.5 text-slate-400" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                onClick={() => onPageChange(entry)}
                aria-current={entry === page ? 'page' : undefined}
                aria-label={`Trang ${entry}`}
                className={`min-w-7 rounded-lg px-2 py-1.5 font-bold transition cursor-pointer ${
                  entry === page
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d]'
                }`}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Trang sau"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#3b4f72] bg-slate-50 dark:bg-[#1c2944] px-2.5 py-1.5 font-semibold text-slate-700 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <span className="hidden sm:inline">Sau</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  );
};
