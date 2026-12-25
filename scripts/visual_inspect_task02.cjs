const { chromium } = require('../frontend/node_modules/@playwright/test');
const path = require('path');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }
  });
  const page = await context.newPage();

  console.log('1. Navigating to login...');
  await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle', timeout: 15000 });
  await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
  await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
  await page.click('button[type="submit"]');

  console.log('2. Waiting for navigation to dashboard...');
  await page.waitForURL('http://localhost:5173/', { timeout: 15000 });

  console.log('3. Navigating to Timetable page...');
  await page.goto('http://localhost:5173/timetable', { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(2000);

  const shotsDir = path.resolve(__dirname, '../shots');
  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  // 1. Chụp ảnh toàn cảnh Thời khóa biểu
  const toanCanhPath = path.join(shotsDir, 'toan-canh-thoi-khoa-bieu.png');
  await page.screenshot({ path: toanCanhPath, fullPage: false });
  console.log(`Saved screenshot: ${toanCanhPath}`);

  // 2. Mở panel Bộ lọc để hiển thị dropdown Học sinh
  const filterBtn = page.locator('button[title*="Bộ lọc"], button[aria-label*="Bộ lọc"]').first();
  if (await filterBtn.isVisible()) {
    console.log('4. Clicking Filter button with badge...');
    await filterBtn.click();
    await page.waitForTimeout(800);
  } else {
    const settingsBtn = page.locator('button:has-text("Cài đặt")').first();
    if (await settingsBtn.isVisible()) {
      await settingsBtn.click();
      await page.waitForTimeout(500);
      const filterMenu = page.locator('button:has-text("Bộ lọc")').first();
      if (await filterMenu.isVisible()) await filterMenu.click();
      await page.waitForTimeout(800);
    }
  }

  const dropdownPath = path.join(shotsDir, 'dropdown-loc-hoc-sinh.png');
  await page.screenshot({ path: dropdownPath, fullPage: false });
  console.log(`Saved screenshot: ${dropdownPath}`);

  // 3. Mở rộng phần HỌC SINH trong panel bộ lọc bằng title chính xác
  const hsTrigger = page.locator('button[title*="Học sinh"]').first();
  if (await hsTrigger.isVisible()) {
    console.log('5. Expanding HỌC SINH accordion...');
    await hsTrigger.click();
    await page.waitForTimeout(600);

    // Tìm ô nhập tìm kiếm học sinh
    const searchInput = page.locator('input[placeholder*="học sinh"]').first();
    if (await searchInput.isVisible()) {
      console.log('6. Typing test search query in student filter...');
      await searchInput.fill('Anh');
      await page.waitForTimeout(500);
    }

    const detailPath = path.join(shotsDir, 'chi-tiet-loc-hoc-sinh.png');
    await page.screenshot({ path: detailPath, fullPage: false });
    console.log(`Saved screenshot: ${detailPath}`);
  } else {
    console.log('button[title*="Học sinh"] not found');
  }

  await browser.close();
  console.log('Done visual inspection capture for TASK-02.');
})();
