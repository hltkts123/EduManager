import { test, expect } from '@playwright/test';

test.describe('P8-25: Class Table Students Column & Data Normalization', () => {
  test.beforeEach(async ({ page }) => {
    // Automatically accept confirm dialogs
    page.on('dialog', (dialog) => dialog.accept());

    // Login with demo credentials
    await page.goto('/login');
    await page.fill('input[type="text"]', 'admin');
    await page.fill('input[type="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');
  });

  test('1. Class table removes Địa điểm / Link and adds Học sinh của lớp column', async ({ page }) => {
    await page.goto('/classes');
    await expect(page.locator('h1, h2, h3').filter({ hasText: /Lớp học/i }).first()).toBeVisible();

    const table = page.locator('table').first();
    await expect(table).toBeVisible();

    // Verify "Địa điểm / Link" header is completely gone
    const locationHeader = table.locator('th').filter({ hasText: /Địa điểm \/ Link/i });
    await expect(locationHeader).toHaveCount(0);

    // Verify "Học sinh của lớp" header exists
    const studentsHeader = table.locator('th').filter({ hasText: /Học sinh của lớp/i });
    await expect(studentsHeader).toBeVisible();
  });

  test('2. Space between Mã lớp and Tên lớp is compact without excessive gap', async ({ page }) => {
    await page.goto('/classes');
    const table = page.locator('table').first();
    await expect(table).toBeVisible();

    // Verify Mã lớp is a resizable, compact table column in the current layout.
    const codeHeader = table.locator('th').filter({ hasText: /^Mã lớp$/i });
    await expect(codeHeader).toBeVisible();
    const headerClass = await codeHeader.getAttribute('class');
    expect(headerClass).toContain('cursor-grab');
    expect(await codeHeader.getAttribute('style')).toMatch(/width:/);

    // Verify the cell keeps compact horizontal padding and the muted code style.
    const firstCodeCell = table.locator('tbody tr td').nth(1);
    const cellClass = await firstCodeCell.getAttribute('class');
    expect(cellClass).toContain('pl-1.5');
    expect(cellClass).toContain('pr-2.5');
    expect(cellClass).toContain('text-slate-500');
  });

  test('3. Student column displays correct student count and details', async ({ page }) => {
    await page.goto('/classes');
    const table = page.locator('table').first();
    await expect(table).toBeVisible();

    // Check that rows have student count info (either 'X học sinh' or '0 học sinh')
    const studentCells = table.locator('tbody tr td:nth-child(7)');
    const count = await studentCells.count();
    expect(count).toBeGreaterThan(0);

    const firstStudentText = await studentCells.first().innerText();
    expect(firstStudentText).toMatch(/\d+\s+học sinh/i);
  });

  test('4. Active classes display Online mode and no location in table', async ({ page }) => {
    await page.goto('/classes');
    const table = page.locator('table').first();
    await expect(table).toBeVisible();

    // Mode is the 5th column
    const modeCells = table.locator('tbody tr td:nth-child(5)');
    const count = await modeCells.count();
    expect(count).toBeGreaterThan(0);

    // Check all visible active classes have mode Online
    for (let i = 0; i < Math.min(count, 5); i++) {
      const modeText = await modeCells.nth(i).innerText();
      expect(modeText.trim()).toBe('Online');
    }

    // Verify no location icon or link displayed in table
    const tableText = await table.innerText();
    expect(tableText).not.toContain('Link Teams/Meet');
  });

  test('5. Responsive layout on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/classes');

    const tableWrapper = page.locator('div.overflow-x-auto').first();
    await expect(tableWrapper).toBeVisible();

    // Table should have overflow-x-auto to allow scrolling on small devices
    const wrapperClass = await tableWrapper.getAttribute('class');
    expect(wrapperClass).toContain('overflow-x-auto');

    // Header and table rows still render properly
    const table = tableWrapper.locator('table');
    await expect(table).toBeVisible();
    await expect(table.locator('th').filter({ hasText: /Học sinh của lớp/i })).toBeVisible();
  });
});
