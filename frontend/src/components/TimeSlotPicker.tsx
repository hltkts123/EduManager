import React, { useMemo } from 'react';
import { Clock } from 'lucide-react';
import {
  generateStartTimeOptions,
  generateEndTimeOptions,
  computeAdjustedEndTime,
  timeToMinutes,
} from '../utils/timeSlots';

export interface TimeSlotPickerProps {
  startTime: string; // 'HH:mm'
  endTime: string;   // 'HH:mm'
  onChangeStartTime: (newStart: string) => void;
  onChangeEndTime: (newEnd: string) => void;
  startLabel?: string;
  endLabel?: string;
  disabled?: boolean;
  error?: string;
  className?: string;
  inline?: boolean;
}

export const TimeSlotPicker: React.FC<TimeSlotPickerProps> = ({
  startTime,
  endTime,
  onChangeStartTime,
  onChangeEndTime,
  startLabel = 'Bắt đầu *',
  endLabel = 'Kết thúc *',
  disabled = false,
  error,
  className = '',
  inline = false,
}) => {
  const cleanStart = (startTime || '').slice(0, 5);
  const cleanEnd = (endTime || '').slice(0, 5);

  const startOptions = useMemo(() => {
    return generateStartTimeOptions(cleanStart);
  }, [cleanStart]);

  const endOptions = useMemo(() => {
    return generateEndTimeOptions(cleanStart, cleanEnd);
  }, [cleanStart, cleanEnd]);

  const handleStartChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStart = e.target.value;
    onChangeStartTime(newStart);

    // Compute previous duration if available
    const startMin = timeToMinutes(cleanStart);
    const endMin = timeToMinutes(cleanEnd);
    const prevDuration = endMin > startMin ? endMin - startMin : 90;

    // Check if cleanEnd is still valid (> newStart)
    const newStartMin = timeToMinutes(newStart);
    if (!cleanEnd || timeToMinutes(cleanEnd) <= newStartMin) {
      const adjustedEnd = computeAdjustedEndTime(newStart, cleanEnd, prevDuration);
      onChangeEndTime(adjustedEnd);
    }
  };

  const handleEndChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChangeEndTime(e.target.value);
  };

  const isInvalid = cleanStart && cleanEnd && timeToMinutes(cleanEnd) <= timeToMinutes(cleanStart);

  return (
    <div className={`${inline ? 'contents' : 'space-y-1.5'} ${className}`}>
      <div className={inline ? 'contents' : 'grid grid-cols-2 gap-2'}>
        {/* Start Time Select */}
        <div className="space-y-1">
          <label className="flex h-4 items-center gap-1 text-xs font-semibold leading-4 text-slate-700 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{startLabel}</span>
          </label>
          <select
            value={cleanStart}
            onChange={handleStartChange}
            disabled={disabled}
            className="box-border h-10 w-full px-2.5 py-2 text-sm leading-5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {!cleanStart && <option value="">-- Chọn giờ bắt đầu --</option>}
            {startOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* End Time Select */}
        <div className="space-y-1">
          <label className="flex h-4 items-center gap-1 text-xs font-semibold leading-4 text-slate-700 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{endLabel}</span>
          </label>
          <select
            value={cleanEnd}
            onChange={handleEndChange}
            disabled={disabled || !cleanStart}
            className={`box-border h-10 w-full px-2.5 py-2 text-sm leading-5 bg-slate-50 dark:bg-slate-800 border rounded-xl font-mono text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isInvalid
                ? 'border-rose-500 dark:border-rose-500'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            {!cleanEnd && <option value="">-- Chọn giờ kết thúc --</option>}
            {endOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(error || isInvalid) && (
        <p className={`${inline ? 'col-span-2' : ''} text-[11px] text-rose-500 font-medium`}>
          {error || 'Giờ kết thúc phải sau giờ bắt đầu.'}
        </p>
      )}
    </div>
  );
};
