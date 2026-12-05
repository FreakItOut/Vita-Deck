'use strict';

const { test, expect, _electron: electron } = require('@playwright/test');

test.use({ viewport: { width: 1280, height: 900 } });

test('Visuelle Regression der Hauptansichten', async () => {
  const app = await electron.launch({ args: ['.', '--e2e'] });
  try {
    const page = await app.firstWindow();
    await page.clock.install({ time: new Date('2026-11-26T12:00:00') });
    await page.reload();
    await expect(page.locator('#preset-gallery .preset-tile').first()).toBeAttached({ timeout: 30000 });
    await page.waitForTimeout(400);

    await expect(page.locator('#view-dashboard')).toHaveScreenshot('dashboard.png', {
      maxDiffPixelRatio: 0.02,
      animations: 'disabled'
    });

    await page.locator('.nav-item[data-view="deck"]').click();
    await expect(page.locator('#view-deck')).toHaveClass(/is-active/);
    await page.waitForTimeout(300);
    await expect(page.locator('#view-deck')).toHaveScreenshot('deck.png', {
      maxDiffPixelRatio: 0.02,
      animations: 'disabled'
    });

    await page.locator('.nav-item[data-view="connection"]').click();
    await page.waitForTimeout(300);
    await expect(page.locator('#view-connection')).toHaveScreenshot('connection.png', {
      maxDiffPixelRatio: 0.02,
      animations: 'disabled'
    });
  } finally {
    await app.close();
  }
});
