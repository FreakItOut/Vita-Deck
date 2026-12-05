'use strict';

// QuickJS-Sandbox für Vita-Deck-Plugins.
//
// Plugin-Code läuft in einer QuickJS-Isolate (WASM), nicht in V8. Der Sandbox
// hat keine Node- oder Host-Objekte: kein `require`, kein `process`, kein
// `Buffer`, kein `fs`, kein `fetch` und keine Host-Referenzen. Alles, was ein
// Plugin nach außen tun darf, läuft über explizite Host-Funktionen, die nur
// JSON-Strings und primitive Werte austauschen. Die eigentliche
// Rechteprüfung (Permissions, Pfade, Bridge-Allowlist) liegt beim Aufrufer
// (`electron/plugin-runner.js`), nicht im Gastcode.
//
// Grenzen: Memory-Limit (Standard 16 MB), Stack-Limit (Standard 512 KB) und
// ein Interrupt nach `timeoutMs` (Standard 5 s) pro Aktion. Ein Plugin kann
// keine V8-Objekte erreichen, weil es gar nicht in V8 läuft.

const DEFAULT_MEMORY_LIMIT = 16 * 1024 * 1024;
const DEFAULT_STACK_LIMIT = 512 * 1024;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_SOURCE_BYTES = 1024 * 1024;
const MAX_RESULT_BYTES = 256 * 1024;
const MAX_RPC_PAYLOAD = 1024 * 1024;
const MAX_TIMERS = 32;

let quickJsPromise = null;

function loadQuickJs() {
  if (!quickJsPromise) {
    quickJsPromise = Promise.resolve()
      .then(() => require('quickjs-emscripten'))
      .then((mod) => mod.getQuickJS())
      .catch((error) => {
        quickJsPromise = null;
        throw new Error(`QuickJS-Sandbox nicht verfügbar: ${error && error.message ? error.message : error}`);
      });
  }
  return quickJsPromise;
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

// Vertrauenswürdiger Prelude: baut die ctx-Fassade ausschließlich aus
// Host-Funktionen und JSON. Der Plugin-Code sieht keine Host-Referenz.
const PRELUDE = `(function () {
  'use strict';
  function safeText(value, max) {
    var text;
    try { text = typeof value === 'string' ? value : String(value); } catch (error) { text = 'Fehler'; }
    text = text.replace(/[\\u0000-\\u001f]/g, ' ');
    return text.slice(0, max);
  }
  function hostCall(name, payload) {
    var body;
    try { body = JSON.stringify(payload === undefined ? null : payload); } catch (error) {
      return Promise.reject(new Error('Payload ist nicht serialisierbar.'));
    }
    if (typeof body !== 'string') body = 'null';
    return __vitaCall(name, body).then(function (raw) {
      var env;
      try { env = JSON.parse(raw); } catch (error) { throw new Error('Ungültige Host-Antwort.'); }
      if (!env || env.ok !== true) {
        var failure = new Error(safeText(env && env.error, 200) || 'Host-Aufruf fehlgeschlagen.');
        failure.code = safeText(env && env.code, 32);
        throw failure;
      }
      return env.data;
    });
  }
  function makeCtx(infoText) {
    var info = {};
    try { info = JSON.parse(infoText) || {}; } catch (error) { info = {}; }
    var permissions = Array.isArray(info.permissions) ? info.permissions.slice(0, 8) : [];
    var caps = (info.capabilities && typeof info.capabilities === 'object') ? info.capabilities : {};
    function allowed(name) {
      if (caps && typeof caps[name] === 'boolean') return caps[name] === true;
      return permissions.indexOf(name) !== -1;
    }
    var ctx = {
      id: safeText(info.id, 32),
      name: safeText(info.name, 48),
      permissions: permissions,
      runtime: 'quickjs',
      sourceIp: safeText(info.sourceIp, 64),
      button: (info.button && typeof info.button === 'object') ? info.button : null,
      toast: function (title, body) {
        var heading = title;
        var text = body;
        if (body === undefined) { text = title; heading = info.name || info.id || 'Plugin'; }
        __vitaToast(JSON.stringify({
          title: safeText(heading == null ? 'Plugin' : heading, 40),
          body: safeText(text == null ? '' : text, 120)
        }));
        return true;
      },
      view: function (view) {
        var raw = '';
        try { raw = JSON.stringify(view === undefined ? null : view); } catch (error) { raw = '"nicht serialisierbar"'; }
        __vitaView(String(raw).slice(0, 8192));
        return true;
      },
      log: function (message) { __vitaLog('info', safeText(message, 200)); },
      warn: function (message) { __vitaLog('warn', safeText(message, 200)); },
      error: function (message) { __vitaLog('error', safeText(message, 200)); }
    };
    if (allowed('bridge')) {
      ctx.bridge = {
        get: function (path, options) {
          return hostCall('bridge.get', { path: safeText(path, 400), options: options || {} });
        }
      };
      // Kompatibilität mit der alten API v1.
      ctx.request = function (path, options) { return ctx.bridge.get(path, options); };
    } else {
      ctx.request = null;
    }
    if (allowed('network')) {
      ctx.fetch = function (url, options) {
        return hostCall('fetch', { url: safeText(url, 2000), options: options || {} });
      };
    }
    if (allowed('files')) {
      function syncFiles(op, path, data) {
        var raw = __vitaFiles(op, safeText(path, 400), data == null ? '' : String(data));
        var env;
        try { env = JSON.parse(raw); } catch (error) { throw new Error('Ungültige Host-Antwort.'); }
        if (!env || env.ok !== true) throw new Error(safeText(env && env.error, 200) || 'Dateizugriff fehlgeschlagen.');
        return env.data;
      }
      ctx.files = {
        readText: function (path) { return syncFiles('readText', path, ''); },
        writeText: function (path, data) { return syncFiles('writeText', path, data); },
        list: function (path) { return syncFiles('list', path === undefined ? '.' : path, ''); }
      };
      // Kompatibilität mit der alten API v1 (synchrone Aufrufe).
      ctx.files.writeFile = ctx.files.writeText;
      ctx.files.readFile = ctx.files.readText;
    }
    ctx.action = function (name, payload) {
      return hostCall('action', { name: safeText(name, 96), payload: payload === undefined ? null : payload });
    };
    return ctx;
  }
  function normalize(value) {
    if (value === undefined || value === null) return { message: '' };
    if (typeof value === 'string') return { message: safeText(value, 160) };
    if (typeof value === 'object') {
      var out = {};
      if (typeof value.ok === 'boolean') out.ok = value.ok;
      if (value.message !== undefined) out.message = safeText(value.message, 160);
      if (value.error !== undefined) out.error = safeText(value.error, 200);
      if (out.ok === undefined && out.message === undefined) {
        var json = '';
        try { json = JSON.stringify(value); } catch (error) { json = ''; }
        out.message = safeText(json, 160);
      }
      return out;
    }
    return { message: safeText(value, 160) };
  }
  globalThis.__vitaMakeCtx = makeCtx;
  globalThis.__vitaInvoke = function (key, infoText, payloadText) {
    var actions = globalThis.__vitaActions || {};
    var entry = actions[key];
    var run = typeof entry === 'function' ? entry : (entry && typeof entry.run === 'function' ? entry.run : null);
    if (!run) return Promise.resolve(JSON.stringify({ ok: false, error: 'Plugin-Aktion nicht gefunden.' }));
    var payload = null;
    if (payloadText) { try { payload = JSON.parse(payloadText); } catch (error) { payload = null; } }
    var ctx;
    try { ctx = makeCtx(infoText); } catch (error) {
      return Promise.resolve(JSON.stringify({ ok: false, error: safeText(error && error.message, 200) }));
    }
    return Promise.resolve().then(function () { return run(ctx, payload); }).then(function (value) {
      try { return JSON.stringify(normalize(value)); } catch (error) {
        return JSON.stringify({ ok: false, error: 'Ergebnis ist nicht serialisierbar.' });
      }
    }, function (error) {
      return JSON.stringify({ ok: false, thrown: true, error: safeText(error && error.message ? error.message : error, 200) });
    });
  };
  globalThis.console = {
    log: function () { var parts = []; for (var i = 0; i < arguments.length; i++) { parts.push(arguments[i]); } __vitaLog('info', safeText(parts.join(' '), 200)); },
    info: function () { var parts = []; for (var i = 0; i < arguments.length; i++) { parts.push(arguments[i]); } __vitaLog('info', safeText(parts.join(' '), 200)); },
    warn: function () { var parts = []; for (var i = 0; i < arguments.length; i++) { parts.push(arguments[i]); } __vitaLog('warn', safeText(parts.join(' '), 200)); },
    error: function () { var parts = []; for (var i = 0; i < arguments.length; i++) { parts.push(arguments[i]); } __vitaLog('error', safeText(parts.join(' '), 200)); }
  };
  globalThis.setTimeout = function (callback, delay) {
    if (typeof callback !== 'function') throw new TypeError('setTimeout erwartet eine Funktion.');
    return __vitaSetTimeout(callback, Math.max(0, Math.min(5000, Number(delay) || 0)));
  };
  globalThis.clearTimeout = function (id) { __vitaClearTimeout(Number(id) || 0); };
  globalThis.setInterval = function () { throw new Error('setInterval ist in der QuickJS-Sandbox nicht verfügbar.'); };
  globalThis.clearInterval = function () { /* no-op */ };
  globalThis.queueMicrotask = function (callback) {
    if (typeof callback !== 'function') throw new TypeError('queueMicrotask erwartet eine Funktion.');
    Promise.resolve().then(callback);
  };
})();`;

const ACTION_LIST_SCRIPT = `(function () {
  var source = globalThis.__vitaActions;
  if (!source || typeof source !== 'object') return '[]';
  var out = [];
  try {
    var keys = Object.keys(source).sort();
    for (var index = 0; index < keys.length && index < 64; index += 1) {
      var key = keys[index];
      var value = source[key];
      var run = typeof value === 'function' ? value : (value && typeof value.run === 'function' ? value.run : null);
      if (!run) continue;
      var title = (value && typeof value.title === 'string') ? value.title : key;
      out.push({ key: String(key).slice(0, 40), title: String(title).slice(0, 48) });
    }
  } catch (error) {
    return '[]';
  }
  return JSON.stringify(out);
})()`;

const STRINGIFY_ERROR_SCRIPT = `(function (error) {
  try {
    if (error && typeof error.message === 'string') return String(error.message);
    return String(error);
  } catch (inner) {
    return 'Unbekannter Fehler';
  }
})`;

class QuickJsSandbox {
  constructor(options = {}) {
    this.id = cleanText(options.id, 32) || 'plugin';
    this.name = cleanText(options.name, 48) || this.id;
    this.source = String(options.source == null ? '' : options.source);
    this.filename = cleanText(options.filename, 240) || 'plugin.js';
    this.permissions = Array.isArray(options.permissions)
      ? options.permissions.map((entry) => cleanText(entry, 16)).filter(Boolean)
      : [];
    this.capabilities = options.capabilities && typeof options.capabilities === 'object'
      ? {
        network: options.capabilities.network === true,
        files: options.capabilities.files === true,
        bridge: options.capabilities.bridge === true
      }
      : {
        network: this.permissions.includes('network'),
        files: this.permissions.includes('files'),
        bridge: this.permissions.includes('bridge')
      };
    this.memoryLimit = clampInt(options.memoryLimit, 1024 * 1024, 256 * 1024 * 1024, DEFAULT_MEMORY_LIMIT);
    this.stackLimit = clampInt(options.stackLimit, 64 * 1024, 16 * 1024 * 1024, DEFAULT_STACK_LIMIT);
    this.timeoutMs = clampInt(options.timeoutMs, 100, 60000, DEFAULT_TIMEOUT_MS);
    this.host = options.host && typeof options.host === 'object' ? options.host : {};

    this.QuickJS = null;
    this.runtime = null;
    this.ctx = null;
    this.closed = false;
    this.poisoned = false;
    this.deadline = 0;
    this.currentMeta = null;
    this.timers = new Map();
    this.timerSequence = 0;
    this.queue = Promise.resolve();
    this.actionKeys = new Set();
    this.actions = [];
  }

  async load() {
    if (this.closed) throw new Error('Sandbox ist geschlossen.');
    if (this.source.length > MAX_SOURCE_BYTES) throw new Error('Plugin-Datei ist zu groß.');
    const QuickJS = await loadQuickJs();
    this.QuickJS = QuickJS;
    const runtime = QuickJS.newRuntime();
    this.runtime = runtime;
    runtime.setMemoryLimit(this.memoryLimit);
    runtime.setMaxStackSize(this.stackLimit);
    runtime.setInterruptHandler(() => this.deadline > 0 && Date.now() > this.deadline);
    // Module sind gesperrt. Der Loader liefert einen Fehler, damit `import()`
    // in der Isolate abgelehnt wird und niemals den Host erreicht.
    runtime.setModuleLoader(() => {
      throw new Error('Module (import) sind in der QuickJS-Sandbox gesperrt.');
    });
    const ctx = runtime.newContext();
    this.ctx = ctx;
    this.installHostFunctions();
    this.evalTrusted(PRELUDE, 'vita-prelude.js');
    this.deadline = Date.now() + this.timeoutMs;
    try {
      const exportsHandle = this.evaluateModule();
      try {
        const manifest = this.readManifest(exportsHandle);
        const actions = this.registerActions(exportsHandle);
        return { manifest, actions, memoryLimit: this.memoryLimit, stackLimit: this.stackLimit, runtime: 'quickjs' };
      } finally {
        exportsHandle.dispose();
      }
    } finally {
      this.deadline = 0;
    }
  }

  enqueue(task) {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => {});
    return next;
  }

  callAction(key, payload, meta, depth = 0) {
    if (depth > 0) return this.invokeAction(key, payload, meta, depth);
    return this.enqueue(() => this.invokeAction(key, payload, meta, 0));
  }

  async invokeAction(key, payload, meta, depth) {
    if (this.closed) throw new Error('Sandbox ist geschlossen.');
    const actionKey = cleanText(key, 96);
    if (!this.actionKeys.has(actionKey)) throw new Error('Plugin-Aktion nicht gefunden.');
    const ctx = this.ctx;
    const info = {
      id: this.id,
      name: this.name,
      permissions: this.permissions.slice(),
      capabilities: {
        network: this.capabilities.network === true,
        files: this.capabilities.files === true,
        bridge: this.capabilities.bridge === true
      },
      sourceIp: cleanText(meta && meta.sourceIp, 64),
      button: meta && meta.button && typeof meta.button === 'object' ? meta.button : null
    };
    const infoText = JSON.stringify(info);
    let payloadText = 'null';
    try {
      payloadText = JSON.stringify(payload === undefined ? null : payload);
    } catch (error) {
      payloadText = 'null';
    }
    if (typeof payloadText !== 'string' || payloadText.length > MAX_RPC_PAYLOAD) payloadText = 'null';

    const previousDeadline = this.deadline;
    const previousMeta = this.currentMeta;
    this.currentMeta = { ...(meta || {}), depth };
    this.deadline = Date.now() + this.timeoutMs;
    let invokeHandle = null;
    let keyHandle = null;
    let infoHandle = null;
    let payloadHandle = null;
    let promiseHandle = null;
    let callResult = null;
    try {
      invokeHandle = ctx.getProp(ctx.global, '__vitaInvoke');
      keyHandle = ctx.newString(actionKey);
      infoHandle = ctx.newString(infoText);
      payloadHandle = ctx.newString(payloadText);
      callResult = ctx.callFunction(invokeHandle, ctx.undefined, keyHandle, infoHandle, payloadHandle);
      if (callResult.error) {
        const message = this.errorMessage(callResult.error);
        callResult.error.dispose();
        callResult = null;
        throw new Error(message);
      }
      promiseHandle = callResult.value;
      callResult = null;
      const native = ctx.resolvePromise(promiseHandle);
      try { ctx.runtime.executePendingJobs(); } catch (error) { /* Guest-Fehler kommen über die Promise */ }
      const settled = await this.awaitWithWatchdog(native);
      if (settled.error) {
        const message = this.errorMessage(settled.error);
        settled.error.dispose();
        this.poisoned = true;
        if (/interrupted/i.test(message)) {
          throw new Error(`Zeitüberschreitung: Aktion nach ${this.timeoutMs} ms unterbrochen.`);
        }
        if (/out of memory/i.test(message)) throw new Error('Speicherlimit der Sandbox überschritten.');
        throw new Error(message);
      }
      if (!settled.value) throw new Error('Plugin-Aktion lieferte kein Ergebnis.');
      let json = '';
      try { json = ctx.getString(settled.value); } catch (error) { json = ''; }
      settled.value.dispose();
      if (!json || json.length > MAX_RESULT_BYTES) throw new Error('Plugin-Ergebnis ist zu groß oder leer.');
      let parsed;
      try { parsed = JSON.parse(json); } catch (error) { throw new Error('Plugin-Ergebnis ist kein gültiges JSON.'); }
      if (!parsed || typeof parsed !== 'object') throw new Error('Plugin-Ergebnis ist ungültig.');
      let problem = cleanText(parsed.error, 200);
      if (/interrupted/i.test(problem)) {
        problem = `Zeitüberschreitung: Aktion nach ${this.timeoutMs} ms unterbrochen.`;
        this.poisoned = true;
      } else if (/out of memory/i.test(problem)) {
        problem = 'Speicherlimit der Sandbox überschritten.';
        this.poisoned = true;
      }
      return {
        ok: parsed.ok !== false,
        message: cleanText(parsed.message, 160),
        error: problem,
        thrown: parsed.thrown === true
      };
    } finally {
      if (callResult && callResult.error) callResult.error.dispose();
      if (promiseHandle) { try { promiseHandle.dispose(); } catch (error) { /* bereits freigegeben */ } }
      for (const handle of [invokeHandle, keyHandle, infoHandle, payloadHandle]) {
        if (handle) { try { handle.dispose(); } catch (error) { /* bereits freigegeben */ } }
      }
      if (depth === 0) {
        this.clearTimers();
        this.currentMeta = null;
        this.deadline = 0;
      } else {
        this.currentMeta = previousMeta;
        this.deadline = previousDeadline;
      }
    }
  }

  awaitWithWatchdog(native) {
    const nativeGuarded = Promise.resolve(native);
    nativeGuarded.catch(() => {});
    let timer = null;
    const watchdog = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        this.poisoned = true;
        reject(new Error(`Zeitüberschreitung: Aktion nach ${this.timeoutMs} ms unterbrochen.`));
      }, this.timeoutMs + 50);
    });
    return Promise.race([nativeGuarded, watchdog]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  installHostFunctions() {
    const ctx = this.ctx;
    const register = (name, implementation) => {
      const handle = ctx.newFunction(name, implementation);
      try { ctx.setProp(ctx.global, name, handle); } finally { handle.dispose(); }
    };
    register('__vitaCall', (nameHandle, payloadHandle) => {
      const name = cleanText(this.tryGetString(nameHandle, 64), 64);
      const payloadText = this.tryGetString(payloadHandle, MAX_RPC_PAYLOAD);
      const deferred = ctx.newPromise();
      const meta = { ...(this.currentMeta || {}) };
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        try { ctx.runtime.executePendingJobs(); } catch (error) { /* Gastfehler */ }
        try { deferred.dispose(); } catch (error) { /* bereits freigegeben */ }
      };
      deferred.settled.then(finish);
      Promise.resolve()
        .then(() => this.dispatch(name, this.parseJson(payloadText), meta))
        .then((data) => {
          if (this.closed) return;
          const json = this.serializeEnvelope({ ok: true, data: data === undefined ? null : data });
          deferred.resolve(ctx.newString(json));
        }, (error) => {
          if (this.closed) return;
          const json = this.serializeEnvelope({
            ok: false,
            error: cleanText(error && error.message ? error.message : error, 200),
            code: cleanText(error && error.code, 32)
          });
          // Auch Fehler werden als Envelope aufgelöst; der Prelude wirft
          // daraus einen sauberen Gast-Fehler. So gelangen keine Host-Fehler
          // (und keine Stacks) ungefiltert in die Isolate.
          deferred.resolve(ctx.newString(json));
        });
      return deferred.handle;
    });
    register('__vitaLog', (levelHandle, messageHandle) => {
      const level = cleanText(this.tryGetString(levelHandle, 8), 8);
      const message = cleanText(this.tryGetString(messageHandle, 200), 200);
      this.emitLog(level, message);
      return ctx.undefined;
    });
    register('__vitaToast', (jsonHandle) => {
      const parsed = this.parseJson(this.tryGetString(jsonHandle, 4096));
      const title = cleanText(parsed && parsed.title, 40) || 'Plugin';
      const body = cleanText(parsed && parsed.body, 120);
      this.emit('toast', { title, body: body || (parsed && cleanText(parsed.message, 120)) || '' });
      return ctx.true;
    });
    register('__vitaView', (jsonHandle) => {
      const raw = this.tryGetString(jsonHandle, 8192);
      let value = null;
      try { value = JSON.parse(raw); } catch (error) { value = { text: cleanText(raw, 200) }; }
      this.emit('view', { view: value });
      return ctx.true;
    });
    register('__vitaFiles', (opHandle, pathHandle, dataHandle) => {
      const op = cleanText(this.tryGetString(opHandle, 16), 16);
      let data = '';
      try { data = this.ctx.getString(dataHandle); } catch (error) { data = ''; }
      const payload = {
        path: this.tryGetString(pathHandle, 400),
        data
      };
      let envelope;
      try {
        if (!this.host || typeof this.host.files !== 'function') throw new Error('Dateizugriff nicht verfügbar.');
        const data = this.host.files(op, payload);
        envelope = { ok: true, data: data === undefined ? null : data };
      } catch (error) {
        envelope = { ok: false, error: cleanText(error && error.message ? error.message : error, 200) };
      }
      return ctx.newString(this.serializeEnvelope(envelope));
    });
    register('__vitaSetTimeout', (callbackHandle, delayHandle) => {
      if (this.timers.size >= MAX_TIMERS) throw new Error('Zu viele Timer.');
      if (ctx.typeof(callbackHandle) !== 'function') throw new Error('setTimeout erwartet eine Funktion.');
      const delay = clampInt(ctx.getNumber(delayHandle), 0, 5000, 0);
      this.timerSequence += 1;
      const id = this.timerSequence;
      const handle = callbackHandle.dup();
      const timer = setTimeout(() => {
        this.timers.delete(id);
        if (this.closed) { handle.dispose(); return; }
        try {
          const result = ctx.callFunction(handle, ctx.undefined);
          if (result.error) { this.emitLog('error', this.errorMessage(result.error)); result.error.dispose(); }
          else if (result.value) result.value.dispose();
          else if (result.value === undefined) { /* nichts */ }
          try { ctx.runtime.executePendingJobs(); } catch (error) { /* Gastfehler */ }
        } catch (error) {
          this.emitLog('error', cleanText(error && error.message ? error.message : error, 200));
        } finally {
          handle.dispose();
        }
      }, delay);
      this.timers.set(id, { timer, handle });
      return ctx.newNumber(id);
    });
    register('__vitaClearTimeout', (idHandle) => {
      const id = clampInt(ctx.getNumber(idHandle), 0, Number.MAX_SAFE_INTEGER, 0);
      const entry = this.timers.get(id);
      if (!entry) return ctx.undefined;
      this.timers.delete(id);
      clearTimeout(entry.timer);
      try { entry.handle.dispose(); } catch (error) { /* bereits freigegeben */ }
      return ctx.undefined;
    });
  }

  async dispatch(name, payload, meta) {
    const call = this.host && typeof this.host.call === 'function' ? this.host.call : null;
    if (!call) throw new Error('Host-Aufruf nicht verfügbar.');
    return call(name, payload, meta);
  }

  clearTimers() {
    for (const [, entry] of this.timers) {
      clearTimeout(entry.timer);
      try { entry.handle.dispose(); } catch (error) { /* bereits freigegeben */ }
    }
    this.timers.clear();
  }

  evaluateModule() {
    const ctx = this.ctx;
    const source = this.source.replace(/^\uFEFF/, '').replace(/^#!.*\n/, '\n');
    const script = `(function (module) {\nvar exports = module.exports;\n${source}\n;return module.exports;\n})({ exports: {} })`;
    const result = ctx.evalCode(script, this.filename);
    if (result.error) {
      const message = this.errorMessage(result.error);
      result.error.dispose();
      throw new Error(`Plugin-Laden fehlgeschlagen: ${message}`);
    }
    return result.value;
  }

  evalTrusted(code, filename) {
    const result = this.ctx.evalCode(code, filename || 'vita.js');
    if (result.error) {
      const message = this.errorMessage(result.error);
      result.error.dispose();
      throw new Error(`Sandbox-Initialisierung fehlgeschlagen: ${message}`);
    }
    result.value.dispose();
  }

  readManifest(exportsHandle) {
    const ctx = this.ctx;
    const readString = (name, max) => {
      let handle = null;
      try {
        handle = ctx.getProp(exportsHandle, name);
        if (ctx.typeof(handle) !== 'string') return '';
        return cleanText(ctx.getString(handle), max);
      } finally {
        if (handle) { try { handle.dispose(); } catch (error) { /* bereits freigegeben */ } }
      }
    };
    const manifest = {
      id: readString('id', 32),
      name: readString('name', 48),
      version: readString('version', 20),
      description: readString('description', 160),
      publisher: readString('publisher', 32),
      permissions: this.permissions.slice()
    };
    return manifest;
  }

  registerActions(exportsHandle) {
    const ctx = this.ctx;
    let actionsHandle = null;
    try {
      actionsHandle = ctx.getProp(exportsHandle, 'actions');
      if (ctx.typeof(actionsHandle) !== 'object' || !actionsHandle) return [];
      ctx.setProp(ctx.global, '__vitaActions', actionsHandle);
    } finally {
      if (actionsHandle) { try { actionsHandle.dispose(); } catch (error) { /* bereits freigegeben */ } }
    }
    const listResult = ctx.evalCode(ACTION_LIST_SCRIPT, 'vita-actions.js');
    if (listResult.error) {
      const message = this.errorMessage(listResult.error);
      listResult.error.dispose();
      throw new Error(`Aktionen konnten nicht gelesen werden: ${message}`);
    }
    let raw = '';
    try { raw = ctx.getString(listResult.value); } catch (error) { raw = '[]'; }
    listResult.value.dispose();
    let parsed = [];
    try { parsed = JSON.parse(raw); } catch (error) { parsed = []; }
    const actions = [];
    for (const entry of Array.isArray(parsed) ? parsed.slice(0, 64) : []) {
      const key = cleanText(entry && entry.key, 40);
      if (!key) continue;
      this.actionKeys.add(key);
      actions.push({ key, title: cleanText(entry && entry.title, 48) || key });
    }
    return actions;
  }

  errorMessage(handle) {
    if (!handle) return 'Unbekannter Fehler';
    const ctx = this.ctx;
    let fnHandle = null;
    try {
      const script = ctx.evalCode(STRINGIFY_ERROR_SCRIPT, 'vita-error.js');
      if (script.error) { script.error.dispose(); return 'Unbekannter Fehler'; }
      fnHandle = script.value;
      const result = ctx.callFunction(fnHandle, ctx.undefined, handle);
      if (result.error) {
        const dumped = this.dumpSafe(result.error);
        result.error.dispose();
        return cleanText(dumped && dumped.message ? dumped.message : dumped, 200) || 'Unbekannter Fehler';
      }
      let text = '';
      try { text = ctx.getString(result.value); } catch (error) { text = ''; }
      result.value.dispose();
      return cleanText(text, 200) || 'Unbekannter Fehler';
    } catch (error) {
      const dumped = this.dumpSafe(handle);
      return cleanText(dumped && dumped.message ? dumped.message : error && error.message, 200) || 'Unbekannter Fehler';
    } finally {
      if (fnHandle) { try { fnHandle.dispose(); } catch (error) { /* bereits freigegeben */ } }
    }
  }

  dumpSafe(handle) {
    try { return this.ctx.dump(handle); } catch (error) { return ''; }
  }

  tryGetString(handle, max) {
    try { return this.ctx.getString(handle).slice(0, max); } catch (error) { return ''; }
  }

  parseJson(text) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  serializeEnvelope(value) {
    let json = '';
    try { json = JSON.stringify(value); } catch (error) { json = '{"ok":false,"error":"Antwort nicht serialisierbar."}'; }
    if (typeof json !== 'string') json = '{"ok":false,"error":"Antwort nicht serialisierbar."}';
    return json.slice(0, MAX_RESULT_BYTES);
  }

  emitLog(level, message) {
    if (this.host && typeof this.host.log === 'function') {
      try { this.host.log(level, cleanText(message, 200)); } catch (error) { /* Log ist optional */ }
    }
  }

  emit(kind, payload) {
    if (this.host && typeof this.host[kind] === 'function') {
      try { this.host[kind](payload, this.currentMeta || {}); } catch (error) { /* Anzeige ist optional */ }
    }
  }

  // Schließt die Sandbox. Nach einem Timeout (poisoned) werden die
  // WASM-Ressourcen bewusst nicht freigegeben, weil noch eine Promise im
  // Runtime hängt und QuickJS beim Disposal abbrechen würde. Der Runner-
  // Prozess wird in diesem Fall vom Host beendet.
  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.deadline = 0;
    if (this.poisoned) {
      this.ctx = null;
      this.runtime = null;
      return;
    }
    try { if (this.ctx) this.ctx.dispose(); } catch (error) { /* Runtime war nicht leer */ }
    try { if (this.runtime) this.runtime.dispose(); } catch (error) { /* bereits beendet */ }
    this.ctx = null;
    this.runtime = null;
  }
}

module.exports = {
  QuickJsSandbox,
  DEFAULT_MEMORY_LIMIT,
  DEFAULT_STACK_LIMIT,
  DEFAULT_TIMEOUT_MS,
  MAX_SOURCE_BYTES,
  MAX_RESULT_BYTES
};
