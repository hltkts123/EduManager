import { test, expect } from '@playwright/test';
import {
  formatDate,
  parseDateToISO,
  isValidDMY,
  isLeapYear,
  getDaysInMonth,
  validateDMYString,
} from '../src/utils/dateUtils';

test.describe('DatePicker utility functions unit tests', () => {
  test('formatDate formats ISO 2026-09-30 to 30/09/2026', () => {
    expect(formatDate('2026-09-30')).toBe('30/09/2026');
    expect(formatDate('2026-02-14')).toBe('14/02/2026');
    expect(formatDate(null)).toBe('');
    expect(formatDate('')).toBe('');
  });

  test('parseDateToISO parses dd/mm/yyyy to YYYY-MM-DD', () => {
    expect(parseDateToISO('30/09/2026')).toBe('2026-09-30');
    expect(parseDateToISO('05/01/2026')).toBe('2026-01-05');
  });

  test('parseDateToISO rejects invalid dates like 31/02/2026', () => {
    expect(parseDateToISO('31/02/2026')).toBe('');
    expect(parseDateToISO('29/02/2026')).toBe(''); // Not leap year
    expect(parseDateToISO('31/04/2026')).toBe(''); // April has 30 days
    expect(parseDateToISO('32/01/2026')).toBe('');
  });

  test('handles leap years correctly', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);

    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);

    expect(isValidDMY(29, 2, 2024)).toBe(true);
    expect(isValidDMY(29, 2, 2026)).toBe(false);
  });

  test('validateDMYString returns correct validation messages', () => {
    const leapRes = validateDMYString('29/02/2026');
    expect(leapRes.isValid).toBe(false);
    expect(leapRes.error).toContain('không phải năm nhuận');

    const feb31Res = validateDMYString('31/02/2026');
    expect(feb31Res.isValid).toBe(false);
    expect(feb31Res.error).toContain('chỉ có tối đa 28 ngày');

    const validRes = validateDMYString('29/02/2024');
    expect(validRes.isValid).toBe(true);
    expect(validRes.iso).toBe('2024-02-29');

    const emptyRes = validateDMYString('');
    expect(emptyRes.isValid).toBe(true);
    expect(emptyRes.iso).toBe('');
  });
});

test.describe('Global DatePicker dd/mm/yyyy behavior and integration', () => {
  test.beforeEach(async ({ page }) => {
    // Automatically accept confirm dialogs when closing dirty forms
    page.on('dialog', (dialog) => dialog.accept());

    // Login with demo credentials
    await page.goto('/login');
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');
  });

  test('1. ClassFormModal uses DatePicker: displays dd/mm/yyyy, validates input, supports calendar popup', async ({ page }) => {
    await page.goto('/classes');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Lớp học/i }).first()).toBeVisible();

    // Open create class modal
    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    const modalTitle = page.locator('h3').filter({ hasText: /Tạo lớp học mới/i });
    await expect(modalTitle).toBeVisible();

    // Date picker for Start Date
    const startDateInput = page.locator('label:has-text("Ngày bắt đầu") ~ div input').first();
    await expect(startDateInput).toBeVisible();
    await expect(startDateInput).toHaveAttribute('placeholder', 'dd/mm/yyyy');

    // Type invalid date: 31/02/2026
    await startDateInput.fill('31/02/2026');
    await startDateInput.blur();
    await expect(page.locator('text=chỉ có tối đa 28 ngày')).toBeVisible();

    // Type invalid leap year: 29/02/2026
    await startDateInput.fill('29/02/2026');
    await startDateInput.blur();
    await expect(page.locator('text=không phải năm nhuận')).toBeVisible();

    // Type valid date: 15/10/2026
    await startDateInput.fill('15/10/2026');
    await startDateInput.blur();
    await expect(startDateInput).toHaveValue('15/10/2026');

    // Test calendar popover open / close with Escape
    const calendarBtn = page.locator('label:has-text("Ngày bắt đầu") ~ div button[aria-label="Mở lịch chọn ngày"]').first();
    await calendarBtn.click();
    const popover = page.locator('[role="dialog"][aria-label="Lịch chọn ngày"]');
    await expect(popover).toBeVisible();

    // Escape closes popover
    await page.keyboard.press('Escape');
    await expect(popover).not.toBeVisible();

    // Reopen and select today
    await calendarBtn.click();
    await expect(popover).toBeVisible();
    const todayBtn = popover.locator('button:has-text("Hôm nay")');
    await todayBtn.click();
    await expect(popover).not.toBeVisible();

    // Close class modal
    await page.locator('button:has-text("Hủy")').first().click();
    await expect(modalTitle).not.toBeVisible();
  });

  test('2. LessonFormModal uses DatePicker: updates date and repeat until date', async ({ page }) => {
    await page.goto('/timetable');
    await expect(page.locator('h1').filter({ hasText: /Thời khóa biểu/i })).toBeVisible();

    // Open create lesson modal
    const addLessonBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await addLessonBtn.click();

    const lessonModal = page.locator('h3').filter({ hasText: /Xếp buổi học mới/i });
    await expect(lessonModal).toBeVisible();

    // Lesson Date input
    const lessonDateInput = page.locator('label:has-text("Ngày học *") ~ div input').first();
    await expect(lessonDateInput).toBeVisible();
    await expect(lessonDateInput).toHaveAttribute('placeholder', 'dd/mm/yyyy');

    // Test manual input formatting
    await lessonDateInput.fill('20/11/2026');
    await lessonDateInput.blur();
    await expect(lessonDateInput).toHaveValue('20/11/2026');

    // Test calendar popover
    const calBtn = page.locator('label:has-text("Ngày học *") ~ div button[aria-label="Mở lịch chọn ngày"]').first();
    await calBtn.click();
    const popover = page.locator('[role="dialog"][aria-label="Lịch chọn ngày"]');
    await expect(popover).toBeVisible();

    // Click outside to close
    await page.mouse.click(10, 10);
    await expect(popover).not.toBeVisible();

    // Close lesson modal
    await page.locator('button[aria-label="Đóng"]').click();
    await expect(lessonModal).not.toBeVisible();
  });

  test('3. Reports page uses DatePicker for custom date range', async ({ page }) => {
    await page.goto('/reports');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Báo cáo/i }).first()).toBeVisible();

    // Switch to student progress report tab
    const studentTab = page.locator('button').filter({ hasText: /Báo cáo tiến độ học sinh/i });
    if (await studentTab.isVisible()) {
      await studentTab.click();
    }

    const reportStartDate = page.locator('[data-testid="report-start-date"]');
    const reportEndDate = page.locator('[data-testid="report-end-date"]');

    await expect(reportStartDate).toBeVisible();
    await expect(reportEndDate).toBeVisible();

    // Enter valid date in dd/mm/yyyy
    await reportStartDate.fill('01/09/2026');
    await reportStartDate.blur();
    await expect(reportStartDate).toHaveValue('01/09/2026');

    await reportEndDate.fill('30/09/2026');
    await reportEndDate.blur();
    await expect(reportEndDate).toHaveValue('30/09/2026');
  });

  test('4. Tuition period selector displays the current month format', async ({ page }) => {
    await page.goto('/tuition');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Học phí/i }).first()).toBeVisible();

    // The current tuition UI no longer exposes the legacy bulk-create modal.
    // Keep this integration coverage focused on the active tuition screen.
    await expect(page.getByText('Kỳ thu phí:', { exact: true })).toBeVisible();

    const periodSelector = page.locator('select').filter({ has: page.locator('option') }).first();
    await expect(periodSelector).toBeVisible();
    await expect(periodSelector.locator('option').first()).toHaveText(/\d{2}\/\d{4}/);
  });
});
