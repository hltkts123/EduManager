import { test, expect } from '@playwright/test';

test.describe('EduManager Core E2E', () => {

  test('1. Login with correct credentials redirects to dashboard', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    await expect(page.locator('text=Quản trị viên')).toBeVisible();
  });

  test('2. Login with wrong password shows error', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'wrongpass');
    await page.click('button[type="submit"]');
    await expect(page.locator('text=Tên đăng nhập hoặc mật khẩu không đúng')).toBeVisible();
  });

  test('3. Admin can create a student', async ({ page }) => {
    // Login
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Navigate to students
    await page.click('text=Học sinh');
    await expect(page).toHaveURL('/students');

    // Open the student creation form from the compact entity toolbar.
    await page.getByRole('button', { name: 'Mới', exact: true }).click();
    
    // The dialog should be open, fill the form based on actual placeholders
    await page.fill('input[placeholder="VD: Nguyễn Tùng Anh"]', 'E2E Test Student');
    await page.fill('input[placeholder="VD: 0387654321"]', '0999999999');
    
    // Save
    await page.click('button:has-text("Tạo học sinh"):visible');
    
    // Verify the durable result instead of a short-lived toast. The toast is
    // useful feedback, but it may disappear while a slow test database is
    // still rendering the refreshed student list.
    await expect(page.locator('text=E2E Test Student').first()).toBeVisible({ timeout: 10_000 });
  });

  test('4. Teacher cannot see Trash nav item', async ({ page }) => {
    // Login as teacher
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Sidebar should NOT have "Thùng rác"
    await expect(page.locator('aside').locator('text=Thùng rác')).toHaveCount(0);
  });

  test('5. Accountant can see Tuition nav item', async ({ page }) => {
    // Login as accountant
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'accountant_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Sidebar should have "Học phí"
    await expect(page.locator('aside').locator('text=Học phí')).toBeVisible();
    
    // Sidebar should NOT have "Thùng rác"
    await expect(page.locator('aside').locator('text=Thùng rác')).toHaveCount(0);
  });

  test('6. Direct navigation to forbidden route (Trash) redirects or shows forbidden', async ({ page }) => {
    // Login as teacher
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Direct navigate to /trash
    await page.goto('/trash');
    
    // Wait for network idle or load
    await expect(page.locator('text=Bạn không có quyền truy cập vào trang này.')).toBeVisible();
  });

  test('7. Real API 403 triggers toast without crash (backend RBAC)', async ({ page }) => {
    // Login as teacher
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Evaluate a real fetch through dynamically importing the frontend client module in Vite
    await page.evaluate(async () => {
      try {
        const { api } = await import('/src/api/client.ts');
        await api.trash.list();
      } catch {
        // client.ts will catch it and trigger the toast
      }
    });
    
    // Wait for the toast to appear.
    await expect(page.locator('text=Bạn không có quyền thực hiện thao tác này.')).toBeVisible();
    
    // User is still authenticated (not redirected to login)
    await expect(page).toHaveURL('/');
  });

  test('8. Import: reject file > 10 MB', async ({ page }) => {
    // Login as admin
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Go to Students page
    await page.click('text=Học sinh');
    
    // Import is available inside the toolbar settings menu.
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    
    // Upload a dummy 11MB file directly from memory buffer (no temp disk file)
    await page.setInputFiles('input[type="file"]', {
      name: 'large_file.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.alloc(11 * 1024 * 1024, 'a'),
    });

    await expect(page.locator('text=File vượt quá dung lượng tối đa 10 MB.')).toBeVisible();
  });

  test('9. Staff login succeeds, academic area accessible, privileged nav denied', async ({ page }) => {
    // Login as staff
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'staff_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Academic area (Students) is accessible
    await page.click('text=Học sinh');
    await expect(page).toHaveURL('/students');
    
    // Privileged nav (Tuition, Trash, Outlook) denied (not visible in sidebar)
    await expect(page.locator('aside').locator('text=Học phí')).toHaveCount(0);
    await expect(page.locator('aside').locator('text=Thùng rác')).toHaveCount(0);
    await expect(page.locator('aside').locator('text=Outlook')).toHaveCount(0);
  });

  test('10. Payroll access and rendering', async ({ page }) => {
    // Verify unauthorized role (teacher) cannot access payroll
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    await expect(page.locator('aside').locator('text=Bảng lương')).toHaveCount(0);

    // Logout using explicit aria-label/title button in sidebar
    await page.locator('aside').getByRole('button', { name: 'Đăng xuất' }).click();

    // Login as accountant
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'accountant_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    
    // Can access payroll
    await page.click('text=Bảng lương');
    await expect(page).toHaveURL('/payroll');
    await expect(page.locator('h1', { hasText: 'Bảng lương giáo viên' })).toBeVisible();
    await expect(page.locator('text=Tổng buổi dạy')).toBeVisible();
  });

  test('11. Payments receipt printing flow', async ({ page }) => {
    // Login as admin
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    await page.goto('/payments');
    await expect(page.locator('h1', { hasText: 'Lịch sử Thu phí & Thanh toán' })).toBeVisible();

    // Wait for the table to load at least one payment row.
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow).toBeVisible();

    // Extract student name and amount from the table row
    // Assuming student name is in the second column and amount is in the third (or we can just get text)
    const rowText = await firstRow.textContent();
    expect(rowText).toBeTruthy();

    const printButton = firstRow.locator('button[title="In biên lai"]');
    
    // Click to open receipt modal
    await printButton.click();

    // Verify modal appears
    await expect(page.locator('text=Xem trước biên lai')).toBeVisible();
    await expect(page.locator('text=Biên lai thu học phí')).toBeVisible();

    // The modal should contain the student name and amount from the row
    // Wait for the modal content to fully render
    const modalContent = page.locator('.fixed.inset-0 .bg-white');
    await expect(modalContent).toBeVisible();

    // We don't have exact column IDs, but we can verify the modal contains some of the same words/numbers
    // Let's check for specific elements in ReceiptModal
    await expect(modalContent.locator('text=Học sinh:')).toBeVisible();
    await expect(modalContent.locator('text=Số tiền thu:')).toBeVisible();

    // Stub window.print to verify it gets called
    await page.evaluate(() => {
      (window as any).printCalled = false;
      window.print = () => { (window as any).printCalled = true; };
    });

    // Verify print button in modal works
    await page.locator('.fixed button:has-text("In biên lai")').click();

    // Check if window.print was called
    const printCalled = await page.evaluate(() => (window as any).printCalled);
    expect(printCalled).toBe(true);

    // Close modal
    await page.click('button:has-text("Đóng")');
    await expect(page.locator('text=Xem trước biên lai')).toHaveCount(0);
  });

  test('12. Mobile-optimized attendance entry (390x844)', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });

    // Login as teacher (teacher has VIEW_ACADEMIC permission)
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'teacher_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // Navigate to attendance
    await page.goto('/attendance');
    await expect(page.locator('h1', { hasText: 'Điểm danh' })).toBeVisible();

    // The first lesson can be cancelled in the current seed data. Select the
    // first active lesson before checking the student attendance cards. The
    // seed data is generated for the current week, so the browser's local
    // date may point at a day without lessons (for example around midnight or
    // when the test runner and browser use different timezones). Select a
    // populated day in that case.
    const lessonList = page.locator('[aria-label^="Danh sách"][aria-label*="buổi học"]');
    if (await lessonList.getByRole('button').count() === 0) {
      const populatedDay = page.locator('button[title*="ca"]:not([title*="0 ca"])').first();
      await expect(populatedDay).toBeVisible();
      await populatedDay.click();
    }
    const activeLesson = lessonList.getByRole('button').filter({ hasNotText: 'Đã hủy' }).first();
    await expect(activeLesson).toBeVisible();
    await activeLesson.click();

    // Verify no horizontal overflow on mobile viewport
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);

    // Verify mobile card view is displayed (and desktop table is hidden)
    const mobileList = page.locator('.attendance-mobile-list');
    await expect(mobileList).toBeVisible();

    const desktopTable = page.locator('table');
    await expect(desktopTable).toBeHidden();

    // Wait for at least one student card to be visible
    const firstCard = mobileList.locator('[data-testid^="attendance-card-"]').first();
    await expect(firstCard).toBeVisible();

    // Check student name is visible inside card
    await expect(firstCard.locator('h4')).toBeVisible();

    // Mark student as "Vắng" (absent) using the touch control button
    const absentButton = firstCard.locator('button', { hasText: 'Vắng' });
    await expect(absentButton).toBeVisible();
    const attendanceSave = page.waitForResponse((response) => (
      response.url().endsWith('/attendance/bulk')
      && response.request().method() === 'POST'
      && response.ok()
    ));
    await absentButton.click();
    await attendanceSave;

    // Verify the status badge indicator on card updates to 'Vắng'
    await expect(firstCard.locator('span', { hasText: 'Vắng' }).first()).toBeVisible();

    // Verify mobile sticky save bar is visible
    // Attendance is saved automatically after a status change.
    await expect.poll(async () => page.locator('[data-testid^="attendance-card-"]').first().locator('span', { hasText: 'Vắng' }).count()).toBeGreaterThan(0);

    // Responsive check on tablet (768x1024)
    await page.setViewportSize({ width: 768, height: 1024 });
    const hasTabletOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(hasTabletOverflow).toBe(false);

    // Responsive check on desktop (1280x800)
    await page.setViewportSize({ width: 1280, height: 800 });
    const hasDesktopOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(hasDesktopOverflow).toBe(false);

    // On desktop, table view is visible and mobile cards are hidden
    await expect(page.locator('table')).toBeVisible();
    await expect(page.locator('.attendance-mobile-list')).toBeHidden();
  });

  test('13. Student progress report generation and print preview', async ({ page }) => {
    // 1. Login as admin
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'admin');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'admin123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // 2. Navigate to Reports page
    await page.goto('/reports');
    await expect(page.locator('h1', { hasText: 'Báo cáo & Thống kê' })).toBeVisible();

    // 3. Switch to "Báo cáo tiến độ học sinh" tab
    const studentReportTab = page.locator('button', { hasText: 'Báo cáo tiến độ học sinh' });
    await expect(studentReportTab).toBeVisible();
    await studentReportTab.click();

    // 4. Verify student select dropdown is loaded
    const studentSelect = page.locator('[data-testid="student-select"]');
    await expect(studentSelect).toBeVisible();

    // Wait until students options are loaded (more than 1 option)
    await expect(studentSelect.locator('option')).not.toHaveCount(1, { timeout: 10000 });

    // Select the first student
    const firstStudentVal = await studentSelect.locator('option').nth(1).getAttribute('value');
    expect(firstStudentVal).toBeTruthy();
    await studentSelect.selectOption(firstStudentVal!);

    // Set date range: relative 30 days ago to today
    const relativeStartDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const startDateInput = page.locator('[data-testid="report-start-date"]');
    await startDateInput.fill(relativeStartDate);

    // 5. Click "Xem báo cáo"
    const generateBtn = page.locator('[data-testid="generate-report-btn"]');
    await expect(generateBtn).toBeEnabled();
    await generateBtn.click();

    // Verify report rendered
    const printArea = page.locator('[data-testid="student-report-print-area"]');
    await expect(printArea).toBeVisible();
    await expect(printArea.locator('text=BÁO CÁO TIẾN ĐỘ & HOẠT ĐỘNG HỌC TẬP')).toBeVisible();

    // Check student name and factual summary metrics are displayed
    await expect(page.locator('[data-testid="report-student-name"]')).toBeVisible();
    await expect(page.locator('[data-testid="metric-total-sessions"]')).toBeVisible();
    await expect(page.locator('[data-testid="metric-attendance-rate"]')).toBeVisible();

    // 6. Test print trigger
    await page.evaluate(() => {
      (window as any).printCalled = false;
      window.print = () => {
        (window as any).printCalled = true;
      };
    });

    const printBtn = page.locator('[data-testid="print-report-btn"]');
    await expect(printBtn).toBeVisible();
    await printBtn.click();

    const printCalled = await page.evaluate(() => (window as any).printCalled);
    expect(printCalled).toBe(true);

    // 7. Verify accountant role can also generate student progress report
    await page.goto('/login');
    await page.fill('input[placeholder="Nhập tên đăng nhập"]', 'accountant_test');
    await page.fill('input[placeholder="Nhập mật khẩu"]', 'testpassword123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    await page.goto('/reports');
    await page.click('button:has-text("Báo cáo tiến độ học sinh")');
    const accountantSelect = page.locator('[data-testid="student-select"]');
    await expect(accountantSelect).toBeVisible();
    await expect(accountantSelect.locator('option')).not.toHaveCount(1, { timeout: 10000 });
    const accStudentVal = await accountantSelect.locator('option').nth(1).getAttribute('value');
    await accountantSelect.selectOption(accStudentVal!);
    await page.click('[data-testid="generate-report-btn"]');
    await expect(page.locator('[data-testid="student-report-print-area"]')).toBeVisible();
  });

});
