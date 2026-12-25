import React, { useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { createPortal } from 'react-dom';

interface MonthPickerProps {
  value: string;
  onChange: (period: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  maxPeriod?: string;
}

const MONTH_NAMES = [
  'Tháng 1',
  'Tháng 2',
  'Tháng 3',
  'Tháng 4',
  'Tháng 5',
  'Tháng 6',
  'Tháng 7',
  'Tháng 8',
  'Tháng 9',
  'Tháng 10',
  'Tháng 11',
  'Tháng 12',
];

const parsePeriod = (period: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
};

export const MonthPicker: React.FC<MonthPickerProps> = ({
  value,
  onChange,
  disabled = false,
  ariaLabel = 'Chọn kỳ học',
  maxPeriod,
}) => {
  const today = new Date();
  const currentPeriod = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const selected = parsePeriod(value) || parsePeriod(currentPeriod)!;
  const maximum = maxPeriod ? parsePeriod(maxPeriod) : null;
  const [isOpen, setIsOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selected.year);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    const nextSelected = parsePeriod(value);
    if (nextSelected) setViewYear(nextSelected.year);
  }, [value]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = 292;
      const height = 270;
      const gap = 6;
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      const top = rect.bottom + height + gap <= window.innerHeight
        ? rect.bottom + gap
        : Math.max(12, rect.top - height - gap);
      setPopoverPosition({ top, left });
    };

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    updatePosition();
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  const selectMonth = (month: number) => {
    if (maximum && (viewYear > maximum.year || (viewYear === maximum.year && month > maximum.month))) return;
    onChange(`${viewYear}-${String(month).padStart(2, '0')}`);
    setIsOpen(false);
  };

  const selectCurrentMonth = () => {
    const now = new Date();
    onChange(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    setViewYear(now.getFullYear());
    setIsOpen(false);
  };

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => !disabled && setIsOpen((open) => !open)}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        className="flex h-10 w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none transition hover:border-slate-300 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#405070] dark:bg-[#202a3d] dark:text-indigo-50 dark:hover:border-[#66779b] dark:focus:ring-indigo-900"
      >
        <span>Tháng {selected.month}/{selected.year}</span>
        <CalendarIcon className="h-4 w-4 text-slate-500 dark:text-[#aab8d0]" />
      </button>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Lịch chọn kỳ học"
          className="fixed z-[9999] w-[292px] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-[#405070] dark:bg-[#141a28]"
          style={{ top: popoverPosition.top, left: popoverPosition.left }}
        >
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-[#34415e]">
            <button
              type="button"
              onClick={() => setViewYear((year) => year - 1)}
              aria-label="Năm trước"
              className="rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-100 dark:text-[#c0cbe0] dark:hover:bg-[#2a3550]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-slate-900 dark:text-indigo-50">Năm {viewYear}</span>
            <button
              type="button"
              onClick={() => setViewYear((year) => year + 1)}
              aria-label="Năm sau"
              className="rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-100 dark:text-[#c0cbe0] dark:hover:bg-[#2a3550]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_NAMES.map((monthName, index) => {
              const month = index + 1;
              const isSelected = selected.year === viewYear && selected.month === month;
              const isDisabled = Boolean(maximum && (viewYear > maximum.year || (viewYear === maximum.year && month > maximum.month)));
              return (
                <button
                  key={monthName}
                  type="button"
                  onClick={() => selectMonth(month)}
                  disabled={isDisabled}
                  className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${isDisabled
                    ? 'cursor-not-allowed text-slate-300 dark:text-[#5e6d8b]'
                    : isSelected
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700 dark:text-[#c0cbe0] dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300'
                  }`}
                >
                  {monthName}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-[#34415e]">
            <button type="button" onClick={selectCurrentMonth} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 dark:text-indigo-300 dark:hover:bg-indigo-950/50">
              Tháng này
            </button>
            <button type="button" onClick={() => setIsOpen(false)} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-[#aab8d0] dark:hover:bg-[#2a3550]">
              Đóng
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
