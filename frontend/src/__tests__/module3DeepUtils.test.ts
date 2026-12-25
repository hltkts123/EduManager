import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAttendanceUpdateText,
  buildTelHref,
  buildTuitionReminderText,
  buildZaloChatUrl,
  copyAndOpenZaloChat,
  extractCapacityConflict,
  formatZaloActionFeedback,
  generateTemporaryPassword,
  normalizePhoneDigits,
  suggestAccountUsername,
} from '../utils/parentContact';
import {
  buildClassRosterPrintHtml,
  buildStudentProfilePrintHtml,
  escapeHtml,
} from '../utils/printTemplates';
import { computeServerPaginationMeta } from '../hooks/useServerPagination';

describe('parentContact utilities', () => {
  it('normalizes Vietnamese phone numbers and builds tel/Zalo URLs', () => {
    expect(normalizePhoneDigits('+84 912-345-678')).toBe('0912345678');
    expect(buildZaloChatUrl('+84 912 345 678')).toBe('https://zalo.me/0912345678');
    expect(buildTelHref('0912.345.678')).toBe('tel:0912345678');
    expect(buildZaloChatUrl('12345')).toBeNull();
  });

  describe('copyAndOpenZaloChat & formatZaloActionFeedback', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('uses Electron desktop openExternalUrl when available', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      const openExternalUrl = vi.fn().mockResolvedValue({ opened: true });
      const windowOpen = vi.fn();
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      vi.stubGlobal('window', {
        open: windowOpen,
        edumanagerDesktop: { openExternalUrl },
      });

      const result = await copyAndOpenZaloChat('Noi dung nhac hoc phi', '+84 912 345 678');
      expect(writeText).toHaveBeenCalledWith('Noi dung nhac hoc phi');
      expect(openExternalUrl).toHaveBeenCalledWith('https://zalo.me/0912345678');
      expect(windowOpen).not.toHaveBeenCalled();
      expect(result).toEqual({
        copied: true,
        opened: true,
        zaloUrl: 'https://zalo.me/0912345678',
      });

      const feedback = formatZaloActionFeedback(result, 'phụ huynh em An', '+84 912 345 678');
      expect(feedback.type).toBe('success');
      expect(feedback.message).toContain('0912345678');
    });

    it('falls back to window.open when Electron bridge is absent', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      const windowOpen = vi.fn().mockReturnValue({});
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      vi.stubGlobal('window', { open: windowOpen });

      const result = await copyAndOpenZaloChat('Bao vang', '0987 654 321');
      expect(writeText).toHaveBeenCalledWith('Bao vang');
      expect(windowOpen).toHaveBeenCalledWith('https://zalo.me/0987654321', '_blank', 'noopener,noreferrer');
      expect(result).toEqual({
        copied: true,
        opened: true,
        zaloUrl: 'https://zalo.me/0987654321',
      });
    });

    it('copies content without opening Zalo when parent phone is missing or invalid', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      const windowOpen = vi.fn();
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      vi.stubGlobal('window', { open: windowOpen });

      const result = await copyAndOpenZaloChat('Noi dung', '');
      expect(writeText).toHaveBeenCalledWith('Noi dung');
      expect(windowOpen).not.toHaveBeenCalled();
      expect(result).toEqual({ copied: true, opened: false, zaloUrl: null });

      const feedback = formatZaloActionFeedback(result, 'phụ huynh em Bình', '');
      expect(feedback.type).toBe('info');
      expect(feedback.message).toContain('chưa có SĐT phụ huynh hợp lệ');

      const failedFeedback = formatZaloActionFeedback(
        { copied: false, opened: false, zaloUrl: null },
        'phụ huynh em Bình',
        '',
      );
      expect(failedFeedback.type).toBe('error');
    });
  });

  it('generates tuition and attendance messages and strong temp credentials', () => {
    const tuitionMsg = buildTuitionReminderText({
      studentName: 'Nguyễn Minh An',
      studentCode: 'HS001',
      parentName: 'Chị Lan',
      totalDebt: 1200000,
      unpaidCount: 2,
    });
    expect(tuitionMsg).toContain('Chị Lan');
    expect(tuitionMsg).toContain('HS001');
    expect(tuitionMsg).toContain('1.200.000');

    const attMsg = buildAttendanceUpdateText({
      studentName: 'Nguyễn Minh An',
      studentCode: 'HS001',
      attendanceRate: 95,
      presentCount: 19,
      absentCount: 1,
      lateCount: 0,
    });
    expect(attMsg).toContain('95%');

    expect(suggestAccountUsername('ph', 'HS009', 'Nguyễn Văn A')).toBe('ph_hs009');
    expect(suggestAccountUsername('gv', '', 'Đặng Thị Hằng')).toBe('gv_dang_thi_hang');

    const pwd = generateTemporaryPassword(12);
    expect(pwd.length).toBe(12);
    expect(/[A-Z]/.test(pwd)).toBe(true);
    expect(/[a-z]/.test(pwd)).toBe(true);
    expect(/[0-9]/.test(pwd)).toBe(true);
  });

  it('extracts structured HTTP 409 CLASS_AT_CAPACITY conflict errors', () => {
    const conflict = extractCapacityConflict({
      status: 409,
      data: {
        detail: {
          code: 'CLASS_AT_CAPACITY',
          message: 'Lớp đã đầy',
          current_count: 15,
          max_students: 15,
        },
      },
    });
    expect(conflict?.code).toBe('CLASS_AT_CAPACITY');
    expect(conflict?.max_students).toBe(15);
    expect(extractCapacityConflict({ status: 400, data: { detail: 'Bad request' } })).toBeNull();
  });
});

describe('printTemplates XSS escaping & structure', () => {
  it('escapes dangerous HTML characters in student and class print outputs', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

    const studentHtml = buildStudentProfilePrintHtml({
      student: {
        id: 1,
        code: 'HS001',
        full_name: 'An <script>alert(1)</script>',
        status: 'active',
        grade: 8,
        notes: '<b>bold</b>',
        created_at: '2026-01-01',
      },
    });
    expect(studentHtml).not.toContain('<script>');
    expect(studentHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(studentHtml).toContain('Phiếu Thông Tin Học Sinh');

    const rosterHtml = buildClassRosterPrintHtml({
      cls: {
        id: 2,
        code: 'LH001',
        name: 'Toán <img src=x onerror=alert(1)>',
        status: 'active',
        max_students: 20,
        created_at: '2026-01-01',
      },
      students: [],
    });
    expect(rosterHtml).not.toContain('<img src=x');
    expect(rosterHtml).toContain('0 / 20');
  });
});

describe('computeServerPaginationMeta', () => {
  it('calculates skip, page clamp, and item ranges accurately', () => {
    expect(computeServerPaginationMeta(1, 25, 0)).toEqual({
      safePage: 1,
      totalPages: 1,
      skip: 0,
      startIndex: 0,
      endIndex: 0,
    });
    expect(computeServerPaginationMeta(3, 25, 60)).toEqual({
      safePage: 3,
      totalPages: 3,
      skip: 50,
      startIndex: 51,
      endIndex: 60,
    });
    expect(computeServerPaginationMeta(9, 25, 40)).toEqual({
      safePage: 2,
      totalPages: 2,
      skip: 25,
      startIndex: 26,
      endIndex: 40,
    });
  });
});
