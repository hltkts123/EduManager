import React, { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { api } from '../api/client';
import { AlertCircle, Copy, Download, Eye, FileSpreadsheet, Printer, RefreshCw, Search } from 'lucide-react';
import { useToast } from '../components/useToast';
import { DatePicker } from '../components/DatePicker';
import { Drawer } from '../components/Drawer';
import { PaginationBar } from '../components/PaginationBar';
import { useClientPagination } from '../hooks/useClientPagination';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatClassName, formatDate } from '../utils/formatters';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';
import { getMonthBounds } from '../features/payroll/payrollUtils';
import {
  buildTeacherPayslipZaloText,
  printTeacherPayslip,
  TeacherPayrollDetail,
} from '../features/payroll/payslipUtils';

interface PayrollSummaryItem {
  teacher_id: number;
  teacher_code?: string;
  teacher_name: string;
  session_count: number;
  total_minutes: number;
  total_pay: number;
}

export const Payroll: React.FC = () => {
  const { toast } = useToast();
  const searchInputId = useId();
  const initialBounds = useMemo(() => getMonthBounds(), []);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [summaries, setSummaries] = useState<PayrollSummaryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  const [startDate, setStartDate] = useState(initialBounds.startDate);
  const [endDate, setEndDate] = useState(initialBounds.endDate);
  const [centerName, setCenterName] = useState('Trung tâm EduManager');

  const [detailTeacher, setDetailTeacher] = useState<PayrollSummaryItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<TeacherPayrollDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const mountedRef = useRef(false);
  const requestGenRef = useRef(0);
  const detailRequestGenRef = useRef(0);
  const exportingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    void api.settings
      .getOrganization()
      .then((org) => {
        if (mountedRef.current && org?.center_name) {
          setCenterName(org.center_name);
        }
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
      requestGenRef.current += 1;
      detailRequestGenRef.current += 1;
    };
  }, []);

  const dateRangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  const fetchPayroll = useCallback(async () => {
    if (!startDate || !endDate) return;
    if (startDate > endDate) {
      const msg = 'Ngày bắt đầu không được lớn hơn ngày kết thúc.';
      setLoadError(msg);
      toast(msg, 'error');
      return;
    }

    const reqId = ++requestGenRef.current;
    try {
      setLoading(true);
      setLoadError(null);
      const res = await api.teachers.getPayrollSummary({ start_date: startDate, end_date: endDate });
      if (!mountedRef.current || requestGenRef.current !== reqId) return;
      setSummaries(Array.isArray(res.summaries) ? res.summaries : []);
    } catch (err: unknown) {
      if (!mountedRef.current || requestGenRef.current !== reqId) return;
      const msg = err instanceof Error ? err.message : 'Lỗi khi tải bảng lương';
      setLoadError(msg);
      toast(msg, 'error');
    } finally {
      if (mountedRef.current && requestGenRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [endDate, startDate, toast]);

  useEffect(() => {
    void fetchPayroll();
  }, [fetchPayroll]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

  const filteredSummaries = useMemo(() => {
    const normalized = normalizeVietnameseSearch(searchQuery);
    if (!normalized) return summaries;
    return summaries.filter(
      (s) =>
        matchesVietnameseSearch(s.teacher_name, normalized) ||
        matchesVietnameseSearch(s.teacher_code, normalized),
    );
  }, [summaries, searchQuery]);

  const pagination = useClientPagination(
    filteredSummaries,
    `${startDate}|${endDate}|${searchQuery}`,
    25,
  );

  const totalPay = useMemo(
    () => filteredSummaries.reduce((sum, s) => sum + Number(s.total_pay || 0), 0),
    [filteredSummaries],
  );
  const totalSessions = useMemo(
    () => filteredSummaries.reduce((sum, s) => sum + Number(s.session_count || 0), 0),
    [filteredSummaries],
  );
  const totalHours = useMemo(
    () => filteredSummaries.reduce((sum, s) => sum + Number(s.total_minutes || 0), 0) / 60,
    [filteredSummaries],
  );

  const handleExportExcel = async () => {
    if (exportingRef.current || filteredSummaries.length === 0) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const { exportWorkbookToXlsx } = await import('../utils/excelExport');
      const rows = filteredSummaries.map((s, idx) => ({
        'STT': idx + 1,
        'Mã GV': s.teacher_code || '',
        'Giáo viên': s.teacher_name,
        'Số buổi': s.session_count,
        'Tổng giờ': Number((Number(s.total_minutes || 0) / 60).toFixed(2)),
        'Thành tiền (VNĐ)': Number(s.total_pay || 0),
      }));
      await exportWorkbookToXlsx(
        [{ name: 'BangLuong', rows }],
        `bang-luong-${startDate}-den-${endDate}.xlsx`,
      );
      if (mountedRef.current) {
        toast('Đã xuất bảng lương ra Excel thành công!', 'success');
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Lỗi khi xuất Excel bảng lương', 'error');
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const applyQuickMonth = (offsetMonths: number) => {
    const now = new Date();
    const ref = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
    const bounds = getMonthBounds(ref);
    setStartDate(bounds.startDate);
    setEndDate(bounds.endDate);
  };

  const openPayrollDetail = async (item: PayrollSummaryItem) => {
    setDetailTeacher(item);
    setDetailData(null);
    setDetailError(null);
    const reqId = ++detailRequestGenRef.current;
    try {
      setDetailLoading(true);
      const res = await api.teachers.getPayrollDetail(item.teacher_id, {
        start_date: startDate,
        end_date: endDate,
      });
      if (!mountedRef.current || detailRequestGenRef.current !== reqId) return;
      setDetailData(res);
    } catch (err: unknown) {
      if (!mountedRef.current || detailRequestGenRef.current !== reqId) return;
      const msg = err instanceof Error ? err.message : 'Không thể tải chi tiết buổi dạy.';
      setDetailError(msg);
      toast(msg, 'error');
    } finally {
      if (mountedRef.current && detailRequestGenRef.current === reqId) {
        setDetailLoading(false);
      }
    }
  };

  const handleCopyZaloPayslip = async () => {
    if (!detailData) return;
    try {
      await copyTextToClipboard(buildTeacherPayslipZaloText(detailData, centerName));
      toast(`Đã sao chép phiếu lương Zalo cho ${detailData.teacher_name}.`, 'success');
    } catch {
      toast('Không thể sao chép vào Clipboard.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-blue-600 dark:text-indigo-400" />
            Bảng lương giáo viên
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8190ad]">
            Tổng hợp số buổi dạy đã hoàn thành và thù lao dự tính theo khoảng thời gian.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleExportExcel()}
          disabled={exporting || loading || filteredSummaries.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-xs font-bold text-white transition shadow-xs cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
        </button>
      </div>

      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 flex flex-wrap items-end gap-4 shadow-xs">
        <div className="w-44">
          <span className="block text-xs font-semibold text-slate-700 dark:text-[#c0cbe0] mb-1">
            Từ ngày
          </span>
          <DatePicker
            value={startDate}
            onChange={(val) => setStartDate(val)}
            ariaLabel="Từ ngày bảng lương"
            inputClassName="h-9 px-3 border-slate-300 dark:border-[#405070] rounded-xl"
          />
        </div>
        <div className="w-44">
          <span className="block text-xs font-semibold text-slate-700 dark:text-[#c0cbe0] mb-1">
            Đến ngày
          </span>
          <DatePicker
            value={endDate}
            onChange={(val) => setEndDate(val)}
            ariaLabel="Đến ngày bảng lương"
            inputClassName="h-9 px-3 border-slate-300 dark:border-[#405070] rounded-xl"
          />
        </div>
        <div className="min-w-[200px] flex-1 max-w-xs">
          <label htmlFor={searchInputId} className="block text-xs font-semibold text-slate-700 dark:text-[#c0cbe0] mb-1">
            Tìm giáo viên
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#70809f] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id={searchInputId}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tên hoặc mã giáo viên..."
              className="h-9 w-full pl-8 pr-3 text-xs border border-slate-300 dark:border-[#405070] bg-white dark:bg-[#202a3d] text-slate-900 dark:text-indigo-50 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void fetchPayroll()}
          disabled={loading || dateRangeInvalid}
          className="h-9 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm rounded-xl transition shadow-xs flex items-center gap-2 cursor-pointer"
        >
          <Search className="w-4 h-4" />
          {loading ? 'Đang tải...' : 'Xem báo cáo'}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyQuickMonth(-1)}
            className="h-9 rounded-xl border border-slate-200 dark:border-[#405070] px-3 text-xs font-bold text-slate-700 dark:text-[#c0cbe0] hover:bg-slate-50 dark:hover:bg-[#202a3d] cursor-pointer"
          >
            Tháng trước
          </button>
          <button
            type="button"
            onClick={() => applyQuickMonth(0)}
            className="h-9 rounded-xl border border-slate-200 dark:border-[#405070] px-3 text-xs font-bold text-slate-700 dark:text-[#c0cbe0] hover:bg-slate-50 dark:hover:bg-[#202a3d] cursor-pointer"
          >
            Tháng này
          </button>
        </div>
      </div>

      {(loadError || dateRangeInvalid) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
            <span>{dateRangeInvalid ? 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' : loadError}</span>
          </div>
          {!dateRangeInvalid && (
            <button
              type="button"
              onClick={() => void fetchPayroll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Thử lại
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Tổng buổi dạy</span>
          <p className="text-2xl font-black text-slate-900 dark:text-indigo-50 mt-1 tabular-nums">
            {totalSessions}
          </p>
        </div>
        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Tổng số giờ giảng dạy</span>
          <p className="text-2xl font-black text-slate-900 dark:text-indigo-50 mt-1 tabular-nums">
            {totalHours.toFixed(1)} h
          </p>
        </div>
        <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Tổng lương dự tính</span>
          <p className="text-2xl font-black text-blue-600 dark:text-indigo-300 mt-1 tabular-nums">
            {formatMoney(totalPay)}
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-[#202a3d]/50 border-b border-slate-200 dark:border-[#34415e] text-[11px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
              <tr>
                <th className="p-4">Giáo viên</th>
                <th className="p-4 text-center">Số buổi</th>
                <th className="p-4 text-center">Tổng giờ</th>
                <th className="p-4 text-right">Thành tiền</th>
                <th className="p-4 text-right">Phiếu lương</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-slate-400 dark:text-[#8190ad]">
                    Đang tải dữ liệu bảng lương...
                  </td>
                </tr>
              ) : filteredSummaries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400 dark:text-[#8190ad]">
                    Không có dữ liệu trong khoảng thời gian này
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((s) => (
                  <tr
                    key={s.teacher_id}
                    onClick={() => void openPayrollDetail(s)}
                    className="hover:bg-slate-50 dark:hover:bg-[#2a3550]/40 cursor-pointer transition"
                  >
                    <td className="p-4">
                      <div className="font-bold text-slate-900 dark:text-indigo-50">{s.teacher_name}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-[#8190ad]">{s.teacher_code}</div>
                    </td>
                    <td className="p-4 text-center text-slate-700 dark:text-[#c0cbe0] tabular-nums">
                      {s.session_count}
                    </td>
                    <td className="p-4 text-center text-slate-700 dark:text-[#c0cbe0] tabular-nums">
                      {(Number(s.total_minutes || 0) / 60).toFixed(1)} h
                    </td>
                    <td className="p-4 text-right font-bold text-blue-600 dark:text-indigo-300 tabular-nums">
                      {formatMoney(s.total_pay)}
                    </td>
                    <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => void openPayrollDetail(s)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Chi tiết &amp; Phiếu lương
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filteredSummaries.length > 0 && (
          <PaginationBar
            page={pagination.page}
            totalPages={pagination.totalPages}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            startIndex={pagination.startIndex}
            endIndex={pagination.endIndex}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
            itemLabel="giáo viên"
          />
        )}
      </div>

      <Drawer
        isOpen={Boolean(detailTeacher)}
        onClose={() => {
          setDetailTeacher(null);
          setDetailData(null);
          setDetailError(null);
        }}
        title={detailTeacher ? `Phiếu lương — ${detailTeacher.teacher_name}` : 'Chi tiết bảng lương'}
        subtitle={`${formatDate(startDate)} – ${formatDate(endDate)}`}
        widthClass="max-w-3xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span className="text-xs text-slate-500 dark:text-[#9fb0cc]">
              {detailData ? `${detailData.session_count} buổi · ${(detailData.total_minutes / 60).toFixed(1)} giờ` : ''}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!detailData}
                onClick={() => void handleCopyZaloPayslip()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy phiếu lương Zalo
              </button>
              <button
                type="button"
                disabled={!detailData}
                onClick={() => detailData && printTeacherPayslip(detailData, centerName)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#405070] bg-white dark:bg-[#202a3d] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#2a3550] disabled:opacity-50 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                In phiếu lương
              </button>
            </div>
          </div>
        }
      >
        {detailLoading ? (
          <div className="py-12 text-center text-xs text-slate-400">
            Đang tải chi tiết các buổi dạy trong kỳ...
          </div>
        ) : detailError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200">
            {detailError}
          </div>
        ) : detailData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-[#34415e] dark:bg-[#202a3d]/70">
              <div>
                <div className="text-slate-500 dark:text-[#9fb0cc]">Số buổi hoàn thành</div>
                <div className="mt-1 text-lg font-black text-slate-900 dark:text-indigo-50 tabular-nums">
                  {detailData.session_count} buổi
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-[#9fb0cc]">Tổng thời lượng</div>
                <div className="mt-1 text-lg font-black text-slate-900 dark:text-indigo-50 tabular-nums">
                  {(detailData.total_minutes / 60).toFixed(1)} h
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-[#9fb0cc]">Tổng thù lao</div>
                <div className="mt-1 text-lg font-black text-blue-600 dark:text-indigo-300 tabular-nums">
                  {formatMoney(detailData.total_pay)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#34415e]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#202a3d] border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
                  <tr>
                    <th className="p-3">Ngày</th>
                    <th className="p-3">Giờ</th>
                    <th className="p-3">Lớp / Môn</th>
                    <th className="p-3 text-right">Thời lượng</th>
                    <th className="p-3 text-right">Đơn giá/h</th>
                    <th className="p-3 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#34415e]">
                  {detailData.sessions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        Không có buổi dạy hoàn thành nào trong khoảng ngày đã chọn.
                      </td>
                    </tr>
                  ) : (
                    detailData.sessions.map((s) => (
                      <tr key={s.lesson_id} className="hover:bg-slate-50/70 dark:hover:bg-[#2a3550]/35">
                        <td className="p-3 font-mono whitespace-nowrap">{formatDate(s.date)}</td>
                        <td className="p-3 font-mono whitespace-nowrap">{s.start_time}–{s.end_time}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-indigo-50">
                            {formatClassName(s.class_name) || s.class_name}
                          </div>
                          {s.subject_name && (
                            <div className="text-[10px] text-slate-500 dark:text-[#9fb0cc]">{s.subject_name}</div>
                          )}
                        </td>
                        <td className="p-3 text-right tabular-nums">{(s.minutes / 60).toFixed(1)} h</td>
                        <td className="p-3 text-right tabular-nums text-slate-500 dark:text-[#9fb0cc]">
                          {s.hourly_rate != null ? formatMoney(s.hourly_rate) : '-'}
                        </td>
                        <td className="p-3 text-right font-bold text-blue-600 dark:text-indigo-300 tabular-nums">
                          {formatMoney(s.pay_amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
};
