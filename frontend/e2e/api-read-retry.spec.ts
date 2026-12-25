import { expect, test } from '@playwright/test';

test('API đọc dữ liệu tự thử lại sau lỗi mạng tạm thời', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/health', async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.goto('/login');
  const health = await page.evaluate(async () => {
    const { api } = await import('/src/api/client.ts');
    return api.system.health();
  });

  expect(health.status).toBe('ok');
  expect(attempts).toBeGreaterThanOrEqual(2);
});
