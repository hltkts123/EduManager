import { useState, useMemo, useRef, useEffect } from 'react';
import { Search, ChevronDown, X } from 'lucide-react';
import { PortalPopover } from './PortalPopover';
import { usePopoverPosition } from './usePopoverPosition';

export interface MultiSelectOption<T = string | number> {
  value: T;
  label: string;
  subLabel?: string;
  count?: number;
  color?: string;
}

export interface MultiSelectSectionProps<T = string | number> {
  label: string;
  options: MultiSelectOption<T>[];
  selectedValues: T[];
  onChange: (values: T[]) => void;
  itemTypeLabel?: string;
  placeholderAll?: string;
  searchPlaceholder?: string;
  enableSearch?: boolean;
  maxHeightClass?: string;
}

export function MultiSelectSection<T extends string | number = string>({
  label,
  options,
  selectedValues,
  onChange,
  itemTypeLabel = 'mục',
  searchPlaceholder = 'Tìm kiếm...',
  enableSearch,
  maxHeightClass = 'max-h-52',
}: MultiSelectSectionProps<T>) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);

  const shouldShowSearch = enableSearch !== undefined ? enableSearch : options.length > 6;

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options;
    const q = searchQuery.toLowerCase().trim();
    return options.filter((opt) => {
      const matchLabel = opt.label.toLowerCase().includes(q);
      const matchSub = opt.subLabel ? opt.subLabel.toLowerCase().includes(q) : false;
      return matchLabel || matchSub;
    });
  }, [options, searchQuery]);

  const allSelected = options.length > 0 && options.every((opt) => selectedValues.includes(opt.value));
  const noneSelected = selectedValues.length === 0;

  const handleSelectAll = () => {
    const allVals = options.map((opt) => opt.value);
    onChange(allVals);
  };

  const handleDeselectAll = () => {
    onChange([]);
  };

  const handleToggle = (val: T) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  return (
    <div className="space-y-2">
      {/* Header with Title and Actions */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-1.5">
        <button
          type="button"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          className="flex min-w-0 items-center gap-1.5 text-left cursor-pointer"
          aria-expanded={isExpanded}
          title={`${isExpanded ? 'Thu gọn' : 'Mở rộng'} ${label}`}
        >
          {isExpanded ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 -rotate-90 text-slate-400" />
          )}
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider truncate">
            {label}
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-mono bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
            {selectedValues.length}/{options.length}
          </span>
        </button>

        <div className="flex items-center gap-1.5 text-[11px] shrink-0">
          <button
            type="button"
            onClick={handleSelectAll}
            disabled={allSelected}
            className={`font-semibold cursor-pointer transition ${
              allSelected
                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                : 'text-blue-600 dark:text-blue-400 hover:underline'
            }`}
          >
            Chọn tất cả
          </button>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <button
            type="button"
            onClick={handleDeselectAll}
            disabled={noneSelected}
            className={`font-semibold cursor-pointer transition ${
              noneSelected
                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:underline'
            }`}
          >
            Bỏ chọn
          </button>
        </div>
      </div>

      {isExpanded && (
        <>
          {/* Search Input */}
          {shouldShowSearch && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder={searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* Options List with Checkboxes */}
          <div className={`overflow-y-auto ${maxHeightClass} space-y-0.5 pr-1 [scrollbar-gutter:stable]`}>
            {filteredOptions.length === 0 ? (
              <div className="text-center py-3 text-xs text-slate-400 italic">
                Không tìm thấy {itemTypeLabel} nào.
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = selectedValues.includes(opt.value);
                return (
                  <label
                    key={String(opt.value)}
                    className={`flex items-center justify-between p-1.5 rounded-lg text-xs cursor-pointer transition select-none ${
                      isChecked
                        ? 'bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 font-medium'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate min-w-0 pr-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggle(opt.value)}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600 shrink-0"
                      />
                      {opt.color && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                          style={{ backgroundColor: opt.color }}
                        />
                      )}
                      {opt.subLabel && (
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
                          {opt.subLabel}
                        </span>
                      )}
                      <span className="truncate">{opt.label}</span>
                    </div>

                    {opt.count !== undefined && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ml-1 ${
                          isChecked
                            ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-bold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        {opt.count}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

export interface MultiSelectDropdownProps<T = string | number> {
  label: string;
  options: MultiSelectOption<T>[];
  selectedValues: T[];
  onChange: (values: T[]) => void;
  placeholderAll?: string;
  itemTypeLabel?: string;
  searchPlaceholder?: string;
  enableSearch?: boolean;
  dropdownWidthClass?: string;
}

export function MultiSelectDropdown<T extends string | number = string>({
  label,
  options,
  selectedValues,
  onChange,
  placeholderAll = 'Tất cả',
  itemTypeLabel,
  searchPlaceholder,
  enableSearch,
  dropdownWidthClass = 'w-80',
}: MultiSelectDropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const { coords } = usePopoverPosition(triggerRef, isOpen, {
    offset: 6,
    preferredWidth: 320,
  });

  const selectedCount = selectedValues.length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="relative inline-block text-left" ref={triggerRef}>
      {selectedCount === 0 ? (
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition font-medium cursor-pointer shadow-2xs"
          title={`Lọc theo ${label}`}
        >
          <span>
            {label}: <strong>{placeholderAll}</strong>
          </span>
          <ChevronDown className="w-3 h-3 text-slate-400" />
        </button>
      ) : (
        <div className="flex items-center bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl pl-2.5 pr-1.5 py-1 text-xs text-blue-700 dark:text-blue-300 gap-1.5 font-medium shadow-2xs">
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="flex items-center gap-1.5 cursor-pointer hover:text-blue-900 dark:hover:text-blue-100"
            title={`Chỉnh sửa lọc theo ${label}`}
          >
            <span>
              {label}: <strong className="font-bold">Đã chọn {selectedCount}</strong>
            </span>
            <ChevronDown className="w-3 h-3 text-blue-500" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange([]);
            }}
            className="p-1 hover:bg-blue-200/70 dark:hover:bg-blue-900/80 rounded-lg text-blue-500 hover:text-blue-700 dark:hover:text-blue-200 transition cursor-pointer"
            title={`Bỏ chọn tất cả ${label}`}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      <PortalPopover
        isOpen={isOpen}
        coords={coords}
        popoverRef={popoverRef}
        className={`${dropdownWidthClass} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5`}
      >
        <MultiSelectSection
          label={label}
          options={options}
          selectedValues={selectedValues}
          onChange={onChange}
          itemTypeLabel={itemTypeLabel}
          placeholderAll={placeholderAll}
          searchPlaceholder={searchPlaceholder}
          enableSearch={enableSearch}
          maxHeightClass="max-h-56"
        />
        <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span>
            {selectedCount > 0 ? `Đã chọn ${selectedCount}/${options.length}` : placeholderAll}
          </span>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-lg transition cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </PortalPopover>
    </div>
  );
}
