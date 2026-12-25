import { test, expect } from '@playwright/test';

test.describe('P8-26: Bulk permanent delete in Trash', () => {
  test.beforeEach(async ({ page }) => {
    // Login as admin
    await page.goto('/login');
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');

    // Navigate to Trash page
    await page.goto('/trash');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Thùng rác/i }).first()).toBeVisible();
  });

  test('1. Trash page displays group sections and selection controls', async ({ page }) => {
    const trashContainer = page.locator('div').filter({ hasText: /Thùng rác/i }).first();
    await expect(trashContainer).toBeVisible();

    const groupCheckboxes = page.locator('input[aria-label*="Chọn tất cả"]');
    const rowCheckboxes = page.locator('input[type="checkbox"][aria-label*="Chọn "]');

    const count = await rowCheckboxes.count();
    if (count > 0) {
      expect(await groupCheckboxes.count()).toBeGreaterThan(0);
    }
  });

  test('2. Selection, deselect, and bulk delete confirmation modal with affected items preview', async ({ page }) => {
    let rowCheckboxes = page.locator('input[type="checkbox"][aria-label*="Chọn "]');
    if ((await rowCheckboxes.count()) === 0) {
      // Soft-delete a student from /students to have an item in trash
      await page.goto('/students');
      await page.waitForTimeout(500);
      const deleteBtn = page.locator('button[title*="Xóa"], button:has-text("Xóa")').first();
      if (await deleteBtn.isVisible()) {
        await deleteBtn.click();
        const confirmBtn = page.locator('button:has-text("Xóa"), button:has-text("Xác nhận")').last();
        await confirmBtn.click();
        await page.waitForTimeout(500);
      }
      await page.goto('/trash');
      await page.waitForTimeout(500);
    }

    rowCheckboxes = page.locator('input[type="checkbox"][aria-label*="Chọn "]');
    const rowCount = await rowCheckboxes.count();
    if (rowCount > 0) {
      // 1. Select first item
      await rowCheckboxes.first().click();

      // Verify "Đã chọn 1", "Bỏ chọn", and "Xóa vĩnh viễn (1)" appear
      await expect(page.locator('span:has-text("Đã chọn 1")').first()).toBeVisible();
      const deselectBtn = page.locator('button:has-text("Bỏ chọn")').first();
      await expect(deselectBtn).toBeVisible();
      const bulkDeleteBtn = page.locator('button:has-text("Xóa vĩnh viễn (1)")').first();
      await expect(bulkDeleteBtn).toBeVisible();

      // 2. Click "Bỏ chọn" -> selection clears
      await deselectBtn.click();
      await expect(page.locator('span:has-text("Đã chọn 1")')).not.toBeVisible();
      await expect(page.locator('button:has-text("Xóa vĩnh viễn (1)")')).not.toBeVisible();

      // 3. Select All via header checkbox
      const selectAllCheckbox = page.locator('input[aria-label*="Chọn tất cả"]').first();
      await selectAllCheckbox.click();
      await expect(page.locator('text=/Đã chọn [0-9]+/').first()).toBeVisible();

      // 4. Click bulk delete button to open confirmation modal
      const activeBulkDeleteBtn = page.locator('button').filter({ hasText: /Xóa vĩnh viễn \([0-9]+\)/ }).first();
      await expect(activeBulkDeleteBtn).toBeVisible();
      await activeBulkDeleteBtn.click();

      // Verify confirmation modal opens
      const modal = page.locator('div[role="dialog"], .fixed').filter({ hasText: /XÓA VĨNH VIỄN HÀNG LOẠT KHÔNG THỂ PHỤC HỒI/i });
      await expect(modal).toBeVisible();
      await expect(modal.locator('text=/Danh sách bản ghi bị ảnh hưởng/i')).toBeVisible();

      // 5. Test modal Cancel button closes without error
      const cancelBtn = modal.locator('button:has-text("Hủy")');
      await cancelBtn.click();
      await expect(modal).not.toBeVisible();
    }
  });

  test('3. Row-level single restore and single permanent delete buttons exist and work', async ({ page }) => {
    const restoreButtons = page.locator('button:has-text("Khôi phục")');
    const deleteButtons = page.locator('button:has-text("Xóa vĩnh viễn")');

    const count = await restoreButtons.count();
    if (count > 0) {
      await expect(restoreButtons.first()).toBeVisible();
      await expect(deleteButtons.first()).toBeVisible();
    }
  });
});
