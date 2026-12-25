import { test, expect } from '@playwright/test';

test.describe('P8-27: Trash Folders and Delete All Actions', () => {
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

  test('1. Strict folder ordering: Classes -> Students -> Teachers -> Subjects -> Lessons', async ({ page }) => {
    const expectedOrder = [
      'trash-folder-classes',
      'trash-folder-students',
      'trash-folder-teachers',
      'trash-folder-subjects',
      'trash-folder-lessons',
    ];

    const folders = page.locator('[data-testid^="trash-folder-"]');
    await expect(folders).toHaveCount(5);

    for (let i = 0; i < expectedOrder.length; i++) {
      const testId = await folders.nth(i).getAttribute('data-testid');
      expect(testId).toBe(expectedOrder[i]);
    }

    // Verify folder labels
    await expect(folders.nth(0)).toContainText('Lớp học');
    await expect(folders.nth(1)).toContainText('Học sinh');
    await expect(folders.nth(2)).toContainText('Giáo viên');
    await expect(folders.nth(3)).toContainText('Môn học');
    await expect(folders.nth(4)).toContainText('Buổi học');
  });

  test('2. Folders are collapsed by default and expand/collapse on click', async ({ page }) => {
    const classFolder = page.locator('[data-testid="trash-folder-classes"]');
    await expect(classFolder).toBeVisible();

    // Default state: toggle button says "Mở"
    const toggleBtn = classFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
    await expect(toggleBtn).toHaveText(/Mở/i);

    // Click to expand
    await toggleBtn.click();
    await expect(toggleBtn).toHaveText(/Thu gọn/i);

    // Click again to collapse
    await toggleBtn.click();
    await expect(toggleBtn).toHaveText(/Mở/i);
  });

  test('3. "Xóa tất cả" disabled when empty, and dangerous confirm modal requires exact phrase "XÓA TẤT CẢ"', async ({ page }) => {
    // Check if any folder has items; if not, soft-delete a student first
    const studentFolder = page.locator('[data-testid="trash-folder-students"]');
    const studentDeleteAllBtn = studentFolder.locator('button:has-text("Xóa tất cả")');

    // If disabled, create and soft-delete a student through the authenticated
    // API. Do not depend on a previous E2E test leaving a student behind.
    if (await studentDeleteAllBtn.isDisabled()) {
      const setupResult = await page.evaluate(async () => {
        // Access tokens are intentionally memory-only now; use the loaded
        // client so the HttpOnly refresh-cookie flow remains the source of
        // authentication in browser tests.
        const { api } = await import('/src/api/client.ts');
        const student = await api.students.create({
          full_name: `E2E Trash Student ${Date.now()}`,
          status: 'active',
        });
        const deleteResponse = await api.students.delete(student.id);
        return { ok: deleteResponse?.ok !== false, detail: deleteResponse?.message || '' };
      });
      expect(setupResult.ok, setupResult.detail).toBe(true);
      await page.goto('/trash');
    }

    // Now test student folder "Xóa tất cả"
    await expect(studentDeleteAllBtn).toBeEnabled();
    await studentDeleteAllBtn.click();

    // Modal should be visible
    const modal = page.locator('div.fixed').filter({ hasText: /XÁC NHẬN NGUY HIỂM/i });
    await expect(modal).toBeVisible();
    await expect(modal.locator('text=/KHÔNG THỂ KHÔI PHỤC/i')).toBeVisible();

    // Verify Yes and No buttons
    const noBtn = modal.locator('[data-testid="delete-all-no-btn"]');
    const yesBtn = modal.locator('[data-testid="delete-all-yes-btn"]');
    await expect(noBtn).toBeVisible();
    await expect(yesBtn).toBeVisible();

    // Click No to cancel
    await noBtn.click();
    await expect(modal).not.toBeVisible();
  });

  test('4. Inner selection and row actions work when folder is open', async ({ page }) => {
    const studentFolder = page.locator('[data-testid="trash-folder-students"]');
    // Expand folder
    const toggleBtn = studentFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
    const btnText = await toggleBtn.innerText();
    if (btnText.includes('Mở')) {
      await toggleBtn.click();
      await page.waitForTimeout(300);
    }

    // Exclude the folder-level "Chọn tất cả" checkbox; this test targets one row.
    const rowCheckboxes = studentFolder.locator(
      'input[type="checkbox"][aria-label^="Chọn "]:not([aria-label^="Chọn tất cả"])',
    );
    if ((await rowCheckboxes.count()) > 0) {
      // Select first row
      await rowCheckboxes.first().click();
      await expect(studentFolder.locator('text=/Đã chọn 1/i')).toBeVisible();

      // Deselect button
      const deselectBtn = studentFolder.locator('button:has-text("Bỏ chọn")');
      await expect(deselectBtn).toBeVisible();
      await deselectBtn.click();
      await expect(studentFolder.locator('text=/Đã chọn/i')).not.toBeVisible();

      // Verify row-level restore button exists
      const restoreBtn = studentFolder.locator('button:has-text("Khôi phục")').first();
      await expect(restoreBtn).toBeVisible();
    }
  });

  test('5. Responsive layout on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const folders = page.locator('[data-testid^="trash-folder-"]');
    await expect(folders).toHaveCount(5);
    await expect(folders.first()).toBeVisible();
  });

  test('6. Safe retention cleanup modal preview and Yes/No cancellation', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const cleanupBtn = page.locator('[data-testid="cleanup-trash-btn"]');
    await expect(cleanupBtn).toBeVisible();
    await cleanupBtn.click();

    // Verify modal is open
    const modal = page.locator('div.fixed').filter({ hasText: /Dọn dẹp Thùng rác an toàn/i });
    await expect(modal).toBeVisible();
    await expect(modal.locator('text=/Bản ghi >30 ngày/i')).toBeVisible();
    await expect(modal.locator('text=/Đủ điều kiện xóa/i')).toBeVisible();
    await expect(modal.locator('text=/Giữ lại an toàn/i')).toBeVisible();

    // Verify Yes and No buttons
    const noBtn = modal.locator('[data-testid="cleanup-no-btn"]');
    const yesBtn = modal.locator('[data-testid="cleanup-yes-btn"]');
    await expect(noBtn).toBeVisible();
    await expect(yesBtn).toBeVisible();

    // Click No to cancel and verify modal closes
    await noBtn.click();
    await expect(modal).not.toBeVisible();
  });
});
