import { expect, test } from '@playwright/test';

test('Cập nhật: so sánh đúng bản ổn định và bản phát hành thử', async ({ page }) => {
  await page.goto('/login');

  const comparisons = await page.evaluate(async () => {
    const { isNewerVersion } = await import('/src/services/updateService.ts');
    return {
      stableAfterPrerelease: isNewerVersion('2.0.0', '2.0.0-beta.1'),
      prereleaseBeforeStable: isNewerVersion('2.0.0-beta.2', '2.0.0'),
      newerPatch: isNewerVersion('2.0.1', '2.0.0'),
      olderMajor: isNewerVersion('1.9.9', '2.0.0'),
    };
  });

  expect(comparisons).toEqual({
    stableAfterPrerelease: true,
    prereleaseBeforeStable: false,
    newerPatch: true,
    olderMajor: false,
  });
});
