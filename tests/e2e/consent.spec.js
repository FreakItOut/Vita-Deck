'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

const PLUGIN = `'use strict';
module.exports = {
  id: 'e2e-consent',
  name: 'E2E Consent',
  version: '1.0.0',
  description: 'Integrationstest für den Consent-Dialog',
  permissions: ['files', 'network'],
  actions: {
    demo: async function (ctx) { return { ok: true, message: 'demo' }; }
  }
};
`;

test('Plugin-Berechtigungen: blockiert, Teil-Zustimmung, Stale und Ablehnung', async () => {
  test.setTimeout(120000);
  const app = await electron.launch({ args: ['.', '--e2e'] });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('.nav-item[data-view="connection"]')).toBeVisible({ timeout: 30000 });

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
    const pluginDir = path.join(userData, 'plugins');
    fs.mkdirSync(pluginDir, { recursive: true });
    const pluginFile = path.join(pluginDir, 'e2e-consent.js');
    fs.writeFileSync(pluginFile, PLUGIN, 'utf8');

    await page.locator('.nav-item[data-view="connection"]').click();
    const allow = page.locator('#plugins-allow-unsigned');
    if (!(await allow.isChecked())) await allow.check({ force: true });
    await page.waitForTimeout(600);
    await page.locator('#btn-plugin-reload').click();

    const row = page.locator('.plugin-row', { hasText: 'E2E Consent' });
    await expect(row, 'Plugin muss nach dem Reload in der Liste erscheinen').toBeVisible({ timeout: 20000 });
    await expect(row, 'Vor der Zustimmung muss der Block sichtbar sein').toContainText(/Berechtigungen offen/i);
    await expect(row, 'Vor der Zustimmung müssen die Rechte als offen markiert sein').toContainText(/offen/i);

    await row.getByRole('button', { name: /Berechtigungen prüfen/i }).click();
    const dialog = page.locator('.plugin-consent-dialog');
    await expect(dialog, 'Consent-Dialog muss sich öffnen').toBeVisible({ timeout: 10000 });
    await expect(dialog, 'Dialog muss das Plugin nennen').toContainText(/E2E Consent/);
    await expect(dialog, 'Dialog muss das Netzwerkrecht erklären').toContainText(/Netzwerkzugriff/);
    await expect(dialog, 'Dialog muss das Dateirecht erklären').toContainText(/Plugin-Ordner/);

    const boxes = dialog.locator('input[type="checkbox"]');
    await expect(boxes, 'Es müssen zwei Rechte-Checkboxen angeboten werden').toHaveCount(2);
    const checked = await boxes.evaluateAll((nodes) => nodes.filter((node) => node.checked).map((node) => node.value || node.name || ''));
    expect(checked, 'Offene Rechte müssen vorausgewählt sein').toHaveLength(2);

    // Netzwerk abwählen -> Teil-Zustimmung (nur files erlaubt).
    const networkBox = dialog.locator('input[value="network"], input[name="network"]').first();
    if (await networkBox.count()) await networkBox.uncheck();
    else await boxes.nth(1).uncheck();
    await dialog.getByRole('button', { name: /^Erlauben/i }).click();
    await page.waitForTimeout(1200);

    const apiState = await page.evaluate(async () => {
      const list = await window.vitaDeck.plugins.list();
      const entry = (list.plugins || []).find((item) => item.id === 'e2e-consent');
      return entry ? {
        granted: entry.grantedPermissions,
        pending: entry.pendingPermissions,
        denied: entry.consentDenied,
        required: entry.consentRequired,
        loaded: entry.loaded
      } : null;
    });
    expect(apiState, 'API-Status des Plugins muss nach der Teil-Zustimmung vorliegen').not.toBeNull();
    expect(apiState.granted, 'API: nur files darf nach der Teil-Zustimmung erlaubt sein').toEqual(['files']);

    await expect(row, 'Nach der Teil-Zustimmung ist nichts mehr offen').not.toContainText(/Berechtigungen offen/i);
    await expect(
      row.locator('.plugin-perm.is-granted', { hasText: 'files' }),
      'files muss nach der Teil-Zustimmung als erlaubt markiert sein'
    ).toHaveCount(1);
    await expect(
      row.locator('.plugin-perm.is-denied', { hasText: 'network' }),
      'network muss nach der Teil-Zustimmung als abgelehnt markiert sein'
    ).toHaveCount(1);
    const decided = row.locator('.plugin-consent.is-decided');
    await expect(decided, 'Der Entscheidungsblock muss files und network nennen').toContainText(/files/);
    await expect(decided, 'Der Entscheidungsblock muss files und network nennen').toContainText(/network/);
    await expect(row, 'Das Plugin darf nach der Teil-Zustimmung nicht blockiert sein').not.toContainText(/Berechtigungen wurden noch nicht/i);

    // Rechte erweitern -> erneut fragen, nur das Neue/Abgelehnte ist offen.
    fs.writeFileSync(pluginFile, PLUGIN.replace("['files', 'network']", "['files', 'network', 'bridge']"), 'utf8');
    await page.locator('#btn-plugin-reload').click();
    await page.waitForTimeout(1500);
    await expect(row, 'Ein neues Recht muss erneut eine Bestätigung verlangen').toContainText(/(erneut bestätigen|Berechtigungen offen)/i);

    await row.getByRole('button', { name: /Berechtigungen prüfen/i }).click();
    await expect(dialog, 'Consent-Dialog muss erneut erscheinen').toBeVisible({ timeout: 10000 });
    const boxes2 = dialog.locator('input[type="checkbox"]');
    const state2 = await boxes2.evaluateAll((nodes) => nodes.map((node) => ({ value: node.value || node.name, checked: node.checked })));
    expect(state2.find((box) => box.value === 'files')?.checked, 'Bereits erlaubtes files muss vorangehakt bleiben').toBe(true);
    expect(state2.find((box) => box.value === 'bridge')?.checked, 'Das neue Recht bridge muss offen sein').toBe(false);
    expect(state2.find((box) => box.value === 'network')?.checked, 'Das abgelehnte network muss offen bleiben').toBe(false);

    // Ablehnen: entschieden, keine offenen Rechte.
    await dialog.getByRole('button', { name: /^Ablehnen/i }).click();
    await page.waitForTimeout(1500);
    await expect(row, 'Nach dem Ablehnen ist nichts mehr offen').not.toContainText(/Berechtigungen offen/i);
    await expect(
      row.locator('.plugin-perm.is-denied'),
      'Nach dem Ablehnen müssen alle drei Rechte als abgelehnt markiert sein'
    ).toHaveCount(3);
    const decidedAfterDeny = row.locator('.plugin-consent.is-decided');
    await expect(decidedAfterDeny, 'Nach dem Ablehnen muss "Erlaubt: keine" stehen').toContainText(/keine/i);

    // Persistenz im Store (vor dem Schließen lesen – das E2E-Profil wird beim Beenden gelöscht).
    const configPath = path.join(userData, 'config.json');
    expect(fs.existsSync(configPath), 'config.json des E2E-Profils muss existieren').toBe(true);
    const json = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const entry = (json.ui && json.ui.pluginConsent && json.ui.pluginConsent['e2e-consent']) || null;
    expect(entry, 'Der Consent-Record muss im Store persistiert sein').not.toBeNull();
    expect(Array.isArray(entry.permissions) && entry.permissions.length === 0, 'Der Store muss die Ablehnung als leere permissions speichern').toBe(true);
    expect(Array.isArray(entry.declared) && entry.declared.length === 3, 'Der Store muss declared mit drei Rechten speichern').toBe(true);
  } finally {
    await app.close();
  }
});
