import fs from 'node:fs';
import { expect, test } from '@playwright/test';

test('reports export creates a non-empty xlsx download', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  await page.goto('/reports');
  const exportButton = page.getByRole('button', { name: 'Xuất báo cáo tổng hợp (Excel)' });
  await expect(exportButton).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^bao-cao-tong-hop-\d{4}-\d{2}-\d{2}\.xlsx$/);

  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  expect(fs.statSync(downloadPath as string).size).toBeGreaterThan(100);
});
