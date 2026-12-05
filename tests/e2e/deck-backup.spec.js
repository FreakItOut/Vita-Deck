'use strict';

// End-to-End-Test der Deck-Sicherungen über die echte Electron-App und die
// Preload-IPC. Jeder Test startet ein eigenes, isoliertes --e2e-Profil.

const fs = require('node:fs');
const path = require('node:path');
const { test, expect, _electron: electron } = require('@playwright/test');

async function launch() {
  const app = await electron.launch({ args: ['.', '--e2e'] });
  const page = await app.firstWindow();
  await page.waitForFunction(() => Boolean(window.vitaDeck && window.vitaDeck.patchConfig), null, { timeout: 30000 });
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  return { app, page, userData };
}

async function currentConfig(page) {
  const result = await page.evaluate(() => window.vitaDeck.patchConfig({}));
  expect(result.ok).toBe(true);
  return result.config;
}

async function backupDeck(page, deck) {
  const created = await page.evaluate((payload) => window.vitaDeck.backupDeck(payload), deck);
  expect(created.ok).toBe(true);
  expect(created.name).toMatch(/^deck-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/);
  return created;
}

test('Verschlüsselte Deck-Sicherung: anlegen, lesen und wiederherstellen', async () => {
  test.setTimeout(120000);
  const { app, page, userData } = await launch();
  try {
    const baseline = (await currentConfig(page)).deck;
    expect(Array.isArray(baseline.pages)).toBe(true);
    expect(baseline.pages.length).toBeGreaterThan(0);

    const created = await backupDeck(page, baseline);
    const backupDir = path.join(userData, 'deck-backups');
    expect(path.resolve(created.file)).toBe(path.resolve(path.join(backupDir, created.name)));
    expect(fs.existsSync(created.file)).toBe(true);

    const raw = fs.readFileSync(created.file, 'utf8');
    expect(raw).not.toContain('"pages"');
    expect(raw).not.toContain(baseline.title);
    const envelope = JSON.parse(raw);
    expect(envelope.format).toBe('vitadeck-config-aes');
    expect(envelope.kdf).toBe('safeStorage');
    expect(typeof envelope.data).toBe('string');

    const listed = await page.evaluate(() => window.vitaDeck.listBackups());
    expect(listed.ok).toBe(true);
    const entry = listed.deck.find((item) => item.name === created.name);
    expect(entry, 'Backup muss in der Liste auftauchen').toBeTruthy();
    expect(entry.encrypted).toBe(true);

    const read = await page.evaluate(
      ({ name }) => window.vitaDeck.readBackup({ kind: 'deck', name }),
      { name: created.name }
    );
    expect(read.ok).toBe(true);
    expect(read.encrypted).toBe(true);
    expect(read.data).toEqual(baseline);

    const changed = JSON.parse(JSON.stringify(baseline));
    changed.title = 'E2E geändertes Deck';
    changed.pages[0].name = 'E2E geänderte Seite';
    const patched = await page.evaluate((deck) => window.vitaDeck.patchConfig({ deck }), changed);
    expect(patched.ok).toBe(true);
    expect(patched.config.deck.title).toBe('E2E geändertes Deck');

    const restored = await page.evaluate((name) => window.vitaDeck.restoreDeckBackup(name), created.name);
    expect(restored.ok).toBe(true);
    expect(restored.encrypted).toBe(true);
    expect(restored.file).toBe(created.name);
    expect(restored.deck).toEqual(baseline);

    // Die Oberfläche schreibt das zurückgegebene Deck zurück; das prüfen wir
    // über dieselbe IPC wie der Editor.
    const applied = await page.evaluate((deck) => window.vitaDeck.patchConfig({ deck }), restored.deck);
    expect(applied.ok).toBe(true);
    const after = await currentConfig(page);
    expect(after.deck).toEqual(baseline);
    expect(after.deck.title).toBe(baseline.title);
  } finally {
    await app.close();
  }
});

test('Manipulierte, kaputte und fremde Sicherungen werden abgelehnt', async () => {
  test.setTimeout(120000);
  const { app, page, userData } = await launch();
  try {
    const baseline = (await currentConfig(page)).deck;
    const created = await backupDeck(page, baseline);

    // Ein Byte im Ciphertext kippen: GCM muss die Datei ablehnen.
    const envelope = JSON.parse(fs.readFileSync(created.file, 'utf8'));
    const ciphertext = Buffer.from(envelope.data, 'base64');
    ciphertext[0] ^= 0xff;
    envelope.data = ciphertext.toString('base64');
    fs.writeFileSync(created.file, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');

    const tamperedRead = await page.evaluate(
      ({ name }) => window.vitaDeck.readBackup({ kind: 'deck', name }),
      { name: created.name }
    );
    expect(tamperedRead.ok).toBe(false);
    expect(tamperedRead.encrypted).toBe(true);
    expect(tamperedRead.error).toMatch(/nicht entschlüsselt/);
    expect(tamperedRead.error).not.toContain(baseline.title);
    expect(tamperedRead.error).not.toContain('pages');

    const tamperedRestore = await page.evaluate((name) => window.vitaDeck.restoreDeckBackup(name), created.name);
    expect(tamperedRestore.ok).toBe(false);
    expect(tamperedRestore.error).toMatch(/Sicherung ist ungültig/);
    expect(tamperedRestore.error).not.toContain(baseline.title);

    // App und Backup-Liste funktionieren nach dem Fehler weiter.
    const stillAlive = await page.evaluate(() => window.vitaDeck.listBackups());
    expect(stillAlive.ok).toBe(true);
    expect(stillAlive.deck.some((item) => item.name === created.name)).toBe(true);

    // Müll statt JSON.
    fs.writeFileSync(created.file, 'kein json\n', 'utf8');
    const garbageRead = await page.evaluate(
      ({ name }) => window.vitaDeck.readBackup({ kind: 'deck', name }),
      { name: created.name }
    );
    expect(garbageRead.ok).toBe(false);
    expect(garbageRead.error).toMatch(/kein gültiges JSON/);
    const garbageRestore = await page.evaluate((name) => window.vitaDeck.restoreDeckBackup(name), created.name);
    expect(garbageRestore.ok).toBe(false);
    expect(garbageRestore.error).toMatch(/Sicherung ist ungültig/);

    // Pfad-Traversal und absolute Pfade dürfen nie eine Datei außerhalb des
    // Backup-Ordners öffnen.
    for (const candidate of ['../../config.json', '..\\x.json', 'unterordner/x.json', path.join(userData, 'config.json')]) {
      const result = await page.evaluate((name) => window.vitaDeck.restoreDeckBackup(name), candidate);
      expect(result.ok, `Traversal-Versuch ${candidate} muss scheitern`).toBe(false);
    }

    const after = await currentConfig(page);
    expect(after.deck).toEqual(baseline);
  } finally {
    await app.close();
  }
});

test('Klartext-Sicherung, Wiederherstellung und Retention über die IPC', async () => {
  test.setTimeout(120000);
  const { app, page } = await launch();
  try {
    const plainConfig = await page.evaluate(() => window.vitaDeck.patchConfig({ ui: { backupEncrypt: false } }));
    expect(plainConfig.ok).toBe(true);
    expect(plainConfig.config.ui.backupEncrypt).toBe(false);
    const baseline = plainConfig.config.deck;

    const plain = await backupDeck(page, baseline);
    const raw = fs.readFileSync(plain.file, 'utf8');
    const parsed = JSON.parse(raw);
    expect(parsed.format).toBeUndefined();
    expect(Array.isArray(parsed.pages)).toBe(true);
    expect(raw).toContain('"pages"');

    const read = await page.evaluate(
      ({ name }) => window.vitaDeck.readBackup({ kind: 'deck', name }),
      { name: plain.name }
    );
    expect(read.ok).toBe(true);
    expect(read.encrypted).toBe(false);
    expect(read.data).toEqual(baseline);

    const changed = JSON.parse(JSON.stringify(baseline));
    changed.title = 'E2E Klartext geändert';
    await page.evaluate((deck) => window.vitaDeck.patchConfig({ deck }), changed);
    const restored = await page.evaluate((name) => window.vitaDeck.restoreDeckBackup(name), plain.name);
    expect(restored.ok).toBe(true);
    expect(restored.encrypted).toBe(false);
    expect(restored.deck).toEqual(baseline);

    // Retention: drei neue Sicherungen bei backupCount 2.
    const pruned = await page.evaluate(() => window.vitaDeck.patchConfig({ ui: { backupCount: 2 } }));
    expect(pruned.ok).toBe(true);
    expect(pruned.config.ui.backupCount).toBe(2);
    for (let index = 0; index < 3; index += 1) {
      await backupDeck(page, baseline);
      await page.waitForTimeout(60);
    }
    const listed = await page.evaluate(() => window.vitaDeck.listBackups());
    expect(listed.ok).toBe(true);
    expect(listed.deck.length).toBeLessThanOrEqual(2);
    expect(listed.deck.length).toBeGreaterThan(0);
  } finally {
    await app.close();
  }
});
