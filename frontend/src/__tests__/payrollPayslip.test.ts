import { describe, expect, it } from 'vitest';
import { buildTeacherPayslipZaloText } from '../features/payroll/payslipUtils';

describe('buildTeacherPayslipZaloText', () => {
  it('formats Vietnamese Zalo payslip with center header, teacher totals, and session lines', () => {
    const text = buildTeacherPayslipZaloText(
      {
        teacher_id: 7,
        teacher_code: 'GV07',
        teacher_name: 'Nguyễn Huy Hoàng',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        session_count: 2,
        total_minutes: 180,
        total_pay: 660000,
        sessions: [
          {
            lesson_id: 1,
            date: '2026-12-02',
            start_time: '17:00',
            end_time: '18:30',
            class_name: 'TOAN 9A',
            subject_name: 'Toán học',
            minutes: 90,
            hourly_rate: 240000,
            pay_amount: 360000,
          },
          {
            lesson_id: 2,
            date: '2026-12-04',
            start_time: '18:30',
            end_time: '20:00',
            class_name: 'TOAN 9A',
            subject_name: 'Toán học',
            minutes: 90,
            hourly_rate: 200000,
            pay_amount: 300000,
          },
        ],
      },
      'Trung tâm Ánh Sáng',
    );

    expect(text).toContain('[Trung tâm Ánh Sáng] PHIẾU TỔNG HỢP THÙ LAO GIẢNG DẠY');
    expect(text).toContain('Nguyễn Huy Hoàng (GV07)');
    expect(text).toContain('01/12/2026 – 31/12/2026');
    expect(text).toContain('2 buổi · 3.0 giờ · 660.000 đ');
    expect(text).toContain('1. 02/12/2026 (17:00–18:30)');
  });
});
