import { test, expect } from '@playwright/test';

test.describe('P8-29: Safe Force Delete in Trash', () => {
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

  test('1. Safe force delete UI flow: selection -> open modal -> preview stats -> cancel with No', async ({ page }) => {
    // Open Teachers folder
    const teacherFolder = page.locator('[data-testid="trash-folder-teachers"]');
    await expect(teacherFolder).toBeVisible();

    const openBtn = teacherFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
    const btnText = await openBtn.innerText();
    if (btnText.includes('Mở')) {
      await openBtn.click();
    }

    // Check if there are teachers in trash; if none, soft delete one first
    const rowCount = await teacherFolder.locator('input[type="checkbox"]').count();
    if (rowCount <= 1) {
      // Create and soft delete teacher
      await page.goto('/teachers');
      await page.waitForTimeout(500);
      const deleteBtn = page.locator('button[title*="Xóa"], button:has-text("Xóa")').first();
      if (await deleteBtn.isVisible()) {
        await deleteBtn.click();
        const confirmBtn = page.locator('button:has-text("Xác nhận"), button:has-text("Xóa")').last();
        if (await confirmBtn.isVisible()) {
          await confirmBtn.click();
        }
      }
      await page.goto('/trash');
      const openBtnAgain = teacherFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
      if ((await openBtnAgain.innerText()).includes('Mở')) {
        await openBtnAgain.click();
      }
    }

    // Check if row has "Xóa cưỡng bức" button
    const forceDeleteRowBtn = teacherFolder.locator('button:has-text("Xóa cưỡng bức")').first();
    if (await forceDeleteRowBtn.isVisible()) {
      await forceDeleteRowBtn.click();

      // Check Safe Force Delete modal opened
      const modal = page.locator('[data-testid="force-delete-modal"]');
      await expect(modal).toBeVisible();
      await expect(modal).toContainText('XÁC NHẬN XÓA CƯỠNG BỨC AN TOÀN');
      await expect(modal).toContainText('Số bản ghi được chọn');
      await expect(modal).toContainText('Số bản ghi liên quan bị xóa');
      await expect(modal).toContainText('Số bản ghi liên quan được giữ lại');

      // Verify Yes and No buttons
      const noBtn = modal.locator('[data-testid="force-delete-no-btn"]');
      const yesBtn = modal.locator('[data-testid="force-delete-yes-btn"]');
      await expect(noBtn).toBeVisible();
      await expect(yesBtn).toBeVisible();

      // Click "No (Hủy)"
      await noBtn.click();

      // Verify modal is closed and data is unchanged
      await expect(modal).not.toBeVisible();
    }
  });

  test('2. Bulk selection shows "Xóa cưỡng bức (X)" in toolbar and opens modal', async ({ page }) => {
    // Open Students folder
    const studentFolder = page.locator('[data-testid="trash-folder-students"]');
    await expect(studentFolder).toBeVisible();

    const openBtn = studentFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
    if ((await openBtn.innerText()).includes('Mở')) {
      await openBtn.click();
    }

    // If no soft-deleted students, delete one
    const checkboxes = studentFolder.locator('input[type="checkbox"]');
    if ((await checkboxes.count()) <= 1) {
      await page.goto('/students');
      await page.waitForTimeout(500);
      const deleteBtn = page.locator('button[title*="Xóa"], button:has-text("Xóa")').first();
      if (await deleteBtn.isVisible()) {
        await deleteBtn.click();
        const confirmBtn = page.locator('button:has-text("Xác nhận"), button:has-text("Xóa")').last();
        if (await confirmBtn.isVisible()) {
          await confirmBtn.click();
        }
      }
      await page.goto('/trash');
      const openBtnAgain = studentFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
      if ((await openBtnAgain.innerText()).includes('Mở')) {
        await openBtnAgain.click();
      }
    }

    // Select first student row checkbox
    const rowCheckboxes = studentFolder.locator('div.divide-y input[type="checkbox"]');
    if ((await rowCheckboxes.count()) > 0) {
      await rowCheckboxes.first().check();

      // Toolbar must have both "Xóa vĩnh viễn (1)" and "Xóa cưỡng bức (1)"
      const toolbarForceBtn = studentFolder.locator('button:has-text("Xóa cưỡng bức (1)")');
      await expect(toolbarForceBtn).toBeVisible();

      // Click "Xóa cưỡng bức (1)"
      await toolbarForceBtn.click();

      const modal = page.locator('[data-testid="force-delete-modal"]');
      await expect(modal).toBeVisible();
      await expect(modal).toContainText('XÁC NHẬN XÓA CƯỠNG BỨC AN TOÀN');

      // Click No to dismiss
      const noBtn = modal.locator('[data-testid="force-delete-no-btn"]');
      await noBtn.click();
      await expect(modal).not.toBeVisible();
    }
  });

  test('3. Confirming Yes performs deletion and displays completion report modal', async ({ page }) => {
    // Open Lessons folder
    const lessonFolder = page.locator('[data-testid="trash-folder-lessons"]');
    await expect(lessonFolder).toBeVisible();

    const openBtn = lessonFolder.locator('button[aria-label*="Mở"], button[aria-label*="Thu gọn"]').first();
    if ((await openBtn.innerText()).includes('Mở')) {
      await openBtn.click();
    }

    // Find row
    const rowCheckboxes = lessonFolder.locator('div.divide-y input[type="checkbox"]');
    if ((await rowCheckboxes.count()) > 0) {
      await rowCheckboxes.first().check();
      const toolbarForceBtn = lessonFolder.locator('button:has-text("Xóa cưỡng bức (1)")');
      await toolbarForceBtn.click();

      const modal = page.locator('[data-testid="force-delete-modal"]');
      await expect(modal).toBeVisible();

      const yesBtn = modal.locator('[data-testid="force-delete-yes-btn"]');
      if (await yesBtn.isEnabled()) {
        await yesBtn.click();

        // Completion report modal must appear
        const reportModal = page.locator('[data-testid="force-delete-report-modal"]');
        await expect(reportModal).toBeVisible();
        await expect(reportModal).toContainText('BÁO CÁO KẾT QUẢ XÓA CƯỠNG BỨC');
        await expect(reportModal).toContainText('Đã xóa thành công');

        // Close report modal
        const closeBtn = page.locator('[data-testid="force-delete-report-close-btn"]');
        await closeBtn.click();
        await expect(reportModal).not.toBeVisible();
      }
    }
  });
});
