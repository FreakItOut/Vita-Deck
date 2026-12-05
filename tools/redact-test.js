'use strict';

const assert = require('node:assert');
const { redactText, redactConfig, collectSecrets } = require('../electron/redact');

const config = {
  server: {
    pin: '123456',
    devices: [{ id: 'dev1', token: 'a'.repeat(64), consoleId: 'b'.repeat(32) }]
  },
  d2: { token: '0123456789abcdef0123456789abcdef' }
};

const samples = [
  'URL ?pin=123456&x=1',
  'Kopf X-VitaDeck-Pin: 123456',
  '{"pin":"123456"}',
  'pin=123456',
  'device_token=' + 'a'.repeat(64),
  '{"deviceToken":"' + 'a'.repeat(64) + '"}',
  '?token=0123456789abcdef0123456789abcdef',
  '{"token":"0123456789abcdef0123456789abcdef"}'
];
for (const sample of samples) {
  const text = redactText(sample, config);
  assert.equal(/123456/.test(text), false, sample);
  assert.equal(/0123456789abcdef0123456789abcdef/.test(text), false, sample);
  assert.equal(/a{64}/.test(text), false, sample);
  assert.match(text, /\*\*\*/);
}
assert.deepEqual(collectSecrets(config).sort(), [
  '0123456789abcdef0123456789abcdef',
  '123456',
  'a'.repeat(64)
].sort());
const redacted = redactConfig(config);
assert.equal(redacted.server.pin, '***');
assert.equal(redacted.d2.token, '***');
assert.equal(redacted.server.devices[0].token, undefined);
assert.equal(redacted.server.devices[0].consoleBound, false);
console.log('Redaction: 9 Muster + Konfiguration OK');
