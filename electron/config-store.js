'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { defaultConfig, defaultDeck, COLORS, THEME, THEME_PRESETS, DEFAULT_BRIDGE_PORT, BIND_ALL, MIN_PIN_LENGTH, MAX_PIN_LENGTH, DEFAULT_SCREENSHOT_RETENTION } = require('./defaults');
const { cleanAllowlist } = require('./ip-utils');
const { encryptConfigWithKey, decryptConfigWithKey, isKeyEncryptedConfig, isEncryptedConfig } = require('./secure-config');

const OPS = new Set([
  'stat',
  'view',
  'view-next',
  'view-prev',
  'loadout',
  'loadout-missing',
  'loadout-detail',
  'loadout-next',
  'loadout-prev',
  'live',
  'palette',
  'item',
  'search',
  'notes-view',
  'reminders-view',
  'queue-view',
  'digest-view',
  'focus',
  'toast',
  'vendor',
  'collection',
  'week',
  'vendors',
  'picker',
  'character',
  'postmaster-counter',
  'xur-remind',
  'batch',
  'workflow',
  'webhook-test',
  'job-cancel',
  'collect-postmaster',
  'digest',
  'overlay',
  'click-through',
  'inventory',
  'postmaster',
  'dashboard',
  'settings',
  'notes',
  'checklist',
  'checklist-toggle',
  'checklist-add',
  'checklist-reset',
  'checklist-delete',
  'reminder-delete',
  'reminder-add',
  'mini',
  'xur-window',
  'refresh',
  'refresh-inventory',
  'refresh-wishlist',
  'game-launch',
  'macro',
  'custom',
  'page',
  'none'
]);

const OVERLAY_ACTIONS = new Set(['toggle', 'show', 'hide', 'enter', 'leave']);
const MINI_MODES = new Set(['toggle', 'on', 'off']);
const PARAM_TYPES = new Set(['auto', 'id', 'text', 'name']);
const SETTINGS_TABS = new Set(['overlay', 'overlaybar', 'controller', 'web', 'custom', 'display', 'behavior', 'security', 'bungie', 'diag', 'about']);
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
const COLLECTION_TABS = new Set(['overview', 'crafting', 'cleanup', 'sources']);
const WEEK_FILTERS = new Set(['all', 'must', 'rec', 'opt', 'own']);
const ON_OFF = new Set(['on', 'off']);

const VIEWS = new Set(['overview', 'builds', 'week', 'collection', 'vendor']);
const STATS = new Set(['summary', 'status', 'inventory', 'weekly', 'xur', 'priorities', 'loadouts', 'actions', 'checklist', 'materials', 'postmaster', 'reset', 'version', 'commands', 'activities', 'nightfall', 'season', 'crafting', 'vendors', 'items']);
const ICONS = new Set([
  'postmaster', 'vault', 'star', 'calendar', 'xur', 'flag', 'loadout', 'grid',
  'digest', 'overlay', 'refresh', 'pulse', 'build', 'back', 'collection', 'vendor',
  'bolt', 'settings', 'check', 'week', 'weapon', 'armor', 'engram', 'material'
]);
const BADGE_MODES = new Set(['auto', 'none', 'text']);
const BADGE_KEYS = new Set(['auto', 'postmaster', 'vault', 'godrolls', 'checklist', 'xur', 'tasks', 'loadouts', 'light', 'reset', 'materials', 'postmaster', 'commands', 'version', 'activities', 'nightfall', 'season', 'crafting', 'vendors', 'items']);

const DEFAULT_BACKUP_COUNT = 20;
const DEFAULT_BACKUP_DAYS = 30;
const DEFAULT_LOG_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_LOG_MAX_FILES = 3;
const AUDIT_CHAIN_MAX = 500;
const AUDIT_CHAIN_VERSION = 2;
const AUDIT_KINDS = new Set(['action', 'pair']);
const AUDIT_GENESIS = '0'.repeat(64);
const CRASH_FILE = 'crash-info.txt';
const CRASH_MAX_BYTES = 1024 * 1024;
const CRASH_MAX_FILES = 3;
const WEBHOOK_QUEUE_PERSIST_MAX = 100;
const SHA256_HEX = /^[0-9a-f]{64}$/;

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function cleanText(value, maxLength, fallback = '') {
  const text = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (text || fallback).slice(0, maxLength);
}

function cleanLine(value, maxLength, fallback = '') {
  const text = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim();
  return (text || fallback).slice(0, maxLength);
}

function cleanMultiline(value, maxLength, fallback = '') {
  const text = String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
  return (text || fallback).slice(0, maxLength);
}

function cleanHex(value, fallback) {
  const text = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
}

// CSV-Zellen gegen Formel-Injection härten, bevor gequotet wird.
function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// --- Betriebssicherheit: Profile, Log-Rotation, Crash-Log, Audit-Kette ---

// Eindeutiges Testprofil, damit parallele Smokes/E2E-Läufe nicht kollidieren.
function isolatedProfileDir(baseDir, kind, pid = process.pid) {
  const safeKind = String(kind) === 'e2e' ? 'e2e' : 'smoke';
  const numeric = Math.floor(Number(pid));
  const safePid = Number.isFinite(numeric) && numeric > 0 ? numeric : process.pid;
  return path.join(String(baseDir || ''), `vitadeck-${safeKind}-${safePid}`);
}

// Best effort: nur das eigene, eindeutige Profil entfernen.
function cleanupProfileDir(directory) {
  if (!directory) return false;
  try {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    return true;
  } catch (error) {
    return false;
  }
}

// Log-Datei bei Überschreitung rotieren: log -> log.1 -> log.2 (max. maxFiles).
function rotateLogFile(file, options = {}) {
  const maxBytes = Math.max(1, Math.floor(Number(options.maxBytes) || DEFAULT_LOG_MAX_BYTES));
  const maxFiles = Math.max(2, Math.min(10, Math.floor(Number(options.maxFiles) || DEFAULT_LOG_MAX_FILES)));
  try {
    if (!fs.existsSync(file)) return { rotated: false, size: 0, files: maxFiles };
    const size = fs.statSync(file).size;
    if (size <= maxBytes) return { rotated: false, size, files: maxFiles };
    for (let index = maxFiles - 1; index >= 1; index -= 1) {
      const target = `${file}.${index}`;
      const source = index === 1 ? file : `${file}.${index - 1}`;
      if (index === maxFiles - 1) {
        try { if (fs.existsSync(target)) fs.rmSync(target, { force: true }); } catch (error) { /* egal */ }
      }
      if (fs.existsSync(source)) {
        try { fs.renameSync(source, target); } catch (error) { /* egal */ }
      }
    }
    return { rotated: true, size, files: maxFiles };
  } catch (error) {
    return { rotated: false, size: 0, files: maxFiles, error: error.message };
  }
}

function appendLogFile(file, text, options = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const rotation = rotateLogFile(file, options);
  fs.appendFileSync(file, String(text == null ? '' : text), 'utf8');
  return rotation;
}

// Deterministische JSON-Form (sortierte Schlüssel) für stabile Hashes.
function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function auditEntryHash(prevHash, at, kind, dataHash) {
  return sha256Hex(`${String(prevHash || '')}${canonicalJson({ at: Number(at) || 0, kind: String(kind || ''), dataHash: String(dataHash || '') })}`);
}

function normalizeAuditChain(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(-AUDIT_CHAIN_MAX).map((entry) => {
    if (!entry || typeof entry !== 'object') return null;
    return {
      at: clampInt(entry.at, 0, Number.MAX_SAFE_INTEGER, 0),
      kind: String(entry.kind || ''),
      dataHash: String(entry.dataHash || '').toLowerCase(),
      prevHash: String(entry.prevHash || '').toLowerCase(),
      hash: String(entry.hash || '').toLowerCase()
    };
  }).filter(Boolean);
}

// Checkpoint am Kettenanfang (Format v2): zählt verworfene Einträge, hält den
// ersten Hash samt Vorgänger fest und siegelt beides mit einem Anker-Hash.
function normalizeAuditCheckpoint(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return {
    count: clampInt(input.count, 0, Number.MAX_SAFE_INTEGER, 0),
    dropped: clampInt(input.dropped, 0, Number.MAX_SAFE_INTEGER, 0),
    firstHash: String(input.firstHash || '').toLowerCase(),
    firstPrevHash: String(input.firstPrevHash || '').toLowerCase(),
    at: clampInt(input.at, 0, Number.MAX_SAFE_INTEGER, 0),
    anchor: String(input.anchor || '').toLowerCase(),
    mac: String(input.mac || '').toLowerCase()
  };
}

function auditCheckpointAnchor(checkpoint) {
  const source = checkpoint && typeof checkpoint === 'object' ? checkpoint : {};
  return sha256Hex(canonicalJson({
    count: Number(source.count) || 0,
    dropped: Number(source.dropped) || 0,
    firstHash: String(source.firstHash || '').toLowerCase(),
    firstPrevHash: String(source.firstPrevHash || '').toLowerCase(),
    at: Number(source.at) || 0
  }));
}

function auditCheckpointMac(key, anchor) {
  if (!Buffer.isBuffer(key) || key.length !== 32) return '';
  return crypto.createHmac('sha256', key).update(String(anchor || ''), 'utf8').digest('hex');
}

function hexEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function formatCrashReport(options = {}) {
  const at = Number(options.at) || Date.now();
  const error = options.error;
  const stack = error && typeof error === 'object'
    ? String(error.stack || error.message || error)
    : String(error == null ? 'Unbekannter Fehler' : error);
  const logs = Array.isArray(options.logs) ? options.logs.slice(-40) : [];
  const logLines = logs.length
    ? logs.map((entry) => {
      const time = entry && entry.at ? new Date(entry.at).toISOString() : '';
      const type = entry && entry.type ? entry.type : 'info';
      const message = entry && entry.message != null ? entry.message : String(entry || '');
      return `[${time}] ${type} ${message}`;
    })
    : ['(keine)'];
  return [
    `Zeit: ${new Date(at).toISOString()}`,
    `Version: ${String(options.version || '')}`,
    `Prozess: ${process.pid} ${process.platform}/${process.arch}`,
    `Electron: ${process.versions ? process.versions.electron || '' : ''}`,
    `Node: ${process.versions ? process.versions.node || '' : ''}`,
    `Art: ${String(options.kind || 'uncaughtException')}`,
    '',
    'Stack:',
    stack.slice(0, 16000),
    '',
    'Letzte Logs:',
    ...logLines,
    ''
  ].join('\n');
}

function writeCrashInfo(directory, options = {}) {
  if (!directory) throw new Error('Kein Crash-Verzeichnis.');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, CRASH_FILE);
  const separator = `\n${'='.repeat(72)}\n`;
  const text = `${formatCrashReport(options)}${separator}`;
  let size = 0;
  try { size = fs.statSync(file).size; } catch (error) { size = 0; }
  // Ältere Reports rotieren, damit crash-info.txt höchstens 1 MB erreicht
  // und insgesamt nie mehr als drei Dateien (crash-info.txt/.1/.2) entstehen.
  if (size > 0 && size + Buffer.byteLength(text, 'utf8') > CRASH_MAX_BYTES) {
    for (let index = CRASH_MAX_FILES - 1; index >= 1; index -= 1) {
      const target = `${file}.${index}`;
      const source = index === 1 ? file : `${file}.${index - 1}`;
      if (index === CRASH_MAX_FILES - 1) {
        try { if (fs.existsSync(target)) fs.rmSync(target, { force: true }); } catch (error) { /* egal */ }
      }
      try { if (fs.existsSync(source)) fs.renameSync(source, target); } catch (error) { /* egal */ }
    }
  }
  fs.appendFileSync(file, text, 'utf8');
  return file;
}

// Fängt unbehandelte Fehler ab, schreibt crash-info.txt und meldet sie.
// Ein Auto-Neustart ist optional und wird vom Aufrufer entschieden.
function installCrashWatchdog(options = {}) {
  const proc = options.process || process;
  if (!proc || typeof proc.on !== 'function' || !options.directory) return () => {};
  let handling = false;
  let installed = true;
  const handle = (kind) => (error) => {
    if (handling) return;
    handling = true;
    try {
      const at = Date.now();
      let file = '';
      try {
        file = writeCrashInfo(options.directory, {
          at,
          kind,
          error,
          version: options.version,
          logs: typeof options.getLogs === 'function' ? options.getLogs() : []
        });
      } catch (writeError) {
        // Der Crash-Handler selbst darf nie erneut werfen.
      }
      const message = error && typeof error === 'object' ? (error.message || String(error)) : String(error);
      try {
        if (typeof options.log === 'function') options.log('error', `Absturz (${kind}): ${String(message).slice(0, 300)}`);
      } catch (logError) { /* egal */ }
      try {
        if (typeof options.notify === 'function') {
          options.notify('Vita Deck abgestürzt', `Unbehandelter Fehler: ${String(message).slice(0, 180)}${file ? ` (${path.basename(file)})` : ''}`, 'error');
        }
      } catch (notifyError) { /* egal */ }
      try {
        if (typeof options.onCrash === 'function') options.onCrash({ kind, error, file, at });
      } catch (hookError) { /* egal */ }
      let restart = false;
      try { restart = typeof options.shouldRestart === 'function' && options.shouldRestart() === true; } catch (restartError) { restart = false; }
      if (restart) {
        try { if (typeof options.relaunch === 'function') options.relaunch(); } catch (relaunchError) { /* egal */ }
        try { if (typeof options.quit === 'function') options.quit(); } catch (quitError) { /* egal */ }
      } else {
        // Ohne Auto-Restart darf der Prozess nach dem Report nicht in einem
        // undefinierten Zustand weiterlaufen.
        try { if (typeof options.quit === 'function') options.quit(); } catch (quitError) { /* egal */ }
      }
    } finally {
      handling = false;
    }
  };
  const onException = handle('uncaughtException');
  const onRejection = handle('unhandledRejection');
  proc.on('uncaughtException', onException);
  proc.on('unhandledRejection', onRejection);
  return () => {
    if (!installed) return;
    installed = false;
    try { proc.removeListener('uncaughtException', onException); } catch (error) { /* egal */ }
    try { proc.removeListener('unhandledRejection', onRejection); } catch (error) { /* egal */ }
  };
}

function cleanPin(value) {
  const pin = String(value || '').trim();
  if (new RegExp(`^\\d{${MIN_PIN_LENGTH},${MAX_PIN_LENGTH}}$`).test(pin)) return pin;
  return String(Math.floor(100000 + Math.random() * 900000));
}

function cleanUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!url.hostname) return '';
    return `${url.protocol}//${url.host}`.replace(/\/+$/, '');
  } catch (error) {
    return '';
  }
}

function cleanWsUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return '';
    if (!url.hostname) return '';
    url.username = '';
    url.password = '';
    return url.toString().replace(/\/+$/, '');
  } catch (error) {
    return '';
  }
}

function cleanSceneMap(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    nightfall: cleanLine(source.nightfall, 120),
    pvp: cleanLine(source.pvp, 120),
    raid: cleanLine(source.raid, 120),
    other: cleanLine(source.other, 120)
  };
}

function cleanFeedUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!url.hostname) return '';
    url.hash = '';
    url.search = '';
    return url.toString().replace(/\/?$/, '/');
  } catch (error) {
    return '';
  }
}

function cleanBindAddress(value) {
  const text = String(value || '').trim();
  if (!text || text === BIND_ALL) return BIND_ALL;
  return net.isIP(text) === 4 ? text : BIND_ALL;
}

function cleanPairAudit(input) {
  const source = Array.isArray(input) ? input.slice(-100) : [];
  return source.map((entry) => {
    const item = entry && typeof entry === 'object' ? entry : {};
    return {
      at: clampInt(item.at, 0, Number.MAX_SAFE_INTEGER, 0),
      ip: cleanLine(item.ip, 64),
      name: cleanText(item.name, 32),
      consoleId: String(item.consoleId || '').toLowerCase().slice(0, 32),
      result: ['success', 'denied', 'invalid', 'expired'].includes(String(item.result)) ? String(item.result) : 'invalid'
    };
  }).filter((entry) => entry.at > 0);
}

function cleanRights(input) {
  const source = input && typeof input === 'object' ? input : {};
  const buttons = Array.isArray(source.buttons)
    ? [...new Set(source.buttons.map((entry) => cleanText(entry, 80)).filter(Boolean))].slice(0, 64)
    : [];
  return {
    actions: source.actions !== false,
    writeActions: source.writeActions !== false,
    screenshots: source.screenshots !== false,
    logs: source.logs !== false,
    deckEdit: source.deckEdit !== false,
    manageDevices: source.manageDevices === true,
    buttons
  };
}

function cleanDeviceHistory(input) {
  return (Array.isArray(input) ? input : []).slice(-30).map((entry) => {
    const source = entry && typeof entry === 'object' ? entry : {};
    return {
      at: clampInt(source.at, 0, Number.MAX_SAFE_INTEGER, 0),
      id: cleanText(source.id, 48),
      label: cleanText(source.label, 40),
      op: cleanText(source.op, 24),
      ok: source.ok !== false
    };
  }).filter((entry) => entry.at > 0 && entry.id);
}

function cleanDeviceState(input) {
  const source = input && typeof input === 'object' ? input : null;
  if (!source) return null;
  return {
    page: clampInt(source.page, 1, 64, 1),
    pages: clampInt(source.pages, 0, 64, 0),
    mode: cleanText(source.mode, 16),
    overlay: cleanText(source.overlay, 16),
    at: clampInt(source.at, 0, Number.MAX_SAFE_INTEGER, 0)
  };
}

function cleanDevice(input, usedIds) {
  const source = input && typeof input === 'object' ? input : {};
  let id = cleanText(source.id, 32).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) id = crypto.randomBytes(6).toString('hex');
  let candidate = id;
  let suffix = 2;
  while (usedIds.has(candidate)) candidate = `${id.slice(0, 24)}_${suffix++}`;
  usedIds.add(candidate);
  const token = String(source.token || '').trim().toLowerCase();
  const consoleId = String(source.consoleId || '').trim().toLowerCase();
  return {
    id: candidate,
    name: cleanText(source.name, 32, 'PS Vita'),
    token: /^[0-9a-f]{32,128}$/.test(token) ? token : '',
    tokenEnc: typeof source.tokenEnc === 'string' ? source.tokenEnc.slice(0, 512) : '',
    consoleId: /^[0-9a-f]{32}$/.test(consoleId) ? consoleId : '',
    consoleBound: source.consoleBound === true,
    profile: cleanText(source.profile, 48),
    pairCount: clampInt(source.pairCount, 0, 100000, 0),
    lastPairAt: clampInt(source.lastPairAt, 0, Number.MAX_SAFE_INTEGER, 0),
    lastIp: cleanLine(source.lastIp, 64),
    lastVersion: cleanLine(source.lastVersion, 24),
    createdAt: clampInt(source.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    lastSeen: clampInt(source.lastSeen, 0, Number.MAX_SAFE_INTEGER, 0),
    expiresAt: clampInt(source.expiresAt, 0, Number.MAX_SAFE_INTEGER, 0),
    state: cleanDeviceState(source.state),
    rights: cleanRights(source.rights),
    history: cleanDeviceHistory(source.history)
  };
}

// Gerätegruppen für Multi-Vita-Ziele (max. 20 Gruppen, je 64 Geräte).
function cleanDeviceGroups(input, deviceIds) {
  const known = deviceIds instanceof Set
    ? deviceIds
    : new Set(Array.isArray(deviceIds) ? deviceIds : []);
  const used = new Set();
  const result = [];
  for (const entry of (Array.isArray(input) ? input.slice(0, 20) : [])) {
    const item = entry && typeof entry === 'object' ? entry : {};
    let id = cleanText(item.id, 32).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) id = `group_${result.length + 1}`;
    let candidate = id;
    let suffix = 2;
    while (used.has(candidate)) candidate = `${id.slice(0, 28)}_${suffix++}`;
    used.add(candidate);
    const ids = [...new Set((Array.isArray(item.deviceIds) ? item.deviceIds : [])
      .map((value) => cleanText(value, 32))
      .filter((value) => value && known.has(value)))].slice(0, 64);
    result.push({
      id: candidate,
      name: cleanText(item.name, 32, `Gruppe ${result.length + 1}`),
      deviceIds: ids
    });
  }
  return result;
}

function cleanButton(input, index, usedIds) {
  const source = input && typeof input === 'object' ? input : {};
  let id = cleanText(source.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) id = `b_${Date.now().toString(36)}_${index + 1}`;
  let candidate = id;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${id}_${suffix++}`;
  }
  usedIds.add(candidate);

  let op = String(source.op || 'none');
  if (!OPS.has(op)) op = 'none';
  const targetLimit = op === 'macro' ? 500 : op === 'batch' ? 500 : op === 'toast' ? 200 : 160;
  let target = cleanLine(source.target, targetLimit);
  let paramType = PARAM_TYPES.has(String(source.paramType)) ? String(source.paramType) : 'auto';
  if (op === 'view' && !VIEWS.has(target)) target = 'overview';
  if (op === 'stat' && !STATS.has(target)) target = 'summary';
  if (op === 'page') {
    const pageNumber = clampInt(target, 0, 7, 0);
    target = String(pageNumber);
  }
  if (op === 'overlay' && !OVERLAY_ACTIONS.has(target)) target = 'toggle';
  if (op === 'mini' && !MINI_MODES.has(target)) target = 'toggle';
  if (op === 'settings' && !SETTINGS_TABS.has(target)) target = 'overlay';
  if (op === 'collection' && !COLLECTION_TABS.has(target)) target = 'overview';
  if (op === 'week' && !WEEK_FILTERS.has(target)) target = 'all';
  if (op === 'vendors' && !['all', 'wishlist', 'on', 'off', '0', '1'].includes(target)) target = 'all';
  if (op === 'picker' && !['0', '1', '2'].includes(target)) target = '0';
  if (op === 'character' && !['-1', '0', '1', '2'].includes(target)) target = '-1';
  if (op === 'postmaster-counter' || op === 'xur-remind') {
    if (!ON_OFF.has(target)) target = 'on';
  }
  if (op === 'checklist-toggle') {
    if (paramType !== 'id' && paramType !== 'text') paramType = 'text';
  } else if (op === 'loadout-detail') {
    paramType = 'id';
  } else if (op === 'loadout' || op === 'loadout-missing') {
    if (paramType !== 'name') paramType = 'id';
  } else {
    paramType = 'auto';
  }
  const icon = String(source.icon || 'bolt');
  if (!ICONS.has(icon) && !/^item:\d{1,20}$/.test(icon) && !/^[a-z0-9][a-z0-9._-]{1,31}$/.test(icon)) {
    source.icon = 'bolt';
  }
  const method = String(source.method || 'GET').toUpperCase();
  const span = clampInt(source.span, 1, 4, source.wide === true ? 2 : 1);
  const rows = clampInt(source.rows, 1, 2, 1);

  return {
    id: candidate,
    label: cleanText(source.label, 28),
    sub: cleanText(source.sub, 44),
    icon: String(source.icon || 'bolt'),    color: cleanHex(source.color, COLORS.slate),
    op,
    target,
    method: METHODS.has(method) ? method : 'GET',
    body: op === 'custom' || op === 'workflow' ? cleanMultiline(source.body, 8000) : '',
    dryRun: source.dryRun === true,
    paramType,
    confirm: source.confirm === true,
    cooldown: clampInt(source.cooldown, 0, 60, 0),
    wide: span > 1 || rows > 1,
    span,
    rows,
    favorite: source.favorite === true,
    condition: ['always', 'checklist', 'xur', 'readonly', 'character'].includes(String(source.condition)) ? String(source.condition) : 'always',
    character: clampInt(source.character, -1, 2, -1),
    badgeMode: BADGE_MODES.has(String(source.badgeMode)) ? String(source.badgeMode) : 'auto',
    badgeKey: BADGE_KEYS.has(String(source.badgeKey)) ? String(source.badgeKey) : 'auto',
    badgeText: cleanText(source.badgeText, 10)
  };
}

function cleanDeck(input) {
  const source = input && typeof input === 'object' ? input : {};
  const fallback = defaultDeck();
  const themeSource = source.theme && typeof source.theme === 'object' ? source.theme : {};
  const legacyTheme = Number(source.version || 1) < 2;
  const pagesSource = Array.isArray(source.pages) ? source.pages.slice(0, 8) : fallback.pages;
  const usedPageIds = new Set();
  const usedButtonIds = new Set();
  const pages = pagesSource.map((pageInput, pageIndex) => {
    const page = pageInput && typeof pageInput === 'object' ? pageInput : {};
    let pageId = cleanText(page.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!pageId) pageId = `page_${pageIndex + 1}`;
    let pageCandidate = pageId;
    let pageSuffix = 2;
    while (usedPageIds.has(pageCandidate)) pageCandidate = `${pageId}_${pageSuffix++}`;
    usedPageIds.add(pageCandidate);

    const layoutCols = [4, 5].includes(Number(page.cols)) ? Number(page.cols) : 4;
    const layoutRows = [2, 3].includes(Number(page.rows)) ? Number(page.rows) : 2;
    const layoutCount = Math.min(12, layoutCols * layoutRows);
    const buttonsSource = Array.isArray(page.buttons) ? page.buttons.slice(0, layoutCount) : [];
    const buttons = [];
    for (let index = 0; index < layoutCount; index += 1) {
      buttons.push(cleanButton(buttonsSource[index], index, usedButtonIds));
    }
    return {
      id: pageCandidate,
      name: cleanText(page.name, 20, `Seite ${pageIndex + 1}`),
      cols: layoutCols,
      rows: layoutRows,
      buttons
    };
  });

  if (!pages.length) {
    pages.push({
      id: 'page_1',
      name: 'Seite 1',
      buttons: Array.from({ length: 8 }, (_, index) => cleanButton({}, index, new Set()))    });
  }

  const profileSource = source.activityProfiles && typeof source.activityProfiles === 'object' ? source.activityProfiles : {};
  const activityProfiles = {};
  for (const key of ['raid', 'nightfall', 'pvp', 'dungeon']) {
    const entry = profileSource[key] && typeof profileSource[key] === 'object' ? profileSource[key] : {};
    const themes = new Set(['', 'destiny', 'solar', 'void', 'arc', 'stasis', 'strand']);
    activityProfiles[key] = {
      page: cleanText(entry.page, 24),
      loadout: cleanLine(entry.loadout, 80),
      theme: themes.has(String(entry.theme)) ? String(entry.theme) : '',
      autoLoadout: entry.autoLoadout === true
    };
  }

  return {
    version: 2,
    title: cleanText(source.title, 28, 'Vita Deck'),
    refreshSeconds: clampInt(source.refreshSeconds, 10, 120, 12),
    lowPower: source.lowPower === true,
    autoPage: source.autoPage === true,
    activityProfiles,
    theme: {
      accent: legacyTheme ? THEME.accent : cleanHex(themeSource.accent, THEME.accent),
      accent2: legacyTheme ? THEME.accent2 : cleanHex(themeSource.accent2, THEME.accent2),
      bg: legacyTheme ? THEME.bg : cleanHex(themeSource.bg, THEME.bg),
      panel: legacyTheme ? THEME.panel : cleanHex(themeSource.panel, THEME.panel),
      text: legacyTheme ? THEME.text : cleanHex(themeSource.text, THEME.text),
      muted: legacyTheme ? THEME.muted : cleanHex(themeSource.muted, THEME.muted)
    },
    pages
  };
}

function cleanTemplates(input) {
  const source = Array.isArray(input) ? input.slice(0, 12) : [];
  const usedIds = new Set();
  const templates = [];
  for (const entry of source) {
    const item = entry && typeof entry === 'object' ? entry : {};
    if (!item.deck || typeof item.deck !== 'object') continue;
    const deck = cleanDeck(item.deck);
    let id = cleanText(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) id = `template_${templates.length + 1}`;
    let candidate = id;
    let suffix = 2;
    while (usedIds.has(candidate)) candidate = `${id.slice(0, 40)}_${suffix++}`;
    usedIds.add(candidate);
    templates.push({
      id: candidate,
      name: cleanText(item.name || deck.title, 32, `Vorlage ${templates.length + 1}`),
      createdAt: clampInt(item.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
      deck
    });
  }
  return templates;
}

function cleanPageTemplates(input) {
  const source = Array.isArray(input) ? input.slice(0, 16) : [];
  const usedIds = new Set();
  const templates = [];
  for (const entry of source) {
    const item = entry && typeof entry === 'object' ? entry : {};
    if (!item.page || typeof item.page !== 'object') continue;
    const page = cleanDeck({ pages: [item.page] }).pages[0];
    if (!page) continue;
    let id = cleanText(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) id = `page_template_${templates.length + 1}`;
    let candidate = id;
    let suffix = 2;
    while (usedIds.has(candidate)) candidate = `${id.slice(0, 40)}_${suffix++}`;
    usedIds.add(candidate);
    templates.push({
      id: candidate,
      name: cleanText(item.name || page.name, 32, `Seite ${templates.length + 1}`),
      createdAt: clampInt(item.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
      page
    });
  }
  return templates;
}

function cleanNotifications(input) {
  const clock = (value) => {
    const text = String(value == null ? '' : value).trim();
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : '';
  };
  const actionTypes = new Set(['page', 'toast', 'webhook', 'profile']);
  if (input == null) {
    return [
      { id: 'notify_postmaster', enabled: true, metric: 'postmaster', operator: 'gte', value: 18, cooldownMinutes: 0, windowStart: '', windowEnd: '', activity: '', actions: [], page: -1, webhook: '', title: 'Postfach fast voll', body: '{value} Gegenstände warten in der Poststelle.' },
      { id: 'notify_xur', enabled: true, metric: 'xurActive', operator: 'eq', value: 1, cooldownMinutes: 360, windowStart: '', windowEnd: '', activity: '', actions: [], page: -1, webhook: '', title: 'Xûr ist da', body: 'Neue Angebote im Destiny 2 Tool verfügbar.' },
      { id: 'notify_checklist', enabled: false, metric: 'checklistOpen', operator: 'gte', value: 1, cooldownMinutes: 1440, windowStart: '', windowEnd: '', activity: '', actions: [], page: -1, webhook: '', title: 'Checkliste offen', body: '{value} Punkte sind noch offen.' }
    ];
  }
  const source = Array.isArray(input) ? input.slice(0, 12) : [];
  const metrics = new Set(['postmaster', 'vault', 'checklistOpen', 'xurActive', 'godrolls']);
  const operators = new Set(['gte', 'lte', 'eq']);
  return source.map((entry, index) => {
    const item = entry && typeof entry === 'object' ? entry : {};
    const metric = metrics.has(String(item.metric)) ? String(item.metric) : 'postmaster';
    const operator = operators.has(String(item.operator)) ? String(item.operator) : 'gte';
    const actions = (Array.isArray(item.actions) ? item.actions.slice(0, 8) : []).map((action) => {
      const value = action && typeof action === 'object' ? action : {};
      const type = actionTypes.has(String(value.type)) ? String(value.type) : '';
      if (!type) return null;
      const text = cleanText(value.value, 200);
      if (type === 'page') {
        if (!text) return null;
        const page = clampInt(text, -1, 7, -1);
        return page >= 0 ? { type, value: String(page) } : null;
      }
      if (type === 'webhook' && !/^https?:\/\//i.test(text)) return null;
      if (type === 'profile' && !text) return null;
      return { type, value: text };
    }).filter(Boolean);
    return {
      id: cleanText(item.id, 40).replace(/[^a-zA-Z0-9_-]/g, '') || `notify_${index + 1}`,
      enabled: item.enabled !== false,
      metric,
      operator,
      value: clampInt(item.value, 0, 100000, metric === 'xurActive' ? 1 : 1),
      cooldownMinutes: clampInt(item.cooldownMinutes, 0, 10080, 0),
      windowStart: clock(item.windowStart),
      windowEnd: clock(item.windowEnd),
      activity: cleanText(item.activity, 32),
      actions,
      page: clampInt(item.page, -1, 7, -1),
      webhook: /^https?:\/\//i.test(String(item.webhook || '')) ? cleanText(item.webhook, 200) : '',
      webhookSecret: cleanText(item.webhookSecret, 200),
      ...(item.webhookSecretEnc && !item.webhookSecret
        ? { webhookSecretEnc: String(item.webhookSecretEnc).slice(0, 2000) }
        : {}),
      title: cleanText(item.title, 48),
      body: cleanText(item.body, 96)
    };
  });
}

// Persistierte Webhook-Warteschlange: nur Metadaten und Nutzdaten, nie URL
// oder Signatur-Secret. Beim Start wird die URL erneut aus der Regel gelesen.
function cleanPersistedWebhooks(input) {
  if (!Array.isArray(input)) return [];
  const result = [];
  for (const entry of input) {
    if (result.length >= WEBHOOK_QUEUE_PERSIST_MAX) break;
    const item = entry && typeof entry === 'object' ? entry : {};
    const id = cleanText(item.id, 40).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) continue;
    const payload = item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
      ? item.payload
      : {};
    let payloadText = '';
    try { payloadText = JSON.stringify(payload); } catch (error) { payloadText = ''; }
    if (!payloadText || payloadText.length > 4000) continue;
    result.push({
      id,
      ruleId: cleanText(item.ruleId || payload.ruleId, 40),
      payload,
      attempts: clampInt(item.attempts, 0, 20, 0),
      createdAt: clampInt(item.createdAt, 0, Number.MAX_SAFE_INTEGER, 0),
      nextAt: clampInt(item.nextAt, 0, Number.MAX_SAFE_INTEGER, 0),
      lastError: cleanText(item.lastError, 120),
      status: 'queued'
    });
  }
  return result;
}

function cleanSnippets(input) {
  const source = Array.isArray(input) ? input.slice(0, 24) : [];
  const used = new Set();
  const result = [];
  for (const entry of source) {
    const item = entry && typeof entry === 'object' ? entry : {};
    if (!item.button || typeof item.button !== 'object') continue;
    const button = cleanDeck({ pages: [{ buttons: [item.button] }] }).pages[0].buttons[0];
    if (!button) continue;
    let id = cleanText(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '') || `snippet_${result.length + 1}`;
    while (used.has(id)) id = `${id}_${result.length + 1}`;
    used.add(id);
    result.push({ id, name: cleanText(item.name || button.label, 32, 'Snippet'), button });
  }
  return result;
}

function cleanSchedules(input) {
  const source = Array.isArray(input) ? input.slice(0, 20) : [];
  const used = new Set();
  const result = [];
  const actions = new Set(['digest', 'refresh', 'refresh-inventory', 'refresh-wishlist', 'collect-postmaster']);
  for (const entry of source) {
    const item = entry && typeof entry === 'object' ? entry : {};
    let id = cleanText(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) id = `schedule_${result.length + 1}`;
    let candidate = id;
    let suffix = 2;
    while (used.has(candidate)) candidate = `${id.slice(0, 40)}_${suffix++}`;
    used.add(candidate);
    const kind = ['daily', 'weekly', 'reset'].includes(String(item.kind)) ? String(item.kind) : 'daily';
    const action = actions.has(String(item.action)) ? String(item.action) : 'digest';
    const time = /^\d{2}:\d{2}$/.test(String(item.time)) && Number(String(item.time).slice(0, 2)) < 24 && Number(String(item.time).slice(3)) < 60
      ? String(item.time)
      : '18:00';
    const conditions = new Set(['always', 'online', 'postmaster', 'xur', 'checklist']);
    const condition = conditions.has(String(item.condition)) ? String(item.condition) : (item.requireOnline === true ? 'online' : 'always');
    const history = (Array.isArray(item.history) ? item.history.slice(-10) : []).map((entry) => {
      const run = entry && typeof entry === 'object' ? entry : {};
      return {
        at: clampInt(run.at, 0, Number.MAX_SAFE_INTEGER, 0),
        ok: run.ok !== false,
        message: cleanText(run.message, 120)
      };
    }).filter((entry) => entry.at > 0);
    result.push({
      id: candidate,
      name: cleanText(item.name, 32, `Zeitplan ${result.length + 1}`),
      kind,
      action,
      time,
      weekday: clampInt(item.weekday, 0, 6, 2),
      enabled: item.enabled !== false,
      requireOnline: condition === 'online' || item.requireOnline === true,
      condition,
      lastRun: clampInt(item.lastRun, 0, Number.MAX_SAFE_INTEGER, 0),
      lastStatus: ['ok', 'error'].includes(String(item.lastStatus)) ? String(item.lastStatus) : '',
      lastMessage: cleanText(item.lastMessage, 120),
      history
    });
  }
  return result;
}

function cleanDisabledPlugins(input) {
  if (!Array.isArray(input)) return [];
  const result = [];
  for (const entry of input.slice(0, 50)) {
    if (typeof entry !== 'string') continue;
    const id = entry.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id) || result.includes(id)) continue;
    result.push(id);
  }
  return result;
}

// Trust-Store für Plugin-Publisher: id → Ed25519-Public-Key (PEM).
function cleanTrustedPublishers(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const result = {};
  let count = 0;
  for (const [key, value] of Object.entries(source)) {
    if (count >= 50) break;
    const id = String(key || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) continue;
    const pem = String(value == null ? '' : value).trim();
    if (!pem.includes('-----BEGIN PUBLIC KEY-----')) continue;
    result[id] = pem.slice(0, 4000);
    count += 1;
  }
  return result;
}

// Muss zu PERMISSIONS in electron/plugin-runner.js passen: unbekannte Rechte
// werden hier verworfen, sonst ginge eine Zustimmung zu `network-private`
// beim Speichern verloren und der Host würde endlos erneut fragen.
const PLUGIN_CONSENT_PERMISSIONS = ['network', 'files', 'bridge', 'network-private'];

function cleanPluginConsentPermissions(input) {
  const result = [];
  for (const entry of (Array.isArray(input) ? input.slice(0, 16) : [])) {
    const permission = String(entry == null ? '' : entry).trim().toLowerCase();
    if (!PLUGIN_CONSENT_PERMISSIONS.includes(permission) || result.includes(permission)) continue;
    result.push(permission);
  }
  return result;
}

// Zustimmungen zu Plugin-Permissions:
// <plugin-id> → { permissions, declared, at, moduleHash, publisher }.
// `permissions` ist die erlaubte Teilmenge, `declared` die bei der Zustimmung
// deklarierte Menge. Fehlt `declared` in einem Alt-Record, gilt `permissions`
// als damalige Deklaration (Migration ohne Datenverlust).
// Nur bekannte Permissions, höchstens 100 Einträge, IDs bis 64 Zeichen und
// eine plausible ISO-Zeit; unvollständige Einträge werden verworfen (dann
// fragt der Host erneut nach Zustimmung).
function cleanPluginConsent(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const result = {};
  let count = 0;
  for (const [key, value] of Object.entries(source)) {
    if (count >= 100) break;
    const id = String(key == null ? '' : key).trim().toLowerCase();
    if (id.length > 64 || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    if (!Array.isArray(value.permissions)) continue;
    const at = String(value.at == null ? '' : value.at).trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)) continue;
    const time = Date.parse(at);
    if (!Number.isFinite(time) || time < Date.UTC(2000, 0, 1) || time > Date.UTC(2100, 0, 1)) continue;
    const permissions = cleanPluginConsentPermissions(value.permissions);
    const declared = Array.isArray(value.declared)
      ? cleanPluginConsentPermissions(value.declared)
      : permissions.slice();
    const moduleHash = String(value.moduleHash == null ? '' : value.moduleHash).trim().toLowerCase();
    result[id] = {
      permissions,
      declared,
      at,
      moduleHash: /^[0-9a-f]{64}$/.test(moduleHash) ? moduleHash : '',
      publisher: cleanText(value.publisher, 32).toLowerCase()
    };
    count += 1;
  }
  return result;
}

function cleanConfig(input) {
  const source = input && typeof input === 'object' ? input : {};
  const server = source.server && typeof source.server === 'object' ? source.server : {};
  const d2 = source.d2 && typeof source.d2 === 'object' ? source.d2 : {};
  const obs = source.obs && typeof source.obs === 'object' ? source.obs : {};
  const ui = source.ui && typeof source.ui === 'object' ? source.ui : {};
  const usedDeviceIds = new Set();
  const devices = (Array.isArray(server.devices) ? server.devices.slice(0, 32) : [])
    .map((device) => cleanDevice(device, usedDeviceIds));
  const deviceGroups = cleanDeviceGroups(source.deviceGroups, usedDeviceIds);

  const usedProfileIds = new Set();
  const profileSource = Array.isArray(source.profiles) ? source.profiles.slice(0, 8) : [];
  const profiles = [];
  for (const entry of profileSource) {
    const sourceProfile = entry && typeof entry === 'object' ? entry : {};
    const deck = cleanDeck(sourceProfile.deck);
    let id = cleanText(sourceProfile.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) id = `profile_${profiles.length + 1}`;
    let candidate = id;
    let suffix = 2;
    while (usedProfileIds.has(candidate)) candidate = `${id.slice(0, 40)}_${suffix++}`;
    usedProfileIds.add(candidate);
    profiles.push({
      id: candidate,
      name: cleanText(sourceProfile.name || deck.title, 24, `Profil ${profiles.length + 1}`),
      deck
    });
  }

  const deckSource = source.deck && typeof source.deck === 'object' ? cleanDeck(source.deck) : null;
  if (!profiles.length) {
    const deck = deckSource || cleanDeck(defaultDeck());
    profiles.push({ id: 'default', name: cleanText(deck.title, 24, 'Standard'), deck });
    usedProfileIds.add('default');
  }

  let activeProfile = cleanText(source.activeProfile, 48);
  if (!profiles.some((profile) => profile.id === activeProfile)) activeProfile = profiles[0].id;
  if (deckSource) {
    const active = profiles.find((profile) => profile.id === activeProfile);
    if (active) active.deck = deckSource;
  }
  const deck = profiles.find((profile) => profile.id === activeProfile).deck;

  const themePreset = Object.prototype.hasOwnProperty.call(THEME_PRESETS, ui.themePreset)
    ? String(ui.themePreset)
    : 'destiny';

  return {
    version: 4,
    server: {
      port: clampInt(server.port, 1024, 65535, DEFAULT_BRIDGE_PORT),
      pin: cleanPin(server.pin),
      bindAddress: cleanBindAddress(server.bindAddress),
      discovery: server.discovery !== false,
      autoStart: server.autoStart !== false,
      requireHeader: server.requireHeader !== false,
      requireDevice: server.requireDevice === true,
      legacyCompat: server.legacyCompat === true,
      pairApproval: server.pairApproval !== false,
      oneTimePairing: server.oneTimePairing !== false,
      requireConsole: server.requireConsole === true,
      screenshotRetention: clampInt(server.screenshotRetention, 1, 100, DEFAULT_SCREENSHOT_RETENTION),
      allowlist: cleanAllowlist(server.allowlist),
      pairAudit: cleanPairAudit(server.pairAudit),
      devices
    },
    d2: {
      baseUrl: cleanUrl(d2.baseUrl) || 'http://127.0.0.1:7331',
      token: String(d2.token || '').trim().replace(/[^0-9a-f]/gi, '').slice(0, 128),
      path: cleanLine(d2.path, 260),
      hmac: d2.hmac === true,
      autoStart: d2.autoStart === true
    },
    obs: {
      enabled: obs.enabled === true,
      url: cleanWsUrl(obs.url) || 'ws://127.0.0.1:4455',
      password: cleanLine(obs.password, 256),
      sceneMap: cleanSceneMap(obs.sceneMap)
    },
    profiles,
    activeProfile,
    deck,
    deviceGroups,
    templates: cleanTemplates(source.templates),
    pageTemplates: cleanPageTemplates(source.pageTemplates),
    notifications: cleanNotifications(source.notifications),
    buttonSnippets: cleanSnippets(source.buttonSnippets),
    schedules: cleanSchedules(source.schedules),
    ui: {
      autostartApp: ui.autostartApp === true,
      openLogOnError: ui.openLogOnError === true,
      autoRestartOnCrash: ui.autoRestartOnCrash === true,
      themePreset,
      classProfiles: (ui.classProfiles && typeof ui.classProfiles === 'object') ? {
        '0': cleanText(ui.classProfiles['0'] || ui.classProfiles[0], 48),
        '1': cleanText(ui.classProfiles['1'] || ui.classProfiles[1], 48),
        '2': cleanText(ui.classProfiles['2'] || ui.classProfiles[2], 48)
      } : {},
      language: String(ui.language || '').toLowerCase() === 'en' ? 'en' : 'de',
      largeText: ui.largeText === true,
      colorblind: ui.colorblind === true,
      character: clampInt(ui.character, -1, 2, -1),
      highContrast: ui.highContrast === true,
      fontScale: clampInt(ui.fontScale, 100, 130, 100),
      reducedMotion: ui.reducedMotion === true,
      autoUpdate: ui.autoUpdate === true,
      updateFeed: cleanFeedUrl(ui.updateFeed),
      updateChannel: String(ui.updateChannel || 'stable') === 'beta' ? 'beta' : 'stable',
      requireUpdateSignature: ui.requireUpdateSignature !== false,
      vitaIp: cleanLine(ui.vitaIp, 64),
      notifications: ui.notifications !== false,
      closeToTray: ui.closeToTray !== false,
      startMinimized: ui.startMinimized === true,
      backupCount: clampInt(ui.backupCount, 1, 50, DEFAULT_BACKUP_COUNT),
      backupDays: clampInt(ui.backupDays, 1, 365, DEFAULT_BACKUP_DAYS),
      backupEncrypt: ui.backupEncrypt !== false,
      webhookAllowPrivate: ui.webhookAllowPrivate === true,
      webhookQueuePersist: ui.webhookQueuePersist === true,
      webhookQueue: cleanPersistedWebhooks(ui.webhookQueue),
      disabledPlugins: cleanDisabledPlugins(ui.disabledPlugins),
      trustedPublishers: cleanTrustedPublishers(ui.trustedPublishers),
      pluginCatalogDir: cleanLine(ui.pluginCatalogDir, 260),
      pluginsAllowUnsigned: ui.pluginsAllowUnsigned === true,
      pluginConsent: cleanPluginConsent(ui.pluginConsent)
    }
  };
}

class ConfigStore {
  constructor(directory, options = {}) {
    this.directory = directory;
    this.file = path.join(directory, 'config.json');
    this.backupFile = path.join(directory, 'config.backup.json');
    this.encryptToken = typeof options.encrypt === 'function' ? options.encrypt : null;
    this.decryptToken = typeof options.decrypt === 'function' ? options.decrypt : null;
    this.backupKey = ConfigStore.normalizeBackupKey(options.backupKey);
    this.auditKey = ConfigStore.normalizeAuditKey(options.auditKey);
    this.backupEncrypt = options.backupEncrypt !== false;
    this.data = cleanConfig(null);
    this.loaded = false;
    this.auditChain = [];
    this.auditLoaded = false;
    this.auditChainError = '';
    this.auditFileMissing = false;
    this.auditTrimmed = false;
    this.auditCheckpoint = null;
    this.auditCheckpointMissing = false;
    this.auditDropped = 0;
    this.auditLegacy = false;
  }

  static normalizeBackupKey(key) {
    if (Buffer.isBuffer(key) && key.length === 32) return Buffer.from(key);
    if (typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key.trim())) return Buffer.from(key.trim(), 'hex');
    if (typeof key === 'string' && key.trim()) {
      try {
        const buffer = Buffer.from(key.trim(), 'base64');
        return buffer.length === 32 ? buffer : null;
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  setBackupKey(key) {
    this.backupKey = ConfigStore.normalizeBackupKey(key);
    return Boolean(this.backupKey);
  }

  // Eigener Schlüssel für den Audit-Anker. Bewusst getrennt vom Backup-Key,
  // damit ein geleaktes Backup-Passwort keine Audit-Kette siegelt. Eine
  // Funktion wird bei jedem Zugriff neu aufgelöst (z. B. safeStorage).
  static normalizeAuditKey(key) {
    if (typeof key === 'function') return key;
    return ConfigStore.normalizeBackupKey(key);
  }

  setAuditKey(key) {
    this.auditKey = ConfigStore.normalizeAuditKey(key);
    return Boolean(this.auditKeyBuffer());
  }

  auditKeyBuffer() {
    const source = this.auditKey;
    if (typeof source === 'function') {
      try {
        return ConfigStore.normalizeBackupKey(source());
      } catch (error) {
        return null;
      }
    }
    return Buffer.isBuffer(source) && source.length === 32 ? source : null;
  }

  decodeSecrets(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    const result = { ...raw };
    const d2 = raw.d2 && typeof raw.d2 === 'object' ? raw.d2 : null;
    if (d2 && !d2.token && d2.tokenEnc && this.decryptToken) {
      try {
        result.d2 = { ...d2, token: this.decryptToken(String(d2.tokenEnc)) };
      } catch (error) {
        result.d2 = d2;
      }
    }
    const obs = raw.obs && typeof raw.obs === 'object' ? raw.obs : null;
    if (obs && !obs.password && obs.passwordEnc && this.decryptToken) {
      try {
        result.obs = { ...obs, password: this.decryptToken(String(obs.passwordEnc)) };
      } catch (error) {
        result.obs = obs;
      }
    }
    if (Array.isArray(raw.notifications)) {
      result.notifications = raw.notifications.map((notification) => {
        if (!notification || typeof notification !== 'object'
          || notification.webhookSecret || !notification.webhookSecretEnc || !this.decryptToken) {
          return notification;
        }
        try {
          return { ...notification, webhookSecret: this.decryptToken(String(notification.webhookSecretEnc)) };
        } catch (error) {
          return notification;
        }
      });
    }
    if (raw.server && Array.isArray(raw.server.devices)) {
      result.server = {
        ...raw.server,
        devices: raw.server.devices.map((device) => {
          if (!device || typeof device !== 'object' || device.token || !device.tokenEnc || !this.decryptToken) {
            return device;
          }
          try {
            return { ...device, token: this.decryptToken(String(device.tokenEnc)) };
          } catch (error) {
            return device;
          }
        })
      };
    }
    return result;
  }

  encodeSecrets(data) {
    const disk = JSON.parse(JSON.stringify(data));
    if (!this.encryptToken) return disk;
    const token = String((disk.d2 && disk.d2.token) || '');
    if (token) {
      try {
        const encrypted = this.encryptToken(token);
        if (encrypted) {
          disk.d2.tokenEnc = encrypted;
          disk.d2.token = '';
        }
      } catch (error) {
        // Fallback: Token bleibt im Klartext, damit die Verbindung nicht bricht.
      }
    }
    const devices = disk.server && Array.isArray(disk.server.devices) ? disk.server.devices : [];
    for (const device of devices) {
      if (!device || !device.token) continue;
      try {
        const encrypted = this.encryptToken(String(device.token));
        if (encrypted) {
          device.tokenEnc = encrypted;
          device.token = '';
        }
      } catch (error) {
        // Einzelnes Gerät bleibt im Klartext; die Kopplung funktioniert weiter.
      }
    }
    const obsPassword = String((disk.obs && disk.obs.password) || '');
    if (obsPassword) {
      try {
        const encrypted = this.encryptToken(obsPassword);
        if (encrypted) {
          disk.obs.passwordEnc = encrypted;
          disk.obs.password = '';
        }
      } catch (error) {
        // Fallback: Passwort bleibt im Klartext, damit OBS erreichbar bleibt.
      }
    }
    const notifications = Array.isArray(disk.notifications) ? disk.notifications : [];
    for (const notification of notifications) {
      if (!notification || !notification.webhookSecret) continue;
      try {
        const encrypted = this.encryptToken(String(notification.webhookSecret));
        if (encrypted) {
          notification.webhookSecretEnc = encrypted;
          notification.webhookSecret = '';
        }
      } catch (error) {
        // Fallback: Secret bleibt im Klartext, damit Webhooks weiter signiert werden.
      }
    }
    return disk;
  }

  load() {
    fs.mkdirSync(this.directory, { recursive: true });
    this.loadAuditChain();
    if (!fs.existsSync(this.file)) {
      this.data = cleanConfig(null);
      this.save();
      return this.data;
    }
    try {
      const raw = fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '');
      this.data = cleanConfig(this.decodeSecrets(JSON.parse(raw)));
      this.loaded = true;
    } catch (error) {
      this.recovery = { at: Date.now(), usedBackup: false, error: error.message };
      try {
        if (fs.existsSync(this.backupFile)) {
          this.data = cleanConfig(this.decodeSecrets(JSON.parse(fs.readFileSync(this.backupFile, 'utf8').replace(/^\uFEFF/, ''))));
          this.recovery.usedBackup = true;
        } else {
          this.data = cleanConfig(null);
        }
      } catch (backupError) {
        this.data = cleanConfig(null);
        this.recovery.error = `${error.message} · Sicherung: ${backupError.message}`;
      }
    }
    return this.data;
  }

  get() {
    return this.data;
  }

  save() {
    fs.mkdirSync(this.directory, { recursive: true });
    const json = `${JSON.stringify(this.encodeSecrets(this.data), null, 2)}\n`;
    try {
      if (fs.existsSync(this.file)) {
        fs.copyFileSync(this.file, this.backupFile);
      }
    } catch (error) {
      // Ein fehlendes Backup darf das Speichern nicht verhindern.
    }
    const temp = `${this.file}.tmp`;
    fs.writeFileSync(temp, json, 'utf8');
    fs.renameSync(temp, this.file);
    this.loaded = true;
    this.snapshotConfig('auto');
    return this.data;
  }

  replace(input) {
    this.data = cleanConfig(input);
    this.save();
    return this.data;
  }

  patch(partial) {
    const merged = {
      ...this.data,
      ...(partial && typeof partial === 'object' ? partial : {})
    };
    if (partial && partial.server) merged.server = { ...this.data.server, ...partial.server };
    if (partial && partial.d2) merged.d2 = { ...this.data.d2, ...partial.d2 };
    if (partial && partial.obs) {
      merged.obs = { ...this.data.obs, ...partial.obs };
      if (partial.obs.sceneMap) {
        merged.obs.sceneMap = { ...(this.data.obs && this.data.obs.sceneMap), ...partial.obs.sceneMap };
      }
    }
    if (partial && partial.ui) merged.ui = { ...this.data.ui, ...partial.ui };
    if (partial && partial.profiles) merged.profiles = partial.profiles;
    if (partial && partial.activeProfile) merged.activeProfile = partial.activeProfile;
    if (partial && partial.deck) merged.deck = partial.deck;
    if (partial && !partial.deck && (partial.activeProfile || partial.profiles)) {
      const profiles = Array.isArray(merged.profiles) ? merged.profiles : this.data.profiles;
      const active = merged.activeProfile || this.data.activeProfile;
      const target = profiles.find((profile) => profile && profile.id === active);
      if (target && target.deck) merged.deck = target.deck;
    }
    this.data = cleanConfig(merged);
    this.save();
    return this.data;
  }

  setActiveProfile(id) {
    const profile = (this.data.profiles || []).find((entry) => entry.id === id);
    if (!profile) return false;
    this.data.activeProfile = profile.id;
    this.data.deck = profile.deck;
    this.save();
    return true;
  }

  addDevice(device) {
    if (!device || !device.token) return null;
    const existing = this.data.server.devices || [];
    const consoleId = String(device.consoleId || '').toLowerCase();
    const match = existing.find((entry) =>
      (consoleId && entry.consoleId === consoleId) || entry.id === device.id
    );
    const merged = {
      ...(match || {}),
      ...device,
      id: match ? match.id : device.id,
      createdAt: match && match.createdAt ? match.createdAt : (device.createdAt || Date.now()),
      lastPairAt: Date.now(),
      pairCount: (match && match.pairCount ? match.pairCount : 0) + 1
    };
    const used = new Set(existing.filter((entry) => entry.id !== merged.id).map((entry) => entry.id));
    const cleaned = cleanDevice(merged, used);
    const devices = existing.filter((entry) => entry.id !== cleaned.id && (!consoleId || entry.consoleId !== consoleId));
    devices.push(cleaned);
    this.data.server.devices = devices.slice(-32);
    this.save();
    return {
      id: cleaned.id,
      name: cleaned.name,
      createdAt: cleaned.createdAt,
      consoleId: cleaned.consoleId,
      consoleBound: cleaned.consoleBound,
      pairCount: cleaned.pairCount
    };
  }

  renameDevice(id, name) {
    const device = (this.data.server.devices || []).find((entry) => entry.id === id);
    if (!device) return false;
    device.name = cleanText(name, 32, device.name || 'PS Vita');
    this.save();
    return true;
  }

  resetDeviceToken(id) {
    const device = (this.data.server.devices || []).find((entry) => entry.id === id);
    if (!device) return false;
    device.token = '';
    device.tokenEnc = '';
    this.save();
    return true;
  }

  updateDeviceRights(id, rights) {
    const device = (this.data.server.devices || []).find((entry) => entry.id === id);
    if (!device) return false;
    device.rights = cleanRights({ ...(device.rights || {}), ...(rights && typeof rights === 'object' ? rights : {}) });
    this.save();
    return true;
  }

  updateDeviceExpiry(id, expiresAt) {
    const device = (this.data.server.devices || []).find((entry) => entry.id === id);
    if (!device) return false;
    device.expiresAt = clampInt(expiresAt, 0, Number.MAX_SAFE_INTEGER, 0);
    this.save();
    return true;
  }

  recordDeviceAction(id, entry) {
    const device = (this.data.server.devices || []).find((item) => item.id === id);
    if (!device) return false;
    const source = entry && typeof entry === 'object' ? entry : {};
    device.history = [...(Array.isArray(device.history) ? device.history : []), {
      at: clampInt(source.at, 0, Number.MAX_SAFE_INTEGER, Date.now()),
      id: cleanText(source.id, 48),
      label: cleanText(source.label, 40),
      op: cleanText(source.op, 24),
      ok: source.ok !== false
    }].filter((item) => item.id).slice(-30);
    this.save();
    return true;
  }

  removeAllDevices() {
    const count = (this.data.server.devices || []).length;
    this.data.server.devices = [];
    this.save();
    return count;
  }

  removeDevice(id) {
    const before = (this.data.server.devices || []).length;
    this.data.server.devices = (this.data.server.devices || []).filter((entry) => entry.id !== id);
    if (this.data.server.devices.length === before) return false;
    this.save();
    return true;
  }

  listDeviceGroups() {
    return Array.isArray(this.data.deviceGroups) ? this.data.deviceGroups : [];
  }

  saveDeviceGroup(input) {
    const source = input && typeof input === 'object' ? input : {};
    const name = cleanText(source.name, 32);
    if (!name) return { ok: false, error: 'Name fehlt.' };
    const existing = this.listDeviceGroups();
    let id = cleanText(source.id, 32).replace(/[^a-zA-Z0-9_-]/g, '');
    const match = id ? existing.find((entry) => entry.id === id) : null;
    if (!match) {
      if (existing.length >= 20) return { ok: false, error: 'Maximal 20 Gruppen.' };
      if (!id) {
        id = `group_${Date.now().toString(36)}`;
        let suffix = 2;
        while (existing.some((entry) => entry.id === id)) id = `group_${Date.now().toString(36)}_${suffix++}`;
      }
    }
    const known = new Set((this.data.server.devices || []).map((entry) => entry.id));
    const groups = existing
      .filter((entry) => entry.id !== id)
      .concat([{ id, name, deviceIds: Array.isArray(source.deviceIds) ? source.deviceIds : [] }]);
    this.data.deviceGroups = cleanDeviceGroups(groups, known);
    this.save();
    return {
      ok: true,
      group: this.data.deviceGroups.find((entry) => entry.id === id) || null,
      groups: this.data.deviceGroups
    };
  }

  deleteDeviceGroup(id) {
    const key = cleanText(id, 32);
    const existing = this.listDeviceGroups();
    const groups = existing.filter((entry) => entry.id !== key);
    if (groups.length === existing.length) return { ok: false, error: 'Gruppe nicht gefunden.' };
    this.data.deviceGroups = groups;
    this.save();
    return { ok: true, removed: true, groups };
  }

  touchDevice(id, meta = {}) {
    const device = (this.data.server.devices || []).find((entry) => entry.id === id);
    if (!device) return;
    device.lastSeen = Date.now();
    if (meta.ip) device.lastIp = cleanLine(meta.ip, 64);
    if (meta.version) device.lastVersion = cleanLine(meta.version, 24);
    if (meta.state && typeof meta.state === 'object') {
      device.state = {
        page: clampInt(meta.state.page, 1, 64, 1),
        pages: clampInt(meta.state.pages, 0, 64, 0),
        mode: cleanText(meta.state.mode, 16),
        overlay: cleanText(meta.state.overlay, 16),
        at: clampInt(meta.state.at, 0, Number.MAX_SAFE_INTEGER, Date.now())
      };
    }
    const now = Date.now();
    if (!this.deviceSaveAt || now - this.deviceSaveAt > 60000) {
      this.deviceSaveAt = now;
      this.save();
    }
  }

  snapshotDir() {
    return path.join(this.directory, 'config-backups');
  }

  snapshotFiles() {
    const dir = this.snapshotDir();
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((name) => /^config-.*\.json$/.test(name));
    } catch (error) {
      return [];
    }
    return names.map((name) => {
      const file = path.join(dir, name);
      let at = 0;
      try { at = fs.statSync(file).mtimeMs; } catch (error) { at = 0; }
      return { name, file, at };
    }).sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
  }

  // Retention: zu alte und zu viele Snapshots werden entfernt.
  pruneSnapshots(options = {}) {
    const dir = this.snapshotDir();
    const ui = this.data && this.data.ui ? this.data.ui : {};
    const maxCount = clampInt(options.count != null ? options.count : ui.backupCount, 1, 50, DEFAULT_BACKUP_COUNT);
    const maxDays = clampInt(options.days != null ? options.days : ui.backupDays, 1, 365, DEFAULT_BACKUP_DAYS);
    const cutoff = Date.now() - maxDays * 24 * 60 * 60 * 1000;
    let entries = this.snapshotFiles();
    let removed = 0;
    for (const entry of entries.slice().reverse()) {
      if (entry.at > 0 && entry.at >= cutoff) continue;
      try { fs.rmSync(entry.file, { force: true }); removed += 1; } catch (error) { /* egal */ }
    }
    entries = this.snapshotFiles();
    while (entries.length > maxCount) {
      const oldest = entries[entries.length - 1];
      try { fs.rmSync(oldest.file, { force: true }); removed += 1; } catch (error) { /* egal */ }
      entries = entries.slice(0, -1);
    }
    return { removed, kept: entries.length, count: maxCount, days: maxDays };
  }

  snapshotConfig(reason = 'auto') {
    try {
      const dir = this.snapshotDir();
      fs.mkdirSync(dir, { recursive: true });
      const now = Date.now();
      if (reason === 'auto' && this.lastSnapshotAt && now - this.lastSnapshotAt < 5 * 60 * 1000) return '';
      this.lastSnapshotAt = now;
      const ui = this.data && this.data.ui ? this.data.ui : {};
      const secretFree = this.encodeSecrets(this.data);
      const encrypt = this.backupEncrypt && Buffer.isBuffer(this.backupKey) && this.backupKey.length === 32 && ui.backupEncrypt !== false;
      const payload = encrypt ? encryptConfigWithKey(secretFree, this.backupKey) : secretFree;
      const file = path.join(dir, `config-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      this.pruneSnapshots({ count: ui.backupCount, days: ui.backupDays });
      return file;
    } catch (error) {
      return '';
    }
  }

  // Liest einen Snapshot, entschlüsselt ihn bei Bedarf und liefert die Rohdaten.
  decodeSnapshot(input) {
    let parsed = input;
    if (typeof input === 'string') {
      try {
        parsed = JSON.parse(String(input || '').replace(/^\uFEFF/, ''));
      } catch (error) {
        throw new Error('Sicherung ist kein gültiges JSON.');
      }
    }
    if (!parsed || typeof parsed !== 'object') throw new Error('Sicherung ist leer.');
    if (isKeyEncryptedConfig(parsed)) {
      if (!this.backupKey) throw new Error('Diese Sicherung ist verschlüsselt; der Backup-Schlüssel fehlt.');
      const clear = decryptConfigWithKey(parsed, this.backupKey);
      return { data: this.decodeSecrets(clear), encrypted: true, format: parsed.format };
    }
    if (isEncryptedConfig(parsed)) {
      throw new Error('Diese Sicherung ist passwortgeschützt. Bitte über „Verschlüsselte Konfiguration importieren“ laden.');
    }
    return { data: this.decodeSecrets(parsed), encrypted: false, format: '' };
  }

  readSnapshot(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8');
    return this.decodeSnapshot(raw);
  }

  // Vorschau vor dem Wiederherstellen: Seiten, Tasten und Profile.
  previewSnapshot(filePath) {
    const decoded = this.readSnapshot(filePath);
    const source = decoded.data && typeof decoded.data === 'object' ? decoded.data : {};
    const deck = source.deck && typeof source.deck === 'object' ? source.deck : null;
    const pages = deck && Array.isArray(deck.pages) ? deck.pages.length : 0;
    const buttons = deck && Array.isArray(deck.pages)
      ? deck.pages.reduce((sum, page) => sum + (page && Array.isArray(page.buttons) ? page.buttons.length : 0), 0)
      : 0;
    return {
      encrypted: decoded.encrypted === true,
      format: decoded.format || '',
      data: decoded.data,
      summary: {
        profiles: Array.isArray(source.profiles) ? source.profiles.length : 0,
        pages,
        buttons,
        title: deck && deck.title ? String(deck.title).slice(0, 28) : '',
        version: Number(source.version) || 0
      }
    };
  }

  restoreSnapshot(filePath) {
    const decoded = this.readSnapshot(filePath);
    if (!decoded.data || typeof decoded.data !== 'object') throw new Error('Sicherung enthält keine Konfiguration.');
    this.replace(decoded.data);
    return { data: this.data, encrypted: decoded.encrypted === true };
  }

  rotatePin() {
    const pin = String(crypto.randomInt(100000, 1000000));
    this.data.server.pin = pin;
    this.save();
    return pin;
  }

  markScheduleRun(id, at = Date.now(), result = {}) {
    const schedule = (this.data.schedules || []).find((entry) => entry.id === id);
    if (!schedule) return false;
    schedule.lastRun = at;
    schedule.lastStatus = result.ok === false ? 'error' : 'ok';
    schedule.lastMessage = cleanText(result.message || result.error || '', 120);
    schedule.history = [...(Array.isArray(schedule.history) ? schedule.history : []), {
      at,
      ok: result.ok !== false,
      message: schedule.lastMessage
    }].slice(-10);
    this.save();
    return true;
  }

  auditChainFile() {
    return path.join(this.directory, 'audit-chain.json');
  }

  loadAuditChain() {
    this.auditChainError = '';
    this.auditFileMissing = false;
    this.auditLoaded = false;
    this.auditChain = [];
    this.auditCheckpoint = null;
    this.auditCheckpointMissing = false;
    this.auditDropped = 0;
    this.auditLegacy = false;
    this.auditTrimmed = false;
    try {
      const raw = JSON.parse(fs.readFileSync(this.auditChainFile(), 'utf8'));
      this.auditLoaded = true;
      if (Array.isArray(raw)) {
        // v1: nacktes Array. Kein Checkpoint, kein Anker – nur die Kette.
        this.auditChain = normalizeAuditChain(raw);
        this.auditLegacy = true;
      } else if (raw && typeof raw === 'object') {
        this.auditChain = normalizeAuditChain(Array.isArray(raw.entries) ? raw.entries : []);
        this.auditLegacy = Number(raw.version) !== AUDIT_CHAIN_VERSION;
        this.auditCheckpoint = normalizeAuditCheckpoint(raw.checkpoint);
        if (this.auditLegacy) {
          this.auditCheckpoint = null;
        } else if (!this.auditCheckpoint) {
          // v2 ohne Checkpoint: nicht stillschweigend neu ankern, sonst wäre
          // ein entfernter Anker nachträglich unsichtbar.
          this.auditCheckpointMissing = this.auditChain.length > 0;
        }
        if (this.auditCheckpoint) this.auditDropped = this.auditCheckpoint.dropped;
      } else {
        throw new Error('Ungültiges Audit-Format.');
      }
      this.auditTrimmed = this.auditDropped > 0
        || Boolean(this.auditCheckpoint && this.auditCheckpoint.firstPrevHash
          && this.auditCheckpoint.firstPrevHash !== AUDIT_GENESIS);
    } catch (error) {
      this.auditChain = [];
      this.auditLoaded = true;
      this.auditCheckpoint = null;
      this.auditCheckpointMissing = false;
      this.auditDropped = 0;
      this.auditTrimmed = false;
      if (error && error.code === 'ENOENT') {
        this.auditFileMissing = true;
      } else {
        this.auditChainError = String(error && error.message ? error.message : error);
      }
      return this.auditChain;
    }
    // Legacy-Migration: Eine v1-Kette, die nicht bei GENESIS beginnt, wurde
    // bereits gekürzt. Ab jetzt einen Anker setzen (dropped unbekannt = 0).
    if (this.auditLegacy && this.auditChain.length && this.auditChain[0].prevHash !== AUDIT_GENESIS) {
      this.auditDropped = 0;
      this.writeCheckpoint();
      try {
        this.saveAuditChain();
      } catch (error) {
        // Migration bleibt im Speicher; der nächste Append versucht es erneut.
      }
    }
    return this.auditChain;
  }

  saveAuditChain() {
    fs.mkdirSync(this.directory, { recursive: true });
    if (!this.auditCheckpoint || this.auditCheckpointMissing) this.writeCheckpoint();
    const file = this.auditChainFile();
    const temp = `${file}.tmp`;
    const payload = {
      version: AUDIT_CHAIN_VERSION,
      entries: this.auditChain,
      checkpoint: this.auditCheckpoint
    };
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, file);
    this.auditFileMissing = false;
    this.auditChainError = '';
  }

  // Baut den Checkpoint aus dem aktuellen Kettenanfang neu. `dropped` ist die
  // über die Lebenszeit der Kette verworfene Anzahl und überlebt Neustarts.
  writeCheckpoint() {
    const first = this.auditChain[0] || null;
    const checkpoint = {
      count: this.auditChain.length,
      dropped: Math.max(0, Math.floor(Number(this.auditDropped) || 0)),
      firstHash: first ? first.hash : '',
      firstPrevHash: first ? first.prevHash : '',
      at: Date.now(),
      anchor: '',
      mac: ''
    };
    checkpoint.anchor = auditCheckpointAnchor(checkpoint);
    const key = this.auditKeyBuffer();
    if (key) checkpoint.mac = auditCheckpointMac(key, checkpoint.anchor);
    this.auditCheckpoint = checkpoint;
    this.auditCheckpointMissing = false;
    this.auditTrimmed = checkpoint.dropped > 0
      || Boolean(checkpoint.firstPrevHash && checkpoint.firstPrevHash !== AUDIT_GENESIS);
    return checkpoint;
  }

  // Hängt einen Audit-Eintrag an die Hashkette an (max. 500 Einträge).
  appendAudit(kind, data) {
    const normalizedKind = AUDIT_KINDS.has(String(kind)) ? String(kind) : '';
    if (!normalizedKind) return null;
    if (!this.auditLoaded) this.loadAuditChain();
    if (!Array.isArray(this.auditChain)) this.auditChain = [];
    const payload = data && typeof data === 'object' ? data : {};
    const at = clampInt(payload.at, 0, Number.MAX_SAFE_INTEGER, Date.now());
    const dataHash = sha256Hex(canonicalJson(payload));
    const prevHash = this.auditChain.length ? this.auditChain[this.auditChain.length - 1].hash : AUDIT_GENESIS;
    const hash = auditEntryHash(prevHash, at, normalizedKind, dataHash);
    const entry = { at, kind: normalizedKind, dataHash, prevHash, hash };
    this.auditChain.push(entry);
    if (this.auditChain.length > AUDIT_CHAIN_MAX) {
      // Beim Trimmen beginnt die verifiable Kette nicht mehr bei GENESIS.
      // `dropped` und der Anker halten das dauerhaft fest.
      const over = this.auditChain.length - AUDIT_CHAIN_MAX;
      this.auditChain = this.auditChain.slice(-AUDIT_CHAIN_MAX);
      this.auditDropped += over;
    }
    this.writeCheckpoint();
    try {
      this.saveAuditChain();
    } catch (error) {
      // Die Kette bleibt im Speicher nutzbar, auch wenn die Datei gesperrt ist.
    }
    return { ...entry };
  }

  verifyAuditChain() {
    if (!this.auditLoaded) this.loadAuditChain();
    const chain = Array.isArray(this.auditChain) ? this.auditChain : [];
    const checkpoint = this.auditCheckpoint && typeof this.auditCheckpoint === 'object'
      ? this.auditCheckpoint
      : null;
    const key = this.auditKeyBuffer();
    let macVerified = null;
    const fail = (reason, brokenAt = 0) => ({
      ok: false,
      count: chain.length,
      brokenAt,
      checkpoint: Boolean(checkpoint),
      macVerified,
      reason
    });
    if (this.auditChainError) return fail('unreadable');
    if (this.auditCheckpointMissing) return fail('checkpoint');
    if (checkpoint) {
      if (checkpoint.count !== chain.length) return fail('checkpoint');
      if (!chain.length) {
        if (checkpoint.count > 0 || checkpoint.dropped > 0) return fail('checkpoint');
      } else {
        if (checkpoint.firstHash !== chain[0].hash || checkpoint.firstPrevHash !== chain[0].prevHash) {
          return fail('checkpoint');
        }
        if (checkpoint.dropped > 0 && chain[0].prevHash === AUDIT_GENESIS) return fail('checkpoint');
      }
      if (!SHA256_HEX.test(checkpoint.anchor || '') || auditCheckpointAnchor(checkpoint) !== checkpoint.anchor) {
        return fail('checkpoint');
      }
      if (checkpoint.mac) {
        if (!SHA256_HEX.test(checkpoint.mac)) return fail('checkpoint-mac');
        if (key) {
          macVerified = hexEqual(auditCheckpointMac(key, checkpoint.anchor), checkpoint.mac);
          if (!macVerified) return fail('checkpoint-mac');
        } else {
          // Ohne Schlüssel (z. B. anderer Rechner) bleibt der MAC unprüfbar.
          macVerified = false;
        }
      }
    }
    let previous = null;
    for (let index = 0; index < chain.length; index += 1) {
      const entry = chain[index];
      if (!entry || !entry.at || !AUDIT_KINDS.has(entry.kind)
        || !SHA256_HEX.test(entry.dataHash) || !SHA256_HEX.test(entry.prevHash) || !SHA256_HEX.test(entry.hash)) {
        return fail('chain', index);
      }
      if (previous && entry.prevHash !== previous.hash) {
        return fail('chain', index);
      }
      if (auditEntryHash(entry.prevHash, entry.at, entry.kind, entry.dataHash) !== entry.hash) {
        return fail('chain', index);
      }
      previous = entry;
    }
    return {
      ok: true,
      count: chain.length,
      brokenAt: null,
      checkpoint: Boolean(checkpoint),
      macVerified,
      reason: ''
    };
  }

  // Status für UI/Doctor: nur Zähler und Integrität, keine Audit-Daten.
  // Fehlende oder unlesbare audit-chain.json gilt bewusst als `corrupt`:
  // eine leere, aber vorhandene Kette ist dagegen gültig.
  auditStatus() {
    if (!this.auditLoaded) this.loadAuditChain();
    const verification = this.verifyAuditChain();
    let status = 'ok';
    let reason = '';
    if (this.auditFileMissing === true) {
      status = 'corrupt';
      reason = 'missing';
    } else if (this.auditChainError) {
      status = 'corrupt';
      reason = 'unreadable';
    } else if (!verification.ok) {
      status = 'corrupt';
      reason = verification.reason || 'chain';
    }
    const checkpoint = this.auditCheckpoint && typeof this.auditCheckpoint === 'object'
      ? this.auditCheckpoint
      : null;
    const key = this.auditKeyBuffer();
    let anchored = 'none';
    if (checkpoint) anchored = checkpoint.mac ? (key ? 'hmac' : 'hash') : 'hash';
    else if (verification.count > 0) anchored = 'hash';
    return {
      ok: status === 'ok',
      count: verification.count,
      brokenAt: verification.brokenAt,
      status,
      reason,
      trimmed: this.auditTrimmed === true,
      dropped: checkpoint ? checkpoint.dropped : Math.max(0, Math.floor(Number(this.auditDropped) || 0)),
      checkpointAt: checkpoint ? checkpoint.at : 0,
      anchored,
      macVerified: verification.macVerified
    };
  }

  // Nur Hashes und Metadaten (keine Nutzdaten) für extern prüfbare Exporte.
  auditExport() {
    if (!this.auditLoaded) this.loadAuditChain();
    const entries = Array.isArray(this.auditChain) ? this.auditChain : [];
    return {
      status: this.auditStatus(),
      checkpoint: this.auditCheckpoint ? { ...this.auditCheckpoint } : null,
      entries: entries.map((entry) => ({ ...entry }))
    };
  }

  addPairAudit(entry) {
    if (!entry || typeof entry !== 'object') return;
    const list = Array.isArray(this.data.server.pairAudit) ? this.data.server.pairAudit : [];
    const record = {
      at: Number(entry.at) || Date.now(),
      ip: cleanLine(entry.ip, 64),
      name: cleanText(entry.name, 32),
      consoleId: String(entry.consoleId || '').toLowerCase().slice(0, 32),
      result: ['success', 'denied', 'invalid', 'expired'].includes(String(entry.result)) ? String(entry.result) : 'invalid'
    };
    list.push(record);
    this.data.server.pairAudit = list.slice(-100);
    this.save();
    try {
      this.appendAudit('pair', record);
    } catch (error) {
      // Pair-Audit bleibt funktionsfähig, auch wenn die Kette nicht schreibbar ist.
    }
  }
}

module.exports = {
  ConfigStore,
  cleanConfig,
  cleanDeck,
  cleanDeviceGroups,
  cleanText,
  cleanLine,
  cleanPersistedWebhooks,
  csvCell,
  isolatedProfileDir,
  cleanupProfileDir,
  rotateLogFile,
  appendLogFile,
  canonicalJson,
  sha256Hex,
  auditEntryHash,
  normalizeAuditChain,
  normalizeAuditCheckpoint,
  auditCheckpointAnchor,
  auditCheckpointMac,
  formatCrashReport,
  writeCrashInfo,
  installCrashWatchdog,
  AUDIT_CHAIN_MAX,
  AUDIT_CHAIN_VERSION,
  AUDIT_GENESIS
};
