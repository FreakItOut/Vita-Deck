'use strict';

/* Erzeugt echte Brücken-Antworten als Testvorlagen für den Host-Parser-Test. */

const fs = require('node:fs');
const path = require('node:path');

const { DeckBridge } = require('../electron/bridge');
const { defaultConfig } = require('../electron/defaults');
const { createMockServer } = require('./mock-d2');

const MOCK_PORT = 7393;
const BRIDGE_PORT = 7394;
const PIN = '424242';

async function main() {
  const mock = createMockServer({ port: MOCK_PORT });
  await mock.start();

  const config = defaultConfig();
  config.server.port = BRIDGE_PORT;
  config.server.pin = PIN;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  config.d2.token = mock.token;
  config.deck.lowPower = true;
  config.deck.pages[0].buttons[0].wide = true;
  config.deck.pages[0].buttons[0].color = '#f3c66a';
  config.deck.pages[0].buttons[1].span = 2;
  config.deck.pages[0].buttons[1].rows = 2;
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

  const bridge = new DeckBridge({ getConfig: () => config, log: () => {} });
  bridge.start();
  await new Promise((resolve) => setTimeout(resolve, 400));

  const base = `http://127.0.0.1:${BRIDGE_PORT}`;
  const headers = { 'X-Vita-Deck': '1' };
  const deckResponse = await fetch(`${base}/api/config?pin=${PIN}`, { headers });
  const statusResponse = await fetch(`${base}/api/status?pin=${PIN}`, { headers });
  if (!deckResponse.ok || !statusResponse.ok) {
    throw new Error(`Fixtures fehlgeschlagen: ${deckResponse.status}/${statusResponse.status}`);
  }

  const outDir = path.join(__dirname, '..', 'build', 'fixtures');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'config.json'), await deckResponse.text(), 'utf8');
  fs.writeFileSync(path.join(outDir, 'status.json'), await statusResponse.text(), 'utf8');

  bridge.stop();
  await mock.stop();

  console.log('Fixtures geschrieben:', outDir);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
