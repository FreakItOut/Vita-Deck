'use strict';

/* Netzwerk-Fault-Test: D2-Ausfall, Offline-Cache, Wiederanlauf. */

const assert = require('node:assert');
const { DeckBridge } = require('../electron/bridge');
const { defaultConfig } = require('../electron/defaults');
const { createMockServer } = require('./mock-d2');

const MOCK_PORT = 7393;
const BRIDGE_PORT = 7394;

async function main() {
  const config = defaultConfig();
  config.server.port = BRIDGE_PORT;
  config.server.pin = '424242';
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  const mock = createMockServer({ port: MOCK_PORT });
  await mock.start();
  config.d2.token = mock.token;
  const bridge = new DeckBridge({ getConfig: () => config, log: () => {} });
  bridge.start();
  await new Promise((resolve) => setTimeout(resolve, 300));

  const online = await bridge.buildStatus(true);
  assert.equal(online.online, true, online.error);
  assert.ok(online.views.length > 0);

  await mock.stop();
  const offline = await bridge.buildStatus(true);
  assert.equal(offline.online, false);
  assert.equal(offline.stale, true);
  assert.ok(offline.views.length > 0, 'Offline-Cache bleibt sichtbar');

  const restarted = createMockServer({ port: MOCK_PORT });
  await restarted.start();
  config.d2.token = restarted.token;
  bridge.d2CircuitOpenUntil = 0;
  bridge.d2ConsecutiveFailures = 0;
  const recovered = await bridge.buildStatus(true);
  assert.equal(recovered.online, true, recovered.error);

  bridge.stop();
  await restarted.stop();
  console.log('Fault-Test OK: online, Ausfall mit Cache, Wiederanlauf.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
