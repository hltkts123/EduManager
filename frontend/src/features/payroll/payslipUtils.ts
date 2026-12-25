import { formatClassName, formatDate } from '../../utils/formatters';

export interface TeacherPayrollSession {
  lesson_id: number;
  date: string;
  start_time: string;
  end_time: string;
  class_name: string;
  subject_name?: string | null;
  minutes: number;
  hourly_rate?: number | null;
  pay_amount: number;
}

export interface TeacherPayrollDetail {
  teacher_id: number;
  teacher_code?: string | null;
  teacher_name: string;
  teacher_phone?: string | null;
  start_date: string;
  end_date: string;
  session_count: number;
  total_minutes: number;
  total_pay: number;
  sessions: TeacherPayrollSession[];
}

const formatVnd = (amount: number): string =>
  `${new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0))} đ`;

const formatHours = (minutes: number): string => (minutes / 60).toFixed(1);

const escapeHtml = (raw: string): string =>
  raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function buildTeacherPayslipZaloText(
  detail: TeacherPayrollDetail,
  centerName = 'Trung tâm EduManager',
): string {
  const header = `[${centerName}] PHIẾU TỔNG HỢP THÙ LAO GIẢNG DẠY`;
  const periodLine = `Kỳ: ${formatDate(detail.start_date)} – ${formatDate(detail.end_date)}`;
  const teacherLine = `Giáo viên: ${detail.teacher_name}${detail.teacher_code ? ` (${detail.teacher_code})` : ''}`;
  const summaryLine = `Tổng cộng: ${detail.session_count} buổi · ${formatHours(detail.total_minutes)} giờ · ${formatVnd(detail.total_pay)}`;

  const previewLimit = 12;
  const sessionLines = detail.sessions.slice(0, previewLimit).map((s, idx) => {
    const cls = formatClassName(s.class_name) || s.class_name;
    return `${idx + 1}. ${formatDate(s.date)} (${s.start_time}–${s.end_time}) · ${cls}: ${formatVnd(s.pay_amount)}`;
  });

  if (detail.sessions.length > previewLimit) {
    sessionLines.push(`... và ${detail.sessions.length - previewLimit} buổi khác trong kỳ.`);
  }

  return [header, teacherLine, periodLine, summaryLine, '', ...sessionLines].join('\n');
}

export function printTeacherPayslip(
  detail: TeacherPayrollDetail,
  centerName = 'Trung tâm EduManager',
): void {
  const rowsHtml = detail.sessions
    .map((s, idx) => {
      const cls = formatClassName(s.class_name) || s.class_name;
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="mono">${escapeHtml(formatDate(s.date) || s.date)}</td>
          <td class="mono">${escapeHtml(`${s.start_time}–${s.end_time}`)}</td>
          <td><strong>${escapeHtml(cls)}</strong>${s.subject_name ? ` <span class="muted">(${escapeHtml(s.subject_name)})</span>` : ''}</td>
          <td class="right">${(s.minutes / 60).toFixed(1)} h</td>
          <td class="right">${s.hourly_rate != null ? escapeHtml(formatVnd(s.hourly_rate)) : '-'}</td>
          <td class="right"><strong>${escapeHtml(formatVnd(s.pay_amount))}</strong></td>
        </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Phiếu lương - ${escapeHtml(detail.teacher_name)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    .header { border-bottom: 2px solid #1e40af; padding-bottom: 10px; margin-bottom: 16px; }
    .center-name { font-size: 12px; font-weight: 700; color: #1e40af; text-transform: uppercase; }
    h1 { font-size: 18px; margin: 4px 0 2px; }
    .meta { display: flex; justify-content: space-between; margin-bottom: 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; }
    .meta strong { color: #0f172a; }
    .total { font-size: 15px; font-weight: 800; color: #1d4ed8; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; text-align: left; }
    .center { text-align: center; }
    .right { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: Consolas, monospace; white-space: nowrap; }
    .muted { color: #64748b; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="center-name">${escapeHtml(centerName)}</div>
    <h1>PHIẾU TỔNG HỢP THÙ LAO GIẢNG DẠY</h1>
    <div class="muted">Kỳ tính lương: ${escapeHtml(formatDate(detail.start_date) || detail.start_date)} – ${escapeHtml(formatDate(detail.end_date) || detail.end_date)}</div>
  </div>

  <div class="meta">
    <div>
      <div>Giáo viên: <strong>${escapeHtml(detail.teacher_name)}</strong>${detail.teacher_code ? ` (${escapeHtml(detail.teacher_code)})` : ''}</div>
      <div>Tổng số buổi hoàn thành: <strong>${detail.session_count} buổi</strong> (${formatHours(detail.total_minutes)} giờ)</div>
    </div>
    <div class="right">
      <div class="muted">Tổng thù lao dự tính</div>
      <div class="total">${escapeHtml(formatVnd(detail.total_pay))}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center">STT</th>
        <th>Ngày</th>
        <th>Khung giờ</th>
        <th>Lớp / Môn</th>
        <th class="right">Thời lượng</th>
        <th class="right">Đơn giá/giờ</th>
        <th class="right">Thành tiền</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="7" class="center muted">Không có buổi dạy hoàn thành trong kỳ.</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 500);
  };

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  iframe.contentWindow.focus();
  iframe.contentWindow.onafterprint = cleanup;
  window.setTimeout(() => {
    try {
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(cleanup, 3000);
    }
  }, 100);
}
