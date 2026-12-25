import { test, expect } from '@playwright/test';

test.describe('StudentFormModal backdrop and button behavior', () => {
  test.beforeEach(async ({ page }) => {
    // Login
    await page.goto('/login');
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');

    // Go to Students page
    await page.goto('/students');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Học sinh/i }).first()).toBeVisible();
  });

  test('1. Clicking outside modal backdrop does NOT close modal and preserves user input', async ({ page }) => {
    // Open create student modal
    const addBtn = page.getByRole('button', { name: 'Mới', exact: true });
    await addBtn.click();

    // Verify modal is visible
    const modalHeading = page.locator('h3').filter({ hasText: /Thêm học sinh mới/i });
    await expect(modalHeading).toBeVisible();

    // Type text into "Họ và tên học sinh"
    const testName = 'Nguyễn Văn Test No Backdrop Close';
    const nameInput = page.locator('input[placeholder="VD: Nguyễn Tùng Anh"]');
    await nameInput.fill(testName);

    // Click outside modal backdrop (e.g. top-left corner (10, 10))
    await page.mouse.click(10, 10);
    await page.waitForTimeout(300);
    await page.mouse.click(20, 20);
    await page.waitForTimeout(300);

    // Verify modal is STILL open
    await expect(modalHeading).toBeVisible();

    // Verify typed data is still intact
    await expect(nameInput).toHaveValue(testName);

    // Close via 'Hủy' button
    const cancelBtn = page.locator('button').filter({ hasText: /^Hủy$/i });
    await cancelBtn.click();
    await expect(modalHeading).not.toBeVisible();
  });

  test('2. Edit student modal does NOT close on outside click, and X button closes it', async ({ page }) => {
    // Find an edit button on the first student row/card
    const editBtn = page.locator('button[title*="Chỉnh sửa"], button:has-text("Sửa")').first();
    await editBtn.click();

    // Verify edit modal is visible
    const editHeading = page.locator('h3').filter({ hasText: /Chỉnh sửa thông tin học sinh/i });
    await expect(editHeading).toBeVisible();

    const nameInput = page.locator('input[placeholder="VD: Nguyễn Tùng Anh"]');
    const originalValue = await nameInput.inputValue();

    // Modify the name
    await nameInput.fill(originalValue + ' - Modified');

    // Click outside multiple times
    await page.mouse.click(10, 10);
    await page.waitForTimeout(200);
    await page.mouse.click(15, 15);
    await page.waitForTimeout(200);

    // Verify modal is STILL open with modified data
    await expect(editHeading).toBeVisible();
    await expect(nameInput).toHaveValue(originalValue + ' - Modified');

    // Close via 'X' button in header
    const closeXBtn = page.locator('button[aria-label="Đóng"]');
    await closeXBtn.click();
    await expect(editHeading).not.toBeVisible();
  });

  test('3. Form validation and Save button work properly', async ({ page }) => {
    // Open edit modal
    const editBtn = page.locator('button[title*="Chỉnh sửa"], button:has-text("Sửa")').first();
    await editBtn.click();

    const editHeading = page.locator('h3').filter({ hasText: /Chỉnh sửa thông tin học sinh/i });
    await expect(editHeading).toBeVisible();

    // Clear required name field
    const nameInput = page.locator('input[placeholder="VD: Nguyễn Tùng Anh"]');
    await nameInput.fill('');

    // Click 'Lưu thay đổi'
    const saveBtn = page.locator('button[type="submit"]').filter({ hasText: /Lưu thay đổi/i });
    await saveBtn.click();

    // Native required validation prevents submission, modal stays open
    await expect(editHeading).toBeVisible();

    // Close via 'Hủy'
    const cancelBtn = page.locator('button').filter({ hasText: /^Hủy$/i });
    await cancelBtn.click();
    await expect(editHeading).not.toBeVisible();
  });
});
