import React, { useEffect, useState } from 'react';
import { Archive, CalendarClock, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from './useToast';
import { MonthPicker } from './MonthPicker';
import { Modal } from './Modal';

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const getCurrentPeriod = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const CONFIRMATION_TEXT = 'LƯU TRỮ KỲ HỌC';

export const DataManagementModal: React.FC<DataManagementModalProps> = ({ isOpen, onClose }) => {
  const { toast } = useToast();
  const [period, setPeriod] = useState(getCurrentPeriod);
  const [includeTuition, setIncludeTuition] = useState(true);
  const [includeAttendance, setIncludeAttendance] = useState(true);
  const [confirmation, setConfirmation] = useState('');
  const [preview, setPreview] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setConfirmation('');

    api.tuition.previewPeriodData({ period })
      .then((data) => {
        if (!cancelled) setPreview(data);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Không thể tải dữ liệu kỳ học.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, period]);

  if (!isOpen) return null;

  const activeTuition = preview?.active?.tuition || { count: 0, payments: { count: 0 }, total_remaining: 0 };
  const archivedTuition = preview?.archived?.tuition || { count: 0, payments: { count: 0 } };
  const activeAttendance = preview?.active?.attendance || { count: 0 };
  const archivedAttendance = preview?.archived?.attendance || { count: 0 };
  const hasActiveSelection = (includeTuition && (activeTuition.count > 0 || activeTuition.payments?.count > 0))
    || (includeAttendance && activeAttendance.count > 0);
  const hasArchivedSelection = (includeTuition && (archivedTuition.count > 0 || archivedTuition.payments?.count > 0))
    || (includeAttendance && archivedAttendance.count > 0);
  const confirmationIsValid = confirmation.trim().toUpperCase() === CONFIRMATION_TEXT;

  const handleArchive = async () => {
    if (!hasActiveSelection || !confirmationIsValid) return;
    try {
      setIsExecuting(true);
      const result = await api.tuition.archivePeriodData({
        period,
        include_tuition: includeTuition,
        include_attendance: includeAttendance,
        confirm: true,
        confirmation,
      });
      toast(result.message || `Đã lưu trữ dữ liệu kỳ học ${period}.`, 'success');
      onClose();
    } catch (err: any) {
      toast(err.message || 'Không thể lưu trữ dữ liệu kỳ học.', 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRestore = async () => {
    if (!hasArchivedSelection) return;
    try {
      setIsExecuting(true);
      const result = await api.tuition.restorePeriodData({
        period,
        include_tuition: includeTuition,
        include_attendance: includeAttendance,
        confirm: true,
      });
      toast(result.message || `Đã khôi phục dữ liệu kỳ học ${period}.`, 'success');
      onClose();
    } catch (err: any) {
      toast(err.message || 'Không thể khôi phục dữ liệu kỳ học.', 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      disableClose={isExecuting}
      ariaLabelledBy="data-management-modal-title"
      backdropClassName="fixed inset-0 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-xs"
      panelClassName="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
    >
      <div>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/30">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-blue-100 p-2.5 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 id="data-management-modal-title" className="text-base font-bold text-slate-900 dark:text-white">Quản lý dữ liệu kỳ học</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Lưu trữ theo từng kỳ để có thể khôi phục khi cần.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExecuting}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100">
            <div className="flex items-center gap-2 font-bold">
              <CalendarClock className="h-4 w-4" />
              Lưu trữ an toàn theo kỳ
            </div>
            <p className="mt-1 leading-relaxed text-blue-800/80 dark:text-blue-200/80">
              Dữ liệu được ẩn khỏi các màn hình đang hoạt động nhưng không bị xóa khỏi hệ thống. Bạn có thể khôi phục lại kỳ đã lưu trữ.
            </p>
          </div>

          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Kỳ học cần quản lý
            <MonthPicker value={period} onChange={setPeriod} disabled={isExecuting} />
          </label>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Dữ liệu cần xử lý</div>
            <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3 transition ${includeTuition ? 'border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
              <span className="flex min-w-0 items-center gap-3">
                <input type="checkbox" checked={includeTuition} onChange={(event) => setIncludeTuition(event.target.checked)} disabled={isExecuting} className="h-4 w-4 accent-blue-600" />
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Hóa đơn & thanh toán học phí</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">Ẩn hóa đơn và các thanh toán liên quan của kỳ này</span>
                </span>
              </span>
              <span className="shrink-0 text-right text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {activeTuition.count} hóa đơn · {activeTuition.payments?.count || 0} thanh toán
              </span>
            </label>

            <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3 transition ${includeAttendance ? 'border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
              <span className="flex min-w-0 items-center gap-3">
                <input type="checkbox" checked={includeAttendance} onChange={(event) => setIncludeAttendance(event.target.checked)} disabled={isExecuting} className="h-4 w-4 accent-blue-600" />
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Điểm danh</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">Các lượt điểm danh theo ngày học trong kỳ</span>
                </span>
              </span>
              <span className="shrink-0 text-right text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {activeAttendance.count} bản ghi
              </span>
            </label>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-400">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
              Đang kiểm tra dữ liệu kỳ học...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>
          ) : (
            <div className="grid grid-cols-2 gap-3 text-center text-xs">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <span className="block font-semibold text-slate-500 dark:text-slate-400">Đang hoạt động</span>
                <span className="mt-1 block text-lg font-black text-slate-900 dark:text-white">
                  {(includeTuition ? activeTuition.count + (activeTuition.payments?.count || 0) : 0) + (includeAttendance ? activeAttendance.count : 0)}
                </span>
                <span className="text-[11px] text-slate-400">bản ghi được chọn</span>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/25">
                <span className="block font-semibold text-emerald-700 dark:text-emerald-400">Đã lưu trữ</span>
                <span className="mt-1 block text-lg font-black text-emerald-700 dark:text-emerald-300">
                  {(includeTuition ? archivedTuition.count + (archivedTuition.payments?.count || 0) : 0) + (includeAttendance ? archivedAttendance.count : 0)}
                </span>
                <span className="text-[11px] text-emerald-700/70 dark:text-emerald-300/70">có thể khôi phục</span>
              </div>
            </div>
          )}

          {hasActiveSelection && (
            <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Nhập <span className="font-black text-rose-600 dark:text-rose-400">LƯU TRỮ KỲ HỌC</span> để xác nhận
              <input
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={isExecuting}
                placeholder="LƯU TRỮ KỲ HỌC"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none transition focus:border-rose-400 focus:ring-2 focus:ring-rose-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:ring-rose-950"
              />
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/20">
          <button type="button" onClick={onClose} disabled={isExecuting} className="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            Đóng
          </button>
          <button
            type="button"
            onClick={handleRestore}
            disabled={isExecuting || loading || !hasArchivedSelection}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Khôi phục
          </button>
          <button
            type="button"
            onClick={handleArchive}
            disabled={isExecuting || loading || !hasActiveSelection || !confirmationIsValid}
            className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isExecuting ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Lưu trữ kỳ học
          </button>
        </div>
      </div>
    </Modal>
  );
};
