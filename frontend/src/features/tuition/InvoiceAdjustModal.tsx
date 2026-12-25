import React, { useEffect, useId, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { DatePicker } from '../../components/DatePicker';
import { TuitionInvoice } from '../../types';
import { formatPeriod } from './tuitionUtils';
import { formatClassName } from '../../utils/formatters';

interface InvoiceAdjustModalProps {
  invoice: TuitionInvoice | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (
    invoiceId: number,
    payload: {
      base_amount: number;
      discount: number;
      surcharge: number;
      due_date?: string | null;
      notes?: string | null;
    },
  ) => Promise<void>;
}

export const InvoiceAdjustModal: React.FC<InvoiceAdjustModalProps> = ({
  invoice,
  submitting,
  onClose,
  onSubmit,
}) => {
  const titleId = useId();
  const baseId = useId();
  const discountId = useId();
  const surchargeId = useId();
  const notesId = useId();

  const [baseAmount, setBaseAmount] = useState<string>('0');
  const [discount, setDiscount] = useState<string>('0');
  const [surcharge, setSurcharge] = useState<string>('0');
  const [dueDate, setDueDate] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (invoice) {
      setBaseAmount(String(Number(invoice.base_amount || 0)));
      setDiscount(String(Number(invoice.discount || 0)));
      setSurcharge(String(Number(invoice.surcharge || 0)));
      setDueDate(invoice.due_date || '');
      setNotes(invoice.notes || '');
      setError(null);
    }
  }, [invoice]);

  const parsedBase = Number(baseAmount || 0);
  const parsedDiscount = Number(discount || 0);
  const parsedSurcharge = Number(surcharge || 0);
  const previewTotalDue = parsedBase - parsedDiscount + parsedSurcharge;
  const currentPaid = Number(invoice?.total_paid || 0);
  const previewRemaining = previewTotalDue - currentPaid;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice || submitting) return;
    if (!Number.isFinite(parsedBase) || parsedBase < 0) {
      setError('Học phí gốc không được âm.');
      return;
    }
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0) {
      setError('Giảm giá không được âm.');
      return;
    }
    if (!Number.isFinite(parsedSurcharge) || parsedSurcharge < 0) {
      setError('Phụ phí không được âm.');
      return;
    }
    if (parsedDiscount > parsedBase + parsedSurcharge) {
      setError('Giảm giá không được vượt quá học phí gốc cộng phụ phí.');
      return;
    }
    if (previewTotalDue < currentPaid) {
      setError(
        `Tổng phải thu mới (${previewTotalDue.toLocaleString('vi-VN')} đ) không được nhỏ hơn số tiền đã thanh toán (${currentPaid.toLocaleString('vi-VN')} đ).`,
      );
      return;
    }
    setError(null);
    await onSubmit(invoice.id, {
      base_amount: parsedBase,
      discount: parsedDiscount,
      surcharge: parsedSurcharge,
      due_date: dueDate || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Modal
      isOpen={Boolean(invoice)}
      onClose={onClose}
      disableClose={submitting}
      ariaLabelledBy={titleId}
      panelClassName="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-[#34415e] bg-white dark:bg-[#151e34] shadow-2xl overflow-hidden"
    >
      {invoice && (
        <form onSubmit={(e) => void handleFormSubmit(e)}>
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] px-5 py-4">
            <div className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-blue-600 dark:text-indigo-400" />
              <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-slate-100">
                Điều chỉnh Hóa đơn #{invoice.id}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Đóng điều chỉnh hóa đơn"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#1c2944] dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 p-5 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-[#30415f] bg-slate-50 dark:bg-[#1c2944] p-3 flex flex-wrap justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {invoice.student_name || `HS #${invoice.student_id}`}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {formatClassName(invoice.class_name) || `Lớp #${invoice.class_id}`} · Kỳ {formatPeriod(invoice.period)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-500 dark:text-slate-400">Đã thanh toán</div>
                <div className="font-bold text-emerald-600 dark:text-emerald-400">
                  {currentPaid.toLocaleString('vi-VN')} đ
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor={baseId} className="block font-semibold text-slate-700 dark:text-slate-200">
                  Học phí gốc (VNĐ)
                </label>
                <input
                  id={baseId}
                  type="number"
                  min="0"
                  value={baseAmount}
                  onChange={(e) => {
                    setBaseAmount(e.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={discountId} className="block font-semibold text-slate-700 dark:text-slate-200">
                  Giảm giá / Khấu trừ
                </label>
                <input
                  id={discountId}
                  type="number"
                  min="0"
                  value={discount}
                  onChange={(e) => {
                    setDiscount(e.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={surchargeId} className="block font-semibold text-slate-700 dark:text-slate-200">
                  Phụ phí
                </label>
                <input
                  id={surchargeId}
                  type="number"
                  min="0"
                  value={surcharge}
                  onChange={(e) => {
                    setSurcharge(e.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 dark:border-indigo-800/60 bg-blue-50/70 dark:bg-indigo-950/35 px-3.5 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-slate-600 dark:text-slate-300">Tổng phải thu mới</div>
                <div className="text-base font-black text-blue-700 dark:text-indigo-300">
                  {Number.isFinite(previewTotalDue) ? `${previewTotalDue.toLocaleString('vi-VN')} đ` : '—'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-600 dark:text-slate-300">Còn nợ sau điều chỉnh</div>
                <div className={`text-base font-black ${previewRemaining > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {Number.isFinite(previewRemaining) ? `${previewRemaining.toLocaleString('vi-VN')} đ` : '—'}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <span className="block font-semibold text-slate-700 dark:text-slate-200">Hạn đóng</span>
              <DatePicker
                value={dueDate}
                onChange={setDueDate}
                disabled={submitting}
                inputClassName="text-xs px-3 py-2 border-slate-300 dark:border-[#3b4f72] rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={notesId} className="block font-semibold text-slate-700 dark:text-slate-200">
                Ghi chú hóa đơn
              </label>
              <textarea
                id={notesId}
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-rose-700 dark:text-rose-300 font-medium">
                {error}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-[#30415f] px-5 py-3.5 bg-slate-50/70 dark:bg-[#111829]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#243456] cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Đang lưu...' : 'Lưu điều chỉnh'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
