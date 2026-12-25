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

  console.log('2. Waiting for dashboard navigation...');
  await page.waitForURL('http://localhost:5173/', { timeout: 15000 });

  console.log('3. Navigating to Tuition page...');
  await page.goto('http://localhost:5173/tuition', { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(2000);

  const shotsDir = path.resolve(__dirname, '../shots');
  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  // 1. Mở modal Báo thu phí của học sinh đầu tiên
  const noticeBtn = page.locator('button:has-text("Báo thu phí")').first();
  if (await noticeBtn.isVisible()) {
    console.log('4. Opening Tuition Notice Modal...');
    await noticeBtn.click();
    await page.waitForTimeout(1000);

    const noticePath = path.join(shotsDir, 'modal-thong-bao-hoc-phi.png');
    await page.screenshot({ path: noticePath, fullPage: false });
    console.log(`Saved screenshot: ${noticePath}`);

    // Chọn mẫu Thông báo học phí ngày 20 qua selector chính xác
    const templateSelect = page.locator('label:has-text("Mẫu tin nhắn") select');
    if (await templateSelect.isVisible()) {
      console.log('5. Selecting 20th Cutoff template...');
      const options = await templateSelect.locator('option').all();
      for (const opt of options) {
        const text = await opt.innerText();
        console.log(`Available template: ${text}`);
        if (text.includes('ngày 20') || text.includes('20')) {
          const val = await opt.getAttribute('value');
          if (val) {
            console.log(`Selecting template: ${text}`);
            await templateSelect.selectOption(val);
            await page.waitForTimeout(800);
            break;
          }
        }
      }
    }

    const templatePath = path.join(shotsDir, 'modal-thong-bao-ngay-20.png');
    await page.screenshot({ path: templatePath, fullPage: false });
    console.log(`Saved screenshot: ${templatePath}`);

    // Đóng modal
    const closeBtn = page.locator('button:has-text("Đóng")').first();
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  }

  await browser.close();
  console.log('Done visual inspection capture for TASK-04.');
})();
