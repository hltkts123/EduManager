import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Banknote,
  Search,
  FileSpreadsheet,
  AlertTriangle,
  Filter,
  Printer,
  RefreshCw,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { TuitionPayment } from '../types';
import { useToast } from '../components/useToast';
import { ReceiptModal } from '../components/ReceiptModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { PaginationBar } from '../components/PaginationBar';
import { useClientPagination } from '../hooks/useClientPagination';
import { formatClassName, formatDate, formatDateTime } from '../utils/formatters';
import { matchesVietnameseSearch } from '../utils/vietnameseSearch';
import { usePermissions } from '../utils/permissions';
import { mapPaymentMethodLabel } from '../features/payments/paymentUtils';
import { PaymentReconcileModal } from '../features/payments/PaymentReconcileModal';

export const Payments: React.FC = () => {
  const { toast } = useToast();
  const { canManageTuition } = usePermissions();
  const [payments, setPayments] = useState<TuitionPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'valid' | 'abnormal'>('all');
  const [selectedPayment, setSelectedPayment] = useState<TuitionPayment | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<TuitionPayment | null>(null);
  const [reconcilingId, setReconcilingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TuitionPayment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);
  const actionGeneration = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
      actionGeneration.current += 1;
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!mountedRef.current) return;

    const requestId = ++requestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration.current === requestId;

    try {
      setLoading(true);
      setLoadError(null);
      const pmtRes = await api.tuition.listPayments(undefined, undefined, { limit: 2000 });
      if (isCurrentRequest()) {
        setPayments(Array.isArray(pmtRes) ? pmtRes : []);
      }
    } catch (err: unknown) {
      if (isCurrentRequest()) {
        const msg = err instanceof Error ? err.message : 'Lỗi khi tải lịch sử thanh toán';
        setLoadError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
      }
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
    const handleTuitionUpdated = () => {
      void loadData();
    };
    window.addEventListener('tuition-updated', handleTuitionUpdated);
    return () => window.removeEventListener('tuition-updated', handleTuitionUpdated);
  }, [loadData]);

  const isAbnormal = (amount: number | string | undefined | null) => Number(amount || 0) <= 0;

  const totalCount = payments.length;
  const abnormalCount = useMemo(
    () => payments.filter((p) => isAbnormal(p.amount)).length,
    [payments],
  );
  const validCount = totalCount - abnormalCount;

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      const searchMatch =
        !searchQuery.trim() ||
        matchesVietnameseSearch(
          [
            p.student_name,
            p.student_code,
            formatClassName(p.class_name),
            p.receipt_number,
            p.external_reference,
            p.content,
            p.notes,
          ]
            .filter(Boolean)
            .join(' '),
          searchQuery,
        );

      if (!searchMatch) return false;
      if (paymentFilter === 'valid') return !isAbnormal(p.amount);
      if (paymentFilter === 'abnormal') return isAbnormal(p.amount);
      return true;
    });
  }, [payments, searchQuery, paymentFilter]);

  const pagination = useClientPagination(filteredPayments, `${searchQuery}|${paymentFilter}`, 25);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

  const handleExport = async () => {
    if (exporting) return;
    if (filteredPayments.length === 0) {
      toast('Không có giao dịch nào để xuất Excel.', 'info');
      return;
    }
    try {
      setExporting(true);
      const data = filteredPayments.map((p) => ({
        'Mã biên lai': p.receipt_number || `PT-${String(p.id).padStart(6, '0')}`,
        'Mã HS': p.student_code || '',
        'Học sinh': p.student_name || `HS #${p.student_id}`,
        'Lớp học': formatClassName(p.class_name) || '',
        'Kỳ học phí': p.invoice_period || '',
        'Số tiền (VNĐ)': Number(p.amount || 0),
        'Trạng thái dữ liệu': isAbnormal(p.amount) ? 'Bất thường (<=0)' : 'Hợp lệ',
        'Ngày thanh toán': formatDate(p.payment_date) || '',
        'Phương thức': mapPaymentMethodLabel(p.method),
        'Đối soát': p.reconciliation_status === 'reconciled' ? 'Đã đối soát' : 'Chờ đối soát',
        'Mã giao dịch ngoài': p.external_reference || '',
        'Nội dung': p.content || '',
      }));
      const { exportRowsToXlsx } = await import('../utils/excelExport');
      await exportRowsToXlsx(data, 'lich-su-thanh-toan.xlsx', 'LichSuThuPhi');
      if (mountedRef.current) {
        toast(`Đã xuất ${data.length} giao dịch sang file Excel!`, 'success');
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Xuất file Excel thất bại.', 'error');
      }
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleConfirmReconcile = async (payload: {
    payment_id: number;
    external_reference: string;
    provider?: string;
    confirmed_amount: number;
  }) => {
    if (!canManageTuition || reconcilingId !== null) return;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;
    try {
      setReconcilingId(payload.payment_id);
      await api.tuition.reconcilePayment(payload);
      if (!isCurrentAction()) return;
      setReconcileTarget(null);
      toast('Đã đối soát giao dịch thành công.', 'success');
      await loadData();
    } catch (err: unknown) {
      if (isCurrentAction()) {
        toast(err instanceof Error ? err.message : 'Không thể đối soát giao dịch.', 'error');
      }
    } finally {
      if (mountedRef.current) setReconcilingId(null);
    }
  };

  const handleConfirmDeletePayment = async () => {
    if (!canManageTuition || !deleteTarget || deleting) return;
    const targetId = deleteTarget.id;
    try {
      setDeleting(true);
      await api.tuition.deletePayment(targetId);
      if (!mountedRef.current) return;
      setDeleteTarget(null);
      toast('Đã hủy giao dịch thanh toán và cập nhật lại công nợ hóa đơn.', 'success');
      window.dispatchEvent(new CustomEvent('tuition-updated'));
      await loadData();
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Không thể hủy giao dịch thanh toán.', 'error');
      }
    } finally {
      if (mountedRef.current) setDeleting(false);
    }
  };

  const totalCollected = filteredPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const validTotalCollected = payments
    .filter((p) => !isAbnormal(p.amount))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const reconciledPayments = payments.filter((payment) => payment.reconciliation_status === 'reconciled');
  const pendingReconciliationPayments = payments.filter((payment) => payment.reconciliation_status !== 'reconciled');
  const reconciledAmount = reconciledPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <Banknote className="w-5 h-5 text-emerald-600" />
            Lịch sử Thu phí & Thanh toán
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting || loading || filteredPayments.length === 0}
          className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
        </button>
      </div>

      {/* Error Banner */}
      {loadError && !loading && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử lại
          </button>
        </div>
      )}

      {/* Abnormal Transactions Warning Banner */}
      {abnormalCount > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <span>Cảnh báo: Phát hiện {abnormalCount} giao dịch có số tiền bất thường (≤ 0 đ)</span>
              </h4>
              <p className="text-[11px] text-amber-700 dark:text-amber-300/90 mt-0.5 max-w-2xl leading-relaxed">
                Các giao dịch này (ví dụ số tiền âm hoặc 0 đ từ dữ liệu legacy) được đánh dấu để quản lý đối soát thủ công.
                Dữ liệu gốc được giữ nguyên và không bị xóa hoặc sửa tự động.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {paymentFilter !== 'abnormal' ? (
              <button
                type="button"
                onClick={() => setPaymentFilter('abnormal')}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Xem {abnormalCount} giao dịch bất thường</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPaymentFilter('all')}
                className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-[#202a3d] dark:hover:bg-[#34415e] text-slate-800 dark:text-[#d8e0ef] rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <span>Xem tất cả giao dịch</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter and Stats Bar */}
      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Tìm kiếm giao dịch thanh toán"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên/mã HS, biên lai, nội dung..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] text-slate-900 dark:text-slate-100 rounded-xl focus:outline-hidden"
            />
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#202a3d]/60 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setPaymentFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                paymentFilter === 'all'
                  ? 'bg-white dark:bg-[#2c3850] text-blue-600 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-indigo-50'
              }`}
            >
              Tất cả ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => setPaymentFilter('valid')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                paymentFilter === 'valid'
                  ? 'bg-white dark:bg-[#2c3850] text-emerald-600 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#aab8d0] hover:text-slate-900 dark:hover:text-indigo-50'
              }`}
            >
              Hợp lệ ({validCount})
            </button>
            {abnormalCount > 0 && (
              <button
                type="button"
                onClick={() => setPaymentFilter('abnormal')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  paymentFilter === 'abnormal'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-700 dark:text-amber-300 hover:bg-amber-100/50 dark:hover:bg-amber-950/40'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Cần kiểm tra ({abnormalCount})</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
          <div className="text-slate-600 dark:text-[#aab8d0]">
            Tổng thu hợp lệ: <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 ml-1">{formatMoney(validTotalCollected)}</span>
          </div>
          {paymentFilter !== 'valid' && paymentFilter !== 'all' && (
            <div className="text-slate-600 dark:text-[#aab8d0] border-l border-slate-200 dark:border-[#405070] pl-4">
              Đang lọc: <span className="text-sm font-black text-blue-600 dark:text-blue-400 ml-1">{formatMoney(totalCollected)}</span>
            </div>
          )}
          <div className="border-l border-slate-200 pl-4 text-slate-600 dark:border-[#405070] dark:text-[#aab8d0]">
            Đối soát: <span className="text-emerald-600 dark:text-emerald-400">{reconciledPayments.length}</span> đã xác nhận ·{' '}
            <span className="text-amber-600 dark:text-amber-400">{pendingReconciliationPayments.length}</span> chờ xử lý
            <span className="ml-1 text-[11px] font-semibold text-slate-400">({formatMoney(reconciledAmount)})</span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="text-center py-20 text-xs text-slate-400">Đang tải lịch sử thanh toán...</div>
        ) : loadError ? (
          <div className="text-center py-16 text-xs text-rose-500">Không thể hiển thị dữ liệu do lỗi kết nối.</div>
        ) : filteredPayments.length === 0 ? (
          <div className="text-center py-16 text-xs text-slate-400">
            {paymentFilter === 'abnormal'
              ? 'Không có giao dịch bất thường nào.'
              : 'Chưa có giao dịch thanh toán nào phù hợp.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#202a3d] border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500">
                <tr>
                  <th className="p-3.5">Học sinh</th>
                  <th className="p-3.5">Số tiền đã nộp</th>
                  <th className="p-3.5">Phương thức</th>
                  <th className="p-3.5">Thời gian thanh toán</th>
                  <th className="p-3.5">Đối soát / Biên lai</th>
                  <th className="p-3.5">Nội dung chuyển khoản / Ghi chú</th>
                  <th className="p-3.5 text-right print:hidden">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
                {pagination.paginatedItems.map((p) => {
                  const abnormal = isAbnormal(p.amount);
                  return (
                    <tr
                      key={p.id}
                      className={`transition ${
                        abnormal
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 border-l-4 border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                          : 'hover:bg-slate-50/80 dark:hover:bg-[#2a3550]/40'
                      }`}
                    >
                      <td className="p-3.5 font-bold text-slate-900 dark:text-indigo-50">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span>{p.student_name || `HS #${p.student_id}`}</span>
                            {abnormal && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300"
                                title="Giao dịch bất thường cần kiểm tra"
                              >
                                Legacy / Cần kiểm tra
                              </span>
                            )}
                          </div>
                          {(p.student_code || p.class_name) && (
                            <span className="text-[10px] font-normal text-slate-400">
                              {[p.student_code, formatClassName(p.class_name)].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5">
                        {abnormal ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-rose-600 dark:text-rose-300 text-sm">
                              {formatMoney(p.amount)}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-900"
                              title="Số tiền âm hoặc 0đ"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Bất thường
                            </span>
                          </div>
                        ) : (
                          <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                            {formatMoney(p.amount)}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#202a3d] text-slate-700 dark:text-[#c0cbe0]">
                          {mapPaymentMethodLabel(p.method)}
                        </span>
                      </td>
                      <td className="p-3.5 font-mono text-slate-500 dark:text-slate-400">
                        {p.payment_date ? formatDateTime(p.payment_date) : '-'}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            p.reconciliation_status === 'reconciled'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {p.reconciliation_status === 'reconciled' ? 'Đã đối soát' : 'Chờ đối soát'}
                        </span>
                        {p.receipt_number && (
                          <span className="mt-1 block font-mono text-[10px] text-slate-400">
                            {p.receipt_number}
                          </span>
                        )}
                        {p.external_reference && (
                          <span className="block font-mono text-[10px] text-blue-600 dark:text-blue-400">
                            Ref: {p.external_reference}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-slate-600 dark:text-[#c0cbe0]">
                        <div>{p.content || '-'}</div>
                        {abnormal && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-300 italic mt-0.5">
                            * Giao dịch bất thường được giữ nguyên theo yêu cầu đối soát
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-right print:hidden whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedPayment(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition cursor-pointer"
                          title="In biên lai"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>In biên lai</span>
                        </button>
                        {canManageTuition && p.reconciliation_status !== 'reconciled' && (
                          <button
                            type="button"
                            disabled={reconcilingId === p.id}
                            onClick={() => setReconcileTarget(p)}
                            className="ml-1 inline-flex items-center gap-1 rounded bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-300 dark:hover:bg-amber-900/50 cursor-pointer disabled:opacity-50"
                            title="Đối soát giao dịch"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${reconcilingId === p.id ? 'animate-spin' : ''}`} />
                            <span>Đối soát</span>
                          </button>
                        )}
                        {canManageTuition && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={`Hủy giao dịch #${p.id}`}
                            title="Hủy giao dịch thanh toán"
                            className="ml-1 inline-flex items-center rounded bg-rose-50 p-1.5 text-rose-600 transition hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:hover:bg-rose-900/50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PaginationBar
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        totalItems={pagination.totalItems}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
        itemLabel="giao dịch"
      />

      {selectedPayment && (
        <ReceiptModal
          payment={selectedPayment}
          onClose={() => setSelectedPayment(null)}
        />
      )}

      <PaymentReconcileModal
        payment={reconcileTarget}
        submitting={reconcilingId !== null}
        onClose={() => setReconcileTarget(null)}
        onConfirm={handleConfirmReconcile}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeletePayment()}
        title="Xác nhận hủy giao dịch thanh toán?"
        message={
          deleteTarget
            ? `Giao dịch #${deleteTarget.id} (${formatMoney(deleteTarget.amount)} — ${deleteTarget.student_name || `HS #${deleteTarget.student_id}`}) sẽ bị hủy và công nợ hóa đơn sẽ tự động tính lại.`
            : ''
        }
        confirmText={deleting ? 'Đang hủy...' : 'Hủy giao dịch'}
        isDestructive
      />
    </div>
  );
};
