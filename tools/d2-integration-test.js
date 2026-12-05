'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { enableD2Api } = require('../electron/d2-integration');

const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-d2-'));
const dir = path.join(appData, "FreakItOut's Destiny 2 Tool");
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'config.json');
fs.writeFileSync(file, JSON.stringify({
  schemaVersion: 1,
  name: 'Testtool',
  integrations: { localApi: { enabled: false, port: 7331, token: '', tokenEnc: '' } }
}, null, 2));

try {
  const store = { patched: null, patch(value) { this.patched = value; } };
  const result = enableD2Api({ appData, store, log: () => {} });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.restartRequired, true);
  assert.match(result.token, /^[0-9a-f]{48}$/);
  assert.equal(fs.existsSync(result.backup), true);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(config.name, 'Testtool');
  assert.equal(config.integrations.localApi.enabled, true);
  assert.equal(config.integrations.localApi.token, result.token);
  assert.equal(config.integrations.localApi.tokenEnc, '');
  assert.equal(store.patched.d2.token, result.token);
  assert.equal(store.patched.d2.baseUrl, 'http://127.0.0.1:7331');
  console.log('D2-Integration: API, Token, Backup und Config-Patch OK');
} finally {
  fs.rmSync(appData, { recursive: true, force: true });
}
