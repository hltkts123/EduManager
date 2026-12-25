import React, { useState } from 'react';
import { Table, List, LayoutGrid, Kanban, Search, ArrowUpDown, BookmarkPlus, Check } from 'lucide-react';

export type ViewType = 'table' | 'list' | 'board' | 'gallery';

interface ViewSwitcherProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
  statusOptions?: { value: string; label: string }[];
  sortField?: string;
  sortOrder?: 'asc' | 'desc';
  onSortToggle?: () => void;
  savedViews?: string[];
  currentSavedView?: string;
  onSelectSavedView?: (name: string) => void;
  onSaveCurrentView?: (name: string) => void;
  extraFilters?: React.ReactNode;
  filterControl?: React.ReactNode;
  sortControl?: React.ReactNode;
  propertyControl?: React.ReactNode;
}

export const ViewSwitcher: React.FC<ViewSwitcherProps> = ({
  currentView,
  onViewChange,
  searchQuery,
  onSearchChange,
  statusFilter = 'all',
  onStatusFilterChange,
  statusOptions = [
    { value: 'all', label: 'Tất cả trạng thái' },
    { value: 'active', label: 'Đang hoạt động' },
    { value: 'paused', label: 'Tạm dừng' },
    { value: 'inactive', label: 'Ngừng hoạt động' },
  ],
  sortOrder = 'asc',
  onSortToggle,
  savedViews = ['Mặc định'],
  currentSavedView = 'Mặc định',
  onSelectSavedView,
  onSaveCurrentView,
  extraFilters,
  filterControl,
  sortControl,
  propertyControl,
}) => {
  const [isSavingView, setIsSavingView] = useState(false);
  const [newViewName, setNewViewName] = useState('');

  const handleSave = () => {
    if (!newViewName.trim()) return;
    if (onSaveCurrentView) {
      onSaveCurrentView(newViewName.trim());
    }
    setNewViewName('');
    setIsSavingView(false);
  };

  return (
    <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-2.5 shadow-xs flex flex-wrap items-center gap-3 mb-5">
      {/* Left: View Tabs (Table, List, Board, Gallery) */}
      <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#202a3d]/60 p-1 rounded-xl">
        <button
          onClick={() => onViewChange('table')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
            currentView === 'table'
              ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
              : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-[#d8e0ef]'
          }`}
          title="Xem dạng bảng chi tiết (Table)"
        >
          <Table className="w-4 h-4" />
          <span>Bảng</span>
        </button>

        <button
          onClick={() => onViewChange('list')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
            currentView === 'list'
              ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
              : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-[#d8e0ef]'
          }`}
          title="Xem danh sách (List)"
        >
          <List className="w-4 h-4" />
          <span>Danh sách</span>
        </button>

        <button
          onClick={() => onViewChange('board')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
            currentView === 'board'
              ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
              : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-[#d8e0ef]'
          }`}
          title="Xem bảng Kanban theo trạng thái (Board)"
        >
          <Kanban className="w-4 h-4" />
          <span>Kanban</span>
        </button>

        <button
          onClick={() => onViewChange('gallery')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
            currentView === 'gallery'
              ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
              : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-[#d8e0ef]'
          }`}
          title="Xem dạng thẻ (Gallery)"
        >
          <LayoutGrid className="w-4 h-4" />
          <span>Thẻ</span>
        </button>
      </div>

      {/* Center: Search & Filters */}
      <div className="ml-auto flex items-center justify-end gap-2 flex-1 max-w-xl flex-wrap">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm kiếm nhanh..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d]/80 border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-indigo-50"
          />
        </div>

        {filterControl ? (
          filterControl
        ) : (
          <>
            {extraFilters}
            {onStatusFilterChange && (
              <select
                value={statusFilter}
                onChange={(e) => onStatusFilterChange(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d]/80 border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden text-slate-700 dark:text-[#c0cbe0] font-medium"
              >
                {statusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </>
        )}

        {sortControl ? (
          sortControl
        ) : onSortToggle ? (
          <button
            onClick={onSortToggle}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d]/80 border border-slate-200 dark:border-[#405070] rounded-xl text-slate-700 dark:text-[#c0cbe0] hover:bg-slate-100 dark:hover:bg-[#34415e] transition"
            title={`Sắp xếp ${sortOrder === 'asc' ? 'A → Z' : 'Z → A'}`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span className="font-semibold uppercase">{sortOrder}</span>
          </button>
        ) : null}

        {propertyControl}
      </div>

      {/* Right: Saved Views dropdown & Save button */}
      <div className="flex items-center gap-2">
        {onSelectSavedView && savedViews.length > 0 && (
          <select
            value={currentSavedView}
            onChange={(e) => onSelectSavedView(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d]/80 border border-slate-200 dark:border-[#405070] rounded-xl text-slate-700 dark:text-[#c0cbe0] font-medium"
          >
            {savedViews.map((name) => (
              <option key={name} value={name}>
                View: {name}
              </option>
            ))}
          </select>
        )}

        {onSaveCurrentView && (
          <div>
            {isSavingView ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newViewName}
                  onChange={(e) => setNewViewName(e.target.value)}
                  placeholder="Tên View..."
                  className="px-2 py-1 text-xs border border-blue-400 rounded-lg w-28 bg-white dark:bg-[#202a3d] text-slate-900 dark:text-indigo-50"
                  autoFocus
                />
                <button
                  onClick={handleSave}
                  className="p-1 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsSavingView(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-600 dark:text-indigo-300 hover:bg-blue-50 dark:hover:bg-indigo-950/50 rounded-xl font-semibold transition"
                title="Lưu cấu hình View hiện tại"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Lưu View</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
