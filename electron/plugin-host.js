'use strict';

// Lokale Plugins für Vita Deck.
//
// Seit Welle 2A läuft Plugin-Code ausschließlich in einem eigenen Prozess
// (`electron/plugin-runner.js`, Electron `utilityProcess` bzw. im
// Node-Testbetrieb `child_process.fork`). Der Hauptprozess liest keine
// Plugin-Dateien per `require` und bleibt bei Abstürzen, Endlosschleifen
// und Zeitüberschreitungen handlungsfähig. Die Prozess-Isolation dient der
// Verfügbarkeit, nicht als Vertraulichkeitsgrenze.
//
// Standardmäßig werden nur signierte Plugins vertrauter Publisher geladen.
// Die Signatur liegt in `<plugin.js>.manifest.json` und bindet über
// `moduleHash` (SHA-256 der Plugin-Datei) auch den Code. Unsignierte
// Plugins werden nur mit `ui.pluginsAllowUnsigned` ausgeführt.
//
// Katalog: `<catalogDir>/<plugin-id>/<version>/…` wird über ein Staging-
// Verzeichnis nach `plugins/<plugin-id>/` installiert. IDs und Versionen
// werden streng validiert, Symlinks übersprungen und jeder Zielpfad gegen
// Path-Traversal geprüft.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  PERMISSIONS,
  cleanText,
  cleanRuntime,
  manifestProjection,
  canonicalManifest,
  insideDirectory,
  MAX_PLUGIN_MEMORY,
  MAX_PLUGIN_STACK
} = require('./plugin-runner');

const MAX_PLUGIN_LOGS = 50;
const MAX_PLUGIN_FILE_BYTES = 1024 * 1024;
const MAX_CATALOG_FILES = 64;
const MAX_CATALOG_FILE_BYTES = 2 * 1024 * 1024;
const MAX_CATALOG_DEPTH = 4;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:[-+][0-9A-Za-z.-]{1,32})?$/;
const REGISTRY_FILE = 'plugin-registry.json';

const BRIDGE_PATHS = new Set([
  '/summary', '/dashboard', '/status', '/inventory', '/weekly', '/xur',
  '/priorities', '/loadouts', '/loadout', '/checklist', '/materials',
  '/currencies', '/postmaster', '/reset', '/version', '/commands',
  '/activities', '/nightfall', '/season', '/crafting', '/vendors', '/items',
  '/health'
]);

function cleanId(value) {
  const id = cleanText(value, 32).toLowerCase();
  return ID_PATTERN.test(id) ? id : '';
}

function cleanVersion(value) {
  const text = String(value == null ? '' : value).trim().replace(/^v/i, '');
  return VERSION_PATTERN.test(text) ? text : '';
}

// Registry-Pfade sind relativ zum Plugin-Ordner. Erlaubt sind flache
// Dateien (`demo.js`) und Unterordner (`catplug/catplug.js`), aber keine
// absoluten Pfade oder `..`-Segmente.
function cleanRegistryFile(value) {
  const text = String(value == null ? '' : value).replace(/\\/g, '/');
  if (!text || text.length > 160 || path.isAbsolute(text)) return '';
  const parts = text.split('/');
  if (parts.length > 3 || parts.some((part) => !part || part === '.' || part === '..')) return '';
  const name = parts[parts.length - 1];
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.js$/i.test(name) || name.startsWith('_')) return '';
  if (parts.length > 1 && !/^[a-z0-9][a-z0-9_-]{1,31}$/i.test(parts[0])) return '';
  return text;
}

// Manifest-Permissions einsammeln. Unbekannte Einträge werden ignoriert.
function cleanPermissions(input) {
  if (!Array.isArray(input)) return [];
  const result = [];
  for (const entry of input.slice(0, 16)) {
    const value = String(entry == null ? '' : entry).trim().toLowerCase();
    if (PERMISSIONS.includes(value) && !result.includes(value)) result.push(value);
  }
  return result;
}

// Ohne Manifest-Angabe bleibt der bisherige Brückenzugriff erhalten,
// Netzwerk und Dateien sind dann gesperrt. `network-private` ist ein
// ausdrückliches Opt-in für Loopback/private Ziele und setzt `network`
// voraus; ohne `network` bleibt `ctx.fetch` komplett gesperrt.
function capabilities(permissions, declared) {
  return {
    network: permissions.includes('network'),
    files: permissions.includes('files'),
    bridge: declared ? permissions.includes('bridge') : true,
    'network-private': permissions.includes('network-private')
  };
}

const CONSENT_REQUIRED_TEXT = 'Berechtigungen wurden noch nicht bestätigt.';

function samePermissionSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const a = left.slice().sort();
  const b = right.slice().sort();
  return a.every((value, index) => value === b[index]);
}

// Zustimmung zu deklarierten Permissions. `record` ist der gespeicherte
// Consent-Eintrag (`{ permissions, declared, at, moduleHash, publisher }`)
// oder null.
//
// Regeln:
// - Nichts deklariert ⇒ nichts zu bestätigen (Legacy-Plugins ohne
//   `permissions`-Array behalten ihr bisheriges Verhalten).
// - Ein Record gilt für die Rechte-Menge, die er bei der Zustimmung gesehen
//   hat (`declared`, bei Alt-Records `permissions`). Weicht sie von der
//   aktuellen Deklaration ab – oder ändert sich bei unsignierten Plugins der
//   `moduleHash` –, wird erneut gefragt (fail closed).
// - Sonst ist die in `permissions` gespeicherte Teilmenge gültig: erlaubte
//   Rechte werden gewährt, nicht erlaubte bleiben gesperrt und gelten als
//   ausdrücklich abgelehnt.
// - Eine leere Zustimmung (`permissions: []`) ist eine bewusste Ablehnung:
//   entschieden, das Plugin lädt ohne Capabilities.
// - Bei signierten+vertrauten Plugins deckt Signatur+Trust den Code ab;
//   dort löst nur eine geänderte Rechte-Menge eine erneute Frage aus.
function evaluateConsent(declared, record, options = {}) {
  const permissions = Array.isArray(declared) ? declared.slice() : [];
  const trusted = options.trusted === true;
  const actualHash = String(options.actualHash || '').toLowerCase();
  if (!permissions.length) {
    return { required: false, stale: false, at: '', granted: [], previous: [], pending: [], denied: [] };
  }
  if (!record || !Array.isArray(record.permissions)) {
    return {
      required: true,
      stale: Boolean(record),
      at: record && typeof record.at === 'string' ? record.at : '',
      granted: [],
      previous: [],
      pending: permissions.slice(),
      denied: []
    };
  }
  const at = typeof record.at === 'string' ? record.at : '';
  const granted = cleanPermissions(record.permissions).filter((permission) => permissions.includes(permission));
  const recordDeclared = cleanPermissions(
    Array.isArray(record.declared) ? record.declared : record.permissions
  );
  const setChanged = !samePermissionSet(recordDeclared, permissions);
  const hashMismatch = !trusted && String(record.moduleHash || '').toLowerCase() !== actualHash;
  if (setChanged || hashMismatch) {
    // Fail closed: nichts wird ohne neue Zustimmung gewährt. `previous` hält
    // fest, was der Record bisher erlaubt hatte (für den Dialog), `pending`
    // nennt nur, was noch nicht erlaubt war; `denied` markiert die früher
    // ausdrücklich abgelehnten Rechte.
    return {
      required: true,
      stale: true,
      at,
      granted: [],
      previous: granted,
      pending: permissions.filter((permission) => !granted.includes(permission)),
      denied: recordDeclared.filter((permission) =>
        permissions.includes(permission) && !granted.includes(permission)
      )
    };
  }
  const pending = permissions.filter((permission) => !granted.includes(permission));
  return { required: false, stale: false, at, granted, previous: granted, pending, denied: pending.slice() };
}

// Runtime-Politik:
// - `quickjs` ist immer erlaubt (Default für unsignierte/untrusted Plugins).
// - `node` nur für signierte UND vertraute Plugins.
// - Ohne Angabe: vertraute Plugins bleiben auf dem bisherigen Node-Pfad
//   (Kompatibilität), alles andere läuft in QuickJS.
// - Ein ausdrücklich angefordertes, aber nicht erlaubtes `node` wird
//   blockiert; es gibt keinen stillen Node-Fallback.
function runtimeDecision(manifest, evaluation) {
  const raw = manifest && manifest.runtime;
  const requested = cleanRuntime(raw);
  const declared = raw != null && String(raw).trim() !== '';
  if (declared && !requested) {
    return { ok: false, error: 'runtime muss "quickjs" oder "node" sein.' };
  }
  const trusted = evaluation && evaluation.signed === true && evaluation.trusted === true;
  if (requested === 'node') {
    if (!trusted) {
      return {
        ok: false,
        error: 'runtime "node" ist nur für signierte und vertraute Plugins erlaubt; bitte runtime "quickjs" verwenden.'
      };
    }
    return { ok: true, runtime: 'node' };
  }
  if (requested === 'quickjs') return { ok: true, runtime: 'quickjs' };
  return { ok: true, runtime: trusted ? 'node' : 'quickjs' };
}

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function compareVersions(a, b) {
  const parse = (value) => {
    const text = String(value || '').replace(/^v/i, '').split('+')[0];
    const [core, pre = ''] = text.split('-');
    const parts = core.split('.').map((entry) => clampInt(entry, 0, 999999, 0));
    return { parts, pre };
  };
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.parts.length, right.parts.length); index += 1) {
    const l = left.parts[index] || 0;
    const r = right.parts[index] || 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  // Vorabversionen sind kleiner als die finale Version.
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre > right.pre ? 1 : -1;
}

function decodeSignature(value) {
  const text = String(value || '').trim();
  if (/^[0-9a-f]{128}$/i.test(text)) return Buffer.from(text, 'hex');
  const buffer = Buffer.from(text, 'base64');
  if (!buffer.length) throw new Error('Signatur ist leer.');
  return buffer;
}

function normalizePublicKey(value) {
  const pem = String(value || '').trim();
  if (!pem || pem.length > 4000 || !/-----BEGIN PUBLIC KEY-----/.test(pem)) {
    throw new Error('Public-Key muss ein PEM im Format "BEGIN PUBLIC KEY" sein.');
  }
  const key = crypto.createPublicKey(pem);
  if (key.asymmetricKeyType && key.asymmetricKeyType !== 'ed25519') {
    throw new Error('Nur Ed25519-Public-Keys werden unterstützt.');
  }
  return key.export({ type: 'spki', format: 'pem' }).trim();
}

function validateTrust(publisher, publicKey) {
  const id = cleanId(publisher);
  if (!id) return { ok: false, error: 'Publisher-ID ungültig (a-z, 0-9, -, _; 2–32 Zeichen).' };
  try {
    const pem = normalizePublicKey(publicKey);
    return { ok: true, publisher: id, publicKey: pem };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : 'Public-Key ungültig.' };
  }
}

// Signaturstatus eines Manifests. `signed` bedeutet: eine Signatur ist
// vorhanden. `trusted` nur, wenn der Publisher im Trust-Store liegt, der
// `moduleHash` zur tatsächlichen Datei passt und die Ed25519-Signatur über
// das kanonische Manifest gültig ist.
function verifyManifestSignature(manifest, trustedPublishers, actualHash) {
  const source = manifest && typeof manifest === 'object' ? manifest : {};
  const projection = manifestProjection(source);
  const signature = String(source.signature || '').trim();
  const publisher = projection.publisher;
  if (!signature) {
    return { signed: false, trusted: false, publisher, warning: 'Plugin ist nicht signiert.' };
  }
  if (!/^[0-9a-f]{64}$/i.test(projection.moduleHash)) {
    return { signed: true, trusted: false, publisher, error: 'Signatur ohne gültigen moduleHash (SHA-256 der Plugin-Datei).' };
  }
  if (actualHash && projection.moduleHash !== String(actualHash).toLowerCase()) {
    return { signed: true, trusted: false, publisher, error: 'moduleHash stimmt nicht mit der Plugin-Datei überein.' };
  }
  if (!publisher) {
    return { signed: true, trusted: false, publisher: '', error: 'Signatur ohne gültigen Publisher.' };
  }
  const store = trustedPublishers && typeof trustedPublishers === 'object' ? trustedPublishers : {};
  const publicKey = store[publisher];
  if (!publicKey) {
    return { signed: true, trusted: false, publisher, error: `Publisher ${publisher} ist nicht vertraut.` };
  }
  try {
    const data = Buffer.from(canonicalManifest(source), 'utf8');
    const valid = crypto.verify(null, data, publicKey, decodeSignature(signature));
    if (!valid) return { signed: true, trusted: false, publisher, error: 'Signatur ist ungültig.' };
    return { signed: true, trusted: true, publisher };
  } catch (error) {
    return {
      signed: true,
      trusted: false,
      publisher,
      error: `Signatur ist ungültig: ${error && error.message ? error.message : 'Prüfung fehlgeschlagen'}`
    };
  }
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// Liest den ersten String-Wert eines Manifest-Feldes aus dem Quelltext,
// ohne Plugin-Code auszuführen. Reicht für die Metadaten-Anzeige und die
// Entscheidung, ob ein Plugin überhaupt einen Runner starten darf.
function readQuotedValue(source, key) {
  const pattern = new RegExp(`(?:^|[,{;\\s])${key}\\s*:\\s*`, 'g');
  let match;
  while ((match = pattern.exec(source))) {
    const start = match.index + match[0].length;
    const quote = source[start];
    if (quote !== '\'' && quote !== '"' && quote !== '`') continue;
    let value = '';
    for (let index = start + 1; index < source.length; index += 1) {
      const char = source[index];
      if (char === '\\') {
        value += source[index + 1] || '';
        index += 1;
        continue;
      }
      if (char === quote) return value;
      value += char;
    }
  }
  return '';
}

function extractInlineManifest(source, fallbackId) {
  const actionsAt = source.search(/\bactions\s*:/);
  const region = actionsAt > 0 ? source.slice(0, actionsAt) : source;
  const fields = {};
  for (const key of ['id', 'name', 'version', 'description', 'publisher', 'signature', 'moduleHash', 'runtime']) {
    fields[key] = readQuotedValue(region, key);
  }
  const permissionsFound = /\bpermissions\s*:/.test(region);
  const permissions = [];
  const permissionBlock = region.match(/\bpermissions\s*:\s*\[([\s\S]*?)\]/);
  if (permissionBlock) {
    for (const match of permissionBlock[1].matchAll(/['"]([^'"]+)['"]/g)) permissions.push(match[1]);
  }
  return {
    manifest: {
      id: fields.id,
      name: fields.name,
      version: fields.version,
      description: fields.description,
      publisher: fields.publisher,
      permissions,
      moduleHash: fields.moduleHash,
      signature: fields.signature,
      runtime: fields.runtime
    },
    declaredPermissions: permissionsFound,
    fallbackId
  };
}

function isBridgeRequestAllowed(requestPath, options) {
  const raw = String(requestPath == null ? '' : requestPath).trim();
  if (!raw.startsWith('/') || raw.startsWith('//')) return false;
  const method = String((options && options.method) || 'GET').toUpperCase();
  if (method !== 'GET') return false;
  const pathname = raw.split('?')[0].split('#')[0];
  if (BRIDGE_PATHS.has(pathname)) return true;
  return /^\/item\/[A-Za-z0-9_.:-]{1,80}$/.test(pathname);
}

const RUNNER_PATH = path.join(__dirname, 'plugin-runner.js');

function spawnTransport() {
  let utilityProcess = null;
  try {
    const electron = require('electron');
    if (electron && electron.utilityProcess && typeof electron.utilityProcess.fork === 'function') {
      utilityProcess = electron.utilityProcess;
    }
  } catch (error) {
    utilityProcess = null;
  }
  if (utilityProcess) {
    try {
      const child = utilityProcess.fork(RUNNER_PATH, [], {
        serviceName: 'Vita Deck Plugin',
        stdio: 'ignore'
      });
      return {
        kind: 'utilityProcess',
        child,
        send: (message) => child.postMessage(message),
        kill: () => child.kill()
      };
    } catch (error) {
      // Fallback auf child_process.fork (z. B. wenn utilityProcess im
      // Paket keine asar-Datei starten kann).
    }
  }
  const { fork } = require('node:child_process');
  const child = fork(RUNNER_PATH, [], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true
  });
  try { child.unref(); } catch (error) { /* egal */ }
  try { if (child.channel && typeof child.channel.unref === 'function') child.channel.unref(); } catch (error) { /* egal */ }
  return {
    kind: 'fork',
    child,
    send: (message) => child.send(message),
    kill: () => child.kill()
  };
}

class PluginRuntime {
  constructor(host, file) {
    this.host = host;
    this.file = file;
    this.plugin = null;
    this.kind = '';
    this.alive = false;
    this.ready = false;
    this.intentional = false;
    this.sequence = 0;
    this.pendingRuns = new Map();
    this.transport = null;
    this.loadTimer = null;
  }

  start(loadOptions = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        if (this.loadTimer) clearTimeout(this.loadTimer);
        this.loadTimer = null;
        if (error) reject(error);
        else resolve(value);
      };
      this.pendingLoad = { resolve: (value) => finish(null, value), reject: (error) => finish(error) };
      try {
        this.transport = spawnTransport();
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      this.kind = this.transport.kind;
      this.alive = true;
      this.transport.child.on('message', (message) => this.handleMessage(message));
      this.transport.child.on('exit', (code) => this.handleExit(code));
      this.transport.child.on('error', (error) => this.handleError(error));
      this.loadTimer = setTimeout(() => {
        this.kill();
        finish(new Error(`Plugin-Laden überschritt ${this.host.loadTimeout} ms.`));
      }, this.host.loadTimeout);
      try {
        this.send({
          type: 'load',
          dir: this.host.dir,
          file: this.file,
          id: cleanText(loadOptions.id, 32),
          name: cleanText(loadOptions.name, 48),
          runtime: loadOptions.runtime === 'node' ? 'node' : 'quickjs',
          memoryLimit: loadOptions.memoryLimit,
          stackLimit: loadOptions.stackLimit,
          actionTimeout: this.host.actionTimeout,
          permissions: Array.isArray(loadOptions.permissions) ? loadOptions.permissions : [],
          declaredPermissions: loadOptions.declaredPermissions === true
        });
      } catch (error) {
        this.kill();
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  send(message) {
    if (!this.alive || !this.transport) throw new Error('Plugin-Prozess ist nicht erreichbar.');
    this.transport.send(message);
  }

  handleMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'loaded') {
      this.ready = true;
      if (this.pendingLoad) {
        const pending = this.pendingLoad;
        this.pendingLoad = null;
        pending.resolve(message);
      }
      return;
    }
    if (message.type === 'load-error') {
      if (this.pendingLoad) {
        const pending = this.pendingLoad;
        this.pendingLoad = null;
        pending.reject(new Error(message.error || 'Plugin konnte nicht geladen werden.'));
      }
      return;
    }
    if (message.type === 'result') {
      const pending = this.pendingRuns.get(message.runId);
      if (!pending) return;
      this.pendingRuns.delete(message.runId);
      clearTimeout(pending.timer);
      this.host.unregisterRunContext(message.runId);
      pending.resolve({
        ok: message.ok !== false,
        message: cleanText(message.message, 160),
        error: cleanText(message.error, 200),
        thrown: message.thrown === true
      });
      return;
    }
    if (message.type === 'request') {
      this.host.handleRuntimeRequest(this, message);
      return;
    }
    if (message.type === 'log') {
      this.host.handleRuntimeLog(this, message);
      return;
    }
    if (message.type === 'notify') {
      this.host.handleRuntimeNotify(this, message);
      return;
    }
    if (message.type === 'toast') {
      this.host.handleRuntimeToast(this, message);
      return;
    }
    if (message.type === 'view') {
      this.host.handleRuntimeView(this, message);
      return;
    }
    if (message.type === 'fatal') {
      if (!this.intentional) this.fail(message.error);
    }
  }

  fail(errorMessage) {
    const message = cleanText(errorMessage || 'Plugin-Prozess meldet einen Fehler.', 200);
    if (this.pendingLoad) {
      const pending = this.pendingLoad;
      this.pendingLoad = null;
      pending.reject(new Error(message));
    }
    for (const [runId, pending] of this.pendingRuns) {
      clearTimeout(pending.timer);
      this.pendingRuns.delete(runId);
      this.host.unregisterRunContext(runId);
      pending.reject(new Error(message));
    }
    this.host.handleRuntimeFatal(this, message);
    if (this.plugin) this.plugin.loaded = false;
    this.kill();
  }

  handleExit(code) {
    this.alive = false;
    this.ready = false;
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    if (this.pendingLoad) {
      const pending = this.pendingLoad;
      this.pendingLoad = null;
      pending.reject(new Error(`Plugin-Prozess wurde beendet (Code ${code}).`));
    }
    for (const [runId, pending] of this.pendingRuns) {
      clearTimeout(pending.timer);
      this.pendingRuns.delete(runId);
      this.host.unregisterRunContext(runId);
      pending.reject(new Error(`Plugin-Prozess wurde beendet (Code ${code}).`));
    }
    if (!this.intentional) this.host.handleRuntimeExit(this, code);
  }

  handleError(error) {
    if (this.intentional) return;
    this.fail(error && error.message ? error.message : String(error));
  }

  run(actionKey, runContext, capabilitiesValue, callbacks) {
    return new Promise((resolve, reject) => {
      if (!this.alive || !this.ready) {
        reject(new Error('Plugin ist nicht geladen.'));
        return;
      }
      this.sequence += 1;
      const runId = `run_${Date.now()}_${this.sequence}`;
      const timer = setTimeout(() => {
        this.pendingRuns.delete(runId);
        this.host.unregisterRunContext(runId);
        this.host.handleRuntimeTimeout(this, runId);
        this.kill();
        reject(new Error(`Zeitüberschreitung nach ${this.host.actionTimeout} ms.`));
      }, this.host.actionTimeout);
      this.pendingRuns.set(runId, { resolve, reject, timer });
      this.host.registerRunContext(runId, callbacks);
      try {
        this.send({
          type: 'run',
          runId,
          actionKey,
          payload: runContext && runContext.payload !== undefined ? runContext.payload : null,
          capabilities: capabilitiesValue,
          context: {
            sourceIp: cleanText(runContext && runContext.sourceIp, 64),
            button: runContext && runContext.button && typeof runContext.button === 'object' ? runContext.button : null
          }
        });
      } catch (error) {
        clearTimeout(timer);
        this.pendingRuns.delete(runId);
        this.host.unregisterRunContext(runId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  kill() {
    this.intentional = true;
    this.alive = false;
    this.ready = false;
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    for (const [runId, pending] of this.pendingRuns) {
      clearTimeout(pending.timer);
      this.pendingRuns.delete(runId);
      this.host.unregisterRunContext(runId);
      pending.reject(new Error('Plugin wurde beendet.'));
    }
    if (this.pendingLoad) {
      const pending = this.pendingLoad;
      this.pendingLoad = null;
      pending.reject(new Error('Plugin wurde beendet.'));
    }
    if (this.transport) {
      try { this.transport.kill(); } catch (error) { /* bereits beendet */ }
      this.transport = null;
    }
  }
}

class PluginHost {
  constructor(options = {}) {
    this.dir = typeof options.dir === 'string' ? options.dir : '';
    this.catalogDir = typeof options.catalogDir === 'string' ? options.catalogDir : '';
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.plugins = [];
    this.errors = [];
    this.disabled = new Set();
    this.registry = new Map();
    this.runContexts = new Map();
    this.sandbox = '';
    this.catalogCache = null;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.loadTimeout = clampInt(options.loadTimeout, 1000, 120000, 10000);
    this.actionTimeout = clampInt(options.actionTimeout, 100, 120000, 5000);
    this.memoryLimit = clampInt(options.memoryLimit, 1024 * 1024, 256 * 1024 * 1024, MAX_PLUGIN_MEMORY);
    this.stackLimit = clampInt(options.stackLimit, 64 * 1024, 16 * 1024 * 1024, MAX_PLUGIN_STACK);
    const allowUnsigned = options.allowUnsigned;
    this.getAllowUnsigned = typeof allowUnsigned === 'function'
      ? allowUnsigned
      : () => allowUnsigned === true;
    const trusted = options.trustedPublishers;
    this.getTrustedPublishers = typeof trusted === 'function'
      ? trusted
      : () => (trusted && typeof trusted === 'object' ? trusted : {});
    // Zustimmungen liegen im Config-Store (`ui.pluginConsent`). Ohne
    // Provider bleibt die Zustimmungsprüfung aus (Legacy-Aufrufer, Tests);
    // die App übergibt sie immer.
    const consent = options.consent;
    this.consentEnabled = typeof consent === 'function' ||
      Boolean(consent && typeof consent === 'object' && !Array.isArray(consent));
    this.getConsent = typeof consent === 'function'
      ? consent
      : () => (consent && typeof consent === 'object' && !Array.isArray(consent) ? consent : {});
    this.onConsent = typeof options.onConsent === 'function' ? options.onConsent : null;
    if (Array.isArray(options.disabled)) {
      for (const entry of options.disabled) {
        const id = cleanId(entry);
        if (id) this.disabled.add(id);
      }
    }
    this.registry = this.readRegistry();
  }

  ensureDir() {
    if (!this.dir) return false;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      return true;
    } catch (error) {
      return false;
    }
  }

  registryFile() {
    return this.dir ? path.join(this.dir, REGISTRY_FILE) : '';
  }

  readRegistry() {
    const map = new Map();
    const file = this.registryFile();
    if (!file) return map;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return map;
      for (const [key, value] of Object.entries(parsed)) {
        const id = cleanId(key);
        if (!id) continue;
        const entry = value && typeof value === 'object' ? value : {};
        const fileName = cleanRegistryFile(entry.file);
        if (!fileName) continue;
        const files = (Array.isArray(entry.files) ? entry.files.slice(0, MAX_CATALOG_FILES) : [])
          .map((file) => cleanRegistryFile(file))
          .filter(Boolean);
        map.set(id, {
          file: fileName,
          name: cleanText(entry.name, 48) || id,
          version: cleanText(entry.version, 20) || '1.0.0',
          files: files.length ? files : [fileName]
        });
      }
    } catch (error) {
      // Ohne Registry wird beim ersten Start über den Dateinamen zugeordnet.
    }
    return map;
  }

  writeRegistry() {
    const file = this.registryFile();
    if (!file) return;
    try {
      const plain = {};
      for (const [id, meta] of this.registry) plain[id] = meta;
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(plain, null, 2)}\n`, 'utf8');
    } catch (error) {
      // Die Registry ist eine Optimierung, kein Muss.
    }
  }

  registryForFile(file) {
    const target = String(file || '').replace(/\\/g, '/');
    for (const [id, meta] of this.registry) {
      if (meta.file === target) return { id, file: meta.file, name: meta.name, version: meta.version, files: meta.files };
    }
    const base = path.basename(target);
    const fallback = cleanId(base.replace(/\.js$/i, ''));
    return fallback ? { id: fallback, file: target, name: fallback, version: '', files: [target] } : null;
  }

  registryForId(id) {
    const meta = this.registry.get(id);
    if (meta) {
      try {
        if (fs.existsSync(path.join(this.dir, meta.file))) return { ...meta };
      } catch (error) { /* nächster Versuch */ }
    }
    for (const fallback of [`${id}.js`, `${id}/${id}.js`]) {
      try {
        if (fs.existsSync(path.join(this.dir, fallback))) {
          return { file: fallback, name: id, version: '', files: [fallback] };
        }
      } catch (error) { /* keine Datei */ }
    }
    return null;
  }

  placeholder(id, file, meta) {
    return {
      id,
      name: (meta && meta.name) || id,
      version: (meta && meta.version) || '1.0.0',
      description: '',
      file: file || '',
      publisher: '',
      permissions: [],
      declaredPermissions: true,
      grantedPermissions: [],
      pendingPermissions: [],
      consentDenied: [],
      consentPreviousPermissions: [],
      consentRequired: false,
      consentAt: '',
      consentStale: false,
      moduleHash: '',
      caps: { network: false, files: false, bridge: false, 'network-private': false },
      actions: [],
      enabled: false,
      loaded: false,
      signed: false,
      trusted: false,
      warning: '',
      blocked: false,
      lastError: '',
      logs: [],
      runtimeKind: null,
      sandbox: '',
      memoryLimit: 0,
      runtime: null
    };
  }

  killAll() {
    for (const plugin of this.plugins) {
      if (plugin && plugin.runtime) {
        try { plugin.runtime.kill(); } catch (error) { /* egal */ }
        plugin.runtime = null;
      }
    }
    this.runContexts.clear();
  }

  // Dateien, die als Plugin-Einstieg gelten: flache `.js`-Dateien und
  // Katalog-Installationen in `plugins/<id>/<id>.js`. Staging-/Backup-
  // Ordner (führender Punkt) werden ignoriert.
  scanPluginFiles() {
    const files = [];
    let entries = [];
    try {
      entries = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch (error) {
      return files;
    }
    for (const entry of entries) {
      if (entry.isFile() && /\.js$/i.test(entry.name) && !entry.name.startsWith('_')) {
        files.push(entry.name);
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
      const id = cleanId(entry.name);
      if (!id) continue;
      const registryMeta = this.registry.get(id);
      if (registryMeta && registryMeta.file.startsWith(`${entry.name}/`)) {
        const candidate = registryMeta.file;
        const full = insideDirectory(this.dir, candidate);
        if (full && fs.existsSync(full)) {
          files.push(candidate);
          continue;
        }
      }
      const preferred = cleanRegistryFile(`${entry.name}/${entry.name}.js`);
      const preferredFull = preferred ? insideDirectory(this.dir, preferred) : '';
      if (preferredFull && fs.existsSync(preferredFull)) {
        files.push(preferred);
        continue;
      }
      try {
        const nested = fs.readdirSync(path.join(this.dir, entry.name), { withFileTypes: true })
          .filter((item) => item.isFile() && /\.js$/i.test(item.name) && !item.name.startsWith('_'))
          .map((item) => `${entry.name}/${item.name}`);
        if (nested.length === 1) files.push(nested[0]);
      } catch (error) { /* überspringen */ }
    }
    return [...new Set(files)].sort();
  }

  evaluateStatic(manifest, actualHash, sidecarError) {
    const signed = Boolean(manifest.signature);
    if (sidecarError) {
      return { signed, trusted: false, allowed: false, publisher: manifest.publisher, error: sidecarError };
    }
    const verification = verifyManifestSignature(manifest, this.getTrustedPublishers(), actualHash);
    if (!signed) {
      if (this.getAllowUnsigned()) {
        return {
          signed: false,
          trusted: false,
          allowed: true,
          publisher: verification.publisher,
          warning: 'Plugin ist nicht signiert (Opt-in ui.pluginsAllowUnsigned).'
        };
      }
      return {
        signed: false,
        trusted: false,
        allowed: false,
        publisher: verification.publisher,
        error: 'Plugin ist nicht signiert. Signatur erforderlich (ui.pluginsAllowUnsigned).'
      };
    }
    if (!verification.trusted) {
      return {
        ...verification,
        allowed: false,
        error: verification.error || 'Signatur ist ungültig.'
      };
    }
    return { ...verification, allowed: true };
  }

  // Liest nur Metadaten, führt keinen Plugin-Code aus. Signatur, Datei-Hash
  // und Trust werden vor dem Start eines Runners geprüft.
  inspectFile(file) {
    const relative = String(file || '').replace(/\\/g, '/');
    const full = insideDirectory(this.dir, relative);
    if (!full) return { ok: false, error: 'Plugin-Datei liegt außerhalb des Plugin-Ordners.' };
    let buffer;
    try {
      const stat = fs.lstatSync(full);
      if (!stat.isFile()) return { ok: false, error: 'Plugin-Datei ist keine reguläre Datei.' };
      if (stat.size > MAX_PLUGIN_FILE_BYTES) return { ok: false, error: 'Plugin-Datei ist zu groß.' };
      buffer = fs.readFileSync(full);
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : 'Plugin-Datei nicht lesbar.' };
    }
    const actualHash = sha256Hex(buffer);
    const fallbackId = cleanId(path.basename(relative).replace(/\.js$/i, ''));
    const inline = extractInlineManifest(buffer.toString('utf8'), fallbackId);
    let rawManifest = inline.manifest;
    let declaredPermissions = inline.declaredPermissions;
    let sidecarError = '';
    let hasSidecar = false;
    const sidecarFile = `${full}.manifest.json`;
    try {
      if (fs.existsSync(sidecarFile)) {
        hasSidecar = true;
        const stat = fs.lstatSync(sidecarFile);
        if (!stat.isFile() || stat.size > 256 * 1024) throw new Error('Manifest ist ungültig oder zu groß.');
        const parsed = JSON.parse(fs.readFileSync(sidecarFile, 'utf8').replace(/^\uFEFF/, ''));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Manifest muss ein JSON-Objekt sein.');
        rawManifest = parsed;
        declaredPermissions = Array.isArray(parsed.permissions);
      }
    } catch (error) {
      sidecarError = `Manifest ungültig: ${error && error.message ? error.message : 'unbekannter Fehler'}`;
    }
    const verificationManifest = {
      ...manifestProjection(rawManifest),
      signature: String(rawManifest && rawManifest.signature || '').trim()
    };
    const evaluation = this.evaluateStatic(verificationManifest, actualHash, sidecarError);
    const manifest = { ...verificationManifest };
    if (!manifest.id) manifest.id = fallbackId;
    if (!manifest.name) manifest.name = manifest.id;
    if (!manifest.version) manifest.version = '1.0.0';
    if (!manifest.id) return { ok: false, error: 'Plugin-ID fehlt oder ist ungültig.' };
    return {
      ok: true,
      file: relative,
      manifest,
      actualHash,
      declaredPermissions,
      hasSidecar,
      evaluation
    };
  }

  blockedPlugin(file, previous, inspected) {
    const manifest = inspected.manifest || {};
    const id = cleanId(manifest.id) || cleanId(path.basename(file).replace(/\.js$/i, ''));
    const evaluation = inspected.evaluation || { signed: false, trusted: false, allowed: false, error: 'Plugin blockiert.' };
    const permissions = cleanPermissions(manifest.permissions);
    const priorRegistry = this.registry.get(id);
    const registryFiles = priorRegistry && Array.isArray(priorRegistry.files) && priorRegistry.files.length
      ? priorRegistry.files
      : [file];
    const before = previous instanceof Map ? previous.get(id) : null;
    const plugin = {
      id,
      name: cleanText(manifest.name, 48) || id,
      version: cleanText(manifest.version, 20) || '1.0.0',
      description: cleanText(manifest.description, 160),
      file,
      publisher: cleanId(manifest.publisher),
      permissions,
      declaredPermissions: inspected.declaredPermissions === true,
      grantedPermissions: [],
      pendingPermissions: [],
      consentDenied: [],
      consentPreviousPermissions: this.previousConsentPermissions(id, permissions),
      consentRequired: false,
      consentAt: '',
      consentStale: false,
      moduleHash: inspected.actualHash || '',
      caps: { network: false, files: false, bridge: false, 'network-private': false },
      actions: [],
      enabled: false,
      loaded: false,
      signed: evaluation.signed === true,
      trusted: evaluation.trusted === true,
      warning: evaluation.warning || '',
      blocked: true,
      lastError: cleanText(evaluation.error || evaluation.warning || 'Plugin blockiert.', 200),
      logs: before && Array.isArray(before.logs) ? before.logs.slice(-MAX_PLUGIN_LOGS) : [],
      runtimeKind: null,
      sandbox: '',
      memoryLimit: 0,
      runtime: null
    };
    this.addLog(plugin, evaluation.signed ? 'error' : 'warn', plugin.lastError);
    this.registry.set(id, {
      file,
      name: plugin.name,
      version: plugin.version,
      files: registryFiles
    });
    this.log('warn', `Plugin ${id} nicht geladen: ${plugin.lastError}`);
    return plugin;
  }

  // Ein Plugin, das eine nicht erlaubte Runtime anfordert (z. B. unsigniert
  // mit runtime "node"), wird sichtbar blockiert. Es gibt keinen stillen
  // Node-Fallback.
  runtimeBlockedPlugin(file, previous, inspected, error) {
    const manifest = inspected.manifest || {};
    const id = cleanId(manifest.id) || cleanId(path.basename(file).replace(/\.js$/i, ''));
    const evaluation = inspected.evaluation || { signed: false, trusted: false };
    const permissions = cleanPermissions(manifest.permissions);
    const priorRegistry = this.registry.get(id);
    const registryFiles = priorRegistry && Array.isArray(priorRegistry.files) && priorRegistry.files.length
      ? priorRegistry.files
      : [file];
    const before = previous instanceof Map ? previous.get(id) : null;
    const runtime = cleanRuntime(manifest.runtime);
    const plugin = {
      id,
      name: cleanText(manifest.name, 48) || id,
      version: cleanText(manifest.version, 20) || '1.0.0',
      description: cleanText(manifest.description, 160),
      file,
      publisher: cleanId(manifest.publisher),
      permissions,
      declaredPermissions: inspected.declaredPermissions === true,
      grantedPermissions: [],
      pendingPermissions: [],
      consentDenied: [],
      consentPreviousPermissions: this.previousConsentPermissions(id, permissions),
      consentRequired: false,
      consentAt: '',
      consentStale: false,
      moduleHash: inspected.actualHash || '',
      caps: { network: false, files: false, bridge: false, 'network-private': false },
      actions: [],
      enabled: false,
      loaded: false,
      signed: evaluation.signed === true,
      trusted: evaluation.trusted === true,
      warning: '',
      blocked: true,
      lastError: cleanText(error, 200),
      logs: before && Array.isArray(before.logs) ? before.logs.slice(-MAX_PLUGIN_LOGS) : [],
      runtimeKind: runtime || null,
      sandbox: '',
      memoryLimit: 0,
      runtime: null
    };
    this.addLog(plugin, 'error', plugin.lastError);
    this.registry.set(id, {
      file,
      name: plugin.name,
      version: plugin.version,
      files: registryFiles
    });
    this.log('warn', `Plugin ${id} nicht geladen: ${plugin.lastError}`);
    return plugin;
  }

  // Deklarierte Rechte, aber (noch) keine gültige Zustimmung: Das Plugin
  // wird sichtbar blockiert und nicht geladen.
  consentBlockedPlugin(file, previous, inspected, consent) {
    const manifest = inspected.manifest || {};
    const id = cleanId(manifest.id) || cleanId(path.basename(file).replace(/\.js$/i, ''));
    const evaluation = inspected.evaluation || { signed: false, trusted: false };
    const permissions = cleanPermissions(manifest.permissions);
    const priorRegistry = this.registry.get(id);
    const registryFiles = priorRegistry && Array.isArray(priorRegistry.files) && priorRegistry.files.length
      ? priorRegistry.files
      : [file];
    const before = previous instanceof Map ? previous.get(id) : null;
    const plugin = {
      id,
      name: cleanText(manifest.name, 48) || id,
      version: cleanText(manifest.version, 20) || '1.0.0',
      description: cleanText(manifest.description, 160),
      file,
      publisher: cleanId(manifest.publisher),
      permissions,
      declaredPermissions: inspected.declaredPermissions === true,
      grantedPermissions: [],
      pendingPermissions: consent && Array.isArray(consent.pending) ? consent.pending.slice() : permissions.slice(),
      consentDenied: consent && Array.isArray(consent.denied) ? consent.denied.slice() : [],
      consentPreviousPermissions: consent && Array.isArray(consent.previous) ? consent.previous.slice() : [],
      consentRequired: true,
      consentAt: consent && consent.at ? consent.at : '',
      consentStale: Boolean(consent && consent.stale),
      moduleHash: inspected.actualHash || '',
      caps: { network: false, files: false, bridge: false, 'network-private': false },
      actions: [],
      enabled: false,
      loaded: false,
      signed: evaluation.signed === true,
      trusted: evaluation.trusted === true,
      warning: '',
      blocked: true,
      lastError: CONSENT_REQUIRED_TEXT,
      logs: before && Array.isArray(before.logs) ? before.logs.slice(-MAX_PLUGIN_LOGS) : [],
      runtimeKind: null,
      sandbox: '',
      memoryLimit: 0,
      runtime: null
    };
    this.addLog(plugin, 'warn', plugin.lastError);
    this.registry.set(id, {
      file,
      name: plugin.name,
      version: plugin.version,
      files: registryFiles
    });
    this.log('warn', `Plugin ${id} nicht geladen: ${plugin.lastError}`);
    return plugin;
  }

  async load() {
    const previous = new Map(this.plugins.map((plugin) => [plugin.id, plugin]));
    this.killAll();
    this.plugins = [];
    this.errors = [];
    this.registry = this.readRegistry();
    this.catalogCache = null;
    if (!this.ensureDir()) return this.list();
    const files = this.scanPluginFiles();
    for (const file of files) {
      const known = this.registryForFile(file);
      if (known && this.disabled.has(known.id)) {
        this.plugins.push(this.placeholder(known.id, file, known));
        this.log('info', `Plugin ${known.id} ist deaktiviert; Datei wird nicht geladen.`);
        continue;
      }
      const inspected = this.inspectFile(file);
      if (!inspected.ok) {
        this.errors.push({ file, error: inspected.error });
        this.log('error', `Plugin ${file} fehlgeschlagen: ${inspected.error}`);
        continue;
      }
      if (!inspected.evaluation.allowed) {
        this.plugins.push(this.blockedPlugin(file, previous, inspected));
        continue;
      }
      const plugin = await this.loadFile(file, previous, inspected);
      if (plugin) this.plugins.push(plugin);
    }
    this.writeRegistry();
    return this.list();
  }

  async loadFile(file, previous, inspected) {
    const name = inspected && inspected.file ? inspected.file : cleanText(file, 120);
    const manifest = inspected.manifest || {};
    const id = cleanId(manifest.id);
    if (!id) {
      this.errors.push({ file: name, error: 'Plugin-ID fehlt oder ist ungültig.' });
      this.log('error', `Plugin ${name} fehlgeschlagen: Plugin-ID fehlt oder ist ungültig.`);
      return null;
    }
    const decision = runtimeDecision(manifest, inspected.evaluation);
    if (!decision.ok) {
      return this.runtimeBlockedPlugin(file, previous, inspected, decision.error);
    }
    const runtimeKind = decision.runtime;
    const permissions = cleanPermissions(manifest.permissions);
    const declared = inspected.declaredPermissions === true;
    const consent = this.consentState(id, permissions, inspected);
    if (consent.required) {
      return this.consentBlockedPlugin(file, previous, inspected, consent);
    }
    const processRuntime = new PluginRuntime(this, name);
    let loaded;
    try {
      loaded = await processRuntime.start({
        runtime: runtimeKind,
        id,
        name: cleanText(manifest.name, 48) || id,
        permissions: consent.granted,
        declaredPermissions: declared,
        memoryLimit: this.memoryLimit,
        stackLimit: this.stackLimit
      });
      this.sandbox = processRuntime.kind;
    } catch (error) {
      processRuntime.kill();
      const message = error && error.message ? error.message : String(error);
      this.errors.push({ file: name, error: message });
      this.log('error', `Plugin ${name} fehlgeschlagen: ${message}`);
      return null;
    }

    const loadedId = cleanId(loaded.manifest && loaded.manifest.id);
    if (loadedId !== id) {
      processRuntime.kill();
      const message = `Plugin-ID ${loadedId || '(leer)'} stimmt nicht mit dem Manifest (${id}) überein.`;
      this.errors.push({ file: name, error: message });
      this.log('error', `Plugin ${name} fehlgeschlagen: ${message}`);
      return null;
    }
    const actions = Array.isArray(loaded.actions) ? loaded.actions
      .map((entry) => ({
        key: `${id}/${cleanText(entry && entry.key, 40)}`,
        title: cleanText(entry && entry.title, 48)
      }))
      .filter((entry) => entry.key !== `${id}/` && entry.title) : [];
    if (!actions.length) {
      processRuntime.kill();
      this.errors.push({ file: name, error: 'Plugin hat keine ausführbaren Aktionen.' });
      this.log('error', `Plugin ${name} fehlgeschlagen: keine ausführbaren Aktionen.`);
      return null;
    }

    const evaluation = inspected.evaluation;
    const effectiveDeclared = runtimeKind === 'quickjs' ? true : declared;
    const priorRegistry = this.registry.get(id);
    const registryFiles = priorRegistry && Array.isArray(priorRegistry.files) && priorRegistry.files.length
      ? priorRegistry.files
      : [name];
    const before = previous instanceof Map ? previous.get(id) : null;
    const plugin = {
      id,
      name: cleanText(manifest.name || (loaded.manifest && loaded.manifest.name), 48) || id,
      version: cleanText(manifest.version || (loaded.manifest && loaded.manifest.version), 20) || '1.0.0',
      description: cleanText(manifest.description || (loaded.manifest && loaded.manifest.description), 160),
      file: name,
      publisher: cleanId(manifest.publisher),
      permissions,
      declaredPermissions: declared,
      grantedPermissions: consent.granted.slice(),
      pendingPermissions: consent.pending.slice(),
      consentDenied: consent.denied.slice(),
      consentPreviousPermissions: consent.previous.slice(),
      consentRequired: consent.required === true,
      consentAt: consent.at || '',
      consentStale: consent.stale === true,
      moduleHash: inspected.actualHash || '',
      caps: capabilities(consent.granted, effectiveDeclared),
      actions,
      enabled: true,
      loaded: true,
      signed: evaluation.signed === true,
      trusted: evaluation.trusted === true,
      warning: evaluation.warning || '',
      blocked: false,
      lastError: '',
      logs: before && Array.isArray(before.logs) ? before.logs.slice(-MAX_PLUGIN_LOGS) : [],
      runtimeKind,
      sandbox: runtimeKind,
      memoryLimit: runtimeKind === 'quickjs' ? this.memoryLimit : 0,
      runtime: processRuntime
    };
    processRuntime.plugin = plugin;

    if (!plugin.signed) {
      this.addLog(plugin, 'warn', 'Plugin ist nicht signiert; Ausführung per Opt-in erlaubt (QuickJS-Sandbox).');
    }
    if (runtimeKind === 'quickjs' && plugin.signed) {
      this.addLog(plugin, 'info', 'Plugin läuft in der QuickJS-Sandbox.');
    }

    this.registry.set(id, {
      file: name,
      name: plugin.name,
      version: plugin.version,
      files: registryFiles
    });
    this.log('info', `Plugin geladen: ${plugin.name} (${plugin.actions.length} Aktionen, ${runtimeKind === 'quickjs' ? 'QuickJS-Sandbox' : 'Node-Runner (vertraut)'}${plugin.trusted ? ', signiert+vertraut' : ', unsigniert (Opt-in)'}).`);
    return plugin;
  }

  find(id) {
    const target = cleanId(id);
    if (!target) return null;
    return this.plugins.find((plugin) => plugin.id === target) || null;
  }

  addLog(plugin, level, message) {
    const entry = {
      at: Date.now(),
      level: ['info', 'warn', 'error'].includes(level) ? level : 'info',
      message: cleanText(message, 200)
    };
    plugin.logs = [...(Array.isArray(plugin.logs) ? plugin.logs : []), entry].slice(-MAX_PLUGIN_LOGS);
    return entry;
  }

  handleRuntimeLog(runtime, message) {
    const plugin = runtime && runtime.plugin ? runtime.plugin : this.plugins.find((entry) => entry.runtime === runtime);
    if (!plugin) return;
    this.addLog(plugin, message.level, `[${plugin.id}] ${message.message}`);
  }

  handleRuntimeNotify(runtime, message) {
    const runId = message.runId;
    const context = runId ? this.runContexts.get(runId) : null;
    if (!context || typeof context.notify !== 'function') return;
    try {
      context.notify(cleanText(message.title, 40) || 'Plugin', cleanText(message.body, 120));
    } catch (error) { /* Benachrichtigung ist optional. */ }
  }

  handleRuntimeToast(runtime, message) {
    this.handleRuntimeNotify(runtime, message);
  }

  handleRuntimeView(runtime, message) {
    const runId = message.runId;
    const context = runId ? this.runContexts.get(runId) : null;
    if (!context) return;
    const view = message.view;
    if (typeof context.view === 'function') {
      try { context.view(view); return; } catch (error) { /* Fallback unten */ }
    }
    if (typeof context.notify === 'function') {
      const text = typeof view === 'string'
        ? view
        : (view && typeof view === 'object' ? (view.text || view.title || view.message || JSON.stringify(view)) : '');
      try {
        context.notify('Ansicht', cleanText(text, 120) || 'Plugin-Ansicht aktualisiert.');
      } catch (error) { /* Anzeige ist optional. */ }
    }
  }

  async handleRuntimeRequest(runtime, message) {
    const reply = (payload) => {
      try {
        runtime.send({ type: 'request-result', requestId: message.requestId, ...payload });
      } catch (error) { /* Prozess bereits beendet */ }
    };
    const context = this.runContexts.get(message.runId);
    if (!context || typeof context.request !== 'function') {
      reply({ ok: false, error: 'Brückenzugriff ist für dieses Plugin nicht freigegeben.' });
      return;
    }
    if (!isBridgeRequestAllowed(message.path, { method: 'GET' })) {
      reply({ ok: false, error: `Brücken-Aktion nicht freigegeben: ${cleanText(message.path, 80)}` });
      return;
    }
    // Plugin-Optionen werden bewusst verworfen: nur GET und ein festes
    // Timeout. d2/token/baseUrl/headers/body dürfen Plugins nicht setzen.
    const requestedTimeout = Math.round(Number(message.options && message.options.timeout));
    const timeout = Number.isFinite(requestedTimeout)
      ? Math.max(100, Math.min(5000, requestedTimeout))
      : 5000;
    try {
      const data = await context.request(message.path, { method: 'GET', timeout });
      reply({ ok: true, data });
    } catch (error) {
      reply({ ok: false, error: cleanText(error && error.message ? error.message : error, 200) });
    }
  }

  handleRuntimeTimeout(runtime, runId) {
    const plugin = runtime && runtime.plugin ? runtime.plugin : this.plugins.find((entry) => entry.runtime === runtime);
    if (!plugin) return;
    plugin.loaded = false;
    plugin.lastError = `Zeitüberschreitung nach ${this.actionTimeout} ms.`;
    this.addLog(plugin, 'error', `Aktion ${runId}: ${plugin.lastError}`);
    this.log('error', `Plugin ${plugin.id}: ${plugin.lastError}`);
  }

  handleRuntimeFatal(runtime, error) {
    const plugin = runtime && runtime.plugin ? runtime.plugin : this.plugins.find((entry) => entry.runtime === runtime);
    const message = cleanText(error || 'Plugin-Prozess meldet einen Fehler.', 200);
    if (!plugin) {
      this.log('error', `Plugin-Prozess: ${message}`);
      return;
    }
    plugin.lastError = message;
    this.addLog(plugin, 'error', message);
    this.log('error', `Plugin ${plugin.id}: ${message}`);
  }

  handleRuntimeExit(runtime, code) {
    const plugin = runtime && runtime.plugin ? runtime.plugin : this.plugins.find((entry) => entry.runtime === runtime);
    if (!plugin) return;
    plugin.loaded = false;
    plugin.lastError = `Plugin-Prozess wurde beendet (Code ${code}).`;
    this.addLog(plugin, 'error', plugin.lastError);
    this.log('error', `Plugin ${plugin.id}: ${plugin.lastError}`);
  }

  registerRunContext(runId, callbacks) {
    this.runContexts.set(runId, {
      request: callbacks && typeof callbacks.request === 'function' ? callbacks.request : null,
      notify: callbacks && typeof callbacks.notify === 'function' ? callbacks.notify : null,
      view: callbacks && typeof callbacks.view === 'function' ? callbacks.view : null
    });
  }

  unregisterRunContext(runId) {
    this.runContexts.delete(runId);
  }

  // --- Zustimmung zu Permissions -----------------------------------------

  consentRecord(id) {
    const target = cleanId(id);
    if (!target) return null;
    let source;
    try {
      source = this.getConsent();
    } catch (error) {
      return null;
    }
    if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
    const entry = source[target];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    return {
      permissions: entry.permissions,
      declared: Array.isArray(entry.declared) ? entry.declared.slice(0, 16) : undefined,
      at: typeof entry.at === 'string' ? entry.at : '',
      moduleHash: typeof entry.moduleHash === 'string' ? entry.moduleHash.toLowerCase() : '',
      publisher: typeof entry.publisher === 'string' ? entry.publisher.toLowerCase() : ''
    };
  }

  previousConsentPermissions(id, declared) {
    if (!this.consentEnabled) return [];
    const record = this.consentRecord(id);
    if (!record || !Array.isArray(record.permissions)) return [];
    const declaredPermissions = Array.isArray(declared) ? declared : [];
    return cleanPermissions(record.permissions)
      .filter((permission) => declaredPermissions.includes(permission));
  }

  consentState(id, permissions, inspected) {
    const declared = Array.isArray(permissions) ? permissions.slice() : [];
    if (!this.consentEnabled) {
      return {
        enabled: false,
        required: false,
        stale: false,
        at: '',
        granted: declared,
        previous: [],
        pending: [],
        denied: []
      };
    }
    const evaluation = inspected && inspected.evaluation ? inspected.evaluation : {};
    return {
      enabled: true,
      ...evaluateConsent(declared, this.consentRecord(id), {
        trusted: evaluation.signed === true && evaluation.trusted === true,
        actualHash: inspected && inspected.actualHash ? inspected.actualHash : ''
      })
    };
  }

  // Der Host schreibt bewusst nicht selbst in den Store: main.js übergibt
  // `onConsent(id, record)`; `record === null` löscht den Eintrag (z. B. bei
  // der Deinstallation).
  clearConsent(id) {
    const target = cleanId(id);
    if (!target || !this.onConsent) return;
    try {
      this.onConsent(target, null);
    } catch (error) {
      this.log('warn', `Plugin-Zustimmung für ${target} konnte nicht gelöscht werden.`);
    }
  }

  // Validiert eine Nutzerentscheidung, übergibt den Record an `onConsent`
  // und lädt das Plugin neu. `permissions === null` bedeutet Ablehnung.
  async setConsent(id, permissions) {
    const plugin = this.find(id);
    const target = plugin ? plugin.id : cleanId(id);
    if (!target) return { ok: false, error: 'Plugin-ID ungültig.' };
    const meta = plugin && plugin.file ? { file: plugin.file } : this.registryForId(target);
    if (!meta || !meta.file) return { ok: false, error: `Plugin nicht gefunden: ${target}` };
    const inspected = this.inspectFile(meta.file);
    // `declared` kommt immer aus dem Manifest, nie aus dem Client-Argument.
    const declared = inspected.ok
      ? cleanPermissions(inspected.manifest.permissions)
      : (plugin && Array.isArray(plugin.permissions) ? plugin.permissions.slice() : []);
    let granted;
    if (permissions === null || permissions === undefined) {
      granted = [];
    } else if (!Array.isArray(permissions)) {
      return { ok: false, error: 'permissions muss ein Array oder null sein.' };
    } else {
      granted = [];
      for (const entry of permissions.slice(0, 16)) {
        if (typeof entry !== 'string') return { ok: false, error: 'Permission muss ein String sein.' };
        const value = entry.trim().toLowerCase();
        if (!declared.includes(value)) {
          return { ok: false, error: `Permission "${cleanText(entry, 24)}" ist vom Plugin nicht deklariert.` };
        }
        if (!granted.includes(value)) granted.push(value);
      }
    }
    if (!this.onConsent) return { ok: false, error: 'Zustimmung kann nicht gespeichert werden.' };
    const record = {
      permissions: granted,
      declared: declared.slice(),
      at: new Date().toISOString(),
      moduleHash: inspected.ok ? inspected.actualHash : (plugin && plugin.moduleHash) || '',
      publisher: (plugin && plugin.publisher) || (inspected.ok ? cleanId(inspected.manifest.publisher) : '')
    };
    try {
      this.onConsent(target, record);
    } catch (error) {
      return {
        ok: false,
        error: `Zustimmung konnte nicht gespeichert werden: ${error && error.message ? error.message : error}`
      };
    }
    await this.reload(target);
    const entry = this.find(target);
    return {
      ok: true,
      id: target,
      granted: entry ? entry.grantedPermissions.slice() : granted,
      pending: entry ? entry.pendingPermissions.slice() : []
    };
  }

  list() {
    const catalog = this.catalogMap();
    return {
      dir: this.dir,
      catalogDir: this.catalogDir,
      sandbox: this.sandbox || '',
      allowUnsigned: this.getAllowUnsigned() === true,
      plugins: this.plugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description,
        file: plugin.file,
        publisher: plugin.publisher || '',
        enabled: plugin.enabled !== false,
        disabled: plugin.enabled === false,
        loaded: plugin.loaded !== false,
        signed: plugin.signed === true,
        trusted: plugin.trusted === true,
        blocked: plugin.blocked === true,
        warning: plugin.warning || '',
        permissions: plugin.permissions.slice(),
        grantedPermissions: Array.isArray(plugin.grantedPermissions) ? plugin.grantedPermissions.slice() : [],
        pendingPermissions: Array.isArray(plugin.pendingPermissions) ? plugin.pendingPermissions.slice() : [],
        consentDenied: Array.isArray(plugin.consentDenied) ? plugin.consentDenied.slice() : [],
        consentPreviousPermissions: Array.isArray(plugin.consentPreviousPermissions)
          ? plugin.consentPreviousPermissions.slice()
          : [],
        consentRequired: plugin.consentRequired === true,
        consentAt: plugin.consentAt || '',
        consentStale: plugin.consentStale === true,
        runtime: plugin.runtimeKind || '',
        sandbox: plugin.sandbox || '',
        memoryLimit: Number(plugin.memoryLimit) || 0,
        lastError: plugin.lastError || '',
        logCount: Array.isArray(plugin.logs) ? plugin.logs.length : 0,
        catalogVersion: catalog.get(plugin.id) || '',
        catalogUpdateAvailable: Boolean(catalog.get(plugin.id)) && compareVersions(catalog.get(plugin.id), plugin.version) > 0,
        actions: plugin.actions.slice()
      })),
      errors: this.errors.slice()
    };
  }

  logs(id) {
    const plugin = this.find(id);
    if (!plugin) return { ok: false, error: `Plugin nicht gefunden: ${cleanText(id, 32)}` };
    return {
      ok: true,
      id: plugin.id,
      enabled: plugin.enabled !== false,
      loaded: plugin.loaded !== false,
      signed: plugin.signed === true,
      trusted: plugin.trusted === true,
      runtime: plugin.runtimeKind || '',
      sandbox: plugin.sandbox || '',
      memoryLimit: Number(plugin.memoryLimit) || 0,
      warning: plugin.warning || '',
      permissions: plugin.permissions.slice(),
      grantedPermissions: Array.isArray(plugin.grantedPermissions) ? plugin.grantedPermissions.slice() : [],
      pendingPermissions: Array.isArray(plugin.pendingPermissions) ? plugin.pendingPermissions.slice() : [],
      consentDenied: Array.isArray(plugin.consentDenied) ? plugin.consentDenied.slice() : [],
      consentPreviousPermissions: Array.isArray(plugin.consentPreviousPermissions)
        ? plugin.consentPreviousPermissions.slice()
        : [],
      consentRequired: plugin.consentRequired === true,
      consentAt: plugin.consentAt || '',
      consentStale: plugin.consentStale === true,
      lastError: plugin.lastError || '',
      logs: plugin.logs.slice()
    };
  }

  async setEnabled(id, value) {
    const plugin = this.find(id);
    const target = plugin ? plugin.id : cleanId(id);
    if (!target) return { ok: false, error: 'Plugin-ID ungültig.' };
    const enabled = value === true || value === 'true';
    const notifyChange = () => {
      if (!this.onChange) return;
      try { this.onChange(this.disabledList()); } catch (error) { /* Persistenz ist optional. */ }
    };
    if (enabled) {
      const alreadyLoaded = plugin && plugin.loaded !== false && plugin.enabled !== false &&
        !plugin.blocked && plugin.runtime && plugin.runtime.ready;
      if (alreadyLoaded) {
        this.disabled.delete(target);
        plugin.enabled = true;
        notifyChange();
        return { ok: true, id: target, enabled: true, list: this.list() };
      }
      const meta = this.registryForId(target) || (plugin && plugin.file ? { file: plugin.file } : null);
      if (!meta) return { ok: false, error: `Plugin-Datei für ${target} nicht gefunden.` };
      const index = this.plugins.findIndex((entry) => entry.id === target);
      if (plugin && plugin.runtime) plugin.runtime.kill();
      this.errors = [];
      this.disabled.delete(target);
      const inspected = this.inspectFile(meta.file);
      if (!inspected.ok) {
        this.errors.push({ file: meta.file, error: inspected.error });
        this.disabled.add(target);
        this.writeRegistry();
        return {
          ok: false,
          id: target,
          error: `Plugin ${target} konnte nicht geladen werden.`,
          errors: this.errors.slice(),
          list: this.list()
        };
      }
      if (!inspected.evaluation.allowed) {
        const blocked = this.blockedPlugin(meta.file, plugin ? new Map([[target, plugin]]) : new Map(), inspected);
        if (index >= 0) this.plugins[index] = blocked;
        else this.plugins.push(blocked);
        this.writeRegistry();
        notifyChange();
        return {
          ok: false,
          id: target,
          error: blocked.lastError,
          errors: this.errors.slice(),
          list: this.list()
        };
      }
      const loaded = await this.loadFile(meta.file, plugin ? new Map([[target, plugin]]) : new Map(), inspected);
      if (!loaded || loaded.loaded === false) {
        if (loaded) {
          if (index >= 0) this.plugins[index] = loaded;
          else this.plugins.push(loaded);
        }
        if (!loaded || !loaded.blocked) this.disabled.add(target);
        this.writeRegistry();
        return {
          ok: false,
          id: target,
          error: `Plugin ${target} konnte nicht geladen werden.`,
          errors: this.errors.slice(),
          list: this.list()
        };
      }
      if (index >= 0) this.plugins[index] = loaded;
      else this.plugins.push(loaded);
      loaded.lastError = '';
      this.writeRegistry();
      if (plugin || index >= 0) this.addLog(loaded, 'info', 'Plugin aktiviert und geladen.');
      notifyChange();
      return { ok: true, id: target, enabled: true, loaded: true, list: this.list() };
    }
    this.disabled.add(target);
    if (plugin) {
      plugin.enabled = false;
      plugin.loaded = false;
      if (plugin.runtime) {
        try { plugin.runtime.kill(); } catch (error) { /* egal */ }
        plugin.runtime = null;
      }
      this.addLog(plugin, 'info', 'Plugin deaktiviert; Prozess wurde beendet.');
    }
    this.writeRegistry();
    notifyChange();
    return { ok: true, id: target, enabled: false, list: this.list() };
  }

  disabledList() {
    return [...this.disabled].sort();
  }

  async reload(id) {
    const target = cleanId(id);
    if (!target) {
      const list = await this.load();
      return { ...list, reloaded: 'all' };
    }
    if (this.disabled.has(target)) {
      this.log('info', `Plugin ${target} ist deaktiviert; Reload ohne Laden übersprungen.`);
      return { ...this.list(), reloaded: target, skipped: true, required: false };
    }
    const index = this.plugins.findIndex((plugin) => plugin.id === target);
    const previous = index >= 0 ? new Map([[target, this.plugins[index]]]) : new Map();
    if (index >= 0 && this.plugins[index].runtime) this.plugins[index].runtime.kill();
    const meta = this.registry.get(target);
    const file = index >= 0 ? this.plugins[index].file : (meta && meta.file ? meta.file : '');
    if (!file) {
      const error = { file: '', error: `Plugin nicht gefunden: ${target}` };
      return { ...this.list(), reloaded: target, errors: [...this.errors, error] };
    }
    this.errors = [];
    const inspected = this.inspectFile(file);
    if (!inspected.ok) {
      const error = { file, error: inspected.error };
      return { ...this.list(), reloaded: target, errors: [...this.errors, error] };
    }
    if (!inspected.evaluation.allowed) {
      const blocked = this.blockedPlugin(file, previous, inspected);
      if (index >= 0) this.plugins[index] = blocked;
      else this.plugins.push(blocked);
      this.writeRegistry();
      return { ...this.list(), reloaded: target };
    }
    const plugin = await this.loadFile(file, previous, inspected);
    if (plugin && index >= 0) this.plugins[index] = plugin;
    else if (plugin) this.plugins.push(plugin);
    else if (index >= 0) this.plugins.splice(index, 1);
    this.writeRegistry();
    return { ...this.list(), reloaded: target };
  }

  async run(key, context = {}) {
    const target = cleanText(key, 96);
    const [pluginId, ...rest] = target.split('/');
    const actionKey = rest.join('/');
    const plugin = this.plugins.find((entry) => entry.id === pluginId);
    if (!plugin) throw new Error(`Plugin nicht gefunden: ${pluginId || target}`);
    if (plugin.blocked) throw new Error(`Plugin ${plugin.id} ist gesperrt: ${plugin.lastError || 'Signatur ungültig.'}`);
    if (plugin.enabled === false) throw new Error(`Plugin ${plugin.id} ist deaktiviert.`);
    if (!plugin.runtime || !plugin.runtime.ready) throw new Error(`Plugin ${plugin.id} ist nicht geladen.`);
    const action = plugin.actions.find((entry) => entry.key === `${plugin.id}/${actionKey}` || entry.key === actionKey);
    if (!action) throw new Error(`Plugin-Aktion nicht gefunden: ${target}`);
    let result;
    try {
      result = await plugin.runtime.run(actionKey, {
        sourceIp: context.sourceIp,
        button: context.button,
        payload: context.payload !== undefined ? context.payload : (context.button || null)
      }, plugin.caps, {
        request: plugin.caps.bridge ? context.request : null,
        notify: context.notify,
        view: context.view
      });
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      plugin.lastError = cleanText(message, 200);
      this.addLog(plugin, 'error', `Aktion ${actionKey}: ${message}`);
      this.log('error', `Plugin ${plugin.id}/${actionKey}: ${message}`);
      throw new Error(`Plugin ${plugin.id}: ${message}`);
    }
    if (result && result.ok === false) {
      const message = cleanText(result.error || 'Plugin-Aktion abgelehnt.', 200);
      plugin.lastError = message;
      this.addLog(plugin, result.thrown ? 'error' : 'warn', `Aktion ${actionKey}: ${message}`);
      throw new Error(message || 'Plugin-Aktion abgelehnt.');
    }
    if (plugin.lastError) plugin.lastError = '';
    return {
      ok: true,
      message: result && result.message ? cleanText(result.message, 160) : `Plugin ${plugin.name}: ${actionKey}`
    };
  }

  // --- Signatur / Trust-Store --------------------------------------------

  trustPublisher(publisher, publicKey) {
    return validateTrust(publisher, publicKey);
  }

  // --- Katalog -----------------------------------------------------------

  invalidateCatalog() {
    this.catalogCache = null;
  }

  scanCatalog() {
    const root = this.catalogDir;
    if (!root) return [];
    const now = Date.now();
    if (this.catalogCache && now - this.catalogCache.at < 3000) return this.catalogCache.entries;
    const entries = [];
    let names = [];
    try {
      names = fs.readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
        .map((entry) => entry.name)
        .sort()
        .slice(0, 200);
    } catch (error) {
      this.catalogCache = { at: now, entries };
      return entries;
    }
    for (const name of names) {
      const id = cleanId(name);
      if (!id) continue;
      const pluginDir = insideDirectory(root, name);
      if (!pluginDir) continue;
      let versions = [];
      try {
        versions = fs.readdirSync(pluginDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
          .map((entry) => ({ name: entry.name, version: cleanVersion(entry.name) }))
          .filter((entry) => entry.version)
          .slice(0, 50);
      } catch (error) {
        continue;
      }
      if (!versions.length) continue;
      versions.sort((a, b) => compareVersions(a.version, b.version));
      entries.push({
        id,
        versions: versions.map((entry) => ({
          version: entry.version,
          dir: insideDirectory(pluginDir, entry.name)
        })).filter((entry) => entry.dir),
        latestVersion: versions[versions.length - 1].version,
        latestDir: insideDirectory(pluginDir, versions[versions.length - 1].name)
      });
    }
    this.catalogCache = { at: now, entries };
    return entries;
  }

  catalogMap() {
    const map = new Map();
    for (const entry of this.scanCatalog()) map.set(entry.id, entry.latestVersion);
    return map;
  }

  catalogList() {
    const installed = new Map();
    for (const plugin of this.plugins) {
      installed.set(plugin.id, { version: plugin.version, enabled: plugin.enabled !== false });
    }
    return this.scanCatalog().map((entry) => {
      const current = installed.get(entry.id) || null;
      const installedVersion = current ? current.version : '';
      return {
        id: entry.id,
        versions: entry.versions.map((version) => version.version),
        catalogVersion: entry.latestVersion,
        installed: Boolean(current),
        installedVersion,
        updateAvailable: Boolean(current) && compareVersions(entry.latestVersion, installedVersion) > 0
      };
    });
  }

  async catalog() {
    return {
      ok: true,
      dir: this.catalogDir,
      plugins: this.catalogList()
    };
  }

  resolveCatalogVersion(id, version) {
    const target = cleanId(id);
    if (!target) return null;
    const entry = this.scanCatalog().find((item) => item.id === target);
    if (!entry) return null;
    if (version == null || version === '') {
      return { id: target, version: entry.latestVersion, dir: entry.latestDir };
    }
    const wanted = cleanVersion(version);
    if (!wanted) return null;
    const match = entry.versions.find((item) => item.version === wanted);
    return match ? { id: target, version: match.version, dir: match.dir } : null;
  }

  copyCatalogTree(sourceDir, targetDir, id, version) {
    const root = path.resolve(sourceDir);
    const destRoot = path.resolve(targetDir);
    if (!insideDirectory(root, '.') || !insideDirectory(destRoot, '.')) {
      throw new Error('Katalogpfad ist ungültig.');
    }
    const copied = [];
    const walk = (current, relative, depth) => {
      if (depth > MAX_CATALOG_DEPTH) throw new Error('Katalogordner ist zu tief verschachtelt.');
      const resolved = insideDirectory(root, relative);
      if (!resolved) throw new Error('Katalogpfad liegt außerhalb des Katalogs.');
      const stat = fs.lstatSync(resolved);
      if (stat.isSymbolicLink()) return;
      if (stat.isDirectory()) {
        for (const name of fs.readdirSync(resolved).slice(0, MAX_CATALOG_FILES)) {
          if (name === '.' || name === '..') continue;
          walk(path.join(current, name), path.join(relative, name), depth + 1);
        }
        return;
      }
      if (!stat.isFile()) return;
      if (stat.size > MAX_CATALOG_FILE_BYTES) throw new Error('Datei im Katalog ist zu groß.');
      if (copied.length >= MAX_CATALOG_FILES) throw new Error('Katalog enthält zu viele Dateien.');
      const safeRelative = relative.split(path.sep).filter((part) => part && part !== '.' && part !== '..');
      const dest = insideDirectory(destRoot, safeRelative.join(path.sep));
      if (!dest) throw new Error('Zielpfad liegt außerhalb des Plugin-Ordners.');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(resolved, dest);
      copied.push(safeRelative.join('/'));
    };
    walk(root, '', 0);
    if (!copied.some((file) => !file.includes('/') && /\.js$/i.test(file))) {
      throw new Error(`Katalogversion ${id}@${version} enthält keine Plugin-Datei im Stammordner.`);
    }
    return copied;
  }

  catalogCollision(id, newFiles) {
    for (const [otherId, meta] of this.registry) {
      if (otherId === id) continue;
      const files = Array.isArray(meta.files) && meta.files.length ? meta.files : [meta.file];
      for (const file of files) {
        const normalized = String(file || '').replace(/\\/g, '/');
        if (!normalized) continue;
        if (normalized === id || normalized.startsWith(`${id}/`)) {
          return `Katalog-Installation kollidiert mit Plugin ${otherId} (${normalized}).`;
        }
      }
    }
    for (const file of newFiles) {
      if (!file.startsWith(`${id}/`)) return `Ungültiger Installationspfad: ${file}`;
      for (const [otherId, meta] of this.registry) {
        if (otherId === id) continue;
        const files = Array.isArray(meta.files) && meta.files.length ? meta.files : [meta.file];
        if (files.some((entry) => String(entry || '').replace(/\\/g, '/') === file)) {
          return `Katalog-Installation kollidiert mit Plugin ${otherId} (${file}).`;
        }
      }
    }
    return '';
  }

  async install(id, version) {
    const resolved = this.resolveCatalogVersion(id, version);
    if (!resolved) return { ok: false, error: `Plugin ${cleanText(id, 32)} ist im Katalog nicht vorhanden.` };
    if (!this.ensureDir()) return { ok: false, error: 'Plugin-Ordner ist nicht verfügbar.' };
    const targetId = resolved.id;
    const targetDir = insideDirectory(this.dir, targetId);
    if (!targetDir) return { ok: false, error: 'Zielpfad liegt außerhalb des Plugin-Ordners.' };
    const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const stagingDir = path.join(this.dir, `.staging-${targetId}-${suffix}`);
    const backupDir = path.join(this.dir, `.backup-${targetId}-${suffix}`);
    const previousEntry = this.registry.get(targetId) ? { ...this.registry.get(targetId) } : null;
    let copied = [];
    let targetInstalled = false;
    let backupCreated = false;
    const cleanup = () => {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (error) { /* egal */ }
      try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (error) { /* egal */ }
    };
    try {
      copied = this.copyCatalogTree(resolved.dir, stagingDir, resolved.id, resolved.version);
      const primary = copied.find((file) => file === `${targetId}.js`)
        || copied.find((file) => !file.includes('/') && /\.js$/i.test(file));
      const relativeFiles = copied.map((file) => `${targetId}/${file}`);
      const collision = this.catalogCollision(targetId, relativeFiles);
      if (collision) {
        cleanup();
        return { ok: false, error: collision };
      }

      // Altversion sichern: gesamtes Plugin-Unterverzeichnis und/oder
      // frühere flache Dateien wandern in ein Backup außerhalb der
      // Plugin-Erkennung.
      const oldFiles = previousEntry
        ? [...new Set([...(Array.isArray(previousEntry.files) ? previousEntry.files : []), previousEntry.file])]
        : [];
      if (fs.existsSync(targetDir) || oldFiles.length) {
        fs.mkdirSync(backupDir, { recursive: true });
        backupCreated = true;
      }
      if (fs.existsSync(targetDir)) {
        fs.renameSync(targetDir, path.join(backupDir, 'plugin'));
      }
      for (const oldFile of oldFiles) {
        const normalized = String(oldFile || '').replace(/\\/g, '/');
        if (!normalized || normalized.startsWith(`${targetId}/`)) continue;
        const oldPath = insideDirectory(this.dir, normalized);
        if (!oldPath || !fs.existsSync(oldPath)) continue;
        const backupPath = path.join(backupDir, 'files', normalized);
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
        fs.renameSync(oldPath, backupPath);
      }

      fs.renameSync(stagingDir, targetDir);
      targetInstalled = true;
      this.registry.set(targetId, {
        file: `${targetId}/${primary}`,
        name: targetId,
        version: resolved.version,
        files: relativeFiles
      });
      this.writeRegistry();
      this.invalidateCatalog();
      await this.load();
      const installed = this.find(targetId);
      if (!installed) {
        throw new Error(`Plugin ${targetId} konnte nach der Installation nicht geladen werden.`);
      }
      cleanup();
      this.log('info', `Plugin ${targetId}@${resolved.version} aus dem Katalog installiert (${copied.length} Dateien).`);
      return {
        ok: true,
        id: targetId,
        version: resolved.version,
        files: relativeFiles,
        list: this.list()
      };
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      // Rollback: neues Ziel entfernen, Altversion zurückholen, Registry
      // wiederherstellen und den Host erneut laden.
      if (targetInstalled) {
        try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch (removeError) { /* egal */ }
      }
      if (backupCreated) {
        const backupPlugin = path.join(backupDir, 'plugin');
        if (fs.existsSync(backupPlugin)) {
          try { fs.renameSync(backupPlugin, targetDir); } catch (restoreError) { /* egal */ }
        }
        const backupFiles = path.join(backupDir, 'files');
        if (fs.existsSync(backupFiles)) {
          const restore = (current, relative) => {
            for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
              const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
              const source = path.join(current, entry.name);
              if (entry.isDirectory()) {
                restore(source, nextRelative);
                continue;
              }
              const destination = insideDirectory(this.dir, nextRelative);
              if (!destination) continue;
              fs.mkdirSync(path.dirname(destination), { recursive: true });
              try { fs.renameSync(source, destination); } catch (restoreError) { /* egal */ }
            }
          };
          try { restore(backupFiles, ''); } catch (restoreError) { /* egal */ }
        }
      }
      for (const [key, meta] of [...this.registry]) {
        if (key !== targetId) {
          const files = Array.isArray(meta.files) ? meta.files : [meta.file];
          if (files.some((file) => String(file || '').replace(/\\/g, '/').startsWith(`${targetId}/`))) {
            this.registry.delete(key);
          }
        }
      }
      if (previousEntry) this.registry.set(targetId, previousEntry);
      else this.registry.delete(targetId);
      this.writeRegistry();
      this.invalidateCatalog();
      cleanup();
      try { await this.load(); } catch (reloadError) { /* egal */ }
      this.log('error', `Katalog-Installation ${targetId} fehlgeschlagen: ${message}`);
      return { ok: false, error: message, list: this.list() };
    }
  }

  async uninstall(id) {
    const target = cleanId(id);
    if (!target) return { ok: false, error: 'Plugin-ID ungültig.' };
    const plugin = this.find(target);
    const registryMeta = this.registry.get(target);
    const meta = plugin ? { file: plugin.file, files: registryMeta ? registryMeta.files : null } : this.registryForId(target);
    if (!meta || !meta.file) return { ok: false, error: `Plugin ${target} ist nicht installiert.` };
    if (plugin && plugin.runtime) {
      try { plugin.runtime.kill(); } catch (error) { /* egal */ }
      plugin.runtime = null;
    }
    const normalizedFile = String(meta.file || '').replace(/\\/g, '/');
    if (normalizedFile.startsWith(`${target}/`)) {
      const directory = insideDirectory(this.dir, target);
      if (directory) {
        try { fs.rmSync(directory, { recursive: true, force: true }); } catch (error) { /* egal */ }
      }
    } else {
      const files = [...new Set([...(Array.isArray(meta.files) ? meta.files : []), meta.file])];
      for (const relative of files) {
        const file = insideDirectory(this.dir, relative);
        if (!file) continue;
        try { fs.rmSync(file, { force: true }); } catch (error) { /* egal */ }
      }
    }
    this.registry.delete(target);
    this.disabled.delete(target);
    this.writeRegistry();
    this.invalidateCatalog();
    // Kein Alt-Consent für eine später gleichnamige Datei.
    this.clearConsent(target);
    await this.load();
    if (this.onChange) {
      try { this.onChange(this.disabledList()); } catch (error) { /* egal */ }
    }
    this.log('info', `Plugin ${target} deinstalliert.`);
    return { ok: true, id: target, removed: true, list: this.list() };
  }

  async update(id) {
    const target = cleanId(id);
    if (!target) return { ok: false, error: 'Plugin-ID ungültig.' };
    const installed = this.find(target) || (this.registryForId(target) ? { version: (this.registryForId(target) || {}).version } : null);
    if (!installed) return { ok: false, error: `Plugin ${target} ist nicht installiert.` };
    const entry = this.scanCatalog().find((item) => item.id === target);
    if (!entry) return { ok: false, error: `Plugin ${target} ist im Katalog nicht vorhanden.` };
    if (compareVersions(entry.latestVersion, installed.version) <= 0) {
      return { ok: false, error: `Kein Update verfügbar (installiert: ${installed.version}).` };
    }
    return this.install(target, entry.latestVersion);
  }
}

module.exports = {
  PluginHost,
  PERMISSIONS,
  canonicalManifest,
  manifestProjection,
  verifyManifestSignature,
  validateTrust,
  cleanId,
  cleanRuntime,
  runtimeDecision,
  compareVersions,
  isBridgeRequestAllowed
};
