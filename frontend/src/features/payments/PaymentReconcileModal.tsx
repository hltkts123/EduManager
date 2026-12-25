import React, { useEffect, useId, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { TuitionPayment } from '../../types';
import { Modal } from '../../components/Modal';
import { formatCurrency } from '../../utils/formatters';

interface PaymentReconcileModalProps {
  payment: TuitionPayment | null;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    payment_id: number;
    external_reference: string;
    provider?: string;
    confirmed_amount: number;
  }) => Promise<void>;
}

export const PaymentReconcileModal: React.FC<PaymentReconcileModalProps> = ({
  payment,
  submitting,
  onClose,
  onConfirm,
}) => {
  const refInputId = useId();
  const providerInputId = useId();
  const [externalReference, setExternalReference] = useState('');
  const [provider, setProvider] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (payment) {
      setExternalReference(payment.external_reference || '');
      setProvider(payment.provider || payment.method || 'transfer');
      setError(null);
    }
  }, [payment]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payment || submitting) return;
    const cleaned = externalReference.trim();
    if (!cleaned) {
      setError('Vui lòng nhập mã giao dịch ngân hàng / ví điện tử.');
      return;
    }
    setError(null);
    await onConfirm({
      payment_id: payment.id,
      external_reference: cleaned,
      provider: provider.trim() || payment.method,
      confirmed_amount: Number(payment.amount),
    });
  };

  return (
    <Modal
      isOpen={Boolean(payment)}
      onClose={onClose}
      disableClose={submitting}
      ariaLabelledBy="reconcile-payment-title"
      panelClassName="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#34415e] bg-white dark:bg-[#151e34] shadow-2xl overflow-hidden"
    >
      {payment && (
        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] px-5 py-4">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h2 id="reconcile-payment-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                Đối soát giao dịch #{payment.id}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Đóng hộp thoại đối soát"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#1c2944] dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 p-5 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-[#30415f] bg-slate-50 dark:bg-[#1c2944] p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Học sinh</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {payment.student_name || `HS #${payment.student_id}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Số tiền ghi nhận</span>
                <span className="font-black text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(payment.amount)}
                </span>
              </div>
              {payment.receipt_number && (
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Số biên lai</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">{payment.receipt_number}</span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={refInputId} className="block font-semibold text-slate-700 dark:text-slate-200">
                Mã giao dịch ngân hàng / ví điện tử <span className="text-rose-500">*</span>
              </label>
              <input
                id={refInputId}
                type="text"
                autoFocus
                value={externalReference}
                onChange={(e) => {
                  setExternalReference(e.target.value);
                  setError(null);
                }}
                disabled={submitting}
                placeholder="VD: FT26123456789"
                className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={providerInputId} className="block font-semibold text-slate-700 dark:text-slate-200">
                Kênh / Ngân hàng đối soát
              </label>
              <input
                id={providerInputId}
                type="text"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                disabled={submitting}
                placeholder="VD: Vietcombank, MoMo, VietQR..."
                className="w-full rounded-xl border border-slate-300 dark:border-[#3b4f72] bg-white dark:bg-[#1c2944] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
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
              disabled={submitting || !externalReference.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${submitting ? 'animate-spin' : ''}`} />
              {submitting ? 'Đang đối soát...' : 'Xác nhận đối soát'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
