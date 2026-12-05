'use strict';

// Tests für die QuickJS-Plugin-Sandbox (Vertraulichkeit, Permissions,
// Grenzen) und die Runtime-Wahl des PluginHost.

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { PluginHost, canonicalManifest, manifestProjection } = require('../electron/plugin-host');
const { QuickJsSandbox, DEFAULT_MEMORY_LIMIT, DEFAULT_TIMEOUT_MS } = require('../electron/plugin-quickjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-qjs-'));
const pluginDir = path.join(root, 'plugins');
const outsideDir = path.join(root, 'outside');
fs.mkdirSync(pluginDir, { recursive: true });
fs.mkdirSync(outsideDir, { recursive: true });
fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'STRENG GEHEIM', 'utf8');

let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

function writePlugin(file, source) {
  fs.writeFileSync(path.join(pluginDir, file), source, 'utf8');
}

function serialize(value) {
  return JSON.stringify(value);
}

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    return await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  assert.equal(DEFAULT_TIMEOUT_MS, 5000, 'Standard-Interrupt muss bei 5 s liegen');
  assert.equal(DEFAULT_MEMORY_LIMIT, 16 * 1024 * 1024, 'Standard-Memory-Limit muss 16 MB sein');

  // --- 1. Escape-Versuche und Rechteverweigerung -------------------------
  writePlugin('escape.js', `'use strict';
module.exports = {
  id: 'escape',
  name: 'Escape',
  version: '1.0.0',
  runtime: 'quickjs',
  permissions: [],
  actions: {
    probe: async function (ctx) {
      var checks = [];
      checks.push(typeof require === 'undefined');
      checks.push(typeof process === 'undefined');
      checks.push(typeof Buffer === 'undefined');
      checks.push(typeof WebAssembly === 'undefined');
      try { Function('return process')(); checks.push(false); } catch (error) { checks.push(true); }
      try { await import('fs'); checks.push(false); } catch (error) { checks.push(/gesperrt/i.test(String(error && error.message || error))); }
      try { checks.push(JSON.parse(await __vitaCall('files.readText', JSON.stringify({ path: 'secret.txt' }))).ok !== true); } catch (error) { checks.push(true); }
      try { checks.push(JSON.parse(await __vitaCall('fetch', JSON.stringify({ url: 'http://127.0.0.1:1/' }))).ok !== true); } catch (error) { checks.push(true); }
      try { checks.push(JSON.parse(await __vitaCall('bridge.get', JSON.stringify({ path: '/summary' }))).ok !== true); } catch (error) { checks.push(true); }
      checks.push(typeof ctx.files === 'undefined');
      checks.push(typeof ctx.bridge === 'undefined');
      checks.push(typeof ctx.fetch === 'undefined');
      checks.push(ctx.request === null);
      return { ok: true, message: checks.map(function (value) { return value ? '1' : '0'; }).join('') };
    }
  }
};
`);

  const escapeHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, actionTimeout: 4000 });
  await escapeHost.load();
  const escapeEntry = escapeHost.list().plugins.find((entry) => entry.id === 'escape');
  assert.equal(Boolean(escapeEntry), true, 'Escape-Plugin fehlt');
  assert.equal(escapeEntry.runtime, 'quickjs');
  assert.equal(escapeEntry.sandbox, 'quickjs');
  assert.equal(escapeEntry.memoryLimit, DEFAULT_MEMORY_LIMIT);
  const escapeResult = await escapeHost.run('escape/probe', {});
  assert.equal(escapeResult.message, '1111111111111',
    `Escape-Prüfungen fehlgeschlagen: ${escapeResult.message}`);
  ok('Escape-Versuche erreichen den Host nicht; ohne Permissions werden RPCs verweigert');

  // --- 2. Permissions: toast/view/bridge/fetch/files ---------------------
  // Der lokale Testserver läuft auf 127.0.0.1; `ctx.fetch` braucht dafür
  // zusätzlich `network-private`. Die Netzwerk-Policy selbst prüft
  // `tools/plugin-net-policy-test.js`.
  let receiver = null;
  await withServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      receiver = { url: request.url, method: request.method, body };
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ hello: 'world', url: request.url }));
    });
  }, async (baseUrl) => {
    writePlugin('granted.js', `'use strict';
module.exports = {
  id: 'granted',
  name: 'Granted',
  version: '1.0.0',
  runtime: 'quickjs',
  permissions: ['network', 'network-private', 'files', 'bridge'],
  actions: {
    work: async function (ctx, payload) {
      ctx.toast('Hallo', 'Welt');
      ctx.view({ text: 'Ansicht aktiv' });
      var bridgeData = await ctx.bridge.get('/summary');
      var response = await ctx.fetch(${JSON.stringify(`${baseUrl}/data?x=1`)});
      ctx.files.writeText('state/nested.txt', 'abc');
      var text = ctx.files.readText('state/nested.txt');
      var entries = ctx.files.list('state');
      var nested = await ctx.action('second', { n: payload.n + 1 });
      ctx.view({ detail: {
        bridge: bridgeData,
        fetchStatus: response.status,
        fetchBody: JSON.parse(response.body).hello,
        text: text,
        entries: entries,
        nested: nested.message
      } });
      return { ok: true, message: 'work ok' };
    },
    second: async function (ctx, payload) {
      return { ok: true, message: 'second:' + payload.n };
    },
    traverseRead: async function (ctx) {
      try { ctx.files.readText('../outside/secret.txt'); return { ok: true, message: 'gelesen' }; }
      catch (error) { return { ok: true, message: 'blocked:' + error.message }; }
    },
    traverseWrite: async function (ctx) {
      try { ctx.files.writeText('../outside/secret.txt', 'überschrieben'); return { ok: true, message: 'geschrieben' }; }
      catch (error) { return { ok: true, message: 'blocked:' + error.message }; }
    },
    symlinkRead: async function (ctx) {
      try { ctx.files.readText('link-out/secret.txt'); return { ok: true, message: 'gelesen' }; }
      catch (error) { return { ok: true, message: 'blocked:' + error.message }; }
    },
    fail: async function () { throw new Error('Absichtlich kaputt'); }
  }
};
`);
    const grantedHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, actionTimeout: 4000 });
    await grantedHost.load();
    const toasts = [];
    const views = [];
    const result = await grantedHost.run('granted/work', {
      payload: { n: 1 },
      request: async (requestPath) => ({ path: requestPath, ok: true }),
      notify: (title, body) => toasts.push({ title, body }),
      view: (view) => views.push(view)
    });
    assert.equal(result.message, 'work ok');
    assert.deepEqual(toasts[0], { title: 'Hallo', body: 'Welt' });
    assert.deepEqual(views[0], { text: 'Ansicht aktiv' });
    const data = views[1] && views[1].detail;
    assert.equal(Boolean(data), true, 'Detail-View fehlt');
    assert.deepEqual(data.bridge, { path: '/summary', ok: true });
    assert.equal(data.fetchStatus, 200);
    assert.equal(data.fetchBody, 'world');
    assert.equal(data.text, 'abc');
    assert.deepEqual(data.entries, ['nested.txt']);
    assert.equal(data.nested, 'second:2');
    assert.equal(fs.readFileSync(path.join(pluginDir, 'state', 'nested.txt'), 'utf8'), 'abc');
    assert.equal(receiver.url, '/data?x=1');
    assert.equal(receiver.method, 'GET');
    ok('toast/view/bridge/fetch/files und verschachtelte ctx.action funktionieren mit Permissions');

    const traversal = await grantedHost.run('granted/traverseRead', {});
    assert.match(traversal.message, /blocked:.*außerhalb/);
    const traversalWrite = await grantedHost.run('granted/traverseWrite', {});
    assert.match(traversalWrite.message, /blocked:.*außerhalb/);
    assert.equal(fs.readFileSync(path.join(outsideDir, 'secret.txt'), 'utf8'), 'STRENG GEHEIM');
    ok('Pfad-Traversal wird für Lesen und Schreiben blockiert');

    let linkCreated = false;
    try {
      fs.symlinkSync(outsideDir, path.join(pluginDir, 'link-out'), 'junction');
      linkCreated = true;
    } catch (error) {
      linkCreated = false;
    }
    if (linkCreated) {
      const symlinkRead = await grantedHost.run('granted/symlinkRead', {});
      assert.match(symlinkRead.message, /blocked:.*(Link|außerhalb)/i);
      fs.unlinkSync(path.join(pluginDir, 'link-out'));
      ok('Symlink/Junction aus dem Plugin-Ordner nach außen wird blockiert');
    } else {
      console.log('  - Symlink-Test übersprungen (keine Junction-Rechte)');
    }

    await assert.rejects(() => grantedHost.run('granted/fail', {}), /Absichtlich kaputt/);
    const listed = grantedHost.list().plugins.find((entry) => entry.id === 'granted');
    assert.match(listed.lastError, /Absichtlich kaputt/);
    assert.equal(listed.runtime, 'quickjs');
    assert.equal(listed.sandbox, 'quickjs');
    assert.equal(listed.memoryLimit, DEFAULT_MEMORY_LIMIT);
    ok('Status/list enthält runtime, sandbox, memoryLimit und lastError');
  });

  // --- 3. Runtime-Wahl: node nur signiert+vertraut -----------------------
  writePlugin('nodereq.js', `'use strict';
module.exports = {
  id: 'nodereq',
  name: 'Node erzwungen',
  version: '1.0.0',
  runtime: 'node',
  actions: { ping: { title: 'Ping', run: async function () { return { ok: true, message: 'node' }; } } }
};
`);
  const policyHost = new PluginHost({ dir: pluginDir, allowUnsigned: true });
  await policyHost.load();
  const blockedNode = policyHost.list().plugins.find((entry) => entry.id === 'nodereq');
  assert.equal(Boolean(blockedNode), true);
  assert.equal(blockedNode.blocked, true);
  assert.equal(blockedNode.enabled, false);
  assert.match(blockedNode.lastError, /nur für signierte und vertraute/i);
  await assert.rejects(() => policyHost.run('nodereq/ping', {}), /gesperrt/);
  ok('Unsigniertes runtime "node" wird klar blockiert (kein stiller Fallback)');

  const keys = crypto.generateKeyPairSync('ed25519');
  const publicKey = String(keys.publicKey.export({ type: 'spki', format: 'pem' }));
  const signPlugin = (file, source, manifestInput) => {
    const full = path.join(pluginDir, file);
    fs.writeFileSync(full, source, 'utf8');
    const moduleHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    const manifest = manifestProjection({ ...manifestInput, moduleHash });
    const signature = crypto.sign(
      null,
      Buffer.from(canonicalManifest(manifest), 'utf8'),
      keys.privateKey
    ).toString('base64');
    fs.writeFileSync(`${full}.manifest.json`, JSON.stringify({ ...manifest, signature }, null, 2), 'utf8');
  };

  signPlugin(
    'trusted-node.js',
    `'use strict';
var nodePath = require('node:path');
module.exports = {
  id: 'trustednode',
  name: 'Treuer Node-Plugin',
  version: '1.0.0',
  runtime: 'node',
  actions: {
    legacy: {
      title: 'Legacy',
      run: async function (ctx) {
        return { ok: true, message: 'node=' + process.version + ';join=' + nodePath.join('a', 'b') };
      }
    }
  }
};
`,
    { id: 'trustednode', name: 'Treuer Node-Plugin', version: '1.0.0', publisher: 'acme', permissions: [], runtime: 'node' }
  );
  signPlugin(
    'trusted-default.js',
    `'use strict';
module.exports = {
  id: 'trusteddefault',
  name: 'Treuer Default',
  version: '1.0.0',
  actions: { legacy: { title: 'Legacy', run: async function () { return { ok: true, message: 'process=' + typeof process }; } } }
};
`,
    { id: 'trusteddefault', name: 'Treuer Default', version: '1.0.0', publisher: 'acme', permissions: [] }
  );
  signPlugin(
    'trusted-quickjs.js',
    `'use strict';
module.exports = {
  id: 'trustedqjs',
  name: 'Treuer QuickJS',
  version: '1.0.0',
  runtime: 'quickjs',
  actions: { ping: async function () { return { ok: true, message: 'qjs-process=' + typeof process }; } }
};
`,
    { id: 'trustedqjs', name: 'Treuer QuickJS', version: '1.0.0', publisher: 'acme', permissions: [], runtime: 'quickjs' }
  );
  // Tamper: runtime nach der Signatur auf "quickjs" ändern (ohne erneute
  // Signatur) muss die Signatur brechen, nicht die Runtime wechseln.
  signPlugin(
    'tamper-runtime.js',
    `'use strict';
module.exports = {
  id: 'tamperruntime',
  name: 'Tamper Runtime',
  version: '1.0.0',
  runtime: 'node',
  actions: { ping: { title: 'Ping', run: async function () { return { ok: true, message: 'node' }; } } }
};
`,
    { id: 'tamperruntime', name: 'Tamper Runtime', version: '1.0.0', publisher: 'acme', permissions: [], runtime: 'node' }
  );
  const tamperSidecar = JSON.parse(fs.readFileSync(path.join(pluginDir, 'tamper-runtime.js.manifest.json'), 'utf8'));
  tamperSidecar.runtime = 'quickjs';
  fs.writeFileSync(path.join(pluginDir, 'tamper-runtime.js.manifest.json'), JSON.stringify(tamperSidecar, null, 2), 'utf8');

  const trustedHost = new PluginHost({ dir: pluginDir, trustedPublishers: { acme: publicKey } });
  await trustedHost.load();
  const trustedNode = trustedHost.list().plugins.find((entry) => entry.id === 'trustednode');
  assert.equal(trustedNode.runtime, 'node');
  assert.equal(trustedNode.sandbox, 'node');
  assert.equal(trustedNode.memoryLimit, 0);
  const legacyResult = await trustedHost.run('trustednode/legacy', {});
  assert.match(legacyResult.message, /node=v\d+/);
  assert.match(legacyResult.message, /join=a[\\/]b/);
  const trustedDefault = trustedHost.list().plugins.find((entry) => entry.id === 'trusteddefault');
  assert.equal(trustedDefault.runtime, 'node', 'Vertraute Legacy-Plugins bleiben auf Node');
  const trustedQuickJs = trustedHost.list().plugins.find((entry) => entry.id === 'trustedqjs');
  assert.equal(trustedQuickJs.runtime, 'quickjs');
  assert.equal((await trustedHost.run('trustedqjs/ping', {})).message, 'qjs-process=undefined');
  const tamperedRuntime = trustedHost.list().plugins.find((entry) => entry.id === 'tamperruntime');
  assert.equal(tamperedRuntime.enabled, false);
  assert.equal(tamperedRuntime.loaded, false);
  assert.match(tamperedRuntime.lastError, /Signatur|moduleHash/i);
  ok('Signiert+vertraut: runtime "node" lädt Legacy, Default bleibt Node, runtime "quickjs" nutzt Sandbox, nachträgliches runtime-Feld bricht die Signatur');

  // --- 4. Grenzen direkt an der Sandbox ----------------------------------
  const loopSandbox = new QuickJsSandbox({
    id: 'loop',
    name: 'Loop',
    source: `module.exports = { id: 'loop', name: 'Loop', version: '1.0.0', actions: { spin: function () { while (true) {} } } };`,
    timeoutMs: 300,
    host: {}
  });
  await loopSandbox.load();
  const loopStart = Date.now();
  const loopResult = await loopSandbox.callAction('spin', {}, {});
  assert.equal(loopResult.ok, false);
  assert.match(loopResult.error, /Zeitüberschreitung/);
  const loopMs = Date.now() - loopStart;
  assert.ok(loopMs < 3000, `Interrupt muss nach ca. 300 ms greifen, war ${loopMs} ms`);
  loopSandbox.close();
  ok(`Endlosschleife wird per Interrupt gestoppt (${loopMs} ms)`);

  const memSandbox = new QuickJsSandbox({
    id: 'mem',
    name: 'Mem',
    source: `module.exports = { id: 'mem', name: 'Mem', version: '1.0.0', actions: { grow: function () { var a = []; while (true) { a.push(new Array(100000).fill(7)); } } } };`,
    timeoutMs: 8000,
    host: {}
  });
  await memSandbox.load();
  const memResult = await memSandbox.callAction('grow', {}, {});
  assert.equal(memResult.ok, false);
  assert.match(memResult.error, /Speicherlimit|out of memory/i);
  memSandbox.close();
  ok(`Memory-Limit (${Math.round(DEFAULT_MEMORY_LIMIT / 1024 / 1024)} MB) greift`);

  const pendingSandbox = new QuickJsSandbox({
    id: 'pending',
    name: 'Pending',
    source: `module.exports = { id: 'pending', name: 'Pending', version: '1.0.0', actions: { wait: function () { return new Promise(function () {}); } } };`,
    timeoutMs: 300,
    host: {}
  });
  await pendingSandbox.load();
  const pendingStart = Date.now();
  await assert.rejects(() => pendingSandbox.callAction('wait', {}, {}), /Zeitüberschreitung/);
  assert.ok(Date.now() - pendingStart < 3000);
  assert.equal(pendingSandbox.poisoned, true);
  pendingSandbox.close();
  ok('Nie auflösende Promise wird per Watchdog beendet (kein Hänger)');

  fs.rmSync(path.join(pluginDir, 'state'), { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} Sandbox-Tests bestanden.`);
}

main().catch((error) => {
  console.error('✗ Test fehlgeschlagen:', error && error.message ? error.message : error);
  console.error(error && error.stack ? error.stack : '');
  process.exit(1);
});
