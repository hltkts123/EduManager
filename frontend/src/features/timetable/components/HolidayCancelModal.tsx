import React, { useEffect, useMemo, useState } from 'react';
import { CalendarOff, ShieldAlert, X } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { DatePicker } from '../../../components/DatePicker';
import { Lesson } from '../../../types';
import { formatDate, toLocalDateString } from '../../../utils/formatters';

interface HolidayCancelModalProps {
  isOpen: boolean;
  defaultDate: Date;
  lessons: Lesson[];
  submitting: boolean;
  onClose: () => void;
  onConfirm: (date: string, reason: string) => void | Promise<void>;
}

export const HolidayCancelModal: React.FC<HolidayCancelModalProps> = ({
  isOpen,
  defaultDate,
  lessons,
  submitting,
  onClose,
  onConfirm,
}) => {
  const [targetDate, setTargetDate] = useState(() => toLocalDateString(defaultDate));
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTargetDate(toLocalDateString(defaultDate));
      setReason('');
    }
  }, [isOpen, defaultDate]);

  const stats = useMemo(() => {
    const dayLessons = lessons.filter((l) => l.date === targetDate && !l.deleted_at);
    const protectedLessons = dayLessons.filter(
      (l) => l.status === 'completed' || l.attendance_recorded || (l.attendance_count ?? 0) > 0,
    );
    const eligible = dayLessons.filter(
      (l) => l.status === 'scheduled' && !protectedLessons.some((p) => p.id === l.id),
    );
    return {
      total: dayLessons.length,
      eligibleCount: eligible.length,
      protectedCount: protectedLessons.length,
    };
  }, [lessons, targetDate]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !submitting && onClose()}
      disableClose={submitting}
      ariaLabel="Nghỉ lễ / Hủy lịch học cả ngày"
      panelClassName="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#34415e] dark:bg-[#151e34]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onConfirm(targetDate, reason);
        }}
        className="space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-[#30415f]">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <CalendarOff className="h-5 w-5" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Nghỉ lễ / Hủy lịch học cả ngày
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1c2944]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label className="mb-1.5 block font-bold text-slate-700 dark:text-slate-200">
            Ngày nghỉ lễ
          </label>
          <DatePicker
            value={targetDate}
            onChange={(val) => val && setTargetDate(val)}
            inputClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#3b4f72] dark:bg-[#1c2944]"
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 dark:border-[#30415f] dark:bg-[#1c2944]/60">
          <div className="font-bold text-slate-800 dark:text-slate-100">
            Dự kiến ngày {formatDate(targetDate)}:
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            • Sẽ hủy <strong className="text-rose-600 dark:text-rose-400">{stats.eligibleCount} buổi</strong> đang dự kiến.
          </div>
          {stats.protectedCount > 0 && (
            <div className="flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Tự động giữ nguyên {stats.protectedCount} buổi đã điểm danh / đã hoàn thành.
              </span>
            </div>
          )}
        </div>

        <div>
          <label htmlFor="holiday-cancel-reason" className="mb-1.5 block font-bold text-slate-700 dark:text-slate-200">
            Lý do nghỉ (sẽ ghi chú vào buổi học)
          </label>
          <input
            id="holiday-cancel-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Nghỉ lễ 30/4, Trung tâm bảo trì..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:outline-hidden dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-slate-100"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#30415f]">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 dark:border-[#30415f] dark:text-slate-300 dark:hover:bg-[#1c2944] cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Đang hủy...' : 'Xác nhận hủy cả ngày'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
