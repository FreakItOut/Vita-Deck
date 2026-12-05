'use strict';

/* Protokoll-Kompatibilität: ältere Statusformen dürfen nicht brechen. */

const assert = require('node:assert');
const { DeckBridge } = require('../electron/bridge');
const { defaultConfig } = require('../electron/defaults');
const { PROTOCOL_VERSION } = require('../electron/defaults');

const config = defaultConfig();
const bridge = new DeckBridge({ getConfig: () => config, log: () => {} });

const legacy = {
  ok: true,
  online: true,
  views: [{ key: 'summary', title: 'Übersicht', rows: [{ label: 'Spieler', value: 'Test' }] }],
  cards: { postmaster: 2, vault: 100, xurActive: false, weeklyResetAt: 0 }
};
const compact = bridge.compactStatus(legacy);
assert.ok(Array.isArray(compact.v) && compact.v[0].k === 'summary');
assert.equal(compact.c.postmaster, 2);
assert.equal(compact.e.length, 0);

const footer = bridge.buildFooter({ postmaster: 0, vault: 0, xurActive: false, weeklyResetAt: 0 });
assert.equal(footer.length, 4);
assert.match(footer[2].value, /^(in|noch) /);
assert.equal(PROTOCOL_VERSION, 3);

const modern = bridge.compactStatus({ ...legacy, features: ['remote'], characters: [{ classType: 0, light: 2000 }] });
assert.deepEqual(modern.e, ['remote']);

console.log('Protokoll-Kompatibilität OK: Legacy-Status, Footer, Kompaktform.');
