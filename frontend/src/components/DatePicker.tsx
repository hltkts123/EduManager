import React, { useState, useEffect, useRef, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X, AlertCircle } from 'lucide-react';
import { formatDate, formatWeekdayShort, getDaysInMonth, validateDMYString } from '../utils/dateUtils';

export interface DatePickerProps {
  value?: string | null; // ISO string YYYY-MM-DD or empty
  onChange: (isoDate: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  className?: string;
  inputClassName?: string;
  min?: string; // ISO YYYY-MM-DD
  max?: string; // ISO YYYY-MM-DD
  error?: string;
  showErrorText?: boolean;
  ariaLabel?: string;
  autoFocus?: boolean;
  dataTestId?: string;
  showWeekday?: boolean;
  inputVariant?: 'default' | 'time' | 'form';
  /** Optional custom button used to open the calendar instead of the text input. */
  renderTrigger?: (props: {
    setRef: React.RefCallback<HTMLElement>;
    onClick: () => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    isOpen: boolean;
    disabled: boolean;
    ariaLabel: string;
  }) => React.ReactNode;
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

const WEEKDAY_NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Global DatePicker component enforcing dd/mm/yyyy display and input
 * while communicating with forms/APIs using standard ISO YYYY-MM-DD.
 */
export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  placeholder = 'dd/mm/yyyy',
  disabled = false,
  required = false,
  id,
  name,
  className = '',
  inputClassName = '',
  min,
  max,
  error: externalError,
  showErrorText = true,
  ariaLabel,
  autoFocus = false,
  dataTestId,
  showWeekday = false,
  inputVariant = 'default',
  renderTrigger,
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const setTriggerRef = useCallback((node: HTMLElement | null) => {
    triggerRef.current = node;
  }, []);

  const formatInputValue = useCallback((isoDate?: string | null) => {
    const formatted = isoDate ? formatDate(isoDate) : '';
    return showWeekday && formatted ? `${formatWeekdayShort(isoDate)}, ${formatted}` : formatted;
  }, [showWeekday]);
  const stripWeekdayPrefix = (text: string) => showWeekday
    ? text.replace(/^(?:Chủ Nhật|Thứ\s+[2-7])\s*,\s*/i, '').trim()
    : text.trim();

  // Parse initial ISO value to dd/mm/yyyy text
  const [inputText, setInputText] = useState<string>(() => formatInputValue(value));
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [internalError, setInternalError] = useState<string | null>(null);

  // Calendar view month & year (1-indexed month: 1 - 12)
  const today = new Date();
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();
  const todayISO = `${todayYear}-${String(todayMonth).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}`;

  const [viewYear, setViewYear] = useState<number>(() => {
    if (value && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return parseInt(value.slice(0, 4), 10);
    }
    return todayYear;
  });

  const [viewMonth, setViewMonth] = useState<number>(() => {
    if (value && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return parseInt(value.slice(5, 7), 10);
    }
    return todayMonth;
  });

  // Keep inputText in sync with external value prop
  useEffect(() => {
    if (value) {
      const formatted = formatInputValue(value);
      setInputText(formatted);
      setInternalError(null);
      const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        setViewYear(parseInt(match[1], 10));
        setViewMonth(parseInt(match[2], 10));
      }
    } else {
      setInputText('');
      setInternalError(null);
    }
  }, [value, formatInputValue]);

  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  }>({ left: 0 });

  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const popoverWidth = 300;
    const popoverHeight = 340;
    const gap = 6;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let left = rect.left;
    if (left + popoverWidth > viewportWidth - 12) {
      left = Math.max(12, rect.right - popoverWidth);
    }
    if (left < 12) {
      left = 12;
    }

    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;

    let top: number | undefined;
    let bottom: number | undefined;

    if (spaceBelow < popoverHeight + gap && spaceAbove >= popoverHeight + gap) {
      bottom = viewportHeight - rect.top + gap;
    } else {
      top = rect.bottom + gap;
    }

    setPopoverPos({ top, bottom, left });
  };

  // Dynamic positioning and outside click handling
  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen]);

  // Handle typing inside input
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setInputText(raw);

    if (!raw.trim()) {
      setInternalError(null);
      onChange('');
      return;
    }

    // Check if user has entered a full dd/mm/yyyy pattern
    const trimmed = stripWeekdayPrefix(raw);
    if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(trimmed)) {
      const val = validateDMYString(trimmed);
      if (val.isValid) {
        // Check min/max bounds if provided
        if (min && val.iso < min) {
          setInternalError(`Ngày không được trước ${formatDate(min)}`);
          return;
        }
        if (max && val.iso > max) {
          setInternalError(`Ngày không được sau ${formatDate(max)}`);
          return;
        }
        setInternalError(null);
        onChange(val.iso);
        const match = val.iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          setViewYear(parseInt(match[1], 10));
          setViewMonth(parseInt(match[2], 10));
        }
      } else {
        setInternalError(val.error || 'Ngày không hợp lệ');
      }
    } else {
      // Clear error while typing until blur or 10 chars
      if (trimmed.length < 10) {
        setInternalError(null);
      } else {
        setInternalError('Định dạng ngày phải là dd/mm/yyyy');
      }
    }
  };

  // Validate on blur
  const handleInputBlur = () => {
    const trimmed = stripWeekdayPrefix(inputText);
    if (!trimmed) {
      if (required) {
        setInternalError('Vui lòng nhập ngày');
      } else {
        setInternalError(null);
      }
      return;
    }

    const val = validateDMYString(trimmed);
    if (!val.isValid) {
      setInternalError(val.error || 'Ngày không hợp lệ (dd/mm/yyyy)');
    } else {
      if (min && val.iso < min) {
        setInternalError(`Ngày không được trước ${formatDate(min)}`);
        return;
      }
      if (max && val.iso > max) {
        setInternalError(`Ngày không được sau ${formatDate(max)}`);
        return;
      }
      setInternalError(null);
      setInputText(formatInputValue(val.iso));
      onChange(val.iso);
    }
  };

  // Keyboard navigation on input
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
      }
    } else if (e.key === 'Enter') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      handleInputBlur();
    } else if (e.key === 'Tab') {
      if (isOpen) {
        setIsOpen(false);
      }
    } else if (e.key === 'ArrowDown') {
      if (!isOpen && !disabled) {
        e.preventDefault();
        updatePosition();
        setIsOpen(true);
      }
    }
  };

  // Calendar month navigation
  const prevMonth = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  // Calendar day selection
  const handleSelectDay = (year: number, month: number, day: number) => {
    const dayStr = String(day).padStart(2, '0');
    const monthStr = String(month).padStart(2, '0');
    const iso = `${year}-${monthStr}-${dayStr}`;

    if (min && iso < min) return;
    if (max && iso > max) return;

    setInputText(formatInputValue(iso));
    setInternalError(null);
    onChange(iso);
    setIsOpen(false);
    (renderTrigger ? triggerRef.current : inputRef.current)?.focus();
  };

  const handleSelectToday = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    handleSelectDay(todayYear, todayMonth, todayDay);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setInputText('');
    setInternalError(null);
    onChange('');
    setIsOpen(false);
    (renderTrigger ? triggerRef.current : inputRef.current)?.focus();
  };

  const openCalendar = () => {
    if (!disabled) {
      if (!isOpen) updatePosition();
      setIsOpen((current) => !current);
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openCalendar();
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
    } else if (event.key === 'ArrowDown' && !isOpen) {
      event.preventDefault();
      openCalendar();
    }
  };

  // Generate calendar grid days
  // First day of month: weekday 0..6 where 0 = Monday, 6 = Sunday
  const firstDayOfMonth = new Date(viewYear, viewMonth - 1, 1);
  const startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7; // Monday = 0
  const daysInCurrentMonth = getDaysInMonth(viewYear, viewMonth);

  const prevMonthNum = viewMonth === 1 ? 12 : viewMonth - 1;
  const prevMonthYear = viewMonth === 1 ? viewYear - 1 : viewYear;
  const daysInPrevMonth = getDaysInMonth(prevMonthYear, prevMonthNum);

  const nextMonthNum = viewMonth === 12 ? 1 : viewMonth + 1;
  const nextMonthYear = viewMonth === 12 ? viewYear + 1 : viewYear;

  interface CalendarDay {
    day: number;
    month: number;
    year: number;
    isCurrentMonth: boolean;
    iso: string;
    isSelected: boolean;
    isToday: boolean;
    isDisabled: boolean;
  }

  const calendarDays: CalendarDay[] = [];

  // 1. Leading days from previous month
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const iso = `${prevMonthYear}-${String(prevMonthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      month: prevMonthNum,
      year: prevMonthYear,
      isCurrentMonth: false,
      iso,
      isSelected: value === iso,
      isToday: todayISO === iso,
      isDisabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  // 2. Days of current month
  for (let d = 1; d <= daysInCurrentMonth; d++) {
    const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      month: viewMonth,
      year: viewYear,
      isCurrentMonth: true,
      iso,
      isSelected: value === iso,
      isToday: todayISO === iso,
      isDisabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  // 3. Trailing days from next month to fill grid (total 35 or 42)
  const remainingCells = (7 - (calendarDays.length % 7)) % 7;
  for (let d = 1; d <= remainingCells; d++) {
    const iso = `${nextMonthYear}-${String(nextMonthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      month: nextMonthNum,
      year: nextMonthYear,
      isCurrentMonth: false,
      iso,
      isSelected: value === iso,
      isToday: todayISO === iso,
      isDisabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  // Active error (external or internal)
  const activeError = externalError || internalError;

  // Year select options (-10 to +10 years from viewYear)
  const yearOptions: number[] = [];
  for (let y = todayYear - 15; y <= todayYear + 15; y++) {
    yearOptions.push(y);
  }

  return (
    <div ref={containerRef} className={`relative inline-block w-full text-slate-800 dark:text-slate-200 ${className}`}>
      <div className="relative flex items-center">
        {renderTrigger ? (
          renderTrigger({
            setRef: setTriggerRef,
            onClick: openCalendar,
            onKeyDown: handleTriggerKeyDown,
            isOpen,
            disabled,
            ariaLabel: ariaLabel || 'Mở lịch chọn ngày',
          })
        ) : (
          <>
            <input
              ref={inputRef}
              id={inputId}
              name={name}
              data-testid={dataTestId}
              type="text"
              inputMode="numeric"
              value={inputText}
              onChange={handleInputChange}
              onBlur={handleInputBlur}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={disabled}
              required={required}
              autoFocus={autoFocus}
              aria-label={ariaLabel || 'Chọn ngày (dd/mm/yyyy)'}
              aria-invalid={!!activeError}
              className={`${inputVariant === 'time'
                ? 'box-border h-10 w-full pr-10 pl-2.5 py-2 text-sm leading-5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono'
                : inputVariant === 'form'
                ? 'box-border h-10 w-full pr-10 pl-2.5 py-2 text-sm leading-5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium'
                : 'w-full pr-10 pl-3 py-2 text-sm bg-white dark:bg-slate-900 border rounded-xl'
              } transition shadow-2xs focus:outline-hidden focus:ring-2 ${
                activeError
                  ? 'border-rose-500 focus:ring-rose-200 dark:focus:ring-rose-900'
                  : inputVariant === 'time' || inputVariant === 'form'
                  ? 'focus:border-blue-500 focus:ring-blue-100 dark:focus:ring-blue-900/40'
                  : 'border-slate-300 dark:border-slate-700 focus:border-blue-500 focus:ring-blue-100 dark:focus:ring-blue-900/40'
              } ${disabled ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed' : ''} ${inputClassName}`}
            />

            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              onClick={openCalendar}
              onKeyDown={handleTriggerKeyDown}
              aria-label="Mở lịch chọn ngày"
              className="absolute right-2 p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CalendarIcon className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {showErrorText && activeError && (
        <div className="flex items-center gap-1 text-[11px] text-rose-500 mt-1 font-medium animate-in fade-in duration-100">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}

      {/* Calendar Popover (Rendered to body via createPortal to prevent overflow clipping in modals) */}
      {isOpen && !disabled && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-modal="true"
          aria-label="Lịch chọn ngày"
          style={{
            position: 'fixed',
            left: `${popoverPos.left}px`,
            top: popoverPos.top !== undefined ? `${popoverPos.top}px` : undefined,
            bottom: popoverPos.bottom !== undefined ? `${popoverPos.bottom}px` : undefined,
            zIndex: 9999,
          }}
          className="min-w-[280px] sm:min-w-[300px] p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-100"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Calendar Header */}
          <div className="flex items-center justify-between gap-1 mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Tháng trước"
              className="p-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1 text-xs font-bold">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(parseInt(e.target.value, 10))}
                className="bg-transparent py-0.5 px-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer focus:outline-hidden"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={idx + 1} value={idx + 1} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={viewYear}
                onChange={(e) => setViewYear(parseInt(e.target.value, 10))}
                className="bg-transparent py-0.5 px-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer focus:outline-hidden"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={nextMonth}
              aria-label="Tháng sau"
              className="p-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Labels (T2 -> CN) */}
          <div className="grid grid-cols-7 gap-1 text-center mb-1">
            {WEEKDAY_NAMES.map((wk, idx) => (
              <span
                key={wk}
                className={`text-[11px] font-bold py-1 ${
                  idx >= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {wk}
              </span>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {calendarDays.map((cd, idx) => {
              const isWeekend = (idx % 7) >= 5;
              return (
                <button
                  key={`${cd.iso}-${idx}`}
                  type="button"
                  disabled={cd.isDisabled}
                  onClick={() => handleSelectDay(cd.year, cd.month, cd.day)}
                  className={`h-8 w-8 mx-auto flex items-center justify-center rounded-xl text-xs font-semibold transition cursor-pointer ${
                    cd.isSelected
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : cd.isToday
                      ? 'border border-blue-500 text-blue-600 dark:text-blue-400 font-bold bg-blue-50/50 dark:bg-blue-950/30'
                      : !cd.isCurrentMonth
                      ? 'text-slate-300 dark:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      : isWeekend
                      ? 'text-amber-700 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  } ${cd.isDisabled ? 'opacity-30 cursor-not-allowed hover:bg-transparent' : ''}`}
                >
                  {cd.day}
                </button>
              );
            })}
          </div>

          {/* Footer Actions (Today, Clear) */}
          <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={handleSelectToday}
              className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer px-1 py-0.5 rounded"
            >
              Hôm nay
            </button>

            {!required && value && (
              <button
                type="button"
                onClick={handleClear}
                className="text-slate-400 hover:text-rose-500 transition cursor-pointer flex items-center gap-0.5 px-1 py-0.5 rounded"
              >
                <X className="w-3 h-3" />
                <span>Xóa</span>
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
