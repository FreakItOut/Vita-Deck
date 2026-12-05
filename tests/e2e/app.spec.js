'use strict';

const { test, expect, _electron: electron } = require('@playwright/test');

test('Vita Deck startet, zeigt Deck, Vorlagen-Galerie und Icon-Bibliothek', async () => {
  const app = await electron.launch({ args: ['.', '--e2e'] });
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle(/Vita Deck/);

    await expect(page.locator('.nav-item[data-view="deck"]')).toBeVisible();
    await expect(page.locator('#preset-gallery .preset-tile').first()).toBeAttached({ timeout: 30000 });
    await page.locator('.nav-item[data-view="deck"]').click();
    await expect(page.locator('#view-deck')).toHaveClass(/is-active/);
    await expect(page.locator('#preset-gallery .preset-tile').first()).toBeVisible();

    const tiles = page.locator('#preset-gallery .preset-tile');
    expect(await tiles.count()).toBeGreaterThanOrEqual(3);

    await page.locator('.nav-item[data-view="connection"]').click();
    await expect(page.locator('#view-connection')).toHaveClass(/is-active/);
    await expect(page.locator('#custom-icon-list')).toBeVisible();
    await expect(page.locator('#btn-icon-refresh')).toBeVisible();

    await page.locator('.nav-item[data-view="dashboard"]').click();
    await expect(page.locator('#view-dashboard')).toHaveClass(/is-active/);
  } finally {
    await app.close();
  }
});
