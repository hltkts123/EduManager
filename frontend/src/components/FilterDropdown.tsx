import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Filter, X } from 'lucide-react';
import { PortalPopover } from './PortalPopover';
import { usePopoverPosition } from './usePopoverPosition';

export interface FilterDropdownProps {
  activeCount: number;
  onClearAll: () => void;
  title?: string;
  children: React.ReactNode;
  widthClass?: string;
  menuStyle?: boolean;
  inline?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export const FilterDropdown: React.FC<FilterDropdownProps> = ({
  activeCount,
  onClearAll,
  title = 'Bộ lọc dữ liệu',
  children,
  widthClass = 'w-80 sm:w-96',
  menuStyle = false,
  inline = false,
  open,
  onOpenChange,
  hideTrigger = false,
}) => {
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
    preferredWidth: 380,
  });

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

  const panelContent = (
    <>
      {/* Scrollable Filters Body */}
      <div className="space-y-3.5 overflow-y-auto max-h-[60vh] pr-1 [scrollbar-gutter:stable]">
        {children}
      </div>

      {/* Footer */}
      <div className="pt-2 border-t border-slate-100 dark:border-[#34415e] flex items-center justify-between text-xs shrink-0">
        <span className="text-slate-400 text-[11px]">
          {activeCount > 0 ? `${activeCount} bộ lọc đang kích hoạt` : 'Chưa áp dụng bộ lọc nào'}
        </span>
        <div className="flex items-center gap-2">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => onClearAll()}
              className="text-[11px] font-semibold text-rose-500 transition hover:text-rose-600 hover:underline"
            >
              Xóa tất cả
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-slate-100 px-3 py-1 font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-[#202a3d] dark:text-[#d8e0ef] dark:hover:bg-[#34415e]"
          >
            Đóng
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className={menuStyle ? 'relative block w-full text-left' : 'relative inline-block text-left'} ref={triggerRef}>
      {!hideTrigger && (activeCount === 0 ? (
        <button
          type="button"
          onClick={() => setOpen(!isOpen)}
          className={menuStyle
            ? 'group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:text-[#c0cbe0] dark:hover:border-[#66779b] dark:hover:bg-[#2a3550]'
            : 'flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 dark:border-[#405070] dark:bg-[#202a3d]/80 dark:text-[#c0cbe0] dark:hover:bg-[#34415e]'}
          title="Mở bộ lọc dữ liệu"
        >
          <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className={menuStyle ? 'flex-1' : undefined}>Bộ lọc</span>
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
            title="Xem và chỉnh sửa bộ lọc"
          >
            <Filter className="h-3.5 w-3.5 shrink-0 fill-blue-600/20 text-blue-600 dark:text-indigo-300" />
            <span className={menuStyle ? 'min-w-0 truncate' : undefined}>
              Bộ lọc: <strong className="font-bold">{activeCount} đang áp dụng</strong>
            </span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClearAll();
            }}
            className="p-1 hover:bg-blue-200/70 dark:hover:bg-indigo-900/80 rounded-lg text-blue-500 hover:text-blue-700 dark:hover:text-indigo-200 transition cursor-pointer"
            title="Xóa tất cả bộ lọc"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}

      {inline ? (
        isPopoverMounted && (
          <div
            ref={popoverRef}
            aria-label={title}
            className={`mt-1 w-full max-w-full rounded-xl border border-slate-200 bg-white p-3 shadow-xl transition-all duration-200 ease-out dark:border-[#405070] dark:bg-[#141a28] ${
              isPopoverVisible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0 pointer-events-none'
            }`}
          >
            {panelContent}
          </div>
        )
      ) : (
        <PortalPopover
          isOpen={isPopoverMounted}
          coords={coords}
          popoverRef={popoverRef}
          className={`${widthClass} bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 space-y-3 transition-all duration-200 ease-out ${
            isPopoverVisible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0 pointer-events-none'
          }`}
        >
          {panelContent}
        </PortalPopover>
      )}
    </div>
  );
};
