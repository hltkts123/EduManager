import { test, expect } from '@playwright/test';

test('Cập nhật: hiển thị rõ khi bản web chưa cấu hình máy chủ cập nhật', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  await page.goto('/updates');
  await expect(page.getByRole('heading', { name: 'Cập nhật phần mềm' })).toBeVisible();
  await page.getByRole('button', { name: 'Kiểm tra cập nhật' }).click();
  await expect(page.getByText('Chưa sẵn sàng kiểm tra tự động')).toBeVisible();
  await expect(page.getByRole('main').getByText('Chưa cấu hình máy chủ cập nhật cho bản chạy trên trình duyệt.')).toBeVisible();
});
