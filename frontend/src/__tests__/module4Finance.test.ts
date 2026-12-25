import { describe, expect, it } from 'vitest';
import { getMonthBounds, getPeriodBounds } from '../features/payroll/payrollUtils';
import {
  buildPaymentConfirmationMessage,
  formatPeriod,
  formatTransferSyntax,
  getPeriodEndDate,
  StudentSummaryItem,
} from '../features/tuition/tuitionUtils';
import { mapPaymentMethodLabel } from '../features/payments/paymentUtils';
import { sanitizeExcelCellString } from '../utils/excelExport';
import { buildZaloWeeklyNotice, getWeekRange } from '../features/reports/weeklyReportUtils';
import { hasPermission } from '../utils/permissions';
import { User } from '../types';

const sampleStudent: StudentSummaryItem = {
  student_id: 12,
  student_code: 'HS012',
  student_name: 'Trần Bảo Châu',
  grade: 8,
  student_phone: '0901234567',
  parent_phone: '0987654321',
  parent_name: 'Anh Hùng',
  classes: [{ id: 3, code: 'L8A', name: 'Toán 8A' }],
  invoices: [
    {
      id: 101,
      due_date: '2026-02-28',
      billing_mode: 'cutoff_20',
      cutoff_day: 20,
      actual_count: 5,
      projected_count: 2,
      deduction_amount: 100000,
    },
  ],
  invoice_count: 1,
  total_due: 1400000,
  total_paid: 1400000,
  total_remaining: 0,
  overall_status: 'paid',
};

describe('Module 4 Finance Utilities & RBAC', () => {
  describe('getMonthBounds & getPeriodBounds (no day 29-31 rollover)', () => {
    it('computes exact January bounds on Jan 31 (non-leap 2026 & leap 2028)', () => {
      const jan2026 = getMonthBounds(new Date(2026, 0, 31));
      expect(jan2026).toEqual({
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        period: '2026-01',
      });

      const jan2028 = getMonthBounds(new Date(2028, 0, 31));
      expect(jan2028).toEqual({
        startDate: '2028-01-01',
        endDate: '2028-01-31',
        period: '2028-01',
      });
    });

    it('computes exact bounds on March 31, May 31, February leap, and Dec 31', () => {
      expect(getMonthBounds(new Date(2026, 2, 31))).toEqual({
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        period: '2026-03',
      });
      expect(getMonthBounds(new Date(2026, 4, 31))).toEqual({
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        period: '2026-05',
      });
      expect(getMonthBounds(new Date(2028, 1, 15))).toEqual({
        startDate: '2028-02-01',
        endDate: '2028-02-29',
        period: '2028-02',
      });
      expect(getMonthBounds(new Date(2026, 11, 31))).toEqual({
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        period: '2026-12',
      });
    });

    it('clamps getPeriodBounds to maxDate when current month is ongoing', () => {
      expect(getPeriodBounds('2026-02', '2026-02-15')).toEqual({
        startDate: '2026-02-01',
        endDate: '2026-02-15',
        period: '2026-02',
      });
      expect(getPeriodBounds('2028-02')).toEqual({
        startDate: '2028-02-01',
        endDate: '2028-02-29',
        period: '2028-02',
      });
      expect(getPeriodBounds('invalid')).toBeNull();
    });
  });

  describe('tuitionUtils helpers', () => {
    it('computes exact period end dates for leap Feb, non-leap Feb, 30-day and 31-day months', () => {
      expect(getPeriodEndDate('2028-02')).toBe('2028-02-29');
      expect(getPeriodEndDate('2026-02')).toBe('2026-02-28');
      expect(getPeriodEndDate('2026-04')).toBe('2026-04-30');
      expect(getPeriodEndDate('2026-12')).toBe('2026-12-31');
    });

    it('formats periods, transfer syntax, and payment confirmation messages accurately', () => {
      expect(formatPeriod('2026-05')).toBe('05/2026');
      expect(formatTransferSyntax('[Mã HS] - [Họ tên] - [Kỳ]', sampleStudent, '2026-05')).toBe(
        'HS012 - Trần Bảo Châu - 05/2026',
      );
      const confirmation = buildPaymentConfirmationMessage(sampleStudent, '2026-05', 1400000);
      expect(confirmation).toContain('Trần Bảo Châu');
      expect(confirmation).toContain('05/2026');
      expect(confirmation).toContain('1.400.000');
    });
  });

  describe('paymentUtils & excelExport sanitization', () => {
    it('maps all 5 payment methods cleanly and handles unknown fallback', () => {
      expect(mapPaymentMethodLabel('cash')).toBe('Tiền mặt');
      expect(mapPaymentMethodLabel('transfer')).toBe('Chuyển khoản');
      expect(mapPaymentMethodLabel('online')).toBe('Thanh toán online');
      expect(mapPaymentMethodLabel('momo')).toBe('Ví điện tử / QR Code');
      expect(mapPaymentMethodLabel('other')).toBe('Khác');
      expect(mapPaymentMethodLabel('custom_pos')).toBe('custom_pos');
      expect(mapPaymentMethodLabel(undefined)).toBe('Khác');
    });

    it('neutralizes Excel formula injection prefixes while keeping normal strings intact', () => {
      expect(sanitizeExcelCellString('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
      expect(sanitizeExcelCellString('+1+2')).toBe("'+1+2");
      expect(sanitizeExcelCellString('-100')).toBe("'-100");
      expect(sanitizeExcelCellString('@cmd')).toBe("'@cmd");
      expect(sanitizeExcelCellString('\t=1')).toBe("'\t=1");
      expect(sanitizeExcelCellString('\r=1')).toBe("'\r=1");
      expect(sanitizeExcelCellString('Nguyễn Văn An')).toBe('Nguyễn Văn An');
      expect(sanitizeExcelCellString('HS001')).toBe('HS001');
    });
  });

  describe('weeklyReportUtils', () => {
    it('snaps Sunday to Monday-Sunday Vietnamese week and handles year boundaries', () => {
      // 2026-01-04 is Sunday -> week should be Mon 2025-12-29 to Sun 2026-01-04
      const sundayWeek = getWeekRange('2026-01-04');
      expect(sundayWeek.startDate).toBe('2025-12-29');
      expect(sundayWeek.endDate).toBe('2026-01-04');
      expect(sundayWeek.displayRange).toBe('29/12/2025 - 04/01/2026');
    });

    it('builds structured Zalo weekly notice with attendance metrics and session details', () => {
      const msg = buildZaloWeeklyNotice({
        student_id: 1,
        student_name: 'Lê Minh Khôi',
        student_code: 'HS001',
        parent_name: 'Chị Hoa',
        start_date: '2026-03-02',
        end_date: '2026-03-08',
        week_label: 'Tuần 10 (02/03/2026 - 08/03/2026)',
        attendance_summary: {
          total_records: 2,
          present: 1,
          late: 1,
          excused: 0,
          absent: 0,
          attendance_rate: 100,
        },
        homework_assigned_count: 1,
        sessions: [
          {
            lesson_id: 10,
            date: '2026-03-03',
            day_of_week: 'Thứ Ba',
            time_str: '18:00 - 19:30',
            class_name: 'Toán 9A',
            subject_name: 'Toán',
            teacher_name: 'Thầy Nam',
            lesson_status: 'completed',
            is_makeup: false,
            attendance_status: 'present',
            homework_assigned: true,
            homework_notes: 'Làm đề số 3',
            lesson_notes: 'Tiếp thu tốt',
          },
        ],
      });
      expect(msg).toContain('Chị Hoa');
      expect(msg).toContain('Lê Minh Khôi');
      expect(msg).toContain('100% chuyên cần');
      expect(msg).not.toContain('Bài tập về nhà');
      expect(msg).toContain('Tiếp thu tốt');
    });
  });

  describe('Finance RBAC Permission Matrix', () => {
    const makeUser = (role: User['role'], permissions?: string[] | null): User => ({
      id: 1,
      username: role,
      full_name: role,
      role,
      is_active: true,
      permissions: permissions ?? null,
    });

    it('enforces default role permissions for financial vs academic actions', () => {
      const admin = makeUser('admin');
      const accountant = makeUser('accountant');
      const teacher = makeUser('teacher');
      const staff = makeUser('staff');
      const parent = makeUser('parent');

      expect(hasPermission(admin, 'VIEW_FINANCIAL')).toBe(true);
      expect(hasPermission(admin, 'MANAGE_TUITION')).toBe(true);
      expect(hasPermission(admin, 'VIEW_ACADEMIC')).toBe(true);

      expect(hasPermission(accountant, 'VIEW_FINANCIAL')).toBe(true);
      expect(hasPermission(accountant, 'MANAGE_TUITION')).toBe(true);
      expect(hasPermission(accountant, 'VIEW_ACADEMIC')).toBe(false);

      expect(hasPermission(teacher, 'VIEW_FINANCIAL')).toBe(false);
      expect(hasPermission(teacher, 'MANAGE_TUITION')).toBe(false);

      expect(hasPermission(staff, 'VIEW_FINANCIAL')).toBe(false);
      expect(hasPermission(staff, 'MANAGE_TUITION')).toBe(false);

      expect(hasPermission(parent, 'VIEW_FINANCIAL')).toBe(false);
      expect(hasPermission(parent, 'MANAGE_TUITION')).toBe(false);
    });

    it('respects custom permission overrides (read-only VIEW_FINANCIAL without MANAGE_TUITION)', () => {
      const auditorAccountant = makeUser('accountant', ['VIEW_DASHBOARD', 'VIEW_FINANCIAL']);
      expect(hasPermission(auditorAccountant, 'VIEW_FINANCIAL')).toBe(true);
      expect(hasPermission(auditorAccountant, 'MANAGE_TUITION')).toBe(false);
      expect(hasPermission(auditorAccountant, 'VIEW_ACADEMIC')).toBe(false);
    });
  });
});
