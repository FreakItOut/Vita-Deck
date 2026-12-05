'use strict';

// Unit-Test für electron/deck-backup.js: Verschlüsselungs-Roundtrip,
// falscher/fehlender Schlüssel, Manipulation, Klartext-Fallback, Retention,
// Dateinamen und Pfad-Traversal. Kein Electron, keine echten Nutzerdaten.

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { encryptConfig } = require('../electron/secure-config');
const {
  encodeDeckBackup,
  decodeDeckBackup,
  backupFileName,
  isBackupFileName,
  resolveBackupFile,
  pruneBackups,
  readDeckBackupFile,
  KEY_FORMAT,
  PASSWORD_FORMAT
} = require('../electron/deck-backup');

let checks = 0;
function check(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  checks += 1;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-deck-backup-'));
const DAY_MS = 24 * 60 * 60 * 1000;
const key = crypto.randomBytes(32);
const otherKey = crypto.randomBytes(32);
const when = new Date('2026-11-27T12:34:56.789Z');
const expectedName = 'deck-2026-11-27T12-34-56-789Z.json';

const deck = {
  version: 2,
  title: 'Geheimes Deck 4711',
  refreshSeconds: 12,
  lowPower: false,
  autoPage: false,
  pages: [{
    id: 'page_1',
    name: 'Startseite',
    cols: 4,
    rows: 2,
    buttons: Array.from({ length: 8 }, (_, index) => ({
      id: `btn_${index + 1}`,
      label: `Taste ${index + 1}`,
      type: 'none'
    }))
  }]
};

function fileFor(name, dir = root) {
  return path.join(dir, name);
}

function writeFile(name, value) {
  const file = fileFor(name);
  fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return file;
}

try {
  check('backupFileName erzeugt deck-<ISO>.json', () => {
    assert.equal(backupFileName(when), expectedName);
    assert.equal(isBackupFileName(backupFileName(new Date('kaputt'))), true);
  });

  check('isBackupFileName akzeptiert nur deck-<ISO>.json', () => {
    assert.equal(isBackupFileName(expectedName), true);
    assert.equal(isBackupFileName('deck-2026-11-27.json'), false);
    assert.equal(isBackupFileName('config-2026-11-27T12-34-56-789Z.json'), false);
    assert.equal(isBackupFileName('../deck-2026-11-27T12-34-56-789Z.json'), false);
    assert.equal(isBackupFileName('deck-2026-11-27T12-34-56-789Z.txt'), false);
  });

  check('resolveBackupFile akzeptiert einen einfachen .json-Namen', () => {
    const resolved = resolveBackupFile(root, expectedName);
    assert.equal(path.resolve(resolved), path.resolve(fileFor(expectedName)));
  });

  check('resolveBackupFile lehnt Nicht-JSON ab', () => {
    assert.equal(resolveBackupFile(root, 'deck.txt'), '');
    assert.equal(resolveBackupFile(root, 'deck-2026-11-27T12-34-56-789Z.json.exe'), '');
  });

  check('resolveBackupFile blockiert Pfad-Traversal', () => {
    assert.equal(resolveBackupFile(root, '../../config.json'), '');
    assert.equal(resolveBackupFile(root, '..\\x.json'), '');
    assert.equal(resolveBackupFile(root, '../unterordner/x.json'), '');
    assert.equal(resolveBackupFile(root, 'C:\\Windows\\config.json'), '');
    assert.equal(resolveBackupFile(root, path.join(root, 'config.json')), '');
    assert.equal(resolveBackupFile(root, 'x\0.json'), '');
  });

  check('encodeDeckBackup verschlüsselt mit Schlüssel', () => {
    const envelope = encodeDeckBackup(deck, { key, encrypt: true });
    assert.equal(envelope.format, KEY_FORMAT);
    assert.equal(envelope.kdf, 'safeStorage');
    assert.equal(typeof envelope.data, 'string');
    assert.equal(JSON.stringify(envelope).includes('"pages"'), false);
    assert.equal(JSON.stringify(envelope).includes(deck.title), false);
  });

  const encryptedFile = writeFile(expectedName, encodeDeckBackup(deck, { key, encrypt: true }));

  check('verschlüsselte Datei enthält weder Seiten noch Titel im Klartext', () => {
    const text = fs.readFileSync(encryptedFile, 'utf8');
    assert.equal(text.includes('"pages"'), false);
    assert.equal(text.includes(deck.title), false);
    assert.equal(text.includes('Startseite'), false);
  });

  check('Roundtrip über die Datei liefert das Deck unverändert', () => {
    const result = readDeckBackupFile(encryptedFile, { key });
    assert.equal(result.ok, true);
    assert.equal(result.encrypted, true);
    assert.equal(result.error, '');
    assert.deepStrictEqual(result.data, deck);
  });

  check('fehlender Schlüssel wird klar abgelehnt', () => {
    const result = readDeckBackupFile(encryptedFile, {});
    assert.equal(result.ok, false);
    assert.equal(result.encrypted, true);
    assert.match(result.error, /Backup-Schlüssel fehlt/);
  });

  check('falscher Schlüssel wirft nicht und meldet den Fehler', () => {
    const result = readDeckBackupFile(encryptedFile, { key: otherKey });
    assert.equal(result.ok, false);
    assert.equal(result.encrypted, true);
    assert.match(result.error, /nicht entschlüsselt/);
  });

  check('manipulierter Ciphertext scheitert an GCM', () => {
    const name = 'deck-manipuliert.json';
    const envelope = JSON.parse(fs.readFileSync(encryptedFile, 'utf8'));
    const data = Buffer.from(envelope.data, 'base64');
    data[0] ^= 0xff;
    envelope.data = data.toString('base64');
    const file = writeFile(name, envelope);
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.equal(result.encrypted, true);
    assert.equal(result.data, null);
    assert.match(result.error, /nicht entschlüsselt/);
    assert.equal(result.error.includes(deck.title), false);
    assert.equal(result.error.includes('pages'), false);
  });

  check('backupEncrypt:false erzeugt eine Klartext-Sicherung', () => {
    const payload = encodeDeckBackup(deck, { key, encrypt: false });
    assert.equal(payload.format, undefined);
    assert.deepStrictEqual(payload, deck);
    const file = writeFile('deck-klartext.json', payload);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text.includes('"pages"'), true);
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, true);
    assert.equal(result.encrypted, false);
    assert.deepStrictEqual(result.data, deck);
  });

  check('ohne Schlüssel fällt encodeDeckBackup bewusst auf Klartext zurück', () => {
    const payload = encodeDeckBackup(deck, { key: null, encrypt: true });
    assert.equal(payload.format, undefined);
    assert.deepStrictEqual(payload, deck);
    const result = decodeDeckBackup(payload, {});
    assert.equal(result.ok, true);
    assert.equal(result.encrypted, false);
    assert.deepStrictEqual(result.data, deck);
  });

  check('Passwort-Snapshot wird mit eigener Meldung abgelehnt', () => {
    const envelope = encryptConfig(deck, 'geheim123');
    assert.equal(envelope.format, PASSWORD_FORMAT);
    const file = writeFile('deck-passwort.json', envelope);
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.equal(result.encrypted, true);
    assert.match(result.error, /passwortgeschützt/);
  });

  check('kaputtes JSON liefert eine saubere Fehlermeldung', () => {
    const file = writeFile('deck-kaputt.json', '{"format":');
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /kein gültiges JSON/);
  });

  check('leere Datei liefert eine saubere Fehlermeldung', () => {
    const file = writeFile('deck-leer.json', '');
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /leer/);
  });

  check('nur Leerraum liefert eine saubere Fehlermeldung', () => {
    const file = writeFile('deck-leerraum.json', '   \n\t ');
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /leer/);
  });

  check('fremdes JSON ohne pages wird abgelehnt', () => {
    const file = writeFile('deck-fremd.json', { format: 'vitadeck-deck', deck });
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /keine Seiten/);
  });

  check('JSON-Array wird abgelehnt', () => {
    const file = writeFile('deck-array.json', '[]');
    const result = readDeckBackupFile(file, { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /keine Seiten/);
  });

  check('fehlende Datei liefert eine saubere Fehlermeldung', () => {
    const result = readDeckBackupFile(fileFor('gibt-es-nicht.json'), { key });
    assert.equal(result.ok, false);
    assert.match(result.error, /nicht gelesen/);
  });

  check('Retention entfernt die ältesten Dateien bei maxCount', () => {
    const dir = path.join(root, 'retention-count');
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.parse('2026-11-27T12:00:00.000Z');
    const names = [];
    for (let index = 0; index < 5; index += 1) {
      const name = backupFileName(new Date(now - (index + 1) * 1000));
      names.push(name);
      const file = fileFor(name, dir);
      fs.writeFileSync(file, '{}\n', 'utf8');
      fs.utimesSync(file, new Date(now - (index + 1) * 1000), new Date(now - (index + 1) * 1000));
    }
    const result = pruneBackups(dir, { maxCount: 2, maxDays: 30, now });
    assert.equal(result.removed, 3);
    assert.equal(result.kept, 2);
    assert.equal(fs.readdirSync(dir).filter((name) => /\.json$/i.test(name)).length, 2);
    assert.equal(fs.existsSync(fileFor(names[4], dir)), false);
    assert.equal(fs.existsSync(fileFor(names[0], dir)), true);
    assert.equal(fs.existsSync(fileFor(names[1], dir)), true);
  });

  check('Retention entfernt Dateien jenseits maxDays', () => {
    const dir = path.join(root, 'retention-days');
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.parse('2026-11-27T12:00:00.000Z');
    const oldName = backupFileName(new Date(now - 40 * DAY_MS));
    const freshNames = [0, 1].map((index) => backupFileName(new Date(now - (index + 1) * 1000)));
    for (const [name, at] of [[oldName, now - 40 * DAY_MS], [freshNames[0], now - 1000], [freshNames[1], now - 2000]]) {
      const file = fileFor(name, dir);
      fs.writeFileSync(file, '{}\n', 'utf8');
      fs.utimesSync(file, new Date(at), new Date(at));
    }
    const result = pruneBackups(dir, { maxCount: 10, maxDays: 30, now });
    assert.equal(result.removed, 1);
    assert.equal(result.kept, 2);
    assert.equal(fs.existsSync(fileFor(oldName, dir)), false);
    assert.equal(fs.existsSync(fileFor(freshNames[0], dir)), true);
    assert.equal(fs.existsSync(fileFor(freshNames[1], dir)), true);
  });

  check('Retention auf fehlendem Ordner ist kein Fehler', () => {
    const result = pruneBackups(path.join(root, 'gibt-es-nicht'), { maxCount: 2, maxDays: 30, now: Date.now() });
    assert.equal(result.removed, 0);
    assert.equal(result.kept, 0);
  });

  check('decodeDeckBackup akzeptiert JSON-Text einer Klartext-Sicherung', () => {
    const result = decodeDeckBackup(JSON.stringify(deck), {});
    assert.equal(result.ok, true);
    assert.equal(result.encrypted, false);
    assert.deepStrictEqual(result.data, deck);
  });

  console.log(`Deck-Backup: ${checks} Prüfungen OK (AES-GCM, Klartext, Retention, Pfade).`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
