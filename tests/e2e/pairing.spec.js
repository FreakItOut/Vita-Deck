'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const { test, expect, _electron: electron } = require('@playwright/test');

function requestJson(port, path, options = {}) {
  return new Promise((resolve, reject) => {
    const body = options.body == null ? null : JSON.stringify(options.body);
    const request = http.request({
      host: '127.0.0.1',
      port,
      path,
      method: options.method || 'GET',
      headers: {
        'X-Vita-Deck': '1',
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
        ...(options.headers || {})
      },
      timeout: 10000
    }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { text += chunk; });
      response.on('end', () => {
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (error) { json = null; }
        resolve({ status: response.statusCode, json, text });
      });
    });
    request.on('timeout', () => request.destroy(new Error('Zeitüberschreitung')));
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

test('Pairing über die UI bestätigen und Geräterechte ändern', async () => {
  const app = await electron.launch({ args: ['.', '--e2e'] });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#hero-pin')).not.toHaveText('-', { timeout: 30000 });
    const pin = (await page.locator('#hero-pin').innerText()).trim();
    const url = (await page.locator('#hero-url').innerText()).trim();
    const match = url.match(/:(\d+)\s*$/);
    const port = match ? Number(match[1]) : 7374;

    const oneCode = (await page.locator('#pair-one-code').textContent()).trim();
    const code = oneCode && oneCode !== 'PIN' && oneCode !== '—' ? oneCode : pin;
    expect(code).toBeTruthy();

    const challenge = await requestJson(port, '/api/pair/challenge');
    expect(challenge.status).toBe(200);
    const nonce = challenge.json.nonce;
    const proof = crypto.createHmac('sha256', code).update(nonce).digest('hex');

    const pairing = requestJson(port, '/api/pair', {
      method: 'POST',
      body: {
        nonce,
        proof,
        name: 'Playwright Vita',
        consoleId: 'a'.repeat(32)
      }
    });

    await expect(page.locator('#modal-backdrop')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#modal-message')).toContainText('Playwright Vita');
    await page.locator('#modal-confirm').click();
    const paired = await pairing;
    expect(paired.status).toBe(200);
    expect(paired.json.deviceToken).toMatch(/^[0-9a-f]{64}$/);
    expect(paired.json.consoleBound).toBe(true);

    await page.locator('.nav-item[data-view="connection"]').click();
    const row = page.locator('#paired-list .paired-row', { hasText: 'Playwright Vita' });
    await expect(row).toBeVisible({ timeout: 15000 });
    await expect(row).toContainText('Playwright Vita');

    const rights = row.locator('.device-rights input[type="checkbox"]').first();
    const before = await rights.isChecked();
    await rights.click();
    await expect(rights).toHaveJSProperty('checked', !before);
    await expect(row.locator('.device-rights input[type="checkbox"]').first()).toHaveJSProperty('checked', !before);
  } finally {
    await app.close();
  }
});
