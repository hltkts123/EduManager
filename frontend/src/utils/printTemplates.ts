import { ClassItem, OrganizationSettings, Student, StudentProfile, Subject, Teacher } from '../types';
import { formatClassName, formatCurrency, formatDate } from './formatters';

export function escapeHtml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PRINT_BASE_STYLES = `
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    color: #0f172a;
    background: #ffffff;
    font-size: 12px;
    line-height: 1.5;
    margin: 0;
    padding: 0;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2px solid #1e3a8a;
    padding-bottom: 10px;
    margin-bottom: 16px;
  }
  .center-name { font-size: 16px; font-weight: 800; color: #1e3a8a; margin: 0; }
  .center-meta { font-size: 11px; color: #475569; margin-top: 2px; }
  .doc-title { text-align: center; font-size: 18px; font-weight: 800; text-transform: uppercase; margin: 12px 0 4px; color: #0f172a; }
  .doc-subtitle { text-align: center; font-size: 11px; color: #64748b; margin-bottom: 16px; }
  .section-title { font-size: 13px; font-weight: 700; color: #1e3a8a; border-left: 3px solid #2563eb; padding-left: 8px; margin: 14px 0 8px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 16px; }
  .field { border-bottom: 1px dashed #e2e8f0; padding: 4px 0; display: flex; justify-content: space-between; gap: 8px; }
  .field-label { color: #64748b; }
  .field-value { font-weight: 600; text-align: right; }
  .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0; }
  .kpi-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .kpi-val { font-size: 15px; font-weight: 800; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; font-size: 11px; }
  th { background: #f1f5f9; font-weight: 700; color: #1e293b; }
  tr { break-inside: avoid; }
  .footer { margin-top: 20px; display: flex; justify-content: space-between; font-size: 11px; color: #475569; }
  .sign-box { text-align: center; width: 180px; }
  .sign-space { height: 52px; }
`;

function renderOrgHeader(org?: OrganizationSettings | null, printDateStr?: string): string {
  const centerName = org?.center_name || 'Trung tâm EduManager';
  const metaParts = [org?.address, org?.hotline ? `Hotline: ${org.hotline}` : null, org?.email]
    .filter(Boolean)
    .map((p) => escapeHtml(p));
  return `
    <div class="header">
      <div>
        <div class="center-name">${escapeHtml(centerName)}</div>
        ${metaParts.length > 0 ? `<div class="center-meta">${metaParts.join(' • ')}</div>` : ''}
      </div>
      <div class="center-meta" style="text-align:right">
        <div>Ngày in: <strong>${escapeHtml(printDateStr || formatDate(new Date().toISOString()))}</strong></div>
      </div>
    </div>
  `;
}

export function buildStudentProfilePrintHtml(params: {
  student: Student;
  profile?: StudentProfile | null;
  classMap?: Map<number, ClassItem>;
  orgSettings?: OrganizationSettings | null;
}): string {
  const { student, profile, classMap, orgSettings } = params;
  const statusMap: Record<string, string> = {
    active: 'Đang học',
    suspended: 'Bảo lưu',
    inactive: 'Đã nghỉ',
  };
  const activeClasses = (student.class_ids || [])
    .map((cid) => classMap?.get(cid))
    .filter((c): c is ClassItem => Boolean(c && !c.deleted_at));

  const attendanceBlock = profile?.attendance_stats
    ? `
      <div class="section-title">Thống kê chuyên cần</div>
      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">Tỷ lệ chuyên cần</div><div class="kpi-val">${escapeHtml(profile.attendance_stats.attendance_rate)}%</div></div>
        <div class="kpi-box"><div class="kpi-label">Có mặt</div><div class="kpi-val">${escapeHtml(profile.attendance_stats.present)}</div></div>
        <div class="kpi-box"><div class="kpi-label">Đi muộn / Có phép</div><div class="kpi-val">${escapeHtml(profile.attendance_stats.late + profile.attendance_stats.excused)}</div></div>
        <div class="kpi-box"><div class="kpi-label">Vắng</div><div class="kpi-val">${escapeHtml(profile.attendance_stats.absent)}</div></div>
      </div>
    `
    : '';

  const financialBlock = profile?.financial_summary
    ? `
      <div class="section-title">Tóm tắt học phí</div>
      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">Số hóa đơn</div><div class="kpi-val">${escapeHtml(profile.financial_summary.total_invoices)}</div></div>
        <div class="kpi-box"><div class="kpi-label">Tổng phải thu</div><div class="kpi-val">${escapeHtml(formatCurrency(profile.financial_summary.total_due))}</div></div>
        <div class="kpi-box"><div class="kpi-label">Đã đóng</div><div class="kpi-val">${escapeHtml(formatCurrency(profile.financial_summary.total_paid))}</div></div>
        <div class="kpi-box"><div class="kpi-label">Còn nợ</div><div class="kpi-val">${escapeHtml(formatCurrency(profile.financial_summary.total_debt))}</div></div>
      </div>
    `
    : '';

  const classRowsHtml =
    activeClasses.length > 0
      ? activeClasses
          .map(
            (c, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(c.code)}</td>
              <td><strong>${escapeHtml(formatClassName(c.name))}</strong></td>
              <td>${escapeHtml(c.location || (c.mode === 'online' ? 'Online' : '—'))}</td>
            </tr>`,
          )
          .join('')
      : `<tr><td colspan="4" style="text-align:center;color:#64748b">Chưa đăng ký lớp học nào</td></tr>`;

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Phiếu thông tin học sinh - ${escapeHtml(student.code)}</title>
  <style>${PRINT_BASE_STYLES}</style>
</head>
<body>
  ${renderOrgHeader(orgSettings)}
  <div class="doc-title">Phiếu Thông Tin Học Sinh</div>
  <div class="doc-subtitle">Mã học sinh: ${escapeHtml(student.code)} • Trạng thái: ${escapeHtml(statusMap[student.status] || student.status)}</div>

  <div class="section-title">Thông tin cá nhân & Phụ huynh</div>
  <div class="grid">
    <div class="field"><span class="field-label">Họ và tên</span><span class="field-value">${escapeHtml(student.full_name)}</span></div>
    <div class="field"><span class="field-label">Khối lớp</span><span class="field-value">${student.grade != null ? `Khối ${escapeHtml(student.grade)}` : '—'}</span></div>
    <div class="field"><span class="field-label">Ngày sinh</span><span class="field-value">${student.birthday ? escapeHtml(formatDate(student.birthday)) : '—'}</span></div>
    <div class="field"><span class="field-label">Ngày nhập học</span><span class="field-value">${student.enrollment_date ? escapeHtml(formatDate(student.enrollment_date)) : '—'}</span></div>
    <div class="field"><span class="field-label">SĐT Phụ huynh</span><span class="field-value">${escapeHtml(student.parent_phone || '—')}</span></div>
    <div class="field"><span class="field-label">SĐT Học sinh</span><span class="field-value">${escapeHtml(student.student_phone || '—')}</span></div>
    <div class="field"><span class="field-label">Bố / Mẹ</span><span class="field-value">${escapeHtml([student.father_name, student.mother_name].filter(Boolean).join(' - ') || '—')}</span></div>
    <div class="field"><span class="field-label">Email</span><span class="field-value">${escapeHtml(student.email || '—')}</span></div>
    <div class="field" style="grid-column:1 / -1"><span class="field-label">Địa chỉ</span><span class="field-value">${escapeHtml(student.address || '—')}</span></div>
    <div class="field" style="grid-column:1 / -1"><span class="field-label">Ghi chú</span><span class="field-value">${escapeHtml(student.notes || 'Không có')}</span></div>
  </div>

  <div class="section-title">Lớp đang theo học (${activeClasses.length})</div>
  <table>
    <thead>
      <tr>
        <th style="width:40px">STT</th>
        <th style="width:90px">Mã lớp</th>
        <th>Tên lớp</th>
        <th style="width:160px">Phòng / Hình thức</th>
      </tr>
    </thead>
    <tbody>${classRowsHtml}</tbody>
  </table>

  ${attendanceBlock}
  ${financialBlock}

  <div class="footer">
    <div class="sign-box">
      <strong>Phụ huynh / Học sinh</strong>
      <div class="sign-space"></div>
      <div>(Ký và ghi rõ họ tên)</div>
    </div>
    <div class="sign-box">
      <strong>Đại diện trung tâm</strong>
      <div class="sign-space"></div>
      <div>(Ký và ghi rõ họ tên)</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildClassRosterPrintHtml(params: {
  cls: ClassItem;
  students: Student[];
  teachers?: Teacher[];
  subjects?: Subject[];
  orgSettings?: OrganizationSettings | null;
}): string {
  const { cls, students, teachers = [], subjects = [], orgSettings } = params;
  const teacherNames = teachers
    .filter((t) => cls.teacher_ids?.includes(t.id))
    .map((t) => t.full_name)
    .join(', ');
  const subjectNames = subjects
    .filter((s) => cls.subject_ids?.includes(s.id))
    .map((s) => s.name)
    .join(', ');
  const modeLabel = cls.mode === 'hybrid' ? 'Online + Offline' : cls.mode === 'online' ? 'Online' : 'Offline';
  const capacityText = cls.max_students != null ? `${students.length} / ${cls.max_students}` : `${students.length}`;

  const rowsHtml =
    students.length > 0
      ? students
          .map(
            (st, idx) => `
            <tr>
              <td style="text-align:center">${idx + 1}</td>
              <td><code>${escapeHtml(st.code)}</code></td>
              <td><strong>${escapeHtml(st.full_name)}</strong></td>
              <td style="text-align:center">${st.grade != null ? `Khối ${escapeHtml(st.grade)}` : '—'}</td>
              <td>${escapeHtml(st.parent_phone || st.student_phone || '—')}</td>
              <td>${escapeHtml(st.notes || '')}</td>
              <td style="width:90px"></td>
            </tr>`,
          )
          .join('')
      : `<tr><td colspan="7" style="text-align:center;color:#64748b">Lớp hiện chưa có học sinh</td></tr>`;

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Danh sách lớp ${escapeHtml(formatClassName(cls.name))}</title>
  <style>${PRINT_BASE_STYLES}</style>
</head>
<body>
  ${renderOrgHeader(orgSettings)}
  <div class="doc-title">Danh Sách Lớp Học: ${escapeHtml(formatClassName(cls.name))}</div>
  <div class="doc-subtitle">Mã lớp: ${escapeHtml(cls.code)} • Sĩ số: ${escapeHtml(capacityText)} học sinh</div>

  <div class="grid">
    <div class="field"><span class="field-label">Môn học</span><span class="field-value">${escapeHtml(subjectNames || '—')}</span></div>
    <div class="field"><span class="field-label">Giáo viên phụ trách</span><span class="field-value">${escapeHtml(teacherNames || 'Chưa phân công')}</span></div>
    <div class="field"><span class="field-label">Hình thức / Phòng</span><span class="field-value">${escapeHtml(modeLabel)}${cls.location ? ` — ${escapeHtml(cls.location)}` : ''}</span></div>
    <div class="field"><span class="field-label">Học phí mặc định</span><span class="field-value">${escapeHtml(formatCurrency(cls.default_fee || 0))}</span></div>
  </div>

  <div class="section-title">Danh sách học sinh (${students.length})</div>
  <table>
    <thead>
      <tr>
        <th style="width:38px;text-align:center">STT</th>
        <th style="width:76px">Mã HS</th>
        <th>Họ và tên</th>
        <th style="width:68px;text-align:center">Khối</th>
        <th style="width:110px">SĐT Liên hệ</th>
        <th>Ghi chú</th>
        <th style="width:90px">Điểm danh</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="footer">
    <div class="sign-box">
      <strong>Giáo viên phụ trách</strong>
      <div class="sign-space"></div>
      <div>${escapeHtml(teacherNames || '(Ký và ghi rõ họ tên)')}</div>
    </div>
    <div class="sign-box">
      <strong>Người lập danh sách</strong>
      <div class="sign-space"></div>
      <div>(Ký và ghi rõ họ tên)</div>
    </div>
  </div>
</body>
</html>`;
}

export function printHtmlDocument(html: string): boolean {
  if (typeof document === 'undefined') return false;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 500);
  };

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 150);

  return true;
}

export function printStudentProfileSheet(params: {
  student: Student;
  profile?: StudentProfile | null;
  classMap?: Map<number, ClassItem>;
  orgSettings?: OrganizationSettings | null;
}): boolean {
  return printHtmlDocument(buildStudentProfilePrintHtml(params));
}

export function printClassRosterSheet(params: {
  cls: ClassItem;
  students: Student[];
  teachers?: Teacher[];
  subjects?: Subject[];
  orgSettings?: OrganizationSettings | null;
}): boolean {
  return printHtmlDocument(buildClassRosterPrintHtml(params));
}
