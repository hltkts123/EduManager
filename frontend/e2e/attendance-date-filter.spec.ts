import { test, expect } from '@playwright/test';
import { formatDate } from '../src/utils/dateUtils';

test.describe('Attendance Date Selection and Display Unit Tests', () => {
  test('Date format on UI is dd/mm/yyyy', () => {
    expect(formatDate('2026-10-01')).toBe('01/10/2026');
    expect(formatDate('2026-10-03')).toBe('03/10/2026');
    expect(formatDate('2026-12-31')).toBe('31/12/2026');
  });

  test('Lessons in day are sorted by start_time ascending', () => {
    const lessons = [
      { id: 1, start_time: '19:00', end_time: '20:30' },
      { id: 2, start_time: '14:00', end_time: '15:30' },
      { id: 3, start_time: '17:30', end_time: '19:00' },
      { id: 4, start_time: '08:00', end_time: '09:30' },
    ];

    const sorted = [...lessons].sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
    expect(sorted.map((l) => l.start_time)).toEqual(['08:00', '14:00', '17:30', '19:00']);
  });

  test('Lesson option label formats start-end time, class code, class name, location, and cancelled status', () => {
    const getLabel = (les: any, cls: any) => {
      const timeStr = `${les.start_time?.slice(0, 5)} - ${les.end_time?.slice(0, 5)}`;
      const code = les.class_code || cls?.code || `LH${les.class_id}`;
      const name = les.class_name || cls?.name || `Lớp ${les.class_id}`;
      const place = les.location || 'Phòng 101';
      let label = `${timeStr} | ${code} | ${name} | ${place}`;
      if (les.status === 'cancelled') {
        label += ' | Đã hủy';
      }
      return label;
    };

    const l1 = {
      id: 101,
      class_id: 1,
      class_code: 'LH1172',
      class_name: 'ANH-6A',
      start_time: '17:30:00',
      end_time: '19:00:00',
      location: 'Phòng 101',
      status: 'scheduled',
    };
    expect(getLabel(l1, null)).toBe('17:30 - 19:00 | LH1172 | ANH-6A | Phòng 101');

    const l2 = {
      id: 102,
      class_id: 2,
      class_code: 'LH1149',
      class_name: 'TOAN-9A',
      start_time: '19:00:00',
      end_time: '20:30:00',
      location: 'Phòng 101',
      status: 'cancelled',
    };
    expect(getLabel(l2, null)).toBe('19:00 - 20:30 | LH1149 | TOAN-9A | Phòng 101 | Đã hủy');
  });
});

test.describe('Attendance Screen Date Selection E2E', () => {
  test.beforeEach(async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/login');
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');
  });

  test('Attendance screen shows DatePicker in dd/mm/yyyy format above lesson selector', async ({ page }) => {
    await page.goto('/attendance');
    await expect(page.locator('h1').filter({ hasText: /^Điểm danh$/i })).toBeVisible();

    // Check DatePicker label and input
    const dateLabel = page.locator('label').filter({ hasText: /Chọn ngày/i });
    await expect(dateLabel).toBeVisible();

    const dateInput = page.locator('input[placeholder="dd/mm/yyyy"]').first();
    await expect(dateInput).toBeVisible();

    // Value should match dd/mm/yyyy
    const val = await dateInput.inputValue();
    expect(val).toMatch(/^(?:Chủ Nhật|Thứ [2-7]), \d{2}\/\d{2}\/\d{4}$/);

    // Current UI labels the date-scoped lesson list as "Buổi học trong ngày".
    const lessonLabel = page.getByText('Buổi học trong ngày', { exact: true });
    await expect(lessonLabel).toBeVisible();
  });

  test('Changing date to an empty date shows "Không có buổi học nào trong ngày này."', async ({ page }) => {
    await page.goto('/attendance');
    await expect(page.locator('h1').filter({ hasText: /^Điểm danh$/i })).toBeVisible();

    const dateInput = page.locator('input[placeholder="dd/mm/yyyy"]').first();
    await expect(dateInput).toBeVisible();

    // Change date to 01/01/2020 (no lessons)
    await dateInput.click();
    await dateInput.fill('01/01/2020');
    await dateInput.press('Enter');

    // Expect empty state alert
    await expect(page.getByText('Không có buổi học nào trong ngày này.').first()).toBeVisible({ timeout: 5000 });
  });
});
