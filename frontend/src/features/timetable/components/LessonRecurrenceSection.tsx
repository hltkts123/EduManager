import React, { useId } from 'react';
import { ChevronDown, Repeat, Sparkles, Trash2 } from 'lucide-react';
import { DatePicker } from '../../../components/DatePicker';
import { formatDate, getWeekdayFromDate } from '../../../utils/dateUtils';
import { Lesson } from '../../../types';

interface LessonRecurrenceSectionProps {
  editingLesson: Lesson | null;
  disabled?: boolean;
  recurrenceType: 'none' | 'daily' | 'weekly' | 'monthly';
  setRecurrenceType: React.Dispatch<React.SetStateAction<'none' | 'daily' | 'weekly' | 'monthly'>> | ((type: 'none' | 'daily' | 'weekly' | 'monthly') => void);
  repeatStartDate: string;
  setRepeatStartDate: (date: string) => void;
  setRepeatStartDateChanged: (changed: boolean) => void;
  repeatInterval: number;
  setRepeatInterval: (interval: number) => void;
  repeatDays: number[];
  setRepeatDays: React.Dispatch<React.SetStateAction<number[]>>;
  endType: 'never' | 'until_date' | 'after_count';
  setEndType: React.Dispatch<React.SetStateAction<'never' | 'until_date' | 'after_count'>> | ((type: 'never' | 'until_date' | 'after_count') => void);
  repeatUntil: string;
  setRepeatUntil: (date: string) => void;
  repeatCount: number;
  setRepeatCount: (count: number) => void;
  previewDates: string[];
  isPreviewLoading: boolean;
  onPreviewRecurrence: () => void;
  formDate: string;
  onUpdateFormDate: (newDate: string) => void;
  setIsFormDirty: (dirty: boolean) => void;
}

const WEEKDAY_ITEMS = [
  { day: 1, label: 'Thứ 2' },
  { day: 2, label: 'Thứ 3' },
  { day: 3, label: 'Thứ 4' },
  { day: 4, label: 'Thứ 5' },
  { day: 5, label: 'Thứ 6' },
  { day: 6, label: 'Thứ 7' },
  { day: 0, label: 'Chủ Nhật' },
];

export const LessonRecurrenceSection: React.FC<LessonRecurrenceSectionProps> = ({
  editingLesson,
  disabled = false,
  recurrenceType,
  setRecurrenceType,
  repeatStartDate,
  setRepeatStartDate,
  setRepeatStartDateChanged,
  repeatInterval,
  setRepeatInterval,
  repeatDays,
  setRepeatDays,
  endType,
  setEndType,
  repeatUntil,
  setRepeatUntil,
  repeatCount,
  setRepeatCount,
  previewDates,
  isPreviewLoading,
  onPreviewRecurrence,
  formDate,
  onUpdateFormDate,
  setIsFormDirty,
}) => {
  const idPrefix = useId();
  if (recurrenceType === 'none') return null;

  return (
    <div className="sm:col-span-2 p-3.5 bg-slate-50 dark:bg-[#1c2944]/60 rounded-2xl border border-blue-200 dark:border-[#38518a] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Repeat className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span className="font-bold text-slate-900 dark:text-[#f4f7ff]">Định kỳ</span>
        </div>

        <select
          id={`${idPrefix}-rec-type`}
          aria-label="Kiểu lặp lại"
          disabled={disabled}
          value={recurrenceType}
          onChange={(e) => {
            setRecurrenceType(e.target.value as 'none' | 'daily' | 'weekly' | 'monthly');
            setIsFormDirty(true);
          }}
          className="px-2.5 py-1 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs font-semibold text-slate-800 dark:text-[#dbe5f5] focus:outline-hidden cursor-pointer disabled:opacity-50"
        >
          {!editingLesson?.series_id && <option value="none">Không lặp lại (Tắt)</option>}
          <option value="daily">Hàng ngày (Daily)</option>
          <option value="weekly">Hàng tuần (Weekly)</option>
          <option value="monthly">Hàng tháng (Monthly)</option>
        </select>
      </div>

      <div className="pt-2 border-t border-slate-200 dark:border-[#30415f] space-y-2.5">
        {/* Start date + repeat interval */}
        <div className="flex flex-wrap items-end gap-4 text-xs">
          <div className="w-[190px] shrink-0 space-y-1">
            <label htmlFor={`${idPrefix}-start-date`} className="text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc] block">
              Ngày bắt đầu *
            </label>
            <DatePicker
              value={repeatStartDate}
              required
              disabled={disabled}
              ariaLabel="Ngày bắt đầu chuỗi lặp"
              onChange={(newDate) => {
                setRepeatStartDate(newDate);
                setRepeatStartDateChanged(true);
                onUpdateFormDate(newDate);
                if (recurrenceType === 'weekly' && newDate) {
                  const nextDay = getWeekdayFromDate(newDate);
                  // Preserve multi-day selection; only replace when user had a single day selected
                  setRepeatDays((prev) => (prev.length <= 1 ? [nextDay] : prev.includes(nextDay) ? prev : [...prev, nextDay]));
                }
                setIsFormDirty(true);
              }}
              className="w-full"
              inputClassName="box-border h-9 p-2 bg-white dark:bg-[#151e34] border border-blue-200 dark:border-[#38518a] rounded-xl focus:outline-hidden text-slate-800 dark:text-[#dbe5f5] font-medium"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2 pb-1">
            <label htmlFor={`${idPrefix}-interval`} className="text-slate-600 dark:text-[#c1d0e8]">
              Lặp lại mỗi:
            </label>
            <input
              id={`${idPrefix}-interval`}
              type="number"
              min={1}
              max={30}
              disabled={disabled}
              value={repeatInterval}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                setRepeatInterval(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1);
                setIsFormDirty(true);
              }}
              className="box-border h-8 w-14 rounded-lg border border-slate-200 bg-white px-1.5 text-center font-bold text-slate-800 dark:border-[#3b4f72] dark:bg-[#151e34] dark:text-[#dbe5f5] disabled:opacity-50"
            />
            <span className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              {recurrenceType === 'daily' ? 'ngày' : recurrenceType === 'weekly' ? 'tuần' : 'tháng'}
            </span>
          </div>
        </div>

        {/* Weekly weekday toggles */}
        {recurrenceType === 'weekly' && (
          <div className="grid w-full grid-cols-7 gap-1.5" role="group" aria-label="Chọn các thứ trong tuần">
            {WEEKDAY_ITEMS.map((item) => {
              const isSelected = repeatDays.includes(item.day);
              return (
                <button
                  type="button"
                  key={item.day}
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setRepeatDays((prev) =>
                      isSelected ? prev.filter((d) => d !== item.day) : [...prev, item.day],
                    );
                    setIsFormDirty(true);
                  }}
                  className={`box-border h-9 w-full whitespace-nowrap rounded-lg px-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200 dark:bg-[#151e34] dark:border-[#3b4f72] dark:text-[#c1d0e8] dark:hover:bg-[#26395d]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Recurrence End Rule: Never / Until Date / After Count */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc]">Kết thúc:</span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#3b4f72] bg-white dark:bg-[#151e34] p-0.5 text-[11px]">
            {[
              { value: 'never', label: 'Không giới hạn' },
              { value: 'until_date', label: 'Đến ngày' },
              { value: 'after_count', label: 'Sau số buổi' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                aria-pressed={endType === opt.value}
                onClick={() => {
                  const nextType = opt.value as 'never' | 'until_date' | 'after_count';
                  setEndType(nextType);
                  if (nextType === 'never') setRepeatUntil('');
                  if (nextType === 'after_count' && (!repeatCount || repeatCount < 1)) setRepeatCount(10);
                  setIsFormDirty(true);
                }}
                className={`px-2 py-1 rounded-md font-semibold transition cursor-pointer disabled:opacity-50 ${
                  endType === opt.value
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {endType === 'until_date' && (
            <div className="flex items-center gap-1">
              <DatePicker
                value={repeatUntil}
                min={repeatStartDate || formDate}
                disabled={disabled}
                onChange={(val) => {
                  setRepeatUntil(val);
                  setEndType(val ? 'until_date' : 'never');
                  setIsFormDirty(true);
                }}
                className="w-auto"
                ariaLabel="Chọn ngày kết thúc chuỗi lặp"
                renderTrigger={({ setRef, onClick, onKeyDown, isOpen, disabled: triggerDisabled, ariaLabel }) => (
                  <button
                    ref={setRef as React.Ref<HTMLButtonElement>}
                    type="button"
                    onClick={onClick}
                    onKeyDown={onKeyDown}
                    disabled={triggerDisabled}
                    aria-label={ariaLabel}
                    aria-haspopup="dialog"
                    aria-expanded={isOpen}
                    className={`flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                      repeatUntil
                        ? 'bg-slate-100 text-slate-700 dark:bg-[#151e34] dark:text-[#dbe5f5] border border-slate-200 dark:border-[#3b4f72]'
                        : 'text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/30'
                    }`}
                  >
                    {repeatUntil ? `Cho đến ${formatDate(repeatUntil)}` : 'Chọn ngày kết thúc'}
                    {repeatUntil && <ChevronDown className="h-3 w-3" />}
                  </button>
                )}
              />
              {repeatUntil && !disabled && (
                <button
                  type="button"
                  onClick={() => {
                    setRepeatUntil('');
                    setEndType('never');
                    setIsFormDirty(true);
                  }}
                  aria-label="Bỏ ngày kết thúc chuỗi lặp"
                  title="Bỏ ngày kết thúc"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {endType === 'after_count' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                id={`${idPrefix}-end-count`}
                type="number"
                min={1}
                max={200}
                disabled={disabled}
                aria-label="Số buổi lặp"
                value={repeatCount}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setRepeatCount(Number.isFinite(val) && val >= 1 ? val : 1);
                  setIsFormDirty(true);
                }}
                className="h-7 w-16 rounded-lg border border-slate-200 dark:border-[#3b4f72] bg-white dark:bg-[#151e34] px-2 text-center font-bold text-slate-800 dark:text-[#dbe5f5]"
              />
              <span className="text-[11px] font-semibold text-slate-600 dark:text-[#c1d0e8]">buổi</span>
            </div>
          )}

          {endType === 'never' && (
            <span className="text-[10px] text-slate-400 dark:text-[#8ea1c2]">
              Hệ thống chuẩn bị trước 1 năm lịch học
            </span>
          )}
        </div>

        {/* Live Preview Button and Output */}
        <div className="pt-2 border-t border-slate-200 dark:border-[#30415f] space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={onPreviewRecurrence}
              disabled={isPreviewLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 dark:bg-[#1d3263]/70 dark:hover:bg-[#284584]/80 text-blue-700 dark:text-[#a9bcff] border border-blue-200 dark:border-[#38518a] rounded-xl font-bold transition text-xs cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-[#8fa9ff]" aria-hidden="true" />
              <span>
                {isPreviewLoading
                  ? 'Đang tính toán...'
                  : previewDates.length > 0
                    ? 'Ẩn lịch lặp'
                    : 'Xem trước lịch lặp'}
              </span>
            </button>

            {previewDates.length > 0 && (
              <span className="text-xs font-bold text-blue-600 dark:text-[#8fa9ff]">
                Đã tạo xem trước {previewDates.length} buổi học trong chuỗi.
              </span>
            )}
          </div>

          {previewDates.length > 0 && (
            <div className="grid w-full grid-cols-1 gap-1.5 overflow-y-auto max-h-24 p-2 bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] sm:grid-cols-2">
              {previewDates.map((pDate, idx) => (
                <span
                  key={idx}
                  className="min-w-0 w-full truncate rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-mono text-blue-700 dark:border-[#38518a] dark:bg-[#1d3263]/50 dark:text-[#a9bcff]"
                >
                  #{idx + 1}: {pDate}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
