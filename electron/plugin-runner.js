'use strict';

// Runner für lokale Vita-Deck-Plugins.
//
// Der Runner läuft in einem eigenen Prozess (Electron `utilityProcess`, im
// Test-/Node-Betrieb über `child_process.fork`). Der Hauptprozess lädt
// niemals Plugin-Code. Im Runner wird das Plugin in einem `vm`-Kontext mit
// einer eingeschränkten `require`-Fassade ausgeführt. Netzwerk- und
// Dateizugriffe werden nur mit den passenden Manifest-Permissions
// freigeschaltet; der Brückenzugriff (`ctx.request`) läuft als RPC zurück
// in den Hauptprozess, der zusätzlich eine Allowlist prüft. Netzwerkziele
// von `ctx.fetch` werden vor jedem Verbindungsaufbau geprüft und per
// DNS-Pinning gebunden (`network` = öffentlich, `network-private` = auch
// Loopback/privat); Link-Local und Multicast bleiben immer gesperrt.
//
// `vm` ist keine vollständige Sicherheitsgrenze. Die eigentliche Isolation
// leisten der separate Prozess, das harte Beenden und die Zeitlimits im
// PluginHost. Siehe Bericht für die Grenzen.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const dns = require('node:dns');
const net = require('node:net');
const { QuickJsSandbox } = require('./plugin-quickjs');
const {
  resolveTarget,
  pinnedRequest,
  addressBlocked,
  stripIpv6Brackets
} = require('./net-policy');

const PERMISSIONS = ['network', 'files', 'bridge', 'network-private'];
const RUNTIMES = ['quickjs', 'node'];
const MAX_PLUGIN_FILE_BYTES = 1024 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_COPY_FILES = 64;
// Plugins lesen bis 1 MB; darüber wird die Anfrage mit einem klaren Fehler
// abgelehnt (kein stilles Kürzen). Der Webhook-Pfad bleibt bei
// MAX_RESPONSE_BYTES (64 KiB) und verwirft dort nur den Body.
const MAX_FETCH_BYTES = 1024 * 1024;
const MAX_PLUGIN_MEMORY = 16 * 1024 * 1024;
const MAX_PLUGIN_STACK = 512 * 1024;

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function cleanRuntime(value) {
  const runtime = String(value == null ? '' : value).trim().toLowerCase();
  return RUNTIMES.includes(runtime) ? runtime : '';
}

function cleanPermissions(input) {
  if (!Array.isArray(input)) return [];
  const result = [];
  for (const entry of input.slice(0, 16)) {
    const value = String(entry == null ? '' : entry).trim().toLowerCase();
    if (PERMISSIONS.includes(value) && !result.includes(value)) result.push(value);
  }
  return result;
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

// Kanonisches Manifest: nur serialisierbare Metadaten, Schlüssel rekursiv
// sortiert, ohne `signature`. Der Code selbst wird über `moduleHash`
// (SHA-256 der Plugin-Datei) gebunden; Aktionstitel sind nicht Teil der
// Signatur, weil sie bereits durch den Datei-Hash abgedeckt sind.
function manifestProjection(input) {
  const source = input && typeof input === 'object' ? input : {};
  const projection = {
    id: cleanText(source.id, 32).toLowerCase(),
    name: cleanText(source.name, 48),
    version: cleanText(source.version, 20),
    description: cleanText(source.description, 160),
    publisher: cleanText(source.publisher, 32).toLowerCase(),
    permissions: cleanPermissions(source.permissions),
    moduleHash: cleanText(source.moduleHash, 128).toLowerCase()
  };
  // `runtime` ist nur dann Teil des kanonischen Manifests, wenn es gesetzt
  // ist. Alte Signaturen (ohne runtime) bleiben dadurch gültig; wird das
  // Feld nachträglich in ein signiertes Manifest geschrieben, ändert sich
  // die kanonische Form und die Signatur wird ungültig.
  const runtime = cleanRuntime(source.runtime);
  if (runtime) projection.runtime = runtime;
  return projection;
}

function canonicalManifest(manifest) {
  return stableStringify(manifestProjection(manifest));
}

function insideDirectory(base, relative) {
  const root = path.resolve(base);
  const target = path.resolve(root, String(relative == null ? '' : relative));
  if (target === root) return root;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return target.startsWith(prefix) ? target : '';
}

function samePath(left, right) {
  if (process.platform === 'win32') return String(left).toLowerCase() === String(right).toLowerCase();
  return left === right;
}

// Liefert den realen Pfad, auch wenn das Ziel selbst noch nicht existiert:
// Dann werden die fehlenden Segmente an den realen, nächsten existierenden
// Vorfahren angehängt. Symlinks/Junctions werden auf jedem existierenden
// Teil des Pfades aufgelöst – auch wenn ihr Ziel noch nicht existiert
// (sonst könnte ein toter Link beim Schreiben nach außen zeigen).
function realPath(target, depth = 0) {
  const resolved = path.resolve(target);
  if (depth > 32) return resolved;
  let current = resolved;
  const tail = [];
  for (let step = 0; step < 128; step += 1) {
    try {
      const real = fs.realpathSync(current);
      return tail.length ? path.join(real, ...tail.slice().reverse()) : real;
    } catch (error) {
      let linkTarget = null;
      try {
        const stat = fs.lstatSync(current);
        if (stat.isSymbolicLink()) linkTarget = fs.readlinkSync(current);
      } catch (lstatError) { /* Pfad existiert (noch) nicht */ }
      if (linkTarget != null) {
        const redirected = realPath(path.resolve(path.dirname(current), linkTarget), depth + 1);
        return tail.length ? path.join(redirected, ...tail.slice().reverse()) : redirected;
      }
      const parent = path.dirname(current);
      if (parent === current) return resolved;
      tail.push(path.basename(current));
      current = parent;
    }
  }
  return resolved;
}

function insideRealPath(base, target) {
  const root = realPath(base);
  const full = realPath(target);
  if (samePath(root, full)) return true;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (process.platform === 'win32') {
    return full.toLowerCase().startsWith(prefix.toLowerCase());
  }
  return full.startsWith(prefix);
}

// Prüft den lexikalischen Pfad und danach den realen Pfad gegen den
// Plugin-Ordner. Ein Symlink oder eine Junction innerhalb des Ordners darf
// nicht nach außen zeigen.
function safePath(root, value) {
  const target = insideDirectory(root, value);
  if (!target) throw new Error('Pfad liegt außerhalb des Plugin-Ordners.');
  if (!insideRealPath(root, target)) {
    throw new Error('Pfad verlässt den Plugin-Ordner über einen Link (Symlink/Junction).');
  }
  return target;
}

function filesFacade(root, permissions) {
  const demand = () => {
    if (!permissions.includes('files')) throw new Error('Modul gesperrt (Permission "files" fehlt): fs');
  };
  const guard = (fn) => (...args) => {
    demand();
    return fn(...args);
  };
  const safe = (value) => safePath(root, value);
  const wrap1 = (fn) => guard((target, ...rest) => fn(safe(target), ...rest));
  const wrap2 = (fn) => guard((from, to, ...rest) => fn(safe(from), safe(to), ...rest));
  const promises = {
    readFile: wrap1(fs.promises.readFile),
    writeFile: wrap1(fs.promises.writeFile),
    appendFile: wrap1(fs.promises.appendFile),
    mkdir: wrap1(fs.promises.mkdir),
    readdir: wrap1(fs.promises.readdir),
    stat: wrap1(fs.promises.stat),
    lstat: wrap1(fs.promises.lstat),
    unlink: wrap1(fs.promises.unlink),
    rm: wrap1(fs.promises.rm),
    rename: wrap2(fs.promises.rename),
    copyFile: wrap2(fs.promises.copyFile)
  };
  const readFileCallback = guard((target, options, callback) => {
    if (typeof options === 'function') return fs.readFile(safe(target), options);
    return fs.readFile(safe(target), options, callback);
  });
  const writeFileCallback = guard((target, data, options, callback) => {
    if (typeof options === 'function') return fs.writeFile(safe(target), data, options);
    return fs.writeFile(safe(target), data, options, callback);
  });
  const facade = {
    constants: fs.constants,
    promises,
    readFileSync: wrap1(fs.readFileSync),
    writeFileSync: wrap1(fs.writeFileSync),
    appendFileSync: wrap1(fs.appendFileSync),
    existsSync: wrap1(fs.existsSync),
    mkdirSync: wrap1(fs.mkdirSync),
    readdirSync: wrap1(fs.readdirSync),
    statSync: wrap1(fs.statSync),
    lstatSync: wrap1(fs.lstatSync),
    unlinkSync: wrap1(fs.unlinkSync),
    rmSync: wrap1(fs.rmSync),
    renameSync: wrap2(fs.renameSync),
    copyFileSync: wrap2(fs.copyFileSync),
    createReadStream: wrap1(fs.createReadStream),
    createWriteStream: wrap1(fs.createWriteStream),
    readFile: readFileCallback,
    writeFile: writeFileCallback
  };
  return facade;
}

// ctx.files mit dem bisherigen, engen Vertrag.
function contextFiles(root) {
  const resolve = (relative) => safePath(root, relative);
  return {
    readFile: (relative) => {
      const file = resolve(relative);
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_PLUGIN_FILE_BYTES) throw new Error('Datei nicht lesbar oder zu groß.');
      return fs.readFileSync(file);
    },
    readText: (relative) => fs.readFileSync(resolve(relative), 'utf8').slice(0, MAX_PLUGIN_FILE_BYTES),
    writeFile: (relative, data) => {
      const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data == null ? '' : data), 'utf8');
      if (body.length > MAX_PLUGIN_FILE_BYTES) throw new Error('Datei zu groß (max. 1 MB).');
      const file = resolve(relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
      return body.length;
    },
    list: (relative = '.') => fs.readdirSync(resolve(relative)).slice(0, 200)
  };
}

// --- QuickJS-Hostdienste -------------------------------------------------
//
// Diese Funktionen laufen im Runner-Prozess (Node), niemals in der Isolate.
// Sie nehmen nur JSON-Strings/primitive Werte an und geben nur JSON-Werte
// zurück. Die Permission-Prüfung ist hier zentral; der Gastcode kann die
// Host-Funktionen zwar aufrufen, aber nicht an der Prüfung vorbei.

function hasCapability(name) {
  return state.capabilities && state.capabilities[name] === true;
}

function plainHeaders(input) {
  const result = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
  let count = 0;
  for (const [key, value] of Object.entries(input)) {
    if (count >= 32) break;
    if (!/^[A-Za-z0-9-]{1,64}$/.test(key)) continue;
    if (typeof value !== 'string' || value.length > 400) continue;
    if (/[\r\n]/.test(value)) continue;
    result[key] = value;
    count += 1;
  }
  return result;
}

const FETCH_PRIVATE_HINT = ' – Permission "network-private" fehlt.';
const FETCH_ALWAYS_BLOCKED_HINT = ' – Link-Local/Multicast/reserviert bleibt immer gesperrt.';

// Übersetzt die Policy-Meldung aus net-policy.js in Plugin-Sprache und
// ergänzt bei gesperrten Zielen den Grund. Link-Local, Multicast und
// reservierte Adressen bleiben auch mit `network-private` gesperrt; ein
// Hinweis auf die fehlende Permission wäre dort irreführend.
function fetchPolicyMessage(target, message, allowPrivate) {
  const text = cleanText(message, 120)
    .replace(/^Webhook-URL\b/, 'Ziel')
    .replace(/^Webhook-Ziel\b/, 'Ziel')
    .replace(/^Webhook-Host\b/, 'Ziel-Host');
  if (!/gesperrte Adresse|lokaler Hostname/i.test(text)) return text;
  if (allowPrivate) return `${text}${FETCH_ALWAYS_BLOCKED_HINT}`;
  const host = stripIpv6Brackets(target && target.hostname);
  if (host && net.isIP(host) && addressBlocked(host, true)) {
    // IP-Literal in Link-Local/Multicast/reserviert: Opt-in hilft nicht.
    return `${text}${FETCH_ALWAYS_BLOCKED_HINT}`;
  }
  return `${text}${FETCH_PRIVATE_HINT}`;
}

// `ctx.fetch` mit derselben Policy wie Webhooks: Ziel genau einmal auflösen,
// alle Datensätze prüfen, an die geprüfte Adresse binden (IP-Pinning) und
// Host-/SNI-Name beibehalten. Private/loopback-Ziele nur mit
// `network-private`; Link-Local, Multicast und reservierte Adressen nie.
// Redirects werden nicht verfolgt (3xx geht als Antwort an das Plugin).
//
// `context` dient Tests (injizierter Lookup/Capabilities); im Runner kommen
// Lookup und Capabilities aus dem Prozesszustand.
async function quickjsFetch(payload, context = {}) {
  const capabilities = context && context.capabilities ? context.capabilities : state.capabilities;
  const allowed = (name) => Boolean(capabilities && capabilities[name] === true);
  if (!allowed('network')) throw new Error('Netzwerk gesperrt (Permission "network" fehlt).');
  const raw = cleanText(payload && payload.url, 2000);
  let target;
  try { target = new URL(raw); } catch (error) { throw new Error('URL ist ungültig.'); }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('Nur http(s) erlaubt.');
  const options = payload && payload.options && typeof payload.options === 'object' ? payload.options : {};
  const method = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(options.method || 'GET').toUpperCase())
    ? String(options.method || 'GET').toUpperCase()
    : 'GET';
  const headers = plainHeaders(options.headers);
  let body;
  if (method !== 'GET' && method !== 'HEAD' && options.body != null) {
    body = String(options.body);
    if (body.length > MAX_PLUGIN_FILE_BYTES) throw new Error('Anfrage-Body ist zu groß (max. 1 MB).');
  }
  const requestedTimeout = Math.round(Number(options.timeout));
  const timeout = Number.isFinite(requestedTimeout) ? Math.max(100, Math.min(5000, requestedTimeout)) : 5000;
  const allowPrivate = allowed('network-private');
  const lookup = context && typeof context.lookup === 'function' ? context.lookup : dns.promises.lookup;
  const resolution = await resolveTarget(target.href, { allowPrivate, lookup });
  if (!resolution.ok) throw new Error(fetchPolicyMessage(target, resolution.error, allowPrivate));
  try {
    const response = await pinnedRequest({
      target: target.href,
      pinned: resolution,
      method,
      headers,
      body,
      timeoutMs: timeout,
      maxBytes: MAX_FETCH_BYTES
    });
    // pinnedRequest kappt bei maxBytes; ein gekappter Body wäre still
    // beschädigt (z. B. abgeschnittenes JSON) und wird deshalb abgelehnt.
    if (response.truncated === true) {
      throw new Error(`Antwort ist zu groß (max. ${Math.round(MAX_FETCH_BYTES / 1024 / 1024)} MB).`);
    }
    const responseHeaders = {};
    let headerCount = 0;
    for (const [key, value] of Object.entries(response.headers || {})) {
      if (headerCount >= 32) break;
      const text = Array.isArray(value) ? value.join(', ') : value;
      if (text == null) continue;
      responseHeaders[cleanText(key, 64)] = cleanText(text, 400);
      headerCount += 1;
    }
    const text = String(response.body == null ? '' : response.body);
    const status = Number(response.status) || 0;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: responseHeaders,
      body: text.slice(0, MAX_FETCH_BYTES)
    };
  } catch (error) {
    const text = cleanText(error && error.message ? error.message : error, 200);
    if (/Zeitüberschreitung/.test(text)) throw new Error(`Zeitüberschreitung nach ${timeout} ms.`);
    throw new Error(text || 'Netzwerkfehler.');
  }
}

function quickjsFiles(name, payload) {
  if (!hasCapability('files')) throw new Error('Dateien gesperrt (Permission "files" fehlt).');
  const relative = cleanText(payload && payload.path, 400) || '.';
  const full = safePath(state.dir, relative);
  if (name === 'files.readText') {
    const stat = fs.statSync(full);
    if (!stat.isFile()) throw new Error('Pfad ist keine Datei.');
    if (stat.size > MAX_PLUGIN_FILE_BYTES) throw new Error('Datei ist zu groß (max. 1 MB).');
    return fs.readFileSync(full, 'utf8').slice(0, MAX_PLUGIN_FILE_BYTES);
  }
  if (name === 'files.writeText') {
    const body = Buffer.from(String(payload && payload.data == null ? '' : payload.data), 'utf8');
    if (body.length > MAX_PLUGIN_FILE_BYTES) throw new Error('Datei zu groß (max. 1 MB).');
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
    return { bytes: body.length };
  }
  if (name === 'files.list') {
    const stat = fs.statSync(full);
    if (!stat.isDirectory()) throw new Error('Pfad ist kein Ordner.');
    return fs.readdirSync(full).slice(0, 200).map((entry) => String(entry));
  }
  throw new Error(`Unbekannte Datei-Operation: ${name}`);
}

async function quickjsHostCall(name, payload, meta) {
  switch (cleanText(name, 32)) {
    case 'action': {
      const requested = cleanText(payload && payload.name, 96);
      if (!requested) throw new Error('Aktionsname fehlt.');
      const key = requested.startsWith(`${state.manifest && state.manifest.id}/`)
        ? requested.slice((state.manifest.id || '').length + 1)
        : requested;
      if (!state.quickjs) throw new Error('Sandbox ist nicht geladen.');
      const depth = Number(meta && meta.depth) || 0;
      if (depth >= 4) throw new Error('Zu viele verschachtelte Plugin-Aktionen.');
      const result = await state.quickjs.callAction(key, payload ? payload.payload : null, {
        sourceIp: meta && meta.sourceIp,
        button: meta && meta.button,
        runId: meta && meta.runId,
        depth: depth + 1
      }, depth + 1);
      if (result.ok === false) throw new Error(result.error || 'Plugin-Aktion abgelehnt.');
      return result;
    }
    case 'bridge.get': {
      if (!state.capabilities.bridge) throw new Error('Brücke gesperrt (Permission "bridge" fehlt).');
      const requestPath = cleanText(payload && payload.path, 400);
      if (!requestPath.startsWith('/') || requestPath.startsWith('//')) throw new Error('Brücken-Pfad ist ungültig.');
      if (!/^\/[A-Za-z0-9_./?=&:%-]{0,398}$/.test(requestPath)) throw new Error('Brücken-Pfad ist ungültig.');
      const data = await bridgeRequest(meta && meta.runId, requestPath, {
        method: 'GET',
        timeout: Math.max(100, Math.min(5000, Number(payload && payload.options && payload.options.timeout) || 5000))
      });
      return data;
    }
    case 'fetch':
      return quickjsFetch(payload);
    case 'files.readText':
    case 'files.writeText':
    case 'files.list':
      return quickjsFiles(cleanText(name, 32), payload);
    default:
      throw new Error('Host-Aufruf nicht freigegeben.');
  }
}

function quickjsHost() {
  return {
    call: (name, payload, callMeta) => quickjsHostCall(name, payload, callMeta || {}),
    toast: (message, callMeta) => send({
      type: 'toast',
      runId: callMeta && callMeta.runId,
      title: cleanText(message && message.title, 40) || 'Plugin',
      body: cleanText(message && message.body, 120)
    }),
    view: (message, callMeta) => send({ type: 'view', runId: callMeta && callMeta.runId, view: message ? message.view : null }),
    files: (op, payload) => quickjsFiles(`files.${op}`, payload),
    log: (level, message) => send({ type: 'log', level, message: cleanText(message, 200) })
  };
}

function limitedProcess(dir) {
  return {
    platform: process.platform,
    arch: process.arch,
    version: process.version,
    versions: { node: process.versions.node, electron: process.versions.electron || '' },
    env: {},
    argv: [],
    cwd: () => dir,
    nextTick: (callback, ...args) => process.nextTick(callback, ...args),
    on: () => {},
    once: () => {},
    off: () => {},
    exit: () => { throw new Error('process.exit ist für Plugins gesperrt.'); }
  };
}

const ALWAYS_SAFE = new Set([
  'path', 'url', 'util', 'events', 'string_decoder', 'querystring', 'punycode',
  'buffer', 'assert', 'crypto', 'os'
]);
const FILES_MODULES = new Set(['fs', 'fs/promises']);
const NETWORK_MODULES = new Set(['http', 'https', 'net', 'tls', 'dgram', 'dns']);

function normalizeBuiltin(request) {
  return String(request || '').replace(/^node:/, '');
}

function makeSandbox(root, permissions) {
  const grantFiles = permissions.includes('files');
  const grantNetwork = permissions.includes('network');
  const sandbox = {
    console: {
      log: (...args) => send({ type: 'log', level: 'info', message: args.map((entry) => cleanText(typeof entry === 'string' ? entry : JSON.stringify(entry), 200)).join(' ') }),
      info: (...args) => send({ type: 'log', level: 'info', message: args.map((entry) => cleanText(typeof entry === 'string' ? entry : JSON.stringify(entry), 200)).join(' ') }),
      warn: (...args) => send({ type: 'log', level: 'warn', message: args.map((entry) => cleanText(typeof entry === 'string' ? entry : JSON.stringify(entry), 200)).join(' ') }),
      error: (...args) => send({ type: 'log', level: 'error', message: args.map((entry) => cleanText(typeof entry === 'string' ? entry : JSON.stringify(entry), 200)).join(' ') })
    },
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    atob: typeof atob === 'function' ? atob : undefined,
    btoa: typeof btoa === 'function' ? btoa : undefined,
    structuredClone: typeof structuredClone === 'function' ? structuredClone : undefined,
    process: limitedProcess(root)
  };
  if (grantNetwork && typeof fetch === 'function') sandbox.fetch = fetch;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  return vm.createContext(sandbox, { name: 'vita-plugin' });
}

function builtinModule(name, permissions) {
  const clean = normalizeBuiltin(name);
  if (ALWAYS_SAFE.has(clean)) {
    try { return require(clean); } catch (error) { throw new Error(`Modul nicht verfügbar: ${name}`); }
  }
  if (FILES_MODULES.has(clean)) {
    const facade = filesFacade(state.dir, permissions);
    return clean === 'fs/promises' ? facade.promises : facade;
  }
  if (NETWORK_MODULES.has(clean)) {
    if (permissions.includes('network')) return require(clean);
    // require() bleibt erlaubt (viele Plugins importieren oben), jede
    // Nutzung wird ohne Permission abgewiesen.
    return new Proxy(require(clean), {
      get(target, property) {
        const value = target[property];
        if (typeof value !== 'function') return value;
        return () => { throw new Error(`Modul gesperrt (Permission "network" fehlt): ${clean}`); };
      }
    });
  }
  throw new Error(`Modul nicht erlaubt: ${name}`);
}

function resolveModuleFile(root, fromDir, request) {
  const base = path.isAbsolute(request) ? path.resolve(request) : path.resolve(fromDir, request);
  const candidates = [base, `${base}.js`, `${base}.json`];
  for (const candidate of candidates) {
    const safe = insideDirectory(root, candidate);
    if (!safe) throw new Error('Pfad liegt außerhalb des Plugin-Ordners.');
    if (!insideRealPath(root, safe)) {
      throw new Error('Modul verlässt den Plugin-Ordner über einen Link (Symlink/Junction).');
    }
    try {
      if (fs.statSync(safe).isFile()) return safe;
    } catch (error) { /* nächster Kandidat */ }
  }
  throw new Error(`Modul nicht gefunden: ${request}`);
}

function executeModule(full, source, permissions, sandbox, cache) {
  if (cache.has(full)) return cache.get(full).exports;
  if (/\.json$/i.test(full)) {
    const parsed = JSON.parse(source);
    cache.set(full, { exports: parsed });
    return parsed;
  }
  const module = { exports: {}, id: full, filename: full, loaded: false, children: [], paths: [] };
  cache.set(full, module);
  const requireFunction = (request) => {
    const name = String(request == null ? '' : request);
    if (name.startsWith('.') || path.isAbsolute(name)) {
      const resolved = resolveModuleFile(state.dir, path.dirname(full), name);
      if (cache.has(resolved)) return cache.get(resolved).exports;
      const nestedSource = fs.readFileSync(resolved, 'utf8');
      return executeModule(resolved, nestedSource, permissions, sandbox, cache);
    }
    return builtinModule(name, permissions);
  };
  requireFunction.resolve = (request) => resolveModuleFile(state.dir, path.dirname(full), String(request || ''));
  requireFunction.cache = {};
  requireFunction.main = undefined;
  const wrapped = new vm.Script(Module.wrap(source), { filename: full, displayErrors: true })
    .runInContext(sandbox);
  wrapped.call(module.exports, module.exports, requireFunction, module, full, path.dirname(full));
  module.loaded = true;
  return module.exports;
}

function loadModule(full, permissions) {
  const source = fs.readFileSync(full, 'utf8');
  const sandbox = makeSandbox(state.dir, permissions);
  const cache = new Map();
  return executeModule(full, source, permissions, sandbox, cache);
}

function readJsonManifest(file) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    return null;
  }
}

// Liest `permissions` statisch aus dem Quelltext (Bereich vor `actions`),
// ohne Plugin-Code auszuführen. `null` heißt: nicht deklariert.
function inlinePermissions(source) {
  const text = String(source || '');
  const actionsAt = text.search(/\bactions\s*:/);
  const region = actionsAt > 0 ? text.slice(0, actionsAt) : text;
  const block = region.match(/\bpermissions\s*:\s*\[([\s\S]*?)\]/);
  if (!block) return null;
  const values = [];
  for (const match of block[1].matchAll(/['"]([^'"]+)['"]/g)) values.push(match[1]);
  return cleanPermissions(values);
}

// Ermittelt die finalen Permissions vor dem ersten Load: Sidecar-Manifest
// (`<plugin.js>.manifest.json`) vor Inline-Manifest im Quelltext. So muss das
// Plugin nicht erst ohne Rechte ausgeführt werden, nur um sein Manifest zu
// lesen.
function manifestPermissions(full) {
  const sidecar = readJsonManifest(`${full}.manifest.json`);
  if (sidecar && Array.isArray(sidecar.permissions)) {
    return { permissions: cleanPermissions(sidecar.permissions), declared: true };
  }
  const parent = path.dirname(full);
  if (!samePath(parent, path.resolve(state.dir))) {
    const sibling = readJsonManifest(path.join(parent, 'manifest.json'));
    if (sibling && Array.isArray(sibling.permissions)) {
      return { permissions: cleanPermissions(sibling.permissions), declared: true };
    }
  }
  try {
    const inline = inlinePermissions(fs.readFileSync(full, 'utf8'));
    if (inline) return { permissions: inline, declared: true };
  } catch (error) { /* Datei wird beim Laden erneut geprüft */ }
  return { permissions: [], declared: false };
}

function resolveLoadPermissions(full, input) {
  const provided = cleanPermissions(input);
  const fromManifest = manifestPermissions(full);
  // Eine vom Host übergebene, nicht-leere Liste ist bereits die geprüfte
  // Endfassung. Fehlt sie, gilt das Manifest (Sidecar/Inline).
  if (provided.length) {
    return { permissions: provided, declared: fromManifest.declared };
  }
  return fromManifest;
}

const state = {
  dir: '',
  file: '',
  module: null,
  manifest: null,
  runtime: 'quickjs',
  quickjs: null,
  memoryLimit: MAX_PLUGIN_MEMORY,
  stackLimit: MAX_PLUGIN_STACK,
  permissions: [],
  declaredPermissions: false,
  capabilities: { network: false, files: false, bridge: false, 'network-private': false },
  actions: new Map(),
  actionList: [],
  active: false,
  currentRunId: 0,
  requests: new Map()
};

let send = () => {};

function bridgeRequest(runId, requestPath, options) {
  return new Promise((resolve, reject) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => {
      state.requests.delete(requestId);
      reject(new Error('Brücken-Anfrage ohne Antwort.'));
    }, 10000);
    state.requests.set(requestId, { resolve, reject, timer });
    send({
      type: 'request',
      requestId,
      runId,
      path: cleanText(requestPath, 400),
      options: options && typeof options === 'object' ? options : {}
    });
  });
}

function makeContext(runContext, runId) {
  const caps = state.capabilities;
  const notify = (title, body) => send({ type: 'notify', runId, title: cleanText(title, 40) || 'Plugin', body: cleanText(body, 120) });
  const ctx = {
    id: state.manifest ? state.manifest.id : '',
    permissions: state.permissions.slice(),
    request: caps.bridge ? (requestPath, options) => bridgeRequest(runId, requestPath, options) : null,
    notify,
    // API-v2-Aliase (für Node-Plugins, die beide Formen nutzen).
    toast: (title, body) => {
      if (body === undefined) return notify(state.manifest ? state.manifest.name : 'Plugin', title);
      return notify(title, body);
    },
    view: (value) => send({ type: 'view', runId, view: value === undefined ? null : value }),
    log: (message) => send({ type: 'log', level: 'info', message: cleanText(message, 200) }),
    warn: (message) => send({ type: 'log', level: 'warn', message: cleanText(message, 200) }),
    sourceIp: cleanText(runContext && runContext.sourceIp, 64),
    button: runContext && runContext.button && typeof runContext.button === 'object' ? { ...runContext.button } : null
  };
  if (caps.network) {
    ctx.fetch = (input, init) => {
      const target = typeof input === 'string' ? input : (input && input.url) || '';
      let protocol = '';
      try { protocol = new URL(target).protocol; } catch (error) { protocol = ''; }
      if (protocol !== 'http:' && protocol !== 'https:') throw new Error('Nur http(s) erlaubt.');
      return fetch(input, init);
    };
  }
  if (caps.files) {
    try { ctx.files = contextFiles(state.dir); } catch (error) { ctx.files = null; }
  }
  return ctx;
}

async function handleRun(message) {
  const runId = message.runId;
  const loaded = state.runtime === 'quickjs' ? Boolean(state.quickjs) : Boolean(state.module);
  if (!state.active || !loaded) {
    send({ type: 'result', runId, ok: false, error: 'Plugin ist nicht geladen.' });
    return;
  }
  if (message.capabilities && typeof message.capabilities === 'object') {
    state.capabilities = {
      network: message.capabilities.network === true,
      files: message.capabilities.files === true,
      bridge: message.capabilities.bridge === true,
      'network-private': message.capabilities['network-private'] === true
    };
    if (state.quickjs) state.quickjs.capabilities = { ...state.capabilities };
  }
  state.currentRunId = runId;
  let result;
  if (state.runtime === 'quickjs') {
    const actionKey = String(message.actionKey || '');
    if (!state.quickjs.actionKeys.has(actionKey)) {
      send({ type: 'result', runId, ok: false, error: 'Plugin-Aktion nicht gefunden.' });
      return;
    }
    try {
      result = await state.quickjs.callAction(actionKey, message.payload, {
        runId,
        sourceIp: message.context && message.context.sourceIp,
        button: message.context && message.context.button,
        depth: 0
      });
    } catch (error) {
      const text = error && error.message ? error.message : String(error);
      const interrupted = /Zeitüberschreitung|interrupted/i.test(text);
      if (interrupted && !state.quickjs.closed) {
        // Nach einem Interrupt ist der Runtime-Zustand nicht mehr als
        // verlässlich anzusehen; der Runner-Prozess wird beendet.
        send({ type: 'fatal', error: `Zeitüberschreitung: Aktion nach ${state.quickjs.timeoutMs} ms unterbrochen.` });
        return;
      }
      send({ type: 'result', runId, ok: false, thrown: true, error: cleanText(text, 200) });
      return;
    }
    if (result && result.ok === false) {
      if (/Zeitüberschreitung|Speicherlimit/i.test(result.error || '')) {
        send({ type: 'fatal', error: cleanText(result.error, 200) });
        return;
      }
      send({ type: 'result', runId, ok: false, thrown: result.thrown === true, error: cleanText(result.error || 'Plugin-Aktion abgelehnt.', 200) });
      return;
    }
    send({
      type: 'result',
      runId,
      ok: true,
      message: result && result.message ? cleanText(result.message, 160) : ''
    });
    return;
  }
  const handler = state.actions.get(String(message.actionKey || ''));
  if (!handler) {
    send({ type: 'result', runId, ok: false, error: 'Plugin-Aktion nicht gefunden.' });
    return;
  }
  try {
    result = await handler(makeContext(message.context, runId), message.payload);
  } catch (error) {
    const text = error && error.message ? error.message : String(error);
    send({ type: 'result', runId, ok: false, thrown: true, error: cleanText(text, 200) });
    return;
  }
  if (result && typeof result === 'object' && result.ok === false) {
    send({ type: 'result', runId, ok: false, error: cleanText(result.error || 'Plugin-Aktion abgelehnt.', 200) });
    return;
  }
  send({
    type: 'result',
    runId,
    ok: true,
    message: result && result.message ? cleanText(result.message, 160) : ''
  });
}

function emitLoaded() {
  send({
    type: 'loaded',
    manifest: state.manifest,
    signature: cleanText(state.module && state.module.signature, 400),
    actions: state.actionList,
    declaredPermissions: state.declaredPermissions,
    capabilities: state.capabilities,
    runtime: state.runtime,
    sandbox: state.runtime,
    memoryLimit: state.runtime === 'quickjs' ? state.memoryLimit : 0,
    stackLimit: state.runtime === 'quickjs' ? state.stackLimit : 0
  });
}

function closeSandbox() {
  if (!state.quickjs) return;
  try { state.quickjs.close(); } catch (error) { /* egal */ }
  state.quickjs = null;
}

async function loadPlugin(message) {
  const dir = path.resolve(String(message.dir || ''));
  state.dir = dir;
  const full = safePath(dir, message.file);
  if (!/\.js$/i.test(full)) throw new Error('Plugin-Datei muss eine .js-Datei sein.');
  const runtime = cleanRuntime(message.runtime) || 'quickjs';

  // Permissions stehen vor dem ersten Load fest: Sidecar-Manifest, sonst
  // Inline-Manifest. Top-Level-Code darf niemals ohne die finalen Rechte
  // laufen.
  const resolved = resolveLoadPermissions(full, message.permissions);
  const permissions = resolved.permissions;
  const declared = message.declaredPermissions === true || resolved.declared;
  // QuickJS-Plugins bekommen nur ausdrücklich gelistete Permissions. Bei
  // Node-Plugins bleibt das alte Verhalten (ohne Manifest gilt die Brücke
  // als erlaubt), weil sie ausschließlich signiert+vertraut laufen.
  const effectiveDeclared = runtime === 'quickjs' ? true : declared;

  // Ein Runner-Prozess lädt genau eine Plugin-Datei genau einmal. Ein
  // wiederholter Load (etwa eine Sonde ohne Permissions) bekommt den bereits
  // geladenen Stand gemeldet, ohne Top-Level-Code erneut auszuführen.
  if (state.active && samePath(state.file, full) && state.runtime === runtime) {
    emitLoaded();
    return;
  }

  closeSandbox();
  state.module = null;
  state.actions = new Map();
  state.actionList = [];

  let manifest;
  if (runtime === 'quickjs') {
    const sandbox = new QuickJsSandbox({
      id: cleanText(message.id, 32) || path.basename(full).replace(/\.js$/i, ''),
      name: cleanText(message.name, 48) || cleanText(message.id, 32) || 'Plugin',
      source: fs.readFileSync(full, 'utf8'),
      filename: path.basename(full),
      permissions,
      capabilities: {
        network: permissions.includes('network'),
        files: permissions.includes('files'),
        bridge: effectiveDeclared ? permissions.includes('bridge') : true,
        'network-private': permissions.includes('network-private')
      },
      memoryLimit: message.memoryLimit || MAX_PLUGIN_MEMORY,
      stackLimit: message.stackLimit || MAX_PLUGIN_STACK,
      timeoutMs: message.actionTimeout || 5000,
      host: quickjsHost()
    });
    let loaded;
    try {
      loaded = await sandbox.load();
    } catch (error) {
      try { sandbox.close(); } catch (closeError) { /* egal */ }
      throw error;
    }
    state.quickjs = sandbox;
    manifest = manifestProjection({ ...loaded.manifest, permissions });
    state.memoryLimit = loaded.memoryLimit;
    state.stackLimit = loaded.stackLimit;
    state.actionList = Array.isArray(loaded.actions) ? loaded.actions.slice(0, 64) : [];
  } else {
    const finalModule = loadModule(full, permissions);
    manifest = manifestProjection(finalModule);
    state.module = finalModule;
    state.memoryLimit = 0;
    state.stackLimit = 0;
    const source = finalModule && finalModule.actions && typeof finalModule.actions === 'object' ? finalModule.actions : {};
    for (const key of Object.keys(source).sort()) {
      const value = source[key];
      const run = typeof value === 'function' ? value : value && typeof value.run === 'function' ? value.run : null;
      if (!run) continue;
      const title = value && typeof value.title === 'string' ? cleanText(value.title, 48) : cleanText(key, 40);
      if (!title) continue;
      state.actions.set(key, run);
      state.actionList.push({ key, title });
    }
  }

  state.file = full;
  state.runtime = runtime;
  state.manifest = manifest;
  state.permissions = permissions;
  state.declaredPermissions = declared;
  state.capabilities = {
    network: permissions.includes('network'),
    files: permissions.includes('files'),
    bridge: effectiveDeclared ? permissions.includes('bridge') : true,
    'network-private': permissions.includes('network-private')
  };
  state.active = true;
  emitLoaded();
}

function handleMessage(message) {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'load') {
    loadPlugin(message).catch((error) => {
      state.active = false;
      closeSandbox();
      send({ type: 'load-error', error: error && error.message ? error.message : String(error) });
    });
    return;
  }
  if (message.type === 'run') {
    handleRun(message).catch((error) => {
      send({ type: 'result', runId: message.runId, ok: false, error: cleanText(error && error.message, 200) });
    });
    return;
  }
  if (message.type === 'request-result') {
    const pending = state.requests.get(message.requestId);
    if (!pending) return;
    state.requests.delete(message.requestId);
    clearTimeout(pending.timer);
    if (message.ok) pending.resolve(message.data);
    else pending.reject(new Error(message.error || 'Brücken-Anfrage fehlgeschlagen.'));
    return;
  }
  if (message.type === 'shutdown') {
    closeSandbox();
    process.exit(0);
  }
}

function isRunnerMain() {
  if (process.parentPort && typeof process.parentPort.postMessage === 'function') return true;
  if (typeof process.send === 'function') return true;
  return require.main === module;
}

function start() {
  if (process.parentPort && typeof process.parentPort.postMessage === 'function') {
    send = (message) => process.parentPort.postMessage(message);
    process.parentPort.on('message', (event) => handleMessage(event && event.data));
  } else if (typeof process.send === 'function') {
    send = (message) => process.send(message);
    process.on('message', handleMessage);
    process.on('disconnect', () => process.exit(0));
  } else {
    return;
  }
  process.on('uncaughtException', (error) => {
    send({ type: 'fatal', error: cleanText(error && error.message ? error.message : error, 200) });
  });
  process.on('unhandledRejection', (error) => {
    send({ type: 'fatal', error: cleanText(error && error.message ? error.message : error, 200) });
  });
}

if (isRunnerMain()) start();

module.exports = {
  PERMISSIONS,
  RUNTIMES,
  cleanPermissions,
  cleanRuntime,
  cleanText,
  stableStringify,
  manifestProjection,
  canonicalManifest,
  insideDirectory,
  quickjsFetch,
  MAX_COPY_FILES,
  MAX_FETCH_BYTES,
  MAX_PLUGIN_MEMORY,
  MAX_PLUGIN_STACK
};
