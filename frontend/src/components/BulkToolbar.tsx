import React from 'react';
import { Trash2, FileSpreadsheet, X, CheckSquare, Archive, Edit2 } from 'lucide-react';
import { formatDate } from '../utils/formatters';
import { exportRowsToXlsx } from '../utils/excelExport';

interface BulkToolbarProps {
  selectedCount: number;
  onClearSelection: () => void;
  onDelete?: () => void;
  onArchive?: () => void;
  onBulkEdit?: () => void;
  onExport?: () => void;
  onStatusChange?: (status: string) => void;
  statusOptions?: { value: string; label: string }[];
  extraActions?: React.ReactNode;
  exportData?: any[];
  exportFileName?: string;
}

export const BulkToolbar: React.FC<BulkToolbarProps> = ({
  selectedCount,
  onClearSelection,
  onDelete,
  onArchive,
  onBulkEdit,
  onExport,
  onStatusChange,
  statusOptions = [
    { value: 'active', label: 'Đang hoạt động' },
    { value: 'paused', label: 'Tạm dừng' },
    { value: 'inactive', label: 'Ngừng hoạt động' },
  ],
  extraActions,
  exportData,
  exportFileName = 'export.xlsx',
}) => {
  if (selectedCount === 0) return null;

  const handleExportExcel = async () => {
    if (!exportData || exportData.length === 0) return;
    const formattedData = exportData.map((row) => {
      const newRow: any = {};
      for (const [k, v] of Object.entries(row)) {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
          newRow[k] = formatDate(v);
        } else {
          newRow[k] = v;
        }
      }
      return newRow;
    });
    await exportRowsToXlsx(formattedData, exportFileName, 'Data');
  };

  return (
    <div className="fixed bottom-4 sm:bottom-6 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 bg-slate-900 dark:bg-slate-800 text-white px-4 sm:px-5 py-3 rounded-2xl shadow-2xl border border-slate-700 flex flex-wrap items-center gap-2 sm:gap-4 animate-in slide-in-from-bottom-5 duration-200 max-w-2xl sm:w-[calc(100%-2rem)] justify-between">
      <div className="flex items-center gap-2">
        <CheckSquare className="w-5 h-5 text-blue-400 shrink-0" />
        <span className="text-xs font-bold">
          Đã chọn <strong className="text-blue-400 text-sm">{selectedCount}</strong> mục
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Status change dropdown */}
        {onStatusChange && (
          <select
            aria-label="Đổi trạng thái hàng loạt"
            value=""
            onChange={(e) => {
              if (e.target.value) onStatusChange(e.target.value);
            }}
            className="text-xs bg-slate-800 border border-slate-600 rounded-xl px-2.5 py-1.5 text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            <option value="" disabled>
              Đổi trạng thái...
            </option>
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Extra entity-specific bulk actions */}
        {extraActions}

        {/* Export Excel button */}
        {(exportData || onExport) && (
          <button
            onClick={onExport || handleExportExcel}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition shadow-xs"
            title="Xuất các dòng đã chọn ra file Excel"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Xuất Excel</span>
          </button>
        )}

        {/* Archive button */}
        {onArchive && (
          <button
            onClick={onArchive}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition shadow-xs"
            title="Lưu trữ các lớp đã chọn (đóng học kỳ)"
          >
            <Archive className="w-4 h-4" />
            <span>Lưu trữ ({selectedCount})</span>
          </button>
        )}

        
        {/* Bulk Edit button */}
        {onBulkEdit && (
          <button
            onClick={onBulkEdit}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition shadow-xs"
            title="Chỉnh sửa hàng loạt"
          >
            <Edit2 className="w-4 h-4" />
            <span>Chỉnh sửa ({selectedCount})</span>
          </button>
        )}
        {/* Delete (Soft delete) button */}
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition shadow-xs cursor-pointer"
            title="Chuyển các mục đã chọn vào Thùng rác"
          >
            <Trash2 className="w-4 h-4" />
            <span>Xóa ({selectedCount})</span>
          </button>
        )}

        {/* Clear selection */}
        <button
          onClick={onClearSelection}
          className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
          title="Bỏ chọn tất cả"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
