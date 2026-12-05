'use strict';

const { test, expect, _electron: electron } = require('@playwright/test');
const axeSource = require('axe-core').source;

test('Automatisierte Barrierefreiheit der Hauptansichten', async () => {
  test.setTimeout(120000);
  const app = await electron.launch({ args: ['.', '--e2e'] });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#preset-gallery .preset-tile').first()).toBeAttached({ timeout: 30000 });
    await page.evaluate(axeSource);
    for (const view of ['dashboard', 'deck', 'connection']) {
      await page.locator(`.nav-item[data-view="${view}"]`).click();
      await page.waitForTimeout(300);
      const results = await page.evaluate(async () => {
        return await window.axe.run(document, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } });
      });
      const serious = results.violations.filter((entry) => entry.impact === 'serious' || entry.impact === 'critical');
      expect(serious, `${view}: ${serious.map((entry) => `${entry.id} (${entry.nodes.length}) ${entry.nodes.map((node) => node.target.join(' ')).join(', ')}`).join('; ')}`).toEqual([]);
    }
  } finally {
    await app.close();
  }
});
