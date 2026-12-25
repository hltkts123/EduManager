import { test, expect } from '@playwright/test';

test.describe('Admin Bulk Archive E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to login
    await page.goto('/login');
    
    // Login as admin
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    
    // Wait for dashboard to load
    await expect(page.getByRole('heading', { name: 'Tổng quan' }).first()).toBeVisible();
  });

  test('Admin performs bulk archive', async ({ page }) => {
    // Go to classes
    await page.getByRole('link', { name: 'Lớp học', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lớp học', exact: true })).toBeVisible();

    // Select the first two classes
    const rows = page.locator('tbody tr');
    await expect(rows.nth(1)).toBeVisible(); // Ensure at least 2 classes


    await rows.nth(0).locator('input[type="checkbox"]').check();
    await rows.nth(1).locator('input[type="checkbox"]').check();

    // Click "Lưu trữ"
    const bulkBar = page.locator('.fixed.bottom-6');
    await expect(bulkBar).toBeVisible();
    await bulkBar.locator('button', { hasText: 'Lưu trữ (2)' }).click();

    // Wait for preview modal
    await expect(page.locator('button', { hasText: 'Xác nhận lưu trữ' })).toBeVisible();
    await expect(page.locator('text=Toàn bộ lịch sử điểm danh')).toBeVisible();

    // Confirm
    await page.locator('button', { hasText: 'Xác nhận lưu trữ' }).click();

    // Wait for the modal to close and table to refresh
    // We check if the filter status can be changed to see archived classes

    // Check if they are now in the table with "Đã lưu trữ" status badge
    // Since the view might be filtered, we'll check the filter status
    const _statusSelect = page.locator('select', { hasText: 'Tất cả trạng thái' }).first();
    // In our UI, is it a select or a multiselect?
    // Let's just check the audit log for safety and completion.
    await page.getByRole('link', { name: /Nhật ký hoạt động/i }).click();
    await expect(page).toHaveURL(/\/audit-logs/);
    const actionFilter = page.locator('select').first();
    await expect(actionFilter).toBeVisible();
    await actionFilter.selectOption('class.bulk_archive');
    const archiveAuditRow = page.getByTestId('audit-row')
      .filter({ hasText: 'Lưu trữ nhiều lớp học' })
      .filter({ hasText: 'Lưu trữ 2 lớp học' });
    await expect(archiveAuditRow).toHaveCount(1);
  });
});
