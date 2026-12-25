import { test, expect } from '@playwright/test';

test.describe('Admin Audit Logs E2E', () => {

  test('Non-admin cannot view audit logs', async ({ page }) => {
    // Login as teacher
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    
    // Direct navigation
    await page.goto('/audit-logs');
    
    // Should see ForbiddenFallback
    await expect(page.locator('text=Truy cập bị từ chối')).toBeVisible();
  });

  test('Admin performs mutation and views audit log', async ({ page }) => {
    // 1. Login
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // 2. Perform a mutation (Create a student)
    await page.goto('/students');
    await page.getByRole('button', { name: 'Mới', exact: true }).click();
    
    const uniqueName = `Audit E2E Student ${Date.now()}`;
    await page.getByPlaceholder('VD: Nguyễn Tùng Anh').fill(uniqueName);
    await page.getByText('Khối lớp (1 - 12)').locator('..').locator('select').selectOption('10');
    await page.getByRole('button', { name: 'Tạo học sinh' }).click();


    // Confirm the durable result before navigating away. A success toast is
    // intentionally short-lived and is not a stable synchronization point
    // when the test database is under load.
    await expect(page.getByText(uniqueName).first()).toBeVisible({ timeout: 10_000 });

    // 3. Click on Audit Logs menu item
    const auditLogsLink = page.getByRole('link', { name: /Nhật ký hoạt động/i });
    await expect(auditLogsLink).toBeVisible();
    await auditLogsLink.click();

    // 4. Wait for URL
    await expect(page).toHaveURL(/.*\/audit-logs/);
    await page.waitForLoadState('networkidle');

    // 5. Select a filter 
    const actionSelect = page.getByRole('combobox').first();
    await actionSelect.selectOption('student.create');

    await page.waitForTimeout(500); // Give it a moment to fetch

    // 6. Verify exact action, actor, entity
    const table = page.locator('table');
    await expect(table).toBeVisible();
    
    // The first row should be the creation of the student
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow).toContainText('Tạo học sinh'); // Action
    await expect(firstRow).toContainText('admin'); // Actor
    await expect(firstRow).toContainText('Học sinh'); // Entity Type
    await expect(firstRow).toContainText(uniqueName); // Summary contains the name or metadata
  });
});
