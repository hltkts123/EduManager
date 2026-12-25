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

  console.log('3. Navigating to Tuition page...');
  await page.goto('http://localhost:5173/tuition', { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(2000);

  const shotsDir = path.resolve(__dirname, '../shots');
  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  // 1. Chụp ảnh toàn cảnh trang Học phí
  const toanCanhPath = path.join(shotsDir, 'toan-canh-hoc-phi.png');
  await page.screenshot({ path: toanCanhPath, fullPage: false });
  console.log(`Saved screenshot: ${toanCanhPath}`);

  // 2. Mở modal Tạo học phí hàng loạt (BulkInvoiceModal) có tùy chọn Chốt ngày 20
  const bulkBtn = page.locator('button:has-text("Tạo học phí hàng loạt")').first();
  if (await bulkBtn.isVisible()) {
    console.log('4. Opening Bulk Invoice Modal...');
    await bulkBtn.click();
    await page.waitForTimeout(1000);

    const modalPath = path.join(shotsDir, 'modal-chot-ngay-20.png');
    await page.screenshot({ path: modalPath, fullPage: false });
    console.log(`Saved screenshot: ${modalPath}`);
  } else {
    console.log('Bulk button not visible');
  }

  await browser.close();
  console.log('Done visual inspection capture.');
})();
