import React, { useEffect, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { TuitionPayment, TuitionInvoice, Student, OrganizationSettings } from '../types';
import { api } from '../api/client';
import { formatClassName, formatDateTime } from '../utils/formatters';
import { Modal } from './Modal';
import { useToast } from './useToast';
import { formatPeriod } from '../features/tuition/tuitionUtils';
import { mapPaymentMethodLabel } from '../features/payments/paymentUtils';

interface ReceiptModalProps {
  payment: TuitionPayment;
  student?: Student;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ payment, student, onClose }) => {
  const { toast } = useToast();
  const [invoice, setInvoice] = useState<TuitionInvoice | null>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [organization, setOrganization] = useState<OrganizationSettings | null>(null);
  const [printDocumentBusy, setPrintDocumentBusy] = useState(false);
  const mountedRef = useRef(false);
  const printUrlRef = useRef<string | null>(null);
  const revokeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (revokeTimerRef.current !== null) {
        window.clearTimeout(revokeTimerRef.current);
        revokeTimerRef.current = null;
      }
      if (printUrlRef.current) {
        URL.revokeObjectURL(printUrlRef.current);
        printUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const fetchInvoice = async () => {
      try {
        const [receiptResult, invoices, orgResult] = await Promise.all([
          api.tuition.getPaymentReceipt(payment.id),
          api.tuition.listInvoices({ student_id: payment.student_id }),
          api.settings.getOrganization().catch(() => null),
        ]);
        if (!active || !mountedRef.current) return;
        setReceipt(receiptResult);
        setOrganization(receiptResult?.organization || orgResult);
        const match = invoices.find((inv) => inv.id === payment.invoice_id);
        if (match) setInvoice(match);
      } catch (err: unknown) {
        if (active && mountedRef.current) {
          toast(err instanceof Error ? err.message : 'Không thể tải đầy đủ chi tiết biên lai.', 'error');
        }
      }
    };
    void fetchInvoice();
    return () => {
      active = false;
    };
  }, [payment, toast]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadHtmlReceipt = async () => {
    if (printDocumentBusy) return;
    try {
      setPrintDocumentBusy(true);
      const result = await api.tuition.downloadPaymentReceipt(payment.id);
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename || `bien-lai-${payment.id}.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (!mountedRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      if (revokeTimerRef.current !== null) {
        window.clearTimeout(revokeTimerRef.current);
      }
      if (printUrlRef.current) URL.revokeObjectURL(printUrlRef.current);
      printUrlRef.current = url;
      revokeTimerRef.current = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        if (printUrlRef.current === url) printUrlRef.current = null;
        revokeTimerRef.current = null;
      }, 30_000);
      toast('Đã tải xuống bản biên lai HTML có thể in PDF.', 'success');
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Không thể tải xuống biên lai.', 'error');
      }
    } finally {
      if (mountedRef.current) setPrintDocumentBusy(false);
    }
  };

  const displayStudentName =
    student?.full_name || receipt?.student?.full_name || payment.student_name || `HS #${payment.student_id}`;
  const displayClassName = invoice?.class_name || receipt?.class?.name || payment.class_name;
  const displayPeriod = invoice?.period || receipt?.invoice?.period || payment.invoice_period;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy="receipt-modal-title"
      backdropClassName="fixed inset-0 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 print:bg-white print:backdrop-blur-none"
      panelClassName="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-xl shadow-xl w-full max-w-md print:shadow-none print:border-0 print:w-full print:max-w-none print:p-0"
    >
      {/* Actions - hidden in print */}
      <div className="flex justify-between items-center p-4 border-b border-slate-100 dark:border-[#34415e] print:hidden">
        <h2 id="receipt-modal-title" className="font-bold text-lg text-slate-900 dark:text-indigo-50">
          Xem trước biên lai
        </h2>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg dark:text-[#c0cbe0] dark:hover:bg-[#2a3550] transition cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            In biên lai
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadHtmlReceipt()}
            disabled={printDocumentBusy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {printDocumentBusy ? 'Đang tải...' : 'Tải HTML'}
          </button>
        </div>
      </div>

      {/* Receipt Content */}
      <div className="p-8 print:p-4 text-slate-900 dark:text-indigo-50 receipt-print-area">
        <div className="text-center mb-8">
          <h1 className="text-xl font-black uppercase mb-1">{organization?.center_name || 'EduManager'}</h1>
          {(organization?.hotline || organization?.address) && (
            <p className="text-xs text-slate-500 dark:text-[#aab8d0]">
              {[organization?.hotline ? `ĐT: ${organization.hotline}` : '', organization?.address || '']
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <h2 className="text-2xl font-bold uppercase mt-4">Biên lai thu học phí</h2>
          <div className="text-sm mt-2 text-slate-500 dark:text-slate-400">
            Mã: {receipt?.receipt_number || payment.receipt_number || `PT-${payment.id.toString().padStart(6, '0')}`}
          </div>
        </div>

        <div className="space-y-4 text-sm font-medium">
          <div className="flex justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400 shrink-0">Học sinh:</span>
            <span className="font-bold text-right">{displayStudentName}</span>
          </div>

          {(displayClassName || displayPeriod) && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Khoản thu:</span>
              <span className="text-right">
                {displayClassName && <span>{formatClassName(displayClassName)}</span>}
                {displayClassName && displayPeriod && <span> · </span>}
                {displayPeriod && <span>Kỳ {formatPeriod(displayPeriod)}</span>}
              </span>
            </div>
          )}

          <div className="flex justify-between border-t border-slate-100 dark:border-[#34415e] pt-4 mt-4">
            <span className="text-slate-500 dark:text-slate-400">Số tiền thu:</span>
            <span className="font-black text-lg text-emerald-700 dark:text-emerald-400">
              {formatMoney(payment.amount)}
            </span>
          </div>

          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Phương thức:</span>
            <span>{mapPaymentMethodLabel(payment.method)}</span>
          </div>

          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Ngày thanh toán:</span>
            <span>{payment.payment_date ? formatDateTime(payment.payment_date) : '-'}</span>
          </div>

          {payment.content && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Nội dung CK:</span>
              <span className="text-right">{payment.content}</span>
            </div>
          )}

          {(payment.external_reference || receipt?.external_reference) && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Mã đối soát:</span>
              <span className="font-mono text-right">{payment.external_reference || receipt.external_reference}</span>
            </div>
          )}

          {organization?.bank_account_number && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Tài khoản trung tâm:</span>
              <span className="text-right">
                {[organization.bank_account_number, organization.bank_name, organization.bank_account_holder]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}

          {payment.notes && (
            <div className="flex flex-col gap-1 mt-2">
              <span className="text-slate-500 dark:text-slate-400">Ghi chú:</span>
              <span className="p-2 bg-slate-50 dark:bg-[#202a3d]/50 rounded">{payment.notes}</span>
            </div>
          )}
        </div>

        <div className="mt-12 text-center text-xs text-slate-500 italic print:block">
          Lưu hành nội bộ. Cảm ơn bạn đã đồng hành cùng trung tâm!
        </div>
      </div>
    </Modal>
  );
};
