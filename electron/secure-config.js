'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { redactConfig } = require('./redact');
const { signUpdateText, verifyUpdateSignature } = require('./update-signature');

const FORMAT = 'vitadeck-config-secure';
const KEY_FORMAT = 'vitadeck-config-aes';
const BUNDLE_FORMAT = 'vitadeck-deck';
const BUNDLE_KIND = 'vitadeck-deck-bundle';
const BUNDLE_VERSION = 2;

function keyFromPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
}

function encryptConfig(config, password, options = {}) {
  if (!password || String(password).length < 8) throw new Error('Passwort muss mindestens 8 Zeichen haben.');
  const payload = options.includeSecrets === false ? redactConfig(config) : config;
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFromPassword(password, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    format: FORMAT,
    version: 1,
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decryptConfig(envelope, password) {
  if (!envelope || envelope.format !== FORMAT) throw new Error('Keine verschlüsselte Vita-Deck-Konfiguration.');
  if (!password) throw new Error('Passwort fehlt.');
  const salt = Buffer.from(String(envelope.salt || ''), 'base64');
  const iv = Buffer.from(String(envelope.iv || ''), 'base64');
  const tag = Buffer.from(String(envelope.tag || ''), 'base64');
  const data = Buffer.from(String(envelope.data || ''), 'base64');
  if (!salt.length || !iv.length || !tag.length || !data.length) throw new Error('Verschlüsselte Datei ist unvollständig.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFromPassword(password, salt), iv);
  decipher.setAuthTag(tag);
  const clear = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(clear.toString('utf8'));
}

function isEncryptedConfig(value) {
  return Boolean(value && value.format === FORMAT);
}

// ---------------------------------------------------------------------------
// Automatische Backups: AES-256-GCM mit einem Schlüssel aus dem sicheren
// Speicher (safeStorage). Kein Passwort nötig, keine Klartext-Secrets.
// ---------------------------------------------------------------------------

function backupKeyBuffer(key) {
  const buffer = Buffer.isBuffer(key) ? key : Buffer.from(String(key || ''), 'base64');
  if (buffer.length !== 32) throw new Error('Backup-Schlüssel muss 32 Byte lang sein.');
  return buffer;
}

function encryptConfigWithKey(config, key, options = {}) {
  const payload = options.includeSecrets === false ? redactConfig(config) : config;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', backupKeyBuffer(key), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    format: KEY_FORMAT,
    version: 1,
    kdf: 'safeStorage',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decryptConfigWithKey(envelope, key) {
  if (!envelope || envelope.format !== KEY_FORMAT) throw new Error('Keine Backup-Sicherung mit Schlüssel.');
  const iv = Buffer.from(String(envelope.iv || ''), 'base64');
  const tag = Buffer.from(String(envelope.tag || ''), 'base64');
  const data = Buffer.from(String(envelope.data || ''), 'base64');
  if (!iv.length || !tag.length || !data.length) throw new Error('Backup-Sicherung ist unvollständig.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', backupKeyBuffer(key), iv);
  decipher.setAuthTag(tag);
  const clear = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(clear.toString('utf8'));
}

function isKeyEncryptedConfig(value) {
  return Boolean(value && value.format === KEY_FORMAT);
}

// ---------------------------------------------------------------------------
// Signierte Deck-Bundles (.vddeck): SHA-256 über den kanonischen Inhalt,
// optionale Ed25519-Signatur mit den Update-Schlüssel-Helfern.
// ---------------------------------------------------------------------------

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry === undefined ? null : entry)).join(',')}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function deckHash(deck) {
  return sha256Hex(Buffer.from(canonicalJson(deck), 'utf8'));
}

function createDeckBundle(deck, options = {}) {
  if (!deck || typeof deck !== 'object' || !Array.isArray(deck.pages)) throw new Error('Kein gültiges Deck für das Bundle.');
  const hash = deckHash(deck);
  let signature = '';
  if (typeof options.sign === 'function') {
    signature = String(options.sign(hash) || '').trim();
  } else if (options.privateKey) {
    signature = signUpdateText(hash, options.privateKey);
  }
  return {
    format: BUNDLE_FORMAT,
    kind: BUNDLE_KIND,
    version: BUNDLE_VERSION,
    exportedAt: new Date(options.now || Date.now()).toISOString(),
    appVersion: String(options.appVersion || ''),
    name: String((deck && deck.title) || options.name || 'Vita Deck').slice(0, 32),
    deck,
    integrity: { algorithm: 'sha256', hash },
    signature: signature ? { algorithm: 'ed25519', value: signature } : null,
    signed: Boolean(signature),
    unsigned: !signature
  };
}

function readDeckBundle(input, options = {}) {
  let parsed = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(String(input || '').replace(/^\uFEFF/, ''));
    } catch (error) {
      return { ok: false, error: 'Die Datei ist kein gültiges JSON.' };
    }
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'Kein Vita-Deck-Bundle gefunden.' };
  const deck = parsed.deck && typeof parsed.deck === 'object' ? parsed.deck : (Array.isArray(parsed.pages) ? parsed : null);
  if (!deck || !Array.isArray(deck.pages)) return { ok: false, error: 'Kein Vita-Deck in dieser Datei gefunden.' };
  const integrity = parsed.integrity && typeof parsed.integrity === 'object' ? parsed.integrity : null;
  const declared = integrity && typeof integrity.hash === 'string' ? integrity.hash.trim().toLowerCase() : '';
  const expected = /^[0-9a-f]{64}$/.test(declared) ? declared : '';
  const hash = deckHash(deck);
  const hashOk = expected ? expected === hash : null;
  if (hashOk === false) {
    return {
      ok: false,
      tampered: true,
      hash,
      expected,
      error: 'Die SHA-256-Prüfsumme des Bundles stimmt nicht. Die Datei wurde verändert.'
    };
  }
  const rawSignature = parsed.signature;
  const signature = rawSignature && typeof rawSignature === 'object'
    ? String(rawSignature.value || '').trim()
    : String(rawSignature || '').trim();
  let signatureStatus = 'unsigned';
  if (signature) {
    const verify = typeof options.verify === 'function' ? options.verify : verifyUpdateSignature;
    signatureStatus = verify(expected || hash, signature) ? 'valid' : 'invalid';
    if (signatureStatus === 'invalid') {
      return {
        ok: false,
        signatureStatus,
        signed: true,
        hash,
        expected,
        error: 'Die Ed25519-Signatur des Bundles ist ungültig. Import abgelehnt.'
      };
    }
  }
  const pages = deck.pages.length;
  const buttons = deck.pages.reduce((sum, page) => {
    const list = page && Array.isArray(page.buttons) ? page.buttons : [];
    return sum + list.length;
  }, 0);
  return {
    ok: true,
    deck,
    hash,
    expected,
    hashOk,
    signed: Boolean(signature),
    unsigned: !signature,
    signatureStatus,
    name: String(parsed.name || deck.title || 'Vita Deck').slice(0, 40),
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt.slice(0, 40) : '',
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion.slice(0, 24) : '',
    summary: {
      name: String(deck.title || parsed.name || 'Vita Deck').slice(0, 32),
      pages,
      buttons,
      pageNames: deck.pages.slice(0, 8).map((page) => String((page && page.name) || 'Seite').slice(0, 20))
    }
  };
}

// ---------------------------------------------------------------------------
// Integritäts- und Pfadprüfungen (Portable-Update, Downloads)
// ---------------------------------------------------------------------------

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer || Buffer.alloc(0)).digest('hex');
}

function verifySha512(buffer, expected) {
  const want = String(expected || '').trim();
  if (!want) return false;
  const digest = crypto.createHash('sha512').update(buffer || Buffer.alloc(0)).digest();
  let other = null;
  if (/^[0-9a-f]{128}$/i.test(want)) other = Buffer.from(want, 'hex');
  else other = Buffer.from(want, 'base64');
  if (!other || other.length !== digest.length) return false;
  try {
    return crypto.timingSafeEqual(digest, other);
  } catch (error) {
    return false;
  }
}

// Vor dem Einspielen: Datei erneut lesen und gegen die gespeicherte
// SHA-512-Prüfsumme vergleichen. Fehlt sie, wird ebenfalls abgelehnt.
function verifyUpdateFile(filePath, expectedSha512) {
  const expected = String(expectedSha512 || '').trim();
  if (!expected) return { ok: false, error: 'Keine SHA-512-Prüfsumme für das Update gespeichert.', size: 0 };
  let data = null;
  try {
    data = fs.readFileSync(filePath);
  } catch (error) {
    return { ok: false, error: `Update nicht lesbar: ${error.message}`, size: 0 };
  }
  if (!verifySha512(data, expected)) {
    return { ok: false, error: 'SHA-512 des Updates stimmt nicht mehr. Installation abgebrochen.', size: data.length };
  }
  return { ok: true, error: '', size: data.length };
}

// Nur echte Kindpfade: kein "..", keine Fremdlaufwerke, kein Präfix-Trick.
function isPathInside(child, parent) {
  const base = String(parent || '');
  const target = String(child || '');
  if (!base || !target) return false;
  try {
    const root = path.resolve(base);
    const resolved = path.resolve(target);
    const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
    if (resolved === root) return false;
    return resolved.toLowerCase().startsWith(prefix.toLowerCase());
  } catch (error) {
    return false;
  }
}

module.exports = {
  encryptConfig,
  decryptConfig,
  isEncryptedConfig,
  encryptConfigWithKey,
  decryptConfigWithKey,
  isKeyEncryptedConfig,
  canonicalJson,
  sha256,
  sha256Hex,
  deckHash,
  createDeckBundle,
  readDeckBundle,
  verifySha512,
  verifyUpdateFile,
  isPathInside,
  FORMAT,
  KEY_FORMAT,
  BUNDLE_FORMAT,
  BUNDLE_KIND
};
