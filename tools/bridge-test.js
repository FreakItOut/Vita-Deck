'use strict';

/* End-to-End-Test der Brücke gegen den Mock des Destiny 2 Tools. */

const assert = require('node:assert');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { DeckBridge } = require('../electron/bridge');
const { ObsClient, obsAuthString, normalizeActivityKey, normalizeSceneMap } = require('../electron/obs');
const { PluginHost, canonicalManifest, manifestProjection } = require('../electron/plugin-host');
const { defaultConfig } = require('../electron/defaults');
const { ConfigStore, csvCell, isolatedProfileDir, cleanupProfileDir, appendLogFile, rotateLogFile, installCrashWatchdog, writeCrashInfo, canonicalJson, sha256Hex } = require('../electron/config-store');
const { importDeckPayload, mergeDecks, deckPreviewHash } = require('../electron/deck-file');
const { collectSecrets, redactConfig } = require('../electron/redact');
const {
  createDeckBundle,
  readDeckBundle,
  verifySha512,
  verifyUpdateFile,
  isPathInside,
  isKeyEncryptedConfig,
  KEY_FORMAT
} = require('../electron/secure-config');
const { createMockServer } = require('./mock-d2');
const { ipAllowed, cleanAllowlist } = require('../electron/ip-utils');

const MOCK_PORT = 7391;
const BRIDGE_PORT = 7392;
const DISCOVERY_TEST_PORT = 7395;
const PIN = '424242';
const CONSOLE = '0123456789abcdef0123456789abcdef';

function request(url, options = {}) {
  const headers = { 'X-Vita-Deck': '1', ...(options.headers || {}) };
  return fetch(url, { ...options, headers }).then(async (response) => {
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (error) { json = null; }
    return { status: response.status, json, text, headers: response.headers };
  });
}

async function waitFor(predicate, timeoutMs = 4000, stepMs = 20) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return Boolean(predicate());
}

async function discover(port, expectedPort) {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Keine UDP-Antwort.'));
    }, 2500);
    socket.on('error', (error) => {
      clearTimeout(timer);
      socket.close();
      reject(error);
    });
    socket.on('message', (message) => {
      const text = message.toString('utf8');
      if (expectedPort && !text.includes(`|${expectedPort}|`)) return;
      clearTimeout(timer);
      socket.close();
      resolve(text);
    });
    socket.bind(0, '127.0.0.1', () => {
      const payload = Buffer.from('VITADECK_DISCOVER_V1', 'utf8');
      socket.send(payload, port, '127.0.0.1');
    });
  });
}

// --- Kleiner obs-websocket-v5-Stub für den Protokolltest ---------------------

const TEST_WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const length = data.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, data]);
}

function readClientFrame(buffer) {
  if (buffer.length < 2) return null;
  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }
  let mask = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    mask = buffer.slice(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + length) return null;
  const raw = buffer.slice(offset, offset + length);
  const payload = Buffer.alloc(length);
  for (let index = 0; index < length; index += 1) {
    payload[index] = raw[index] ^ (mask ? mask[index % 4] : 0);
  }
  return { opcode, payload, rest: buffer.slice(offset + length) };
}

function startObsStub({ port, password = '', scene = 'Szene A' }) {
  const server = http.createServer();
  const state = { requests: [], identify: null, currentScene: '', sockets: new Set() };
  server.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1')
      .update(String(req.headers['sec-websocket-key']) + TEST_WS_GUID)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    state.sockets.add(socket);
    const challenge = 'stub-challenge';
    const salt = 'stub-salt';
    const send = (payload) => socket.write(wsFrame(JSON.stringify(payload)));
    send({
      op: 0,
      d: {
        obsWebSocketVersion: '5.5.2',
        rpcVersion: 1,
        ...(password ? { authentication: { challenge, salt } } : {})
      }
    });
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let frame;
      while ((frame = readClientFrame(buffer))) {
        buffer = frame.rest;
        if (frame.opcode === 0x8) {
          socket.end();
          return;
        }
        if (frame.opcode !== 0x1) continue;
        let message;
        try {
          message = JSON.parse(frame.payload.toString('utf8'));
        } catch (error) {
          continue;
        }
        if (!message || typeof message !== 'object') continue;
        if (message.op === 1) {
          state.identify = message.d || null;
          if (password) {
            const expected = crypto.createHash('sha256')
              .update(
                crypto.createHash('sha256').update(password + salt).digest('base64') + challenge
              )
              .digest('base64');
            if (!state.identify || state.identify.authentication !== expected) {
              send({ op: 7, d: { requestType: 'Identify', requestId: 'auth', requestStatus: { result: false, code: 4008, comment: 'Authentication failed' } } });
              socket.end();
              return;
            }
          }
          send({ op: 2, d: { negotiatedRpcVersion: 1 } });
          continue;
        }
        if (message.op !== 6) continue;
        const request = message.d || {};
        const requestType = String(request.requestType || '');
        state.requests.push({ requestType, requestData: request.requestData || {} });
        const respond = (responseData) => send({
          op: 7,
          d: {
            requestType,
            requestId: request.requestId,
            requestStatus: { result: true, code: 100 },
            responseData: responseData || {}
          }
        });
        if (requestType === 'GetCurrentProgramScene') {
          respond({ currentProgramSceneName: state.currentScene });
        } else if (requestType === 'GetSceneList') {
          respond({
            currentProgramSceneName: state.currentScene,
            scenes: [{ sceneName: scene }, { sceneName: 'Andere' }]
          });
        } else if (requestType === 'SetCurrentProgramScene') {
          state.currentScene = String((request.requestData && request.requestData.sceneName) || '');
          respond({});
          send({ op: 5, d: { eventType: 'CurrentProgramSceneChanged', eventIntent: 4, eventData: { sceneName: state.currentScene } } });
        } else {
          send({
            op: 7,
            d: {
              requestType,
              requestId: request.requestId,
              requestStatus: { result: false, code: 204, comment: 'Unbekannte Anfrage' }
            }
          });
        }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => state.sockets.delete(socket));
  });
  return {
    state,
    start: () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve)),
    stop: () => new Promise((resolve) => {
      for (const socket of state.sockets) {
        try { socket.destroy(); } catch (error) { /* egal */ }
      }
      server.close(() => resolve());
    })
  };
}

async function main() {
  const passed = [];
  const mock = createMockServer({ port: MOCK_PORT });
  await mock.start();

  const config = defaultConfig();
  config.server.port = BRIDGE_PORT;
  config.server.pin = PIN;
  config.server.oneTimePairing = false;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  config.d2.token = mock.token;
  config.deck.pages[4].buttons[6] = {
    id: 'b_loadout_detail_test',
    label: 'Solar Titan',
    sub: 'Loadout-Details',
    icon: 'loadout',
    color: '#f3c66a',
    op: 'loadout-detail',
    target: 'lo_solar_titan',
    method: 'GET',
    paramType: 'id',
    confirm: false,
    badgeMode: 'auto',
    badgeKey: 'auto',
    badgeText: ''
  };

  const logs = [];
  const notices = [];
  let cachedLoadouts = [];
  let pairedDevice = null;
  const pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-plugins-'));
  fs.writeFileSync(path.join(pluginDir, 'demo.js'), `'use strict';\nmodule.exports = {\n  id: 'demo',\n  name: 'Demo',\n  version: '1.0.0',\n  actions: { hello: { title: 'Hallo', run: async (ctx) => ({ ok: true, message: 'Hallo ' + (ctx.sourceIp || 'Welt') }) } }\n};\n`, 'utf8');
  const pluginDisabledWrites = [];
  const pluginHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, onChange: (list) => pluginDisabledWrites.push(list) });
  await pluginHost.load();
  const iconCalls = [];
  const iconPng = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const bridge = new DeckBridge({
    getConfig: () => config,
    plugins: pluginHost,
    icons: {
      get: async (iconPath) => {
        iconCalls.push(iconPath);
        return iconPng;
      }
    },
    discoveryPort: DISCOVERY_TEST_PORT,
    onLoadouts: (list) => { cachedLoadouts = list; },
    onPair: (device) => {
      pairedDevice = device;
      config.server.devices = [...(config.server.devices || []), device];
      return device;
    },
    onDeviceSeen: () => {},
    onNotice: (event) => notices.push(event),
    log: (type, message) => logs.push({ type, message })
  });
  bridge.start();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(bridge.running, true, 'Brücke läuft');
  passed.push('Brücke startet');

  assert.equal(bridge.setCharacter(0).ok, true);
  assert.equal(bridge.activeCharacterClass(), 0);
  assert.equal(bridge.setCharacter(9).ok, false);
  bridge.setCharacter(-1);
  assert.equal(bridge.activeCharacterClass(), -1);
  passed.push('Charakterfilter');

  config.notifications = [{
    id: 'test_rule', enabled: true, metric: 'postmaster', operator: 'gte', value: 5,
    cooldownMinutes: 0, title: 'Testregel', body: '{value} Testgegenstände'
  }];
  bridge.noticeState = null;
  bridge.ruleState = new Map();
  bridge.maybeNotify({ postmaster: 1 });
  bridge.maybeNotify({ postmaster: 9 });
  assert.ok(notices.some((entry) => entry.title === 'Testregel' && entry.body.includes('9')));
  config.notifications = [];
  bridge.noticeState = null;
  bridge.ruleState = new Map();
  passed.push('Benachrichtigungsregeln (Schwelle/Cooldown)');

  const session = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: PIN })
  });
  assert.equal(session.status, 200, session.text);
  const cookie = String(session.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^vd_session=[0-9a-f]{48}$/);
  const viaSession = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/status`, { headers: { Cookie: cookie } });
  assert.equal(viaSession.status, 200, viaSession.text);
  const guest = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/guest`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(guest.status, 200, guest.text);
  const guestToken = new URL(guest.json.url).searchParams.get('guest');
  assert.ok(guestToken);
  const guestStatus = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/status?guest=${guestToken}`);
  assert.equal(guestStatus.status, 200, guestStatus.text);
  const guestWrite = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/action?guest=${guestToken}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'b_test' })
  });
  assert.equal(guestWrite.status, 403);
  passed.push('PWA-Sitzung, Gastzugang und Origin-Schutz');

  // P2: Gast- und Metrics-Antworten enthalten keine Webhook-/Profil-Ziele.
  const previousRules = config.notifications;
  const previousRuleHistory = bridge.ruleHistory;
  config.notifications = [{
    id: 'notify_secret',
    enabled: true,
    metric: 'postmaster',
    operator: 'gte',
    value: 5,
    cooldownMinutes: 0,
    title: 'Geheim',
    body: '{value} offen',
    page: -1,
    webhook: 'https://secret.example/hook',
    actions: [
      { type: 'webhook', value: 'https://secret.example/action' },
      { type: 'profile', value: 'pvp-geheim' },
      { type: 'toast', value: 'sichtbar' }
    ]
  }];
  bridge.ruleHistory = [{
    at: Date.now(),
    ruleId: 'notify_secret',
    title: 'Geheim',
    value: 7,
    actions: [
      { type: 'webhook', value: 'https://secret.example/history' },
      { type: 'profile', value: 'pvp-geheim' },
      { type: 'page', value: 2 }
    ]
  }];
  const secretMetrics = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/metrics?guest=${guestToken}`);
  assert.equal(secretMetrics.status, 200, secretMetrics.text);
  const secretMetricsText = JSON.stringify(secretMetrics.json);
  assert.equal(secretMetricsText.includes('secret.example'), false, 'Webhook-URL im Gast-Metrics');
  assert.equal(secretMetricsText.includes('pvp-geheim'), false, 'Profil-Ziel im Gast-Metrics');
  const guestRuleKeys = Object.keys(secretMetrics.json.notifications[0]).sort();
  assert.deepEqual(guestRuleKeys, ['enabled', 'id', 'metric', 'operator', 'snoozeUntil', 'title', 'value']);
  assert.equal(secretMetrics.json.ruleHistory[0].actions[0].value, 'redacted');
  assert.equal(secretMetrics.json.ruleHistory[0].actions[1].value, 'redacted');
  assert.equal(secretMetrics.json.ruleHistory[0].actions[2].value, '2');
  const pinMetrics = await request(`http://127.0.0.1:${BRIDGE_PORT}/api/metrics?pin=${PIN}`);
  assert.equal(pinMetrics.status, 200, pinMetrics.text);
  const pinMetricsText = JSON.stringify(pinMetrics.json);
  assert.equal(pinMetricsText.includes('secret.example'), false, 'Webhook-URL in /api/metrics');
  assert.equal(pinMetricsText.includes('pvp-geheim'), false, 'Profil-Ziel in /api/metrics');
  const fullStatus = bridge.status();
  assert.equal(JSON.stringify(fullStatus.notifications).includes('secret.example'), true, 'Lokale Statusansicht behält Regeln');
  config.notifications = [{
    id: 'notify_secret_value',
    enabled: true,
    metric: 'postmaster',
    operator: 'gte',
    value: 1,
    title: 'Secret',
    webhookSecret: 'streng-geheimes-hook-secret'
  }];
  const secretStatus = bridge.status();
  const secretStatusText = JSON.stringify(secretStatus);
  assert.equal(secretStatusText.includes('streng-geheimes-hook-secret'), false, 'Status darf Webhook-Secret nicht zeigen');
  assert.equal(secretStatus.notifications[0].webhookSecret, undefined);
  assert.equal(secretStatus.notifications[0].webhookSecretSet, true);
  config.notifications = previousRules;
  bridge.ruleHistory = previousRuleHistory;
  passed.push('Gast/Metrics: keine Webhook-URLs und Profil-Ziele in Automationsdaten');

  const base = `http://127.0.0.1:${BRIDGE_PORT}`;

  const ping = await request(`${base}/api/ping`);
  assert.equal(ping.status, 200);
  assert.equal(ping.json.ok, true);
  passed.push('Ping ohne PIN');

  const noPin = await request(`${base}/api/config`);
  assert.equal(noPin.status, 401);
  passed.push('PIN-Schutz greift');

  const noHeader = await fetch(`${base}/api/config?pin=${PIN}`);
  assert.equal(noHeader.status, 426);
  passed.push('Veraltete Vita ohne Header wird mit 426 abgewiesen');

  const challenge = await request(`${base}/api/pair/challenge`);
  assert.equal(challenge.status, 200, challenge.text);
  const proof = crypto.createHmac('sha256', PIN).update(challenge.json.nonce).digest('hex');
  const pair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: challenge.json.nonce, proof, name: 'Test Vita', consoleId: CONSOLE })
  });
  assert.equal(pair.status, 200, pair.text);
  assert.equal(/^[0-9a-f]{12}$/.test(pair.json.deviceId), true);
  assert.equal(/^[0-9a-f]{64}$/.test(pair.json.deviceToken), true);
  assert.equal(pair.json.consoleBound, true);
  assert.equal(pairedDevice && pairedDevice.id, pair.json.deviceId);
  passed.push('Geräte-Kopplung mit HMAC und Konsolen-ID');

  const sign = (method, pathname, body = '', consoleId = CONSOLE) => {
    const nonce = crypto.randomBytes(16).toString('hex');
    const time = Date.now();
    const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
    const signature = crypto.createHmac('sha256', pair.json.deviceToken)
      .update(`${method}\n${pathname}\n${nonce}\n${time}\n${bodyHash}`)
      .digest('hex');
    return {
      'X-Vita-Deck': '1',
      'X-Vita-Device': pair.json.deviceId,
      'X-Vita-Console': consoleId,
      'X-Vita-Nonce': nonce,
      'X-Vita-Time': String(time),
      'X-Vita-Signature': signature
    };
  };
  const deviceHeaders = sign('GET', '/api/status');
  const deviceStatus = await request(`${base}/api/status`, { headers: deviceHeaders });
  assert.equal(deviceStatus.status, 200, deviceStatus.text);
  assert.equal(deviceStatus.json.online, true);
  const replay = await request(`${base}/api/status`, { headers: deviceHeaders });
  assert.equal(replay.status, 401);
  const wrongConsole = await request(`${base}/api/status`, {
    headers: sign('GET', '/api/status', '', 'ffffffffffffffffffffffffffffffff')
  });
  assert.equal(wrongConsole.status, 401);
  assert.match(wrongConsole.json.error, /Konsole/);
  passed.push('Signierte Geräte-Anfrage, Replay- und Konsolen-Schutz');

  const paired = (config.server.devices || []).find((entry) => entry.id === pair.json.deviceId);
  assert.equal(Boolean(paired), true, 'Gerät nicht gespeichert');
  paired.rights = { actions: false, screenshots: true, logs: true, deckEdit: false, manageDevices: false };
  const actionPath = '/api/action?id=b_vault';
  const deniedAction = await request(`${base}${actionPath}`, { headers: sign('GET', actionPath) });
  assert.equal(deniedAction.status, 403);
  paired.rights.actions = true;
  const moveBody = JSON.stringify({ page: 0, from: 0, to: 1 });
  const moveDenied = await request(`${base}/api/deck/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/move', moveBody) },
    body: moveBody
  });
  assert.equal(moveDenied.status, 403);
  const pageBody = JSON.stringify({ op: 'add', index: 0 });
  const pageDenied = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', pageBody) },
    body: pageBody
  });
  assert.equal(pageDenied.status, 403);
  paired.rights.deckEdit = true;
  const originalDeck = JSON.parse(JSON.stringify(config.deck));
  bridge.onDeckChange = (deck) => { config.deck = deck; };
  const pageAdd = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', pageBody) },
    body: pageBody
  });
  assert.equal(pageAdd.status, 200, pageAdd.text);
  assert.equal(config.deck.pages.length, originalDeck.pages.length + 1);
  const pageDuplicateBody = JSON.stringify({ op: 'duplicate', index: 0 });
  const pageDuplicate = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', pageDuplicateBody) },
    body: pageDuplicateBody
  });
  assert.equal(pageDuplicate.status, 200, pageDuplicate.text);
  assert.equal(config.deck.pages.length, originalDeck.pages.length + 2);
  for (const index of [1, 1]) {
    const pageDeleteBody = JSON.stringify({ op: 'delete', index });
    const pageDelete = await request(`${base}/api/deck/page`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', pageDeleteBody) },
      body: pageDeleteBody
    });
    assert.equal(pageDelete.status, 200, pageDelete.text);
  }
  assert.equal(config.deck.pages.length, originalDeck.pages.length);
  const renameBody = JSON.stringify({ op: 'rename', index: 0, name: 'Testseite' });
  const pageRename = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', renameBody) },
    body: renameBody
  });
  assert.equal(pageRename.status, 200, pageRename.text);
  assert.equal(config.deck.pages[0].name, 'Testseite');
  const emptyNameBody = JSON.stringify({ op: 'rename', index: 0, name: '' });
  const pageEmptyName = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', emptyNameBody) },
    body: emptyNameBody
  });
  assert.equal(pageEmptyName.status, 400);
  const pageMoveBody = JSON.stringify({ op: 'move', index: 0, to: 1 });
  const pageMove = await request(`${base}/api/deck/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/deck/page', pageMoveBody) },
    body: pageMoveBody
  });
  assert.equal(pageMove.status, 200, pageMove.text);
  assert.equal(config.deck.pages[0].id, originalDeck.pages[1].id);
  config.deck = originalDeck;
  bridge.onDeckChange = null;
  passed.push('Seiten anlegen, kopieren, löschen, umbenennen und verschieben');
  paired.rights.actions = true;
  paired.rights.buttons = ['b_vault'];
  const deniedButtonPath = '/api/action?id=b_collect';
  const deniedButton = await request(`${base}${deniedButtonPath}`, { headers: sign('GET', deniedButtonPath) });
  assert.equal(deniedButton.status, 403);
  assert.match(deniedButton.json.error, /nicht freigegeben/);
  const allowedButtonPath = '/api/action?id=b_vault';
  const allowedButton = await request(`${base}${allowedButtonPath}`, { headers: sign('GET', allowedButtonPath) });
  assert.equal(allowedButton.status, 200, allowedButton.text);
  paired.rights.buttons = [];
  passed.push('Tasten-Allowlist pro Gerät wird erzwungen');
  const rowBody = JSON.stringify({ op: 'checklist-toggle', target: 'c1', label: 'Wochenchallenges' });
  const rowAction = await request(`${base}/api/action/row`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sign('POST', '/api/action/row', rowBody) },
    body: rowBody
  });
  assert.equal(rowAction.status, 200, rowAction.text);
  const cooldownButton = config.deck.pages[0].buttons[0];
  const previousCooldown = cooldownButton.cooldown;
  cooldownButton.cooldown = 5;
  const cooldownPath = `/api/action?id=${encodeURIComponent(cooldownButton.id)}`;
  const firstRun = await request(`${base}${cooldownPath}`, { headers: sign('GET', cooldownPath) });
  assert.equal(firstRun.status, 200, firstRun.text);
  const blockedRun = await request(`${base}${cooldownPath}`, { headers: sign('GET', cooldownPath) });
  assert.equal(blockedRun.status, 429);
  assert.match(blockedRun.json.error, /gesperrt/);
  if (previousCooldown == null) delete cooldownButton.cooldown;
  else cooldownButton.cooldown = previousCooldown;
  passed.push('Zeilenaktion und Tasten-Cooldown');
  paired.rights.writeActions = false;
  const writePath = '/api/action?id=b_collect';
  const deniedWrite = await request(`${base}${writePath}`, { headers: sign('GET', writePath) });
  assert.equal(deniedWrite.status, 403);
  paired.rights.writeActions = true;
  paired.expiresAt = Date.now() - 1000;
  const expired = await request(`${base}/api/status`, { headers: sign('GET', '/api/status') });
  assert.equal(expired.status, 401);
  paired.expiresAt = 0;
  passed.push('Schreib-Rechte und Geräte-Ablauf werden erzwungen');

  config.server.oneTimePairing = true;
  const oneToken = bridge.issuePairToken();
  const oneChallenge = await request(`${base}/api/pair/challenge`);
  const oneProof = crypto.createHmac('sha256', oneToken.code).update(oneChallenge.json.nonce).digest('hex');
  const onePair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: oneChallenge.json.nonce, proof: oneProof, name: 'Einmal-Code Vita', consoleId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })
  });
  assert.equal(onePair.status, 200, onePair.text);
  const reuseChallenge = await request(`${base}/api/pair/challenge`);
  const reuseProof = crypto.createHmac('sha256', oneToken.code).update(reuseChallenge.json.nonce).digest('hex');
  const reusePair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: reuseChallenge.json.nonce, proof: reuseProof, name: 'Einmal-Code Vita', consoleId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })
  });
  assert.equal(reusePair.status, 401);
  config.server.oneTimePairing = false;
  passed.push('Einmal-Kopplungscode wird nach Nutzung ungültig');

  const configResponse = await request(`${base}/api/config?pin=${PIN}`);
  assert.equal(configResponse.status, 200);
  assert.equal(configResponse.json.ok, true);
  assert.equal(configResponse.json.pages.length, 6);
  assert.equal(configResponse.json.pages[0].buttons.length, 8);
  assert.equal(configResponse.json.pages[0].cols, 4);
  assert.equal(configResponse.json.pages[0].rows, 2);
  config.deck.pages[0].cols = 5;
  config.deck.pages[0].rows = 2;
  const layoutConfig = bridge.vitaConfig();
  assert.equal(layoutConfig.pages[0].cols, 5);
  assert.equal(layoutConfig.pages[0].rows, 2);
  const previousColorblind = config.ui.colorblind;
  const previousUiScale = config.ui.uiScale;
  config.ui.colorblind = true;
  config.ui.uiScale = 1.25;
  const accessConfig = bridge.vitaConfig();
  assert.equal(accessConfig.colorblind, true);
  assert.equal(accessConfig.uiScale, 1.25);
  assert.equal(bridge.status().colorblind, true);
  assert.equal(bridge.status().uiScale, 1.25);
  config.ui.colorblind = previousColorblind;
  config.ui.uiScale = previousUiScale;
  config.deck.pages[0].cols = 4;
  config.deck.pages[0].rows = 2;
  assert.equal(configResponse.json.title, 'Vita Deck');
  passed.push('Vita-Konfiguration');

  const status = await request(`${base}/api/status?pin=${PIN}`);
  assert.equal(status.status, 200);
  assert.equal(status.json.online, true, `online: ${status.text}`);
  assert.equal(status.json.cards.postmaster, 7);
  assert.equal(status.json.cards.vault, 1042);
  assert.equal(status.json.cards.checklistOpen, 3);
  assert.equal(status.json.cards.materials, 4);
  assert.equal(status.json.badges.b_postmaster, '7');
  assert.equal(status.json.views.length >= 13, true, `views: ${status.json.views.length}`);
  assert.equal(status.json.views.some((entry) => entry.key === 'checklist'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'materials'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'postmaster'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'version'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'commands'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'activities'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'nightfall'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'season'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'crafting'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'vendors'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'items'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'notes'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'reminders'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'queue'), true);
  assert.equal(status.json.views.some((entry) => entry.key === 'digest'), true);
  assert.ok(Buffer.byteLength(JSON.stringify(status.json)) < 32 * 1024, 'Status-Budget 32 KB');
  assert.ok(status.json.views.length <= 40, 'maximal 40 Ansichten');
  const backupButton = config.deck.pages[0].buttons[1];
  config.deck.pages[0].buttons[1] = { ...backupButton, op: 'search', target: 'Ammit' };
  const searchStatus = await bridge.buildStatus(true, null);
  const searchView = (searchStatus.views || []).find((entry) => entry.key === 'search:Ammit');
  assert.ok(searchView, 'Suchansicht fehlt');
  assert.equal(searchView.rows.some((entry) => /Ammit/.test(entry.value || '')), true);
  config.deck.pages[0].buttons[1] = backupButton;
  passed.push('Tool-Suche und neue Ansichten (Notizen, Erinnerungen, Queue, Digest)');
  assert.equal(status.json.cards.nightfall, 'Nightfall: Der Wächter');
  assert.equal(status.json.cards.crafting, 3);
  assert.equal(status.json.cards.vendorOffers, 2);
  assert.equal(status.json.cards.items, 2);
  assert.equal(status.json.activity.key, 'raid');
  assert.equal(status.json.activity.mode, 'Raid');
  const stateStatus = await request(`${base}/api/status?pin=${PIN}&page=3&pages=8&mode=deck&started=12345&shot=7&shot_page=3`);
  assert.equal(stateStatus.status, 200);
  assert.equal(bridge.vitaState.page, 3);
  assert.equal(bridge.vitaState.pages, 8);
  assert.equal(bridge.vitaState.mode, 'deck');
  assert.equal(bridge.vitaState.started, 12345);
  assert.equal(bridge.vitaState.shot, 7);
  assert.equal(bridge.vitaState.shotPage, 3);
  assert.equal(bridge.vitaState.at > 0, true);
  passed.push('Vita-Zustand im Statuspoller');
  const itemProbe = config.deck.pages[0].buttons[0];
  const itemProbePrev = { ...itemProbe };
  itemProbe.op = 'item';
  itemProbe.target = '201';
  const itemStatus = await bridge.buildStatus(true);
  const itemView = (itemStatus.views || []).find((entry) => entry.key === 'item:201');
  assert.equal(Boolean(itemView), true, 'Item-Detailansicht fehlt');
  assert.equal(itemView.rows.some((entry) => entry.label === 'Wunschliste' && entry.value === 'GODROLL'), true);
  assert.equal(itemView.rows.some((entry) => entry.label === 'Kugelumlenkung' && entry.value === 'WUNSCH'), true);
  assert.equal(itemView.rows.some((entry) => entry.label === 'Reichweite' && entry.value === '65'), true);
  Object.assign(itemProbe, itemProbePrev);
  passed.push('Item-Details mit Perks, Werten und Wishlist');
  bridge.pushNotice({ type: 'test', title: 'Test-Hinweis', body: 'Benachrichtigung' });
  const notified = await bridge.buildStatus(true);
  assert.equal(notified.notices[0].title, 'Test-Hinweis');

  const originalNotifications = config.notifications;
  const automationRule = {
    id: 'notify_automation_test',
    enabled: true,
    metric: 'postmaster',
    operator: 'gte',
    value: 5,
    cooldownMinutes: 0,
    windowStart: '00:00',
    windowEnd: '23:59',
    activity: 'raid',
    actions: [
      { type: 'toast', value: 'Automation toast' },
      { type: 'page', value: '2' },
      { type: 'profile', value: 'pvp' }
    ],
    page: -1,
    webhook: '',
    title: 'Automation',
    body: '{value} offen'
  };
  config.notifications = [automationRule];
  const profileSwitches = [];
  bridge.onProfileAction = (id) => { profileSwitches.push(id); return { ok: true, id }; };
  bridge.lastActivitySummary = { key: 'raid', name: 'Königsfall', mode: 'Raid' };
  bridge.ruleState = new Map([[automationRule.id, { matched: false, at: 0 }]]);
  bridge.ruleHistory = [];
  bridge.noticeState = {};
  bridge.notices = [];
  bridge.maybeNotify({ postmaster: 7, weeklyResetAt: 0, xurActive: false });
  assert.equal(bridge.ruleHistory.length, 1, 'Regel-Historie fehlt');
  assert.equal(bridge.ruleHistory[0].ruleId, automationRule.id);
  assert.equal(bridge.ruleHistory[0].value, 7);
  assert.deepEqual(bridge.ruleHistory[0].actions.map((entry) => entry.type), ['toast', 'page', 'profile']);
  assert.equal(bridge.pageRequest.page, 2);
  assert.ok(bridge.notices.some((entry) => entry.title === 'Automation' && entry.body === '7 offen'));
  assert.ok(bridge.notices.some((entry) => entry.body === 'Automation toast'));
  assert.deepEqual(profileSwitches, ['pvp']);
  const automationStatus = bridge.status();
  assert.equal(automationStatus.ruleHistory.length, 1);
  assert.equal(automationStatus.notifications.find((entry) => entry.id === automationRule.id).snoozeUntil, 0);

  bridge.lastActivitySummary = { key: 'pvp', name: 'Schmelztiegel', mode: 'PvP' };
  const activityDryRun = bridge.testAutomation(automationRule.id);
  assert.equal(activityDryRun.ok, true);
  assert.equal(activityDryRun.activityOk, false);
  assert.equal(activityDryRun.matched, false);
  bridge.ruleState.set(automationRule.id, { matched: false, at: 0 });
  bridge.ruleHistory = [];
  bridge.maybeNotify({ postmaster: 9 });
  assert.equal(bridge.ruleHistory.length, 0, 'Aktivitäts-Filter greift nicht');

  bridge.lastActivitySummary = { key: 'raid', name: 'Königsfall', mode: 'Raid' };
  const dryRun = bridge.testAutomation(automationRule.id);
  assert.equal(dryRun.valueMatched, true);
  assert.equal(dryRun.windowOk, true);
  assert.equal(dryRun.matched, true);
  const snoozed = bridge.snoozeAutomation(automationRule.id, 15);
  assert.equal(snoozed.ok, true);
  assert.ok(snoozed.snoozeUntil > Date.now());
  assert.equal(bridge.status().notifications.find((entry) => entry.id === automationRule.id).snoozeUntil, snoozed.snoozeUntil);
  const snoozedDryRun = bridge.testAutomation(automationRule.id);
  assert.equal(snoozedDryRun.snoozed, true);
  assert.equal(snoozedDryRun.matched, false);
  bridge.ruleState.set(automationRule.id, { matched: false, at: 0 });
  bridge.ruleHistory = [];
  bridge.maybeNotify({ postmaster: 10 });
  assert.equal(bridge.ruleHistory.length, 0, 'Snooze unterdrückt die Regel nicht');
  assert.equal(bridge.snoozeAutomation(automationRule.id, 0).snoozeUntil, 0);

  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const outside = ((nowMinutes + 2) % 1440);
  const outsideClock = `${String(Math.floor(outside / 60)).padStart(2, '0')}:${String(outside % 60).padStart(2, '0')}`;
  automationRule.windowStart = outsideClock;
  automationRule.windowEnd = outsideClock;
  const windowDryRun = bridge.testAutomation(automationRule.id);
  assert.equal(windowDryRun.windowOk, false);
  assert.equal(windowDryRun.matched, false);
  config.notifications = originalNotifications;
  bridge.onProfileAction = null;
  bridge.ruleState = new Map();
  bridge.ruleHistory = [];
  bridge.lastActivitySummary = { key: '', name: '', mode: '' };
  bridge.noticeState = {};
  bridge.notices = [];
  passed.push('Automation 2.0: Zeitfenster, Aktivität, Aktionen, Snooze und Historie');

  config.deck.activityProfiles = { raid: { page: '', loadout: '', theme: 'void', autoLoadout: false } };
  bridge.activeActivityKey = 'raid';
  const themedConfig = bridge.vitaConfig();
  assert.equal(themedConfig.theme.accent, '#b58cff');
  const loadoutDetail = status.json.views.find((entry) => entry.key === 'loadout:lo_solar_titan');
  assert.equal(Boolean(loadoutDetail), true, 'Loadout-Detailansicht fehlt');
  assert.equal(Array.isArray(loadoutDetail.icons), true, 'Loadout-Icons fehlen');
  assert.equal(loadoutDetail.icons.length, 4, 'Vier Loadout-Icons erwartet');
  assert.equal(loadoutDetail.icons[0], 'weapon');
  assert.equal(loadoutDetail.iconMissing, 2);
  assert.equal(loadoutDetail.iconNames[0], 'Conditional Finality');
  assert.equal(loadoutDetail.title, 'Solar Titan · Raid');
  assert.equal(loadoutDetail.rows.some((entry) => entry.label === 'Conditional Finality'), true);
  assert.equal(loadoutDetail.rows.some((entry) => entry.label === 'Mods'), true);
  assert.equal(loadoutDetail.rows.some((entry) => entry.label === 'Solar Fulmination'), true);
  assert.equal(status.json.footer.length, 4);
  assert.equal(status.json.loadouts.length, 4);
  assert.equal(cachedLoadouts.length, 4);
  passed.push('Live-Status, Badges und Loadout-Mods');

  const diagnosis = await bridge.d2Diagnose(`http://127.0.0.1:${MOCK_PORT}`, mock.token);
  assert.equal(diagnosis.ok, true, diagnosis.error);
  assert.equal(diagnosis.tokenValid, true);
  assert.equal(diagnosis.apiVersion, 1);
  assert.equal(diagnosis.commands >= 5, true);
  const apiItems = await bridge.d2Request('/items?filter=godroll&limit=5', 'GET');
  assert.equal(apiItems.ok, true);
  assert.equal(Array.isArray(apiItems.items), true);
  const resolved = bridge.resolveWorkflowVariables({ steps: [{ action: 'toast', params: { message: 'Postfach {{postmaster}}' } }] });
  assert.equal(resolved.steps[0].params.message, 'Postfach 7');
  assert.equal(ipAllowed('2001:db8::1', ['2001:db8::/32']), true);
  assert.equal(ipAllowed('2001:db9::1', ['2001:db8::/32']), false);
  assert.equal(cleanAllowlist(['2001:db8::/32', '127.0.0.1/33', 'kaputt']).length, 1);
  passed.push('D2-Diagnose, API-Explorer und IPv6-Allowlist');

  const deviceProfileDeck = JSON.parse(JSON.stringify(config.deck));
  deviceProfileDeck.title = 'PvP Deck';
  config.profiles.push({ id: 'pvp', name: 'PvP', deck: deviceProfileDeck });
  const profileDevice = (config.server.devices || []).find((entry) => entry.id === pair.json.deviceId) || pairedDevice;
  profileDevice.profile = 'pvp';
  const deviceConfig = await request(`${base}/api/config`, { headers: sign('GET', '/api/config') });
  assert.equal(deviceConfig.status, 200, deviceConfig.text);
  assert.equal(deviceConfig.json.title, 'PvP Deck');
  profileDevice.profile = '';
  passed.push('Deck-Profil pro gekoppeltem Gerät');

  const remote = bridge.remoteControl(0x4000);
  assert.equal(remote.ok, true);
  const remoteStatus = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`);
  assert.equal(remoteStatus.json.remote.buttons, 0x4000);
  passed.push('Remote-Steuerung im Status');

  bridge.remoteControl(0x0010);
  bridge.remoteControl(0x4000);
  const remoteOrder = [];
  for (let index = 0; index < 2; index += 1) {
    const queued = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`);
    remoteOrder.push(queued.json.remote && queued.json.remote.buttons);
  }
  assert.deepEqual(remoteOrder, [0x0010, 0x4000]);
  passed.push('Remote-Eingaben bleiben in Reihenfolge (Warteschlange)');

  const remotePost = await request(`${base}/api/remote?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ buttons: 0x0020 })
  });
  assert.equal(remotePost.status, 200, remotePost.text);
  assert.equal(remotePost.json.ok, true);
  const remotePosted = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`);
  assert.equal(remotePosted.json.remote.buttons, 0x0020);
  const dashboard = await request(`${base}/dashboard?pin=${PIN}`);
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.text, /id="remote"/);
  assert.match(dashboard.text, /\/api\/remote/);
  assert.match(dashboard.text, /id="quick-collect"/);
  assert.match(dashboard.text, /id="quick-checklist"/);
  assert.match(dashboard.text, /Seite weiter/);
  assert.match(dashboard.text, /Notification\.permission/);
  passed.push('PWA-Schnellaktionen und lokale Hinweise im Dashboard');
  const manifest = await request(`${base}/manifest.webmanifest?pin=${PIN}`);
  assert.equal(manifest.status, 200, manifest.text);
  assert.equal(manifest.json.share_target.action, '/dashboard');
  assert.equal(manifest.json.share_target.method, 'GET');
  assert.deepEqual(manifest.json.share_target.params, { title: 'title', text: 'text', url: 'url' });
  assert.match(dashboard.text, /id="share"/);
  assert.match(dashboard.text, /Geteilt:/);
  assert.match(dashboard.text, /id="share-copy"/);
  assert.match(dashboard.text, /shareParams\.get\('text'\)/);
  const shareSession = await request(`${base}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: PIN })
  });
  assert.equal(shareSession.status, 200, shareSession.text);
  const shareCookie = String(shareSession.headers.get('set-cookie') || '').split(';')[0];
  assert.match(shareCookie, /^vd_session=/);
  const shareWithoutAuth = await request(`${base}/dashboard?title=Test&text=Hallo&url=http%3A%2F%2Fexample.com`);
  assert.equal(shareWithoutAuth.status, 401);
  const sharePage = await request(`${base}/dashboard?title=Test&text=Hallo%20Welt&url=http%3A%2F%2Fexample.com`, {
    headers: { Cookie: shareCookie }
  });
  assert.equal(sharePage.status, 200, sharePage.text);
  assert.match(sharePage.text, /Geteilt:/);
  assert.match(sharePage.text, /shareParams\.get\('url'\)/);
  passed.push('PWA-Share: Manifest, Geteilt-Anzeige und Kopieren ohne Auto-Aktion');
  const openapi = await request(`${base}/openapi.json`);
  assert.equal(openapi.status, 200, openapi.text);
  assert.match(String(openapi.json.openapi || ''), /^3\.0/);
  assert.equal(Boolean(openapi.json.paths['/api/status']), true);
  assert.equal(Boolean(openapi.json.paths['/api/action']), true);
  const docs = await request(`${base}/docs`);
  assert.equal(docs.status, 200, docs.text);
  assert.match(docs.text, /\/api\/status/);
  assert.match(docs.text, /openapi\.json/);
  assert.match(docs.text, /Vita Deck/);
  passed.push('OpenAPI und Doku ohne PIN');
  const overlay = await request(`${base}/overlay?pin=${PIN}`);
  assert.equal(overlay.status, 200);
  assert.match(overlay.text, /Vita Deck Overlay/);
  assert.match(overlay.text, /\/api\/status/);
  passed.push('OBS-Overlay ausgeliefert');
  passed.push('PWA-Fernsteuerung (D-Pad) im Dashboard');

  const metrics = await request(`${base}/api/metrics?pin=${PIN}`);
  assert.equal(metrics.status, 200, metrics.text);
  assert.equal(metrics.json.ok, true);
  assert.ok(Number(metrics.json.uptimeSeconds) >= 0);
  assert.ok(Array.isArray(metrics.json.d2.endpoints));
  const health = await request(`${base}/api/diagnostics?pin=${PIN}`);
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.ok(Number(health.json.uptimeSeconds) >= 0);
  passed.push('Health-Endpunkt');
  const previousObsConfig = config.obs;
  config.obs = {
    enabled: true,
    url: 'ws://127.0.0.1:4455',
    password: 'streng-geheim',
    sceneMap: { nightfall: 'Nightfall Live', pvp: '', raid: '', other: '' }
  };
  const obsHealth = await request(`${base}/api/diagnostics?pin=${PIN}`);
  assert.equal(obsHealth.status, 200, obsHealth.text);
  assert.equal(obsHealth.json.obs.enabled, true);
  assert.equal(obsHealth.json.obs.passwordSet, true);
  assert.equal(JSON.stringify(obsHealth.json.obs).includes('streng-geheim'), false);
  const obsBridgeStatus = bridge.status().obs;
  assert.equal(JSON.stringify(obsBridgeStatus).includes('streng-geheim'), false);
  assert.equal(obsBridgeStatus.sceneMap.nightfall, 'Nightfall Live');
  config.obs = previousObsConfig;
  passed.push('OBS-Status in Brücke und Diagnose ohne Passwort');
  const statusFeatures = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`);
  assert.ok(Array.isArray(statusFeatures.json.features) && statusFeatures.json.features.includes('metrics'));
  const compact = await request(`${base}/api/status?pin=${PIN}&page=1&started=1&compact=1`);
  assert.ok(Array.isArray(compact.json.v) && compact.json.v.length > 0);
  assert.ok(compact.text.length <= statusFeatures.text.length);
  passed.push('Kompakter Status');
  const etag = statusFeatures.headers.get('etag');
  assert.ok(etag);
  const cachedStatus = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`, { headers: { 'If-None-Match': etag } });
  assert.equal(cachedStatus.status, 304);
  passed.push('Status-ETag');
  passed.push('Metriken und Feature-Liste');

  const endpoints = bridge.d2Metrics().endpoints;
  assert.ok(Array.isArray(endpoints) && endpoints.length > 0, 'Endpunkt-Statistik fehlt');
  assert.ok(endpoints.every((entry) => entry.path && entry.count > 0));
  passed.push('Latenz je Tool-Endpunkt');

  const longPollStarted = Date.now();
  const longPoll = request(`${base}/api/status?pin=${PIN}&page=1&started=1&wait=5`).then((result) => ({
    result,
    elapsed: Date.now() - longPollStarted
  }));
  await new Promise((resolve) => setTimeout(resolve, 250));
  bridge.remoteControl(0x8000);
  const polled = await longPoll;
  assert.equal(polled.result.status, 200);
  assert.equal(polled.elapsed < 3000, true, `Long-Poll dauerte ${polled.elapsed} ms`);
  assert.equal(polled.result.json.remote.buttons, 0x8000);
  passed.push('Long-Poll wird durch Remote-Eingabe geweckt');

  // --- Welle 1A: Multi-Vita, Gerätegruppen und Seitenwechsel ---
  const firstDeviceId = pair.json.deviceId;
  const secondDeviceId = 'feedfacecafe';
  const secondToken = 'b'.repeat(64);
  const secondConsole = 'f'.repeat(32);
  config.server.devices.push({
    id: secondDeviceId,
    name: 'Zweite Vita',
    token: secondToken,
    consoleId: secondConsole,
    consoleBound: true,
    rights: {},
    state: { page: 1, pages: 8, mode: 'deck', overlay: 'none', at: Date.now() }
  });
  const firstDeviceEntry = config.server.devices.find((entry) => entry.id === firstDeviceId);
  assert.ok(firstDeviceEntry, 'Erstes Gerät fehlt');
  firstDeviceEntry.state = { page: 1, pages: 8, mode: 'deck', overlay: 'none', at: Date.now() };
  const secondDeviceEntry = config.server.devices.find((entry) => entry.id === secondDeviceId);
  const signAs = (deviceId, token, consoleId) => (method, pathname, body = '') => {
    const nonce = crypto.randomBytes(16).toString('hex');
    const time = Date.now();
    const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
    const signature = crypto.createHmac('sha256', token)
      .update(`${method}\n${pathname}\n${nonce}\n${time}\n${bodyHash}`)
      .digest('hex');
    return {
      'X-Vita-Deck': '1',
      'X-Vita-Device': deviceId,
      'X-Vita-Console': consoleId,
      'X-Vita-Nonce': nonce,
      'X-Vita-Time': String(time),
      'X-Vita-Signature': signature
    };
  };
  const signFirst = signAs(firstDeviceId, pair.json.deviceToken, CONSOLE);
  const signSecond = signAs(secondDeviceId, secondToken, secondConsole);
  const pollPath = '/api/status?page=1&started=1';
  const pollAs = (signer) => request(`${base}${pollPath}`, { headers: signer('GET', pollPath) });

  assert.equal(bridge.remoteControl(0x0010, null, firstDeviceId).ok, true);
  assert.equal(bridge.remoteControl(0x0020, null, secondDeviceId).ok, true);
  const firstRemotePoll = await pollAs(signFirst);
  const secondRemotePoll = await pollAs(signSecond);
  assert.equal(firstRemotePoll.status, 200, firstRemotePoll.text);
  assert.equal(secondRemotePoll.status, 200, secondRemotePoll.text);
  assert.equal(firstRemotePoll.json.remote.buttons, 0x0010);
  assert.equal(secondRemotePoll.json.remote.buttons, 0x0020);
  assert.equal((bridge.remoteQueues.get(firstDeviceId) || []).length, 0);
  assert.equal((bridge.remoteQueues.get(secondDeviceId) || []).length, 0);
  assert.equal(bridge.remoteControl(1, null, 'unbekannt').ok, false);

  const globalRemote = bridge.remoteControl(0x0040);
  assert.equal(globalRemote.ok, true);
  const pwaRemote = await request(`${base}/api/status?pin=${PIN}&page=1&started=1`);
  assert.equal(pwaRemote.json.remote.buttons, 0x0040);
  assert.equal((bridge.remoteQueues.get(firstDeviceId) || []).length, 0, 'Globale Queue darf Geräte nicht bedienen');

  config.deviceGroups = [{ id: 'g_test', name: 'Testgruppe', deviceIds: [firstDeviceId, secondDeviceId] }];
  const groupRemote = await request(`${base}/api/devices/remote?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'group', group: 'g_test', buttons: 0x0080 })
  });
  assert.equal(groupRemote.status, 200, groupRemote.text);
  assert.equal(groupRemote.json.ok, true);
  assert.equal(groupRemote.json.queued, 2);
  assert.deepEqual((bridge.remoteQueues.get(firstDeviceId) || []).map((entry) => entry.buttons), [0x0080]);
  assert.deepEqual((bridge.remoteQueues.get(secondDeviceId) || []).map((entry) => entry.buttons), [0x0080]);
  bridge.takeRemoteForVita(firstDeviceId);
  bridge.takeRemoteForVita(secondDeviceId);

  const unknownTarget = await request(`${base}/api/devices/remote?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'gibt-es-nicht', buttons: 1 })
  });
  assert.equal(unknownTarget.status, 400, unknownTarget.text);
  assert.equal(unknownTarget.json.ok, false);

  const pageCommand = await request(`${base}/api/devices/page?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'group', group: 'g_test', page: 3 })
  });
  assert.equal(pageCommand.status, 200, pageCommand.text);
  assert.equal(pageCommand.json.ok, true);
  assert.equal(pageCommand.json.queued, 6);
  assert.deepEqual((bridge.remoteQueues.get(firstDeviceId) || []).map((entry) => entry.buttons), [0x800, 0x800, 0x800]);
  assert.deepEqual((bridge.remoteQueues.get(secondDeviceId) || []).map((entry) => entry.buttons), [0x800, 0x800, 0x800]);
  while ((bridge.remoteQueues.get(firstDeviceId) || []).length) bridge.takeRemoteForVita(firstDeviceId);
  while ((bridge.remoteQueues.get(secondDeviceId) || []).length) bridge.takeRemoteForVita(secondDeviceId);

  secondDeviceEntry.state = { ...secondDeviceEntry.state, page: 6 };
  const pageBack = await request(`${base}/api/devices/page?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: secondDeviceId, page: 3 })
  });
  assert.equal(pageBack.status, 200, pageBack.text);
  assert.equal(pageBack.json.queued, 2);
  assert.deepEqual((bridge.remoteQueues.get(secondDeviceId) || []).map((entry) => entry.buttons), [0x400, 0x400]);
  bridge.takeRemoteForVita(secondDeviceId);
  const pageAll = await request(`${base}/api/devices/page?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'all', page: 0 })
  });
  assert.equal(pageAll.status, 200, pageAll.text);
  assert.equal(pageAll.json.devices.length, config.server.devices.length);

  // P2-4/P3-7: Gerätereche für Multi-Vita-Remote und Webhook-Verwaltung.
  const signedPost = (pathname, payload) => {
    const body = JSON.stringify(payload);
    return request(`${base}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signFirst('POST', pathname, body) },
      body
    });
  };
  const remotePayload = { target: firstDeviceId, buttons: 0x0010 };
  paired.rights.actions = false;
  const remoteDenied = await signedPost('/api/devices/remote', remotePayload);
  assert.equal(remoteDenied.status, 403, remoteDenied.text);
  paired.rights.actions = true;
  paired.rights.manageDevices = false;
  const remoteOther = await signedPost('/api/devices/remote', { target: secondDeviceId, buttons: 0x0010 });
  assert.equal(remoteOther.status, 403, remoteOther.text);
  assert.match(remoteOther.json.error, /nur sich selbst/i);
  const remoteAll = await signedPost('/api/devices/remote', { target: 'all', buttons: 0x0010 });
  assert.equal(remoteAll.status, 403, remoteAll.text);
  const remoteOwn = await signedPost('/api/devices/remote', remotePayload);
  assert.equal(remoteOwn.status, 200, remoteOwn.text);
  assert.equal(remoteOwn.json.deviceIds[0], firstDeviceId);
  bridge.takeRemoteForVita(firstDeviceId);
  paired.rights.buttons = ['b_vault'];
  const remoteMaskDenied = await signedPost('/api/devices/remote', { target: firstDeviceId, buttons: 0x0010 });
  assert.equal(remoteMaskDenied.status, 403, remoteMaskDenied.text);
  const remotePageBit = await signedPost('/api/devices/remote', { target: firstDeviceId, buttons: 0x800 });
  assert.equal(remotePageBit.status, 200, remotePageBit.text);
  bridge.takeRemoteForVita(firstDeviceId);
  paired.rights.buttons = [];
  firstDeviceEntry.state = { ...firstDeviceEntry.state, page: 3 };
  const pageOther = await signedPost('/api/devices/page', { target: secondDeviceId, page: 1 });
  assert.equal(pageOther.status, 403, pageOther.text);
  const pageOwn = await signedPost('/api/devices/page', { target: firstDeviceId, page: 4 });
  assert.equal(pageOwn.status, 200, pageOwn.text);
  assert.equal(pageOwn.json.queued, 2);
  while ((bridge.remoteQueues.get(firstDeviceId) || []).length) bridge.takeRemoteForVita(firstDeviceId);

  // Remote-Roh-Masken gegen die Tasten-Allowlist absichern.
  const signSecondPost = (pathname, payload) => {
    const body = JSON.stringify(payload);
    return request(`${base}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signSecond('POST', pathname, body) },
      body
    });
  };
  const firstQueue = () => (bridge.remoteQueues.get(firstDeviceId) || []).length;
  const drainFirst = () => { while (firstQueue()) bridge.takeRemoteForVita(firstDeviceId); };
  const secondQueue = () => (bridge.remoteQueues.get(secondDeviceId) || []).length;
  const drainSecond = () => { while (secondQueue()) bridge.takeRemoteForVita(secondDeviceId); };
  drainFirst();
  drainSecond();

  paired.rights.buttons = ['b1'];
  const rawMaskDenied = await signedPost('/api/remote', { buttons: 0x4000 });
  assert.equal(rawMaskDenied.status, 403, rawMaskDenied.text);
  assert.match(rawMaskDenied.json.error, /Tastenfreigabe/i);
  assert.equal(firstQueue(), 0, 'Abgelehnte Roh-Maske darf nichts einreihen');
  const rawPageAllowed = await signedPost('/api/remote', { buttons: 0x400 });
  assert.equal(rawPageAllowed.status, 200, rawPageAllowed.text);
  assert.equal(rawPageAllowed.json.deviceId, firstDeviceId);
  assert.equal(firstQueue(), 1);
  drainFirst();
  const rawTouchDenied = await signedPost('/api/remote', { buttons: 0, touch: { x: 480, y: 272 } });
  assert.equal(rawTouchDenied.status, 403, rawTouchDenied.text);
  assert.match(rawTouchDenied.json.error, /Tastenfreigabe/i);
  assert.equal(firstQueue(), 0, 'Touch darf bei Allowlist nichts einreihen');
  paired.rights.buttons = [];
  const rawMaskFree = await signedPost('/api/remote', { buttons: 0x4000 });
  assert.equal(rawMaskFree.status, 200, rawMaskFree.text);
  drainFirst();
  const rawOtherDenied = await signedPost('/api/remote', { deviceId: secondDeviceId, buttons: 0x0010 });
  assert.equal(rawOtherDenied.status, 403, rawOtherDenied.text);
  assert.match(rawOtherDenied.json.error, /nur sich selbst/i);
  assert.equal((bridge.remoteQueues.get(secondDeviceId) || []).length, 0, 'Fremdziel darf nichts einreihen');
  paired.rights.manageDevices = true;
  const rawOtherAllowed = await signedPost('/api/remote', { deviceId: secondDeviceId, buttons: 0x0010 });
  assert.equal(rawOtherAllowed.status, 200, rawOtherAllowed.text);
  assert.equal(rawOtherAllowed.json.deviceId, secondDeviceId);
  assert.equal(secondQueue(), 1);
  bridge.takeRemoteForVita(secondDeviceId);
  paired.rights.manageDevices = false;
  // Ziel-Rechte: uneingeschränkter Aufrufer, aber eingeschränktes Zielgerät.
  secondDeviceEntry.rights = { manageDevices: true };
  paired.rights.buttons = ['b1'];
  const targetMaskDenied = await signSecondPost('/api/devices/remote', { target: firstDeviceId, buttons: 0x4000 });
  assert.equal(targetMaskDenied.status, 403, targetMaskDenied.text);
  assert.match(targetMaskDenied.json.error, /Zielgerät/i);
  assert.equal(firstQueue(), 0, 'Abgelehntes Zielgerät darf nichts einreihen');
  const allMaskDenied = await signSecondPost('/api/devices/remote', { target: 'all', buttons: 0x4000 });
  assert.equal(allMaskDenied.status, 403, allMaskDenied.text);
  assert.match(allMaskDenied.json.error, /Zielgerät/i);
  assert.equal(firstQueue(), 0, 'Auch "all" darf kein eingeschränktes Gerät teilbedienen');
  const targetPageAllowed = await signSecondPost('/api/devices/remote', { target: firstDeviceId, buttons: 0x400 });
  assert.equal(targetPageAllowed.status, 200, targetPageAllowed.text);
  assert.equal(firstQueue(), 1);
  drainFirst();
  const pinTargetDenied = await request(`${base}/api/devices/remote?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: firstDeviceId, buttons: 0x4000 })
  });
  assert.equal(pinTargetDenied.status, 403, pinTargetDenied.text);
  assert.equal(firstQueue(), 0);
  paired.rights.buttons = [];
  secondDeviceEntry.rights = {};
  // PIN-Aufrufer ohne Geräte-Auth bleibt uneingeschränkt (globale Queue).
  const pinRaw = await request(`${base}/api/remote?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ buttons: 0x4000 })
  });
  assert.equal(pinRaw.status, 200, pinRaw.text);
  while (bridge.remoteQueue.length) bridge.takeRemoteForVita();
  bridge.remoteRequest = null;
  passed.push('Remote-Roh-Masken respektieren Button-Allowlist und Gerätereche');

  const hookRetryDenied = await signedPost('/api/webhooks/retry', { id: 'wh_1' });
  assert.equal(hookRetryDenied.status, 403, hookRetryDenied.text);
  const hookClearDenied = await signedPost('/api/webhooks/clear', {});
  assert.equal(hookClearDenied.status, 403, hookClearDenied.text);
  paired.rights.manageDevices = true;
  const remoteManaged = await signedPost('/api/devices/remote', { target: secondDeviceId, buttons: 0x0010 });
  assert.equal(remoteManaged.status, 200, remoteManaged.text);
  bridge.takeRemoteForVita(secondDeviceId);
  const hookRetryAllowed = await signedPost('/api/webhooks/retry', { id: 'wh_1' });
  assert.equal(hookRetryAllowed.status, 404, hookRetryAllowed.text);
  paired.rights = {
    actions: true,
    writeActions: true,
    screenshots: true,
    logs: true,
    deckEdit: true,
    manageDevices: false,
    buttons: []
  };
  firstDeviceEntry.state = { ...firstDeviceEntry.state, page: 1 };
  passed.push('Gerätereche: Remote/Seite nur eigenes Gerät, Tasten-Allowlist und Webhook-Verwaltung nur mit manageDevices');

  const snapshot = bridge.status();
  const snapshotFirst = snapshot.devices.find((entry) => entry.id === firstDeviceId);
  const snapshotSecond = snapshot.devices.find((entry) => entry.id === secondDeviceId);
  assert.ok(snapshotFirst && snapshotSecond);
  assert.equal(snapshotFirst.page, 1);
  assert.equal(snapshotFirst.pages, 8);
  assert.equal(snapshotFirst.mode, 'deck');
  assert.equal(snapshotFirst.overlay, 'none');
  assert.equal(snapshotSecond.page, 6);
  assert.equal('battery' in snapshotSecond, true);
  assert.equal(typeof snapshotSecond.online, 'boolean');
  assert.equal(snapshot.deviceGroups.some((entry) => entry.id === 'g_test'), true);
  const groupList = await request(`${base}/api/groups?pin=${PIN}`);
  assert.equal(groupList.status, 200, groupList.text);
  assert.equal(groupList.json.groups.some((entry) => entry.id === 'g_test'), true);
  const groupSave = await request(`${base}/api/groups/save?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'g_saved', name: 'Gespeichert', deviceIds: [firstDeviceId, 'ghost'] })
  });
  assert.equal(groupSave.status, 200, groupSave.text);
  assert.equal(groupSave.json.ok, true);
  assert.deepEqual(groupSave.json.group.deviceIds, [firstDeviceId]);
  const groupDelete = await request(`${base}/api/groups/delete?pin=${PIN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'g_saved' })
  });
  assert.equal(groupDelete.status, 200, groupDelete.text);
  assert.equal(groupDelete.json.removed, true);
  passed.push('Multi-Vita: getrennte Queues, Gruppen-Ziel, L1/R1-Seitenwechsel und 400 bei unbekanntem Ziel');

  // Regression: globale Queue (Hardware-Test/PWA/Shortcut) muss im Geräte-Status
  // als Fallback erscheinen, solange die Gerätequeue leer ist.
  const fallbackDevice = config.server.devices.find((entry) => entry.name === 'Einmal-Code Vita');
  assert.ok(fallbackDevice && fallbackDevice.token, 'Fallback-Gerät fehlt');
  const signFallback = signAs(fallbackDevice.id, fallbackDevice.token, 'a'.repeat(32));
  const pollFallback = () => request(`${base}${pollPath}`, { headers: signFallback('GET', pollPath) });
  assert.equal(bridge.remoteControl(0x0800).ok, true);
  const globalFallback = await pollFallback();
  assert.equal(globalFallback.status, 200, globalFallback.text);
  assert.equal(globalFallback.json.remote && globalFallback.json.remote.buttons, 0x0800);
  const override = bridge.remoteControl(0x0400, null, fallbackDevice.id);
  assert.equal(override.ok, true);
  const deviceOverride = await pollFallback();
  assert.equal(deviceOverride.json.remote && deviceOverride.json.remote.buttons, 0x0400, 'Gerätequeue muss Vorrang haben');
  const ownRequest = bridge.remoteRequests.get(fallbackDevice.id);
  bridge.remoteRequests.set(fallbackDevice.id, { ...ownRequest, at: Date.now() - 25000 });
  const expiredOwn = await pollFallback();
  assert.equal(expiredOwn.json.remote && expiredOwn.json.remote.buttons, 0x0800, 'Nach Geräte-TTL muss global greifen');
  const globalRequest = bridge.remoteRequest;
  bridge.remoteRequest = { ...globalRequest, at: Date.now() - 25000 };
  const expiredGlobal = await pollFallback();
  assert.equal(expiredGlobal.json.remote, null, 'Nach globaler TTL darf nichts mehr kommen');
  bridge.remoteControl(0x0800);
  passed.push('Regression: globale Remote-Eingabe erreicht Geräte-Status (Gerätequeue > global > TTL)');

  const screenshotClear = await request(`${base}/api/vita/screenshot/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: '{}'
  });
  assert.equal(screenshotClear.status, 200, screenshotClear.text);
  assert.equal(screenshotClear.json.ok, true);
  assert.equal(bridge.lastScreenshot, null);
  passed.push('Screenshot-Aufräumen');

  // Regression: Screenshot-Upload (MAX_SCREENSHOT_BYTES) darf nicht crashen.
  const screenshotPng = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    Buffer.alloc(120, 0x42)
  ]);
  const screenshotUpload = await request(`${base}/api/vita/screenshot`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-VitaDeck-Pin': PIN },
    body: screenshotPng
  });
  assert.equal(screenshotUpload.status, 200, screenshotUpload.text);
  assert.equal(screenshotUpload.json.ok, true, screenshotUpload.text);
  assert.equal(screenshotUpload.json.bytes, screenshotPng.length);
  assert.ok(screenshotUpload.json.at > 0);
  assert.equal(bridge.lastScreenshot && bridge.lastScreenshot.at, screenshotUpload.json.at);
  assert.equal(bridge.status().lastScreenshotAt > 0, true);
  const screenshotGet = await fetch(`${base}/api/vita/screenshot?pin=${PIN}`, { headers: { 'X-Vita-Deck': '1' } });
  assert.equal(screenshotGet.status, 200);
  assert.equal(Buffer.from(await screenshotGet.arrayBuffer()).equals(screenshotPng), true);
  const oversizedPng = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    Buffer.alloc(2 * 1024 * 1024 + 1, 0x42)
  ]);
  const screenshotTooLarge = await request(`${base}/api/vita/screenshot`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-VitaDeck-Pin': PIN },
    body: oversizedPng
  });
  assert.equal(screenshotTooLarge.status, 413, screenshotTooLarge.text);
  assert.equal(screenshotTooLarge.json.ok, false);
  assert.equal(bridge.lastScreenshot.at, screenshotUpload.json.at, 'Zu großer Upload darf den letzten Screenshot nicht ersetzen');
  passed.push('Vita-Screenshot-Upload: 200 mit PNG, 413 über MAX_SCREENSHOT_BYTES');

  let uploadedLog = null;
  bridge.onVitaLog = (payload) => { uploadedLog = payload; return 'vita-test.log'; };
  const logUpload = await request(`${base}/api/vita/log?name=boot.log`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-VitaDeck-Pin': PIN },
    body: 'Vita Deck boot log\nPIN=123456\n'
  });
  assert.equal(logUpload.status, 200, logUpload.text);
  assert.equal(uploadedLog && uploadedLog.name, 'boot.log');
  assert.match(uploadedLog.body.toString('utf8'), /boot log/);
  passed.push('Vita-Log-Upload');

  const digest = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_digest' })
  });
  assert.equal(digest.status, 200, digest.text);
  assert.equal(digest.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'digest'), true);
  passed.push('Aktion: Weekly-Digest');

  const collect = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_collect' })
  });
  assert.equal(collect.status, 200, collect.text);
  assert.equal(collect.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'collect-postmaster'), true);
  passed.push('Aktion: Poststelle');

  const view = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_view_builds' })
  });
  assert.equal(view.status, 200, view.text);
  assert.equal(view.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'view' && entry.view === 'builds'), true);
  passed.push('Aktion: Tool-Ansicht');

  const checklistReset = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_check_reset' })
  });
  assert.equal(checklistReset.status, 200, checklistReset.text);
  assert.equal(checklistReset.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'checklist/reset'), true);
  passed.push('Aktion: Checkliste zurücksetzen');

  const settings = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_tool_settings' })
  });
  assert.equal(settings.status, 200, settings.text);
  assert.equal(settings.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'settings' && entry.tab === 'overlay'), true);
  passed.push('Aktion: Tool-Einstellungen');

  const mini = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_mini' })
  });
  assert.equal(mini.status, 200, mini.text);
  assert.equal(mini.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'mini'), true);
  passed.push('Aktion: Minimodus');

  const notes = await request(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ id: 'b_notes' })
  });
  assert.equal(notes.status, 200, notes.text);
  assert.equal(notes.json.ok, true);
  assert.equal(mock.actions.some((entry) => entry.action === 'notes'), true);
  passed.push('Aktion: Notizen');

  const macro = await bridge.runButton({
    id: 'b_macro_test',
    label: 'Makro-Test',
    op: 'macro',
    target: '/action/refresh; /action/inventory',
    method: 'GET'
  }, '127.0.0.1');
  assert.equal(macro.ok, true, macro.message);
  assert.equal(mock.actions.some((entry) => entry.action === 'refresh'), true);
  assert.equal(mock.actions.some((entry) => entry.action === 'inventory'), true);
  passed.push('Aktion: Makro');

  const runOp = async (op, target = '', extra = {}) => {
    const result = await bridge.runButton({
      id: `b_${op.replace(/[^a-z0-9]/g, '_')}_test`,
      label: `Test ${op}`,
      op,
      target,
      method: 'GET',
      ...extra
    }, '127.0.0.1');
    assert.equal(result.ok, true, `${op}: ${result.message}`);
    return result;
  };

  await runOp('focus');
  assert.equal(mock.actions.some((entry) => entry.action === 'focus'), true);
  await runOp('toast', 'Testmeldung');
  assert.equal(mock.actions.some((entry) => entry.action === 'toast' && entry.message === 'Testmeldung'), true);
  await runOp('vendor', '2190858386|123456');
  assert.equal(mock.actions.some((entry) => entry.action === 'vendor' && entry.hash === '2190858386' && entry.item === '123456'), true);
  await runOp('collection', 'crafting');
  assert.equal(mock.actions.some((entry) => entry.action === 'collection' && entry.tab === 'crafting'), true);
  await runOp('week', 'must');
  assert.equal(mock.actions.some((entry) => entry.action === 'week' && entry.filter === 'must'), true);
  await runOp('vendors', 'wishlist');
  assert.equal(mock.actions.some((entry) => entry.action === 'vendors' && entry.wishlist === '1'), true);
  await runOp('picker', '2');
  assert.equal(mock.actions.some((entry) => entry.action === 'picker' && entry.class === '2'), true);
  await runOp('postmaster-counter', 'off');
  assert.equal(mock.actions.some((entry) => entry.action === 'postmaster/counter' && entry.on === '0'), true);
  await runOp('xur-remind', 'on');
  assert.equal(mock.actions.some((entry) => entry.action === 'xur/remind' && entry.on === '1'), true);
  await runOp('loadout-next');
  assert.equal(mock.actions.some((entry) => entry.action === 'loadout/next'), true);
  await runOp('loadout-prev');
  assert.equal(mock.actions.some((entry) => entry.action === 'loadout/prev'), true);
  await runOp('view-next');
  assert.equal(mock.actions.some((entry) => entry.action === 'view/next'), true);
  await runOp('view-prev');
  assert.equal(mock.actions.some((entry) => entry.action === 'view/prev'), true);
  await runOp('batch', 'overlay/show,vendors:wishlist=1');
  assert.equal(mock.actions.some((entry) => entry.action === 'batch' && entry.do === 'overlay/show,vendors:wishlist=1'), true);
  await runOp('workflow', '', { method: 'POST', body: JSON.stringify({ steps: [{ action: 'toast', params: { message: 'Workflow' } }] }) });
  assert.equal(mock.actions.some((entry) => entry.action === 'toast' && entry.message === 'Workflow'), true);
  await runOp('webhook-test');
  assert.equal(mock.actions.some((entry) => entry.action === 'webhook/test'), true);
  await runOp('job-cancel', 'job-abc');
  assert.equal(mock.actions.some((entry) => entry.action === 'jobs/cancel' && entry.id === 'job-abc'), true);
  await runOp('custom', '/checklist/c1', { method: 'PATCH', body: '{"done":true}' });
  assert.equal(mock.actions.some((entry) => entry.action === 'checklist/update' && entry.id === 'c1'), true);
  passed.push('Aktion: neue Destiny-2-API (Vendor, Woche, Picker, Batch, Workflow, Jobs)');

  // Stream-Deck-Multi-Action: /api/action/custom behält erlaubte Deck-Ops bei.
  const customAction = (button) => request(`${base}/api/action/custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-VitaDeck-Pin': PIN },
    body: JSON.stringify({ button })
  });
  const customToast = await customAction({ id: 'sd_toast', label: 'SD Toast', op: 'toast', target: 'Vom Stream Deck', confirm: false });
  assert.equal(customToast.status, 200, customToast.text);
  assert.equal(customToast.json.op, 'toast', `op wurde überschrieben: ${customToast.text}`);
  assert.equal(customToast.json.ok, true, customToast.text);
  assert.equal(mock.actions.some((entry) => entry.action === 'toast' && entry.message === 'Vom Stream Deck'), true);

  const customPage = await customAction({ id: 'sd_page', label: 'Seite 2', op: 'page', target: '1', confirm: false });
  assert.equal(customPage.status, 200, customPage.text);
  assert.equal(customPage.json.op, 'page');
  assert.equal(customPage.json.ok, true, customPage.text);
  assert.match(customPage.json.message, /Keine Serveraktion/);

  const customView = await customAction({ id: 'sd_view', label: 'Builds', op: 'view', target: 'builds', confirm: false });
  assert.equal(customView.status, 200, customView.text);
  assert.equal(customView.json.op, 'view');
  assert.equal(customView.json.ok, true, customView.text);
  assert.equal(mock.actions.some((entry) => entry.action === 'view' && entry.view === 'builds'), true);

  const customConfirmed = await customAction({ id: 'sd_confirm', label: 'Mit Flag', op: 'toast', target: 'Ohne Rückfrage', confirm: true });
  assert.equal(customConfirmed.status, 200, customConfirmed.text);
  assert.equal(customConfirmed.json.ok, true, 'confirm darf nicht erzwungen werden');
  assert.equal(mock.actions.some((entry) => entry.action === 'toast' && entry.message === 'Ohne Rückfrage'), true);

  const customUnknownOp = await customAction({ id: 'sd_unknown', label: 'Unbekannt', op: 'game-launch', target: '1', confirm: false });
  assert.equal(customUnknownOp.status, 200, customUnknownOp.text);
  assert.equal(customUnknownOp.json.op, 'custom', 'Unbekannte Ops fallen auf custom zurück');
  assert.equal(customUnknownOp.json.ok, false);
  assert.match(customUnknownOp.json.error || customUnknownOp.json.message, /Eigene Aktion/);
  passed.push('Stream-Deck: /api/action/custom behält toast/view/page, confirm nicht erzwungen');
  const usage = bridge.status().usage || [];
  assert.equal(usage.length > 0, true);
  assert.equal(usage[0].count >= 1, true);
  const heatmap = bridge.status().usageMap || {};
  assert.ok((heatmap.b_collect || 0) >= 1, 'Heatmap fehlt');
  assert.ok((heatmap.b_digest || 0) >= 1, 'Heatmap zählt nicht alle Aktionen');
  const metricsUsage = await request(`${base}/api/metrics?pin=${PIN}`);
  assert.equal(metricsUsage.status, 200, metricsUsage.text);
  assert.ok((metricsUsage.json.usage.b_collect || 0) >= 1);
  assert.ok(Array.isArray(metricsUsage.json.ruleHistory));
  assert.ok(Array.isArray(metricsUsage.json.notifications));

  // Laufzeit-Gesundheit je Taste: Erfolge/Fehler zählen, avgMs, openapiMissing.
  const healthOk = await customAction({ id: 'health_ok', label: 'Health OK', op: 'toast', target: 'Gesundheit 1', confirm: false });
  assert.equal(healthOk.json.ok, true, healthOk.text);
  const healthOkSecond = await customAction({ id: 'health_ok', label: 'Health OK', op: 'toast', target: 'Gesundheit 2', confirm: false });
  assert.equal(healthOkSecond.json.ok, true, healthOkSecond.text);
  const healthBad = await customAction({ id: 'health_missing', label: 'Health fehlt', op: 'custom', target: '/gibt/es/nicht', confirm: false });
  assert.equal(healthBad.json.ok, false, healthBad.text);

  const buttonHealthMap = bridge.status().buttonHealth || {};
  assert.equal(buttonHealthMap.health_ok.ok, 2, 'Erfolge werden gezählt');
  assert.equal(buttonHealthMap.health_ok.fail, 0);
  assert.equal(buttonHealthMap.health_ok.lastError, '');
  assert.ok(buttonHealthMap.health_ok.lastAt > 0, 'lastAt fehlt');
  assert.equal(Number.isFinite(buttonHealthMap.health_ok.avgMs), true, 'avgMs fehlt');
  assert.ok(buttonHealthMap.health_ok.avgMs >= 0);
  assert.equal(buttonHealthMap.health_ok.openapiMissing, false, '/action/toast ist in D2_ALL_PATHS');
  assert.equal(buttonHealthMap.health_missing.ok, 0);
  assert.equal(buttonHealthMap.health_missing.fail, 1, 'Fehler werden gezählt');
  assert.ok(buttonHealthMap.health_missing.lastError.length > 0, 'lastError fehlt');
  assert.ok(buttonHealthMap.health_missing.lastAt > 0);
  assert.equal(buttonHealthMap.health_missing.openapiMissing, true, 'Unbekannter Tool-Pfad muss markiert werden');
  assert.equal(bridge.status().metrics.buttonHealth.health_ok.ok, 2, 'metrics.buttonHealth fehlt');

  const healthMetrics = await request(`${base}/api/metrics?pin=${PIN}`);
  assert.equal(healthMetrics.status, 200, healthMetrics.text);
  assert.equal(healthMetrics.json.buttonHealth.health_ok.ok, 2, '/api/metrics ohne buttonHealth');
  assert.equal(healthMetrics.json.buttonHealth.health_missing.openapiMissing, true);

  for (let index = 0; index < 205; index += 1) {
    bridge.recordButtonHealth({ id: `health_bulk_${index}`, op: 'stat' }, true, '', 1, Date.now());
  }
  assert.equal(bridge.buttonHealthStats.size <= 200, true, 'Höchstens 200 Tasten-IDs');
  assert.equal(Object.keys(bridge.status().buttonHealth).length <= 200, true, 'buttonHealth bleibt begrenzt');
  passed.push('Tasten-Gesundheit: Erfolg/Fehler, avgMs, lastError, openapiMissing, 200er-Grenze');

  const audit = bridge.auditSnapshot();
  assert.equal(audit.ok, true);
  assert.ok(audit.exportedAt > 0);
  assert.ok(Array.isArray(audit.actions) && audit.actions.length > 0);
  assert.ok(Array.isArray(audit.pairAudit));
  assert.ok(Array.isArray(audit.devices));
  assert.equal(audit.devices.every((entry) => !('token' in entry) && !('tokenEnc' in entry)), true);
  passed.push('Nutzungs-Heatmap und Audit-Export ohne Secrets');

  const wrongPin = await request(`${base}/api/status?pin=000000`);
  assert.equal(wrongPin.status, 401);
  passed.push('Falsche PIN wird abgelehnt');
  config.server.allowlist = ['203.0.113.0/24'];
  const blockedIp = await request(`${base}/api/status?pin=${PIN}`);
  assert.equal(blockedIp.status, 403);
  config.server.allowlist = [];
  passed.push('IP-Allowlist blockiert fremde Adressen');

  const discovery = await discover(DISCOVERY_TEST_PORT, BRIDGE_PORT);
  assert.match(discovery, /^VITADECK_SERVER_V1\|/);
  assert.match(discovery, new RegExp(`\\|${BRIDGE_PORT}\\|`));
  passed.push('UDP-Server-Suche');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-config-'));
  const store = new ConfigStore(tempDir);
  store.load();
  const originalPin = store.get().server.pin;
  store.patch({ server: { pin: '123456' }, d2: { token: mock.token } });
  const reloaded = new ConfigStore(tempDir);
  reloaded.load();
  assert.equal(reloaded.get().server.pin, '123456');
  assert.equal(reloaded.get().d2.token, mock.token);
  assert.notEqual(originalPin, '000000');
  fs.rmSync(tempDir, { recursive: true, force: true });
  passed.push('Konfiguration wird gespeichert');

  // Welle 3B: eindeutiges Smoke-/E2E-Profil (kein fixes Verzeichnis mehr).
  const smokeProfileA = isolatedProfileDir(os.tmpdir(), 'smoke', 1111);
  const smokeProfileB = isolatedProfileDir(os.tmpdir(), 'smoke', 2222);
  const e2eProfile = isolatedProfileDir(os.tmpdir(), 'e2e', 3333);
  assert.notEqual(smokeProfileA, smokeProfileB);
  assert.equal(path.basename(smokeProfileA), 'vitadeck-smoke-1111');
  assert.equal(path.basename(e2eProfile), 'vitadeck-e2e-3333');
  assert.equal(path.dirname(smokeProfileA), os.tmpdir());
  const profileFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-profile-clean-'));
  assert.equal(cleanupProfileDir(profileFixture), true);
  assert.equal(fs.existsSync(profileFixture), false);
  passed.push('Smoke-/E2E-Profil ist pro Prozess eindeutig');

  // Crash-Watchdog: Datei, Log, Notification und optionaler Neustart.
  const crashDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-crash-'));
  const fakeProcess = new EventEmitter();
  const crashLog = [];
  const crashNotes = [];
  let relaunches = 0;
  let quits = 0;
  let crashHooks = 0;
  let allowRestart = false;
  const removeWatchdog = installCrashWatchdog({
    process: fakeProcess,
    directory: crashDir,
    version: '9.9.9-test',
    getLogs: () => [{ at: 1234567890, type: 'info', message: 'Letzter Logeintrag' }],
    log: (type, message) => crashLog.push({ type, message }),
    notify: (title, body, type) => crashNotes.push({ title, body, type }),
    onCrash: () => { crashHooks += 1; },
    shouldRestart: () => allowRestart,
    relaunch: () => { relaunches += 1; },
    quit: () => { quits += 1; }
  });
  fakeProcess.emit('uncaughtException', new Error('simulierter Crash'));
  const crashFile = path.join(crashDir, 'crash-info.txt');
  assert.equal(fs.existsSync(crashFile), true);
  const crashText = fs.readFileSync(crashFile, 'utf8');
  assert.match(crashText, /simulierter Crash/);
  assert.match(crashText, /9\.9\.9-test/);
  assert.match(crashText, /Letzter Logeintrag/);
  assert.match(crashText, /Art: uncaughtException/);
  assert.equal(crashLog.some((entry) => entry.type === 'error' && /simulierter Crash/.test(entry.message)), true);
  assert.equal(crashNotes.length, 1);
  assert.equal(crashHooks, 1);
  assert.equal(relaunches, 0);
  assert.equal(quits, 1, 'Ohne Auto-Restart muss der Prozess nach dem Report beenden');
  fakeProcess.emit('unhandledRejection', 'Promise kaputt');
  assert.match(fs.readFileSync(crashFile, 'utf8'), /Promise kaputt/);
  assert.equal(quits, 2);
  allowRestart = true;
  fakeProcess.emit('uncaughtException', new Error('Neustart angefordert'));
  assert.equal(relaunches, 1);
  assert.equal(quits, 3);
  removeWatchdog();
  fakeProcess.emit('uncaughtException', new Error('nach remove ignoriert'));
  assert.equal(fs.readFileSync(crashFile, 'utf8').includes('nach remove ignoriert'), false);
  // Rotation: mehr als 1 MB wird nach crash-info.txt.1 verschoben, max. 3 Dateien.
  fs.writeFileSync(crashFile, 'X'.repeat(1024 * 1024 + 10), 'utf8');
  writeCrashInfo(crashDir, { at: Date.now(), kind: 'uncaughtException', error: new Error('Rotation'), version: '9.9.9-test', logs: [] });
  assert.equal(fs.existsSync(`${crashFile}.1`), true);
  assert.equal(fs.existsSync(`${crashFile}.3`), false);
  fs.rmSync(crashDir, { recursive: true, force: true });
  passed.push('Crash-Watchdog schreibt/rotiert crash-info.txt, beendet ohne Auto-Restart und startet optional neu');

  // Log-Rotation: 2 MB-Standard, hier mit kleiner Schwelle getestet.
  const rotationDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-rotation-'));
  const rotationFile = path.join(rotationDir, 'vita-deck.log');
  fs.writeFileSync(rotationFile, 'ALT-'.repeat(20), 'utf8');
  appendLogFile(rotationFile, 'NEU\n', { maxBytes: 40, maxFiles: 3 });
  assert.equal(fs.readFileSync(`${rotationFile}.1`, 'utf8'), 'ALT-'.repeat(20));
  assert.equal(fs.readFileSync(rotationFile, 'utf8'), 'NEU\n');
  fs.writeFileSync(rotationFile, 'MITTE-'.repeat(10), 'utf8');
  appendLogFile(rotationFile, 'ZWEI\n', { maxBytes: 40, maxFiles: 3 });
  assert.equal(fs.readFileSync(`${rotationFile}.1`, 'utf8'), 'MITTE-'.repeat(10));
  assert.equal(fs.readFileSync(`${rotationFile}.2`, 'utf8'), 'ALT-'.repeat(20));
  fs.writeFileSync(rotationFile, 'NEUESTE-'.repeat(10), 'utf8');
  appendLogFile(rotationFile, 'DREI\n', { maxBytes: 40, maxFiles: 3 });
  assert.equal(fs.readFileSync(`${rotationFile}.1`, 'utf8'), 'NEUESTE-'.repeat(10));
  assert.equal(fs.readFileSync(`${rotationFile}.2`, 'utf8'), 'MITTE-'.repeat(10));
  assert.equal(fs.existsSync(`${rotationFile}.3`), false);
  assert.equal(fs.readFileSync(rotationFile, 'utf8'), 'DREI\n');
  const noRotation = rotateLogFile(rotationFile, { maxBytes: 4096, maxFiles: 3 });
  assert.equal(noRotation.rotated, false);
  fs.rmSync(rotationDir, { recursive: true, force: true });
  passed.push('Log-Rotation hält log, log.1 und log.2 ohne Datenverlust');

  // P3-5: onlyPages hält Deck-Felder lokal, Preview-Hash ist stabil.
  const mergeBase = JSON.parse(JSON.stringify(config.deck));
  const mergeCurrent = JSON.parse(JSON.stringify(config.deck));
  const mergeIncoming = JSON.parse(JSON.stringify(config.deck));
  mergeCurrent.title = 'Lokaler Titel';
  mergeIncoming.title = 'Import-Titel';
  const onlyPageId = mergeCurrent.pages[1].id;
  mergeIncoming.pages[1].name = 'Import-Seite';
  const mergeResult = mergeDecks(mergeBase, mergeCurrent, mergeIncoming, { strategy: 'incoming', onlyPages: [onlyPageId] });
  assert.equal(mergeResult.ok, true);
  assert.equal(mergeResult.deck.title, 'Lokaler Titel', 'onlyPages darf Deck-Felder nicht überschreiben');
  assert.equal(mergeResult.deck.pages[1].name, 'Import-Seite');
  assert.match(mergeResult.previewHash, /^[0-9a-f]{64}$/);
  const mergeRepeat = mergeDecks(mergeBase, mergeCurrent, mergeIncoming, { strategy: 'incoming', onlyPages: [onlyPageId] });
  assert.equal(mergeRepeat.previewHash, mergeResult.previewHash);
  const changedDeck = JSON.parse(JSON.stringify(mergeResult.deck));
  changedDeck.title = 'Anders';
  assert.notEqual(deckPreviewHash(changedDeck), mergeResult.previewHash);
  const redactSource = {
    ...config,
    notifications: [{ id: 'redact_hook', webhookSecret: 'redact-secret-123', actions: [] }],
    ui: { ...config.ui, webhookQueue: [{ id: 'wh_1', payload: { title: 'intern' } }] }
  };
  assert.equal(collectSecrets(redactSource).includes('redact-secret-123'), true);
  assert.equal(redactConfig(redactSource).notifications[0].webhookSecret, '***');
  assert.equal('webhookQueue' in redactConfig(redactSource).ui, false);
  passed.push('Deck-Merge: onlyPages/Preview-Hash und Redaction von Webhook-Secret/Queue');

  // Audit-Hashkette: verify, Persistenz, Tamper-Erkennung und 500er-Grenze.
  assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
  assert.equal(sha256Hex('vita').length, 64);
  const auditDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-audit-'));
  const auditStore = new ConfigStore(auditDir);
  auditStore.load();
  assert.deepEqual(auditStore.verifyAuditChain(), {
    ok: true, count: 0, brokenAt: null, checkpoint: false, macVerified: null, reason: ''
  });
  const emptyAuditStatus = auditStore.auditStatus();
  assert.equal(emptyAuditStatus.ok, false);
  assert.equal(emptyAuditStatus.status, 'corrupt');
  assert.equal(emptyAuditStatus.reason, 'missing');
  auditStore.appendAudit('action', { id: 'b1', op: 'toast', ok: true });
  auditStore.addPairAudit({ at: Date.now(), ip: '127.0.0.1', result: 'success' });
  const auditFile = path.join(auditDir, 'audit-chain.json');
  const auditDocument = JSON.parse(fs.readFileSync(auditFile, 'utf8'));
  assert.equal(Array.isArray(auditDocument), false, 'Audit-Datei ist v2-Objekt');
  assert.equal(auditDocument.version, 2);
  const auditChain = auditDocument.entries;
  assert.equal(auditChain.length, 2);
  assert.equal(auditChain[0].kind, 'action');
  assert.equal(auditChain[1].kind, 'pair');
  assert.equal(auditChain[0].prevHash, '0'.repeat(64));
  assert.equal(auditChain[1].prevHash, auditChain[0].hash);
  assert.match(auditChain[0].hash, /^[0-9a-f]{64}$/);
  assert.match(auditChain[1].hash, /^[0-9a-f]{64}$/);
  assert.equal(auditDocument.checkpoint.count, 2);
  assert.equal(auditDocument.checkpoint.dropped, 0);
  assert.equal(auditDocument.checkpoint.firstHash, auditChain[0].hash);
  assert.equal(auditDocument.checkpoint.firstPrevHash, '0'.repeat(64));
  assert.equal(auditDocument.checkpoint.mac, '');
  const auditVerified = auditStore.verifyAuditChain();
  assert.equal(auditVerified.ok, true);
  assert.equal(auditVerified.count, 2);
  assert.equal(auditVerified.checkpoint, true);
  assert.equal(auditVerified.macVerified, null);
  const auditStatus = auditStore.auditStatus();
  assert.deepEqual(Object.keys(auditStatus).sort(), [
    'anchored', 'brokenAt', 'checkpointAt', 'count', 'dropped',
    'macVerified', 'ok', 'reason', 'status', 'trimmed'
  ]);
  assert.equal(auditStatus.ok, true);
  assert.equal(auditStatus.status, 'ok');
  assert.equal(auditStatus.trimmed, false);
  assert.equal(auditStatus.dropped, 0);
  assert.equal(auditStatus.anchored, 'hash');
  assert.ok(auditStatus.checkpointAt > 0);
  assert.equal(JSON.stringify(auditStatus).includes(auditChain[0].dataHash), false);
  const auditReload = new ConfigStore(auditDir);
  auditReload.load();
  assert.equal(auditReload.verifyAuditChain().ok, true);
  const tamperedChain = JSON.parse(fs.readFileSync(auditFile, 'utf8'));
  tamperedChain.entries[1].dataHash = 'f'.repeat(64);
  fs.writeFileSync(auditFile, JSON.stringify(tamperedChain), 'utf8');
  const tamperedStore = new ConfigStore(auditDir);
  tamperedStore.load();
  const tamperedResult = tamperedStore.verifyAuditChain();
  assert.equal(tamperedResult.ok, false);
  assert.equal(tamperedResult.brokenAt, 1);
  assert.equal(tamperedResult.count, 2);
  const tamperedStatus = tamperedStore.auditStatus();
  assert.equal(tamperedStatus.status, 'corrupt');
  assert.equal(tamperedStatus.reason, 'chain');
  fs.writeFileSync(auditFile, '{ kaputt', 'utf8');
  const brokenAuditStore = new ConfigStore(auditDir);
  brokenAuditStore.load();
  const brokenAuditStatus = brokenAuditStore.auditStatus();
  assert.equal(brokenAuditStatus.ok, false);
  assert.equal(brokenAuditStatus.status, 'corrupt');
  assert.equal(brokenAuditStatus.reason, 'unreadable');
  fs.rmSync(auditDir, { recursive: true, force: true });
  const auditMaxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-audit-max-'));
  const auditMaxStore = new ConfigStore(auditMaxDir);
  auditMaxStore.load();
  for (let index = 0; index < 505; index += 1) auditMaxStore.appendAudit('action', { index });
  assert.equal(auditMaxStore.auditChain.length, 500);
  assert.equal(auditMaxStore.verifyAuditChain().ok, true);
  assert.equal(auditMaxStore.verifyAuditChain().count, 500);
  assert.equal(auditMaxStore.auditStatus().trimmed, true);
  assert.equal(auditMaxStore.auditStatus().dropped, 5);
  assert.equal(auditMaxStore.auditStatus().status, 'ok');
  const auditMaxDocument = JSON.parse(fs.readFileSync(path.join(auditMaxDir, 'audit-chain.json'), 'utf8'));
  assert.equal(auditMaxDocument.version, 2);
  assert.equal(auditMaxDocument.checkpoint.dropped, 5);
  assert.equal(auditMaxDocument.checkpoint.firstHash, auditMaxDocument.entries[0].hash);
  fs.rmSync(auditMaxDir, { recursive: true, force: true });
  passed.push('Audit-Hashkette: verify, Persistenz, Tamper-Erkennung und max. 500 Einträge');

  const secretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-secret-'));
  const secretStore = new ConfigStore(secretDir, {
    encrypt: (text) => `enc:${text}`,
    decrypt: (text) => (String(text).startsWith('enc:') ? String(text).slice(4) : '')
  });
  secretStore.load();
  secretStore.patch({ d2: { token: 'abcdef0123456789' } });
  const secretRaw = JSON.parse(fs.readFileSync(secretStore.file, 'utf8'));
  assert.equal(secretRaw.d2.token, '');
  assert.equal(secretRaw.d2.tokenEnc, 'enc:abcdef0123456789');
  const secretReload = new ConfigStore(secretDir, {
    decrypt: (text) => (String(text).startsWith('enc:') ? String(text).slice(4) : '')
  });
  secretReload.load();
  assert.equal(secretReload.get().d2.token, 'abcdef0123456789');
  secretStore.patch({ obs: { password: 'obspass-123' } });
  const obsSecretRaw = JSON.parse(fs.readFileSync(secretStore.file, 'utf8'));
  assert.equal(obsSecretRaw.obs.password, '');
  assert.equal(obsSecretRaw.obs.passwordEnc, 'enc:obspass-123');
  const obsSecretReload = new ConfigStore(secretDir, {
    decrypt: (text) => (String(text).startsWith('enc:') ? String(text).slice(4) : '')
  });
  obsSecretReload.load();
  assert.equal(obsSecretReload.get().obs.password, 'obspass-123');
  secretStore.patch({ notifications: [{ id: 'n1', metric: 'postmaster', webhookSecret: 'hook-secret-123' }] });
  const hookSecretRaw = JSON.parse(fs.readFileSync(secretStore.file, 'utf8'));
  assert.equal(hookSecretRaw.notifications[0].webhookSecret, '');
  assert.equal(hookSecretRaw.notifications[0].webhookSecretEnc, 'enc:hook-secret-123');
  const hookSecretReload = new ConfigStore(secretDir, {
    decrypt: (text) => (String(text).startsWith('enc:') ? String(text).slice(4) : '')
  });
  hookSecretReload.load();
  assert.equal(hookSecretReload.get().notifications[0].webhookSecret, 'hook-secret-123');
  fs.rmSync(secretDir, { recursive: true, force: true });
  passed.push('Token, OBS-Passwort und Webhook-Secret werden verschlüsselt gespeichert');

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-profile-'));
  const profileStore = new ConfigStore(profileDir);
  profileStore.load();
  const profileDeck = profileStore.get().deck;
  profileStore.patch({
    profiles: [
      { id: 'pve', name: 'PvE', deck: profileDeck },
      { id: 'pvp', name: 'PvP', deck: { ...profileDeck, title: 'PvP Deck' } }
    ],
    activeProfile: 'pvp'
  });
  assert.equal(profileStore.get().activeProfile, 'pvp');
  assert.equal(profileStore.get().deck.title, 'PvP Deck');
  assert.equal(profileStore.get().profiles.length, 2);
  profileStore.setActiveProfile('pve');
  assert.equal(profileStore.get().activeProfile, 'pve');
  assert.equal(profileStore.get().deck.title, profileDeck.title);
  assert.equal(profileStore.get().version, 4);
  fs.rmSync(profileDir, { recursive: true, force: true });
  passed.push('Deck-Profile und Schema v4');

  const deviceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-devices-'));
  const deviceStore = new ConfigStore(deviceDir);
  deviceStore.load();
  const firstDevice = deviceStore.addDevice({ id: 'd1', name: 'Wohnzimmer', token: 'b'.repeat(64), consoleId: CONSOLE });
  const secondDevice = deviceStore.addDevice({ id: 'd2', name: 'Wohnzimmer neu', token: 'c'.repeat(64), consoleId: CONSOLE });
  assert.equal(secondDevice.id, firstDevice.id, 'Re-Pairing muss dieselbe Geräte-ID behalten');
  assert.equal(deviceStore.get().server.devices.length, 1);
  assert.equal(deviceStore.get().server.devices[0].pairCount, 2);
  assert.equal(deviceStore.renameDevice(firstDevice.id, 'Arbeitszimmer'), true);
  assert.equal(deviceStore.get().server.devices[0].name, 'Arbeitszimmer');
  assert.equal(deviceStore.resetDeviceToken(firstDevice.id), true);
  assert.equal(deviceStore.get().server.devices[0].token, '');
  assert.equal(deviceStore.removeAllDevices(), 1);
  assert.equal(deviceStore.get().server.devices.length, 0);
  fs.rmSync(deviceDir, { recursive: true, force: true });
  passed.push('Geräteverwaltung: Merge, Umbenennen, Token, Alle trennen');

  secretStore.addDevice({ id: 'dev1', name: 'Test Vita', token: 'a'.repeat(64) });
  const deviceRaw = JSON.parse(fs.readFileSync(secretStore.file, 'utf8'));
  assert.equal(deviceRaw.server.devices[0].token, '');
  assert.equal(deviceRaw.server.devices[0].tokenEnc, `enc:${'a'.repeat(64)}`);
  const deviceReload = new ConfigStore(secretDir, {
    decrypt: (text) => (String(text).startsWith('enc:') ? String(text).slice(4) : '')
  });
  deviceReload.load();
  assert.equal(deviceReload.get().server.devices[0].token, 'a'.repeat(64));
  passed.push('Geräte-Token wird verschlüsselt gespeichert');

  const pinDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-pin-'));
  const pinStore = new ConfigStore(pinDir);
  pinStore.load();
  pinStore.patch({ server: { pin: '1234' } });
  assert.match(pinStore.get().server.pin, /^\d{6,8}$/);
  assert.notEqual(pinStore.get().server.pin, '1234');
  fs.rmSync(pinDir, { recursive: true, force: true });
  passed.push('PIN-Mindestlänge wird erzwungen');

  const notifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-notify-'));
  const notifyStore = new ConfigStore(notifyDir);
  notifyStore.load();
  notifyStore.patch({
    notifications: [{
      id: 'notify_window_test',
      enabled: true,
      metric: 'postmaster',
      operator: 'gte',
      value: 4,
      windowStart: '08:15',
      windowEnd: '22:45',
      activity: 'raid',
      actions: [
        { type: 'page', value: '2' },
        { type: 'toast', value: 'Hallo' },
        { type: 'profile', value: 'pvp' },
        { type: 'webhook', value: 'https://example.test/hook' }
      ],
      page: 3,
      webhook: 'https://example.test/legacy',
      webhookSecret: 'hook-secret-123',
      title: 'Fenster',
      body: '{value}'
    }]
  });
  const savedNotifyRule = notifyStore.get().notifications[0];
  assert.equal(savedNotifyRule.windowStart, '08:15');
  assert.equal(savedNotifyRule.windowEnd, '22:45');
  assert.equal(savedNotifyRule.activity, 'raid');
  assert.equal(savedNotifyRule.actions.length, 4);
  assert.deepEqual(savedNotifyRule.actions.map((entry) => entry.type), ['page', 'toast', 'profile', 'webhook']);
  assert.equal(savedNotifyRule.page, 3);
  assert.equal(savedNotifyRule.webhook, 'https://example.test/legacy');
  assert.equal(savedNotifyRule.webhookSecret, 'hook-secret-123');
  const notifyReload = new ConfigStore(notifyDir);
  notifyReload.load();
  assert.equal(notifyReload.get().notifications[0].activity, 'raid');
  assert.equal(notifyReload.get().notifications[0].webhookSecret, 'hook-secret-123');
  fs.rmSync(notifyDir, { recursive: true, force: true });
  passed.push('Benachrichtigungsregeln mit Fenster, Aktivität, Aktionen und Webhook-Secret werden gespeichert');

  const groupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-groups-'));
  const groupStore = new ConfigStore(groupDir);
  groupStore.load();
  groupStore.addDevice({ id: 'dev_a', name: 'A', token: 'a'.repeat(64), consoleId: 'a'.repeat(32) });
  groupStore.addDevice({ id: 'dev_b', name: 'B', token: 'b'.repeat(64), consoleId: 'b'.repeat(32) });
  const savedGroup = groupStore.saveDeviceGroup({ name: 'Raid', deviceIds: ['dev_a', 'dev_b', 'ghost'] });
  assert.equal(savedGroup.ok, true);
  assert.deepEqual(savedGroup.group.deviceIds, ['dev_a', 'dev_b']);
  const removedGroup = groupStore.deleteDeviceGroup(savedGroup.group.id);
  assert.equal(removedGroup.ok, true);
  const groupCapped = groupStore.patch({
    deviceGroups: Array.from({ length: 25 }, (_, index) => ({
      id: `g${index}`, name: `Gruppe ${index}`, deviceIds: ['dev_a']
    }))
  });
  assert.equal(groupCapped.deviceGroups.length, 20);
  assert.deepEqual(groupCapped.deviceGroups[0].deviceIds, ['dev_a']);
  fs.rmSync(groupDir, { recursive: true, force: true });
  passed.push('Gerätegruppen: max. 20 Gruppen, 64 IDs und gültige Geräte-Referenzen');

  bridge.onPairApprove = async () => false;
  const deniedChallenge = await request(`${base}/api/pair/challenge`);
  const deniedProof = crypto.createHmac('sha256', PIN).update(deniedChallenge.json.nonce).digest('hex');
  const deniedPair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: deniedChallenge.json.nonce, proof: deniedProof, name: 'Abgelehnte Vita', consoleId: CONSOLE })
  });
  assert.equal(deniedPair.status, 403, deniedPair.text);
  bridge.onPairApprove = async () => true;
  const approvedChallenge = await request(`${base}/api/pair/challenge`);
  const approvedProof = crypto.createHmac('sha256', PIN).update(approvedChallenge.json.nonce).digest('hex');
  const approvedPair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: approvedChallenge.json.nonce, proof: approvedProof, name: 'Freigegebene Vita', consoleId: CONSOLE })
  });
  assert.equal(approvedPair.status, 200, approvedPair.text);
  passed.push('Kopplungs-Freigabe am PC');

  const headerMock = createMockServer({
    port: MOCK_PORT + 2,
    requireHeaderOnly: true,
    rateLimitOnce: true
  });
  await headerMock.start();
  const previousBase = config.d2.baseUrl;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT + 2}`;
  const resilient = await bridge.buildStatus(true);
  assert.equal(resilient.ok, true);
  assert.equal(resilient.online, true, resilient.error);
  assert.equal(headerMock.requests.some((entry) => entry.queryToken), false);
  assert.equal(headerMock.requests.some((entry) => entry.headerToken), true);
  config.d2.baseUrl = previousBase;
  await headerMock.stop();
  passed.push('D2-Token nur im Header, 429-Retry');

  config.d2.baseUrl = 'http://127.0.0.1:1';
  const stale = await bridge.buildStatus(true);
  assert.equal(stale.online, false);
  assert.equal(stale.stale, true);
  assert.equal(stale.views.length > 1, true);
  assert.match(stale.views[0].sub, /Offline/);
  passed.push('Offline-Cache mit letztem guten Stand');

  const pluginList = pluginHost.list();
  assert.equal(pluginList.plugins.length, 1);
  assert.equal(pluginList.plugins[0].actions[0].key, 'demo/hello');
  const pluginResult = await bridge.runButton({ id: 'plugin_test', label: 'Demo', op: 'plugin', target: 'demo/hello' }, '127.0.0.1');
  assert.equal(pluginResult.ok, true, pluginResult.error);
  assert.match(pluginResult.message, /Hallo 127\.0\.0\.1/);
  passed.push('Plugin-Aktion über die Brücke');

  // --- Welle 2A: Plugin-Manager (enable/disable, reload, Permissions, Logs) ---
  const writePlugin = (file, source) => fs.writeFileSync(path.join(pluginDir, file), source, 'utf8');
  writePlugin('net.js', `'use strict';\nmodule.exports = {\n  id: 'netplug',\n  name: 'Netz-Plugin',\n  version: '1.0.1',\n  permissions: ['network'],\n  actions: {\n    ping: { title: 'Ping', run: async (ctx) => ({ ok: true, message: 'fetch=' + (typeof ctx.fetch) + ';request=' + (ctx.request === null ? 'null' : typeof ctx.request) + ';files=' + (typeof ctx.files) }) }\n  }\n};\n`);
  writePlugin('noperm.js', `'use strict';\nmodule.exports = {\n  id: 'noperm',\n  name: 'Ohne Rechte',\n  version: '1.0.0',\n  actions: {\n    check: { title: 'Check', run: async (ctx) => ({ ok: true, message: 'fetch=' + (typeof ctx.fetch) + ';files=' + (typeof ctx.files) + ';request=' + (ctx.request === null ? 'null' : typeof ctx.request) }) }\n  }\n};\n`);
  writePlugin('filer.js', `'use strict';\nmodule.exports = {\n  id: 'filer',\n  name: 'Datei-Plugin',\n  version: '1.0.0',\n  permissions: ['files', 'network', 'unbekannt'],\n  actions: {\n    roundtrip: { title: 'Schreiben', run: async (ctx) => { ctx.files.writeFile('plugin-state.txt', 'hallo'); return { ok: true, message: 'files=' + ctx.files.readText('plugin-state.txt') }; } },\n    escape: { title: 'Ausbruch', run: async (ctx) => { try { ctx.files.readText('../geheim.txt'); return { ok: true, message: 'gelesen' }; } catch (error) { return { ok: true, message: 'blocked=' + error.message }; } } }\n  }\n};\n`);
  writePlugin('broken.js', `'use strict';\nmodule.exports = {\n  id: 'brokenplug',\n  name: 'Fehler-Plugin',\n  version: '1.0.0',\n  actions: {\n    boom: { title: 'Boom', run: async () => { throw new Error('Kaputt!'); } }\n  }\n};\n`);
  await pluginHost.load();

  const netEntry = pluginHost.list().plugins.find((entry) => entry.id === 'netplug');
  assert.equal(Boolean(netEntry), true, 'Netz-Plugin fehlt');
  assert.deepEqual(netEntry.permissions, ['network']);
  assert.equal(netEntry.enabled, true);
  assert.equal(netEntry.lastError, '');
  const filerEntry = pluginHost.list().plugins.find((entry) => entry.id === 'filer');
  assert.deepEqual(filerEntry.permissions, ['files', 'network']);

  const netResult = await pluginHost.run('netplug/ping', {});
  assert.equal(netResult.ok, true, netResult.error);
  assert.match(netResult.message, /fetch=function/);
  assert.match(netResult.message, /request=null/);
  assert.match(netResult.message, /files=undefined/);

  const noPermResult = await pluginHost.run('noperm/check', { request: async () => ({ ok: true }) });
  assert.match(noPermResult.message, /fetch=undefined/);
  assert.match(noPermResult.message, /files=undefined/);
  assert.match(noPermResult.message, /request=null/);

  const bridgeResult = await pluginHost.run('filer/roundtrip', { request: async () => ({ ok: true }) });
  assert.match(bridgeResult.message, /files=hallo/);
  const escapeResult = await pluginHost.run('filer/escape', {});
  assert.match(escapeResult.message, /blocked=/);
  assert.match(escapeResult.message, /außerhalb/);

  // `bridge` erlaubt nur freigegebene, lesende Brücken-Aktionen.
  writePlugin('bridged.js', `'use strict';\nmodule.exports = {\n  id: 'bridged',\n  name: 'Brücken-Plugin',\n  version: '1.0.0',\n  permissions: ['bridge'],\n  actions: {\n    allowed: { title: 'Erlaubt', run: async (ctx) => { const data = await ctx.request('/summary'); return { ok: true, message: 'data=' + JSON.stringify(data) }; } },\n    denied: { title: 'Verboten', run: async (ctx) => { try { await ctx.request('/admin/delete'); return { ok: true, message: 'erlaubt' }; } catch (error) { return { ok: true, message: 'blocked=' + error.message }; } } },\n    opts: { title: 'Optionen', run: async (ctx) => { await ctx.request('/summary', { method: 'POST', d2: { token: 'secret' }, baseUrl: 'http://evil', timeout: 999999 }); return { ok: true, message: 'opts' }; } }\n  }\n};\n`);
  await pluginHost.load();
  const bridgeAllowed = await pluginHost.run('bridged/allowed', { request: async (requestPath) => ({ path: requestPath, ok: true }) });
  assert.match(bridgeAllowed.message, /\/summary/);
  const bridgeDenied = await pluginHost.run('bridged/denied', { request: async () => ({ ok: true }) });
  assert.match(bridgeDenied.message, /nicht freigegeben/);
  let seenBridgeOptions = null;
  const bridgeOptions = await pluginHost.run('bridged/opts', {
    request: async (requestPath, requestOptions) => {
      seenBridgeOptions = { requestPath, requestOptions };
      return { ok: true };
    }
  });
  assert.equal(bridgeOptions.ok, true);
  assert.equal(seenBridgeOptions.requestOptions.method, 'GET');
  assert.equal(seenBridgeOptions.requestOptions.d2, undefined, 'd2 darf nicht aus Plugin-Optionen übernommen werden');
  assert.equal(seenBridgeOptions.requestOptions.baseUrl, undefined, 'baseUrl darf nicht aus Plugin-Optionen übernommen werden');
  assert.equal(seenBridgeOptions.requestOptions.token, undefined, 'token darf nicht aus Plugin-Optionen übernommen werden');
  assert.ok(seenBridgeOptions.requestOptions.timeout <= 5000, 'Timeout muss auf 5 s begrenzt sein');
  passed.push('Plugin-Bridge: nur freigegebene Aktionen und sichere Optionen');

  const disableResult = await pluginHost.setEnabled('demo', false);
  assert.equal(disableResult.ok, true);
  assert.equal(disableResult.enabled, false);
  assert.equal(pluginHost.list().plugins.find((entry) => entry.id === 'demo').enabled, false);
  await assert.rejects(() => pluginHost.run('demo/hello', {}), /deaktiviert/);
  assert.deepEqual(pluginDisabledWrites[pluginDisabledWrites.length - 1], ['demo']);
  await pluginHost.setEnabled('demo', true);
  assert.equal((await pluginHost.run('demo/hello', { sourceIp: '127.0.0.1' })).ok, true);

  const disabledHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, disabled: ['demo'] });
  await disabledHost.load();
  assert.equal(disabledHost.list().plugins.find((entry) => entry.id === 'demo').enabled, false);
  assert.equal(disabledHost.logs('demo').ok, true);
  assert.equal(disabledHost.logs('unbekannt').ok, false);

  // P2: deaktivierte Plugins werden beim Start und bei reload nie per require geladen.
  writePlugin('selfdestruct.js', `'use strict';\nthrow new Error('BOOM: deaktiviertes Plugin wurde geladen');\n`);
  const guardHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, disabled: ['selfdestruct'] });
  await assert.doesNotReject(() => guardHost.load(), 'Deaktiviertes Plugin darf den Start nicht crashen');
  const guarded = guardHost.list().plugins.find((entry) => entry.id === 'selfdestruct');
  assert.equal(Boolean(guarded), true);
  assert.equal(guarded.enabled, false);
  assert.equal(guarded.disabled, true);
  assert.equal(guarded.loaded, false);
  assert.equal(guarded.actions.length, 0);
  assert.equal(guardHost.list().errors.length, 0, 'Deaktiviertes Plugin darf keinen Ladefehler erzeugen');
  let selfInCache = false;
  try { selfInCache = Boolean(require.cache[require.resolve(path.join(pluginDir, 'selfdestruct.js'))]); } catch (error) { selfInCache = false; }
  assert.equal(selfInCache, false, 'Deaktivierte Datei wurde per require geladen');
  const guardedReload = await guardHost.reload('selfdestruct');
  assert.equal(guardedReload.skipped, true);
  assert.equal(guardedReload.required, false);
  assert.equal(guardHost.list().plugins.find((entry) => entry.id === 'selfdestruct').loaded, false);
  const enableBroken = await guardHost.setEnabled('selfdestruct', true);
  assert.equal(enableBroken.ok, false);
  assert.ok(enableBroken.errors.length >= 1, 'Fehler des Plugins muss gemeldet werden');
  assert.equal(guardHost.list().plugins.find((entry) => entry.id === 'selfdestruct').enabled, false);
  const registryRaw = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin-registry.json'), 'utf8'));
  assert.equal(registryRaw.demo.file, 'demo.js', 'Registry id→Datei fehlt');
  writePlugin('selfdestruct.js', `'use strict';\nmodule.exports = { id: 'selfdestruct', name: 'Wieder da', version: '1.1.0', actions: { ping: { title: 'Ping', run: async () => ({ ok: true, message: 'wieder da' }) } } };\n`);
  const enableOk = await guardHost.setEnabled('selfdestruct', true);
  assert.equal(enableOk.ok, true, enableOk.error);
  assert.equal(enableOk.loaded, true);
  const revived = guardHost.list().plugins.find((entry) => entry.id === 'selfdestruct');
  assert.equal(revived.enabled, true);
  assert.equal(revived.loaded, true);
  assert.equal(revived.actions.length, 1);
  assert.equal((await guardHost.run('selfdestruct/ping', {})).ok, true);
  const registryHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, disabled: ['selfdestruct'] });
  await registryHost.load();
  const registrySkipped = registryHost.list().plugins.find((entry) => entry.id === 'selfdestruct');
  assert.equal(registrySkipped.loaded, false, 'Registry-Skip greift nicht');
  assert.equal(registrySkipped.actions.length, 0);
  assert.equal(registryHost.list().errors.length, 0);
  fs.rmSync(path.join(pluginDir, 'selfdestruct.js'), { force: true });
  passed.push('Deaktivierte Plugins: kein require beim Start/reload, Laden erst bei setEnabled(true)');

  await assert.rejects(() => pluginHost.run('brokenplug/boom', {}), /Kaputt!/);
  const brokenEntry = pluginHost.list().plugins.find((entry) => entry.id === 'brokenplug');
  assert.equal(brokenEntry.enabled, true);
  assert.match(brokenEntry.lastError, /Kaputt!/);
  assert.ok(brokenEntry.logCount >= 1);
  const brokenLogs = pluginHost.logs('brokenplug');
  assert.equal(brokenLogs.ok, true);
  assert.ok(brokenLogs.logs.some((entry) => entry.level === 'error' && /Kaputt/.test(entry.message)));
  assert.equal(bridge.running, true, 'Brücke läuft nach Plugin-Fehler weiter');
  const savedD2Base = config.d2.baseUrl;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  bridge.d2CircuitOpenUntil = 0;
  bridge.d2ConsecutiveFailures = 0;
  const withPlugins = await bridge.buildStatus(true);
  config.d2.baseUrl = savedD2Base;
  const statusPlugin = (withPlugins.plugins || []).find((entry) => entry.id === 'brokenplug');
  assert.equal(Boolean(statusPlugin), true);
  assert.equal(statusPlugin.enabled, true);

  writePlugin('noperm.js', `'use strict';\nmodule.exports = {\n  id: 'noperm',\n  name: 'Ohne Rechte',\n  version: '2.0.0',\n  actions: { check: { title: 'Check', run: async () => ({ ok: true, message: 'v2' }) } }\n};\n`);
  const pluginReload = await pluginHost.reload('noperm');
  assert.equal(pluginReload.reloaded, 'noperm');
  assert.equal(pluginHost.list().plugins.find((entry) => entry.id === 'noperm').version, '2.0.0');
  writePlugin('noperm.js', 'module.exports = { id: "noperm" };');
  const failedReload = await pluginHost.reload('noperm');
  assert.equal(pluginHost.list().plugins.some((entry) => entry.id === 'noperm'), false, 'Defektes Plugin wird entfernt');
  assert.ok(failedReload.errors.length >= 1);
  assert.equal(pluginHost.list().plugins.some((entry) => entry.id === 'demo'), true, 'Andere Plugins bleiben geladen');
  assert.equal(bridge.running, true);
  for (const file of ['net.js', 'noperm.js', 'filer.js', 'broken.js', 'bridged.js', 'plugin-state.txt']) {
    try { fs.rmSync(path.join(pluginDir, file), { force: true }); } catch (error) { /* egal */ }
  }
  await pluginHost.load();
  passed.push('Plugin-Manager: enable/disable, reload, Permissions und Logs');

  // --- Welle 2A: Sandbox (eigener Prozess, Timeout, harter Kill) ---
  const processKinds = new Set(['fork', 'utilityProcess']);
  assert.equal(processKinds.has(pluginHost.sandbox), true, `Plugin-Prozess erwartet, war: ${pluginHost.sandbox}`);
  writePlugin('hang.js', `'use strict';\nmodule.exports = {\n  id: 'hang',\n  name: 'Hang',\n  version: '1.0.0',\n  actions: {\n    spin: { title: 'Spin', run: () => { const until = Date.now() + 60000; while (Date.now() < until) { /* blockiert */ } return { ok: true }; } }\n  }\n};\n`);
  const hangHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, actionTimeout: 250 });
  await hangHost.load();
  assert.equal(processKinds.has(hangHost.sandbox), true, `Plugin-Prozess erwartet, war: ${hangHost.sandbox}`);
  const hangStarted = Date.now();
  await assert.rejects(() => hangHost.run('hang/spin', {}), /Zeitüberschreitung/);
  assert.equal(Date.now() - hangStarted < 5000, true, 'Timeout muss deutlich vor 5 s greifen');
  const hangEntry = hangHost.list().plugins.find((entry) => entry.id === 'hang');
  assert.equal(hangEntry.loaded, false, 'Prozess muss nach Timeout beendet sein');
  assert.match(hangEntry.lastError, /Zeitüberschreitung/);
  assert.equal(bridge.running, true, 'Brücke läuft nach Plugin-Timeout weiter');
  passed.push('Plugin-Sandbox: Prozess, 5-s-Timeout und harter Kill');

  writePlugin('slow.js', `'use strict';\nmodule.exports = {\n  id: 'slow',\n  name: 'Langsam',\n  version: '1.0.0',\n  actions: {\n    wait: { title: 'Warten', run: async () => { await new Promise((resolve) => setTimeout(resolve, 5000)); return { ok: true, message: 'langsam' }; } }\n  }\n};\n`);
  const killHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, actionTimeout: 5000 });
  await killHost.load();
  const slowRun = killHost.run('slow/wait', {}).then(() => null, (error) => error);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const slowDisabled = await killHost.setEnabled('slow', false);
  assert.equal(slowDisabled.ok, true);
  const slowError = await slowRun;
  assert.ok(slowError, 'Laufende Aktion muss beim Deaktivieren beendet werden');
  assert.match(String(slowError && slowError.message), /beendet/);
  assert.equal(killHost.list().plugins.find((entry) => entry.id === 'slow').loaded, false);
  for (const file of ['hang.js', 'slow.js']) {
    try { fs.rmSync(path.join(pluginDir, file), { force: true }); } catch (error) { /* egal */ }
  }
  passed.push('Plugin-Sandbox: Deaktivieren beendet laufende Aktion');

  // --- Welle 2A: standardmäßig nur signierte, vertraute Plugins ---
  writePlugin('unsignedboom.js', `'use strict';\nthrow new Error('BOOM: unsigniertes Plugin wurde ausgeführt');\n`);
  const defaultHost = new PluginHost({ dir: pluginDir });
  await defaultHost.load();
  assert.equal(defaultHost.sandbox, '', 'Ohne Signatur darf kein Runner gestartet werden');
  const blockedUnsigned = defaultHost.list().plugins.find((entry) => entry.id === 'unsignedboom');
  assert.equal(Boolean(blockedUnsigned), true);
  assert.equal(blockedUnsigned.signed, false);
  assert.equal(blockedUnsigned.trusted, false);
  assert.equal(blockedUnsigned.enabled, false);
  assert.equal(blockedUnsigned.loaded, false);
  assert.match(blockedUnsigned.lastError, /nicht signiert/i);
  assert.equal(defaultHost.list().errors.length, 0, 'Blockierte Plugins dürfen keinen Ladefehler auslösen');
  passed.push('Unsignierte Plugins: standardmäßig blockiert, kein Runner');

  // --- Welle 2A: signierte Plugins (Ed25519 + moduleHash + Trust-Store) ---
  const publisherKeys = crypto.generateKeyPairSync('ed25519');
  const publisherPublicKey = String(publisherKeys.publicKey.export({ type: 'spki', format: 'pem' }));
  const signPlugin = (file, source, manifestInput) => {
    const full = path.join(pluginDir, file);
    fs.writeFileSync(full, source, 'utf8');
    const moduleHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    const manifest = manifestProjection({ ...manifestInput, moduleHash });
    const signature = crypto.sign(
      null,
      Buffer.from(canonicalManifest(manifest), 'utf8'),
      publisherKeys.privateKey
    ).toString('base64');
    fs.writeFileSync(`${full}.manifest.json`, JSON.stringify({ ...manifest, signature }, null, 2), 'utf8');
    return { full, manifest, signature, moduleHash };
  };
  signPlugin(
    'signed.js',
    `'use strict';\nmodule.exports = { id: 'signedplug', name: 'Signiert', version: '1.0.0', permissions: [], actions: { hello: { title: 'Hallo', run: async () => ({ ok: true, message: 'signiert' }) } } };\n`,
    { id: 'signedplug', name: 'Signiert', version: '1.0.0', publisher: 'acme', permissions: [] }
  );
  const badSignature = signPlugin(
    'badsig.js',
    `'use strict';\nmodule.exports = { id: 'badsig', name: 'Manipuliert', version: '1.0.0', permissions: [], actions: { hello: { title: 'Hallo', run: async () => ({ ok: true, message: 'manipuliert' }) } } };\n`,
    { id: 'badsig', name: 'Manipuliert', version: '1.0.0', publisher: 'acme', permissions: [] }
  );
  const badSidecar = JSON.parse(fs.readFileSync(`${badSignature.full}.manifest.json`, 'utf8'));
  badSidecar.signature = Buffer.alloc(64, 7).toString('base64');
  fs.writeFileSync(`${badSignature.full}.manifest.json`, JSON.stringify(badSidecar, null, 2), 'utf8');
  const tampered = signPlugin(
    'tamper.js',
    `'use strict';\nmodule.exports = { id: 'tamper', name: 'Tamper', version: '1.0.0', permissions: [], actions: { hello: { title: 'Hallo', run: async () => ({ ok: true, message: 'tamper' }) } } };\n`,
    { id: 'tamper', name: 'Tamper', version: '1.0.0', publisher: 'acme', permissions: [] }
  );
  fs.appendFileSync(tampered.full, '\n// nach der Signatur manipuliert\n', 'utf8');
  signPlugin(
    'untrusted.js',
    `'use strict';\nmodule.exports = { id: 'untrusted', name: 'Unbekannt', version: '1.0.0', permissions: [], actions: { hello: { title: 'Hallo', run: async () => ({ ok: true, message: 'untrusted' }) } } };\n`,
    { id: 'untrusted', name: 'Unbekannt', version: '1.0.0', publisher: 'unknown', permissions: [] }
  );
  const signatureHost = new PluginHost({ dir: pluginDir, trustedPublishers: { acme: publisherPublicKey } });
  await signatureHost.load();
  const signedEntry = signatureHost.list().plugins.find((entry) => entry.id === 'signedplug');
  assert.equal(signedEntry.signed, true, 'Signatur muss erkannt werden');
  assert.equal(signedEntry.trusted, true, 'Gültige Signatur + moduleHash muss vertrauenswürdig sein');
  assert.equal(signedEntry.enabled, true);
  assert.equal(signedEntry.loaded, true);
  assert.equal(signedEntry.warning, '');
  assert.match((await signatureHost.run('signedplug/hello', {})).message, /signiert/);
  const badSignatureEntry = signatureHost.list().plugins.find((entry) => entry.id === 'badsig');
  assert.equal(badSignatureEntry.signed, true);
  assert.equal(badSignatureEntry.trusted, false);
  assert.equal(badSignatureEntry.enabled, false);
  assert.equal(badSignatureEntry.loaded, false);
  assert.match(badSignatureEntry.lastError, /ungültig/i);
  const tamperedEntry = signatureHost.list().plugins.find((entry) => entry.id === 'tamper');
  assert.equal(tamperedEntry.enabled, false);
  assert.equal(tamperedEntry.loaded, false);
  assert.match(tamperedEntry.lastError, /moduleHash/i);
  const untrustedEntry = signatureHost.list().plugins.find((entry) => entry.id === 'untrusted');
  assert.equal(untrustedEntry.signed, true);
  assert.equal(untrustedEntry.trusted, false);
  assert.equal(untrustedEntry.enabled, false);
  assert.equal(untrustedEntry.loaded, false);
  assert.match(untrustedEntry.lastError, /nicht vertraut/i);
  const unsignedEntry = signatureHost.list().plugins.find((entry) => entry.id === 'demo');
  assert.equal(unsignedEntry.signed, false);
  assert.equal(unsignedEntry.trusted, false);
  assert.equal(unsignedEntry.enabled, false);
  assert.equal(unsignedEntry.loaded, false);
  assert.match(unsignedEntry.lastError, /nicht signiert/i);
  await assert.rejects(() => signatureHost.run('badsig/hello', {}), /gesperrt/);
  for (const file of ['unsignedboom.js', 'signed.js', 'signed.js.manifest.json', 'badsig.js', 'badsig.js.manifest.json', 'tamper.js', 'tamper.js.manifest.json', 'untrusted.js', 'untrusted.js.manifest.json']) {
    try { fs.rmSync(path.join(pluginDir, file), { force: true }); } catch (error) { /* egal */ }
  }
  passed.push('Signierte Plugins: Code-Hash gebunden, gültig → trusted, ungültig/manipuliert → blockiert');

  // --- Welle 2A: Plugin-Katalog (install/uninstall/update, Path-Traversal) ---
  const catalogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-plugin-catalog-'));
  const catalogSource = (version, message) => `'use strict';\nmodule.exports = { id: 'catplug', name: 'Katalog-Plugin', version: '${version}', actions: { ping: { title: 'Ping', run: async () => ({ ok: true, message: '${message}' }) } } };\n`;
  fs.mkdirSync(path.join(catalogDir, 'catplug', '1.0.0'), { recursive: true });
  fs.mkdirSync(path.join(catalogDir, 'catplug', '1.1.0'), { recursive: true });
  fs.writeFileSync(path.join(catalogDir, 'catplug', '1.0.0', 'catplug.js'), catalogSource('1.0.0', 'v1'), 'utf8');
  fs.writeFileSync(path.join(catalogDir, 'catplug', '1.1.0', 'catplug.js'), catalogSource('1.1.0', 'v1.1'), 'utf8');
  const failSource = (version, message) => `'use strict';\nmodule.exports = { id: 'failplug', name: 'Fail-Plugin', version: '${version}', actions: { ping: { title: 'Ping', run: async () => ({ ok: true, message: '${message}' }) } } };\n`;
  fs.mkdirSync(path.join(catalogDir, 'failplug', '1.0.0'), { recursive: true });
  fs.mkdirSync(path.join(catalogDir, 'failplug', '1.1.0'), { recursive: true });
  fs.writeFileSync(path.join(catalogDir, 'failplug', '1.0.0', 'failplug.js'), failSource('1.0.0', 'fail-v1'), 'utf8');
  fs.writeFileSync(path.join(catalogDir, 'failplug', '1.1.0', 'failplug.js'), `'use strict';\nthrow new Error('Update kaputt');\n`, 'utf8');
  fs.mkdirSync(path.join(catalogDir, 'collision', '1.0.0'), { recursive: true });
  fs.writeFileSync(path.join(catalogDir, 'collision', '1.0.0', 'collision.js'), `'use strict';\nmodule.exports = { id: 'collision', name: 'Kollision', version: '1.0.0', actions: { ping: { title: 'Ping', run: async () => ({ ok: true, message: 'collision' }) } } };\n`, 'utf8');
  fs.writeFileSync(path.join(catalogDir, 'secret.txt'), 'nicht kopieren', 'utf8');
  const catalogHost = new PluginHost({ dir: pluginDir, allowUnsigned: true, catalogDir });
  await catalogHost.load();
  const initialCatalog = await catalogHost.catalog();
  const catalogEntry = initialCatalog.plugins.find((entry) => entry.id === 'catplug');
  assert.deepEqual(catalogEntry.versions, ['1.0.0', '1.1.0']);
  assert.equal(catalogEntry.catalogVersion, '1.1.0');
  assert.equal(catalogEntry.installed, false);
  assert.equal(catalogEntry.updateAvailable, false);
  const installV1 = await catalogHost.install('catplug', '1.0.0');
  assert.equal(installV1.ok, true, installV1.error);
  assert.equal(installV1.version, '1.0.0');
  assert.equal(fs.existsSync(path.join(pluginDir, 'secret.txt')), false, 'Fremde Dateien dürfen nicht kopiert werden');
  assert.equal(fs.existsSync(path.join(pluginDir, 'catplug', 'catplug.js')), true, 'Katalog-Plugin muss im eigenen Unterordner liegen');
  const installedEntry = catalogHost.list().plugins.find((entry) => entry.id === 'catplug');
  assert.equal(installedEntry.version, '1.0.0');
  assert.equal(installedEntry.catalogVersion, '1.1.0');
  assert.equal(installedEntry.catalogUpdateAvailable, true);
  assert.match((await catalogHost.run('catplug/ping', {})).message, /v1$/);
  const updateResult = await catalogHost.update('catplug');
  assert.equal(updateResult.ok, true, updateResult.error);
  assert.equal(updateResult.version, '1.1.0');
  assert.match((await catalogHost.run('catplug/ping', {})).message, /v1\.1/);
  const removedPlugin = await catalogHost.uninstall('catplug');
  assert.equal(removedPlugin.ok, true, removedPlugin.error);
  assert.equal(catalogHost.list().plugins.some((entry) => entry.id === 'catplug'), false);
  assert.equal(fs.existsSync(path.join(pluginDir, 'catplug.js')), false);
  assert.equal(fs.existsSync(path.join(pluginDir, 'catplug')), false, 'Plugin-Unterordner muss entfernt werden');

  // Fehlgeschlagenes Update muss die Altversion atomar wiederherstellen.
  const failInstall = await catalogHost.install('failplug', '1.0.0');
  assert.equal(failInstall.ok, true, failInstall.error);
  assert.match((await catalogHost.run('failplug/ping', {})).message, /fail-v1/);
  const failUpdate = await catalogHost.update('failplug');
  assert.equal(failUpdate.ok, false, 'Defektes Update muss scheitern');
  const restoredEntry = catalogHost.list().plugins.find((entry) => entry.id === 'failplug');
  assert.equal(restoredEntry.version, '1.0.0', 'Altversion muss nach Rollback wieder aktiv sein');
  assert.equal(restoredEntry.loaded, true);
  assert.match((await catalogHost.run('failplug/ping', {})).message, /fail-v1/);
  assert.equal(fs.readdirSync(pluginDir).some((name) => name.startsWith('.backup-')), false, 'Backup muss aufgeräumt sein');
  await catalogHost.uninstall('failplug');

  // Kollision mit einem bereits registrierten Plugin-Pfad wird abgelehnt.
  catalogHost.registry.set('other', {
    file: 'collision/collision.js',
    name: 'other',
    version: '1.0.0',
    files: ['collision/collision.js']
  });
  catalogHost.writeRegistry();
  const collisionInstall = await catalogHost.install('collision');
  assert.equal(collisionInstall.ok, false, 'Kollidierende Installation muss abgelehnt werden');
  assert.match(collisionInstall.error, /kollidiert/i);
  catalogHost.registry.delete('other');
  catalogHost.writeRegistry();
  assert.equal(fs.readdirSync(pluginDir).some((name) => name.startsWith('.staging-')), false, 'Staging muss aufgeräumt sein');

  const traversalInstall = await catalogHost.install('../evil');
  assert.equal(traversalInstall.ok, false, 'Path-Traversal bei install muss abgelehnt werden');
  const traversalVersion = await catalogHost.install('catplug', '../../1.0.0');
  assert.equal(traversalVersion.ok, false, 'Path-Traversal bei Version muss abgelehnt werden');
  const traversalUninstall = await catalogHost.uninstall('../evil');
  assert.equal(traversalUninstall.ok, false, 'Path-Traversal bei uninstall muss abgelehnt werden');
  fs.rmSync(catalogDir, { recursive: true, force: true });
  passed.push('Plugin-Katalog: install/uninstall/update und Path-Traversal-Schutz');

  // --- Welle 2A: verschlüsselte Config-Backups + Retention ---
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-backup-'));
  const backupKey = crypto.randomBytes(32);
  const backupStore = new ConfigStore(backupDir, { backupKey });
  backupStore.load();
  backupStore.patch({ server: { pin: '654321' }, ui: { backupCount: 3, backupDays: 365, backupEncrypt: true } });
  const snapshotList = [];
  for (let index = 0; index < 5; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 8));
    snapshotList.push(backupStore.snapshotConfig('manual'));
  }
  assert.equal(snapshotList.every((file) => Boolean(file)), true, 'Snapshots fehlen');
  const keptSnapshots = backupStore.snapshotFiles();
  assert.equal(keptSnapshots.length, 3, `Retention backupCount: ${keptSnapshots.length}`);
  const newestSnapshot = keptSnapshots[0].file;
  const snapshotRaw = fs.readFileSync(newestSnapshot, 'utf8');
  const snapshotEnvelope = JSON.parse(snapshotRaw);
  assert.equal(snapshotEnvelope.format, KEY_FORMAT);
  assert.equal(isKeyEncryptedConfig(snapshotEnvelope), true);
  assert.equal(snapshotRaw.includes('654321'), false, 'PIN steht im Klartext im Backup');
  assert.equal(snapshotRaw.includes('"pin"'), false, 'Secrets im Klartext-Backup');
  const snapshotPreview = backupStore.previewSnapshot(newestSnapshot);
  assert.equal(snapshotPreview.encrypted, true);
  assert.ok(snapshotPreview.summary.pages >= 1, 'Vorschau ohne Seiten');
  assert.ok(snapshotPreview.summary.profiles >= 1, 'Vorschau ohne Profile');

  const restoreStore = new ConfigStore(backupDir, { backupKey });
  restoreStore.load();
  restoreStore.patch({ server: { pin: '111111' } });
  const restoredSnapshot = restoreStore.restoreSnapshot(newestSnapshot);
  assert.equal(restoredSnapshot.encrypted, true);
  assert.equal(restoreStore.get().server.pin, '654321', 'Restore entschlüsselt nicht korrekt');

  const wrongKeyStore = new ConfigStore(backupDir, { backupKey: crypto.randomBytes(32) });
  wrongKeyStore.load();
  assert.throws(() => wrongKeyStore.readSnapshot(newestSnapshot), 'Falscher Schlüssel muss scheitern');

  const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-backup-plain-'));
  const plainStore = new ConfigStore(plainDir);
  plainStore.load();
  plainStore.patch({ server: { pin: '222333' } });
  const plainSnapshot = plainStore.snapshotConfig('manual');
  const plainEnvelope = JSON.parse(fs.readFileSync(plainSnapshot, 'utf8'));
  assert.equal(isKeyEncryptedConfig(plainEnvelope), false);
  const plainReader = new ConfigStore(plainDir, { backupKey: crypto.randomBytes(32) });
  plainReader.load();
  const plainPreview = plainReader.previewSnapshot(plainSnapshot);
  assert.equal(plainPreview.encrypted, false, 'Klartext-Backup muss lesbar bleiben');
  assert.equal(plainPreview.data.server.pin, '222333');

  const ageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-backup-age-'));
  const ageStore = new ConfigStore(ageDir, { backupKey: crypto.randomBytes(32) });
  ageStore.load();
  ageStore.patch({ ui: { backupCount: 50, backupDays: 2 } });
  const ageSnapshot = ageStore.snapshotConfig('manual');
  const oldTime = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  fs.utimesSync(ageSnapshot, oldTime, oldTime);
  const pruned = ageStore.pruneSnapshots();
  assert.ok(pruned.removed >= 1, 'Alte Snapshots werden nicht entfernt');
  assert.equal(fs.existsSync(ageSnapshot), false);
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.rmSync(plainDir, { recursive: true, force: true });
  fs.rmSync(ageDir, { recursive: true, force: true });
  passed.push('Verschlüsselte Backups (AES-GCM, Retention, Restore, Klartext-Kompatibilität)');

  // --- Welle 2A: signierte Deck-Bundles ---
  const bundleDeck = defaultConfig().deck;
  const unsignedBundle = createDeckBundle(bundleDeck, { appVersion: '3.31.0' });
  assert.equal(unsignedBundle.format, 'vitadeck-deck');
  assert.match(unsignedBundle.integrity.hash, /^[0-9a-f]{64}$/);
  assert.equal(unsignedBundle.signed, false);
  assert.equal(unsignedBundle.unsigned, true);
  const readUnsigned = readDeckBundle(JSON.stringify(unsignedBundle));
  assert.equal(readUnsigned.ok, true, readUnsigned.error);
  assert.equal(readUnsigned.hashOk, true);
  assert.equal(readUnsigned.signatureStatus, 'unsigned');
  assert.equal(readUnsigned.summary.pages, bundleDeck.pages.length);
  const reorderedDeck = Object.fromEntries(Object.keys(bundleDeck).reverse().map((key) => [key, bundleDeck[key]]));
  assert.equal(createDeckBundle(reorderedDeck).integrity.hash, unsignedBundle.integrity.hash, 'Hash muss kanonisch sein');
  const tamperedBundle = { ...unsignedBundle, deck: { ...bundleDeck, title: 'Manipuliert' } };
  const readTampered = readDeckBundle(tamperedBundle);
  assert.equal(readTampered.ok, false);
  assert.equal(readTampered.tampered, true);
  assert.match(readTampered.error, /Prüfsumme/);
  const legacyBundle = importDeckPayload(JSON.stringify(unsignedBundle));
  assert.equal(legacyBundle.ok, true, 'Bestehender Deck-Import bleibt kompatibel');

  const bundleKeyPath = path.join(__dirname, '..', 'build', 'update-private-key.pem');
  if (fs.existsSync(bundleKeyPath)) {
    const pem = fs.readFileSync(bundleKeyPath, 'utf8');
    const signedBundle = createDeckBundle(bundleDeck, { privateKey: pem, appVersion: '3.31.0' });
    assert.equal(signedBundle.signed, true);
    assert.equal(signedBundle.signature.algorithm, 'ed25519');
    const readSigned = readDeckBundle(JSON.stringify(signedBundle));
    assert.equal(readSigned.ok, true, readSigned.error);
    assert.equal(readSigned.signatureStatus, 'valid');
    const forgedBundle = {
      ...signedBundle,
      signature: { algorithm: 'ed25519', value: `${signedBundle.signature.value.slice(0, -4)}AAAA` }
    };
    const readForged = readDeckBundle(forgedBundle);
    assert.equal(readForged.ok, false);
    assert.equal(readForged.signatureStatus, 'invalid');
    passed.push('Deck-Bundle: SHA-256 + Ed25519 (gültig/ungültig, Tamper-Schutz)');
  } else {
    passed.push('Deck-Bundle: SHA-256 und unsigned-Flag (kein Signaturschlüssel vorhanden)');
  }

  // --- Welle 2A: Portable-Guards ---
  const portableDir = path.resolve('C:\\Apps\\VitaDeck');
  assert.equal(isPathInside(path.join(portableDir, 'Vita Deck.exe'), portableDir), true);
  assert.equal(isPathInside(path.join(portableDir, '..', 'fremd.exe'), portableDir), false);
  assert.equal(isPathInside(`${portableDir}2\\Vita Deck.exe`, portableDir), false);
  assert.equal(isPathInside(portableDir, portableDir), false);
  assert.equal(isPathInside('', portableDir), false);
  assert.equal(isPathInside(path.join(portableDir, 'Vita Deck.exe.old'), portableDir), true);
  const sampleBuffer = Buffer.from('Vita Deck Portable', 'utf8');
  const sha512Base64 = crypto.createHash('sha512').update(sampleBuffer).digest('base64');
  assert.equal(verifySha512(sampleBuffer, sha512Base64), true);
  assert.equal(verifySha512(sampleBuffer, crypto.createHash('sha512').update(sampleBuffer).digest('hex')), true);
  assert.equal(verifySha512(Buffer.from('anderes Paket'), sha512Base64), false);
  assert.equal(verifySha512(sampleBuffer, ''), false);
  assert.equal(verifySha512(sampleBuffer, 'AAAA'), false);
  passed.push('Portable-Guards: Pfadgrenzen und SHA-512-Prüfung');

  // P2: CSV-Injection im Audit-Export neutralisieren.
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@SUM'), "'@SUM");
  assert.equal(csvCell('\tTab'), "'\tTab");
  assert.equal(csvCell('\rX'), `"'\rX"`);
  assert.equal(csvCell('normal'), 'normal');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('=SUM(A1;A2)'), `"'=SUM(A1;A2)"`);
  passed.push('CSV-Injection: Formelzellen werden vor dem Quoting neutralisiert');

  // P2: Portable-Install prüft die Datei vor dem Einspielen erneut.
  const updateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-update-'));
  const updateFile = path.join(updateDir, 'Vita Deck Setup.exe');
  fs.writeFileSync(updateFile, Buffer.from('setup-v1'));
  const goodUpdateSha = crypto.createHash('sha512').update(Buffer.from('setup-v1')).digest('base64');
  assert.equal(verifyUpdateFile(updateFile, goodUpdateSha).ok, true);
  assert.equal(verifyUpdateFile(updateFile, '').ok, false, 'Fehlende SHA-512 muss ablehnen');
  fs.writeFileSync(updateFile, Buffer.from('manipuliert'));
  const tamperedUpdate = verifyUpdateFile(updateFile, goodUpdateSha);
  assert.equal(tamperedUpdate.ok, false);
  assert.match(tamperedUpdate.error, /SHA-512/);
  assert.equal(fs.existsSync(updateFile), true, 'Manipulierte Update-Datei muss liegen bleiben');
  fs.rmSync(updateDir, { recursive: true, force: true });
  passed.push('Portable-Install: SHA-512 wird vor dem Einspielen erneut geprüft');

  bridge.collectItemIcons({ items: [{ hash: 987654, icon: '/common/destiny2_content/icons/test-icon.png' }] });
  const iconResponse = await fetch(`${base}/api/icon?hash=987654&pin=${PIN}`, { headers: { 'X-Vita-Deck': '1' } });
  assert.equal(iconResponse.status, 200);
  const iconBuffer = Buffer.from(await iconResponse.arrayBuffer());
  assert.equal(iconBuffer.slice(0, 4).toString('hex'), '89504e47');
  assert.equal(iconCalls[0], '/common/destiny2_content/icons/test-icon.png');
  passed.push('Bungie-Icon über Hash');

  const customIconFile = path.join(os.tmpdir(), `vd-custom-icon-${Date.now()}.png`);
  fs.writeFileSync(customIconFile, iconPng);
  assert.equal(bridge.registerItemIcon('900000123', customIconFile), true);
  const customIconResponse = await fetch(`${base}/api/icon?hash=900000123&pin=${PIN}`, { headers: { 'X-Vita-Deck': '1' } });
  assert.equal(customIconResponse.status, 200);
  const customIconBuffer = Buffer.from(await customIconResponse.arrayBuffer());
  assert.equal(customIconBuffer.length, iconPng.length);
  fs.rmSync(customIconFile, { force: true });
  passed.push('Eigenes Tasten-Icon über Hash');

  const hmacMock = createMockServer({ port: 7394, requireHmac: true });
  await hmacMock.start();
  const previousD2 = { ...config.d2 };
  config.d2 = { ...config.d2, baseUrl: 'http://127.0.0.1:7394', hmac: true };
  bridge.d2CircuitOpenUntil = 0;
  bridge.d2ConsecutiveFailures = 0;
  const hmacData = await bridge.d2Fetch('/summary', { timeout: 4000 });
  assert.ok(hmacData && typeof hmacData === 'object');
  const unsigned = await fetch('http://127.0.0.1:7394/summary', { headers: { 'X-D2-Token': config.d2.token } });
  assert.equal(unsigned.status, 401);
  config.d2 = previousD2;
  await hmacMock.stop();
  passed.push('HMAC-Signatur für die Tool-API');

  // --- Welle 1A: Webhook-Zuverlässigkeit (Erfolg, Retry, Dead-Letter, Signatur) ---
  const hookRequests = [];
  let hookFailuresRemaining = 0;
  const hookServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      hookRequests.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      if (hookFailuresRemaining > 0) {
        hookFailuresRemaining -= 1;
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end('{"ok":false}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => hookServer.listen(7398, '127.0.0.1', resolve));
  const hookUrl = 'http://127.0.0.1:7398/hook';
  const previousAllowPrivate = config.ui.webhookAllowPrivate;
  config.ui.webhookAllowPrivate = false;
  assert.equal(bridge.queueWebhook(hookUrl, { type: 'postmaster', ruleId: 'hook_blocked' }, {}), null, 'Loopback ohne Opt-in blockieren');
  assert.equal(bridge.queueWebhook('http://169.254.169.254/latest/meta-data', { type: 'postmaster', ruleId: 'hook_meta' }, {}), null, 'Metadaten-Adresse blockieren');
  assert.equal(bridge.queueWebhook('http://[::1]:7398/hook', { type: 'postmaster', ruleId: 'hook_v6' }, {}), null, 'IPv6-Loopback blockieren');
  config.ui.webhookAllowPrivate = true;
  const previousBackoff = bridge.webhookBackoffMs;
  const previousHookTimeout = bridge.webhookTimeoutMs;
  assert.deepEqual(previousBackoff, [1000, 5000, 15000], 'Standard-Backoff muss 1s/5s/15s sein');
  assert.equal(previousHookTimeout, 5000, 'Standard-Timeout muss 5s sein');
  assert.equal(bridge.webhookMaxAttempts, 3);
  bridge.webhookBackoffMs = [40, 60, 80];
  bridge.webhookTimeoutMs = 1000;

  const firstHookId = bridge.queueWebhook(hookUrl, { type: 'postmaster', ruleId: 'hook_ok', value: 3 }, {});
  assert.equal(typeof firstHookId, 'string');
  assert.equal(await waitFor(() => hookRequests.length >= 1), true, 'Webhook wurde nicht zugestellt');
  assert.equal(await waitFor(() => bridge.webhookQueue.length === 0), true, 'Erfolgreicher Webhook bleibt in der Queue');
  assert.equal(hookRequests[0].body.includes('"ruleId":"hook_ok"'), true);

  hookFailuresRemaining = 1;
  const retryStart = hookRequests.length;
  bridge.queueWebhook(hookUrl, { type: 'postmaster', ruleId: 'hook_retry' }, {});
  assert.equal(await waitFor(() => hookRequests.length >= retryStart + 1), true, 'Erster Webhook-Versuch fehlt');
  const pendingHook = bridge.webhookQueue.find((entry) => entry.payload.ruleId === 'hook_retry');
  assert.ok(pendingHook, 'Webhook muss nach Fehler in der Queue bleiben');
  assert.equal(pendingHook.attempts, 1);
  const retryDelay = pendingHook.nextAt - pendingHook.lastAttemptAt;
  assert.ok(retryDelay >= 30 && retryDelay <= 150, `Backoff unerwartet: ${retryDelay} ms`);
  assert.equal(await waitFor(() => hookRequests.length >= retryStart + 2), true, 'Retry wurde nicht zugestellt');
  assert.equal(await waitFor(() => !bridge.webhookQueue.some((entry) => entry.payload.ruleId === 'hook_retry')), true);

  hookFailuresRemaining = 99;
  const deadStart = hookRequests.length;
  bridge.queueWebhook(hookUrl, { type: 'postmaster', ruleId: 'hook_dead' }, {});
  assert.equal(await waitFor(() => bridge.webhookDead.some((entry) => entry.payload.ruleId === 'hook_dead'), 6000), true, 'Dead-Letter fehlt');
  const deadHook = bridge.webhookDead.find((entry) => entry.payload.ruleId === 'hook_dead');
  assert.equal(deadHook.attempts, 3);
  assert.equal(hookRequests.length - deadStart, 3);
  const deadStatus = bridge.status();
  assert.equal(deadStatus.webhookDead >= 1, true);
  assert.equal(deadStatus.webhookQueue, bridge.webhookQueue.length);
  assert.equal(deadStatus.webhookDeadItems.some((entry) => entry.ruleId === 'hook_dead'), true);
  assert.equal(JSON.stringify(deadStatus.webhookDeadItems).includes('127.0.0.1:7398'), false, 'Dead-Letter darf die URL nicht zeigen');
  const deadMetrics = await request(`${base}/api/metrics?pin=${PIN}`);
  assert.equal(JSON.stringify(deadMetrics.json).includes('127.0.0.1:7398'), false, 'Metrics dürfen die Webhook-URL nicht zeigen');
  assert.equal(deadMetrics.json.webhookDead >= 1, true);
  assert.ok(Array.isArray(deadMetrics.json.webhookDeadItems));
  hookFailuresRemaining = 0;
  assert.equal(bridge.retryWebhook(deadHook.id).ok, true);
  assert.equal(await waitFor(() => bridge.webhookDead.length === 0), true);
  assert.equal(await waitFor(() => hookRequests.length - deadStart >= 4), true, 'Retry aus Dead-Letter fehlt');
  assert.equal(bridge.retryWebhook('wh_gibts_nicht').ok, false);
  const retryAllEmpty = bridge.retryAllWebhooks();
  assert.equal(retryAllEmpty.ok, true);
  assert.equal(retryAllEmpty.retried, 0);

  hookFailuresRemaining = 99;
  bridge.queueWebhook(hookUrl, { type: 'postmaster', ruleId: 'hook_clear' }, {});
  assert.equal(await waitFor(() => bridge.webhookDead.length >= 1, 6000), true, 'Dead-Letter für clearDead fehlt');
  hookFailuresRemaining = 0;
  const clearedHooks = bridge.clearWebhookDead();
  assert.equal(clearedHooks.ok, true);
  assert.equal(clearedHooks.removed >= 1, true);
  assert.equal(bridge.webhookDead.length, 0);

  // Redirect-Ziel wird erneut geprüft; Metadaten bleiben gesperrt.
  const redirectServer = http.createServer((req, res) => {
    res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' });
    res.end();
  });
  await new Promise((resolve) => redirectServer.listen(7397, '127.0.0.1', resolve));
  bridge.queueWebhook('http://127.0.0.1:7397/redirect', { type: 'postmaster', ruleId: 'hook_redirect' }, {});
  assert.equal(await waitFor(() => bridge.webhookDead.some((entry) => entry.payload.ruleId === 'hook_redirect'), 4000), true, 'Redirect-Dead-Letter fehlt');
  const redirectDead = bridge.webhookDead.find((entry) => entry.payload.ruleId === 'hook_redirect');
  assert.match(redirectDead.lastError, /Redirect blockiert|gesperrt/i);
  assert.equal(redirectDead.url.includes('169.254'), false, 'Dead-Letter behält die ursprüngliche URL');
  await new Promise((resolve) => redirectServer.close(resolve));
  bridge.clearWebhookDead();

  // DNS-Rebinding: Der Resolver liefert beim ersten Aufruf Loopback, danach
  // eine andere private Adresse. Die Zustellung darf nur einmal auflösen und
  // die Verbindung an die gepinnte Adresse binden.
  let rebindLookups = 0;
  const rebindConfig = { ...config, ui: { ...config.ui, webhookAllowPrivate: true } };
  const rebindBridge = new DeckBridge({
    getConfig: () => rebindConfig,
    dnsLookup: async () => {
      rebindLookups += 1;
      return [{ address: rebindLookups === 1 ? '127.0.0.1' : '10.9.8.7', family: 4 }];
    },
    log: () => {}
  });
  rebindBridge.webhookBackoffMs = [40, 60, 80];
  rebindBridge.webhookTimeoutMs = 1000;
  const rebindStart = hookRequests.length;
  rebindBridge.queueWebhook('http://rebind.test:7398/hook', { type: 'postmaster', ruleId: 'hook_rebind' }, {});
  assert.equal(await waitFor(() => hookRequests.length > rebindStart), true, 'Rebinding-Webhook wurde nicht zugestellt');
  assert.equal(rebindLookups, 1, `deliverWebhook löste ${rebindLookups}x auf statt einmal`);
  assert.equal(hookRequests[hookRequests.length - 1].body.includes('"ruleId":"hook_rebind"'), true);
  assert.equal(hookRequests[hookRequests.length - 1].headers.host.split(':')[0], 'rebind.test', 'Host-Header muss der Name sein');
  rebindBridge.clearWebhookTimers();

  // Redirect auf ein privates Ziel wird erneut aufgelöst und blockiert.
  const redirectPrivateConfig = { ...config, ui: { ...config.ui, webhookAllowPrivate: true } };
  let redirectPrivateLookups = 0;
  const redirectPrivateServer = http.createServer((req, res) => {
    redirectPrivateConfig.ui.webhookAllowPrivate = false;
    res.writeHead(302, { Location: 'http://private-target.test/hook' });
    res.end();
  });
  await new Promise((resolve) => redirectPrivateServer.listen(7399, '127.0.0.1', resolve));
  const redirectPrivateBridge = new DeckBridge({
    getConfig: () => redirectPrivateConfig,
    dnsLookup: async (host) => {
      redirectPrivateLookups += 1;
      return [host === 'source.test'
        ? { address: '127.0.0.1', family: 4 }
        : { address: '10.1.2.3', family: 4 }];
    },
    log: () => {}
  });
  redirectPrivateBridge.webhookBackoffMs = [40, 60, 80];
  redirectPrivateBridge.webhookTimeoutMs = 1000;
  redirectPrivateBridge.queueWebhook('http://source.test:7399/start', { type: 'postmaster', ruleId: 'hook_redirect_private' }, {});
  assert.equal(
    await waitFor(() => redirectPrivateBridge.webhookDead.some((entry) => entry.payload.ruleId === 'hook_redirect_private'), 4000),
    true,
    'Redirect auf privates Ziel muss blockiert werden'
  );
  const redirectPrivateDead = redirectPrivateBridge.webhookDead.find((entry) => entry.payload.ruleId === 'hook_redirect_private');
  assert.match(redirectPrivateDead.lastError, /Redirect blockiert/);
  assert.equal(redirectPrivateLookups, 2, 'erster Hop und Redirect-Ziel je ein Lookup');
  redirectPrivateBridge.clearWebhookTimers();
  await new Promise((resolve) => redirectPrivateServer.close(resolve));
  redirectPrivateBridge.clearWebhookDead();

  // P3-7: Persistenz ohne URL/Secret; Resume liest das Ziel aus der Regel.
  const persisted = [];
  config.ui.webhookQueuePersist = true;
  const persistBridgeConfig = { ...config, ui: { ...config.ui, webhookQueuePersist: true } };
  const persistBridge = new DeckBridge({
    getConfig: () => persistBridgeConfig,
    onWebhookQueueChange: (queue) => persisted.splice(0, persisted.length, ...queue),
    log: () => {}
  });
  persistBridge.webhookBackoffMs = [40, 60, 80];
  persistBridge.webhookTimeoutMs = 1000;
  const persistedId = persistBridge.queueWebhook('http://127.0.0.1:7398/hook', { type: 'postmaster', ruleId: 'hook_persist' }, { secret: 'secret-xyz' });
  assert.equal(typeof persistedId, 'string');
  assert.equal(persisted.length, 1);
  assert.equal(JSON.stringify(persisted).includes('secret-xyz'), false, 'Persistenz darf Secret nicht enthalten');
  assert.equal(JSON.stringify(persisted).includes('127.0.0.1:7398'), false, 'Persistenz darf URL nicht enthalten');
  persistBridge.clearWebhookTimers();
  const resumeConfig = {
    ...config,
    ui: { ...config.ui, webhookQueuePersist: true, webhookQueue: persisted },
    notifications: [{
      id: 'hook_persist',
      enabled: true,
      metric: 'postmaster',
      operator: 'gte',
      value: 1,
      actions: [{ type: 'webhook', value: hookUrl }],
      webhookSecret: 'secret-xyz'
    }]
  };
  const resumeBridge = new DeckBridge({ getConfig: () => resumeConfig, log: () => {} });
  assert.equal(resumeBridge.webhookQueue.length, 1);
  assert.equal(resumeBridge.webhookQueue[0].url, hookUrl);
  assert.equal(resumeBridge.webhookQueue[0].secret, 'secret-xyz');
  resumeBridge.clearWebhookTimers();
  config.ui.webhookQueuePersist = false;

  const previousHookRules = config.notifications;
  config.notifications = [{
    id: 'hook_sig',
    enabled: true,
    metric: 'postmaster',
    operator: 'gte',
    value: 1,
    cooldownMinutes: 0,
    title: 'Hook',
    body: '{value}/{title}/{type}',
    actions: [{ type: 'webhook', value: hookUrl }],
    webhookSecret: 'topsecret'
  }];
  bridge.noticeState = null;
  bridge.ruleState = new Map();
  const signatureStart = hookRequests.length;
  bridge.maybeNotify({ postmaster: 2 });
  bridge.maybeNotify({ postmaster: 0 });
  bridge.maybeNotify({ postmaster: 3 });
  assert.equal(await waitFor(() => hookRequests.length > signatureStart), true, 'Regel-Webhook fehlt');
  const signedHook = hookRequests[hookRequests.length - 1];
  const expectedSignature = crypto.createHmac('sha256', 'topsecret').update(signedHook.body).digest('hex');
  assert.equal(signedHook.headers['x-vita-signature'], `sha256=${expectedSignature}`);
  const signedPayload = JSON.parse(signedHook.body);
  assert.equal(String(signedHook.headers['x-vita-timestamp']), String(signedPayload.timestamp));
  assert.ok(Number(signedPayload.timestamp) > 0);
  assert.equal(signedPayload.type, 'postmaster');
  assert.equal(signedPayload.value, 3);
  assert.equal(signedPayload.body, '3/Hook/postmaster');
  assert.equal(signedPayload.variables.value, '3');
  assert.equal(signedPayload.variables.title, 'Hook');
  assert.equal(signedPayload.variables.type, 'postmaster');
  assert.equal(Number.isFinite(Date.parse(signedPayload.variables.at)), true);
  config.notifications = previousHookRules;
  bridge.noticeState = null;
  bridge.ruleState = new Map();
  bridge.webhookBackoffMs = previousBackoff;
  bridge.webhookTimeoutMs = previousHookTimeout;
  config.ui.webhookAllowPrivate = previousAllowPrivate;
  await new Promise((resolve) => hookServer.close(resolve));
  passed.push('Webhooks: SSRF-Schutz mit DNS-Pinning, Redirect-Prüfung, Persistenz, Erfolg, Retry, Dead-Letter, Signatur+Timestamp und IPC-Retry');

  // --- Welle 3A: OBS-WebSocket v5 (echtes Protokoll gegen lokalen Stub) ---
  const expectedObsAuth = crypto.createHash('sha256').update(
    crypto.createHash('sha256').update('geheim' + 'salz').digest('base64') + 'challenge'
  ).digest('base64');
  assert.equal(obsAuthString('geheim', 'salz', 'challenge'), expectedObsAuth);
  assert.equal(normalizeActivityKey('dungeon'), 'other');
  assert.equal(normalizeActivityKey('raid'), 'raid');
  assert.equal(normalizeActivityKey(''), '');
  assert.deepEqual(normalizeSceneMap({ nightfall: 'NF' }), { nightfall: 'NF', pvp: '', raid: '', other: '' });
  const obsStub = startObsStub({ port: 7396, password: 'geheim', scene: 'Nightfall Live' });
  await obsStub.start();
  const obsClient = new ObsClient({
    enabled: true,
    url: 'ws://127.0.0.1:7396',
    password: 'geheim',
    sceneMap: { nightfall: 'Nightfall Live', pvp: 'PvP Live', raid: 'Raid Live', other: 'Sonstiges' },
    log: () => {}
  });
  obsClient.autoReconnect = false;
  obsClient.connect();
  assert.equal(await waitFor(() => obsClient.status().identified), true, 'OBS-Identify fehlt');
  assert.ok(obsStub.state.identify, 'Kein Identify empfangen');
  assert.equal(obsStub.state.identify.rpcVersion, 1);
  assert.ok(String(obsStub.state.identify.authentication || '').length > 20, 'OBS-Auth fehlt');
  const appliedScene = await obsClient.applyActivity('nightfall');
  assert.equal(appliedScene.ok, true, JSON.stringify(appliedScene));
  const repeatedScene = await obsClient.applyActivity('nightfall');
  assert.equal(repeatedScene.skipped, true, 'Gleiche Aktivität darf nicht erneut senden');
  const setSceneRequests = obsStub.state.requests.filter((entry) => entry.requestType === 'SetCurrentProgramScene');
  assert.equal(setSceneRequests.length, 1, 'Doppelter Szenenwechsel');
  assert.equal(obsStub.state.currentScene, 'Nightfall Live');
  const checkedScene = await obsClient.testScene('Nightfall Live');
  assert.equal(checkedScene.ok, true, JSON.stringify(checkedScene));
  assert.equal(checkedScene.applied, false);
  const missingScene = await obsClient.testScene('Gibt es nicht');
  assert.equal(missingScene.ok, false);
  const obsStatusText = JSON.stringify(obsClient.status());
  assert.equal(obsStatusText.includes('geheim'), false, 'OBS-Status darf kein Passwort enthalten');
  assert.equal(obsClient.status().passwordSet, true);
  obsClient.stop();
  await obsStub.stop();
  const reconnectClient = new ObsClient({
    enabled: true,
    url: 'ws://127.0.0.1:1',
    autoReconnect: true,
    connectTimeoutMs: 50,
    log: () => {}
  });
  reconnectClient.fail('Handshake-Timeout');
  assert.ok(reconnectClient.reconnectAttempts >= 1, 'Timeout muss einen Reconnect planen');
  assert.ok(reconnectClient.status().reconnectDueAt > 0);
  reconnectClient.stop();
  passed.push('OBS-WebSocket v5: Hello, Auth, Identify, Szenenwechsel und Reconnect nach Timeout');

  bridge.stop();
  await mock.stop();

  console.log('\nVita Deck – Brückentest\n');
  for (const line of passed) console.log(`  ✓ ${line}`);
  console.log(`\n${passed.length} Tests bestanden.\n`);
}

main().catch((error) => {
  console.error('\n✗ Test fehlgeschlagen:', error.message);
  if (error.stack) console.error(error.stack.split('\n').slice(0, 5).join('\n'));
  process.exit(1);
});
