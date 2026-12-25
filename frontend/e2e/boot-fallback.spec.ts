import { expect, test } from '@playwright/test';

test('index shell exposes a visible recovery state before React loads', async ({ request }) => {
  const response = await request.get('/');

  expect(response.ok()).toBeTruthy();
  const html = await response.text();
  expect(html).toContain('id="boot-status"');
  expect(html).toContain('id="boot-reload"');
  expect(html).toContain('Giao diện chưa tải xong');
});
