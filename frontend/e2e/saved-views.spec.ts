import { test, expect } from '@playwright/test';

test.describe('Saved views', () => {
  test('saves and restores the student list configuration', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');

    await page.goto('/students');
    await expect(page.getByRole('heading', { name: 'Học sinh', exact: true })).toBeVisible();

    const savedViewSelect = page.getByLabel('Chế độ xem đã lưu');
    const search = page.getByPlaceholder('Tìm kiếm học sinh...');
    const viewName = `E2E học sinh theo tên ${Date.now()}`;
    await expect(savedViewSelect).toBeVisible();
    await search.fill('Bảo');

    await page.getByRole('button', { name: 'Thao tác với chế độ xem' }).click();
    await page.getByRole('menuitem', { name: 'Lưu chế độ xem', exact: true }).click();
    await page.getByLabel('Tên chế độ xem', { exact: true }).fill(viewName);
    await page.getByRole('button', { name: 'Lưu chế độ xem' }).click();

    await expect(savedViewSelect.locator('option', { hasText: viewName })).toHaveCount(1);
    const savedViewId = await savedViewSelect.locator('option', { hasText: viewName }).getAttribute('value');
    expect(savedViewId).toBeTruthy();

    await search.fill('');
    await savedViewSelect.selectOption(savedViewId as string);
    await expect(search).toHaveValue('Bảo');

    await page.getByRole('button', { name: 'Thao tác với chế độ xem' }).click();
    await page.getByRole('menuitem', { name: 'Đặt làm mặc định', exact: true }).click();
    await expect(page.getByText(`Đã đặt “${viewName}” làm mặc định.`)).toBeVisible();
    await page.reload();
    await expect(page.getByPlaceholder('Tìm kiếm học sinh...')).toHaveValue('Bảo');

    const renamedViewName = `${viewName} đã đổi tên`;
    await page.getByRole('button', { name: 'Thao tác với chế độ xem' }).click();
    await page.getByRole('menuitem', { name: 'Đổi tên chế độ xem', exact: true }).click();
    await page.getByLabel('Tên chế độ xem mới').fill(renamedViewName);
    await page.getByRole('button', { name: 'Xác nhận đổi tên chế độ xem' }).click();
    await expect(savedViewSelect.locator('option', { hasText: renamedViewName })).toHaveCount(1);

    await page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Thao tác với chế độ xem' }).click();
    await page.getByRole('menuitem', { name: 'Xóa chế độ xem', exact: true }).click();
    await expect(savedViewSelect.locator('option', { hasText: renamedViewName })).toHaveCount(0);
  });
});
