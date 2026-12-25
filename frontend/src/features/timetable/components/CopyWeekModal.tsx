import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Loader2, X } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/Modal';
import { DatePicker } from '../../../components/DatePicker';
import { Teacher } from '../../../types';
import { formatClassName, formatDate, toLocalDateString } from '../../../utils/formatters';

interface CopyWeekModalProps {
  isOpen: boolean;
  sourceWeekStart: Date;
  teachers: Teacher[];
  initialTeacherId?: number;
  onClose: () => void;
  onSuccess: (result: { createdCount: number; skippedCount: number; targetWeekStart: string }) => void;
}

type PreviewData = Awaited<ReturnType<typeof api.lessons.previewCopyWeek>>;

const getMondayIso = (isoOrDate: Date | string): string => {
  const base = typeof isoOrDate === 'string' ? new Date(`${isoOrDate}T00:00:00`) : new Date(isoOrDate);
  const day = base.getDay();
  const diff = base.getDate() - day + (day === 0 ? -6 : 1);
  base.setDate(diff);
  return toLocalDateString(base);
};

export const CopyWeekModal: React.FC<CopyWeekModalProps> = ({
  isOpen,
  sourceWeekStart,
  teachers,
  initialTeacherId,
  onClose,
  onSuccess,
}) => {
  const sourceMondayIso = toLocalDateString(sourceWeekStart);
  const [targetWeekDate, setTargetWeekDate] = useState(() => {
    const next = new Date(sourceWeekStart);
    next.setDate(next.getDate() + 7);
    return toLocalDateString(next);
  });
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(initialTeacherId ? String(initialTeacherId) : '');
  const [skipConflicts, setSkipConflicts] = useState(true);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const next = new Date(sourceWeekStart);
    next.setDate(next.getDate() + 7);
    setTargetWeekDate(toLocalDateString(next));
    setSelectedTeacherId(initialTeacherId ? String(initialTeacherId) : '');
    setSkipConflicts(true);
  }, [isOpen, sourceWeekStart, initialTeacherId]);

  const normalizedTargetMonday = getMondayIso(targetWeekDate);

  useEffect(() => {
    if (!isOpen) return;
    if (normalizedTargetMonday === sourceMondayIso) {
      setPreview(null);
      setPreviewError('Tuần đích phải khác tuần nguồn đang xem.');
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError(null);
    void api.lessons
      .previewCopyWeek({
        source_week_start: sourceMondayIso,
        target_week_start: normalizedTargetMonday,
        teacher_id: selectedTeacherId ? Number(selectedTeacherId) : undefined,
        skip_conflicts: skipConflicts,
      })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : 'Không thể xem trước lịch sao chép.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceMondayIso, normalizedTargetMonday, selectedTeacherId, skipConflicts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !preview || preview.will_create_count === 0) return;
    try {
      setSubmitting(true);
      const res = await api.lessons.copyWeek({
        source_week_start: sourceMondayIso,
        target_week_start: normalizedTargetMonday,
        teacher_id: selectedTeacherId ? Number(selectedTeacherId) : undefined,
        skip_conflicts: skipConflicts,
      });
      onSuccess({
        createdCount: res.created_count,
        skippedCount: res.skipped_conflict_count,
        targetWeekStart: normalizedTargetMonday,
      });
    } catch (err: unknown) {
      setPreviewError(err instanceof Error ? err.message : 'Sao chép lịch tuần thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !submitting && onClose()}
      disableClose={submitting}
      ariaLabel="Sao chép lịch tuần sang tuần khác"
      panelClassName="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#34415e] dark:bg-[#151e34]"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-[#30415f]">
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
            <Copy className="h-5 w-5" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Sao chép lịch tuần sang tuần khác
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#30415f] dark:bg-[#1c2944]/60">
            <div className="text-[10px] font-bold uppercase text-slate-400">Tuần nguồn (bắt đầu T2)</div>
            <div className="mt-0.5 font-bold text-slate-800 dark:text-slate-100">
              {formatDate(sourceMondayIso)}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              Chọn tuần đích (tự canh T2)
            </label>
            <DatePicker
              value={targetWeekDate}
              onChange={(val) => val && setTargetWeekDate(getMondayIso(val))}
              inputClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#3b4f72] dark:bg-[#1c2944]"
            />
          </div>

          <div>
            <label htmlFor="copy-week-teacher" className="mb-1 block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              Phạm vi giáo viên
            </label>
            <select
              id="copy-week-teacher"
              value={selectedTeacherId}
              onChange={(e) => setSelectedTeacherId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-slate-100"
            >
              <option value="">Toàn trung tâm</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 cursor-pointer dark:border-[#30415f] dark:bg-[#1c2944]/50">
          <input
            type="checkbox"
            checked={skipConflicts}
            onChange={(e) => setSkipConflicts(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600"
          />
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            Tự động bỏ qua các buổi bị trùng lớp / trùng giáo viên / trùng phòng ở tuần đích
          </span>
        </label>

        {loadingPreview ? (
          <div className="flex items-center justify-center gap-2 py-8 text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang kiểm tra trùng lịch tuần đích...</span>
          </div>
        ) : previewError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-300">
            {previewError}
          </div>
        ) : preview ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <span className="text-slate-700 dark:text-slate-200">
                Tuần nguồn: {preview.source_count} buổi hợp lệ
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Sẽ tạo: {preview.will_create_count}
              </span>
              {preview.conflict_count > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Trùng lịch: {preview.conflict_count}
                </span>
              )}
            </div>

            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-[#30415f]">
              {preview.items.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  Không có buổi học nào ở tuần nguồn khớp điều kiện.
                </div>
              ) : (
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-[#1c2944]">
                    <tr>
                      <th className="px-3 py-2">Ngày đích</th>
                      <th className="px-3 py-2">Giờ</th>
                      <th className="px-3 py-2">Lớp</th>
                      <th className="px-3 py-2">Giáo viên</th>
                      <th className="px-3 py-2">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#30415f]">
                    {preview.items.map((item) => (
                      <tr key={item.source_lesson_id} className={item.has_conflict ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}>
                        <td className="px-3 py-2 font-mono">{formatDate(item.target_date)}</td>
                        <td className="px-3 py-2 font-mono">{item.start_time}–{item.end_time}</td>
                        <td className="px-3 py-2 font-bold text-slate-800 dark:text-slate-100">
                          {formatClassName(item.class_name)}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{item.teacher_name}</td>
                        <td className="px-3 py-2">
                          {item.has_conflict ? (
                            <span className="font-semibold text-amber-700 dark:text-amber-300">
                              {skipConflicts ? 'Bỏ qua: ' : 'Trùng: '}{item.conflict_message}
                            </span>
                          ) : (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">Sẵn sàng</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[#30415f]">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 dark:border-[#30415f] dark:text-slate-300 dark:hover:bg-[#1c2944] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting || loadingPreview || !preview || preview.will_create_count === 0}
            className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Đang sao chép...' : `Sao chép ${preview?.will_create_count || 0} buổi sang tuần ${formatDate(normalizedTargetMonday)}`}
          </button>
        </div>
      </form>
    </Modal>
  );
};
