import React from 'react';
import {
  ArrowUpDown,
  BookmarkPlus,
  Check,
  Filter,
  MoreHorizontal,
  Plus,
  Pencil,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { FilterDropdown } from './FilterDropdown';
import { SortDirection, SortDropdown, SortOption } from './SortDropdown';
import {
  EntityPropertyDefinition,
  EntityPropertyVisibilityPanel,
} from './EntityPropertyVisibilityPanel';
import { ConfirmModal } from './ConfirmModal';

export type EntityViewType = 'table' | 'list' | 'board' | 'gallery';

interface EntityToolbarFilterConfig {
  activeCount: number;
  onClearAll: () => void;
  title: string;
  widthClass?: string;
  children: React.ReactNode;
}

interface EntityToolbarSortConfig<TSort extends string> {
  sortField: TSort | null;
  sortDirection: SortDirection;
  onSortChange: (field: TSort | null, direction: SortDirection) => void;
  options: SortOption<TSort>[];
  title: string;
}

interface EntityToolbarPropertiesConfig<TProperty extends string> {
  entityLabel: string;
  definitions: EntityPropertyDefinition<TProperty>[];
  visibleProperties: TProperty[];
  onChange: (properties: TProperty[]) => void;
}

export interface EntityToolbarSavedViewsConfig {
  views: { id: number; name: string; is_default?: boolean }[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onSave: (name: string) => void | Promise<void>;
  onDelete?: (id: number) => void | Promise<void>;
  onSetDefault?: (id: number) => void | Promise<void>;
  onRename?: (id: number, name: string) => void | Promise<void>;
}

export interface EntityToolbarProps<TSort extends string, TProperty extends string> {
  title: string;
  icon: React.ReactNode;
  currentView: EntityViewType;
  onViewChange: (view: EntityViewType) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder: string;
  onOpenImport?: () => void;
  onOpenCreate?: () => void;
  filter?: EntityToolbarFilterConfig;
  sort?: EntityToolbarSortConfig<TSort>;
  properties?: EntityToolbarPropertiesConfig<TProperty>;
  savedViews?: EntityToolbarSavedViewsConfig;
}

type SettingsPanel = 'filter' | 'sort' | 'properties' | null;

const VIEW_OPTIONS: { key: EntityViewType; label: string }[] = [
  { key: 'table', label: 'Bảng' },
  { key: 'list', label: 'Danh sách' },
  { key: 'board', label: 'Kanban' },
  { key: 'gallery', label: 'Thẻ' },
];

export function EntityToolbar<TSort extends string, TProperty extends string>({
  title,
  icon,
  currentView,
  onViewChange,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  onOpenImport,
  onOpenCreate,
  filter,
  sort,
  properties,
  savedViews,
}: EntityToolbarProps<TSort, TProperty>) {
  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
  const [activeSettingsPanel, setActiveSettingsPanel] = React.useState<SettingsPanel>(null);
  const [settingsView, setSettingsView] = React.useState<'menu' | 'panel'>('menu');
  const settingsRef = React.useRef<HTMLDivElement>(null);
  const [isSavingView, setIsSavingView] = React.useState(false);
  const [isRenamingView, setIsRenamingView] = React.useState(false);
  const [isViewActionsOpen, setIsViewActionsOpen] = React.useState(false);
  const [viewName, setViewName] = React.useState('');
  const [isSubmittingView, setIsSubmittingView] = React.useState(false);
  const [confirmDeleteView, setConfirmDeleteView] = React.useState<{ id: number; name: string } | null>(null);
  const [localSearch, setLocalSearch] = React.useState(searchQuery);
  const viewActionsRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  React.useEffect(() => {
    if (localSearch === searchQuery) return undefined;
    const timer = window.setTimeout(() => {
      onSearchChange(localSearch);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [localSearch, searchQuery, onSearchChange]);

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

  React.useEffect(() => {
    if (!isViewActionsOpen) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      if (viewActionsRef.current && !viewActionsRef.current.contains(event.target as Node)) {
        setIsViewActionsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsViewActionsOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isViewActionsOpen]);

  const focusPanel = (panel: Exclude<SettingsPanel, null>) => {
    setIsSettingsOpen(true);
    setActiveSettingsPanel(panel);
    setSettingsView('panel');
  };

  const handlePanelChange = (panel: Exclude<SettingsPanel, null>, open: boolean) => {
    setActiveSettingsPanel(open ? panel : null);
    if (!open && settingsView === 'panel') {
      setIsSettingsOpen(false);
      setSettingsView('menu');
    }
  };

  const submitSavedView = async () => {
    const name = viewName.trim();
    if (!name || !savedViews || isSubmittingView) return;
    setIsSubmittingView(true);
    try {
      await savedViews.onSave(name);
      setViewName('');
      setIsSavingView(false);
    } catch {
      // The hook displays the server error; keep the editor open for correction/retry.
    } finally {
      setIsSubmittingView(false);
    }
  };

  const deleteSelectedView = () => {
    if (!savedViews?.selectedId || !savedViews.onDelete) return;
    setIsViewActionsOpen(false);
    const selected = savedViews.views.find((view) => view.id === savedViews.selectedId);
    if (!selected) return;
    setConfirmDeleteView({ id: selected.id, name: selected.name });
  };

  const handleConfirmDeleteView = async () => {
    if (!confirmDeleteView || !savedViews?.onDelete) return;
    try {
      await savedViews.onDelete(confirmDeleteView.id);
    } catch {
      // The hook already shows the server error; keep the toolbar mounted.
    } finally {
      setConfirmDeleteView(null);
    }
  };

  const setSelectedViewAsDefault = async () => {
    if (!savedViews?.selectedId || !savedViews.onSetDefault) return;
    setIsViewActionsOpen(false);
    try {
      await savedViews.onSetDefault(savedViews.selectedId);
    } catch {
      // The hook already shows the server error; keep the toolbar mounted.
    }
  };

  const beginRenameSelectedView = () => {
    if (!savedViews?.selectedId || !savedViews.onRename) return;
    setIsViewActionsOpen(false);
    const selected = savedViews.views.find((view) => view.id === savedViews.selectedId);
    if (!selected) return;
    setViewName(selected.name);
    setIsRenamingView(true);
    setIsSavingView(false);
  };

  const submitRenamedView = async () => {
    if (!savedViews?.selectedId || !savedViews.onRename || !viewName.trim() || isSubmittingView) return;
    setIsSubmittingView(true);
    try {
      await savedViews.onRename(savedViews.selectedId, viewName);
      setViewName('');
      setIsRenamingView(false);
    } catch {
      // The hook displays the server error; keep the editor open for correction/retry.
    } finally {
      setIsSubmittingView(false);
    }
  };

  const toggleSettings = () => {
    if (isSettingsOpen) {
      setIsSettingsOpen(false);
      setActiveSettingsPanel(null);
      setSettingsView('menu');
      return;
    }
    setIsSettingsOpen(true);
    setActiveSettingsPanel(null);
    setSettingsView('menu');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="flex min-w-0 items-center gap-2 text-xl font-black text-slate-900 dark:text-white">
          {icon}
          <span className="truncate">{title}</span>
        </h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/60">
          {VIEW_OPTIONS.map((view) => (
            <button
              key={view.key}
              type="button"
              onClick={() => onViewChange(view.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                currentView === view.key
                  ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {view.label}
            </button>
          ))}
        </div>

        <div className="flex min-w-[220px] flex-1 items-center justify-end gap-1.5">
          <div className="relative min-w-[140px] max-w-[230px] flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={localSearch}
              onChange={(event) => setLocalSearch(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-[11px] font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          {(filter?.activeCount || sort?.sortField || properties?.visibleProperties.length) ? (
            <div className="flex items-center gap-1">
              {filter && filter.activeCount > 0 && (
                <button
                  type="button"
                  onClick={() => focusPanel('filter')}
                  title={`Bộ lọc: ${filter.activeCount} đang áp dụng`}
                  aria-label={`Bộ lọc: ${filter.activeCount} đang áp dụng`}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-blue-600 px-1 text-center text-[9px] font-black leading-3.5 text-white dark:bg-blue-500">
                    {filter.activeCount}
                  </span>
                </button>
              )}
              {sort?.sortField && (
                <button
                  type="button"
                  onClick={() => focusPanel('sort')}
                  title="Đang sắp xếp"
                  aria-label="Đang sắp xếp"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </button>
              )}
              {properties && properties.visibleProperties.length > 0 && (
                <button
                  type="button"
                  onClick={() => focusPanel('properties')}
                  title={`Thuộc tính: ${properties.visibleProperties.length} đang hiển thị`}
                  aria-label={`Thuộc tính: ${properties.visibleProperties.length} đang hiển thị`}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-blue-600 px-1 text-center text-[9px] font-black leading-3.5 text-white dark:bg-blue-500">
                    {properties.visibleProperties.length}
                  </span>
                </button>
              )}
            </div>
          ) : null}

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={toggleSettings}
              aria-expanded={isSettingsOpen}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span>Cài đặt</span>
            </button>

            {isSettingsOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-72 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:w-80">
                {settingsView === 'menu' && (
                  <div className="border-b border-slate-100 px-2 pb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:border-slate-800">
                    Cài đặt
                  </div>
                )}
                <div className="flex flex-col gap-0.5 pt-2">
                  {settingsView === 'menu' && onOpenImport && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenImport();
                        setIsSettingsOpen(false);
                      }}
                      className="group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                      <span className="flex-1">Nhập dữ liệu</span>
                    </button>
                  )}

                  {filter && (
                    <FilterDropdown
                      activeCount={filter.activeCount}
                      onClearAll={filter.onClearAll}
                      title={filter.title}
                      widthClass={filter.widthClass || 'w-80 sm:w-96'}
                      menuStyle
                      inline
                      hideTrigger={settingsView === 'panel'}
                      open={activeSettingsPanel === 'filter'}
                      onOpenChange={(open) => handlePanelChange('filter', open)}
                    >
                      {filter.children}
                    </FilterDropdown>
                  )}

                  {sort && (
                    <SortDropdown<TSort>
                      sortField={sort.sortField}
                      sortDirection={sort.sortDirection}
                      onSortChange={sort.onSortChange}
                      options={sort.options}
                      title={sort.title}
                      menuStyle
                      inline
                      hideTrigger={settingsView === 'panel'}
                      open={activeSettingsPanel === 'sort'}
                      onOpenChange={(open) => handlePanelChange('sort', open)}
                    />
                  )}

                  {properties && (
                    <EntityPropertyVisibilityPanel
                      entityLabel={properties.entityLabel}
                      definitions={properties.definitions}
                      visibleProperties={properties.visibleProperties}
                      onChange={properties.onChange}
                      menuStyle
                      inline
                      hideTrigger={settingsView === 'panel'}
                      open={activeSettingsPanel === 'properties'}
                      onOpenChange={(open) => handlePanelChange('properties', open)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {savedViews && (
            <div className="flex items-center gap-1">
              <select
                aria-label="Chế độ xem đã lưu"
                value={savedViews.selectedId ?? ''}
                onChange={(event) => savedViews.onSelect(event.target.value ? Number(event.target.value) : null)}
                className="min-w-[140px] max-w-[180px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="">Chế độ xem hiện tại</option>
                {savedViews.views.map((view) => (
                  <option key={view.id} value={view.id}>{view.name}</option>
                ))}
              </select>
              <div ref={viewActionsRef} className="relative">
                  <button
                    type="button"
                    aria-label="Thao tác với chế độ xem"
                    aria-haspopup="menu"
                    aria-expanded={isViewActionsOpen}
                    title="Thao tác với chế độ xem"
                    onClick={() => setIsViewActionsOpen((open) => !open)}
                    className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Thao tác</span>
                  </button>

                  {isViewActionsOpen && (
                    <div role="menu" aria-label="Thao tác với chế độ xem" className="absolute right-0 top-[calc(100%+6px)] z-50 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Thao tác</p>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsViewActionsOpen(false);
                          setIsSavingView(true);
                          setIsRenamingView(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/30"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" /> Lưu chế độ xem
                      </button>
                      {savedViews.onSetDefault && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!savedViews.selectedId || savedViews.views.find((view) => view.id === savedViews.selectedId)?.is_default}
                          onClick={() => void setSelectedViewAsDefault()}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Star className="h-3.5 w-3.5 text-amber-500" /> Đặt làm mặc định
                        </button>
                      )}
                      {savedViews.onRename && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!savedViews.selectedId}
                          onClick={beginRenameSelectedView}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5 text-slate-500" /> Đổi tên chế độ xem
                        </button>
                      )}
                      {savedViews.onDelete && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!savedViews.selectedId}
                          onClick={() => void deleteSelectedView()}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-rose-300 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Xóa chế độ xem
                        </button>
                      )}
                    </div>
                  )}
              </div>
              {isRenamingView ? (
                <div className="flex items-center gap-1">
                  <input
                    aria-label="Tên chế độ xem mới"
                    value={viewName}
                    onChange={(event) => setViewName(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void submitRenamedView(); }}
                    placeholder="Tên chế độ xem mới"
                    className="w-36 rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-[11px] text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 dark:border-blue-700 dark:bg-slate-800 dark:text-slate-100"
                    autoFocus
                  />
                  <button
                    type="button"
                    aria-label="Xác nhận đổi tên chế độ xem"
                    disabled={isSubmittingView || !viewName.trim()}
                    onClick={() => void submitRenamedView()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : isSavingView ? (
                <div className="flex items-center gap-1">
                  <input
                    aria-label="Tên chế độ xem"
                    value={viewName}
                    onChange={(event) => setViewName(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void submitSavedView(); }}
                    placeholder="Tên chế độ xem"
                    className="w-32 rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-[11px] text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 dark:border-blue-700 dark:bg-slate-800 dark:text-slate-100"
                    autoFocus
                  />
                  <button
                    type="button"
                    aria-label="Lưu chế độ xem"
                    disabled={isSubmittingView || !viewName.trim()}
                    onClick={() => void submitSavedView()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {onOpenCreate && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Mới</span>
            </button>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmDeleteView !== null}
        title="Xóa chế độ xem?"
        message={
          confirmDeleteView
            ? `Bạn có chắc chắn muốn xóa chế độ xem “${confirmDeleteView.name}”?`
            : ''
        }
        confirmText="Xóa"
        isDestructive={true}
        onConfirm={handleConfirmDeleteView}
        onClose={() => setConfirmDeleteView(null)}
      />
    </div>
  );
}
