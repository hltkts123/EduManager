import { expect, test } from '@playwright/test';

test('lỗi 500 dạng generic hiển thị thông báo tiếng Việt hữu ích', async ({ page }) => {
  await page.route('**/api/auth/login', async (route) => {
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ detail: 'Internal Server Error' }),
    });
  });

  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');

  await expect(page.getByText('Máy chủ gặp sự cố khi xử lý dữ liệu (500). Vui lòng thử lại sau.', { exact: true })).toBeVisible();
});

test('mutation trả ok false không được coi là thành công', async ({ page }) => {
  await page.goto('/login');
  const result = await page.evaluate(async () => {
    const { requireSuccessfulMutation } = await import('/src/utils/mutationResult.ts');
    try {
      requireSuccessfulMutation({ ok: false, message: 'Bản ghi không còn tồn tại.' }, 'Lỗi thao tác');
      return { thrown: false, message: '' };
    } catch (error) {
      return { thrown: true, message: error instanceof Error ? error.message : String(error) };
    }
  });

  expect(result).toEqual({ thrown: true, message: 'Bản ghi không còn tồn tại.' });
});

test('API xóa bản ghi từ chối phản hồi ok false thay vì báo thành công', async ({ page }) => {
  await page.route('**/api/students/999', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, message: 'Học sinh không còn tồn tại.' }),
    });
  });

  await page.goto('/login');
  const result = await page.evaluate(async () => {
    const { api } = await import('/src/api/client.ts');
    try {
      await api.students.delete(999);
      return { thrown: false, message: '' };
    } catch (error) {
      return { thrown: true, message: error instanceof Error ? error.message : String(error) };
    }
  });

  expect(result).toEqual({ thrown: true, message: 'Học sinh không còn tồn tại.' });
});
