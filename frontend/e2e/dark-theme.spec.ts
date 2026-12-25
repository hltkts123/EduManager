import { expect, test, type Page } from '@playwright/test';

async function loginAsAdmin(page: Page) {
  await page.goto('/login');
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL('/');
}

test('Graphite dark mode keeps the Outlook workspace on dark surfaces', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/outlook');
  await expect(page.locator('.outlook-page .bg-white').first()).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.themePalette = 'graphite';
  });

  const workspace = page.locator('.outlook-page');
  await expect(workspace).toBeVisible();
  const surface = workspace.locator('.bg-white').first();
  await expect(surface).toBeVisible();

  const background = await surface.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(background).not.toBe('rgb(255, 255, 255)');
  expect(background).toBe('rgb(28, 34, 41)');
});

test('Graphite dark mode exposes readable semantic control tokens', async ({ page }) => {
  await loginAsAdmin(page);
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.themePalette = 'graphite';
  });

  const tokens = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      canvas: styles.getPropertyValue('--theme-canvas').trim(),
      surface: styles.getPropertyValue('--theme-surface').trim(),
      borderStrong: styles.getPropertyValue('--theme-border-strong').trim(),
      primary: styles.getPropertyValue('--theme-primary').trim(),
    };
  });

  expect(tokens).toEqual({
    canvas: '#14181d',
    surface: '#1c2229',
    borderStrong: '#60717e',
    primary: '#7eb8ff',
  });
});

test('Graphite dark mode keeps unqualified legacy text readable', async ({ page }) => {
  await loginAsAdmin(page);
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    const fixture = document.createElement('div');
    fixture.innerHTML = `
      <span data-testid="legacy-black" class="text-black">Nội dung</span>
      <span data-testid="legacy-slate" class="text-slate-900">Nội dung</span>
      <span data-testid="legacy-blue" class="text-blue-900">Nội dung</span>
      <span data-testid="legacy-surface" class="bg-white">Nội dung</span>
    `;
    document.body.appendChild(fixture);
  });

  await expect(page.getByTestId('legacy-black')).toHaveCSS('color', 'rgb(241, 245, 249)');
  await expect(page.getByTestId('legacy-slate')).toHaveCSS('color', 'rgb(241, 245, 249)');
  await expect(page.getByTestId('legacy-blue')).toHaveCSS('color', 'rgb(126, 184, 255)');
  await expect(page.getByTestId('legacy-surface')).toHaveCSS('background-color', 'rgb(28, 34, 41)');
});

test('Graphite dark mode keeps tuition rows and status badges readable on hover', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/tuition');
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.themePalette = 'graphite';
  });

  const row = page.locator('table tbody tr').first();
  await expect(row).toBeVisible();
  await row.hover();
  await page.waitForTimeout(250);

  const colors = await row.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    // The first column is the selection checkbox; keep selectors aligned with
    // the current consolidated tuition table contract.
    grade: getComputedStyle(element.querySelector('td:nth-child(3) span') as Element).color,
    total: getComputedStyle(element.querySelector('td:nth-child(5)') as Element).color,
    badgeBackground: getComputedStyle(element.querySelector('td:nth-child(8) span') as Element).backgroundColor,
    badgeWhiteSpace: getComputedStyle(element.querySelector('td:nth-child(8) span') as Element).whiteSpace,
  }));

  expect(colors.background).toMatch(/\/ 0\.7\)?$/);
  expect(colors.background).not.toBe('rgb(28, 34, 41)');
  expect(colors.grade).toBe('rgb(203, 212, 219)');
  expect(colors.total).toBe('rgb(241, 245, 249)');
  expect(colors.badgeBackground).not.toBe('rgb(255, 228, 230)');
  expect(colors.badgeWhiteSpace).toBe('nowrap');
});

test('Graphite dark mode preserves timetable subject colors', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/timetable');
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.themePalette = 'graphite';
  });

  const card = page.locator('.timetable-lesson-card').first();
  await expect(card).toBeVisible();

  const colors = await card.evaluate((element) => {
    const background = getComputedStyle(element).backgroundColor;
    const borderLeft = getComputedStyle(element).borderLeftColor;
    return { background, borderLeft };
  });

  expect(colors.background).not.toBe('rgb(36, 44, 52)');
  expect(colors.borderLeft).not.toBe('rgb(36, 44, 52)');
  expect(colors.background).not.toBe(colors.borderLeft);
});

test('Graphite dark mode keeps primary screens free of light surface leaks', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('edu_theme', 'dark');
    localStorage.setItem('edu_dark', 'true');
  });
  await loginAsAdmin(page);

  const routes = [
    '/', '/timetable', '/attendance', '/classes', '/students', '/teachers',
    '/subjects', '/tuition', '/payments', '/debts', '/payroll', '/reports',
    '/outlook', '/users', '/settings', '/updates', '/trash', '/audit-logs',
  ];

  for (const route of routes) {
    await page.goto(route);
    await page.waitForTimeout(250);
    await expect(page.locator('html')).toHaveClass(/dark/);

    const leaks = await page.evaluate(() => {
      const lightSurfaces = new Set([
        'rgb(255, 255, 255)',
        'rgb(248, 250, 252)',
        'rgb(241, 245, 249)',
      ]);
      return Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return rect.width >= 100 && rect.height >= 24 && style.display !== 'none' && style.visibility !== 'hidden';
        })
        .filter((element) => lightSurfaces.has(getComputedStyle(element).backgroundColor))
        .slice(0, 4)
        .map((element) => ({
          tag: element.tagName.toLowerCase(),
          className: element.className,
        }));
    });

    expect(leaks, `light surface leak on ${route}`).toEqual([]);
  }
});
