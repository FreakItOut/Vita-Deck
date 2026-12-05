'use strict';

/* Test der Webhook-Netzwerkregeln: Adressmatrix, DNS-Pinning, Lookup-Formen,
   Host-Header, Redirects, AllowPrivate und Timeout. Kein Internet nötig. */

const assert = require('node:assert');
const http = require('node:http');

const {
  stripIpv6Brackets,
  ipv4Blocked,
  ipv6Blocked,
  addressBlocked,
  hostnameBlocked,
  resolveTarget,
  pinnedLookup,
  pinnedRequest,
  MAX_RESPONSE_BYTES
} = require('../electron/net-policy');
const { DeckBridge } = require('../electron/bridge');

const passed = [];

function ok(name) {
  passed.push(name);
  console.log(`ok - ${name}`);
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => resolve());
  });
}

async function waitFor(predicate, timeoutMs = 3000, stepMs = 10) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return Boolean(predicate());
}

function makeBridge(config, dnsLookup) {
  const bridge = new DeckBridge({
    getConfig: () => config,
    dnsLookup,
    log: () => {}
  });
  bridge.webhookBackoffMs = [10, 20, 30];
  bridge.webhookTimeoutMs = 500;
  return bridge;
}

async function testAddressMatrix() {
  assert.equal(stripIpv6Brackets('[::1]'), '::1');
  assert.equal(stripIpv6Brackets('::1'), '::1');

  const privateAllowed = [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '100.64.0.1',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::'
  ];
  for (const address of privateAllowed) {
    assert.equal(addressBlocked(address, false), true, `${address} muss ohne Opt-in blockiert sein`);
    assert.equal(addressBlocked(address, true), false, `${address} muss mit Opt-in erlaubt sein`);
  }

  const alwaysBlocked = [
    '169.254.169.254',
    'fe80::1',
    'ff02::1',
    '224.0.0.1',
    '239.255.255.250',
    '0.0.0.0',
    '255.255.255.255',
    '::',
    '192.0.2.1',
    '198.18.0.1',
    '203.0.113.5',
    '2001:db8::1'
  ];
  for (const address of alwaysBlocked) {
    assert.equal(addressBlocked(address, false), true, `${address} muss blockiert sein`);
    assert.equal(addressBlocked(address, true), true, `${address} muss auch mit Opt-in blockiert bleiben`);
  }

  assert.equal(ipv4Blocked('8.8.8.8', false), false);
  assert.equal(ipv6Blocked('2606:4700:4700::1111', false), false);
  assert.equal(ipv4Blocked('999.1.1.1', false), true);
  ok('Adressmatrix: Loopback/privat/link-local/Multicast/reserviert');
}

async function testResolveTarget() {
  const publicRecord = { address: '93.184.216.34', family: 4 };
  let calls = 0;
  const pin = await resolveTarget('http://public.test:8080/hook?x=1', {
    lookup: async (host, options) => {
      calls += 1;
      assert.equal(host, 'public.test');
      assert.deepEqual(options, { all: true, verbatim: true });
      return [publicRecord];
    }
  });
  assert.deepEqual(pin, {
    ok: true,
    host: 'public.test',
    port: 8080,
    address: '93.184.216.34',
    family: 4,
    protocol: 'http:'
  });
  assert.equal(calls, 1, 'resolveTarget muss genau einmal auflösen');

  let ipCalls = 0;
  const literal = await resolveTarget('https://[2606:4700:4700::1111]/x', {
    lookup: async () => { ipCalls += 1; return []; }
  });
  assert.equal(literal.ok, true);
  assert.equal(literal.address, '2606:4700:4700::1111');
  assert.equal(literal.port, 443);
  assert.equal(literal.family, 6);
  assert.equal(literal.protocol, 'https:');
  assert.equal(ipCalls, 0, 'IP-Literale dürfen kein DNS aufrufen');

  const mixed = await resolveTarget('http://mixed.test/', {
    lookup: async () => [publicRecord, { address: '127.0.0.1', family: 4 }]
  });
  assert.equal(mixed.ok, false);
  assert.match(mixed.error, /gesperrte Adresse/);

  const failed = await resolveTarget('http://kaputt.test/', {
    lookup: async () => { throw new Error('ENOTFOUND'); }
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'DNS-Auflösung fehlgeschlagen.');

  const empty = await resolveTarget('http://leer.test/', { lookup: async () => [] });
  assert.equal(empty.ok, false);
  assert.equal(empty.error, 'DNS-Auflösung ohne Ergebnis.');

  for (const target of ['ftp://example.test/x', 'file:///etc/passwd']) {
    const result = await resolveTarget(target, { lookup: async () => [publicRecord] });
    assert.equal(result.ok, false);
    assert.match(result.error, /http:\/\/ oder https:\/\//);
  }
  const credentialed = await resolveTarget('http://user:pass@example.test/', { lookup: async () => [publicRecord] });
  assert.equal(credentialed.ok, false);
  assert.match(credentialed.error, /Zugangsdaten/);
  assert.equal((await resolveTarget('http://-bad_host/', { lookup: async () => [publicRecord] })).ok, false);
  assert.equal((await resolveTarget('http://127.0.0.1/', {})).ok, false);
  assert.equal((await resolveTarget('http://169.254.169.254/', { allowPrivate: true })).ok, false);

  ok('resolveTarget: Schema, Credentials, IP-Literal, gemischte Records, ein Lookup');
}

async function testLocalHostnames() {
  const names = ['localhost', 'app.localhost', 'nas.local', 'service.internal', 'printer.home.arpa'];
  for (const name of names) {
    assert.equal(hostnameBlocked(name), true, `${name} muss als lokal gelten`);
    const blocked = await resolveTarget(`http://${name}/hook`, { lookup: async () => [{ address: '93.184.216.34', family: 4 }] });
    assert.equal(blocked.ok, false, `${name} muss ohne Opt-in blockiert sein`);
    const allowed = await resolveTarget(`http://${name}/hook`, {
      allowPrivate: true,
      lookup: async () => [{ address: '127.0.0.1', family: 4 }]
    });
    assert.equal(allowed.ok, true, `${name} muss mit Opt-in erlaubt sein`);
  }
  assert.equal(hostnameBlocked('example.test'), false);
  ok('Lokale Hostnamen (.localhost/.local/.internal/.home.arpa): nur mit Opt-in');
}

async function testPinnedLookupForms() {
  const pin = { host: 'pin.test', address: '93.184.216.34', family: 4 };
  const lookup = pinnedLookup(pin);

  const arrayForm = await new Promise((resolve, reject) => {
    lookup('pin.test', { all: true, verbatim: true }, (error, records) => (error ? reject(error) : resolve(records)));
  });
  assert.deepEqual(arrayForm, [{ address: '93.184.216.34', family: 4 }], 'Node-20-Form { all: true } muss ein Array liefern');

  const numberForm = await new Promise((resolve, reject) => {
    lookup('pin.test', 4, (error, address, family) => (error ? reject(error) : resolve({ address, family })));
  });
  assert.deepEqual(numberForm, { address: '93.184.216.34', family: 4 }, 'Klassische Form lookup(host, family, cb)');

  const callbackOnly = await new Promise((resolve, reject) => {
    lookup('pin.test', (error, address, family) => (error ? reject(error) : resolve({ address, family })));
  });
  assert.deepEqual(callbackOnly, { address: '93.184.216.34', family: 4 });

  const wrongHost = await new Promise((resolve) => {
    lookup('evil.test', { all: true }, (error) => resolve(error));
  });
  assert.ok(wrongHost instanceof Error);
  assert.equal(wrongHost.message, 'DNS-Pin verletzt');
  ok('pinnedLookup: { all: true }-Array, (host, family, cb) und Pin-Verletzung');
}

async function testPinnedRequest() {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      seen.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8'), url: req.url });
      if (req.url === '/big') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(Buffer.alloc(MAX_RESPONSE_BYTES + 4096, 0x61));
        return;
      }
      res.writeHead(201, { 'Content-Type': 'application/json', 'X-Test': 'yes' });
      res.end('{"ok":true}');
    });
  });
  const port = await listen(server);
  const pin = { host: 'pin.test', port, address: '127.0.0.1', family: 4, protocol: 'http:' };
  try {
    const response = await pinnedRequest({
      target: `http://pin.test:${port}/hook`,
      pinned: pin,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"a":1}',
      timeoutMs: 1000
    });
    assert.equal(response.status, 201);
    assert.equal(response.headers['x-test'], 'yes');
    assert.equal(response.body, '{"ok":true}');
    assert.equal(seen[0].body, '{"a":1}');
    assert.equal(seen[0].headers.host, `pin.test:${port}`, 'Host-Header muss den Namen tragen');
    assert.equal(seen[0].headers.host.includes('127.0.0.1'), false);

    const big = await pinnedRequest({
      target: `http://pin.test:${port}/big`,
      pinned: pin,
      method: 'GET',
      headers: {},
      timeoutMs: 1000
    });
    assert.equal(big.status, 200);
    assert.equal(big.body.length, MAX_RESPONSE_BYTES, 'Antwort-Body muss bei 64 KiB gekappt werden');
  } finally {
    await close(server);
  }

  const silent = http.createServer(() => { /* antwortet nie */ });
  const silentPort = await listen(silent);
  try {
    await assert.rejects(
      pinnedRequest({
        target: `http://slow.test:${silentPort}/`,
        pinned: { host: 'slow.test', port: silentPort, address: '127.0.0.1', family: 4, protocol: 'http:' },
        method: 'POST',
        headers: {},
        body: '{}',
        timeoutMs: 80
      }),
      /Zeitüberschreitung/
    );
  } finally {
    await close(silent);
  }
  ok('pinnedRequest: Host-Header, Body, 64-KiB-Kappung und Timeout');
}

async function testAllowPrivateDelivery() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      requests.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const port = await listen(server);
  let calls = 0;
  const config = { ui: { webhookAllowPrivate: true }, notifications: [] };
  const bridge = makeBridge(config, async () => {
    calls += 1;
    return [{ address: '127.0.0.1', family: 4 }];
  });
  try {
    const id = bridge.queueWebhook(`http://pin.test:${port}/hook`, { type: 'postmaster', ruleId: 'pin_ok' }, {});
    assert.equal(typeof id, 'string');
    assert.equal(await waitFor(() => requests.length >= 1), true, 'Webhook wurde nicht zugestellt');
    assert.equal(await waitFor(() => bridge.webhookQueue.length === 0), true);
    assert.equal(calls, 1, `genau ein DNS-Lookup pro Zustellung (war ${calls})`);
    assert.equal(requests[0].headers.host, `pin.test:${port}`);
    assert.match(requests[0].body, /"ruleId":"pin_ok"/);
  } finally {
    bridge.clearWebhookTimers();
    await close(server);
  }
  ok('AllowPrivate: lokaler Server, Host-Header pin.test, Body korrekt, ein Lookup');
}

async function testRebindingPin() {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ headers: req.headers, url: req.url });
    res.writeHead(200);
    res.end('ok');
  });
  const port = await listen(server);
  let calls = 0;
  const config = { ui: { webhookAllowPrivate: true }, notifications: [] };
  const bridge = makeBridge(config, async () => {
    calls += 1;
    // Erste Antwort öffentlich, jede weitere Loopback: ein zweiter Lookup
    // würde eine andere Adresse liefern und den Pin brechen.
    return [{ address: calls === 1 ? '127.0.0.1' : '10.9.8.7', family: 4 }];
  });
  try {
    bridge.queueWebhook(`http://rebind.test:${port}/hook`, { type: 'postmaster', ruleId: 'rebind' }, {});
    assert.equal(await waitFor(() => requests.length >= 1), true, 'Rebinding-Webhook wurde nicht zugestellt');
    assert.equal(calls, 1, 'deliverWebhook darf DNS nur einmal pro Hop auflösen');
    assert.equal(requests[0].headers.host, `rebind.test:${port}`);
  } finally {
    bridge.clearWebhookTimers();
    await close(server);
  }
  ok('Rebinding-Simulation: ein Lookup, Verbindung an die gepinnte Adresse');
}

async function testRedirects() {
  let sameCalls = 0;
  let sameRequests = 0;
  const same = http.createServer((req, res) => {
    sameRequests += 1;
    if (req.url === '/start') {
      res.writeHead(302, { Location: `/next` });
      res.end();
      return;
    }
    res.writeHead(200);
    res.end('ok');
  });
  const samePort = await listen(same);
  const sameConfig = { ui: { webhookAllowPrivate: true }, notifications: [] };
  const sameBridge = makeBridge(sameConfig, async () => {
    sameCalls += 1;
    return [{ address: '127.0.0.1', family: 4 }];
  });
  try {
    sameBridge.queueWebhook(`http://pin.test:${samePort}/start`, { type: 'postmaster', ruleId: 'redir_same' }, {});
    assert.equal(await waitFor(() => sameRequests >= 2), true, 'Weiterleitung auf denselben Host fehlt');
    assert.equal(await waitFor(() => sameBridge.webhookQueue.length === 0), true);
    assert.equal(sameCalls, 2, 'jeder Hop muss genau einmal aufgelöst werden');
  } finally {
    sameBridge.clearWebhookTimers();
    await close(same);
  }

  const blockedConfig = { ui: { webhookAllowPrivate: true }, notifications: [] };
  let blockedCalls = 0;
  const source = http.createServer((req, res) => {
    blockedConfig.ui.webhookAllowPrivate = false;
    res.writeHead(302, { Location: 'http://private-target.test/next' });
    res.end();
  });
  const sourcePort = await listen(source);
  const blockedBridge = makeBridge(blockedConfig, async (host) => {
    blockedCalls += 1;
    return [host === 'source.test'
      ? { address: '127.0.0.1', family: 4 }
      : { address: '10.1.2.3', family: 4 }];
  });
  try {
    blockedBridge.queueWebhook(`http://source.test:${sourcePort}/start`, { type: 'postmaster', ruleId: 'redir_private' }, {});
    assert.equal(
      await waitFor(() => blockedBridge.webhookDead.some((entry) => entry.payload.ruleId === 'redir_private'), 4000),
      true,
      'Redirect auf privates Ziel muss im Dead-Letter landen'
    );
    const dead = blockedBridge.webhookDead.find((entry) => entry.payload.ruleId === 'redir_private');
    assert.match(dead.lastError, /Redirect blockiert/);
    assert.match(dead.lastError, /gesperrte Adresse/);
    assert.equal(blockedCalls, 2, 'erster Hop und Redirect-Ziel je ein Lookup');
  } finally {
    blockedBridge.clearWebhookTimers();
    await close(source);
  }
  ok('Redirects: gleicher Host erneut gepinnt, privates Ziel blockiert');
}

async function testBridgeTimeout() {
  const server = http.createServer(() => { /* antwortet nie */ });
  const port = await listen(server);
  const config = { ui: { webhookAllowPrivate: true }, notifications: [] };
  const bridge = makeBridge(config, async () => [{ address: '127.0.0.1', family: 4 }]);
  bridge.webhookTimeoutMs = 80;
  bridge.webhookMaxAttempts = 1;
  try {
    bridge.queueWebhook(`http://slow.test:${port}/hook`, { type: 'postmaster', ruleId: 'timeout' }, {});
    assert.equal(
      await waitFor(() => bridge.webhookDead.some((entry) => entry.payload.ruleId === 'timeout'), 4000),
      true,
      'Timeout muss im Dead-Letter landen'
    );
    const dead = bridge.webhookDead.find((entry) => entry.payload.ruleId === 'timeout');
    assert.equal(dead.lastError, 'Zeitüberschreitung');
  } finally {
    bridge.clearWebhookTimers();
    await close(server);
  }
  ok('Timeout wird weiter als Zeitüberschreitung gemeldet');
}

async function testQueueSuffixRules() {
  const config = { ui: { webhookAllowPrivate: false }, notifications: [] };
  const bridge = makeBridge(config, async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(bridge.queueWebhook('http://app.localhost/hook', { ruleId: 'x' }, {}), null);
  assert.equal(bridge.queueWebhook('http://nas.internal/hook', { ruleId: 'x' }, {}), null);
  assert.equal(bridge.queueWebhook('http://printer.home.arpa/hook', { ruleId: 'x' }, {}), null);
  config.ui.webhookAllowPrivate = true;
  const accepted = bridge.queueWebhook('http://nas.internal/hook', { ruleId: 'x' }, {});
  assert.equal(typeof accepted, 'string', 'Opt-in muss lokale Hostnamen zulassen');
  bridge.clearWebhookTimers();
  ok('.localhost/.internal/.home.arpa schon beim Einreihen blockiert, Opt-in lockert');
}

async function main() {
  await testAddressMatrix();
  await testResolveTarget();
  await testLocalHostnames();
  await testPinnedLookupForms();
  await testPinnedRequest();
  await testAllowPrivateDelivery();
  await testRebindingPin();
  await testRedirects();
  await testBridgeTimeout();
  await testQueueSuffixRules();
  console.log(`\nnet-policy: ${passed.length} Gruppen OK`);
}

main().catch((error) => {
  console.error('FAIL', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
