import { api } from '../../api/client';
import { formatClassName, formatDate } from '../../utils/formatters';
import { getLocalTodayString } from '../../utils/dateUtils';
import { fetchAllPages } from '../../utils/pagination';
import { formatPeriod } from '../tuition/tuitionUtils';

const INVOICE_STATUS_LABELS: Record<string, string> = {
  paid: 'Đã thanh toán',
  partial: 'Đóng 1 phần',
  unpaid: 'Chưa thanh toán',
  overdue: 'Quá hạn',
  exempt: 'Miễn giảm',
};

const ENTITY_STATUS_LABELS: Record<string, string> = {
  active: 'Đang hoạt động',
  inactive: 'Tạm nghỉ',
  graduated: 'Đã tốt nghiệp',
  dropped: 'Đã nghỉ học',
  completed: 'Đã hoàn thành',
  archived: 'Đã lưu trữ',
};

const MODE_LABELS: Record<string, string> = {
  offline: 'Trực tiếp',
  online: 'Trực tuyến',
  hybrid: 'Kết hợp',
};

export interface ExportFullReportOptions {
  canViewAcademic: boolean;
  canViewFinancial: boolean;
}

export async function exportFullCenterReport({
  canViewAcademic,
  canViewFinancial,
}: ExportFullReportOptions): Promise<void> {
  const [teachersRes, classesRes, studentsRes, invoicesRes] = await Promise.all([
    canViewAcademic
      ? fetchAllPages(({ skip, limit }) => api.teachers.list({ skip, limit }))
      : Promise.resolve([]),
    canViewAcademic
      ? fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit }))
      : Promise.resolve([]),
    fetchAllPages(({ skip, limit }) => api.reports.listStudents({ skip, limit })),
    canViewFinancial
      ? api.tuition.listInvoices({})
      : Promise.resolve([]),
  ]);

  const studentById = new Map(studentsRes.map((s) => [s.id, s]));
  const classById = new Map(classesRes.map((c) => [c.id, c]));

  const sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }> = [];

  sheets.push({
    name: 'HocSinh',
    rows: studentsRes.map((s) => ({
      'Mã HS': s.code,
      'Họ và tên': s.full_name,
      'Khối': s.grade ?? '',
      'SĐT PH': s.parent_phone || '',
      'SĐT HS': s.student_phone || '',
      'Trạng thái': ENTITY_STATUS_LABELS[s.status] || s.status,
    })),
  });

  if (canViewAcademic) {
    sheets.push({
      name: 'LopHoc',
      rows: classesRes.map((c) => ({
        'Mã lớp': c.code,
        'Tên lớp': formatClassName(c.name),
        'Hình thức': (c.mode ? MODE_LABELS[c.mode] : undefined) || c.mode || '',
        'Học phí': c.default_fee ?? 0,
        'Trạng thái': (c.status ? ENTITY_STATUS_LABELS[c.status] : undefined) || c.status || '',
      })),
    });

    sheets.push({
      name: 'GiaoVien',
      rows: teachersRes.map((t) => ({
        'Mã GV': t.code,
        'Họ và tên': t.full_name,
        'SĐT': t.phone || '',
        'Email': t.email || '',
        'Trạng thái': ENTITY_STATUS_LABELS[t.status] || t.status,
      })),
    });
  }

  if (canViewFinancial) {
    sheets.push({
      name: 'HocPhi',
      rows: (invoicesRes || []).map((inv) => {
        const student = studentById.get(inv.student_id);
        const cls = classById.get(inv.class_id);
        return {
          'Mã HĐ': `HD#${inv.id}`,
          'Mã HS': inv.student_code || student?.code || `HS${inv.student_id}`,
          'Học sinh': inv.student_name || student?.full_name || `HS #${inv.student_id}`,
          'Lớp học': formatClassName(inv.class_name || cls?.name) || `Lớp #${inv.class_id}`,
          'Kỳ thu': formatPeriod(inv.period),
          'Tổng thu': Number(inv.total_due || 0),
          'Đã nộp': Number(inv.total_paid || 0),
          'Còn thiếu': Number(inv.remaining || 0),
          'Hạn đóng': inv.due_date ? formatDate(inv.due_date) : '',
          'Trạng thái': INVOICE_STATUS_LABELS[inv.status] || inv.status,
        };
      }),
    });
  }

  const { exportWorkbookToXlsx } = await import('../../utils/excelExport');
  await exportWorkbookToXlsx(sheets, `bao-cao-tong-hop-${getLocalTodayString()}.xlsx`);
}
