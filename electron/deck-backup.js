'use strict';

// Deck-Sicherungen: Dateinamen, Verschlüsselung, Lesen und Retention.
//
// Das Modul kennt weder Electron noch den ConfigStore. Der Schlüssel wird
// immer explizit übergeben; die beiden Krypto-Helfer lassen sich für Tests
// über `options.crypto` ersetzen. Standard sind die Helfer aus
// `secure-config.js` (AES-256-GCM, Format `vitadeck-config-aes`).

const fs = require('node:fs');
const path = require('node:path');
const { encryptConfigWithKey, decryptConfigWithKey, isPathInside } = require('./secure-config');

const KEY_FORMAT = 'vitadeck-config-aes';
const PASSWORD_FORMAT = 'vitadeck-config-secure';
const DEFAULT_BACKUP_COUNT = 20;
const DEFAULT_BACKUP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const MESSAGES = {
  empty: 'Deck-Sicherung ist leer.',
  json: 'Deck-Sicherung ist kein gültiges JSON.',
  read: 'Deck-Sicherung konnte nicht gelesen werden.',
  notDeck: 'Datei ist keine gültige Deck-Sicherung (keine Seiten gefunden).',
  missingKey: 'Deck-Sicherung ist verschlüsselt; der Backup-Schlüssel fehlt.',
  decrypt: 'Deck-Sicherung konnte nicht entschlüsselt werden (falscher Schlüssel oder beschädigt).',
  password: 'Deck-Sicherung ist passwortgeschützt und kann nicht automatisch geladen werden.'
};

function cryptoHelpers(options = {}) {
  const custom = options && options.crypto && typeof options.crypto === 'object' ? options.crypto : {};
  return {
    encrypt: typeof custom.encrypt === 'function' ? custom.encrypt : encryptConfigWithKey,
    decrypt: typeof custom.decrypt === 'function' ? custom.decrypt : decryptConfigWithKey
  };
}

function usableKey(key) {
  if (Buffer.isBuffer(key)) return key.length === 32;
  if (typeof key === 'string' && key) return Buffer.from(key, 'base64').length === 32;
  return false;
}

function looksLikeDeck(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.pages));
}

function failure(error, encrypted) {
  return { ok: false, data: null, encrypted: encrypted === true, error };
}

// Verschlüsselt wie bisher, fällt aber ohne brauchbaren Schlüssel bewusst auf
// Klartext zurück (dokumentiert in docs/BACKUP.md).
function encodeDeckBackup(deck, options = {}) {
  const value = deck && typeof deck === 'object' && !Array.isArray(deck) ? deck : {};
  const encrypt = options.encrypt !== false && usableKey(options.key);
  if (!encrypt) return value;
  return cryptoHelpers(options).encrypt(value, options.key);
}

function decodeDeckBackup(payload, options = {}) {
  let parsed = payload;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed.replace(/^\uFEFF/, ''));
    } catch (error) {
      return failure(MESSAGES.json, false);
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return failure(parsed ? MESSAGES.notDeck : MESSAGES.empty, false);
  }
  if (parsed.format === PASSWORD_FORMAT) {
    return failure(MESSAGES.password, true);
  }
  if (parsed.format === KEY_FORMAT) {
    if (!usableKey(options.key)) return failure(MESSAGES.missingKey, true);
    let data = null;
    try {
      data = cryptoHelpers(options).decrypt(parsed, options.key);
    } catch (error) {
      // Bewusst ohne Originalmeldung: die kann Krypto-Details enthalten.
      return failure(MESSAGES.decrypt, true);
    }
    return { ok: true, data, encrypted: true, error: '' };
  }
  if (!looksLikeDeck(parsed)) {
    return failure(MESSAGES.notDeck, false);
  }
  return { ok: true, data: parsed, encrypted: false, error: '' };
}

function backupFileName(date = new Date()) {
  let when = date instanceof Date ? new Date(date.getTime()) : new Date(date);
  if (Number.isNaN(when.getTime())) when = new Date();
  const stamp = when.toISOString().replace(/[:.]/g, '-');
  return `deck-${stamp}.json`;
}

function isBackupFileName(name) {
  return /^deck-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/i.test(String(name || ''));
}

// Nur ein einzelner Dateiname direkt im Zielordner. Kein `..`, kein
// Laufwerkspfad, keine Unterordner. Die Endung bleibt wie bisher `.json`.
function resolveBackupFile(dir, name) {
  const raw = String(name == null ? '' : name);
  if (!raw || raw.includes('\0')) return '';
  if (raw.includes('/') || raw.includes('\\')) return '';
  if (raw !== path.basename(raw)) return '';
  if (path.isAbsolute(raw)) return '';
  if (!/\.json$/i.test(raw)) return '';
  const base = path.resolve(String(dir || ''));
  const file = path.resolve(base, raw);
  if (!isPathInside(file, base)) return '';
  return file;
}

function clampCount(value) {
  return Math.max(1, Math.min(50, Math.round(Number(value) || DEFAULT_BACKUP_COUNT)));
}

function clampDays(value) {
  return Math.max(1, Math.min(365, Math.round(Number(value) || DEFAULT_BACKUP_DAYS)));
}

// Gleiche Semantik wie pruneDeckBackups in main.js: zuerst nach Alter, dann
// nach Anzahl. `now` ist für Tests injizierbar.
function pruneBackups(dir, options = {}) {
  const maxCount = clampCount(options.maxCount);
  const maxDays = clampDays(options.maxDays);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const cutoff = now - maxDays * DAY_MS;
  let entries = [];
  try {
    entries = fs.readdirSync(dir)
      .filter((name) => /\.json$/i.test(name))
      .map((name) => {
        const file = path.join(dir, name);
        let at = 0;
        try { at = fs.statSync(file).mtimeMs; } catch (error) { at = 0; }
        return { file, at };
      })
      .sort((a, b) => b.at - a.at);
  } catch (error) {
    return { removed: 0, kept: 0, count: maxCount, days: maxDays };
  }
  let removed = 0;
  for (const entry of entries.slice().reverse()) {
    if (entry.at > 0 && entry.at >= cutoff) continue;
    try { fs.rmSync(entry.file, { force: true }); removed += 1; } catch (error) { /* egal */ }
  }
  entries = entries.filter((entry) => fs.existsSync(entry.file));
  while (entries.length > maxCount) {
    const oldest = entries.pop();
    try { fs.rmSync(oldest.file, { force: true }); removed += 1; } catch (error) { /* egal */ }
  }
  return { removed, kept: entries.length, count: maxCount, days: maxDays };
}

function readDeckBackupFile(file, options = {}) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return failure(MESSAGES.read, false);
  }
  if (!String(text).trim()) return failure(MESSAGES.empty, false);
  let parsed = null;
  try {
    parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (error) {
    return failure(MESSAGES.json, false);
  }
  return decodeDeckBackup(parsed, options);
}

module.exports = {
  encodeDeckBackup,
  decodeDeckBackup,
  backupFileName,
  isBackupFileName,
  resolveBackupFile,
  pruneBackups,
  readDeckBackupFile,
  looksLikeDeck,
  KEY_FORMAT,
  PASSWORD_FORMAT,
  MESSAGES
};
