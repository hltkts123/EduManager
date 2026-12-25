import { expect, test } from '@playwright/test';

const primaryRoutes = [
  '/',
  '/timetable',
  '/attendance',
  '/classes',
  '/students',
  '/teachers',
  '/subjects',
  '/tuition',
  '/payments',
  '/debts',
  '/payroll',
  '/reports',
  '/outlook',
  '/users',
  '/settings',
  '/updates',
  '/trash',
  '/audit-logs',
];

test('primary screens fit a mobile viewport without page-level horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');

  for (const route of primaryRoutes) {
    await page.goto(route);
    await page.waitForTimeout(150);
    const viewport = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      overflowingElements: Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.right <= document.documentElement.clientWidth + 2 || rect.width <= 20) return false;

          let parent = element.parentElement;
          while (parent && parent !== document.body) {
            const style = getComputedStyle(parent);
            if (
              (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
              parent.scrollWidth > parent.clientWidth
            ) {
              return false;
            }
            parent = parent.parentElement;
          }

          return true;
        })
        .slice(0, 3)
        .map((element) => element.className),
    }));

    expect(viewport.scrollWidth, `page overflow on ${route}`).toBe(viewport.clientWidth);
    expect(viewport.bodyScrollWidth, `body overflow on ${route}`).toBe(viewport.clientWidth);
    expect(viewport.overflowingElements, `overflowing element on ${route}`).toEqual([]);
  }
});
