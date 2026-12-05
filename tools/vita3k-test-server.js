'use strict';

/*
 * Lokaler Testserver für Vita3K:
 *   node tools/vita3k-test-server.js [--port 7376] [--pin 424242]
 *
 * Startet einen Mock des Destiny 2 Tools und die Vita-Deck-Brücke mit
 * einem Loadout-Deck. So lässt sich die VPK ohne echte Vita testen.
 */

const { DeckBridge } = require('../electron/bridge');
const { defaultConfig, loadoutDeck } = require('../electron/defaults');
const { createMockServer } = require('./mock-d2');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const BRIDGE_PORT = Number(argValue('--port', '7376')) || 7376;
const PIN = String(argValue('--pin', '424242'));
const MOCK_PORT = Number(argValue('--mock-port', '7397')) || 7397;
const READ_ONLY = args.includes('--readonly');
const NO_GRID = args.includes('--no-grid');

const LOADOUTS = [
  { id: 'lo_solar_titan', name: 'Solar Titan - Raid', classType: 0, items: 10 },
  { id: 'lo_void_hunter', name: 'Void Hunter - GM', classType: 1, items: 10 },
  { id: 'lo_arc_warlock', name: 'Arc Warlock - Solo', classType: 2, items: 10 }
];

async function main() {
  const mock = createMockServer({ port: MOCK_PORT, readOnly: READ_ONLY });
  await mock.start();
  const logsDir = path.join(__dirname, '..', 'build', 'hardware', 'vita-logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const debug = { devices: [], logs: [], remote: null, pairApproved: 0, pairDenied: 0 };

  const config = defaultConfig();
  /* Genug Retention fuer den Hardware-Test: sonst prunt der naechste
   * Screenshot die aelteste (und damit eine markierte) Datei weg, bevor
   * "Markierte Screenshots loeschen" sie entfernen kann. */
  config.deck.screenshotRetention = 100;
  config.server.port = BRIDGE_PORT;
  config.server.pin = PIN;
  config.server.oneTimePairing = false;
  config.server.discovery = false;
  config.server.requireDevice = false;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  config.d2.token = mock.token;
  config.deck = loadoutDeck(LOADOUTS);
  config.deck.title = 'Vita Deck - Vita3K Test';
  const widePage = {
    id: 'page_wide',
    name: '2x2 Test',
    buttons: [
      { id: 'b_wide_test', label: '2x2 Kachel', sub: 'Grosse Kachel', icon: 'grid', color: '#e11b22', op: 'stat', target: 'summary', confirm: false, wide: true, span: 2, rows: 2, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_vendor', label: 'Haendler', sub: 'Wunschrollen', icon: 'vendor', color: '#c9ced8', op: 'vendors', target: 'wishlist', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_week', label: 'Woche', sub: 'Filter Pflicht', icon: 'week', color: '#5fe0a0', op: 'week', target: 'must', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_overlay', label: 'Overlay', sub: 'Anzeigen', icon: 'overlay', color: '#aab3c2', op: 'overlay', target: 'show', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_item', label: 'Ammit AR2', sub: 'Perks · Werte · Wishlist', icon: 'star', color: '#c9ced8', op: 'item', target: '201', confirm: false, wide: false, span: 1, rows: 1, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_none2', label: '', sub: '', icon: 'bolt', color: '#8d9ab2', op: 'none', target: '', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_none3', label: '', sub: '', icon: 'bolt', color: '#8d9ab2', op: 'none', target: '', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' },
      { id: 'b_wide_none4', label: '', sub: '', icon: 'bolt', color: '#8d9ab2', op: 'none', target: '', confirm: false, wide: false, badgeMode: 'auto', badgeText: '' }
    ]
  };
  const loadoutsPage = config.deck.pages.pop();
  const layoutPage = (id, name, cols, rows) => ({
    id,
    name,
    cols,
    rows,
    buttons: Array.from({ length: cols * rows }, (_, index) => ({
      id: `b_${id}_${index + 1}`,
      label: `Feld ${index + 1}`,
      sub: `${cols}×${rows}`,
      icon: ['bolt', 'grid', 'postmaster', 'vault', 'xur', 'calendar', 'pulse', 'vendor'][index % 8],
      color: ['#e11b22', '#c9ced8', '#aab3c2', '#5fe0a0'][index % 4],
      op: 'none',
      target: '',
      confirm: false,
      wide: false,
      span: 1,
      rows: 1,
      badgeMode: 'auto',
      badgeText: ''
    }))
  });
  config.deck.pages[4] = layoutPage('page_grid43', 'Raster 4x3', 4, 3);
  config.deck.pages[5] = layoutPage('page_grid52', 'Raster 5x2', 5, 2);
  if (config.deck.pages[1] && config.deck.pages[1].buttons[6]) {
    config.deck.pages[1].buttons[6].target = 'Feld';
  }
  if (NO_GRID) {
    const defaults = defaultConfig().deck.pages;
    config.deck.pages[4] = defaults[4];
    config.deck.pages[5] = defaults[5];
  }
  config.deck.pages.push(widePage, loadoutsPage);

  const bridge = new DeckBridge({
    getConfig: () => config,
    onPair: (device) => {
      config.server.devices = [...(config.server.devices || []), device];
      debug.devices.push(device);
      return device;
    },
    onPairApprove: () => {
      debug.pairApproved += 1;
      return true;
    },
    onVitaLog: (payload) => {
      const file = path.join(logsDir, `${Date.now()}-${payload.name.replace(/[^a-z0-9._-]/gi, '-')}`);
      fs.writeFileSync(file, payload.body);
      debug.logs.push({ name: payload.name, bytes: payload.body.length, file });
      return file;
    },
    onDeviceSeen: () => {},
    onDeckChange: (deck) => { config.deck = deck; },
    log: (type, message) => console.log(`[bridge:${type}] ${message}`)
  });
  bridge.start();

  const debugServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const send = (status, body) => {
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': payload.length });
      res.end(payload);
    };
    const testDeviceId = () => {
      try {
        const devices = bridge.deviceList();
        if (Array.isArray(devices) && devices.length > 0) {
          return devices[devices.length - 1].id;
        }
      } catch (error) { /* ohne Geraet bleibt der globale Slot */ }
      return undefined;
    };
    if (url.pathname === '/test/reset') {
      bridge.remoteRequest = null;
      bridge.remoteSequence = 0;
      /* Auch die Remote-Queues leeren: sonst wird eine Eingabe aus der
       * vorherigen Sitzung (z. B. SELECT+TRIANGLE = Galerie) nach dem
       * App-Neustart als erste Taste zugestellt und die neue Sitzung
       * landet in einem Overlay. Der Reset muss den kompletten
       * Eingabezustand der Vorsitzung verwerfen. */
      if (Array.isArray(bridge.remoteQueue)) bridge.remoteQueue.length = 0;
      if (bridge.remoteQueues && typeof bridge.remoteQueues.clear === 'function') bridge.remoteQueues.clear();
      if (bridge.remoteRequests && typeof bridge.remoteRequests.clear === 'function') bridge.remoteRequests.clear();
      bridge.screenshotRequest = 0;
      bridge.screenshotClearRequest = 0;
      bridge.logRequest = 0;
      bridge.vitaState = null;
      debug.remote = null;
      send(200, { ok: true });
      return;
    }
    if (url.pathname === '/test/state') {
      send(200, {
        ok: true,
        devices: debug.devices.map((device) => ({
          id: device.id,
          name: device.name,
          consoleId: device.consoleId || '',
          consoleBound: device.consoleBound === true
        })),
        logs: debug.logs,
        pairApproved: debug.pairApproved,
        pairDenied: debug.pairDenied,
        lastScreenshotAt: bridge.lastScreenshot ? bridge.lastScreenshot.at : 0,
        screenshotClear: bridge.screenshotClearRequest,
        remote: debug.remote,
        client: bridge.latestClient(),
        vitaState: bridge.vitaState || null
      });
      return;
    }
    if (url.pathname === '/test/config') {
      send(200, {
        ok: true,
        pages: (config.deck.pages || []).map((page, index) => ({
          index,
          id: page.id,
          name: page.name,
          cols: page.cols,
          rows: page.rows,
          buttons: (page.buttons || []).length
        }))
      });
      return;
    }
    if (url.pathname === '/test/deck' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; if (raw.length > 16384) req.destroy(); });
      req.on('end', () => {
        let payload = null;
        try { payload = JSON.parse(raw || '{}'); } catch (error) { payload = null; }
        const pageIndex = Math.round(Number(payload && payload.page));
        const buttonIndex = Math.round(Number(payload && payload.index));
        const page = payload ? config.deck.pages[pageIndex] : null;
        const previous = page && Array.isArray(page.buttons) ? page.buttons[buttonIndex] : null;
        if (!page || !previous || !payload.button || typeof payload.button !== 'object') {
          send(400, { ok: false, error: 'Seite, Index oder Button ungültig.' });
          return;
        }
        page.buttons[buttonIndex] = { ...previous, ...payload.button };
        send(200, { ok: true, previous });
      });
      return;
    }
    if (url.pathname === '/test/touch') {
      const x = Math.max(0, Math.min(959, Math.round(Number(url.searchParams.get('x')) || 0)));
      const y = Math.max(0, Math.min(543, Math.round(Number(url.searchParams.get('y')) || 0)));
      /* Auf die Geraete-Queue des zuletzt gepaarten Geraets routen: nur
       * takeRemoteForVita(deviceId) drain't FIFO (ein Remote pro Status-
       * Request). Der globale remoteRequest ist "latest only" und
       * verschluckt z. B. DOWN+SELECT im Abstand von 500 ms. */
      const result = bridge.remoteControl(0, { x, y }, testDeviceId());
      debug.remote = { key: 'touch', at: Date.now(), ok: result.ok };
      send(200, result);
      return;
    }
    if (url.pathname === '/test/remote') {
      const key = String(url.searchParams.get('key') || '');
      const keys = {
        select: 0x000001, start: 0x000008, up: 0x000010, right: 0x000020,
        down: 0x000040, left: 0x000080, l1: 0x000400, r1: 0x000800,
        triangle: 0x001000, circle: 0x002000, cross: 0x004000, square: 0x008000,
        palette: 0x000C00,
        gallery: 0x001001
      };
      const buttons = keys[key] || 0;
      /* Siehe /test/touch: Geraete-Queue statt globalem Latest-Slot. */
      const result = bridge.remoteControl(buttons, null, testDeviceId());
      debug.remote = { key, at: Date.now(), ok: result.ok };
      send(200, result);
      return;
    }
    if (url.pathname === '/test/clear') {
      const requestedAt = bridge.requestScreenshotClear();
      send(200, { ok: true, requestedAt });
      return;
    }
    if (url.pathname === '/test/shot') {
      const requestedAt = bridge.requestScreenshot();
      send(200, { ok: true, requestedAt });
      return;
    }
    if (url.pathname === '/test/stream') {
      const seconds = Number(url.searchParams.get('seconds') || 5);
      const result = bridge.startStream(seconds, 1);
      bridge.requestScreenshot();
      send(200, result);
      return;
    }
    send(404, { ok: false, error: 'Unbekannter Testpfad.' });
  });
  debugServer.listen(BRIDGE_PORT + 1000, '127.0.0.1');

  console.log('');
  console.log('Vita3K-Testserver läuft');
  console.log(`  Brücke:  127.0.0.1:${BRIDGE_PORT}`);
  console.log(`  PIN:     ${PIN}`);
  console.log(`  Mock-D2: http://127.0.0.1:${MOCK_PORT}`);
  console.log(`  Test-API: http://127.0.0.1:${BRIDGE_PORT + 1000}`);
  console.log(`  Deck:    ${config.deck.pages.length} Seiten`);
  console.log(`  Modus:   ${READ_ONLY ? 'NUR LESEN' : 'VOLLZUGRIFF'}`);
  console.log('');
  console.log('Vita-Einstellungen:');
  console.log(`  ip=127.0.0.1`);
  console.log(`  port=${BRIDGE_PORT}`);
  console.log(`  pin=${PIN}`);
  console.log('');
  console.log('Beenden mit Ctrl+C.');

  process.on('SIGINT', async () => {
    bridge.stop();
    debugServer.close();
    await mock.stop();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('Testserver fehlgeschlagen:', error.message);
  process.exit(1);
});
