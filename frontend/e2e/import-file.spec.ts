import { expect, test } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';

test('nhập Excel gửi multipart đúng và chuyển sang bước ghép cột', async ({ page }) => {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  await page.getByRole('link', { name: 'Học sinh', exact: true }).click();
  await expect(page).toHaveURL('/students');
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();

  const workbook = await writeExcelFile([
    ['Họ và tên', 'SĐT Học sinh'],
    ['E2E Multipart Student', '0999888777'],
  ]).toBuffer();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'students.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: workbook,
  });

  await expect(page.getByText('2. Ghép cột (Mapping)', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Họ và tên', { exact: true })).toBeVisible();
});
