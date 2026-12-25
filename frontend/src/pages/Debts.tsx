import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Receipt,
  Search,
  FileSpreadsheet,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  CheckSquare,
  CreditCard,
  BellRing,
  Copy,
  MessageCircle,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { TuitionInvoice } from '../types';
import { useToast } from '../components/useToast';
import { PaginationBar } from '../components/PaginationBar';
import { Modal } from '../components/Modal';
import { useClientPagination } from '../hooks/useClientPagination';
import { usePermissions } from '../utils/permissions';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  buildTuitionReminderText,
  buildZaloChatUrl,
  copyAndOpenZaloChat,
  formatZaloActionFeedback,
} from '../utils/parentContact';
import { formatClassName, formatDate } from '../utils/formatters';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';

const formatPeriod = (period?: string | null) => {
  if (!period) return '-';
  const [year, month] = period.split('-');
  return year && month ? `${month}/${year}` : period;
};

const ALLOWED_DEBT_STATUS_PARAMS = new Set(['all', 'overdue', 'unpaid', 'partial']);

export const Debts: React.FC = () => {
  const [searchParams] = useSearchParams();
  const statusParam = searchParams.get('status');
  const periodParam = searchParams.get('period');

  const { toast } = useToast();
  const { can } = usePermissions();
  const canManageTuition = can('MANAGE_TUITION');
  const [invoices, setInvoices] = useState<TuitionInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [filterClassId, setFilterClassId] = useState('all');
  const [filterPeriod, setFilterPeriod] = useState(() => periodParam || 'all');
  const [filterStatus, setFilterStatus] = useState(() =>
    statusParam && ALLOWED_DEBT_STATUS_PARAMS.has(statusParam) ? statusParam : 'all',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isBulkPayModalOpen, setIsBulkPayModalOpen] = useState(false);
  const [bulkPayMethod, setBulkPayMethod] = useState<'cash' | 'transfer'>('cash');
  const [bulkPayNotes, setBulkPayNotes] = useState('');
  const [isSubmittingBulkPay, setIsSubmittingBulkPay] = useState(false);
  const [isGeneratingReminders, setIsGeneratingReminders] = useState(false);
  const mountedRef = useRef(true);
  const requestGenRef = useRef(0);

  useEffect(() => {
    if (statusParam && ALLOWED_DEBT_STATUS_PARAMS.has(statusParam)) {
      setFilterStatus(statusParam);
    }
  }, [statusParam]);

  useEffect(() => {
    if (periodParam) {
      setFilterPeriod(periodParam);
    }
  }, [periodParam]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestGenRef.current += 1;
    };
  }, []);

  const loadData = useCallback(async () => {
    const reqId = ++requestGenRef.current;
    try {
      setLoading(true);
      setLoadError(null);
      const invRes = await api.tuition.getDebts({ limit: 2000 });
      if (!mountedRef.current || requestGenRef.current !== reqId) return;
      setInvoices(Array.isArray(invRes) ? invRes : []);
    } catch (err: unknown) {
      if (!mountedRef.current || requestGenRef.current !== reqId) return;
      const msg = err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu công nợ';
      setLoadError(msg);
      toast(msg, 'error');
    } finally {
      if (mountedRef.current && requestGenRef.current === reqId) {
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

  const getDebtStatus = (invoice: TuitionInvoice) => {
    if (invoice.status === 'overdue') return 'overdue';
    return Number(invoice.total_paid || 0) > 0 ? 'partial' : 'unpaid';
  };

  const classOptions = useMemo(() => {
    const map = new Map<number, { id: number; name: string }>();
    for (const inv of invoices) {
      if (inv.class_id && !map.has(inv.class_id)) {
        map.set(inv.class_id, {
          id: inv.class_id,
          name: inv.class_name || `Lớp #${inv.class_id}`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [invoices]);

  const periodOptions = useMemo(() => {
    return Array.from(new Set(invoices.map((invoice) => invoice.period))).sort((a, b) =>
      b.localeCompare(a),
    );
  }, [invoices]);

  const normalizedSearch = useMemo(() => normalizeVietnameseSearch(searchQuery), [searchQuery]);

  const debtInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const hasDebt = Number(inv.remaining || 0) > 0;
      const matchesClass = filterClassId === 'all' || String(inv.class_id) === filterClassId;
      const matchesPeriod = filterPeriod === 'all' || inv.period === filterPeriod;
      const matchesStatus = filterStatus === 'all' || getDebtStatus(inv) === filterStatus;
      const matchesSearch =
        !normalizedSearch ||
        matchesVietnameseSearch(
          [
            inv.student_name,
            inv.student_code,
            inv.parent_phone,
            inv.class_name,
            formatClassName(inv.class_name),
            inv.period,
          ]
            .filter(Boolean)
            .join(' '),
          normalizedSearch,
        );

      return hasDebt && matchesClass && matchesPeriod && matchesStatus && matchesSearch;
    });
  }, [invoices, filterClassId, filterPeriod, filterStatus, normalizedSearch]);

  const pagination = useClientPagination(
    debtInvoices,
    `${filterClassId}|${filterPeriod}|${filterStatus}|${searchQuery}`,
    25,
  );

  // Drop selected IDs that are no longer in current debt invoices list
  useEffect(() => {
    const validIds = new Set(invoices.map((i) => i.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<number>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [invoices]);

  const selectedInvoices = useMemo(
    () => invoices.filter((inv) => selectedIds.has(inv.id)),
    [invoices, selectedIds],
  );
  const selectedTotalRemaining = useMemo(
    () => selectedInvoices.reduce((sum, inv) => sum + Number(inv.remaining || 0), 0),
    [selectedInvoices],
  );
  const overdueInvoicesAll = useMemo(
    () => invoices.filter((inv) => Number(inv.remaining || 0) > 0 && getDebtStatus(inv) === 'overdue'),
    [invoices],
  );
  const areAllFilteredSelected =
    debtInvoices.length > 0 && debtInvoices.every((inv) => selectedIds.has(inv.id));

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (areAllFilteredSelected) {
        debtInvoices.forEach((inv) => next.delete(inv.id));
      } else {
        debtInvoices.forEach((inv) => next.add(inv.id));
      }
      return next;
    });
  };

  const handleSelectAllOverdue = () => {
    if (overdueInvoicesAll.length === 0) return;
    setFilterStatus('overdue');
    setSelectedIds(new Set(overdueInvoicesAll.map((inv) => inv.id)));
  };

  const handleBulkCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTuition || isSubmittingBulkPay || selectedInvoices.length === 0) return;
    try {
      setIsSubmittingBulkPay(true);
      const res = await api.tuition.recordBulkInvoicePayments({
        invoice_ids: selectedInvoices.map((inv) => inv.id),
        method: bulkPayMethod,
        notes: bulkPayNotes.trim() || undefined,
      });
      if (!mountedRef.current) return;
      setIsBulkPayModalOpen(false);
      setBulkPayNotes('');
      setSelectedIds(new Set());
      toast(
        `Đã thu xong ${res.paid_invoices_count} hóa đơn (${new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(res.total_amount)}).`,
        'success',
      );
      window.dispatchEvent(new CustomEvent('tuition-updated'));
      window.dispatchEvent(new Event('notifications-updated'));
      await loadData();
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Lỗi thu công nợ hàng loạt.', 'error');
      }
    } finally {
      if (mountedRef.current) setIsSubmittingBulkPay(false);
    }
  };

  const handleGenerateDebtReminders = async () => {
    if (!canManageTuition || isGeneratingReminders) return;
    try {
      setIsGeneratingReminders(true);
      const res = await api.tuition.generateReminders({ channels: 'in_app' });
      if (!mountedRef.current) return;
      const created = Number(res?.created_count ?? res?.generated_count ?? 0);
      toast(
        created > 0
          ? `Đã tạo ${created} nhắc nợ trong hệ thống.`
          : 'Các nhắc nợ quá hạn/đến hạn hiện tại đã được tạo trước đó.',
        'success',
      );
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Không thể tạo nhắc nợ hàng loạt.', 'error');
      }
    } finally {
      if (mountedRef.current) setIsGeneratingReminders(false);
    }
  };

  const handleCopyReminderSummary = async () => {
    const targets = selectedInvoices.length > 0 ? selectedInvoices : debtInvoices;
    if (targets.length === 0) return;
    const lines = targets.map((inv, idx) =>
      `${idx + 1}. ${inv.student_name || `HS #${inv.student_id}`} (${formatClassName(inv.class_name) || ''}, kỳ ${formatPeriod(inv.period)}): còn nợ ${new Intl.NumberFormat('vi-VN').format(Number(inv.remaining || 0))} đ${inv.parent_phone ? ` - SĐT: ${inv.parent_phone}` : ''}`,
    );
    try {
      await copyTextToClipboard(`Danh sách nhắc học phí (${targets.length} khoản):\n${lines.join('\n')}`);
      toast(`Đã sao chép danh sách nhắc nợ (${targets.length} khoản).`, 'success');
    } catch {
      toast('Không thể sao chép vào Clipboard.', 'error');
    }
  };

  const handleSendDebtZalo = async (inv: TuitionInvoice) => {
    const studentName = inv.student_name || `HS #${inv.student_id}`;
    const baseText = buildTuitionReminderText({
      studentName,
      studentCode: inv.student_code || `HS${inv.student_id}`,
      totalDebt: Number(inv.remaining || 0),
      unpaidCount: 1,
    });
    const periodPart = `Kỳ ${formatPeriod(inv.period)}${inv.due_date ? ` · Hạn đóng: ${formatDate(inv.due_date)}` : ''}`;
    const text = `${baseText} (${periodPart})`;
    const result = await copyAndOpenZaloChat(text, inv.parent_phone);
    const feedback = formatZaloActionFeedback(result, `phụ huynh em ${studentName}`, inv.parent_phone);
    toast(feedback.message, feedback.type);
  };

  const formatMoney = (val: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

  const handleExport = async () => {
    if (exporting) return;
    if (debtInvoices.length === 0) {
      toast('Không có khoản nợ nào để xuất Excel.', 'info');
      return;
    }
    try {
      setExporting(true);
      const data = debtInvoices.map((inv) => ({
        'Mã HS': inv.student_code || '',
        'Học sinh': inv.student_name || `HS #${inv.student_id}`,
        'Lớp học': formatClassName(inv.class_name) || '',
        'SĐT Phụ huynh': inv.parent_phone || '',
        'Kỳ nợ': formatPeriod(inv.period),
        'Tổng phải thu': Number(inv.total_due || 0),
        'Đã đóng': Number(inv.total_paid || 0),
        'Còn nợ (VNĐ)': Number(inv.remaining || 0),
        'Hạn đóng': formatDate(inv.due_date) || '',
        'Trạng thái':
          getDebtStatus(inv) === 'overdue'
            ? 'Quá hạn'
            : getDebtStatus(inv) === 'partial'
            ? 'Đã đóng một phần'
            : 'Chưa thanh toán',
      }));
      const { exportRowsToXlsx } = await import('../utils/excelExport');
      await exportRowsToXlsx(data, 'danh-sach-cong-no.xlsx', 'CongNo');
      if (mountedRef.current) {
        toast(`Đã xuất ${data.length} khoản công nợ sang file Excel!`, 'success');
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Xuất Excel công nợ thất bại.', 'error');
      }
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const totalDebt = debtInvoices.reduce((sum, i) => sum + Number(i.remaining || 0), 0);
  const overdueDebt = debtInvoices
    .filter((i) => getDebtStatus(i) === 'overdue')
    .reduce((sum, i) => sum + Number(i.remaining || 0), 0);

  const currentPeriod = (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  })();
  const currentPeriodDebt = invoices
    .filter((invoice) => invoice.period === currentPeriod)
    .reduce((sum, invoice) => sum + Number(invoice.remaining || 0), 0);
  const showCollectionReminder = new Date().getDate() >= 20 && currentPeriodDebt > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-rose-600" />
            Theo dõi & Quản lý Công nợ
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageTuition && overdueInvoicesAll.length > 0 && (
            <button
              type="button"
              onClick={handleSelectAllOverdue}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
            >
              <CheckSquare className="w-4 h-4" />
              <span>Chọn {overdueInvoicesAll.length} hóa đơn quá hạn</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting || loading || debtInvoices.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel công nợ'}</span>
          </button>
        </div>
      </div>

      {loadError && !loading && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>Không thể tải dữ liệu công nợ: {loadError}</span>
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

      {showCollectionReminder && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-amber-900 dark:text-amber-200 shadow-xs">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="text-xs">
            <div className="font-bold">Đã đến thời điểm nhắc thu học phí tháng này</div>
            <div className="mt-0.5 text-amber-800 dark:text-amber-300/90">
              Còn {formatMoney(currentPeriodDebt)} cần thu. Hạn thu là ngày cuối tháng.
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#aab8d0]">Tổng công nợ hiện tại</span>
          <p className="text-2xl font-black text-rose-600 dark:text-rose-300 mt-1">{formatMoney(totalDebt)}</p>
          <p className="text-[11px] text-slate-400 mt-1">{debtInvoices.length} khoản nợ</p>
        </div>

        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#aab8d0]">Nợ quá hạn cần xử lý</span>
          <p className="text-2xl font-black text-red-700 dark:text-rose-300 mt-1">{formatMoney(overdueDebt)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Đã quá ngày hẹn nộp</p>
        </div>

        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#aab8d0]">Học sinh chưa hoàn thành</span>
          <p className="text-2xl font-black text-slate-900 dark:text-indigo-50 mt-1">
            {new Set(debtInvoices.map((i) => i.student_id)).size} em
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Cần gửi thông báo nhắc học phí</p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-3 shadow-xs flex flex-col items-stretch gap-3 text-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full items-center gap-2 sm:max-w-sm sm:flex-1">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            aria-label="Tìm kiếm công nợ"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên/mã HS, SĐT, lớp học..."
            className="w-full p-1.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] text-slate-900 dark:text-slate-100 rounded-xl focus:outline-hidden"
          />
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <select
            aria-label="Lọc công nợ theo lớp"
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            className="w-full min-w-0 flex-1 p-1.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] text-slate-800 dark:text-slate-100 rounded-xl sm:w-auto sm:flex-none"
          >
            <option value="all">Tất cả các lớp</option>
            {classOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassName(c.name)}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc công nợ theo kỳ học phí"
            value={filterPeriod}
            onChange={(e) => setFilterPeriod(e.target.value)}
            className="w-full min-w-0 flex-1 p-1.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] text-slate-800 dark:text-slate-100 rounded-xl sm:w-auto sm:flex-none"
          >
            <option value="all">Tất cả kỳ học phí</option>
            {periodOptions.map((period) => (
              <option key={period} value={period}>
                {formatPeriod(period)}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc công nợ theo trạng thái"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full min-w-0 flex-1 p-1.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] text-slate-800 dark:text-slate-100 rounded-xl sm:w-auto sm:flex-none"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="unpaid">Chưa thanh toán</option>
            <option value="partial">Đã đóng một phần</option>
            <option value="overdue">Quá hạn</option>
          </select>
        </div>
      </div>

      {/* Debt Table */}
      {selectedInvoices.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/90 px-4 py-3 text-xs text-slate-800 shadow-xs dark:border-blue-800/60 dark:bg-blue-950/35 dark:text-slate-100">
          <div className="flex items-center gap-2 font-bold">
            <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>
              Đã chọn {selectedInvoices.length} hóa đơn ({formatMoney(selectedTotalRemaining)})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageTuition && (
              <>
                <button
                  type="button"
                  onClick={() => setIsBulkPayModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 transition cursor-pointer shadow-xs"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  Thu tiền hàng loạt
                </button>
                <button
                  type="button"
                  disabled={isGeneratingReminders}
                  onClick={() => void handleGenerateDebtReminders()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700 disabled:opacity-50 transition cursor-pointer shadow-xs"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  {isGeneratingReminders ? 'Đang tạo nhắc nợ...' : 'Tạo nhắc nợ hàng loạt'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleCopyReminderSummary()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer dark:border-[#34415e] dark:bg-[#1b2740] dark:text-slate-200"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy danh sách nhắc nợ
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="text-center py-20 text-xs text-slate-400">Đang tải dữ liệu công nợ...</div>
        ) : loadError ? (
          <div className="text-center py-16 text-xs text-rose-500">
            Không thể hiển thị công nợ do lỗi tải dữ liệu. Vui lòng bấm Thử lại.
          </div>
        ) : debtInvoices.length === 0 ? (
          <div className="text-center py-16 text-xs text-slate-400">
            {invoices.length === 0
              ? 'Tuyệt vời! Hiện tại không có khoản nợ học phí nào.'
              : 'Không có khoản công nợ nào khớp với bộ lọc đang chọn.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#202a3d] border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500">
                <tr>
                  <th className="p-3.5 w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả khoản nợ đang lọc"
                      checked={areAllFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </th>
                  <th className="p-3.5">Học sinh</th>
                  <th className="p-3.5">Lớp học</th>
                  <th className="p-3.5">SĐT Phụ huynh</th>
                  <th className="p-3.5">Kỳ học phí</th>
                  <th className="p-3.5">Tổng phải nộp</th>
                  <th className="p-3.5">Đã nộp</th>
                  <th className="p-3.5">Số tiền còn nợ</th>
                  <th className="p-3.5">Hạn đóng</th>
                  <th className="p-3.5">Trạng thái</th>
                  <th className="p-3.5 text-right">Nhắn Zalo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
                {pagination.paginatedItems.map((inv) => (
                  <tr key={inv.id} className={`hover:bg-slate-50/80 dark:hover:bg-[#2a3550]/40 ${selectedIds.has(inv.id) ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''}`}>
                    <td className="p-3.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Chọn hóa đơn của ${inv.student_name || `HS #${inv.student_id}`}`}
                        checked={selectedIds.has(inv.id)}
                        onChange={() => toggleSelectOne(inv.id)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </td>
                    <td className="p-3.5 font-bold text-slate-900 dark:text-indigo-50">
                      <div>{inv.student_name || `HS #${inv.student_id}`}</div>
                      {inv.student_code && (
                        <div className="text-[10px] font-normal text-slate-400">{inv.student_code}</div>
                      )}
                    </td>
                    <td className="p-3.5 text-slate-600 dark:text-[#c0cbe0]">
                      {inv.class_name ? formatClassName(inv.class_name) : `Lớp #${inv.class_id}`}
                    </td>
                    <td className="p-3.5 font-mono text-slate-600 dark:text-[#c0cbe0]">
                      {inv.parent_phone || '-'}
                    </td>
                    <td className="p-3.5 font-bold text-blue-600 dark:text-blue-400">
                      {formatPeriod(inv.period)}
                    </td>
                    <td className="p-3.5 font-semibold text-slate-800 dark:text-[#d8e0ef]">
                      {formatMoney(inv.total_due)}
                    </td>
                    <td className="p-3.5 font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatMoney(inv.total_paid)}
                    </td>
                    <td className="p-3.5 font-black text-rose-600 dark:text-rose-400 text-sm">
                      {formatMoney(inv.remaining)}
                    </td>
                    <td className="p-3.5 font-mono text-slate-500 dark:text-slate-400">
                      {formatDate(inv.due_date) || '-'}
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          getDebtStatus(inv) === 'overdue'
                            ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 font-black'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {getDebtStatus(inv) === 'overdue'
                          ? 'Quá hạn'
                          : getDebtStatus(inv) === 'partial'
                          ? 'Đã đóng một phần'
                          : 'Chưa thanh toán'}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      {(() => {
                        const hasZalo = Boolean(buildZaloChatUrl(inv.parent_phone));
                        const tooltip = hasZalo
                          ? `Sao chép nhắc nợ & mở Zalo (${inv.parent_phone})`
                          : 'Chưa có SĐT phụ huynh — bấm để sao chép nội dung nhắc nợ';
                        return (
                          <button
                            type="button"
                            onClick={() => void handleSendDebtZalo(inv)}
                            title={tooltip}
                            aria-label={tooltip}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                              hasZalo
                                ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-[#34415e] dark:bg-[#1b2740] dark:text-[#aab8d0] dark:hover:bg-[#243354]'
                            }`}
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Zalo</span>
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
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
        itemLabel="khoản nợ"
      />

      <Modal
        isOpen={isBulkPayModalOpen}
        onClose={() => !isSubmittingBulkPay && setIsBulkPayModalOpen(false)}
        disableClose={isSubmittingBulkPay}
        ariaLabel="Xác nhận thu công nợ hàng loạt"
        panelClassName="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#34415e] dark:bg-[#141a28]"
      >
        <form onSubmit={(e) => void handleBulkCollectSubmit(e)} className="space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-[#34415e]">
            <h3 className="text-sm font-black text-slate-900 dark:text-indigo-50">
              Thu tiền hàng loạt ({selectedInvoices.length} hóa đơn)
            </h3>
            <button
              type="button"
              disabled={isSubmittingBulkPay}
              onClick={() => setIsBulkPayModalOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-[#202a3d]"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#202a3d]">
            <div className="text-slate-500 dark:text-slate-400">Tổng số tiền sẽ thu đủ 100% dư nợ còn lại:</div>
            <div className="mt-1 text-lg font-black text-blue-600 dark:text-blue-400">
              {formatMoney(selectedTotalRemaining)}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-bold text-slate-700 dark:text-slate-200">
              Phương thức thanh toán
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBulkPayMethod('cash')}
                className={`rounded-xl border px-3 py-2 font-bold transition cursor-pointer ${
                  bulkPayMethod === 'cash'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 text-slate-600 dark:border-[#34415e] dark:text-slate-300'
                }`}
              >
                Tiền mặt
              </button>
              <button
                type="button"
                onClick={() => setBulkPayMethod('transfer')}
                className={`rounded-xl border px-3 py-2 font-bold transition cursor-pointer ${
                  bulkPayMethod === 'transfer'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 text-slate-600 dark:border-[#34415e] dark:text-slate-300'
                }`}
              >
                Chuyển khoản
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="bulk-debt-notes" className="mb-1.5 block font-bold text-slate-700 dark:text-slate-200">
              Ghi chú giao dịch (tùy chọn)
            </label>
            <input
              id="bulk-debt-notes"
              type="text"
              value={bulkPayNotes}
              onChange={(e) => setBulkPayNotes(e.target.value)}
              placeholder="VD: Thu công nợ quá hạn đợt 1"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:outline-hidden dark:border-[#34415e] dark:bg-[#202a3d] dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSubmittingBulkPay}
              onClick={() => setIsBulkPayModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 dark:border-[#34415e] dark:text-slate-300 dark:hover:bg-[#202a3d] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmittingBulkPay}
              className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {isSubmittingBulkPay ? 'Đang ghi nhận...' : 'Xác nhận thu tiền'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
