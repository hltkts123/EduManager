import { useState, useRef, useEffect, useCallback } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, X, Check } from 'lucide-react';
import { PortalPopover } from './PortalPopover';
import { usePopoverPosition } from './usePopoverPosition';

export type SortDirection = 'asc' | 'desc';

export interface SortOption<T extends string> {
  key: T;
  label: string;
  ascShort?: string;
  descShort?: string;
  ascLabel?: string;
  descLabel?: string;
}

export interface SortDropdownProps<T extends string> {
  sortField: T | null;
  sortDirection: SortDirection;
  onSortChange: (field: T | null, direction: SortDirection) => void;
  options: SortOption<T>[];
  title?: string;
  dropdownWidthClass?: string;
  menuStyle?: boolean;
  inline?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export function SortDropdown<T extends string>({
  sortField,
  sortDirection,
  onSortChange,
  options,
  title = 'Sắp xếp dữ liệu',
  dropdownWidthClass = 'w-72',
  menuStyle = false,
  inline = false,
  open,
  onOpenChange,
  hideTrigger = false,
}: SortDropdownProps<T>) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = open ?? internalIsOpen;
  const [isPopoverMounted, setIsPopoverMounted] = useState(isOpen);
  const [isPopoverVisible, setIsPopoverVisible] = useState(isOpen);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frameId: number | undefined;
    let timeoutId: number | undefined;

    if (isOpen) {
      setIsPopoverMounted(true);
      frameId = window.requestAnimationFrame(() => setIsPopoverVisible(true));
    } else {
      setIsPopoverVisible(false);
      timeoutId = window.setTimeout(() => setIsPopoverMounted(false), 180);
    }

    return () => {
      if (frameId !== undefined) window.cancelAnimationFrame(frameId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [isOpen]);

  const setOpen = useCallback((nextOpen: boolean) => {
    if (open === undefined) setInternalIsOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }, [onOpenChange, open]);

  const { coords } = usePopoverPosition(triggerRef, isOpen, {
    offset: 6,
    preferredWidth: 290,
  });

  const activeOption = options.find((opt) => opt.key === sortField);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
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
  }, [isOpen, setOpen]);

  const ascShort = activeOption?.ascShort || 'A → Z';
  const descShort = activeOption?.descShort || 'Z → A';
  const ascLabel = activeOption?.ascLabel || 'Tăng dần';
  const descLabel = activeOption?.descLabel || 'Giảm dần';

  return (
    <div className={menuStyle ? 'relative block w-full text-left' : 'relative inline-block text-left'} ref={triggerRef}>
      {!hideTrigger && (!sortField || !activeOption ? (
        <button
          type="button"
          onClick={() => setOpen(!isOpen)}
          className={menuStyle
            ? 'group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:text-[#c0cbe0] dark:hover:border-[#66779b] dark:hover:bg-[#2a3550]'
            : 'flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 dark:border-[#405070] dark:bg-[#202a3d]/80 dark:text-[#c0cbe0] dark:hover:bg-[#34415e]'}
          title="Mở tùy chọn sắp xếp"
        >
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className={menuStyle ? 'flex-1' : undefined}>Sắp xếp</span>
        </button>
      ) : (
        <div
          className={menuStyle
            ? 'group flex w-full items-center gap-1.5 rounded-lg border border-transparent px-2 py-1.5 text-xs font-medium text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 dark:text-indigo-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40'
            : 'flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-1 pl-2.5 pr-1.5 text-xs font-medium text-blue-700 shadow-2xs dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300'}
        >
          <button
            type="button"
            onClick={() => setOpen(!isOpen)}
            className={menuStyle
              ? 'flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:text-blue-900 dark:hover:text-indigo-100'
              : 'flex cursor-pointer items-center gap-1.5 hover:text-blue-900 dark:hover:text-indigo-100'}
            title="Đổi tiêu chí sắp xếp"
          >
            {sortDirection === 'asc' ? (
              <ArrowUp className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-indigo-300" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-indigo-300" />
            )}
            <span className={menuStyle ? 'min-w-0 truncate' : undefined}>
              {activeOption.label}:{' '}
              <strong className="font-bold">
                {sortDirection === 'asc' ? ascShort : descShort}
              </strong>
            </span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSortChange(null, 'asc');
            }}
            className="p-1 hover:bg-blue-200/70 dark:hover:bg-indigo-900/80 rounded-lg text-blue-500 hover:text-blue-700 dark:hover:text-indigo-200 transition cursor-pointer"
            title="Hủy sắp xếp (về mặc định)"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}

      <PortalPopover
        isOpen={isPopoverMounted}
        coords={coords}
        popoverRef={popoverRef}
        inline={inline}
        className={`${inline ? 'mt-1 w-full max-w-full rounded-xl' : `${dropdownWidthClass} rounded-2xl`} bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] p-3.5 space-y-3 transition-all duration-200 ease-out ${
          isPopoverVisible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0 pointer-events-none'
        }`}
      >
        {/* Sort Field Selection */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0]">
              Sắp xếp theo
            </label>
            {sortField && (
              <button
                type="button"
                onClick={() => onSortChange(null, 'asc')}
                className="text-[11px] font-semibold text-slate-400 transition hover:text-rose-500"
              >
                Đặt lại
              </button>
            )}
          </div>
          <select
            value={sortField || ''}
            aria-label={title}
            onChange={(e) => {
              const val = e.target.value as T;
              if (!val) {
                onSortChange(null, 'asc');
              } else {
                onSortChange(val, sortDirection);
              }
            }}
            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl text-slate-800 dark:text-[#d8e0ef] font-medium focus:ring-2 focus:ring-blue-500 focus:outline-hidden cursor-pointer"
          >
            <option value="">-- Mặc định (Không sắp xếp) --</option>
            {options.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {sortField && (
          <div className="space-y-1.5 pt-1">
            <label className="text-[11px] font-semibold text-slate-500 dark:text-[#aab8d0] uppercase tracking-wider block">
              Thứ tự sắp xếp
            </label>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-[#202a3d]/80 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => onSortChange(sortField, 'asc')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1 ${
                  sortDirection === 'asc'
                    ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900'
                }`}
              >
                {sortDirection === 'asc' && <Check className="w-3 h-3" />}
                <span>{ascShort}</span>
              </button>
              <button
                type="button"
                onClick={() => onSortChange(sortField, 'desc')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1 ${
                  sortDirection === 'desc'
                    ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900'
                }`}
              >
                {sortDirection === 'desc' && <Check className="w-3 h-3" />}
                <span>{descShort}</span>
              </button>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-[#8190ad] italic pt-0.5">
              {sortDirection === 'asc' ? ascLabel : descLabel}
            </p>
          </div>
        )}
      </PortalPopover>
    </div>
  );
}
