import { describe, expect, it } from 'vitest';
import {
  buildTransferInfo,
  buildTuitionNotice,
  renderTuitionTemplate,
  StudentSummaryItem,
} from '../features/tuition/tuitionUtils';

const sampleStudent: StudentSummaryItem = {
  student_id: 7,
  student_code: 'HS007',
  student_name: 'Nguyễn Minh An',
  grade: 9,
  student_phone: '0901112222',
  parent_phone: '0909998888',
  parent_name: 'Chị Lan',
  classes: [{ id: 1, code: 'T9A', name: 'Toán 9A' }],
  invoices: [
    {
      id: 11,
      due_date: '2026-10-31',
      charge_details: [
        { attendance_status: 'present' },
        { attendance_status: 'excused' },
      ],
    },
  ],
  invoice_count: 1,
  total_due: 1500000,
  total_paid: 500000,
  total_remaining: 1000000,
  overall_status: 'partial',
};

describe('tuitionUtils', () => {
  it('formats configured bank transfer details and falls back cleanly when unconfigured', () => {
    const configured = buildTransferInfo(
      {
        center_name: 'EduCenter',
        hotline: '0988777666',
        bank_name: 'Vietcombank',
        bank_account_number: '1234567890',
        bank_account_holder: 'NGUYEN VAN A',
        transfer_syntax: '[Mã HS] - [Họ tên] - [Kỳ]',
      },
      sampleStudent,
      '2026-10',
    );
    expect(configured).toContain('1234567890');
    expect(configured).toContain('Vietcombank');
    expect(configured).toContain('NGUYEN VAN A');
    expect(configured).toContain('HS007 - Nguyễn Minh An - 10/2026');

    const fallback = buildTransferInfo(
      { hotline: '0988777666', bank_account_number: '' },
      sampleStudent,
      '2026-10',
    );
    expect(fallback).toContain('Chưa cấu hình số tài khoản');
    expect(fallback).toContain('0988777666');
  });

  it('builds tuition notice and prunes transfer block when remaining balance is zero', () => {
    const notice = buildTuitionNotice(sampleStudent, '2026-10');
    expect(notice).toContain('Chị Lan');
    expect(notice).toContain('HS007');
    expect(notice).toContain('10/2026');

    const paidTemplate = renderTuitionTemplate(
      'Học sinh {ten_hoc_sinh}\nThông tin chuyển khoản:\n{thong_tin_chuyen_khoan}',
      { ...sampleStudent, total_paid: 1500000, total_remaining: 0, overall_status: 'paid' },
      '2026-10',
      { thong_tin_chuyen_khoan: 'STK: 123456' },
    );
    expect(paidTemplate).not.toContain('Thông tin chuyển khoản');
    expect(paidTemplate).not.toContain('STK: 123456');
  });
});
