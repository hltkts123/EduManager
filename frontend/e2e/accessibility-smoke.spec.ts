import { test, expect } from '@playwright/test';

test('dashboard exposes keyboard landmark and accessible navigation target', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  const skipLink = page.locator('a[href="#main-content"]');
  await expect(skipLink).toHaveCount(1);
  await expect(page.locator('main#main-content')).toHaveCount(1);

  await skipLink.focus();
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main#main-content')).toBeFocused();
});

test('settings theme choices are keyboard accessible and expose selection state', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  await page.goto('/settings');
  await page.getByRole('button', { name: /Giao diện & chủ đề/i }).click();
  const lightChoice = page.getByRole('button', { name: /Giao diện Sáng/i });
  const darkChoice = page.getByRole('button', { name: /Giao diện Tối/i });

  await expect(lightChoice).toHaveAttribute('aria-pressed', 'true');
  await expect(darkChoice).toHaveAttribute('aria-pressed', 'false');

  await darkChoice.focus();
  await page.keyboard.press('Enter');
  await expect(darkChoice).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveClass(/dark/);

  await lightChoice.focus();
  await page.keyboard.press(' ');
  await expect(lightChoice).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('mobile navigation and header actions expose accessible names and state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  const menuButton = page.getByRole('button', { name: 'Mở menu điều hướng' });
  await expect(menuButton).toHaveAttribute('aria-controls', 'mobile-navigation');
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

  await menuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  const closeMenuButton = page.getByRole('button', { name: 'Đóng menu điều hướng' });
  await expect(closeMenuButton).toBeVisible();
  await closeMenuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

  const themeToggle = page.getByRole('button', { name: /Chuyển sang chế độ (tối|sáng)/i });
  await expect(themeToggle).toHaveAttribute('aria-pressed', /true|false/);

  const quickAddButton = page.getByRole('button', { name: 'Tạo mới', exact: true });
  await expect(quickAddButton).toHaveAttribute('aria-haspopup', 'menu');
  await expect(quickAddButton).toHaveAttribute('aria-expanded', 'false');
  await quickAddButton.click();
  await expect(quickAddButton).toHaveAttribute('aria-expanded', 'true');

  const searchButton = page.getByRole('button', { name: 'Mở tìm kiếm' });
  await searchButton.click();
  const closeSearchButton = page.getByRole('button', { name: 'Đóng tìm kiếm' });
  await expect(closeSearchButton).toBeVisible();
  await closeSearchButton.click();
  await expect(closeSearchButton).toHaveCount(0);
});

test('notification popover stays open after outside click and closes from the trigger', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  const notificationButton = page.getByRole('button', { name: 'Thông báo', exact: true });
  const notificationPanel = page.locator('[aria-label="Bảng thông báo"]');
  await notificationButton.click();
  await expect(notificationPanel).toBeVisible();

  await notificationPanel.getByText('Thông báo', { exact: true }).click();
  await expect(notificationPanel).toBeVisible();

  await page.mouse.click(400, 500);
  await expect(notificationPanel).toBeVisible();

  await notificationButton.click();
  await expect(notificationPanel).toBeHidden();
});
