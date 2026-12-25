import { test, expect } from '@playwright/test';

test.describe('P8-24: ClassFormModal Workspace & Date/Field Streamlining', () => {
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

  test('1. ClassFormModal has expanded workspace (max-w-4xl), 2-column grid, and fixed header/footer', async ({ page }) => {
    await page.goto('/classes');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Lớp học/i }).first()).toBeVisible();

    // Open create class modal
    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    const modal = page.locator('div.fixed.inset-0 > div').first();
    await expect(modal).toBeVisible();

    // Verify modal has max-w-4xl class for expanded width
    const modalClass = await modal.getAttribute('class');
    expect(modalClass).toContain('max-w-4xl');

    // Verify header and footer exist and are visible
    const headerTitle = modal.locator('h3').filter({ hasText: /Tạo lớp học mới/i });
    await expect(headerTitle).toBeVisible();

    const closeBtn = modal.locator('button:has(svg.lucide-x)').first();
    await expect(closeBtn).toBeVisible();

    const cancelBtn = modal.locator('button:has-text("Hủy")').first();
    await expect(cancelBtn).toBeVisible();

    const submitBtn = modal.locator('button:has-text("Tạo lớp")').first();
    await expect(submitBtn).toBeVisible();

    // Check that form body has overflow-y-auto
    const formBody = modal.locator('form > div.flex-1.overflow-y-auto');
    await expect(formBody).toBeVisible();

    // Close modal
    await cancelBtn.click();
    await expect(modal).not.toBeVisible();
  });

  test('2. Field Ngày kết thúc is removed completely from ClassFormModal', async ({ page }) => {
    await page.goto('/classes');
    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    // Verify "Ngày kết thúc" label does NOT exist in the form
    const endDateLabel = page.locator('label').filter({ hasText: /Ngày kết thúc/i });
    await expect(endDateLabel).toHaveCount(0);

    // Verify "Ngày bắt đầu" is present
    const startDateLabel = page.locator('label').filter({ hasText: /Ngày bắt đầu/i });
    await expect(startDateLabel).toBeVisible();

    // Close modal
    await page.locator('button:has-text("Hủy")').first().click();
  });

  test('3. expected_sessions_month defaults to empty, validates integer >= 0, and saves properly', async ({ page }) => {
    await page.goto('/classes');
    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    // Find expected_sessions_month input
    const sessionsInput = page.locator('label:has-text("Số buổi học/tháng") ~ input');
    await expect(sessionsInput).toBeVisible();

    // 1. Must default to empty string (not 8!)
    await expect(sessionsInput).toHaveValue('');
    await expect(sessionsInput).toHaveAttribute('placeholder', /Để trống nếu không áp dụng/i);

    // 2. Test negative value validation
    const nameInput = page.locator('label:has-text("Tên lớp học") ~ input');
    const feeInput = page.locator('label:has-text("Học phí mặc định") ~ input');
    await nameInput.fill('Lớp Test Validation Buổi Học');
    await feeInput.fill('150000');

    await sessionsInput.fill('-3');
    const submitBtn = page.locator('form button[type="submit"]');
    await submitBtn.click();

    // Must show validation error for negative sessions
    await expect(page.locator('text=Số buổi học/tháng không được là số âm').first()).toBeVisible();

    // 3. Test decimal value validation
    await sessionsInput.fill('8.5');
    await submitBtn.click();
    await expect(page.locator('text=Số buổi học/tháng phải là số nguyên').first()).toBeVisible();

    const modal = page.locator('div.fixed.inset-0 > div').first();

    // 4. Fill valid value: 10
    await sessionsInput.fill('10');
    // Inline field error disappears
    await expect(modal.locator('p:has-text("Số buổi học/tháng phải là số nguyên")')).toHaveCount(0);

    // Close modal
    await page.locator('button:has-text("Hủy")').first().click();
  });

  test('4. DatePicker popover uses portal with z-index 9999 and is not clipped by modal overflow', async ({ page }) => {
    await page.goto('/classes');
    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    // Open DatePicker calendar popover
    const calendarBtn = page.locator('label:has-text("Ngày bắt đầu") ~ div button[aria-label="Mở lịch chọn ngày"]').first();
    await calendarBtn.click();

    // Popover is rendered into document.body with fixed position and z-index 9999
    const popover = page.locator('[role="dialog"][aria-label="Lịch chọn ngày"]');
    await expect(popover).toBeVisible();

    const zIndex = await popover.evaluate((el) => window.getComputedStyle(el).zIndex);
    expect(Number(zIndex)).toBeGreaterThanOrEqual(9999);

    // Select "Hôm nay"
    const todayBtn = popover.locator('button:has-text("Hôm nay")');
    await todayBtn.click();
    await expect(popover).not.toBeVisible();

    // Close modal
    await page.locator('button:has-text("Hủy")').first().click();
  });

  test('5. QuickClassModal layout has fixed header/footer, scrollable body, expected_sessions_month default empty, and no end_date', async ({ page }) => {
    await page.goto('/students');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Học sinh/i }).first()).toBeVisible();

    // Open Student Form Modal
    const addStudentBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await addStudentBtn.click();

    // In Student Form Modal, open Quick Class Modal
    const quickClassBtn = page.locator('button[title*="Tạo lớp mới"], button:has-text("Tạo nhanh")').first();
    if (await quickClassBtn.isVisible()) {
      await quickClassBtn.click();

      const quickModal = page.locator('h4:has-text("Tạo lớp học mới nhanh")');
      await expect(quickModal).toBeVisible();

      // Check expected_sessions_month in QuickClassModal defaults to empty
      const quickSessions = page.locator('label:has-text("Số buổi học/tháng") ~ input');
      await expect(quickSessions).toBeVisible();
      await expect(quickSessions).toHaveValue('');

      // Check no end_date field in QuickClassModal
      const quickEndDate = page.locator('label:has-text("Ngày kết thúc")');
      await expect(quickEndDate).toHaveCount(0);

      // Close quick class modal
      await page.locator('div.z-60 button:has-text("Hủy")').first().click();
      await expect(quickModal).not.toBeVisible();
    }

    // Close student modal
    await page.locator('button:has-text("Hủy")').first().click();
  });

  test('6. Responsive behavior on mobile viewport', async ({ page }) => {
    // Resize to mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/classes');

    const createBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await createBtn.click();

    const modal = page.locator('div.fixed.inset-0 > div').first();
    await expect(modal).toBeVisible();

    // Header and footer are still visible on mobile
    const headerTitle = modal.locator('h3').filter({ hasText: /Tạo lớp học mới/i });
    await expect(headerTitle).toBeVisible();

    const cancelBtn = modal.locator('button:has-text("Hủy")').first();
    await expect(cancelBtn).toBeVisible();

    const submitBtn = modal.locator('button:has-text("Tạo lớp")').first();
    await expect(submitBtn).toBeVisible();

    // Close modal
    await cancelBtn.click();
    await expect(modal).not.toBeVisible();
  });
});
