'use strict';

/* HTTP-Fuzzing: die Brücke muss auch mit fehlerhaften Anfragen stabil bleiben. */

const { createMockServer } = require('./mock-d2');
const { DeckBridge } = require('../electron/bridge');
const { defaultConfig } = require('../electron/defaults');

const MOCK_PORT = 7401;
const BRIDGE_PORT = 7402;
const PIN = '424242';

async function main() {
  const mock = createMockServer({ port: MOCK_PORT });
  await mock.start();
  const config = defaultConfig();
  config.server.port = BRIDGE_PORT;
  config.server.pin = PIN;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  config.d2.token = mock.token;
  const bridge = new DeckBridge({ getConfig: () => config, log: () => {} });
  bridge.start();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const base = `http://127.0.0.1:${BRIDGE_PORT}`;
  const headers = { 'X-Vita-Deck': '1' };
  const cases = [
    ['POST', '/api/action/row?pin=' + PIN, '{"op":'],
    ['POST', '/api/action/row?pin=' + PIN, '{"op":"checklist-toggle","target":""}'],
    ['GET', '/api/status?pin=' + PIN + '&page=999999', null],
    ['GET', '/api/status?pin=' + PIN + '&page=-4&mode=' + 'x'.repeat(100), null],
    ['GET', '/api/does-not-exist?pin=' + PIN, null],
    ['POST', '/api/session', 'null'],
    ['POST', '/api/remote?pin=' + PIN, '{"buttons":"abc"}'],
    ['DELETE', '/api/status?pin=' + PIN, null]
  ];
  let failures = 0;
  for (const [method, path, body] of cases) {
    try {
      const response = await fetch(base + path, {
        method,
        headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body == null ? undefined : body
      });
      if (response.status >= 500) { failures += 1; console.error('  HTTP', response.status, method, path.slice(0, 60)); }
      await response.text();
    } catch (error) {
      failures += 1;
    }
  }
  const huge = 'x'.repeat(200 * 1024);
  try {
    const response = await fetch(`${base}/api/action/row?pin=${PIN}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'checklist-add', target: huge })
    });
    if (response.status >= 500) failures += 1;
    await response.text();
  } catch (error) { /* Verbindung darf bei Übergröße abgebrochen werden. */ }

  const ping = await fetch(`${base}/api/ping`, { headers });
  const alive = ping.ok && (await ping.json()).ok === true;
  await bridge.stop();
  await mock.stop();
  if (!alive) failures += 1;
  console.log(`HTTP-Fuzzing: ${cases.length + 1} Fälle, ${failures} unerwartete Fehler, Brücke ${alive ? 'stabil' : 'ausgefallen'}.`);
  if (failures) process.exit(1);
}

main().catch((error) => {
  console.error('HTTP-Fuzzing fehlgeschlagen:', error.message);
  process.exit(1);
});
