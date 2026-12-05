'use strict';

const assert = require('node:assert');
const { encryptConfig, decryptConfig, isEncryptedConfig } = require('../electron/secure-config');
const { defaultConfig } = require('../electron/defaults');

const config = defaultConfig();
config.server.pin = '123456';
config.d2.token = 'abcdef0123456789';
assert.throws(() => encryptConfig(config, 'kurz'));
const envelope = encryptConfig(config, 'geheim123', { includeSecrets: true });
assert.equal(isEncryptedConfig(envelope), true);
assert.equal(JSON.stringify(envelope).includes('123456'), false);
const clear = decryptConfig(envelope, 'geheim123');
assert.equal(clear.server.pin, '123456');
assert.equal(clear.d2.token, 'abcdef0123456789');
assert.throws(() => decryptConfig(envelope, 'falsch'));
const redacted = decryptConfig(encryptConfig(config, 'geheim123', { includeSecrets: false }), 'geheim123');
assert.equal(redacted.server.pin, '***');
assert.equal(redacted.d2.token, '***');
console.log('Secure-Config: AES-GCM, Passwort, Redaction OK');
