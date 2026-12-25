import React from 'react';
import {
  Calendar,
  Upload,
  Plus,
  ChevronLeft,
  ChevronRight,
  Search,
  Settings2,
  Filter,
  ArrowUpDown,
  SlidersHorizontal,
  Clock,
  FileSpreadsheet,
  Printer,
  CalendarOff,
  Copy,
  Wrench,
  ChevronDown,
} from 'lucide-react';
import { PostClassReminder } from '../../../components/PostClassReminder';
import { FilterDropdown } from '../../../components/FilterDropdown';
import { MultiSelectSection, MultiSelectOption } from '../../../components/MultiSelectFilter';
import { SortDropdown, SortOption, SortDirection } from '../../../components/SortDropdown';
import { TimetableSortField } from '../../../pages/Timetable';
import { TimetableQuickFilter } from '../hooks/useTimetableFilters';
import { TimetableTimeRangeMode } from '../conflictDetection';
import { formatDate, formatWeekday, toLocalDateString } from '../../../utils/formatters';
import { DatePicker } from '../../../components/DatePicker';
import { PropertyVisibilityPanel } from './PropertyVisibilityPanel';
import { TimetablePropertyKey, TimetableViewMode } from '../propertyVisibility';

interface TimetableToolbarProps {
  onOpenImport?: () => void;
  onOpenCreate?: () => void;
  viewMode: 'day' | 'week' | 'month' | 'list';
  onViewModeChange: (m: 'day' | 'week' | 'month' | 'list') => void;
  currentDate: Date;
  weekDays: Date[];
  onPrev: () => void;
  onToday: () => void;
  onNext: () => void;
  onDateChange: (date: Date) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeFilterCount: number;
  onClearAllFilters: () => void;
  filterDateFrom: string;
  onFilterDateFromChange: (d: string) => void;
  filterDateTo: string;
  onFilterDateToChange: (d: string) => void;
  classOptions: MultiSelectOption<number>[];
  selectedClassIds: number[];
  onClassIdsChange: (ids: number[]) => void;
  studentOptions: MultiSelectOption<number>[];
  selectedStudentIds: number[];
  onStudentIdsChange: (ids: number[]) => void;
  gradeOptions: MultiSelectOption<number | string>[];
  selectedGrades: (number | string)[];
  onGradesChange: (grades: (number | string)[]) => void;
  subjectOptions: MultiSelectOption<number>[];
  selectedSubjectIds: number[];
  onSubjectIdsChange: (ids: number[]) => void;
  teacherOptions: MultiSelectOption<number | string>[];
  selectedTeacherIds: (number | string)[];
  onTeacherIdsChange: (ids: (number | string)[]) => void;
  statusOptions: MultiSelectOption<string>[];
  selectedStatuses: string[];
  onStatusesChange: (statuses: string[]) => void;
  modeOptions: MultiSelectOption<string>[];
  selectedModes: string[];
  onModesChange: (modes: string[]) => void;
  sortField: TimetableSortField | null;
  sortDirection: SortDirection;
  onSortChange: (field: TimetableSortField | null, direction: SortDirection) => void;
  sortOptions: SortOption<TimetableSortField>[];
  visibleProperties: TimetablePropertyKey[];
  onVisiblePropertiesChange: (properties: TimetablePropertyKey[]) => void;
  quickFilter: TimetableQuickFilter;
  onQuickFilterChange: (filter: TimetableQuickFilter) => void;
  quickFilterCounts: {
    total: number;
    unassigned: number;
    unattended: number;
    conflicts: number;
    makeup: number;
  };
  timeRangeMode: TimetableTimeRangeMode;
  onTimeRangeModeChange: (mode: TimetableTimeRangeMode) => void;
  canManageAcademic?: boolean;
  onExportWeek?: () => void;
  onPrintWeek?: () => void;
  onOpenHolidayCancel?: () => void;
  onOpenCopyWeek?: () => void;
}

type TimetableSettingsPanel = 'filter' | 'sort' | 'properties' | null;
type TimetableSettingsView = 'menu' | 'panel';

export const TimetableToolbar: React.FC<TimetableToolbarProps> = ({
  onOpenImport,
  onOpenCreate,
  viewMode,
  onViewModeChange,
  currentDate,
  weekDays,
  onPrev,
  onToday,
  onNext,
  onDateChange,
  searchQuery,
  onSearchChange,
  activeFilterCount,
  onClearAllFilters,
  filterDateFrom,
  onFilterDateFromChange,
  filterDateTo,
  onFilterDateToChange,
  classOptions,
  selectedClassIds,
  onClassIdsChange,
  studentOptions,
  selectedStudentIds,
  onStudentIdsChange,
  gradeOptions,
  selectedGrades,
  onGradesChange,
  subjectOptions,
  selectedSubjectIds,
  onSubjectIdsChange,
  teacherOptions,
  selectedTeacherIds,
  onTeacherIdsChange,
  statusOptions,
  selectedStatuses,
  onStatusesChange,
  modeOptions,
  selectedModes,
  onModesChange,
  sortField,
  sortDirection,
  onSortChange,
  sortOptions,
  visibleProperties,
  onVisiblePropertiesChange,
  quickFilter,
  onQuickFilterChange,
  quickFilterCounts,
  timeRangeMode,
  onTimeRangeModeChange,
  canManageAcademic = false,
  onExportWeek,
  onPrintWeek,
  onOpenHolidayCancel,
  onOpenCopyWeek,
}) => {
  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
  const [activeSettingsPanel, setActiveSettingsPanel] = React.useState<TimetableSettingsPanel>(null);
  const [settingsView, setSettingsView] = React.useState<TimetableSettingsView>('menu');
  const [isToolsOpen, setIsToolsOpen] = React.useState(false);
  const settingsRef = React.useRef<HTMLDivElement>(null);
  const toolsRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isToolsOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(event.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsToolsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsOpen]);

  React.useEffect(() => {
    if (!isSettingsOpen) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setIsSettingsOpen(false);
        setActiveSettingsPanel(null);
        setSettingsView('menu');
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSettingsOpen(false);
        setActiveSettingsPanel(null);
        setSettingsView('menu');
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSettingsOpen]);

  const openSettingsPanel = (panel: Exclude<TimetableSettingsPanel, null>, focusPanel = false) => {
    setIsSettingsOpen(true);
    setActiveSettingsPanel(panel);
    setSettingsView(focusPanel ? 'panel' : 'menu');
  };

  const handleSettingsPanelChange = (panel: Exclude<TimetableSettingsPanel, null>, open: boolean) => {
    setActiveSettingsPanel(open ? panel : null);
    if (!open && settingsView === 'panel') {
      setIsSettingsOpen(false);
      setSettingsView('menu');
    }
  };

  return (
    <div className="space-y-3">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-black text-slate-900 dark:text-[#f4f7ff]">
            <Calendar className="w-5 h-5 text-blue-600" />
            Thời khóa biểu
          </h1>
        </div>
      </div>

      {/* Post-Class Reminder Notification */}
      <PostClassReminder />

      {/* Navigation, View Controls & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-[#30415f] dark:bg-[#151e34]">
        {/* Left: View mode selector */}
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#1c2944]/75">
          {(['day', 'week', 'month', 'list'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={viewMode === mode}
              onClick={() => onViewModeChange(mode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition cursor-pointer ${
                viewMode === mode
                  ? 'bg-white dark:bg-[#2b3b5c] text-blue-600 dark:text-[#8fa9ff] shadow-xs'
                  : 'text-slate-600 dark:text-[#9fb0cc] hover:text-slate-900 dark:hover:text-[#f4f7ff]'
              }`}
            >
              {mode === 'day' ? 'Ngày' : mode === 'week' ? 'Tuần' : mode === 'month' ? 'Tháng' : 'Danh sách'}
            </button>
          ))}
        </div>

        {/* Center: Date navigation */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Khoảng thời gian trước"
            className="rounded-lg border border-slate-200 p-1 dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d] text-slate-700 dark:text-[#c1d0e8] cursor-pointer"
            title="Trước"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToday}
            className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d] text-slate-700 dark:text-[#c1d0e8] cursor-pointer"
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Khoảng thời gian tiếp theo"
            className="rounded-lg border border-slate-200 p-1 dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d] text-slate-700 dark:text-[#c1d0e8] cursor-pointer"
            title="Sau"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {viewMode === 'list' ? (
            <span className="ml-2 text-[11px] font-bold text-slate-800 dark:text-[#dbe5f5]">
              Tất cả các ca học
            </span>
          ) : (
            <DatePicker
              value={toLocalDateString(currentDate)}
              onChange={(isoDate) => {
                const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                if (match) {
                  onDateChange(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
                }
              }}
              className="w-auto ml-2"
              ariaLabel="Chọn ngày xem thời khóa biểu"
              renderTrigger={({ setRef, onClick, onKeyDown, isOpen, disabled, ariaLabel }) => (
                <button
                  ref={setRef as React.Ref<HTMLButtonElement>}
                  type="button"
                  onClick={onClick}
                  onKeyDown={onKeyDown}
                  disabled={disabled}
                  aria-label={ariaLabel}
                  aria-haspopup="dialog"
                  aria-expanded={isOpen}
                  className="rounded-lg px-2 py-1 text-[11px] font-bold text-slate-800 dark:text-[#dbe5f5] hover:bg-slate-100 dark:hover:bg-[#26395d] focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                >
                  {viewMode === 'week' &&
                    `Tuần ${formatDate(weekDays[0])} - ${formatDate(weekDays[6])}`}
                  {viewMode === 'day' &&
                    `${formatWeekday(currentDate)}, ${formatDate(currentDate)}`}
                  {viewMode === 'month' &&
                    `Tháng ${String(currentDate.getMonth() + 1).padStart(2, '0')}/${currentDate.getFullYear()}`}
                </button>
              )}
            />
          )}
        </div>

        {/* Right: Search, Filter, Sort, Class & Teacher Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Quick Search */}
          <div className="relative min-w-[140px] max-w-[190px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm kiếm ca học..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-[11px] font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]"
            />
          </div>

          {(activeFilterCount > 0 || sortField || visibleProperties.length > 0) && (
            <div className="flex items-center gap-1">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => openSettingsPanel('filter', true)}
                  title={`Bộ lọc: ${activeFilterCount} đang áp dụng`}
                  aria-label={`Bộ lọc: ${activeFilterCount} đang áp dụng`}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-[#38518a] dark:bg-[#1d3263]/70 dark:text-[#a9bcff] dark:hover:bg-[#314f9b]/80"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-blue-600 px-1 text-center text-[9px] font-black leading-3.5 text-white dark:bg-indigo-500">
                    {activeFilterCount}
                  </span>
                </button>
              )}

              {sortField && (
                <button
                  type="button"
                  onClick={() => openSettingsPanel('sort', true)}
                  title="Đang sắp xếp thời khóa biểu"
                  aria-label="Đang sắp xếp thời khóa biểu"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-[#38518a] dark:bg-[#1d3263]/70 dark:text-[#a9bcff] dark:hover:bg-[#314f9b]/80"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </button>
              )}

              {visibleProperties.length > 0 && (
                <button
                  type="button"
                  onClick={() => openSettingsPanel('properties', true)}
                  title={`Thuộc tính: ${visibleProperties.length} đang hiển thị`}
                  aria-label={`Thuộc tính: ${visibleProperties.length} đang hiển thị`}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-[#38518a] dark:bg-[#1d3263]/70 dark:text-[#a9bcff] dark:hover:bg-[#314f9b]/80"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-blue-600 px-1 text-center text-[9px] font-black leading-3.5 text-white dark:bg-indigo-500">
                    {visibleProperties.length}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Settings menu */}
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen((open) => !open);
                setActiveSettingsPanel(null);
                setSettingsView('menu');
              }}
              aria-expanded={isSettingsOpen}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5] dark:hover:bg-[#2b3b5c]"
            >
              <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-[#9fb0cc]" />
              <span>Cài đặt</span>
            </button>

            {isSettingsOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-72 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-[#3b4f72] dark:bg-[#151e34] sm:w-80">
                {settingsView === 'menu' && (
                  <div className="border-b border-slate-100 px-2 pb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:border-[#30415f]">
                    Cài đặt lịch
                  </div>
                )}
                <div className="flex flex-col gap-0.5 pt-2">
                  {settingsView === 'menu' && onOpenImport && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenImport();
                        setIsSettingsOpen(false);
                        setActiveSettingsPanel(null);
                        setSettingsView('menu');
                      }}
                      className="group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:text-[#dbe5f5] dark:hover:border-[#6a82ad] dark:hover:bg-[#26395d]"
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-[#9fb0cc]" />
                      <span className="flex-1">Import lịch</span>
                    </button>
                  )}

                  <FilterDropdown
                    activeCount={activeFilterCount}
                    onClearAll={onClearAllFilters}
                    title="Bộ lọc thời khóa biểu"
                    widthClass="w-80 sm:w-[420px]"
                    menuStyle
                    inline
                    hideTrigger={settingsView === 'panel'}
                    open={activeSettingsPanel === 'filter'}
                    onOpenChange={(open) => handleSettingsPanelChange('filter', open)}
                  >
            {/* Filter 1: Khoảng ngày */}
            <div className="space-y-1 pb-1">
              <label className="text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc] uppercase tracking-wider block">
                Khoảng ngày học
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Từ ngày</span>
                  <DatePicker
                    value={filterDateFrom}
                    onChange={(val) => onFilterDateFromChange(val)}
                    inputClassName="px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#1c2944] border-slate-200 dark:border-[#3b4f72]"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Đến ngày</span>
                  <DatePicker
                    value={filterDateTo}
                    onChange={(val) => onFilterDateToChange(val)}
                    inputClassName="px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#1c2944] border-slate-200 dark:border-[#3b4f72]"
                  />
                </div>
              </div>
            </div>

            {/* Filter 2: Lớp học */}
            <MultiSelectSection<number>
              label="Lớp học"
              options={classOptions}
              selectedValues={selectedClassIds}
              onChange={onClassIdsChange}
              itemTypeLabel="lớp học"
              searchPlaceholder="Tìm mã hoặc tên lớp..."
              enableSearch={true}
            />

            {/* Filter 3: Học sinh */}
            <MultiSelectSection<number>
              label="Học sinh"
              options={studentOptions}
              selectedValues={selectedStudentIds}
              onChange={onStudentIdsChange}
              itemTypeLabel="học sinh"
              searchPlaceholder="Tìm mã hoặc tên học sinh..."
              enableSearch={true}
            />

            {/* Filter 4: Khối */}
            <MultiSelectSection<number | string>
              label="Khối lớp"
              options={gradeOptions}
              selectedValues={selectedGrades}
              onChange={onGradesChange}
              itemTypeLabel="khối"
              enableSearch={false}
            />

            {/* Filter 5: Môn học */}
            <MultiSelectSection<number>
              label="Môn học"
              options={subjectOptions}
              selectedValues={selectedSubjectIds}
              onChange={onSubjectIdsChange}
              itemTypeLabel="môn học"
              searchPlaceholder="Tìm môn học..."
              enableSearch={true}
            />

            {/* Filter 6: Giáo viên */}
            <MultiSelectSection<number | string>
              label="Giáo viên"
              options={teacherOptions}
              selectedValues={selectedTeacherIds}
              onChange={onTeacherIdsChange}
              itemTypeLabel="giáo viên"
              searchPlaceholder="Tìm giáo viên..."
              enableSearch={true}
            />

            {/* Filter 7: Trạng thái */}
            <MultiSelectSection<string>
              label="Trạng thái"
              options={statusOptions}
              selectedValues={selectedStatuses}
              onChange={onStatusesChange}
              itemTypeLabel="trạng thái"
              enableSearch={false}
            />

            {/* Filter 8: Hình thức */}
            <MultiSelectSection<string>
              label="Hình thức"
              options={modeOptions}
              selectedValues={selectedModes}
              onChange={onModesChange}
              itemTypeLabel="hình thức"
              enableSearch={false}
            />
                  </FilterDropdown>

                  <SortDropdown<TimetableSortField>
                    sortField={sortField}
                    sortDirection={sortDirection}
                    onSortChange={onSortChange}
                    options={sortOptions}
                    title="Sắp xếp thời khóa biểu"
                    menuStyle
                    inline
                    hideTrigger={settingsView === 'panel'}
                    open={activeSettingsPanel === 'sort'}
                    onOpenChange={(open) => handleSettingsPanelChange('sort', open)}
                  />

                  <PropertyVisibilityPanel
                    viewMode={viewMode as TimetableViewMode}
                    visibleProperties={visibleProperties}
                    onChange={onVisiblePropertiesChange}
                    menuStyle
                    inline
                    hideTrigger={settingsView === 'panel'}
                    open={activeSettingsPanel === 'properties'}
                    onOpenChange={(open) => handleSettingsPanelChange('properties', open)}
                  />
                </div>
              </div>
            )}
          </div>

          {onOpenCreate && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Mới</span>
            </button>
          )}

        </div>
      </div>

      {/* Slim Quick-Filter, Teacher, Time Range & Week Tools Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-[11px] shadow-xs dark:border-[#30415f] dark:bg-[#151e34]/95">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Bộ lọc nhanh thời khóa biểu">
          {([
            { key: 'all', label: 'Tất cả', count: quickFilterCounts.total, activeClass: 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900' },
            { key: 'unassigned', label: 'Thiếu GV', count: quickFilterCounts.unassigned, activeClass: 'bg-amber-600 text-white' },
            { key: 'unattended', label: 'Chưa ĐD', count: quickFilterCounts.unattended, activeClass: 'bg-blue-600 text-white' },
            { key: 'conflicts', label: 'Trùng lịch', count: quickFilterCounts.conflicts, activeClass: 'bg-rose-600 text-white' },
            { key: 'makeup', label: 'Học bù', count: quickFilterCounts.makeup, activeClass: 'bg-violet-600 text-white' },
          ] as const).map((chip) => {
            const isActive = quickFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={isActive}
                title={
                  chip.key === 'conflicts' && chip.count > 0
                    ? 'Nhấn để di chuyển tới lịch bị trùng (nhấn tiếp để xem ca trùng kế tiếp)'
                    : undefined
                }
                onClick={() => onQuickFilterChange(chip.key)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-bold transition cursor-pointer ${
                  isActive
                    ? chip.activeClass
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#1c2944] dark:text-[#c1d0e8] dark:hover:bg-[#26395d]'
                }`}
              >
                <span>{chip.label}</span>
                {chip.key !== 'all' && (
                  <span className={`rounded-full px-1.5 text-[10px] ${
                    isActive ? 'bg-white/20 text-white dark:bg-black/15' : 'bg-white text-slate-700 dark:bg-[#151e34] dark:text-[#c1d0e8]'
                  }`}>
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Quick Teacher Select synced with selectedTeacherIds */}
          <select
            aria-label="Lọc nhanh theo giáo viên"
            value={selectedTeacherIds.length === 1 ? String(selectedTeacherIds[0]) : ''}
            onChange={(e) => {
              const val = e.target.value;
              if (!val) {
                onTeacherIdsChange([]);
              } else if (val === 'none') {
                onTeacherIdsChange(['none']);
              } else {
                onTeacherIdsChange([Number(val)]);
              }
            }}
            className="max-w-[185px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-blue-500 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]"
          >
            <option value="">Tất cả giáo viên</option>
            {teacherOptions.map((opt) => (
              <option key={String(opt.value)} value={String(opt.value)}>
                {opt.label} ({opt.count ?? 0})
              </option>
            ))}
          </select>

          {(viewMode === 'week' || viewMode === 'day') && (
            <button
              type="button"
              aria-pressed={timeRangeMode === 'full'}
              onClick={() => onTimeRangeModeChange(timeRangeMode === 'auto' ? 'full' : 'auto')}
              title={timeRangeMode === 'auto'
                ? 'Đang co gọn khung giờ theo ca học thực tế (±1 giờ). Bấm để mở rộng cả ngày 06:00–23:00.'
                : 'Đang hiện toàn bộ khung giờ 06:00–23:00. Bấm để tự động co gọn.'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-bold transition cursor-pointer ${
                timeRangeMode === 'full'
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{timeRangeMode === 'auto' ? 'Giờ tự động' : '06:00–23:00'}</span>
            </button>
          )}

          <div ref={toolsRef} className="relative">
            <button
              type="button"
              aria-expanded={isToolsOpen}
              onClick={() => setIsToolsOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-100 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5] dark:hover:bg-[#26395d] cursor-pointer"
            >
              <Wrench className="h-3.5 w-3.5 text-slate-500 dark:text-[#9fb0cc]" />
              <span>Công cụ tuần</span>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>

            {isToolsOpen && (
              <div
                role="menu"
                aria-label="Công cụ tuần"
                className="absolute right-0 top-[calc(100%+6px)] z-40 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-[#3b4f72] dark:bg-[#151e34]"
              >
                {onExportWeek && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsOpen(false);
                      onExportWeek();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40 cursor-pointer"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Xuất Excel lịch tuần đang xem</span>
                  </button>
                )}
                {onPrintWeek && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsOpen(false);
                      onPrintWeek();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>In lịch tuần đang xem</span>
                  </button>
                )}
                {canManageAcademic && (
                  <div className="my-1 border-t border-slate-100 dark:border-[#30415f]" />
                )}
                {canManageAcademic && onOpenCopyWeek && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsOpen(false);
                      onOpenCopyWeek();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#1c2944] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Sao chép tuần sang tuần sau</span>
                  </button>
                )}
                {canManageAcademic && onOpenHolidayCancel && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsOpen(false);
                      onOpenHolidayCancel();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <CalendarOff className="h-3.5 w-3.5" />
                    <span>Nghỉ lễ / Hủy lịch cả ngày</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
