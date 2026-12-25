import { Lesson, Subject } from '../../types';
import { exportRowsToXlsx } from '../../utils/excelExport';
import { formatClassName, formatDate, formatWeekday } from '../../utils/formatters';
import { sortLessonsChronologically } from '../../utils/timeSlots';

export interface WeekExportOptions {
  lessons: Lesson[];
  subjects: Subject[];
  getClassName: (id?: number) => string;
  getTeacherName: (id?: number) => string;
  titleLabel: string;
  fileName: string;
  subtitle?: string;
}

const STATUS_LABELS: Record<string, string> = {
  completed: 'Đã học',
  cancelled: 'Đã hủy',
  rescheduled: 'Đã dời lịch',
  scheduled: 'Dự kiến',
};

const escapeHtml = (raw: string): string =>
  raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export async function exportWeekScheduleToExcel({
  lessons,
  subjects,
  getClassName,
  getTeacherName,
  fileName,
}: WeekExportOptions): Promise<number> {
  const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
  const ordered = sortLessonsChronologically([...lessons]);
  const rows = ordered.map((lesson) => {
    const rawDate = lesson.date ? new Date(`${lesson.date}T00:00:00`) : null;
    return {
      'Thứ': rawDate ? formatWeekday(rawDate) : '',
      'Ngày học': formatDate(lesson.date) || '',
      'Giờ học': `${lesson.start_time.slice(0, 5)} - ${lesson.end_time.slice(0, 5)}`,
      'Lớp học': formatClassName(getClassName(lesson.class_id)) || '',
      'Môn học': (lesson.subject_id != null ? subjectMap.get(lesson.subject_id) : undefined) || lesson.subject_name || '',
      'Giáo viên': getTeacherName(lesson.teacher_id),
      'Sĩ số': lesson.student_count ?? lesson.student_ids?.length ?? 0,
      'Phòng học': lesson.mode === 'online' ? 'Online' : lesson.location || '',
      'Trạng thái': STATUS_LABELS[lesson.status || 'scheduled'] || 'Dự kiến',
      'Ghi chú': lesson.notes || '',
    };
  });

  await exportRowsToXlsx(rows, fileName, 'LichHoc');
  return rows.length;
}

export function printWeekSchedule({
  lessons,
  subjects,
  getClassName,
  getTeacherName,
  titleLabel,
  subtitle,
}: Omit<WeekExportOptions, 'fileName'>): void {
  const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
  const ordered = sortLessonsChronologically([...lessons]);

  const rowsHtml = ordered
    .map((lesson) => {
      const rawDate = lesson.date ? new Date(`${lesson.date}T00:00:00`) : null;
      const weekday = rawDate ? formatWeekday(rawDate) : '';
      const dateDisplay = formatDate(lesson.date) || '';
      const timeRange = `${lesson.start_time.slice(0, 5)} – ${lesson.end_time.slice(0, 5)}`;
      const clsName = formatClassName(getClassName(lesson.class_id)) || `#${lesson.class_id}`;
      const sbjName =
        (lesson.subject_id != null ? subjectMap.get(lesson.subject_id) : undefined) ||
        lesson.subject_name ||
        '-';
      const teacher = getTeacherName(lesson.teacher_id);
      const room = lesson.mode === 'online' ? 'Online' : lesson.location || '-';
      const statusText = STATUS_LABELS[lesson.status || 'scheduled'] || 'Dự kiến';
      return `
        <tr>
          <td>${escapeHtml(`${weekday} (${dateDisplay})`)}</td>
          <td class="mono">${escapeHtml(timeRange)}</td>
          <td><strong>${escapeHtml(clsName)}</strong></td>
          <td>${escapeHtml(sbjName)}</td>
          <td>${escapeHtml(teacher)}</td>
          <td>${escapeHtml(room)}</td>
          <td>${escapeHtml(statusText)}</td>
        </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(titleLabel)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p.sub { font-size: 12px; color: #475569; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; font-size: 11px; text-transform: uppercase; }
    td.mono { font-family: Consolas, monospace; white-space: nowrap; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(titleLabel)}</h1>
  <p class="sub">${escapeHtml(subtitle || `Tổng cộng ${ordered.length} buổi học`)}</p>
  <table>
    <thead>
      <tr>
        <th>Ngày</th>
        <th>Khung giờ</th>
        <th>Lớp học</th>
        <th>Môn học</th>
        <th>Giáo viên</th>
        <th>Phòng / Hình thức</th>
        <th>Trạng thái</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b;">Không có buổi học nào trong khoảng đang xem.</td></tr>'}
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
