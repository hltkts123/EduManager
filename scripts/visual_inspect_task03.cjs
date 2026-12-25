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

  console.log('3. Navigating to Reports page...');
  await page.goto('http://localhost:5173/reports', { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(2000);

  const shotsDir = path.resolve(__dirname, '../shots');
  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  // 1. Chuyển sang tab Báo cáo theo tuần
  const weeklyTabBtn = page.locator('button:has-text("Báo cáo theo tuần")').first();
  if (await weeklyTabBtn.isVisible()) {
    console.log('4. Clicking "Báo cáo theo tuần" tab...');
    await weeklyTabBtn.click();
    await page.waitForTimeout(1500);

    const toanCanhPath = path.join(shotsDir, 'toan-canh-bao-cao-tuan.png');
    await page.screenshot({ path: toanCanhPath, fullPage: false });
    console.log(`Saved screenshot: ${toanCanhPath}`);

    // 2. Chuyển sang phân hệ "Từng học sinh & Phiếu Zalo"
    const studentSubModeBtn = page.locator('button:has-text("Từng học sinh & Phiếu Zalo")').first();
    if (await studentSubModeBtn.isVisible()) {
      console.log('5. Switching to "Từng học sinh & Phiếu Zalo" mode...');
      await studentSubModeBtn.click();
      await page.waitForTimeout(1000);

      // Chọn học sinh đầu tiên trong dropdown hoặc danh sách
      const studentSelect = page.locator('select').first();
      if (await studentSelect.isVisible()) {
        const options = await studentSelect.locator('option').all();
        if (options.length > 1) {
          const val = await options[1].getAttribute('value');
          if (val) {
            await studentSelect.selectOption(val);
            await page.waitForTimeout(1000);
          }
        }
      }

      // Tìm và click nút "Sao chép phiếu gửi Zalo" hoặc nút Preview Zalo
      const zaloBtn = page.locator('button:has-text("Zalo"), button:has-text("Sao chép phiếu")').first();
      if (await zaloBtn.isVisible()) {
        console.log('6. Clicking Zalo copy/preview button...');
        await zaloBtn.click();
        await page.waitForTimeout(800);
      }

      const zaloPath = path.join(shotsDir, 'bao-cao-hoc-sinh-phieu-zalo.png');
      await page.screenshot({ path: zaloPath, fullPage: false });
      console.log(`Saved screenshot: ${zaloPath}`);
    }
  } else {
    console.log('Weekly report tab not found!');
  }

  await browser.close();
  console.log('Done visual inspection capture for TASK-03.');
})();
