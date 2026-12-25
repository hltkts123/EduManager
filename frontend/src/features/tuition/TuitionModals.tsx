import React, { useId } from 'react';
import { Check, Copy, Eye, HandCoins, Maximize2, Minimize2, Receipt, RotateCcw } from 'lucide-react';
import { DatePicker } from '../../components/DatePicker';
import { Modal } from '../../components/Modal';
import { formatClassName, formatDate } from '../../utils/formatters';
import { formatChargeAttendance, formatPeriod, formatTemplateOptionLabel, getPeriodEndDate, StudentSummaryItem, TuitionMessageTemplate } from './tuitionUtils';

interface BulkInvoiceModalProps {
  canManageTuition: boolean;
  open: boolean;
  onClose: () => void;
  bulkPeriod: string;
  setBulkPeriod: (value: string) => void;
  setBulkDueDate: (value: string) => void;
  bulkClassId: number | '';
  setBulkClassId: (value: number | '') => void;
  classes: any[];
  setBulkPreview: (value: any) => void;
  setBulkBaseAmount: (value: number | '') => void;
  bulkBaseAmount: number | '';
  bulkFeeLabel: string;
  selectedBulkClass: any | null;
  bulkDueDate: string;
  bulkCutoffDay: number | '';
  setBulkCutoffDay: (value: number | '') => void;
  onPreview: () => void;
  previewLoading: boolean;
  bulkPreview: any;
  bulkCreating: boolean;
  onExecute: () => void;
}

export const BulkInvoiceModal: React.FC<BulkInvoiceModalProps> = ({
  canManageTuition,
  open,
  onClose,
  bulkPeriod,
  setBulkPeriod,
  setBulkDueDate,
  bulkClassId,
  setBulkClassId,
  classes,
  setBulkPreview,
  setBulkBaseAmount,
  bulkBaseAmount,
  bulkFeeLabel,
  selectedBulkClass,
  bulkDueDate,
  bulkCutoffDay,
  setBulkCutoffDay,
  onPreview,
  previewLoading,
  bulkPreview,
  bulkCreating,
  onExecute,
}) => {
  const titleId = useId();
  const periodInputId = useId();
  const classSelectId = useId();
  const amountInputId = useId();
  if (!canManageTuition || !open) return null;

  const bulkUnitSuffix = !selectedBulkClass
    ? 'đ'
    : selectedBulkClass.fee_type === 'per_session'
      ? 'đ / buổi'
      : selectedBulkClass.fee_type === 'per_period'
        ? 'đ / tiết'
        : 'đ / tháng';

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      disableClose={bulkCreating}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
      panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-2xl w-full p-6 shadow-2xl space-y-5 my-8"
    >
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-6 h-6 text-blue-600 dark:text-indigo-300" aria-hidden="true" />
            <h3 id={titleId} className="text-lg font-bold text-gray-900 dark:text-indigo-50">Tạo hóa đơn theo kỳ</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={bulkCreating}
            aria-label="Đóng tạo học phí hàng loạt"
            className="text-gray-400 dark:text-[#70809f] hover:text-gray-600 dark:hover:text-[#aab8d0] font-bold text-lg"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor={periodInputId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Kỳ thu phí (Tháng) <span className="text-rose-500">*</span>
            </label>
            <input
              id={periodInputId}
              type="month"
              value={bulkPeriod}
              onChange={(e) => {
                const period = e.target.value;
                setBulkPeriod(period);
                setBulkDueDate(getPeriodEndDate(period));
                setBulkPreview(null);
              }}
              className="w-full text-sm px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400"
            />
          </div>

          <div>
            <label htmlFor={classSelectId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Phạm vi lớp học
            </label>
            <select
              id={classSelectId}
              value={bulkClassId}
              onChange={(e) => {
                const cid = e.target.value ? Number(e.target.value) : '';
                setBulkClassId(cid);
                setBulkPreview(null);
                if (cid) {
                  const sel = classes.find((c) => c.id === cid);
                  if (sel?.default_fee) {
                    setBulkBaseAmount(sel.default_fee);
                  } else {
                    setBulkBaseAmount('');
                  }
                } else {
                  setBulkBaseAmount('');
                }
              }}
              className="w-full text-sm px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400 bg-white dark:bg-[#141a28]"
            >
              <option value="">Tất cả các lớp đang hoạt động</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatClassName(c.name)} ({c.code}) - {c.fee_type === 'per_session' ? 'Theo buổi' : c.fee_type === 'per_period' ? 'Theo tiết' : 'Theo tháng'}
                  {c.default_fee ? ` (Mặc định: ${Number(c.default_fee).toLocaleString('vi-VN')} đ)` : ' (Chưa có học phí)'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={amountInputId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              {bulkFeeLabel} {!selectedBulkClass?.default_fee && <span className="text-rose-500">*</span>}
            </label>
            <input
              id={amountInputId}
              type="number"
              min="0"
              value={bulkBaseAmount}
              onChange={(e) => {
                const raw = e.target.value;
                setBulkBaseAmount(raw !== '' ? Math.max(0, Number(raw)) : '');
                setBulkPreview(null);
              }}
              placeholder={
                selectedBulkClass?.default_fee
                  ? `Mặc định của lớp: ${Number(selectedBulkClass.default_fee).toLocaleString('vi-VN')} đ`
                  : 'Nhập đơn giá áp dụng'
              }
              className="w-full text-sm px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400"
            />
            {Number(bulkBaseAmount) > 0 && (
              <span className="mt-1 block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                = {Number(bulkBaseAmount).toLocaleString('vi-VN')} {bulkUnitSuffix}
              </span>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Hạn đóng học phí (tự động)
            </label>
            <DatePicker
              value={bulkDueDate}
              onChange={() => undefined}
              disabled
              inputClassName="text-sm px-3 py-2 border-gray-300 dark:border-[#405070] rounded-lg"
            />
            <p className="mt-1 text-[11px] text-gray-500 dark:text-[#8190ad]">Luôn là ngày cuối cùng của tháng đã chọn.</p>
          </div>
        </div>

        {/* Bộ chọn chế độ chốt học phí */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase">
            Chế độ chốt học phí
          </label>
          <div className="grid grid-cols-1 gap-2">
            <label className={`flex items-start gap-2 rounded-lg border p-3 text-xs cursor-pointer transition ${Number(bulkCutoffDay) === 20 ? 'border-blue-400 bg-blue-50 dark:border-indigo-500 dark:bg-indigo-950/40' : 'border-gray-200 dark:border-[#405070]'}`}>
              <input
                type="radio"
                name="bulk-cutoff-mode"
                checked={Number(bulkCutoffDay) === 20}
                onChange={() => { setBulkCutoffDay(20); setBulkPreview(null); }}
                className="mt-0.5 w-4 h-4 text-blue-600 dark:text-indigo-300 focus:ring-blue-500 dark:focus:ring-indigo-400 cursor-pointer"
              />
              <span>
                <span className="font-bold text-gray-900 dark:text-indigo-50">Chốt ngày 20 (Tính cả tháng + Dự tính + Khấu trừ vắng phép)</span>
                <span className="block mt-0.5 text-gray-500 dark:text-[#8190ad]">Khuyến nghị: thu tiền trọn tháng theo quy trình chốt ngày 20.</span>
              </span>
            </label>
            <label className={`flex items-start gap-2 rounded-lg border p-3 text-xs cursor-pointer transition ${Number(bulkCutoffDay) !== 20 ? 'border-gray-300 bg-white dark:border-[#405070] dark:bg-[#202a3d]' : 'border-gray-200 dark:border-[#405070]'}`}>
              <input
                type="radio"
                name="bulk-cutoff-mode"
                checked={Number(bulkCutoffDay) !== 20}
                onChange={() => { setBulkCutoffDay(''); setBulkPreview(null); }}
                className="mt-0.5 w-4 h-4 text-blue-600 dark:text-indigo-300 focus:ring-blue-500 dark:focus:ring-indigo-400 cursor-pointer"
              />
              <span>
                <span className="font-bold text-gray-900 dark:text-indigo-50">Chuẩn (Chỉ tính các buổi đã điểm danh đến hiện tại)</span>
                <span className="block mt-0.5 text-gray-500 dark:text-[#8190ad]">Cách tính cũ: chỉ đếm buổi có mặt/đi trễ tính đến hôm nay.</span>
              </span>
            </label>
          </div>
          {Number(bulkCutoffDay) === 20 && (
            <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] leading-5 text-blue-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
              <div className="font-bold">Cơ chế chốt ngày 20 minh bạch 3 bước:</div>
              <div>1. Đếm các buổi <b>đã học thực tế</b> từ ngày 01 đến ngày 20 theo điểm danh.</div>
              <div>2. Dự tính các buổi <b>từ ngày 21 đến hết tháng</b> theo thời khóa biểu (buổi bị huỷ/xin nghỉ trước sẽ tự loại).</div>
              <div>3. Tự động <b>khấu trừ</b> các buổi nghỉ có phép của phần dự tính tháng trước chưa được hoàn.</div>
            </div>
          )}
        </div>

        {/* Preview Button */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={onPreview}
            disabled={previewLoading}
            className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-200 font-semibold text-sm rounded-lg border border-indigo-200 dark:border-indigo-700/70 flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            {previewLoading ? (
              <>
                <div className="w-4 h-4 border-2 border-indigo-700 border-t-transparent animate-spin rounded-full"></div>
                Đang tính toán...
              </>
            ) : (
              <>
                <Eye className="w-4 h-4" />
                Xem trước danh sách (Preview)
              </>
            )}
          </button>
        </div>

        {/* Preview Results Table */}
        {bulkPreview && (
          <div className="border border-gray-200 dark:border-[#34415e] rounded-xl p-4 bg-gray-50 dark:bg-[#202a3d] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              <div className="text-gray-700 dark:text-[#c0cbe0]">
                Tổng lượt học sinh: <span className="font-bold">{bulkPreview.total_enrollments}</span>
              </div>
              <div className="text-emerald-700 dark:text-emerald-300">
                Sẽ tạo mới: <span className="font-bold">{bulkPreview.new_invoices_count}</span>
              </div>
              <div className="text-gray-500 dark:text-[#8190ad]">
                Đã có hóa đơn (bỏ qua trùng):{' '}
                <span className="font-bold">{bulkPreview.existing_invoices_count}</span>
              </div>
              <div className="text-blue-700">
                Tổng tiền dự kiến:{' '}
                <span className="font-bold">
                  {Number(bulkPreview.total_projected_amount).toLocaleString('vi-VN')} đ
                </span>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto border border-gray-200 dark:border-[#34415e] rounded-lg bg-white dark:bg-[#141a28]">
              <table className="w-full text-xs text-left">
                <thead className="bg-gray-100 dark:bg-[#2c3850] sticky top-0 text-gray-600 dark:text-[#aab8d0]">
                  <tr>
                    <th className="px-3 py-2">Học sinh</th>
                    <th className="px-3 py-2">Lớp</th>
                    <th className="px-3 py-2">Loại phí</th>
                    <th className="px-3 py-2 text-right">Đơn giá</th>
                    <th className="px-3 py-2 text-center">Số lượng</th>
                    <th className="px-3 py-2">Căn cứ tính</th>
                    <th className="px-3 py-2 text-right">Thành tiền</th>
                    <th className="px-3 py-2 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {bulkPreview.items.map((it: any, idx: number) => {
                    const feeTypeName =
                      it.fee_type === 'per_session'
                        ? 'Theo buổi'
                        : it.fee_type === 'per_period'
                        ? 'Theo tiết'
                        : 'Theo tháng';
                    return (
                      <tr key={idx} className="hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]">
                        <td className="px-3 py-1.5 font-medium text-gray-800 dark:text-[#d8e0ef]">
                          {it.student_name} ({it.student_code})
                        </td>
                        <td className="px-3 py-1.5">{formatClassName(it.class_name)}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-600">{feeTypeName}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-slate-700">
                          {it.unit_price !== null && it.unit_price !== undefined
                            ? `${Number(it.unit_price).toLocaleString('vi-VN')} đ`
                            : '-'}
                        </td>
                        <td className="px-3 py-1.5 text-center font-mono">
                          {it.chargeable_count !== null && it.chargeable_count !== undefined
                            ? (it.fee_type === 'per_period'
                                ? `${it.chargeable_count} tiết`
                                : it.fee_type === 'per_session'
                                ? `${it.chargeable_count} buổi`
                                : '1 tháng')
                            : '-'}
                        </td>
                        <td className="px-3 py-1.5 text-slate-500 italic max-w-xs" title={it.calculation_basis || ''}>
                          {it.calculation_basis || '-'}
                          {it.billing_mode === 'cutoff_20' && (
                            <span className="mt-0.5 flex flex-wrap items-center gap-1 not-italic">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold">
                                {it.actual_count ?? 0} thực tế
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/40 text-violet-800 dark:text-violet-200 font-semibold">
                                + {it.projected_count ?? 0} dự kiến
                              </span>
                              {Number(it.deducted_count || 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 font-semibold">
                                  - {it.deducted_count} khấu trừ
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-blue-700 font-mono">
                          {Number(it.calculated_amount).toLocaleString('vi-VN')} đ
                        </td>
                        <td className="px-3 py-1.5 text-center">
                          {it.exists ? (
                            <span className="px-2 py-0.5 rounded text-[11px] bg-gray-100 dark:bg-[#2c3850] text-gray-600 dark:text-[#aab8d0]">
                              Đã có HĐ #{it.existing_invoice_id}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[11px] bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold">
                              + Tạo mới
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-200 dark:border-[#34415e]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-sm font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={onExecute}
            disabled={bulkCreating}
            className="px-5 py-2 bg-blue-600 dark:bg-indigo-500 hover:bg-blue-700 dark:hover:bg-indigo-400 rounded-lg text-sm font-semibold text-white shadow-sm transition disabled:opacity-50 flex items-center gap-2"
          >
            {bulkCreating ? 'Đang tạo...' : 'Tạo hóa đơn học phí'}
          </button>
        </div>
    </Modal>
  );
};

interface TuitionNoticeModalProps {
  canManageTuition: boolean;
  student: StudentSummaryItem | null;
  onClose: () => void;
  selectedPeriod: string;
  selectedMessageTemplateId: number | '';
  onTemplateChange: (value: string) => void;
  messageTemplates: TuitionMessageTemplate[];
  noticeDraft: string;
  setNoticeDraft: (value: string) => void;
  setNoticeCopied: (value: boolean) => void;
  noticeSaving: boolean;
  onSaveDraft: () => void;
  onCopy: () => void;
  noticeCopied: boolean;
}

export const TuitionNoticeModal: React.FC<TuitionNoticeModalProps> = ({
  canManageTuition,
  student,
  onClose,
  selectedPeriod,
  selectedMessageTemplateId,
  onTemplateChange,
  messageTemplates,
  noticeDraft,
  setNoticeDraft,
  setNoticeCopied,
  noticeSaving,
  onSaveDraft,
  onCopy,
  noticeCopied,
}) => {
  const titleId = useId();
  if (!canManageTuition || !student) return null;

  const hasUnfilledPlaceholders = /\[Số tài khoản trung tâm\]|\[Tên ngân hàng\]|\[Chủ tài khoản\]|\[Tên trung tâm\]/i.test(noticeDraft);

  return (
    <Modal
      isOpen={Boolean(student)}
      onClose={onClose}
      disableClose={noticeSaving}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
      panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-2xl w-full p-6 shadow-2xl space-y-4"
    >
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div>
            <h3 id={titleId} className="text-lg font-bold text-gray-900 dark:text-indigo-50">
              Báo thu phí: {student.student_name}
            </h3>
            <p className="mt-1 text-xs text-gray-500 dark:text-[#8190ad]">
              Nội dung đã lấy từ học phí và điểm danh kỳ {formatPeriod(selectedPeriod)}. Bạn có thể chỉnh sửa trước khi gửi cho phụ huynh.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thông báo học phí"
            className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-[#70809f] dark:hover:bg-[#202a3d] dark:hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
          <div className="rounded-lg bg-gray-50 dark:bg-[#202a3d] px-3 py-2">
            <div className="text-gray-500 dark:text-[#8190ad]">Tổng phí</div>
            <div className="mt-1 font-bold text-gray-900 dark:text-indigo-50">{student.total_due.toLocaleString('vi-VN')} đ</div>
          </div>
          <div className="rounded-lg bg-gray-50 dark:bg-[#202a3d] px-3 py-2">
            <div className="text-gray-500 dark:text-[#8190ad]">Đã thanh toán</div>
            <div className="mt-1 font-bold text-emerald-700 dark:text-emerald-300">{student.total_paid.toLocaleString('vi-VN')} đ</div>
          </div>
          <div className="rounded-lg bg-gray-50 dark:bg-[#202a3d] px-3 py-2">
            <div className="text-gray-500 dark:text-[#8190ad]">Còn phải thu</div>
            <div className={`mt-1 font-bold ${student.total_remaining > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-400'}`}>{student.total_remaining.toLocaleString('vi-VN')} đ</div>
          </div>
          <div className="rounded-lg bg-gray-50 dark:bg-[#202a3d] px-3 py-2">
            <div className="text-gray-500 dark:text-[#8190ad]">Số hóa đơn</div>
            <div className="mt-1 font-bold text-gray-900 dark:text-indigo-50">{student.invoice_count}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="text-xs font-semibold text-gray-700 dark:text-[#c0cbe0]">
            Mẫu tin nhắn
            <select
              value={selectedMessageTemplateId}
              onChange={(event) => onTemplateChange(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal text-gray-800 dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef]"
            >
              <option value="">Tự soạn theo dữ liệu học phí</option>
              {messageTemplates.map((template) => <option key={template.id} value={template.id}>{formatTemplateOptionLabel(template)}</option>)}
            </select>
          </label>
          <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] text-blue-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
            <div className="font-bold">Người nhận</div>
            <div className="mt-1">{student.parent_name || 'Chưa có tên phụ huynh'}</div>
            <div>{student.parent_phone || 'Chưa có số điện thoại'}</div>
          </div>
        </div>

        <div>
          <label htmlFor="tuition-notice-draft" className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0]">
            Nội dung thông báo
          </label>
          {hasUnfilledPlaceholders && (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <span>⚠️ <b>Lưu ý:</b> Tin nhắn còn chứa thông tin mẫu <code>[Số tài khoản/Ngân hàng]</code> chưa được cấu hình. Vui lòng cập nhật số tài khoản trước khi gửi phụ huynh.</span>
            </div>
          )}
          <textarea
            id="tuition-notice-draft"
            value={noticeDraft}
            onChange={(event) => {
              setNoticeDraft(event.target.value);
              setNoticeCopied(false);
            }}
            rows={14}
            className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm leading-6 text-gray-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef]"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-gray-200 pt-3 dark:border-[#34415e] sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-[#405070] dark:text-[#c0cbe0] dark:hover:bg-[#202a3d]"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={() => onTemplateChange(String(selectedMessageTemplateId || ''))}
            title="Khôi phục nguyên văn mẫu gốc ban đầu"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-[#405070] dark:text-[#c0cbe0] dark:hover:bg-[#202a3d]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Khôi phục mẫu
          </button>
          <button
            type="button"
            onClick={onSaveDraft}
            disabled={noticeSaving}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-300 px-4 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-50 disabled:opacity-50 dark:border-indigo-700 dark:text-indigo-200 dark:hover:bg-indigo-950/40"
          >
            {noticeSaving ? 'Đang lưu...' : 'Lưu bản nháp'}
          </button>
          <button
            type="button"
            onClick={onCopy}
            disabled={noticeSaving}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            {noticeCopied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {noticeCopied ? 'Đã sao chép' : 'Sao chép nội dung'}
          </button>
        </div>
    </Modal>
  );
};

interface BulkNoticeModalProps {
  canManageTuition: boolean;
  open: boolean;
  onClose: () => void;
  handleBulkNoticeTemplateChange: (value: string) => void;
  messageTemplates: TuitionMessageTemplate[];
  bulkNoticeTemplateId: number | '';
  copyBulkNotice: (studentId?: number) => void;
  studentSummaries: StudentSummaryItem[];
  selectedNoticeStudentIds: number[];
  bulkNoticeDrafts: Record<number, string>;
  setBulkNoticeDrafts: React.Dispatch<React.SetStateAction<Record<number, string>>>;
  bulkNoticeCopying?: boolean;
}

export const BulkNoticeModal: React.FC<BulkNoticeModalProps> = ({
  canManageTuition,
  open,
  onClose,
  handleBulkNoticeTemplateChange,
  messageTemplates,
  bulkNoticeTemplateId,
  copyBulkNotice,
  studentSummaries,
  selectedNoticeStudentIds,
  bulkNoticeDrafts,
  setBulkNoticeDrafts,
  bulkNoticeCopying = false,
}) => {
  const titleId = useId();
  if (!canManageTuition || !open) return null;

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center overflow-y-auto bg-black/50 p-4 dark:bg-black/60"
      panelClassName="my-8 flex max-h-[calc(100vh-4rem)] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white p-6 shadow-2xl dark:bg-[#141a28]"
    >
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 pb-3 dark:border-[#34415e]">
          <div>
            <h3 id={titleId} className="text-lg font-bold text-gray-900 dark:text-indigo-50">Báo phí hàng loạt</h3>
            <p className="mt-1 text-xs text-gray-500 dark:text-[#8190ad]">Xem trước từng tin và sao chép thủ công. Hệ thống chưa tự gửi ra Zalo.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng báo phí hàng loạt" className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-[#202a3d] dark:hover:text-white">✕</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="text-xs font-semibold text-gray-700 dark:text-[#c0cbe0]">
            Mẫu áp dụng
            <select value={bulkNoticeTemplateId} onChange={(event) => handleBulkNoticeTemplateChange(event.target.value)} className="ml-2 rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef]">
              <option value="">Tự soạn theo dữ liệu học phí</option>
              {messageTemplates.map((template) => <option key={template.id} value={template.id}>{formatTemplateOptionLabel(template)}</option>)}
            </select>
          </label>
          <button type="button" disabled={bulkNoticeCopying} onClick={() => void copyBulkNotice()} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"><Copy className="h-3.5 w-3.5" /> {bulkNoticeCopying ? 'Đang sao chép...' : 'Sao chép toàn bộ'}</button>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {studentSummaries.filter((student) => selectedNoticeStudentIds.includes(student.student_id)).map((student) => (
            <article key={student.student_id} className="rounded-xl border border-gray-200 p-3 dark:border-[#34415e]">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div><span className="font-bold text-gray-900 dark:text-indigo-50">{student.student_name}</span><span className="ml-2 text-gray-500 dark:text-[#8190ad]">{student.student_code}</span></div>
                <button type="button" disabled={bulkNoticeCopying} onClick={() => void copyBulkNotice(student.student_id)} className="inline-flex items-center gap-1 rounded-lg border border-blue-300 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50 dark:border-indigo-700 dark:text-indigo-200 dark:hover:bg-indigo-950/40 disabled:opacity-50 cursor-pointer"><Copy className="h-3.5 w-3.5" /> Sao chép tin này</button>
              </div>
              <textarea value={bulkNoticeDrafts[student.student_id] || ''} onChange={(event) => setBulkNoticeDrafts((current) => ({ ...current, [student.student_id]: event.target.value }))} rows={6} className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm leading-6 text-gray-800 outline-none focus:border-blue-500 dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef]" aria-label={`Nội dung báo phí ${student.student_name}`} />
            </article>
          ))}
        </div>
        <div className="mt-4 flex justify-end border-t border-gray-200 pt-3 dark:border-[#34415e]"><button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-[#405070] dark:text-[#c0cbe0] dark:hover:bg-[#202a3d]">Đóng</button></div>
    </Modal>
  );
};

interface TuitionDetailModalProps {
  open: boolean;
  student: StudentSummaryItem | null;
  onClose: () => void;
  selectedPeriod: string;
  isDetailFullscreen: boolean;
  setIsDetailFullscreen: React.Dispatch<React.SetStateAction<boolean>>;
  showChargeDetails: boolean;
  setShowChargeDetails: (value: boolean) => void;
  canManageTuition: boolean;
  onPay: (student: StudentSummaryItem) => void;
}

export const TuitionDetailModal: React.FC<TuitionDetailModalProps> = ({
  open,
  student,
  onClose,
  selectedPeriod,
  isDetailFullscreen,
  setIsDetailFullscreen,
  showChargeDetails,
  setShowChargeDetails,
  canManageTuition,
  onPay,
}) => {
  const titleId = useId();
  if (!open || !student) return null;

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName={`fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center ${isDetailFullscreen ? 'p-0' : 'overflow-y-auto p-4'}`}
      panelClassName={`${isDetailFullscreen ? 'h-full max-h-none max-w-none rounded-none' : 'max-h-[calc(100vh-2rem)] max-w-xl rounded-xl'} bg-white dark:bg-[#141a28] w-full p-6 shadow-2xl flex flex-col gap-4 overflow-hidden`}
    >
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div>
            <h3 id={titleId} className="text-base font-bold text-gray-900 dark:text-indigo-50">
              Chi tiết học phí: {student.student_name}
            </h3>
            <p className="text-xs text-gray-500 dark:text-[#8190ad] font-mono">
              Mã: {student.student_code} • Kỳ: {formatPeriod(selectedPeriod)}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={isDetailFullscreen ? 'Thu nhỏ chi tiết học phí' : 'Phóng to toàn màn hình'}
              title={isDetailFullscreen ? 'Thu nhỏ' : 'Phóng to toàn màn hình'}
              onClick={() => setIsDetailFullscreen((value) => !value)}
              className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-[#aab8d0] dark:hover:bg-[#202a3d] dark:hover:text-white"
            >
              {isDetailFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label="Đóng chi tiết học phí"
              onClick={onClose}
              className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-[#70809f] dark:hover:bg-[#202a3d] dark:hover:text-[#aab8d0]"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs font-semibold text-gray-600 dark:text-[#aab8d0] uppercase tracking-wider">
              Theo từng lớp:
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-[#c0cbe0] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={showChargeDetails}
                onChange={(event) => setShowChargeDetails(event.target.checked)}
                className="w-4 h-4 rounded border-gray-300 dark:border-[#405070] text-blue-600 dark:text-indigo-300 focus:ring-blue-500 dark:focus:ring-indigo-400 cursor-pointer accent-blue-600"
              />
              Chi tiết
            </label>
          </div>

          {student.invoices.length === 0 ? (
            <div className="p-4 bg-gray-50 dark:bg-[#202a3d] rounded-lg text-center text-xs text-gray-500 dark:text-[#8190ad]">
              Học sinh chưa có hóa đơn nào trong kỳ {formatPeriod(selectedPeriod)}.
            </div>
          ) : (
            <div className="divide-y divide-gray-200 dark:divide-[#34415e] border border-gray-200 dark:border-[#34415e] rounded-lg overflow-hidden">
              {student.invoices.map((inv) => (
                <div key={inv.id} className="p-3 bg-white dark:bg-[#141a28] text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-gray-900 dark:text-indigo-50">{formatClassName(inv.class_name)}</div>
                      <div className="text-gray-400 dark:text-[#70809f] text-[11px]">
                        HĐ #{inv.id} • Hạn: {inv.due_date ? formatDate(inv.due_date) : 'Không có'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-gray-900 dark:text-indigo-50">
                        {Number(inv.total_due).toLocaleString('vi-VN')} đ
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8190ad]">
                        Đã đóng: {Number(inv.total_paid).toLocaleString('vi-VN')} đ • Còn nợ:{' '}
                        <span className={`font-semibold ${Number(inv.remaining) > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {Number(inv.remaining).toLocaleString('vi-VN')} đ
                        </span>
                      </div>
                    </div>
                  </div>

                  {showChargeDetails && (
                    <div className="mt-3 rounded-lg border border-blue-100 dark:border-indigo-900/50 bg-blue-50 dark:bg-indigo-950/60 overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-blue-900 dark:text-indigo-200 border-b border-blue-100 dark:border-indigo-900/50">
                        <span>Chi tiết ca và ngày thu</span>
                        {inv.billing_mode === 'cutoff_20' && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white font-bold">
                            Chốt ngày {inv.cutoff_day ?? 20}
                          </span>
                        )}
                      </div>
                      {inv.billing_mode === 'cutoff_20' && (
                        <div className="space-y-0.5 border-b border-blue-100 dark:border-indigo-900/50 bg-white px-3 py-2 text-[11px] dark:bg-[#141a28]">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-gray-600 dark:text-[#8190ad]">Tiền buổi đã học (01 → 20):</span>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                              {Number(inv.actual_amount ?? Number(inv.actual_count || 0) * Number(inv.unit_price || 0)).toLocaleString('vi-VN')} đ
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-gray-600 dark:text-[#8190ad]">Tiền buổi dự kiến ({Number(inv.cutoff_day || 20) + 1} → hết tháng):</span>
                            <span className="font-semibold text-violet-700 dark:text-violet-300">
                              + {Number(inv.projected_amount ?? Number(inv.projected_count || 0) * Number(inv.unit_price || 0)).toLocaleString('vi-VN')} đ
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-gray-600 dark:text-[#8190ad]">Khấu trừ nghỉ có phép kỳ trước:</span>
                            <span className="font-semibold text-amber-700 dark:text-amber-300">
                              - {Number(inv.deduction_amount ?? 0).toLocaleString('vi-VN')} đ
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 border-t border-blue-100 pt-1 dark:border-[#34415e]">
                            <span className="font-bold text-blue-900 dark:text-indigo-50">Tổng học phí phải thu:</span>
                            <span className="font-bold text-rose-700 dark:text-rose-300">
                              {Number(inv.total_due).toLocaleString('vi-VN')} đ
                            </span>
                          </div>
                        </div>
                      )}
                      {inv.charge_details?.length ? (
                        <div className="divide-y divide-blue-100 dark:divide-indigo-900/50">
                          {inv.charge_details.map((detail: any) => {
                            const isDeduction = detail.category === 'deduction';
                            const isProjected = detail.category === 'projected';
                            const amount = Number(detail.amount || 0);
                            return (
                              <div
                                key={`${detail.category || 'actual'}-${detail.lesson_id}`}
                                className={`flex items-center justify-between gap-3 px-3 py-2 ${isDeduction ? 'bg-amber-50/70 dark:bg-amber-950/20' : isProjected && detail.is_chargeable ? 'bg-violet-50/70 dark:bg-violet-950/20' : ''}`}
                              >
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-gray-800 dark:text-[#d8e0ef]">
                                    <span>Ca ngày {formatDate(detail.date)} • {detail.time}</span>
                                    {isProjected && detail.is_chargeable && (
                                      <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 dark:bg-violet-950/40 dark:text-violet-200">
                                        Dự kiến theo TKB
                                      </span>
                                    )}
                                    {isDeduction && (
                                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                                        Khấu trừ tháng trước
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-gray-500 dark:text-[#8190ad]">
                                    {formatChargeAttendance(detail.attendance_status)}
                                    {inv.fee_type === 'per_period' && ` • ${detail.periods} tiết`}
                                    {isDeduction && detail.note ? ` • ${detail.note}` : ''}
                                  </div>
                                </div>
                                <div className={`font-bold whitespace-nowrap ${amount < 0 ? 'text-amber-700 dark:text-amber-300' : amount > 0 ? 'text-gray-900 dark:text-indigo-50' : 'text-gray-500 dark:text-[#8190ad]'}`}>
                                  {amount < 0
                                    ? `-${Math.abs(amount).toLocaleString('vi-VN')} đ`
                                    : `${amount.toLocaleString('vi-VN')} đ`}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-3 py-2 text-[11px] text-gray-500 dark:text-[#8190ad]">
                          {inv.billing_note || 'Khoản thu này không có chi tiết theo ca.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Total summary */}
          <div className="bg-blue-50 dark:bg-indigo-950/40 border border-blue-100 dark:border-indigo-900/50 rounded-lg p-3 flex items-center justify-between text-xs">
            <span className="font-bold text-blue-900 dark:text-indigo-200">Tổng cộng công nợ học sinh:</span>
            <div className="text-right">
              <div
                className={`font-bold text-base ${
                  student.total_remaining > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {student.total_remaining.toLocaleString('vi-VN')} đ
              </div>
              <div className="text-[11px] text-gray-500 dark:text-[#8190ad]">
                (Tổng phí: {student.total_due.toLocaleString('vi-VN')} đ - Đã đóng:{' '}
                {student.total_paid.toLocaleString('vi-VN')} đ)
              </div>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-gray-200 pt-3 dark:border-[#34415e]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-xs font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
          >
            Đóng
          </button>
          {canManageTuition && student.total_remaining > 0 && (
            <button
              type="button"
              onClick={() => onPay(student)}
              className="px-4 py-2 bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-lg text-xs font-bold shadow-sm"
            >
              Thu học phí ngay
            </button>
          )}
        </div>
    </Modal>
  );
};

interface PaymentModalProps {
  canManageTuition: boolean;
  open: boolean;
  student: StudentSummaryItem | null;
  invoice: any | null;
  onClose: () => void;
  onSubmit: (event: React.FormEvent) => void;
  payAmount: number;
  setPayAmount: (value: number) => void;
  paymentAmountInvalid: boolean;
  payableLimit: number;
  payMethod: string;
  setPayMethod: (value: string) => void;
  payContent: string;
  setPayContent: (value: string) => void;
  paySubmitting: boolean;
  // TASK-04: sau khi thu tiền thành công, hiển thị màn xác nhận kèm nút
  // sao chép tin nhắn gửi Zalo cho phụ huynh
  paySuccess: boolean;
  onCopyPaymentConfirmation: () => void;
  noticePeriod: string;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  canManageTuition,
  open,
  student,
  invoice,
  onClose,
  onSubmit,
  payAmount,
  setPayAmount,
  paymentAmountInvalid,
  payableLimit,
  payMethod,
  setPayMethod,
  payContent,
  setPayContent,
  paySubmitting,
  paySuccess,
  onCopyPaymentConfirmation,
  noticePeriod,
}) => {
  const titleId = useId();
  const payAmountId = useId();
  const payMethodId = useId();
  const payContentId = useId();
  if (!canManageTuition || !open || !student) return null;

  if (paySuccess) {
    return (
      <Modal
        isOpen={open}
        onClose={onClose}
        ariaLabelledBy={titleId}
        backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4"
        panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4"
      >
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <Check className="w-6 h-6" aria-hidden="true" />
            <h3 id={titleId} className="text-base font-bold text-gray-900 dark:text-indigo-50">Đã thu học phí</h3>
          </div>
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3 rounded-lg text-xs">
            Đã nhận <strong className="text-emerald-700 dark:text-emerald-300">
              {Number(payAmount || 0).toLocaleString('vi-VN')} đ
            </strong>{' '}
            — <strong>{student.student_name}</strong> ({student.student_code})
            {invoice ? ` · HD#${invoice.id}` : ` · Kỳ ${formatPeriod(noticePeriod)}`}.
          </div>
          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-xs font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={onCopyPaymentConfirmation}
              className="px-4 py-2 bg-sky-600 hover:bg-sky-700 rounded-lg text-xs font-bold text-white shadow-sm transition flex items-center gap-1.5"
              title="Sao chép tin nhắn xác nhận Zalo"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Sao chép tin nhắn Zalo
            </button>
          </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      disableClose={paySubmitting}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4"
      panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-md w-full p-6 shadow-2xl"
    >
      <form
        onSubmit={onSubmit}
        className="space-y-4"
      >
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <HandCoins className="w-5 h-5" aria-hidden="true" />
            <h3 id={titleId} className="text-base font-bold text-gray-900 dark:text-indigo-50">Thu học phí</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={paySubmitting}
            aria-label="Đóng thu học phí"
            className="text-gray-400 dark:text-[#70809f] hover:text-gray-600 dark:hover:text-[#aab8d0] font-bold text-lg"
          >
            ✕
          </button>
        </div>

        <div className="bg-gray-50 dark:bg-[#202a3d] p-3 rounded-lg text-xs space-y-1">
          <div>
            <strong>{student.student_name}</strong> ({student.student_code}) · Nợ:{' '}
            <strong
              className={
                student.total_remaining > 0
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {student.total_remaining.toLocaleString('vi-VN')} đ
            </strong>
          </div>
          {invoice && (
            <div className="text-blue-700 dark:text-indigo-300">
              HD#{invoice.id} · Còn nợ: {Number(invoice.remaining).toLocaleString('vi-VN')} đ
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor={payAmountId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Số tiền (VNĐ) <span className="text-rose-500">*</span>
            </label>
            <input
              id={payAmountId}
              type="number"
              min="1"
              step="any"
              max={invoice ? invoice.remaining : student.total_remaining}
              value={payAmount}
              onChange={(e) => setPayAmount(Number(e.target.value))}
              required
              aria-invalid={paymentAmountInvalid}
              className={`w-full text-base font-bold text-emerald-800 dark:text-emerald-200 px-3 py-2 border rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400 ${paymentAmountInvalid ? 'border-rose-300 focus:ring-rose-500' : 'border-gray-300 dark:border-[#405070]'}`}
            />
            <div className={`mt-1 text-[11px] ${paymentAmountInvalid ? 'text-rose-600 dark:text-rose-300' : 'text-gray-500 dark:text-[#8190ad]'}`}>
              {paymentAmountInvalid
                ? `Số tiền từ 1 đến ${payableLimit.toLocaleString('vi-VN')} đ`
                : `Tối đa: ${payableLimit.toLocaleString('vi-VN')} đ`}
            </div>
          </div>

          <div>
            <label htmlFor={payMethodId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Phương thức
            </label>
            <select
              id={payMethodId}
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400 bg-white dark:bg-[#141a28]"
            >
              <option value="transfer">Chuyển khoản</option>
              <option value="cash">Tiền mặt</option>
              <option value="momo">QR / Ví điện tử</option>
              <option value="other">Khác</option>
            </select>
          </div>

          <div>
            <label htmlFor={payContentId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Nội dung
            </label>
            <input
              id={payContentId}
              type="text"
              value={payContent}
              onChange={(e) => setPayContent(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-200 dark:border-[#34415e]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-xs font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={paySubmitting || paymentAmountInvalid}
            className="px-5 py-2 bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-700 dark:hover:bg-emerald-600 rounded-lg text-xs font-bold text-white shadow-sm transition disabled:opacity-50"
          >
            {paySubmitting ? 'Đang lưu...' : 'Xác nhận thu'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

interface BulkPaymentModalProps {
  canManageTuition: boolean;
  open: boolean;
  onClose: () => void;
  period: string;
  students: StudentSummaryItem[];
  method: string;
  setMethod: (value: string) => void;
  notes: string;
  setNotes: (value: string) => void;
  submitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const BulkPaymentModal: React.FC<BulkPaymentModalProps> = ({
  canManageTuition,
  open,
  onClose,
  period,
  students,
  method,
  setMethod,
  notes,
  setNotes,
  submitting,
  onSubmit,
}) => {
  const titleId = useId();
  const methodId = useId();
  const notesId = useId();
  if (!canManageTuition || !open || students.length === 0) return null;

  const totalAmount = students.reduce((sum, s) => sum + Number(s.total_remaining || 0), 0);

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      disableClose={submitting}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4"
      panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-lg w-full p-6 shadow-2xl"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <HandCoins className="w-5 h-5" aria-hidden="true" />
            <h3 id={titleId} className="text-base font-bold text-gray-900 dark:text-indigo-50">
              Thu hàng loạt — Kỳ {formatPeriod(period)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng thu học phí hàng loạt"
            className="text-gray-400 dark:text-[#70809f] hover:text-gray-600 dark:hover:text-[#aab8d0] font-bold text-lg"
          >
            ✕
          </button>
        </div>

        <div className="flex items-center justify-between rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 text-xs">
          <span className="font-semibold text-emerald-800 dark:text-emerald-200">
            {students.length} học sinh còn nợ
          </span>
          <span className="font-bold text-emerald-700 dark:text-emerald-300">
            Tổng: {totalAmount.toLocaleString('vi-VN')} đ
          </span>
        </div>

        <div className="max-h-44 overflow-y-auto divide-y divide-gray-200 dark:divide-[#34415e] rounded-lg border border-gray-200 dark:border-[#34415e]">
          {students.map((st) => (
            <div key={st.student_id} className="flex items-center justify-between px-3 py-2 text-xs">
              <div className="min-w-0 truncate font-medium text-gray-900 dark:text-indigo-50">
                {st.student_name}{' '}
                <span className="text-gray-500 dark:text-[#8190ad] font-mono">({st.student_code})</span>
              </div>
              <span className="ml-3 shrink-0 font-bold text-rose-600 dark:text-rose-300 tabular-nums">
                {Number(st.total_remaining || 0).toLocaleString('vi-VN')} đ
              </span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={methodId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Phương thức
            </label>
            <select
              id={methodId}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400 bg-white dark:bg-[#141a28]"
            >
              <option value="transfer">Chuyển khoản</option>
              <option value="cash">Tiền mặt</option>
              <option value="momo">QR / Ví điện tử</option>
              <option value="other">Khác</option>
            </select>
          </div>
          <div>
            <label htmlFor={notesId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
              Ghi chú
            </label>
            <input
              id={notesId}
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tùy chọn..."
              className="w-full text-xs px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-blue-500 dark:focus:ring-indigo-400"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-200 dark:border-[#34415e]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-xs font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-700 dark:hover:bg-emerald-600 rounded-lg text-xs font-bold text-white shadow-sm transition disabled:opacity-50"
          >
            {submitting ? 'Đang thu...' : `Xác nhận thu (${students.length} HS)`}
          </button>
        </div>
      </form>
    </Modal>
  );
};

interface BulkVoidPaymentModalProps {
  canManageTuition: boolean;
  open: boolean;
  onClose: () => void;
  period: string;
  students: StudentSummaryItem[];
  reason: string;
  setReason: (value: string) => void;
  submitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const BulkVoidPaymentModal: React.FC<BulkVoidPaymentModalProps> = ({
  canManageTuition,
  open,
  onClose,
  period,
  students,
  reason,
  setReason,
  submitting,
  onSubmit,
}) => {
  const titleId = useId();
  const reasonId = useId();
  if (!canManageTuition || !open || students.length === 0) return null;

  const totalPaid = students.reduce((sum, s) => sum + Number(s.total_paid || 0), 0);

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      disableClose={submitting}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center p-4"
      panelClassName="bg-white dark:bg-[#141a28] rounded-xl max-w-lg w-full p-6 shadow-2xl"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#34415e] pb-3">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
            <RotateCcw className="w-5 h-5" aria-hidden="true" />
            <h3 id={titleId} className="text-base font-bold text-gray-900 dark:text-indigo-50">
              Hoàn thu — Kỳ {formatPeriod(period)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng hoàn thu học phí"
            className="text-gray-400 dark:text-[#70809f] hover:text-gray-600 dark:hover:text-[#aab8d0] font-bold text-lg"
          >
            ✕
          </button>
        </div>

        <div className="flex items-center justify-between rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-3 py-2 text-xs">
          <span className="font-semibold text-amber-800 dark:text-amber-200">
            {students.length} học sinh
          </span>
          <span className="font-bold text-rose-700 dark:text-rose-300">
            Hoàn tác: {totalPaid.toLocaleString('vi-VN')} đ
          </span>
        </div>

        <div className="max-h-44 overflow-y-auto divide-y divide-gray-200 dark:divide-[#34415e] rounded-lg border border-gray-200 dark:border-[#34415e]">
          {students.map((st) => (
            <div key={st.student_id} className="flex items-center justify-between px-3 py-2 text-xs">
              <div className="min-w-0 truncate font-medium text-gray-900 dark:text-indigo-50">
                {st.student_name}{' '}
                <span className="text-gray-500 dark:text-[#8190ad] font-mono">({st.student_code})</span>
              </div>
              <span className="ml-3 shrink-0 font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {Number(st.total_paid || 0).toLocaleString('vi-VN')} đ
              </span>
            </div>
          ))}
        </div>

        <div>
          <label htmlFor={reasonId} className="block text-xs font-semibold text-gray-700 dark:text-[#c0cbe0] uppercase mb-1">
            Lý do hoàn thu
          </label>
          <input
            id={reasonId}
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ghi nhận nhầm..."
            className="w-full text-xs px-3 py-2 border border-gray-300 dark:border-[#405070] rounded-lg focus:ring-1 focus:ring-rose-500 dark:focus:ring-rose-400"
          />
          <div className="mt-1.5 text-[11px] text-gray-500 dark:text-[#8190ad]">
            Phiếu thu chuyển sang Đã hủy và lưu nhật ký, không xóa cứng dữ liệu.
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-200 dark:border-[#34415e]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 border border-gray-300 dark:border-[#405070] rounded-lg text-xs font-medium text-gray-700 dark:text-[#c0cbe0] hover:bg-gray-50 dark:bg-[#202a3d] dark:hover:bg-[#2a3550]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 bg-rose-600 dark:bg-rose-700 hover:bg-rose-700 dark:hover:bg-rose-600 rounded-lg text-xs font-bold text-white shadow-sm transition disabled:opacity-50"
          >
            {submitting ? 'Đang hoàn thu...' : `Xác nhận hoàn thu (${students.length} HS)`}
          </button>
        </div>
      </form>
    </Modal>
  );
};
