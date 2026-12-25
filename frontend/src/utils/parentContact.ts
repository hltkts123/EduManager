import { normalizeVietnameseSearch } from './vietnameseSearch';
import { copyTextToClipboard } from './clipboard';

export interface CopyAndOpenZaloResult {
  copied: boolean;
  opened: boolean;
  zaloUrl: string | null;
}

export async function openExternalSafeUrl(url: string): Promise<boolean> {
  try {
    const desktopBridge = (window as unknown as {
      edumanagerDesktop?: { openExternalUrl?: (target: string) => Promise<unknown> };
    }).edumanagerDesktop;
    if (desktopBridge?.openExternalUrl) {
      await desktopBridge.openExternalUrl(url);
      return true;
    }
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  } catch {
    return false;
  }
}

export async function copyAndOpenZaloChat(
  text: string,
  phone?: string | null,
): Promise<CopyAndOpenZaloResult> {
  const zaloUrl = buildZaloChatUrl(phone);
  let copied = false;
  try {
    await copyTextToClipboard(text);
    copied = true;
  } catch {
    copied = false;
  }
  const opened = zaloUrl ? await openExternalSafeUrl(zaloUrl) : false;
  return { copied, opened, zaloUrl };
}

export function formatZaloActionFeedback(
  result: CopyAndOpenZaloResult,
  recipientLabel: string,
  phone?: string | null,
): { message: string; type: 'success' | 'info' | 'error' } {
  if (!result.copied) {
    return {
      type: 'error',
      message: 'Không thể sao chép nội dung vào Clipboard.',
    };
  }
  if (result.opened) {
    return {
      type: 'success',
      message: `Đã sao chép & mở Zalo ${recipientLabel} (${normalizePhoneDigits(phone)}) — nhấn Ctrl+V để gửi.`,
    };
  }
  if (!result.zaloUrl) {
    return {
      type: 'info',
      message: `Đã sao chép tin nhắn cho ${recipientLabel} (chưa có SĐT phụ huynh hợp lệ để mở Zalo).`,
    };
  }
  return {
    type: 'info',
    message: `Đã sao chép tin nhắn cho ${recipientLabel} (trình duyệt chặn mở tab Zalo mới).`,
  };
}

export function normalizePhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

export function buildZaloChatUrl(phone?: string | null): string | null {
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 9) return null;
  return `https://zalo.me/${digits}`;
}

export function buildTelHref(phone?: string | null): string | null {
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 9) return null;
  return `tel:${digits}`;
}

export function buildTuitionReminderText(params: {
  studentName: string;
  studentCode: string;
  parentName?: string | null;
  totalDebt?: number;
  unpaidCount?: number;
  centerName?: string;
}): string {
  const greeting = params.parentName ? `Kính gửi Phụ huynh ${params.parentName},` : 'Kính gửi Quý Phụ huynh,';
  const center = params.centerName || 'Trung tâm EduManager';
  const debtStr =
    params.totalDebt && params.totalDebt > 0
      ? `${new Intl.NumberFormat('vi-VN').format(Math.round(params.totalDebt))} ₫ (${params.unpaidCount || 1} hóa đơn chưa hoàn tất)`
      : 'học phí kỳ hiện tại';
  return `${greeting} ${center} xin thông báo học phí của học sinh ${params.studentName} (${params.studentCode}): hiện còn ${debtStr}. Kính mong Quý Phụ huynh sắp xếp hoàn tất trong thời gian sớm nhất. Xin trân trọng cảm ơn!`;
}

export function buildAttendanceUpdateText(params: {
  studentName: string;
  studentCode: string;
  parentName?: string | null;
  attendanceRate?: number;
  presentCount?: number;
  absentCount?: number;
  lateCount?: number;
  centerName?: string;
}): string {
  const greeting = params.parentName ? `Kính gửi Phụ huynh ${params.parentName},` : 'Kính gửi Quý Phụ huynh,';
  const center = params.centerName || 'Trung tâm EduManager';
  const rate = typeof params.attendanceRate === 'number' ? `${params.attendanceRate}%` : 'chưa có dữ liệu';
  return `${greeting} ${center} xin gửi cập nhật chuyên cần của học sinh ${params.studentName} (${params.studentCode}): Tỷ lệ chuyên cần ${rate} (Có mặt: ${params.presentCount ?? 0}, Muộn: ${params.lateCount ?? 0}, Vắng: ${params.absentCount ?? 0}). Trân trọng cảm ơn Quý Phụ huynh đã đồng hành!`;
}

export function buildLessonAbsenceNoticeText(params: {
  studentName: string;
  studentCode?: string | null;
  parentName?: string | null;
  className: string;
  dateStr: string;
  startTime?: string;
  endTime?: string;
  status: 'absent' | 'late' | 'excused';
  notes?: string | null;
  centerName?: string;
}): string {
  const greeting = params.parentName ? `Kính gửi Phụ huynh ${params.parentName},` : 'Kính gửi Quý Phụ huynh,';
  const center = params.centerName || 'Trung tâm EduManager';
  const statusLabel =
    params.status === 'absent'
      ? 'vắng mặt'
      : params.status === 'late'
      ? 'đi muộn'
      : 'nghỉ có phép';
  const timePart = params.startTime && params.endTime ? ` (${params.startTime.slice(0, 5)}–${params.endTime.slice(0, 5)})` : '';
  const codePart = params.studentCode ? ` (${params.studentCode})` : '';
  const notesPart = params.notes?.trim() ? ` Ghi chú: ${params.notes.trim()}.` : '';
  return `${greeting} ${center} xin thông báo em ${params.studentName}${codePart} ${statusLabel} buổi học lớp ${params.className} ngày ${params.dateStr}${timePart}.${notesPart} Kính mong Quý Phụ huynh nắm thông tin và phối hợp cùng trung tâm. Trân trọng!`;
}

export function suggestAccountUsername(prefix: 'ph' | 'gv', code?: string | null, fullName?: string | null): string {
  const cleanCode = (code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleanCode) {
    return `${prefix}_${cleanCode}`;
  }
  const slug = normalizeVietnameseSearch(fullName || '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  return `${prefix}_${slug || 'user'}`;
}

export function generateTemporaryPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$%!';
  const all = upper + lower + digits + special;
  const required = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    digits[Math.floor(Math.random() * digits.length)],
    special[Math.floor(Math.random() * special.length)],
  ];
  const rest: string[] = [];
  for (let i = required.length; i < length; i += 1) {
    rest.push(all[Math.floor(Math.random() * all.length)]);
  }
  const combined = [...required, ...rest];
  for (let i = combined.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [combined[i], combined[j]] = [combined[j], combined[i]];
  }
  return combined.join('');
}

export interface CapacityConflictInfo {
  code: 'CLASS_AT_CAPACITY';
  message: string;
  class_id?: number;
  class_name?: string;
  current_count?: number;
  max_students?: number;
  projected_count?: number;
}

export function extractCapacityConflict(err: any): CapacityConflictInfo | null {
  const detail = err?.data?.detail;
  if (err?.status === 409 && detail && typeof detail === 'object' && detail.code === 'CLASS_AT_CAPACITY') {
    return detail as CapacityConflictInfo;
  }
  return null;
}
