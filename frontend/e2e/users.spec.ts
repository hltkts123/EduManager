import { expect, test } from '@playwright/test';

test('admin can create and manage a role-based user account', async ({ page }) => {
  await page.goto('/login');
  await page.getByPlaceholder('Nhập tên đăng nhập').fill('admin');
  await page.getByPlaceholder('Nhập mật khẩu').fill('admin123');
  await page.getByRole('button', { name: /Đăng nhập/i }).click();
  await page.waitForURL(/dashboard|home|\/$/);

  await page.goto('/users');
  await expect(page.getByText('Người dùng & Phân quyền (RBAC)')).toBeVisible();
  await expect(page.getByText('admin', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
  const modal = page.locator('form').filter({ hasText: 'Tạo tài khoản' });
  await expect(modal).toBeVisible();

  const suffix = Date.now();
  await modal.getByLabel('Họ và tên').fill('E2E User');
  await modal.getByLabel('Email').fill(`e2e.${suffix}@example.com`);
  await modal.getByLabel('Tên đăng nhập').fill(`e2e_user_${suffix}`);
  await modal.getByLabel('Chức vụ').selectOption('teacher');
  const teacherSelect = modal.getByLabel('Giáo viên liên kết');
  await expect(teacherSelect).toBeVisible();
  await teacherSelect.selectOption({ index: 1 });
  await modal.getByLabel('Mật khẩu').fill('E2EStrongPass123!');
  await modal.getByRole('button', { name: 'Lưu tài khoản' }).click();

  await expect(page.getByText(`e2e_user_${suffix}`, { exact: true })).toBeVisible();
  await expect(page.getByText('Đã tạo tài khoản mới.')).toBeVisible();
});
