import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  AlertCircle,
  Search,
  Trash2,
  Users,
  Layers,
  HandCoins,
  CreditCard,
  BellRing,
  MessageSquareText,
  Pencil,
  Receipt,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { api } from '../api/client';
import { fetchAllPages } from '../utils/pagination';
import { useRowSelection } from '../hooks/useRowSelection';
import { useClientPagination } from '../hooks/useClientPagination';
import { useColumnWidths, useTableContainerWidth } from '../hooks/useColumnWidths';
import { formatClassName, formatDate } from '../utils/formatters';
import { usePermissions } from '../utils/permissions';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';
import { copyTextToClipboard } from '../utils/clipboard';
import { copyAndOpenZaloChat, formatZaloActionFeedback } from '../utils/parentContact';
import { FilterDropdown } from '../components/FilterDropdown';
import { MonthPicker } from '../components/MonthPicker';
import { MultiSelectOption, MultiSelectSection } from '../components/MultiSelectFilter';
import { PaginationBar } from '../components/PaginationBar';
import { SortDirection, SortDropdown } from '../components/SortDropdown';
import { ResizableTableHeader } from '../components/ResizableTableHeader';
import { ZaloTuitionReminderPanel } from '../components/ZaloTuitionReminderPanel';
import { ConfirmModal } from '../components/ConfirmModal';
import { useToast } from '../components/useToast';

import {
  ClassItem,
  StudentSummaryItem,
  TuitionSortField,
  StudentSummaryColumnKey,
  InvoiceColumnKey,
  TuitionMessageTemplate,
  TUITION_SORT_OPTIONS,
  SUMMARY_COLUMN_WIDTHS,
  INVOICE_COLUMN_WIDTHS,
  SUMMARY_COLUMN_WIDTH_STORAGE_KEY,
  INVOICE_COLUMN_WIDTH_STORAGE_KEY,
  getCurrentPeriod,
  getPeriodEndDate,
  formatPeriod,
  buildTuitionNotice,
  buildPaymentConfirmationMessage,
  buildTransferInfo,
  renderTuitionTemplate,
} from '../features/tuition/tuitionUtils';
import { OrganizationSettings, TuitionInvoice } from '../types';
import {
  BulkInvoiceModal,
  BulkNoticeModal,
  BulkPaymentModal,
  BulkVoidPaymentModal,
  PaymentModal,
  TuitionDetailModal,
  TuitionNoticeModal,
} from '../features/tuition/TuitionModals';
import { InvoiceAdjustModal } from '../features/tuition/InvoiceAdjustModal';

export function Tuition() {
  const { can, canManageTuition } = usePermissions();
  const canViewAcademic = can('VIEW_ACADEMIC');
  const [viewMode, setViewMode] = useState<'student_summary' | 'invoices'>('student_summary');
  const [invoices, setInvoices] = useState<any[]>([]);
  const [studentSummaries, setStudentSummaries] = useState<StudentSummaryItem[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [selectedPeriod, setSelectedPeriod] = useState(getCurrentPeriod);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<number[]>([]);
  const [selectedGrades, setSelectedGrades] = useState<number[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [sortField, setSortField] = useState<TuitionSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const { getWidth: getSummaryStoredWidth, startResize: startSummaryResize } = useColumnWidths(
    SUMMARY_COLUMN_WIDTH_STORAGE_KEY,
    SUMMARY_COLUMN_WIDTHS,
  );
  const { getWidth: getInvoiceStoredWidth, startResize: startInvoiceResize } = useColumnWidths(
    INVOICE_COLUMN_WIDTH_STORAGE_KEY,
    INVOICE_COLUMN_WIDTHS,
  );
  const { containerRef: summaryTableContainerRef, containerWidth: summaryContainerWidth } = useTableContainerWidth();
  const { containerRef: invoiceTableContainerRef, containerWidth: invoiceContainerWidth } = useTableContainerWidth();

  // Modals
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState<StudentSummaryItem | null>(null);
  const [noticeStudent, setNoticeStudent] = useState<StudentSummaryItem | null>(null);
  const [noticeDraft, setNoticeDraft] = useState('');
  const [noticeCopied, setNoticeCopied] = useState(false);
  const [messageTemplates, setMessageTemplates] = useState<TuitionMessageTemplate[]>([]);
  const [organizationSettings, setOrganizationSettings] = useState<OrganizationSettings | null>(null);
  const [selectedMessageTemplateId, setSelectedMessageTemplateId] = useState<number | ''>('');
  const [noticeHistory, setNoticeHistory] = useState<any[]>([]);
  const [showNoticeHistory, setShowNoticeHistory] = useState(false);
  const [noticeSaving, setNoticeSaving] = useState(false);
  const [noticeHistoryId, setNoticeHistoryId] = useState<number | null>(null);
  const [selectedNoticeStudentIds, setSelectedNoticeStudentIds] = useState<number[]>([]);
  const [showBulkNoticeModal, setShowBulkNoticeModal] = useState(false);
  const [bulkNoticeTemplateId, setBulkNoticeTemplateId] = useState<number | ''>('');
  const [bulkNoticeDrafts, setBulkNoticeDrafts] = useState<Record<number, string>>({});
  const [bulkNoticeCopying, setBulkNoticeCopying] = useState(false);
  const [adjustInvoiceTarget, setAdjustInvoiceTarget] = useState<TuitionInvoice | null>(null);
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [showChargeDetails, setShowChargeDetails] = useState(false);
  const [isDetailFullscreen, setIsDetailFullscreen] = useState(false);
  const [selectedStudentForPay, setSelectedStudentForPay] = useState<StudentSummaryItem | null>(null);
  const [selectedInvoiceForPay, setSelectedInvoiceForPay] = useState<any | null>(null);

  useEffect(() => {
    if (!showDetailModal) setIsDetailFullscreen(false);
  }, [showDetailModal]);

  // Bulk modal state
  const [bulkPeriod, setBulkPeriod] = useState(getCurrentPeriod);
  const [bulkClassId, setBulkClassId] = useState<number | ''>('');
  const [bulkBaseAmount, setBulkBaseAmount] = useState<number | ''>('');
  const [bulkDueDate, setBulkDueDate] = useState(() => getPeriodEndDate(getCurrentPeriod()));
  const [bulkNotes] = useState('');
  // Chế độ chốt học phí: '' = chuẩn (đến hôm nay), 20 = chốt ngày 20 (cả tháng)
  const [bulkCutoffDay, setBulkCutoffDay] = useState<number | ''>(20);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<any>(null);
  const [bulkCreating, setBulkCreating] = useState(false);

  const selectedBulkClass = useMemo(() => {
    if (!bulkClassId) return null;
    return classes.find((c) => c.id === bulkClassId) || null;
  }, [bulkClassId, classes]);

  const bulkFeeLabel = useMemo(() => {
    if (!selectedBulkClass) return 'Mức học phí / Đơn giá (VNĐ)';
    if (selectedBulkClass.fee_type === 'per_session') return 'Đơn giá mỗi buổi';
    if (selectedBulkClass.fee_type === 'per_period') return 'Đơn giá mỗi tiết';
    return 'Mức học phí tháng';
  }, [selectedBulkClass]);

  // Payment form state
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState('transfer');
  const [payContent, setPayContent] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  // TASK-04: sau khi thu tiền thành công, PaymentModal chuyển sang màn xác nhận
  // kèm nút sao chép tin nhắn gửi phụ huynh
  const [paySuccess, setPaySuccess] = useState(false);
  const [showBulkPayModal, setShowBulkPayModal] = useState(false);
  const [bulkPayMethod, setBulkPayMethod] = useState('transfer');
  const [bulkPayNotes, setBulkPayNotes] = useState('');
  const [bulkPaySubmitting, setBulkPaySubmitting] = useState(false);
  const [voidTargets, setVoidTargets] = useState<StudentSummaryItem[]>([]);
  const [bulkVoidReason, setBulkVoidReason] = useState('');
  const [bulkVoidSubmitting, setBulkVoidSubmitting] = useState(false);
  const [reminderGenerating, setReminderGenerating] = useState(false);

  // Toast & confirmation dialog
  const { toast } = useToast();
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const syncPeriodPromisesRef = useRef<Map<string, Promise<void>>>(new Map());
  const mountedRef = useRef(false);
  const fetchGeneration = useRef(0);
  const actionGeneration = useRef(0);
  const paySubmittingRef = useRef(false);
  const bulkPaySubmittingRef = useRef(false);
  const bulkVoidSubmittingRef = useRef(false);
  const bulkCreatingRef = useRef(false);
  const reminderGeneratingRef = useRef(false);
  const bulkNoticeCopyingRef = useRef(false);
  const adjustSubmittingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      fetchGeneration.current += 1;
      actionGeneration.current += 1;
    };
  }, []);

  const loadNoticeTools = useCallback(async () => {
    try {
      const [templates, history] = await Promise.all([
        api.tuition.listMessageTemplates(),
        api.tuition.listNoticeHistory({ period: selectedPeriod, limit: 30 }),
      ]);
      if (!mountedRef.current) return;
      setMessageTemplates(templates || []);
      setNoticeHistory(history || []);
    } catch (error: any) {
      if (mountedRef.current) {
        toast(error.message || 'Không thể tải mẫu và lịch sử báo phí.', 'error');
      }
    }
  }, [selectedPeriod, toast]);

  useEffect(() => {
    void loadNoticeTools();
  }, [loadNoticeTools]);

  useEffect(() => {
    const loadOrgSettings = async () => {
      try {
        const org = await api.settings.getOrganization();
        if (mountedRef.current) setOrganizationSettings(org);
      } catch {
        // Fallback transfer message handles missing settings cleanly.
      }
    };
    void loadOrgSettings();
  }, []);

  // Row selection for Invoices view
  const {
    selectedIds,
    handleRowClick,
    handleSelectAll,
    clearSelection,
    isAllSelected,
    isSomeSelected
  } = useRowSelection<any>();

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setDebouncedSearchQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    clearSelection();
    setSelectedNoticeStudentIds([]);
  }, [selectedPeriod, searchQuery, selectedClassIds, selectedGrades, selectedStatuses, viewMode, clearSelection]);

  const fetchData = useCallback(async () => {
    if (!mountedRef.current) return;

    const requestId = ++fetchGeneration.current;
    const isCurrentRequest = () => mountedRef.current && fetchGeneration.current === requestId;

    try {
      setLoading(true);
      setLoadError(null);
      if (canManageTuition && selectedPeriod) {
        let syncPromise = syncPeriodPromisesRef.current.get(selectedPeriod);
        if (!syncPromise) {
          syncPromise = api.tuition
            .syncPeriod({ period: selectedPeriod })
            .then(() => undefined)
            .catch(() => {
              syncPeriodPromisesRef.current.delete(selectedPeriod);
            });
          syncPeriodPromisesRef.current.set(selectedPeriod, syncPromise);
        }
        await syncPromise;
      }
      const [invoiceResult, classResult, summaryResult, studentResult] = await Promise.allSettled([
        api.tuition.listInvoices({
          period: selectedPeriod,
        }),
        canViewAcademic
          ? fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit }))
          : Promise.resolve([]),
        api.tuition.getStudentsSummary({
          period: selectedPeriod,
          search: debouncedSearchQuery || undefined,
        }),
        canViewAcademic
          ? fetchAllPages(({ skip, limit }) =>
              api.students.list({ skip, limit, search: debouncedSearchQuery || undefined }),
            )
          : Promise.resolve([]),
      ]);
      if (summaryResult.status === 'rejected') {
        throw summaryResult.reason;
      }
      if (!isCurrentRequest()) return;

      const sumRes = summaryResult.value || [];
      const fallbackInvoices = sumRes.flatMap((summary) => (
        (summary.invoices || []).map((invoice: any) => ({
          ...invoice,
          student_id: summary.student_id,
          student_name: summary.student_name,
          student_code: summary.student_code,
        }))
      ));
      const fallbackClasses = sumRes.flatMap((summary) => summary.classes || [])
        .filter((item: ClassItem, index: number, items: ClassItem[]) => items.findIndex((candidate) => candidate.id === item.id) === index);

      setInvoices(invoiceResult.status === 'fulfilled' ? (invoiceResult.value || []) : fallbackInvoices);
      setClasses(
        canViewAcademic && classResult.status === 'fulfilled'
          ? (classResult.value || [])
          : fallbackClasses,
      );
      // Khối của bảng Học phí phải lấy từ bảng Học sinh, không suy ra từ lớp học.
      const studentGradeById = new Map<number, number | null>(
        (canViewAcademic && studentResult.status === 'fulfilled' ? (studentResult.value || []) : []).map((student) => [student.id, student.grade ?? null]),
      );
      setStudentSummaries(sumRes.map((summary) => ({
        ...summary,
        grade: studentGradeById.get(summary.student_id) ?? summary.grade ?? null,
      })));
    } catch (err: any) {
      if (isCurrentRequest()) {
        const message = err.message || 'Không thể tải dữ liệu học phí';
        setLoadError(message);
        toast(message, 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
      }
    }
  }, [canManageTuition, canViewAcademic, debouncedSearchQuery, selectedPeriod, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Attendance updates can change the amount and create the current month's
  // invoice while the tuition screen is already open.
  useEffect(() => {
    const handleAttendanceUpdated = () => {
      void fetchData();
    };
    window.addEventListener('attendance-updated', handleAttendanceUpdated);
    return () => window.removeEventListener('attendance-updated', handleAttendanceUpdated);
  }, [fetchData]);

  const openTuitionNotice = (student: StudentSummaryItem) => {
    const defaultTemplate = messageTemplates.find((template) => template.is_default && template.category === 'tuition')
      || messageTemplates.find((template) => template.is_default)
      || messageTemplates[0];
    setNoticeStudent(student);
    setSelectedMessageTemplateId(defaultTemplate?.id || '');
    const transferInfo = buildTransferInfo(organizationSettings, student, selectedPeriod);
    setNoticeDraft(
      defaultTemplate
        ? renderTuitionTemplate(defaultTemplate.content, student, selectedPeriod, { thong_tin_chuyen_khoan: transferInfo })
        : buildTuitionNotice(student, selectedPeriod),
    );
    setNoticeCopied(false);
    setNoticeHistoryId(null);
  };

  const handleTemplateChange = (value: string) => {
    const templateId = Number(value);
    setSelectedMessageTemplateId(Number.isFinite(templateId) && value !== '' ? templateId : '');
    const template = messageTemplates.find((item) => item.id === templateId);
    if (template && noticeStudent) {
      const transferInfo = buildTransferInfo(organizationSettings, noticeStudent, selectedPeriod);
      setNoticeDraft(renderTuitionTemplate(template.content, noticeStudent, selectedPeriod, { thong_tin_chuyen_khoan: transferInfo }));
      setNoticeCopied(false);
    } else if (noticeStudent) {
      setNoticeDraft(buildTuitionNotice(noticeStudent, selectedPeriod));
      setNoticeCopied(false);
    }
  };

  const saveNoticeHistory = async (status: 'draft' | 'copied') => {
    if (!noticeStudent || !noticeDraft.trim()) return;
    setNoticeSaving(true);
    try {
      const payload = {
        student_id: noticeStudent.student_id,
        period: selectedPeriod,
        template_id: selectedMessageTemplateId || undefined,
        content: noticeDraft,
        status,
      };
      const saved = noticeHistoryId
        ? await api.tuition.updateNoticeHistory(noticeHistoryId, { content: noticeDraft, status })
        : await api.tuition.createNoticeHistory(payload);
      setNoticeHistoryId(saved.id);
      setNoticeHistory((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      toast(status === 'copied' ? 'Đã sao chép và lưu lịch sử báo phí.' : 'Đã lưu bản nháp báo phí.', 'success');
    } catch (error: any) {
      toast(error.message || 'Không thể lưu lịch sử báo phí.', 'error');
    } finally {
      setNoticeSaving(false);
    }
  };

  const handleCopyTuitionNotice = async () => {
    try {
      await copyTextToClipboard(noticeDraft);
      setNoticeCopied(true);
      await saveNoticeHistory('copied');
    } catch {
      toast('Không thể sao chép nội dung thông báo.', 'error');
    }
  };

  // Bulk preview action
  const handlePreviewBulk = async () => {
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setPreviewLoading(true);
      const res = await api.tuition.previewBulkInvoices({
        period: bulkPeriod,
        class_id: bulkClassId ? Number(bulkClassId) : undefined,
        base_amount: bulkBaseAmount ? Number(bulkBaseAmount) : undefined,
        due_date: bulkDueDate || undefined,
        cutoff_day: bulkCutoffDay ? Number(bulkCutoffDay) : undefined
      });
      if (isCurrentAction()) {
        setBulkPreview(res);
      }
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Lỗi khi xem trước hóa đơn', 'error');
      }
    } finally {
      if (isCurrentAction()) {
        setPreviewLoading(false);
      }
    }
  };

  // Bulk create execute
  const handleExecuteBulkCreate = async () => {
    if (bulkCreatingRef.current) return;
    bulkCreatingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setBulkCreating(true);
      const res = await api.tuition.bulkCreateInvoices({
        period: bulkPeriod,
        class_id: bulkClassId ? Number(bulkClassId) : undefined,
        base_amount: bulkBaseAmount ? Number(bulkBaseAmount) : undefined,
        amount: bulkBaseAmount ? Number(bulkBaseAmount) : undefined,
        due_date: bulkDueDate || undefined,
        notes: bulkNotes || undefined,
        cutoff_day: bulkCutoffDay ? Number(bulkCutoffDay) : undefined
      });
      if (!isCurrentAction()) return;
      toast(res.message, 'success');
      setShowBulkModal(false);
      setBulkPreview(null);
      fetchData();
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Lỗi khi tạo học phí hàng loạt', 'error');
      }
    } finally {
      bulkCreatingRef.current = false;
      if (isCurrentAction()) {
        setBulkCreating(false);
      }
    }
  };

  // Open pay modal
  const openPayForStudent = (st: StudentSummaryItem) => {
    setSelectedStudentForPay(st);
    setSelectedInvoiceForPay(null);
    setPayAmount(st.total_remaining > 0 ? st.total_remaining : 0);
    setPayContent(`Thu học phí kỳ ${formatPeriod(selectedPeriod)} - ${st.student_name}`);
    setPayNotes('');
    setPaySuccess(false);
    setShowPayModal(true);
  };

  const openPayForInvoice = (inv: any) => {
    setSelectedInvoiceForPay(inv);
    const existingStudent = studentSummaries.find((s) => s.student_id === inv.student_id);
    const fallbackClass = classes.find((c) => c.id === inv.class_id);
    const st: StudentSummaryItem = existingStudent || {
      student_id: Number(inv.student_id),
      student_code: inv.student_code || `HS${inv.student_id}`,
      student_name: inv.student_name || `HS #${inv.student_id}`,
      student_phone: '',
      parent_phone: (inv as { parent_phone?: string | null }).parent_phone || '',
      grade: null,
      classes: inv.class_id
        ? [{ id: Number(inv.class_id), code: fallbackClass?.code || '', name: inv.class_name || fallbackClass?.name || `Lớp #${inv.class_id}` }]
        : [],
      invoice_count: 1,
      total_due: Number(inv.total_due || 0),
      total_paid: Number(inv.total_paid || 0),
      total_remaining: Number(inv.remaining || 0),
      overall_status: inv.status || 'unpaid',
      invoices: [inv],
    };
    setSelectedStudentForPay(st);
    setPayAmount(inv.remaining);
    setPayContent(`Thu học phí ${formatPeriod(inv.period)} - Hóa đơn #${inv.id}`);
    setPayNotes('');
    setPaySuccess(false);
    setShowPayModal(true);
  };

  // TASK-04: sao chép tin nhắn xác nhận đã nhận tiền gửi phụ huynh qua Zalo
  const handleClosePayModal = () => {
    setShowPayModal(false);
    setPaySuccess(false);
  };

  const handleCopyPaymentConfirmation = async () => {
    if (!selectedStudentForPay) return;
    const paidAmount = Number(payAmount || 0);
    const message = buildPaymentConfirmationMessage(selectedStudentForPay, selectedPeriod, paidAmount);
    const result = await copyAndOpenZaloChat(message, selectedStudentForPay.parent_phone);
    const feedback = formatZaloActionFeedback(
      result,
      `phụ huynh em ${selectedStudentForPay.student_name}`,
      selectedStudentForPay.parent_phone,
    );
    toast(feedback.message, feedback.type);
  };

  // Submit payment
  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForPay || paySubmittingRef.current) return;

    const maximumPayable = selectedInvoiceForPay
      ? Number(selectedInvoiceForPay.remaining || 0)
      : Number(selectedStudentForPay.total_remaining || 0);
    const normalizedAmount = Number(payAmount);
    if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
      toast('Vui lòng nhập số tiền thanh toán lớn hơn 0.', 'error');
      return;
    }
    if (normalizedAmount - maximumPayable > 0.005) {
      toast(`Số tiền thanh toán không được vượt quá ${maximumPayable.toLocaleString('vi-VN')} đ.`, 'error');
      return;
    }

    paySubmittingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setPaySubmitting(true);
      await api.tuition.recordConsolidatedPayment({
        student_id: selectedStudentForPay.student_id,
        amount: normalizedAmount,
        method: payMethod,
        content: payContent,
        notes: payNotes,
        invoice_id: selectedInvoiceForPay ? selectedInvoiceForPay.id : undefined,
        period: selectedInvoiceForPay ? undefined : (selectedPeriod || undefined),
      });
      if (!isCurrentAction()) return;
      window.dispatchEvent(new Event('tuition-updated'));
      toast(
        `Đã ghi nhận thanh toán ${normalizedAmount.toLocaleString('vi-VN')} đ cho học sinh ${selectedStudentForPay.student_name}`,
        'success',
      );
      setPaySuccess(true);
      fetchData();
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Lỗi khi ghi nhận thanh toán', 'error');
      }
    } finally {
      paySubmittingRef.current = false;
      if (isCurrentAction()) {
        setPaySubmitting(false);
      }
    }
  };

  const handleBulkPaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkPaySubmittingRef.current || selectedUnpaidStudents.length === 0) return;

    bulkPaySubmittingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setBulkPaySubmitting(true);
      const result = await api.tuition.recordBulkPayments({
        student_ids: selectedUnpaidStudents.map((s) => s.student_id),
        period: selectedPeriod,
        method: bulkPayMethod,
        notes: bulkPayNotes.trim() || undefined,
      });
      if (!isCurrentAction()) return;
      window.dispatchEvent(new Event('tuition-updated'));
      setSelectedNoticeStudentIds([]);
      setShowBulkPayModal(false);
      setBulkPayNotes('');
      toast(
        `Đã thu ${Number(result.total_amount || 0).toLocaleString('vi-VN')} đ (${result.paid_students_count} HS).`,
        'success',
      );
      fetchData();
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Lỗi khi thu học phí hàng loạt', 'error');
      }
    } finally {
      bulkPaySubmittingRef.current = false;
      if (isCurrentAction()) {
        setBulkPaySubmitting(false);
      }
    }
  };

  const handleBulkVoidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkVoidSubmittingRef.current || voidTargets.length === 0) return;

    bulkVoidSubmittingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setBulkVoidSubmitting(true);
      const result = await api.tuition.voidBulkPayments({
        student_ids: voidTargets.map((s) => s.student_id),
        period: selectedPeriod,
        reason: bulkVoidReason.trim() || undefined,
      });
      if (!isCurrentAction()) return;
      window.dispatchEvent(new Event('tuition-updated'));
      setSelectedNoticeStudentIds([]);
      setVoidTargets([]);
      setBulkVoidReason('');
      toast(
        `Đã hoàn thu ${Number(result.total_amount || 0).toLocaleString('vi-VN')} đ (${result.voided_students_count} HS).`,
        'success',
      );
      fetchData();
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Lỗi khi hoàn thu học phí', 'error');
      }
    } finally {
      bulkVoidSubmittingRef.current = false;
      if (isCurrentAction()) {
        setBulkVoidSubmitting(false);
      }
    }
  };

  const handleAdjustInvoice = async (
    invoiceId: number,
    payload: {
      base_amount: number;
      discount: number;
      surcharge: number;
      due_date?: string | null;
      notes?: string | null;
    },
  ) => {
    if (adjustSubmittingRef.current) return;
    adjustSubmittingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;
    try {
      setAdjustSubmitting(true);
      await api.tuition.updateInvoice(invoiceId, payload);
      if (!isCurrentAction()) return;
      window.dispatchEvent(new Event('tuition-updated'));
      toast(`Đã cập nhật hóa đơn #${invoiceId}`, 'success');
      setAdjustInvoiceTarget(null);
      fetchData();
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Không thể điều chỉnh hóa đơn', 'error');
      }
    } finally {
      adjustSubmittingRef.current = false;
      if (isCurrentAction()) {
        setAdjustSubmitting(false);
      }
    }
  };

  // Delete invoice
  const handleDeleteInvoice = (id: number) => {
    setConfirmDialog({
      title: 'Xóa hóa đơn học phí',
      message: 'Bạn có chắc chắn muốn xóa hóa đơn này?',
      confirmText: 'Xóa hóa đơn',
      isDestructive: true,
      onConfirm: async () => {
        const actionId = ++actionGeneration.current;
        const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;
        try {
          await api.tuition.deleteInvoice(id);
          if (!isCurrentAction()) return;
          toast('Đã xóa hóa đơn học phí thành công', 'success');
          fetchData();
        } catch (err: any) {
          if (isCurrentAction()) {
            toast(err.message || 'Lỗi khi xóa hóa đơn', 'error');
          }
        }
      },
    });
  };

  // Bulk delete selected invoices
  const handleBulkDeleteInvoices = () => {
    const visibleIdSet = new Set(filteredInvoices.map((inv) => inv.id));
    const targetIds = selectedIds.filter((id) => visibleIdSet.has(id));
    if (targetIds.length === 0) return;
    setConfirmDialog({
      title: 'Xóa hàng loạt hóa đơn',
      message: `Bạn có chắc chắn muốn xóa ${targetIds.length} hóa đơn đã chọn?`,
      confirmText: `Xóa ${targetIds.length} hóa đơn`,
      isDestructive: true,
      onConfirm: async () => {
        const actionId = ++actionGeneration.current;
        const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;
        let deletedCount = 0;
        try {
          for (const id of targetIds) {
            await api.tuition.deleteInvoice(id);
            deletedCount += 1;
            if (!isCurrentAction()) return;
          }
          toast(`Đã xóa ${deletedCount} hóa đơn thành công`, 'success');
        } catch (err: any) {
          if (isCurrentAction()) {
            toast(err.message || 'Lỗi khi xóa hàng loạt', 'error');
          }
        } finally {
          if (isCurrentAction()) {
            clearSelection();
            fetchData();
          } else if (mountedRef.current && deletedCount > 0) {
            clearSelection();
            fetchData();
          }
        }
      },
    });
  };

  const handleGenerateReminders = async () => {
    if (reminderGeneratingRef.current) return;
    reminderGeneratingRef.current = true;
    const actionId = ++actionGeneration.current;
    const isCurrentAction = () => mountedRef.current && actionGeneration.current === actionId;

    try {
      setReminderGenerating(true);
      const result = await api.tuition.generateReminders({ channels: 'in_app,email,sms,zalo' });
      if (isCurrentAction()) {
        toast(
          `Đã tạo ${result.created || 0} nhắc thu; ${result.skipped || 0} kênh được bỏ qua vì thiếu thông tin liên hệ.`,
          'success',
        );
      }
    } catch (err: any) {
      if (isCurrentAction()) {
        toast(err.message || 'Không thể tạo hàng đợi nhắc học phí.', 'error');
      }
    } finally {
      reminderGeneratingRef.current = false;
      if (isCurrentAction()) {
        setReminderGenerating(false);
      }
    }
  };

  const payableLimit = selectedInvoiceForPay
    ? Number(selectedInvoiceForPay.remaining || 0)
    : Number(selectedStudentForPay?.total_remaining || 0);
  const paymentAmountInvalid = !Number.isFinite(Number(payAmount))
    || Number(payAmount) <= 0
    || Number(payAmount) - payableLimit > 0.005;

  const gradeOptions = useMemo<MultiSelectOption<number>[]>(() => {
    const availableGrades = Array.from(new Set(studentSummaries.map((student) => student.grade).filter((grade): grade is number => grade !== null && grade !== undefined))).sort((a, b) => a - b);
    return availableGrades.map((grade) => ({
      value: grade,
      label: `Khối ${grade}`,
      count: studentSummaries.filter((student) => student.grade === grade).length,
    }));
  }, [studentSummaries]);

  const classOptions = useMemo<MultiSelectOption<number>[]>(() => classes.map((item) => ({
    value: item.id,
    label: formatClassName(item.name),
    subLabel: item.code,
    count: studentSummaries.filter((student) => student.classes.some((studentClass) => studentClass.id === item.id)).length,
  })), [classes, studentSummaries]);

  const statusOptions = useMemo<MultiSelectOption<string>[]>(() => {
    const baseOptions: MultiSelectOption<string>[] = [
      { value: 'unpaid', label: 'Chưa thanh toán', count: studentSummaries.filter((student) => student.overall_status === 'unpaid').length },
      { value: 'partial', label: 'Đã đóng một phần', count: studentSummaries.filter((student) => student.overall_status === 'partial').length },
      { value: 'paid', label: 'Đã thanh toán', count: studentSummaries.filter((student) => student.overall_status === 'paid').length },
      { value: 'overdue', label: 'Quá hạn', count: invoices.filter((inv) => inv.status === 'overdue').length },
      { value: 'no_invoice', label: 'Chưa có hóa đơn', count: studentSummaries.filter((student) => student.overall_status === 'no_invoice').length },
    ];
    return viewMode === 'invoices'
      ? baseOptions.filter((opt) => opt.value !== 'no_invoice')
      : baseOptions.filter((opt) => opt.value !== 'overdue' || (opt.count ?? 0) > 0);
  }, [invoices, studentSummaries, viewMode]);

  const activeFilterCount = [selectedClassIds, selectedGrades, selectedStatuses]
    .filter((values) => values.length > 0).length;

  const handleClearAllFilters = () => {
    setSelectedClassIds([]);
    setSelectedGrades([]);
    setSelectedStatuses([]);
  };

  const handleSortChange = (field: TuitionSortField | null, direction: SortDirection) => {
    setSortField(field);
    setSortDirection(direction);
  };

  const handleHeaderSort = (field: TuitionSortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else {
      setSortField(null);
      setSortDirection('asc');
    }
  };

  const compareNullableNumbers = (a: number | null | undefined, b: number | null | undefined) => {
    if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
    if (b === null || b === undefined) return -1;
    return a - b;
  };

  const filteredStudentSummaries = useMemo(() => {
    return [...studentSummaries]
      .filter((student) => (
        (selectedClassIds.length === 0 || student.classes.some((item) => selectedClassIds.includes(item.id))) &&
        (selectedGrades.length === 0 || (student.grade !== null && student.grade !== undefined && selectedGrades.includes(student.grade))) &&
        (selectedStatuses.length === 0 || selectedStatuses.includes(student.overall_status))
      ))
      .sort((a, b) => {
        const tieBreak = a.student_id - b.student_id;
        if (!sortField) {
          const comparison = a.student_name.localeCompare(b.student_name, 'vi', { sensitivity: 'base', numeric: true });
          return comparison || tieBreak;
        }

        let comparison = 0;
        if (sortField === 'student_name') comparison = a.student_name.localeCompare(b.student_name, 'vi', { sensitivity: 'base', numeric: true });
        if (sortField === 'grade') comparison = compareNullableNumbers(a.grade, b.grade);
        if (sortField === 'total_due') comparison = a.total_due - b.total_due;
        if (sortField === 'total_paid') comparison = a.total_paid - b.total_paid;
        if (sortField === 'remaining') comparison = a.total_remaining - b.total_remaining;
        if (sortField === 'status') comparison = a.overall_status.localeCompare(b.overall_status, 'vi');
        return (sortDirection === 'asc' ? comparison : -comparison) || tieBreak;
      });
  }, [studentSummaries, selectedClassIds, selectedGrades, selectedStatuses, sortField, sortDirection]);

  // Summary totals for cards (reflect active filters)
  const totalStats = useMemo(() => {
    let due = 0;
    let paid = 0;
    let debt = 0;
    let studentsWithDebt = 0;

    filteredStudentSummaries.forEach((s) => {
      due += s.total_due;
      paid += s.total_paid;
      debt += s.total_remaining;
      if (s.total_remaining > 0) studentsWithDebt++;
    });

    return {
      due,
      paid,
      debt,
      studentsCount: filteredStudentSummaries.length,
      studentsWithDebt,
    };
  }, [filteredStudentSummaries]);

  const unpaidFilteredStudents = useMemo(
    () => filteredStudentSummaries.filter((s) => Number(s.total_remaining || 0) > 0),
    [filteredStudentSummaries],
  );

  const selectedUnpaidStudents = unpaidFilteredStudents.filter((s) =>
    selectedNoticeStudentIds.includes(s.student_id),
  );
  const selectedUnpaidTotal = selectedUnpaidStudents.reduce(
    (sum, s) => sum + Number(s.total_remaining || 0),
    0,
  );
  const selectedPaidStudents = filteredStudentSummaries.filter(
    (s) => selectedNoticeStudentIds.includes(s.student_id) && Number(s.total_paid || 0) > 0,
  );
  const selectedPaidTotal = selectedPaidStudents.reduce(
    (sum, s) => sum + Number(s.total_paid || 0),
    0,
  );

  const openBulkNotice = () => {
    const students = filteredStudentSummaries.filter((student) => selectedNoticeStudentIds.includes(student.student_id));
    if (students.length === 0) return;
    const template = messageTemplates.find((item) => item.id === Number(selectedMessageTemplateId))
      || messageTemplates.find((item) => item.is_default && item.category === 'tuition')
      || messageTemplates[0];
    setBulkNoticeTemplateId(template?.id || '');
    setBulkNoticeDrafts(Object.fromEntries(students.map((student) => [
      student.student_id,
      template
        ? renderTuitionTemplate(template.content, student, selectedPeriod, {
            thong_tin_chuyen_khoan: buildTransferInfo(organizationSettings, student, selectedPeriod),
          })
        : buildTuitionNotice(student, selectedPeriod),
    ])));
    setShowBulkNoticeModal(true);
  };

  const handleBulkNoticeTemplateChange = (value: string) => {
    const templateId = Number(value);
    setBulkNoticeTemplateId(Number.isFinite(templateId) && value !== '' ? templateId : '');
    const template = messageTemplates.find((item) => item.id === templateId);
    setBulkNoticeDrafts(Object.fromEntries(
      filteredStudentSummaries
        .filter((student) => selectedNoticeStudentIds.includes(student.student_id))
        .map((student) => [
          student.student_id,
          template
            ? renderTuitionTemplate(template.content, student, selectedPeriod, {
                thong_tin_chuyen_khoan: buildTransferInfo(organizationSettings, student, selectedPeriod),
              })
            : buildTuitionNotice(student, selectedPeriod),
        ]),
    ));
  };

  const copyBulkNotice = async (studentId?: number) => {
    if (bulkNoticeCopyingRef.current) return;
    const items = filteredStudentSummaries
      .filter((student) => selectedNoticeStudentIds.includes(student.student_id) && (studentId === undefined || student.student_id === studentId))
      .map((student) => ({
        student_id: student.student_id,
        period: selectedPeriod,
        template_id: bulkNoticeTemplateId || undefined,
        content: bulkNoticeDrafts[student.student_id] || buildTuitionNotice(student, selectedPeriod),
        status: 'copied' as const,
      }));
    if (items.length === 0) return;
    bulkNoticeCopyingRef.current = true;
    setBulkNoticeCopying(true);
    try {
      const text = items.map((item) => {
        const student = filteredStudentSummaries.find((candidate) => candidate.student_id === item.student_id);
        return `--- ${student?.student_name || 'Học sinh'} ---\n${item.content}`;
      }).join('\n\n');
      await copyTextToClipboard(text);
      await api.tuition.createNoticeHistoryBulk(items);
      if (mountedRef.current) {
        setNoticeHistory((current) => [...items.map((item) => ({ ...item, id: `local-${item.student_id}-${Date.now()}`, student_name: filteredStudentSummaries.find((student) => student.student_id === item.student_id)?.student_name || '' })), ...current]);
        toast(studentId === undefined ? `Đã sao chép và lưu ${items.length} báo phí.` : 'Đã sao chép và lưu báo phí.', 'success');
      }
    } catch (error: any) {
      if (mountedRef.current) {
        toast(error.message || 'Không thể sao chép báo phí hàng loạt.', 'error');
      }
    } finally {
      bulkNoticeCopyingRef.current = false;
      if (mountedRef.current) {
        setBulkNoticeCopying(false);
      }
    }
  };

  const collectionReminder = useMemo(() => {
    const today = new Date();
    const currentPeriod = getCurrentPeriod();
    const isCurrentPeriod = selectedPeriod === currentPeriod;
    const isReminderWindow = today.getDate() >= 20;
    if (!isCurrentPeriod || !isReminderWindow || totalStats.debt <= 0) return null;

    return {
      period: formatPeriod(selectedPeriod),
      dueDate: formatDate(getPeriodEndDate(selectedPeriod)),
      debt: totalStats.debt,
      students: totalStats.studentsWithDebt,
    };
  }, [selectedPeriod, totalStats.debt, totalStats.studentsWithDebt]);

  const filteredInvoices = useMemo(() => {
    const normalizedQuery = normalizeVietnameseSearch(debouncedSearchQuery);
    return invoices
      .filter((invoice) => {
        const student = studentSummaries.find((item) => item.student_id === invoice.student_id);
        const cls = classes.find((c) => c.id === invoice.class_id);
        const searchOk = !normalizedQuery || [
          student?.student_name,
          student?.student_code,
          invoice.student_name,
          invoice.student_code,
          cls?.name,
          invoice.class_name,
          `HD#${invoice.id}`,
        ].some((field) => matchesVietnameseSearch(field, normalizedQuery));
        return (
          searchOk &&
          (selectedClassIds.length === 0 || selectedClassIds.includes(Number(invoice.class_id))) &&
          (selectedGrades.length === 0 || (student?.grade !== null && student?.grade !== undefined && selectedGrades.includes(student.grade))) &&
          (selectedStatuses.length === 0 || selectedStatuses.includes(String(invoice.status)))
        );
      })
      .sort((a, b) => {
        const studentA = studentSummaries.find((item) => item.student_id === a.student_id);
        const studentB = studentSummaries.find((item) => item.student_id === b.student_id);
        const nameA = studentA?.student_name || a.student_name || '';
        const nameB = studentB?.student_name || b.student_name || '';
        const tieBreak = Number(a.id) - Number(b.id);
        if (!sortField) return tieBreak;

        let comparison = 0;
        if (sortField === 'student_name') comparison = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base', numeric: true });
        if (sortField === 'grade') comparison = compareNullableNumbers(studentA?.grade, studentB?.grade);
        if (sortField === 'total_due') comparison = Number(a.total_due) - Number(b.total_due);
        if (sortField === 'total_paid') comparison = Number(a.total_paid) - Number(b.total_paid);
        if (sortField === 'remaining') comparison = Number(a.remaining) - Number(b.remaining);
        if (sortField === 'status') comparison = String(a.status || '').localeCompare(String(b.status || ''), 'vi');
        return (sortDirection === 'asc' ? comparison : -comparison) || tieBreak;
      });
  }, [invoices, studentSummaries, classes, debouncedSearchQuery, selectedClassIds, selectedGrades, selectedStatuses, sortField, sortDirection]);

  const paginationResetKey = `${selectedPeriod}|${debouncedSearchQuery}|${selectedClassIds.join(',')}|${selectedGrades.join(',')}|${selectedStatuses.join(',')}|${sortField || ''}|${sortDirection}|${viewMode}`;
  const summaryPagination = useClientPagination(filteredStudentSummaries, paginationResetKey, 25);
  const invoicePagination = useClientPagination(filteredInvoices, paginationResetKey, 25);

  const summaryVisibleColumnKeys: StudentSummaryColumnKey[] = canManageTuition
    ? ['select', 'student', 'grade', 'classes', 'total_due', 'total_paid', 'remaining', 'status', 'actions']
    : ['student', 'grade', 'classes', 'total_due', 'total_paid', 'remaining', 'status', 'actions'];
  const invoiceVisibleColumnKeys: InvoiceColumnKey[] = canManageTuition
    ? ['select', 'invoice', 'student', 'grade', 'class', 'total_due', 'total_paid', 'remaining', 'status', 'due_date', 'actions']
    : ['invoice', 'student', 'grade', 'class', 'total_due', 'total_paid', 'remaining', 'status', 'due_date', 'actions'];
  const summaryBaseTableWidth = summaryVisibleColumnKeys.reduce((total, key) => total + getSummaryStoredWidth(key), 0);
  const invoiceBaseTableWidth = invoiceVisibleColumnKeys.reduce((total, key) => total + getInvoiceStoredWidth(key), 0);
  const summaryWidthScale = summaryContainerWidth > 0 && summaryBaseTableWidth > 0 ? Math.max(1, summaryContainerWidth / summaryBaseTableWidth) : 1;
  const invoiceWidthScale = invoiceContainerWidth > 0 && invoiceBaseTableWidth > 0 ? Math.max(1, invoiceContainerWidth / invoiceBaseTableWidth) : 1;
  const getSummaryWidth = (key: StudentSummaryColumnKey) => getSummaryStoredWidth(key) * summaryWidthScale;
  const getInvoiceWidth = (key: InvoiceColumnKey) => getInvoiceStoredWidth(key) * invoiceWidthScale;
  const startSummaryColumnResize = (key: StudentSummaryColumnKey, event: React.PointerEvent<HTMLElement>) => {
    const index = summaryVisibleColumnKeys.indexOf(key);
    const companion = summaryVisibleColumnKeys[index + 1] || summaryVisibleColumnKeys[index - 1];
    startSummaryResize(key, event, undefined, companion, summaryWidthScale);
  };
  const startInvoiceColumnResize = (key: InvoiceColumnKey, event: React.PointerEvent<HTMLElement>) => {
    const index = invoiceVisibleColumnKeys.indexOf(key);
    const companion = invoiceVisibleColumnKeys[index + 1] || invoiceVisibleColumnKeys[index - 1];
    startInvoiceResize(key, event, undefined, companion, invoiceWidthScale);
  };
  const sortIndicator = (field: TuitionSortField) => sortField === field && (
    <span className="text-blue-600 dark:text-indigo-300 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
  );

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <h1 className="flex min-w-0 items-center gap-2 text-xl font-black text-slate-900 dark:text-indigo-50">
          <CreditCard className="h-5 w-5 text-blue-600 dark:text-indigo-300" />
          <span className="truncate">Học phí</span>
        </h1>

      </div>

      {collectionReminder && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-amber-900 dark:text-amber-200 shadow-sm">
          <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
          <div className="min-w-0 text-sm">
            <div className="font-semibold">Nhắc thu học phí tháng {collectionReminder.period}</div>
            <div className="mt-0.5 text-amber-800 dark:text-amber-300">
              Đã đến thời điểm nhắc thu từ ngày 20. Còn {collectionReminder.debt.toLocaleString('vi-VN')} đ của {collectionReminder.students} học sinh; hạn thu là {collectionReminder.dueDate}.
            </div>
          </div>
          {canManageTuition && (
            <button
              type="button"
              onClick={() => void handleGenerateReminders()}
              disabled={reminderGenerating}
              className="ml-auto shrink-0 rounded-lg bg-amber-600 dark:bg-amber-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-amber-700 dark:hover:bg-amber-600 disabled:opacity-50"
            >
              {reminderGenerating ? 'Đang tạo...' : 'Tạo nhắc thu'}
            </button>
          )}
        </div>
      )}

      <ZaloTuitionReminderPanel canManage={canManageTuition} />

      {canManageTuition && noticeHistory.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-[#34415e] dark:bg-[#141a28]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-gray-900 dark:text-indigo-50">
              Lịch sử báo phí ({formatPeriod(selectedPeriod)})
            </h2>
            <button type="button" onClick={() => setShowNoticeHistory((value) => !value)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-[#405070] dark:text-[#c0cbe0] dark:hover:bg-[#202a3d]">
              {showNoticeHistory ? 'Thu gọn' : `${noticeHistory.length} bản ghi`}
            </button>
          </div>
          {showNoticeHistory && (
            <div className="mt-3 max-h-64 overflow-y-auto divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-[#34415e] dark:border-[#34415e]">
              {noticeHistory.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs">
                  <div><span className="font-bold text-gray-900 dark:text-indigo-50">{item.student_name}</span><span className="ml-2 text-gray-500 dark:text-[#8190ad]">{formatPeriod(item.period)}</span></div>
                  <span className="rounded-full bg-slate-100 px-2 py-1 font-semibold text-slate-700 dark:bg-[#2c3850] dark:text-[#c0cbe0]">{item.status === 'copied' ? 'Đã sao chép' : item.status === 'sent_manual' ? 'Đã gửi' : item.status === 'paid' ? 'Đã thu' : 'Nháp'}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#141a28] p-4 rounded-xl border border-gray-200 dark:border-[#34415e] shadow-sm">
          <div className="text-xs font-medium text-gray-500 dark:text-[#8190ad]">Tổng học phí</div>
          <div className="text-2xl font-bold text-gray-900 dark:text-indigo-50 mt-1">
            {totalStats.due.toLocaleString('vi-VN')} đ
          </div>
          <div className="text-xs text-gray-400 dark:text-[#70809f] mt-1">{formatPeriod(selectedPeriod)}</div>
        </div>

        <div className="bg-emerald-50 dark:bg-emerald-950/40 p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/60 shadow-sm">
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Đã thu</div>
          <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-1">
            {totalStats.paid.toLocaleString('vi-VN')} đ
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-300 mt-1">
            {totalStats.due > 0 ? `${Math.round((totalStats.paid / totalStats.due) * 100)}%` : 'Chưa phát sinh'}
          </div>
        </div>

        <div className="bg-rose-50 dark:bg-rose-950/40 p-4 rounded-xl border border-rose-200 dark:border-rose-800/60 shadow-sm">
          <div className="text-xs font-medium text-rose-700 dark:text-rose-300">Còn nợ</div>
          <div className="text-2xl font-bold text-rose-900 dark:text-rose-200 mt-1">
            {totalStats.debt.toLocaleString('vi-VN')} đ
          </div>
          <div className="text-xs text-rose-600 dark:text-rose-300 mt-1">{totalStats.studentsWithDebt} HS</div>
        </div>

        <div className="bg-blue-50 dark:bg-indigo-950/40 p-4 rounded-xl border border-blue-200 dark:border-indigo-800/60 shadow-sm">
          <div className="text-xs font-medium text-blue-700 dark:text-blue-200">Học sinh</div>
          <div className="text-2xl font-bold text-blue-900 dark:text-blue-100 mt-1">{totalStats.studentsCount}</div>
          <div className="text-xs text-blue-600 dark:text-indigo-300 mt-1">Trong kỳ</div>
        </div>
      </div>

      {/* Mode View Tabs & Filters */}
      <div className="bg-white dark:bg-[#141a28] rounded-xl border border-gray-200 dark:border-[#34415e] p-4 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-200 dark:border-[#34415e] pb-4">
          {/* Tabs */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewMode('student_summary')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition ${
                viewMode === 'student_summary'
                  ? 'bg-blue-50 dark:bg-indigo-950/40 text-blue-700 dark:text-indigo-200 border border-blue-200 dark:border-indigo-800/60'
                  : 'text-gray-600 dark:text-[#aab8d0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550] border border-transparent'
              }`}
            >
              <Users className="w-4 h-4" />
              Theo học sinh
            </button>
            <button
              onClick={() => setViewMode('invoices')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition ${
                viewMode === 'invoices'
                  ? 'bg-blue-50 dark:bg-indigo-950/40 text-blue-700 dark:text-indigo-200 border border-blue-200 dark:border-indigo-800/60'
                  : 'text-gray-600 dark:text-[#aab8d0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550] border border-transparent'
              }`}
            >
              <Layers className="w-4 h-4" />
              Theo hóa đơn
            </button>
          </div>

          {/* Period selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-gray-500 dark:text-[#8190ad] uppercase whitespace-nowrap">Kỳ:</span>
            <div className="w-44">
              <MonthPicker
                value={selectedPeriod}
                onChange={setSelectedPeriod}
                ariaLabel="Chọn kỳ thu phí"
              />
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Search */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-gray-400 dark:text-[#70809f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm tên, mã HS..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-sm border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400 w-full"
              />
            </div>

            <FilterDropdown
              activeCount={activeFilterCount}
              onClearAll={handleClearAllFilters}
              title="Bộ lọc học phí"
            >
              <MultiSelectSection
                label="Khối"
                options={gradeOptions}
                selectedValues={selectedGrades}
                onChange={setSelectedGrades}
                itemTypeLabel="khối"
                placeholderAll="Tất cả các khối"
              />
              <MultiSelectSection
                label="Lớp học"
                options={classOptions}
                selectedValues={selectedClassIds}
                onChange={setSelectedClassIds}
                itemTypeLabel="lớp học"
                placeholderAll="Tất cả các lớp"
                enableSearch
                searchPlaceholder="Tìm lớp học..."
              />
              <MultiSelectSection
                label="Trạng thái"
                options={statusOptions}
                selectedValues={selectedStatuses}
                onChange={setSelectedStatuses}
                itemTypeLabel="trạng thái"
                placeholderAll="Tất cả trạng thái"
              />
            </FilterDropdown>

            <SortDropdown
              sortField={sortField}
              sortDirection={sortDirection}
              onSortChange={handleSortChange}
              options={TUITION_SORT_OPTIONS}
              title="Sắp xếp học phí"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageTuition && viewMode === 'student_summary' && (
              <>
                <button
                  type="button"
                  disabled={unpaidFilteredStudents.length === 0}
                  onClick={() => setSelectedNoticeStudentIds(unpaidFilteredStudents.map((s) => s.student_id))}
                  className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition disabled:opacity-40"
                >
                  Tích thu toàn bộ{unpaidFilteredStudents.length > 0 ? ` (${unpaidFilteredStudents.length})` : ''}
                </button>
                {selectedNoticeStudentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedNoticeStudentIds([])}
                    className="rounded-lg border border-gray-300 dark:border-[#405070] px-2.5 py-1.5 text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:hover:bg-[#202a3d] transition"
                  >
                    Bỏ tích toàn bộ
                  </button>
                )}
                {selectedUnpaidStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowBulkPayModal(true)}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 dark:hover:bg-emerald-600"
                  >
                    <HandCoins className="w-3.5 h-3.5" />
                    Thu hàng loạt ({selectedUnpaidStudents.length} · {selectedUnpaidTotal.toLocaleString('vi-VN')} đ)
                  </button>
                )}
                {selectedPaidStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVoidTargets(selectedPaidStudents)}
                    className="flex items-center gap-1.5 rounded-lg bg-rose-600 dark:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700 dark:hover:bg-rose-600"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Hoàn thu ({selectedPaidStudents.length} · {selectedPaidTotal.toLocaleString('vi-VN')} đ)
                  </button>
                )}
                {selectedNoticeStudentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={openBulkNotice}
                    className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-blue-700"
                  >
                    Báo phí ({selectedNoticeStudentIds.length})
                  </button>
                )}
              </>
            )}

            {canManageTuition && viewMode === 'invoices' && selectedIds.length > 0 && (
              <div className="flex items-center gap-2 bg-blue-50 dark:bg-indigo-950/40 border border-blue-200 dark:border-indigo-800/60 px-3 py-1 rounded-lg">
                <span className="text-xs text-blue-800 dark:text-indigo-200 font-semibold">{selectedIds.length} mục</span>
                <button
                  onClick={handleBulkDeleteInvoices}
                  className="text-xs px-2.5 py-1 bg-rose-600 dark:bg-rose-700 hover:bg-rose-700 dark:hover:bg-rose-600 text-white rounded font-medium transition flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa đã chọn
                </button>
              </div>
            )}

            {canManageTuition && (
              <button
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <Receipt className="w-3.5 h-3.5" />
                Tạo hóa đơn
              </button>
            )}
          </div>
        </div>
      </div>
      {/* Main Table Content */}
      <div className="bg-white dark:bg-[#141a28] rounded-xl border border-gray-200 dark:border-[#34415e] shadow-sm overflow-hidden">
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Thử lại
            </button>
          </div>
        )}
        {loading ? (
          <div className="p-12 text-center text-gray-500 dark:text-[#8190ad] text-sm">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-2"></div>
            <div>Đang tải danh sách học phí...</div>
          </div>
        ) : viewMode === 'student_summary' ? (
          /* Student Consolidated View */
          <>
          <div className="overflow-x-auto">
            <div ref={summaryTableContainerRef}>
            <table className="w-full table-fixed text-left text-sm text-gray-600 dark:text-[#aab8d0]" style={{ width: '100%', minWidth: '100%' }}>
              <thead className="bg-gray-50 dark:bg-[#1c2944]/75 text-gray-700 dark:text-[#c0cbe0] text-xs font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-[#34415e]">
                <tr>
                  {canManageTuition && (
                    <ResizableTableHeader width={getSummaryWidth('select')} onResizeStart={(event) => startSummaryColumnResize('select', event)} className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={filteredStudentSummaries.length > 0 && filteredStudentSummaries.every((student) => selectedNoticeStudentIds.includes(student.student_id))}
                        ref={(element) => {
                          if (element) element.indeterminate = filteredStudentSummaries.some((student) => selectedNoticeStudentIds.includes(student.student_id)) && !filteredStudentSummaries.every((student) => selectedNoticeStudentIds.includes(student.student_id));
                        }}
                        onChange={(event) => setSelectedNoticeStudentIds((current) => event.target.checked
                          ? Array.from(new Set([...current, ...filteredStudentSummaries.map((student) => student.student_id)]))
                          : current.filter((id) => !filteredStudentSummaries.some((student) => student.student_id === id)))}
                        aria-label="Chọn học sinh hiển thị"
                        className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-blue-600"
                      />
                    </ResizableTableHeader>
                  )}
                  <ResizableTableHeader width={getSummaryWidth('student')} onResizeStart={(event) => startSummaryColumnResize('student', event)} onClick={() => handleHeaderSort('student_name')} className="sticky left-0 z-20 px-4 py-3 cursor-pointer bg-gray-50 dark:bg-[#1c2944] hover:bg-gray-100 dark:hover:bg-[#1c2944]/75 transition select-none">Học sinh {sortIndicator('student_name')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('grade')} onResizeStart={(event) => startSummaryColumnResize('grade', event)} onClick={() => handleHeaderSort('grade')} className="px-4 py-3 cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Khối {sortIndicator('grade')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('classes')} onResizeStart={(event) => startSummaryColumnResize('classes', event)} className="px-4 py-3">Lớp</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('total_due')} onResizeStart={(event) => startSummaryColumnResize('total_due', event)} onClick={() => handleHeaderSort('total_due')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Học phí ({formatPeriod(selectedPeriod)}) {sortIndicator('total_due')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('total_paid')} onResizeStart={(event) => startSummaryColumnResize('total_paid', event)} onClick={() => handleHeaderSort('total_paid')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Đã thu {sortIndicator('total_paid')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('remaining')} onResizeStart={(event) => startSummaryColumnResize('remaining', event)} onClick={() => handleHeaderSort('remaining')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Còn nợ {sortIndicator('remaining')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('status')} onResizeStart={(event) => startSummaryColumnResize('status', event)} onClick={() => handleHeaderSort('status')} className="px-4 py-3 text-center cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Trạng thái {sortIndicator('status')}</ResizableTableHeader>
                  <ResizableTableHeader width={getSummaryWidth('actions')} onResizeStart={(event) => startSummaryColumnResize('actions', event)} className="px-4 py-3 text-center">Thao tác</ResizableTableHeader>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-[#34415e]">
                {filteredStudentSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={summaryVisibleColumnKeys.length} className="text-center py-12 text-gray-400 dark:text-[#70809f] text-sm">
                      Không có dữ liệu phù hợp
                    </td>
                  </tr>
                ) : (
                  summaryPagination.paginatedItems.map((st) => {
                    let statusBadge = (
                      <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-[#2c3850] text-gray-700 dark:text-[#c0cbe0]">
                        Chưa tạo
                      </span>
                    );
                    if (st.overall_status === 'paid') {
                      statusBadge = (
                      <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60">
                          Đã thu
                        </span>
                      );
                    } else if (st.overall_status === 'partial') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 dark:bg-indigo-950/40 text-blue-800 dark:text-indigo-200 border border-blue-200 dark:border-indigo-800/60">
                          Thu 1 phần
                        </span>
                      );
                    } else if (st.overall_status === 'unpaid') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60">
                          Chưa thu
                        </span>
                      );
                    }

                    return (
                      <tr
                        key={st.student_id}
                        className="tuition-summary-row group cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 transition"
                        onClick={() => {
                          setShowChargeDetails(false);
                          setShowDetailModal(st);
                        }}
                      >
                        {canManageTuition && (
                          <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedNoticeStudentIds.includes(st.student_id)}
                              onChange={() => setSelectedNoticeStudentIds((current) => current.includes(st.student_id) ? current.filter((id) => id !== st.student_id) : [...current, st.student_id])}
                              aria-label={`Chọn ${st.student_name}`}
                              className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-blue-600"
                            />
                          </td>
                        )}
                        <td className="sticky left-0 z-10 bg-white px-4 py-3 group-hover:bg-slate-50 dark:bg-[#141a28] dark:group-hover:bg-[#1c2944] shadow-[1px_0_0_0_rgba(226,232,240,0.8)] dark:shadow-[1px_0_0_0_rgba(52,65,94,0.8)]">
                          <div className="font-semibold text-gray-900 dark:text-indigo-50">{st.student_name}</div>
                        </td>

                        <td className="px-4 py-3">
                          {st.grade !== null && st.grade !== undefined ? (
                            <span className="text-sm font-medium text-gray-700 dark:text-[#c0cbe0]">
                              Khối {st.grade}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400 dark:text-[#70809f] italic">-</span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5 max-w-xs">
                            {st.classes.length === 0 ? (
                              <span className="text-xs text-gray-400 dark:text-[#70809f] italic">Chưa đăng ký lớp</span>
                            ) : (
                              st.classes.map((c) => (
                                <span
                                  key={c.id}
                                  className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 dark:bg-[#2c3850] text-gray-800 dark:text-[#d8e0ef] border border-gray-200 dark:border-[#34415e]"
                                >
                                  {formatClassName(c.name)}
                                </span>
                              ))
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-right font-semibold text-gray-900 dark:text-indigo-50">
                          {st.total_due.toLocaleString('vi-VN')} đ
                          {st.invoice_count > 1 && (
                            <div className="text-[11px] text-blue-600 dark:text-indigo-300 font-normal">
                              ({st.invoice_count} hóa đơn)
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          {st.total_paid.toLocaleString('vi-VN')} đ
                        </td>

                        <td className={`px-4 py-3 text-right tabular-nums ${
                          st.total_remaining > 0
                            ? 'font-bold text-rose-600 dark:text-rose-300'
                            : 'font-medium text-slate-400 dark:text-slate-500'
                        }`}>
                          {st.total_remaining.toLocaleString('vi-VN')} đ
                        </td>

                        <td className="px-4 py-3 text-center">{statusBadge}</td>

                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-2">
                            {canManageTuition && st.total_remaining > 0 && (
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openPayForStudent(st);
                                }}
                                className="px-2.5 py-1 text-xs bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded font-medium transition shadow-sm flex items-center gap-1"
                              >
                                <HandCoins className="w-3.5 h-3.5" />
                                Thu phí
                              </button>
                            )}
                            {canManageTuition && st.total_paid > 0 && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setVoidTargets([st]);
                                }}
                                className="px-2.5 py-1 text-xs border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-200 rounded font-medium transition flex items-center gap-1"
                                title="Hoàn thu học phí kỳ này"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Hoàn thu
                              </button>
                            )}
                            {canManageTuition && (
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openTuitionNotice(st);
                                }}
                                className="px-2.5 py-1 text-xs bg-blue-600 dark:bg-indigo-500 hover:bg-blue-700 dark:hover:bg-indigo-400 text-white rounded font-medium transition shadow-sm flex items-center gap-1"
                                title="Soạn thông báo học phí"
                              >
                                <MessageSquareText className="w-3.5 h-3.5" />
                                Báo phí
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
          </div>
          {filteredStudentSummaries.length > 0 && (
            <PaginationBar
              page={summaryPagination.page}
              totalPages={summaryPagination.totalPages}
              pageSize={summaryPagination.pageSize}
              totalItems={summaryPagination.totalItems}
              startIndex={summaryPagination.startIndex}
              endIndex={summaryPagination.endIndex}
              onPageChange={summaryPagination.setPage}
              onPageSizeChange={summaryPagination.setPageSize}
              itemLabel="học sinh"
            />
          )}
          </>
        ) : (
          /* Detailed Invoices View */
          <>
          <div className="overflow-x-auto">
            <div ref={invoiceTableContainerRef}>
            <table className="w-full table-fixed text-left text-sm text-gray-600 dark:text-[#aab8d0]" style={{ width: '100%', minWidth: '100%' }}>
              <thead className="bg-gray-50 dark:bg-[#1c2944]/75 text-gray-700 dark:text-[#c0cbe0] text-xs font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-[#34415e]">
                <tr>
                  {canManageTuition && (
                    <ResizableTableHeader width={getInvoiceWidth('select')} onResizeStart={(event) => startInvoiceColumnResize('select', event)} className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={isAllSelected(filteredInvoices)}
                        ref={(el) => {
                          if (el) el.indeterminate = isSomeSelected(filteredInvoices);
                        }}
                        onChange={(e) => handleSelectAll(e.target.checked, filteredInvoices)}
                        aria-label="Chọn tất cả hóa đơn hiển thị"
                        className="w-4 h-4 rounded border-gray-300 dark:border-[#405070] text-blue-600 dark:text-indigo-300 focus:ring-blue-500 dark:focus:ring-indigo-400 cursor-pointer accent-blue-600"
                      />
                    </ResizableTableHeader>
                  )}
                  <ResizableTableHeader width={getInvoiceWidth('invoice')} onResizeStart={(event) => startInvoiceColumnResize('invoice', event)} className="px-4 py-3">Hóa đơn</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('student')} onResizeStart={(event) => startInvoiceColumnResize('student', event)} onClick={() => handleHeaderSort('student_name')} className="px-4 py-3 cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Học sinh {sortIndicator('student_name')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('grade')} onResizeStart={(event) => startInvoiceColumnResize('grade', event)} onClick={() => handleHeaderSort('grade')} className="px-4 py-3 cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Khối {sortIndicator('grade')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('class')} onResizeStart={(event) => startInvoiceColumnResize('class', event)} className="px-4 py-3">Lớp</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('total_due')} onResizeStart={(event) => startInvoiceColumnResize('total_due', event)} onClick={() => handleHeaderSort('total_due')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Học phí {sortIndicator('total_due')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('total_paid')} onResizeStart={(event) => startInvoiceColumnResize('total_paid', event)} onClick={() => handleHeaderSort('total_paid')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Đã thu {sortIndicator('total_paid')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('remaining')} onResizeStart={(event) => startInvoiceColumnResize('remaining', event)} onClick={() => handleHeaderSort('remaining')} className="px-4 py-3 text-right cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Còn nợ {sortIndicator('remaining')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('status')} onResizeStart={(event) => startInvoiceColumnResize('status', event)} onClick={() => handleHeaderSort('status')} className="px-4 py-3 text-center cursor-pointer hover:bg-gray-100 dark:bg-[#1c2944]/75 dark:hover:bg-[#1c2944]/75 transition select-none">Trạng thái {sortIndicator('status')}</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('due_date')} onResizeStart={(event) => startInvoiceColumnResize('due_date', event)} className="px-4 py-3 text-center">Hạn đóng</ResizableTableHeader>
                  <ResizableTableHeader width={getInvoiceWidth('actions')} onResizeStart={(event) => startInvoiceColumnResize('actions', event)} className="px-4 py-3 text-center">Thao tác</ResizableTableHeader>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-[#34415e]">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={invoiceVisibleColumnKeys.length} className="text-center py-12 text-gray-400 dark:text-[#70809f] text-sm">
                      Không có hóa đơn nào cho bộ lọc hiện tại
                    </td>
                  </tr>
                ) : (
                  invoicePagination.paginatedItems.map((inv) => {
                    const isSelected = selectedIds.includes(inv.id);
                    const stSummary = studentSummaries.find((s) => s.student_id === inv.student_id);
                    const cls = classes.find((c) => c.id === inv.class_id);
                    const resolvedStudentName = stSummary?.student_name || inv.student_name || `HS #${inv.student_id}`;
                    const resolvedStudentCode = stSummary?.student_code || inv.student_code || `HS${inv.student_id}`;
                    const resolvedClassName = formatClassName(cls?.name || inv.class_name) || `Lớp #${inv.class_id}`;

                    let statusBadge = (
                      <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded text-xs font-semibold bg-gray-100 dark:bg-[#2c3850] text-gray-700 dark:text-[#c0cbe0]">
                        {inv.status}
                      </span>
                    );
                    if (inv.status === 'paid') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60">
                          Đã đóng
                        </span>
                      );
                    } else if (inv.status === 'partial') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded text-xs font-semibold bg-blue-100 dark:bg-indigo-950/40 text-blue-800 dark:text-indigo-200 border border-blue-200 dark:border-indigo-800/60">
                          Đóng 1 phần
                        </span>
                      );
                    } else if (inv.status === 'unpaid') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded text-xs font-semibold bg-rose-100 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60">
                          Chưa đóng
                        </span>
                      );
                    } else if (inv.status === 'overdue') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded text-xs font-semibold bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60">
                          Quá hạn
                        </span>
                      );
                    } else if (inv.status === 'exempt') {
                      statusBadge = (
                        <span className="inline-flex whitespace-nowrap px-2.5 py-0.5 rounded text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                          Miễn giảm
                        </span>
                      );
                    }

                    return (
                      <tr
                        key={inv.id}
                        className={`transition ${canManageTuition ? 'cursor-pointer' : ''} hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 ${
                          isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                        }`}
                        onClick={(e: any) => {
                          if (canManageTuition) handleRowClick(inv.id, e, filteredInvoices);
                        }}
                      >
                        {canManageTuition && (
                          <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onClick={(e) => handleRowClick(inv.id, e, filteredInvoices)}
                              readOnly
                              aria-label={`Chọn hóa đơn HD#${inv.id} của ${resolvedStudentName}`}
                              className="w-4 h-4 rounded border-gray-300 dark:border-[#405070] text-blue-600 dark:text-indigo-300 focus:ring-blue-500 dark:focus:ring-indigo-400 cursor-pointer accent-blue-600"
                            />
                          </td>
                        )}

                        <td className="px-4 py-3 font-mono text-xs">
                          <div className="font-bold text-gray-900 dark:text-indigo-50">HD#{inv.id}</div>
                          <div className="text-gray-500 dark:text-[#8190ad]">{formatPeriod(inv.period)}</div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900 dark:text-indigo-50">
                            {resolvedStudentName}
                          </div>
                          <div className="text-xs text-gray-500 dark:text-[#8190ad] font-mono">
                            {resolvedStudentCode}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          {stSummary?.grade !== null && stSummary?.grade !== undefined ? (
                            <span className="text-sm font-medium text-gray-700 dark:text-[#c0cbe0]">
                              Khối {stSummary.grade}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400 dark:text-[#70809f] italic">-</span>
                          )}
                        </td>

                        <td className="px-4 py-3 font-medium text-gray-800 dark:text-[#d8e0ef]">
                          {resolvedClassName}
                        </td>

                        <td className="px-4 py-3 text-right font-semibold text-gray-900 dark:text-indigo-50">
                          {Number(inv.total_due).toLocaleString('vi-VN')} đ
                        </td>

                        <td className="px-4 py-3 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          {Number(inv.total_paid).toLocaleString('vi-VN')} đ
                        </td>

                        <td className={`px-4 py-3 text-right tabular-nums ${
                          Number(inv.remaining) > 0
                            ? 'font-bold text-rose-600 dark:text-rose-300'
                            : 'font-medium text-slate-400 dark:text-slate-500'
                        }`}>
                          {Number(inv.remaining).toLocaleString('vi-VN')} đ
                        </td>

                        <td className="px-4 py-3 text-center">{statusBadge}</td>

                        <td className="px-4 py-3 text-center text-xs text-gray-500 dark:text-[#8190ad]">
                          {inv.due_date ? formatDate(inv.due_date) : '-'}
                        </td>

                        <td className="px-4 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                          {canManageTuition ? (
                            <div className="flex items-center justify-center gap-1.5">
                              {inv.remaining > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openPayForInvoice(inv)}
                                  className="px-2 py-1 bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs rounded font-medium transition shadow-sm cursor-pointer"
                                  title="Thu tiền cho hóa đơn này"
                                >
                                  Thu
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setAdjustInvoiceTarget({
                                  ...inv,
                                  student_name: resolvedStudentName,
                                  class_name: resolvedClassName,
                                })}
                                className="p-1 text-gray-400 dark:text-[#70809f] hover:text-blue-600 dark:hover:text-indigo-300 rounded transition cursor-pointer"
                                title="Điều chỉnh hóa đơn (miễn giảm, phụ phí, hạn đóng)"
                                aria-label={`Điều chỉnh hóa đơn HD#${inv.id}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteInvoice(inv.id)}
                                className="p-1 text-gray-400 dark:text-[#70809f] hover:text-rose-600 dark:hover:text-rose-300 rounded transition cursor-pointer"
                                title="Xóa hóa đơn"
                                aria-label={`Xóa hóa đơn HD#${inv.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-gray-400 dark:text-[#70809f] text-xs">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
          </div>
          {filteredInvoices.length > 0 && (
            <PaginationBar
              page={invoicePagination.page}
              totalPages={invoicePagination.totalPages}
              pageSize={invoicePagination.pageSize}
              totalItems={invoicePagination.totalItems}
              startIndex={invoicePagination.startIndex}
              endIndex={invoicePagination.endIndex}
              onPageChange={invoicePagination.setPage}
              onPageSizeChange={invoicePagination.setPageSize}
              itemLabel="hóa đơn"
            />
          )}
          </>
        )}
      </div>
      <BulkInvoiceModal
        canManageTuition={canManageTuition}
        open={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        bulkPeriod={bulkPeriod}
        setBulkPeriod={setBulkPeriod}
        setBulkDueDate={setBulkDueDate}
        bulkClassId={bulkClassId}
        setBulkClassId={setBulkClassId}
        classes={classes}
        setBulkPreview={setBulkPreview}
        setBulkBaseAmount={setBulkBaseAmount}
        bulkBaseAmount={bulkBaseAmount}
        bulkFeeLabel={bulkFeeLabel}
        selectedBulkClass={selectedBulkClass}
        bulkDueDate={bulkDueDate}
        bulkCutoffDay={bulkCutoffDay}
        setBulkCutoffDay={setBulkCutoffDay}
        onPreview={() => void handlePreviewBulk()}
        previewLoading={previewLoading}
        bulkPreview={bulkPreview}
        bulkCreating={bulkCreating}
        onExecute={() => void handleExecuteBulkCreate()}
      />

      <TuitionNoticeModal
        canManageTuition={canManageTuition}
        student={noticeStudent}
        onClose={() => setNoticeStudent(null)}
        selectedPeriod={selectedPeriod}
        selectedMessageTemplateId={selectedMessageTemplateId}
        onTemplateChange={handleTemplateChange}
        messageTemplates={messageTemplates}
        noticeDraft={noticeDraft}
        setNoticeDraft={setNoticeDraft}
        setNoticeCopied={setNoticeCopied}
        noticeSaving={noticeSaving}
        onSaveDraft={() => void saveNoticeHistory('draft')}
        onCopy={() => void handleCopyTuitionNotice()}
        noticeCopied={noticeCopied}
      />

      <BulkNoticeModal
        canManageTuition={canManageTuition}
        open={showBulkNoticeModal}
        onClose={() => setShowBulkNoticeModal(false)}
        handleBulkNoticeTemplateChange={handleBulkNoticeTemplateChange}
        messageTemplates={messageTemplates}
        bulkNoticeTemplateId={bulkNoticeTemplateId}
        copyBulkNotice={copyBulkNotice}
        studentSummaries={filteredStudentSummaries}
        selectedNoticeStudentIds={selectedNoticeStudentIds}
        bulkNoticeDrafts={bulkNoticeDrafts}
        setBulkNoticeDrafts={setBulkNoticeDrafts}
        bulkNoticeCopying={bulkNoticeCopying}
      />

      <InvoiceAdjustModal
        invoice={adjustInvoiceTarget}
        submitting={adjustSubmitting}
        onClose={() => setAdjustInvoiceTarget(null)}
        onSubmit={handleAdjustInvoice}
      />

      <TuitionDetailModal
        open={Boolean(showDetailModal)}
        student={showDetailModal}
        onClose={() => setShowDetailModal(null)}
        selectedPeriod={selectedPeriod}
        isDetailFullscreen={isDetailFullscreen}
        setIsDetailFullscreen={setIsDetailFullscreen}
        showChargeDetails={showChargeDetails}
        setShowChargeDetails={setShowChargeDetails}
        canManageTuition={canManageTuition}
        onPay={(student) => {
          setShowDetailModal(null);
          openPayForStudent(student);
        }}
      />

      <PaymentModal
        canManageTuition={canManageTuition}
        open={showPayModal}
        student={selectedStudentForPay}
        invoice={selectedInvoiceForPay}
        onClose={handleClosePayModal}
        onSubmit={handleRecordPayment}
        payAmount={payAmount}
        setPayAmount={setPayAmount}
        paymentAmountInvalid={paymentAmountInvalid}
        payableLimit={payableLimit}
        payMethod={payMethod}
        setPayMethod={setPayMethod}
        payContent={payContent}
        setPayContent={setPayContent}
        paySubmitting={paySubmitting}
        paySuccess={paySuccess}
        onCopyPaymentConfirmation={() => void handleCopyPaymentConfirmation()}
        noticePeriod={selectedPeriod}
      />

      <BulkPaymentModal
        canManageTuition={canManageTuition}
        open={showBulkPayModal}
        onClose={() => {
          if (!bulkPaySubmitting) setShowBulkPayModal(false);
        }}
        period={selectedPeriod}
        students={selectedUnpaidStudents}
        method={bulkPayMethod}
        setMethod={setBulkPayMethod}
        notes={bulkPayNotes}
        setNotes={setBulkPayNotes}
        submitting={bulkPaySubmitting}
        onSubmit={handleBulkPaySubmit}
      />

      <BulkVoidPaymentModal
        canManageTuition={canManageTuition}
        open={voidTargets.length > 0}
        onClose={() => {
          if (!bulkVoidSubmitting) {
            setVoidTargets([]);
            setBulkVoidReason('');
          }
        }}
        period={selectedPeriod}
        students={voidTargets}
        reason={bulkVoidReason}
        setReason={setBulkVoidReason}
        submitting={bulkVoidSubmitting}
        onSubmit={handleBulkVoidSubmit}
      />

      <ConfirmModal
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmText={confirmDialog?.confirmText}
        isDestructive={confirmDialog?.isDestructive}
        onConfirm={async () => {
          if (confirmDialog) {
            await confirmDialog.onConfirm();
          }
        }}
        onClose={() => setConfirmDialog(null)}
      />

    </div>
  );
}

export default Tuition;
