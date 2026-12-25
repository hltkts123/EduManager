import { formatClassName, formatDate } from '../../utils/formatters';
import { SortOption } from '../../components/SortDropdown';
import { OrganizationSettings } from '../../types';

export interface ClassItem {
  id: number;
  code: string;
  name: string;
  fee?: number;
}

export interface StudentSummaryItem {
  student_id: number;
  student_code: string;
  student_name: string;
  grade?: number | null;
  student_phone: string;
  parent_phone: string;
  parent_name?: string;
  parent_consent_status?: string;
  classes: ClassItem[];
  invoices: any[];
  invoice_count: number;
  total_due: number;
  total_paid: number;
  total_remaining: number;
  overall_status: 'paid' | 'partial' | 'unpaid' | 'no_invoice';
}

export type TuitionSortField = 'student_name' | 'grade' | 'total_due' | 'total_paid' | 'remaining' | 'status';
export type StudentSummaryColumnKey = 'select' | 'student' | 'grade' | 'classes' | 'total_due' | 'total_paid' | 'remaining' | 'status' | 'actions';
export type InvoiceColumnKey = 'select' | 'invoice' | 'student' | 'grade' | 'class' | 'total_due' | 'total_paid' | 'remaining' | 'status' | 'due_date' | 'actions';

export interface TuitionMessageTemplate {
  id: number;
  name: string;
  category: string;
  content: string;
  is_default: boolean;
  is_active: boolean;
}

// TASK-04: nhãn phân loại 4 danh mục mẫu tin nhắn chuẩn hóa (hiển thị kèm badge emoji)
export const TEMPLATE_CATEGORY_META: Record<string, { tag: string }> = {
  tuition_cutoff_20: { tag: '🔵 [Chốt ngày 20]' },
  monthly_academic_tuition: { tag: '🟢 [Báo cáo tháng]' },
  friendly_reminder: { tag: '🟠 [Nhắc nợ]' },
  payment_confirmation: { tag: '🟣 [Xác nhận]' },
};

export const formatTemplateOptionLabel = (template: TuitionMessageTemplate): string => {
  const meta = TEMPLATE_CATEGORY_META[template.category];
  const base = `${template.name}${template.is_default ? ' · Mặc định' : ''}`;
  return meta ? `${meta.tag} ${base}` : base;
};

export const TUITION_SORT_OPTIONS: SortOption<TuitionSortField>[] = [
  { key: 'student_name', label: 'Học sinh', ascShort: 'A → Z', descShort: 'Z → A', ascLabel: 'A → Z (Tăng dần)', descLabel: 'Z → A (Giảm dần)' },
  { key: 'grade', label: 'Khối', ascShort: '1 → 12', descShort: '12 → 1', ascLabel: 'Khối 1 → Khối 12 (Tăng dần)', descLabel: 'Khối 12 → Khối 1 (Giảm dần)' },
  { key: 'total_due', label: 'Tổng học phí', ascShort: 'Thấp → Cao', descShort: 'Cao → Thấp', ascLabel: 'Thấp → Cao (Tăng dần)', descLabel: 'Cao → Thấp (Giảm dần)' },
  { key: 'total_paid', label: 'Đã thanh toán', ascShort: 'Thấp → Cao', descShort: 'Cao → Thấp', ascLabel: 'Thấp → Cao (Tăng dần)', descLabel: 'Cao → Thấp (Giảm dần)' },
  { key: 'remaining', label: 'Còn nợ', ascShort: 'Thấp → Cao', descShort: 'Cao → Thấp', ascLabel: 'Thấp → Cao (Tăng dần)', descLabel: 'Cao → Thấp (Giảm dần)' },
  { key: 'status', label: 'Trạng thái', ascShort: 'A → Z', descShort: 'Z → A', ascLabel: 'A → Z (Tăng dần)', descLabel: 'Z → A (Giảm dần)' },
];

export const SUMMARY_COLUMN_WIDTHS: Record<StudentSummaryColumnKey, number> = {
  select: 48,
  student: 220,
  grade: 100,
  classes: 260,
  total_due: 180,
  total_paid: 160,
  remaining: 150,
  status: 160,
  actions: 230,
};

export const INVOICE_COLUMN_WIDTHS: Record<InvoiceColumnKey, number> = {
  select: 48,
  invoice: 120,
  student: 210,
  grade: 100,
  class: 150,
  total_due: 150,
  total_paid: 140,
  remaining: 140,
  status: 140,
  due_date: 130,
  actions: 130,
};

export const SUMMARY_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.tuition.summary-column-widths.v1';
export const INVOICE_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.tuition.invoice-column-widths.v1';

export const getCurrentPeriod = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export const getCurrentDateInput = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const getPeriodEndDate = (period: string) => {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return getCurrentDateInput();
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
};

export const formatPeriod = (period?: string | null) => {
  if (!period) return '';
  const [year, month] = period.split('-');
  return year && month ? `${month}/${year}` : period;
};

export const formatChargeAttendance = (status?: string) => {
  switch (status) {
    case 'present': return 'Có mặt';
    case 'late': return 'Đi trễ';
    case 'absent': return 'Vắng không phép';
    case 'excused': return 'Nghỉ có phép';
    case 'projected': return 'Dự kiến theo TKB';
    default: return 'Chưa điểm danh';
  }
};

// Tổng hợp cơ cấu 3 nhóm (đã học / dự kiến / khấu trừ) của các hóa đơn chốt ngày 20
const collectCutoffTotals = (invoices: any[]) => {
  const cutoffInvoices = invoices.filter((invoice: any) => invoice.billing_mode === 'cutoff_20');
  const sumField = (field: string) => cutoffInvoices.reduce(
    (total: number, invoice: any) => total + Number(invoice[field] || 0),
    0,
  );
  return {
    actualCount: sumField('actual_count'),
    projectedCount: sumField('projected_count'),
    deductedCount: sumField('deducted_count'),
    deductionAmount: sumField('deduction_amount'),
  };
};

// Giá trị mặc định khi trung tâm chưa khai báo STK trong Cài đặt
export const DEFAULT_TRANSFER_INFO = '• Chưa cấu hình số tài khoản chuyển khoản — vui lòng cập nhật trong Cài đặt trung tâm.';

export const formatTransferSyntax = (
  syntaxTemplate: string | null | undefined,
  student: Pick<StudentSummaryItem, 'student_code' | 'student_name'>,
  period: string,
): string => {
  const base = (syntaxTemplate || '[Mã HS] [Họ tên] HP [Kỳ]').trim();
  return base
    .replace(/\[Mã HS\]/gi, student.student_code || '')
    .replace(/\[Họ tên\]/gi, student.student_name || '')
    .replace(/\[Kỳ\]/gi, formatPeriod(period));
};

export const buildTransferInfo = (
  org: OrganizationSettings | null | undefined,
  student: Pick<StudentSummaryItem, 'student_code' | 'student_name'>,
  period: string,
): string => {
  const accountNumber = (org?.bank_account_number || '').trim();
  if (!accountNumber) {
    const hotline = (org?.hotline || '').trim();
    return hotline
      ? `• Chưa cấu hình số tài khoản chuyển khoản — vui lòng cập nhật trong Cài đặt trung tâm hoặc liên hệ ${hotline}.`
      : DEFAULT_TRANSFER_INFO;
  }
  const lines = [`• STK: ${accountNumber}`];
  if (org?.bank_name?.trim()) lines.push(`• Ngân hàng: ${org.bank_name.trim()}`);
  const holder = org?.bank_account_holder?.trim() || org?.center_name?.trim();
  if (holder) lines.push(`• Chủ tài khoản: ${holder}`);
  lines.push(`• Cú pháp: ${formatTransferSyntax(org?.transfer_syntax, student, period)}`);
  return lines.join('\n');
};

const toNumberValue = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[^\d.-]/g, '');
  if (!digits || digits === '-' || digits === '.') return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Lược bỏ dòng/khối thừa khi dữ liệu rỗng (đồng bộ thuật toán backend):
 *  - Dòng khấu trừ ({so_buoi_khau_tru}/{tien_khau_tru}) ẩn khi số buổi <= 0.
 *  - Dòng buổi dự kiến ({so_buoi_du_kien}) ẩn khi số buổi <= 0.
 *  - Khối "Thông tin chuyển khoản" ẩn khi {con_no} <= 0 (đã đóng đủ).
 */
const pruneTemplateLines = (template: string, _values: Record<string, string>, numbers: Record<string, number | null>): string[] => {
  const deducted = numbers.so_buoi_khau_tru;
  const projected = numbers.so_buoi_du_kien;
  const conNo = numbers.con_no;
  const transferHidden = conNo !== null && conNo <= 0;
  const transferHeaderPattern = /^\s*thông tin chuyển khoản\s*:?\s*$/i;

  const lines = template.split('\n');
  const result: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const keysInLine = Array.from(line.matchAll(/\{([^{}\s]+)\}/g), (m) => m[1]);
    if (keysInLine.includes('so_buoi_khau_tru') || keysInLine.includes('tien_khau_tru')) {
      if (deducted === null || deducted <= 0) continue;
    }
    if (keysInLine.includes('so_buoi_du_kien') && (projected === null || projected <= 0)) {
      continue;
    }
    if (transferHidden) {
      if (keysInLine.includes('thong_tin_chuyen_khoan')) continue;
      if (transferHeaderPattern.test(line)) {
        while (index + 1 < lines.length && lines[index + 1].trim() !== '') index += 1;
        continue;
      }
    }
    result.push(line);
  }
  return result;
};

export const buildTuitionNotice = (student: StudentSummaryItem, period: string) => {
  const details = student.invoices.flatMap((invoice: any) => invoice.charge_details || []);
  const presentCount = details.filter((detail: any) => ['present', 'late'].includes(detail.attendance_status)).length;
  const absentCount = details.filter((detail: any) => ['absent', 'excused'].includes(detail.attendance_status)).length;
  const excusedCount = details.filter((detail: any) => detail.attendance_status === 'excused').length;
  const unexcusedCount = details.filter((detail: any) => detail.attendance_status === 'absent').length;
  const unmarkedCount = details.filter((detail: any) => !detail.attendance_status || detail.attendance_status === 'unmarked').length;
  const cutoff = collectCutoffTotals(student.invoices || []);
  const classNames = student.classes.map((item) => formatClassName(item.name)).join(', ');
  const dueDates = Array.from(new Set(
    student.invoices
      .map((invoice: any) => invoice.due_date)
      .filter(Boolean),
  ));

  const lines = [
    `Kính gửi ${student.parent_name || 'Quý phụ huynh'} của em ${student.student_name} (${student.student_code}),`,
    '',
    `Trung tâm xin thông báo học phí kỳ ${formatPeriod(period)} của em ${student.student_name}${classNames ? ` (${classNames})` : ''}:`,
    `- Tổng học phí: ${student.total_due.toLocaleString('vi-VN')} đ`,
    `- Đã thanh toán: ${student.total_paid.toLocaleString('vi-VN')} đ`,
    `- Còn phải thu: ${student.total_remaining.toLocaleString('vi-VN')} đ`,
  ];

  if (details.length > 0) {
    if (cutoff.actualCount > 0 || cutoff.projectedCount > 0 || cutoff.deductedCount > 0) {
      // Hóa đơn chốt ngày 20: hiển thị minh bạch 3 nhóm buổi học
      lines.push(`- Số buổi đã học: ${cutoff.actualCount} buổi`);
      if (cutoff.projectedCount > 0) {
        lines.push(`- Số buổi dự kiến đến hết tháng: ${cutoff.projectedCount} buổi`);
      }
      if (cutoff.deductedCount > 0) {
        lines.push(`- Khấu trừ ${cutoff.deductedCount} buổi nghỉ có phép tháng trước: -${cutoff.deductionAmount.toLocaleString('vi-VN')} đ`);
      }
    } else {
      lines.push(`- Số buổi học: ${details.length} buổi`);
      lines.push(`- Có mặt/đi trễ: ${presentCount} buổi`);
      if (absentCount > 0) {
        lines.push(`- Vắng có phép: ${excusedCount} buổi`);
        lines.push(`- Vắng không phép: ${unexcusedCount} buổi`);
      }
      if (unmarkedCount > 0) {
        lines.push(`- Chưa điểm danh: ${unmarkedCount} buổi`);
      }
    }
  } else {
    lines.push('- Chưa có dữ liệu ca học/điểm danh trong kỳ này.');
  }

  if (dueDates.length > 0) {
    lines.push(`- Hạn thanh toán: ${dueDates.map((value) => formatDate(value)).join(', ')}`);
  }

  lines.push('', 'Kính mong Quý phụ huynh sắp xếp thanh toán đúng hạn. Xin cảm ơn!');
  return lines.join('\n');
};

export const renderTuitionTemplate = (
  template: string,
  student: StudentSummaryItem,
  period: string,
  extraValues: Record<string, string> = {},
) => {
  const details = student.invoices.flatMap((invoice: any) => invoice.charge_details || []);
  const presentCount = details.filter((detail: any) => ['present', 'late'].includes(detail.attendance_status)).length;
  const absentCount = details.filter((detail: any) => ['absent', 'excused'].includes(detail.attendance_status)).length;
  const cutoff = collectCutoffTotals(student.invoices || []);
  const hasCutoffData = cutoff.actualCount > 0 || cutoff.projectedCount > 0 || cutoff.deductedCount > 0;
  const transferInfo = extraValues.thong_tin_chuyen_khoan?.trim() || DEFAULT_TRANSFER_INFO;
  const values: Record<string, string> = {
    ten_hoc_sinh: student.student_name,
    ten_phu_huynh: student.parent_name || 'Quý phụ huynh',
    ma_hoc_sinh: student.student_code,
    ten_lop: student.classes.map((item) => formatClassName(item.name)).join(', ') || 'Chưa có dữ liệu',
    ky_hoc: formatPeriod(period),
    tong_hoc_phi: `${student.total_due.toLocaleString('vi-VN')} đ`,
    da_thanh_toan: `${student.total_paid.toLocaleString('vi-VN')} đ`,
    con_no: `${student.total_remaining.toLocaleString('vi-VN')} đ`,
    han_thanh_toan: Array.from(new Set(student.invoices.map((invoice: any) => invoice.due_date).filter(Boolean))).map((value) => formatDate(value)).join(', ') || 'Chưa có dữ liệu',
    so_buoi: details.length ? String(details.length) : 'Chưa có dữ liệu',
    so_buoi_co_mat: details.length ? String(presentCount) : 'Chưa có dữ liệu',
    so_buoi_vang: details.length ? String(absentCount) : 'Chưa có dữ liệu',
    so_buoi_da_hoc: hasCutoffData ? String(cutoff.actualCount) : 'Chưa có dữ liệu',
    so_buoi_du_kien: hasCutoffData ? String(cutoff.projectedCount) : 'Chưa có dữ liệu',
    so_buoi_khau_tru: hasCutoffData ? String(cutoff.deductedCount) : 'Chưa có dữ liệu',
    tien_khau_tru: cutoff.deductedCount > 0 ? `-${cutoff.deductionAmount.toLocaleString('vi-VN')} đ` : 'Chưa có dữ liệu',
    thong_tin_chuyen_khoan: transferInfo,
    so_tien_thanh_toan: extraValues.so_tien_thanh_toan || 'Chưa có dữ liệu',
    ...extraValues,
  };
  const numbers: Record<string, number | null> = {
    so_buoi_khau_tru: hasCutoffData ? cutoff.deductedCount : null,
    so_buoi_du_kien: hasCutoffData ? cutoff.projectedCount : null,
    con_no: toNumberValue(values.con_no),
  };
  const prunedLines = pruneTemplateLines(template, values, numbers);
  const rendered = prunedLines
    .map((line) => line.replace(/\{([^{}\s]+)\}/g, (_match, key: string) => values[key] || 'Chưa có dữ liệu'))
    .join('\n');
  // Gộp các dòng trống thừa do lược bỏ khối, đồng bộ backend
  return rendered.replace(/\n{3,}/g, '\n\n').trim();
};

// Nội dung mẫu xác nhận thanh toán (đồng bộ mẫu 4 backend - category payment_confirmation)
export const PAYMENT_CONFIRMATION_TEMPLATE = [
  'Kính gửi {ten_phu_huynh},',
  '',
  'Trung tâm xin trân trọng thông báo đã nhận được khoản thanh toán học phí kỳ {ky_hoc} của em {ten_hoc_sinh} (Lớp: {ten_lop}):',
  '- Số tiền vừa thanh toán: {so_tien_thanh_toan}',
  '- Tổng số tiền đã thanh toán: {da_thanh_toan}',
  '- Số tiền còn lại: {con_no}',
  '',
  'Trung tâm xin gửi lời cảm ơn sâu sắc tới Quý phụ huynh vì đã luôn tin tưởng, tạo điều kiện tốt nhất cho con học tập và đồng hành cùng trung tâm! Chúc con luôn chăm ngoan, học giỏi!',
].join('\n');

/**
 * Sinh tin nhắn xác nhận đã nhận tiền ngay sau khi ghi nhận thu học phí thành công,
 * dùng cho nút "Sao chép tin nhắn xác nhận gửi Zalo cho phụ huynh" trong PaymentModal.
 */
export const buildPaymentConfirmationMessage = (
  student: StudentSummaryItem,
  period: string,
  paidAmount: number,
): string => {
  const remaining = Math.max(0, Number(student.total_remaining || 0) - Number(paidAmount || 0));
  const totalPaid = Number(student.total_paid || 0) + Number(paidAmount || 0);
  return renderTuitionTemplate(PAYMENT_CONFIRMATION_TEMPLATE, student, period, {
    so_tien_thanh_toan: `${Number(paidAmount || 0).toLocaleString('vi-VN')} đ`,
    da_thanh_toan: `${totalPaid.toLocaleString('vi-VN')} đ`,
    con_no: `${remaining.toLocaleString('vi-VN')} đ`,
  });
};
