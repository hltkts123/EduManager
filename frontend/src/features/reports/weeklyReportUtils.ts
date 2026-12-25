// TASK-03: Tiện ích Báo cáo tổng hợp theo tuần & Phiếu Zalo cho phụ huynh
import { parseLocalDate, toLocalDateString } from '../../utils/dateUtils';

export interface WeekRange {
  startDate: string;      // YYYY-MM-DD (Thứ Hai)
  endDate: string;        // YYYY-MM-DD (Chủ Nhật)
  weekNumber: number;     // Số thứ tự tuần trong năm (1 - 53)
  year: number;           // Năm
  displayRange: string;   // "10/11/2026 - 16/11/2026"
  label: string;          // "Tuần 46 (10/11/2026 - 16/11/2026)"
}

export interface WeeklyAttendanceMetrics {
  total_records: number;
  present: number;
  late: number;
  excused: number;
  absent: number;
  attendance_rate?: number | null;
}

export interface WeeklyStudentSession {
  lesson_id: number;
  date: string;
  day_of_week: string;
  time_str: string;
  class_name: string;
  subject_name?: string | null;
  teacher_name?: string | null;
  lesson_status: string;
  is_makeup: boolean;
  attendance_status?: string | null;
  attendance_notes?: string | null;
  homework_assigned: boolean;
  homework_notes?: string | null;
  lesson_notes?: string | null;
}

export interface WeeklyStudentReport {
  student_id: number;
  student_name: string;
  student_code: string;
  grade?: number | null;
  parent_name?: string | null;
  parent_phone?: string | null;
  student_phone?: string | null;
  start_date: string;
  end_date: string;
  week_label: string;
  attendance_summary: WeeklyAttendanceMetrics;
  homework_assigned_count: number;
  sessions: WeeklyStudentSession[];
}

const pad = (n: number) => String(n).padStart(2, '0');

const formatISODate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const formatVNDate = (date: Date) => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

/**
 * Chuẩn hóa tuần học Việt Nam: Thứ Hai (00:00) -> Chủ Nhật (23:59:59).
 * Bất kỳ ngày nào truyền vào cũng được "snap" về tuần chứa ngày đó.
 */
export const getWeekRange = (dateInput: Date | string = new Date()): WeekRange => {
  const baseDate = parseLocalDate(dateInput) || new Date();
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  // Lấy Thứ Hai đầu tuần: getDay() = 0 (Chủ nhật) -> lùi 6 ngày; khác 0 -> lùi (day - 1) ngày
  const day = d.getDay();
  const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diffToMonday));
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  // Tính số thứ tự tuần ISO
  const target = new Date(monday.valueOf());
  const dayNr = (monday.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);

  return {
    startDate: toLocalDateString(monday) || formatISODate(monday),
    endDate: toLocalDateString(sunday) || formatISODate(sunday),
    weekNumber,
    year: monday.getFullYear(),
    displayRange: `${formatVNDate(monday)} - ${formatVNDate(sunday)}`,
    label: `Tuần ${weekNumber} (${formatVNDate(monday)} - ${formatVNDate(sunday)})`,
  };
};

const attendanceStatusLabel = (status?: string | null): string => {
  switch (status) {
    case 'present': return 'Có mặt ✅';
    case 'late': return 'Đi trễ ⏰';
    case 'excused': return 'Nghỉ có phép 🌿';
    case 'absent': return 'Vắng không phép ❌';
    default: return 'Chưa điểm danh';
  }
};

/**
 * Dựng phiếu báo cáo học tập tuần gửi phụ huynh qua Zalo theo khuôn chuẩn
 * 3 phần: tổng quan chuyên cần, chi tiết từng ca học, lời nhắn trung tâm.
 */
export const buildZaloWeeklyNotice = (report: WeeklyStudentReport): string => {
  const summary = report.attendance_summary;
  const totalSessions = report.sessions.length;
  const recorded = summary.total_records;
  const rateText =
    recorded > 0 && summary.attendance_rate != null
      ? `Có mặt/Đi trễ ${summary.present + summary.late}/${recorded} ca (${summary.attendance_rate}% chuyên cần)`
      : 'Chưa có dữ liệu điểm danh trong tuần';

  const lines: string[] = [
    '🌟 BÁO CÁO HỌC TẬP THEO TUẦN 🌟',
    `(${report.week_label})`,
    '',
    `Kính gửi: ${report.parent_name || 'Quý Phụ huynh'} của em ${report.student_name} (Mã HS: ${report.student_code})`,
    'Trung tâm xin gửi thông báo tình hình học tập tuần qua của con:',
    '',
    '📊 1. TỔNG QUAN CHUYÊN CẦN',
    `• Tổng số ca học: ${totalSessions} ca`,
    `• Điểm danh: ${rateText}`,
    `• Vắng có phép: ${summary.excused} buổi | Vắng không phép: ${summary.absent} buổi`,
  ];

  if (totalSessions > 0) {
    lines.push('', '📝 2. CHI TIẾT CÁC CA HỌC');
    report.sessions.forEach((session) => {
      const subjectSuffix = session.subject_name ? ` - ${session.subject_name}` : '';
      lines.push(
        `📅 ${session.day_of_week} (${session.date}) | ${session.time_str}`,
        `• Lớp: ${session.class_name}${subjectSuffix}${session.teacher_name ? ` - ${session.teacher_name}` : ''}`,
        `• Điểm danh: ${attendanceStatusLabel(session.attendance_status)}`,
      );
      const lessonNotes = (session.lesson_notes || '').trim();
      lines.push(lessonNotes ? `• Nhận xét: ${lessonNotes}` : '• Nhận xét: Thầy cô chưa ghi nhận xét cho buổi này.');
      lines.push('');
    });
    // Bỏ dòng trống thừa cuối phần chi tiết
    if (lines[lines.length - 1] === '') lines.pop();
  } else {
    lines.push('', '📝 2. CHI TIẾT CÁC CA HỌC', 'Trong tuần này con chưa có ca học nào được xếp lịch.');
  }

  lines.push(
    '',
    '💌 3. LỜI NHẮN TỪ TRUNG TÂM',
    'Kính mong Quý Phụ huynh tiếp tục đồng hành và nhắc nhở con ôn tập bài vở tuần tới.',
    'Nếu có bất kỳ thắc mắc nào, Phụ huynh vui lòng phản hồi qua Zalo này để trung tâm hỗ trợ kịp thời!',
    'Xin chân thành cảm ơn Quý Phụ huynh!',
  );

  return lines.join('\n');
};
