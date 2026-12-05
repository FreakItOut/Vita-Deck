'use strict';

// Tests für die Zustimmung zu Plugin-Permissions (Consent).
//
// Der Host lädt Plugins mit deklarierten Rechten erst, wenn ein passender
// Consent-Record existiert. Geprüft werden Blockade, volle und teilweise
// Gewährung, Ablehnung, geänderte Rechte/Code, Validierung, Isolation
// zwischen IDs, Uninstall und die Persistenz über den Config-Store.

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { PluginHost, canonicalManifest, manifestProjection } = require('../electron/plugin-host');
const { ConfigStore } = require('../electron/config-store');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-consent-'));
const pluginDir = path.join(root, 'plugins');
fs.mkdirSync(pluginDir, { recursive: true });
fs.writeFileSync(path.join(pluginDir, 'note.txt'), 'geheim', 'utf8');

let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const consent = {};

function onConsent(id, record) {
  if (record === null) delete consent[id];
  else consent[id] = record;
}

function makeHost(options = {}) {
  return new PluginHost({
    dir: pluginDir,
    allowUnsigned: true,
    actionTimeout: 4000,
    consent: () => consent,
    onConsent,
    ...options
  });
}

// Plugin-Quelle: liest note.txt, wenn die Datei-Permission effektiv gewährt
// wurde. Ohne `ctx.files`/`ctx.fetch` wird der Host-RPC direkt aufgerufen,
// damit die Verweigerung aus dem Runner geprüft werden kann.
function pluginSource(id, permissions, extra = '') {
  return `'use strict';
module.exports = {
  id: ${JSON.stringify(id)},
  name: ${JSON.stringify(id)},
  version: '1.0.0',
  runtime: 'quickjs',
  permissions: ${JSON.stringify(permissions)},
  actions: {
    read: async function (ctx) {
      if (!ctx.files) {
        try {
          await __vitaCall('files.readText', JSON.stringify({ path: 'note.txt' }));
        } catch (error) {
          throw new Error(String(error && error.message || error));
        }
        throw new Error('Dateien gesperrt');
      }
      return { ok: true, message: 'file:' + ctx.files.readText('note.txt') };
    },
    fetch: async function (ctx) {
      if (!ctx.fetch) {
        try {
          await __vitaCall('fetch', JSON.stringify({ url: 'http://127.0.0.1:1/' }));
        } catch (error) {
          throw new Error(String(error && error.message || error));
        }
        throw new Error('Netzwerk gesperrt');
      }
      return { ok: true, message: 'network-ok' };
    },
    info: async function (ctx) {
      return {
        ok: true,
        message: (ctx.permissions || []).join(',') + '|' + (ctx.files ? 'files' : 'no-files')
      };
    }
  }
};
${extra}`;
}

function writePlugin(id, permissions, extra = '') {
  fs.writeFileSync(path.join(pluginDir, `${id}.js`), pluginSource(id, permissions, extra), 'utf8');
}

function find(host, id) {
  return host.list().plugins.find((entry) => entry.id === id);
}

async function main() {
  // --- 1. Kein Record: deklarierte Rechte blockieren das Laden -----------
  writePlugin('filedemo', ['files']);
  const host = makeHost();
  await host.load();
  let entry = find(host, 'filedemo');
  assert.equal(Boolean(entry), true, 'Plugin fehlt');
  assert.equal(entry.blocked, true);
  assert.equal(entry.loaded, false);
  assert.equal(entry.consentRequired, true);
  assert.deepEqual(entry.grantedPermissions, []);
  assert.deepEqual(entry.pendingPermissions, ['files']);
  assert.deepEqual(entry.consentDenied, []);
  assert.deepEqual(entry.consentPreviousPermissions, []);
  assert.deepEqual(entry.permissions, ['files']);
  assert.equal(entry.lastError, 'Berechtigungen wurden noch nicht bestätigt.');
  await assert.rejects(() => host.run('filedemo/read', {}), /nicht bestätigt|gesperrt|nicht geladen/);
  assert.equal(host.logs('filedemo').consentRequired, true);
  assert.deepEqual(host.logs('filedemo').consentDenied, []);
  assert.deepEqual(host.logs('filedemo').consentPreviousPermissions, []);
  ok('Plugin mit deklarierten Rechten ohne Record wird blockiert und nicht geladen');

  // --- 2. Zustimmung zu allen deklarierten Rechten -----------------------
  let result = await host.setConsent('filedemo', ['files']);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.granted, ['files']);
  assert.deepEqual(result.pending, []);
  const record = consent.filedemo;
  assert.deepEqual(record.permissions, ['files']);
  assert.deepEqual(record.declared, ['files']);
  assert.match(record.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  assert.match(record.moduleHash, /^[0-9a-f]{64}$/);
  assert.equal(record.publisher, '');
  entry = find(host, 'filedemo');
  assert.equal(entry.loaded, true);
  assert.equal(entry.blocked, false);
  assert.equal(entry.consentRequired, false);
  assert.equal(entry.consentStale, false);
  assert.deepEqual(entry.grantedPermissions, ['files']);
  assert.deepEqual(entry.pendingPermissions, []);
  assert.deepEqual(entry.consentDenied, []);
  assert.deepEqual(entry.consentPreviousPermissions, ['files'], 'nicht-stale: previous == granted');
  assert.equal(typeof entry.consentAt, 'string');
  const readResult = await host.run('filedemo/read', {});
  assert.equal(readResult.message, 'file:geheim');
  ok('Zustimmung zu allen Rechten lädt das Plugin; Capabilities erlauben die Datei-Action');

  // --- 3. Ablehnung (null → []) -----------------------------------------
  result = await host.setConsent('filedemo', null);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.granted, []);
  assert.deepEqual(result.pending, ['files']);
  assert.deepEqual(consent.filedemo.permissions, []);
  assert.deepEqual(consent.filedemo.declared, ['files']);
  entry = find(host, 'filedemo');
  assert.equal(entry.loaded, true, 'Ablehnung ist eine Entscheidung, kein Block');
  assert.equal(entry.blocked, false);
  assert.equal(entry.consentRequired, false);
  assert.equal(entry.consentStale, false);
  assert.deepEqual(entry.grantedPermissions, []);
  assert.deepEqual(entry.pendingPermissions, ['files']);
  assert.deepEqual(entry.consentDenied, ['files']);
  assert.deepEqual(entry.consentPreviousPermissions, [], 'Ablehnung: nichts war bisher erlaubt');
  await assert.rejects(() => host.run('filedemo/read', {}), /Dateien gesperrt/);
  const info = await host.run('filedemo/info', {});
  assert.equal(info.message, 'files|no-files', 'ctx.permissions bleibt deklariert, ctx.files fehlt');
  ok('Ablehnung lädt mit null Capabilities; Rechte gelten als abgelehnt, nicht als offen');

  // --- 4. Teil-Zustimmung: files erlaubt, network abgelehnt --------------
  writePlugin('filedemo', ['files', 'network']);
  await host.load();
  entry = find(host, 'filedemo');
  assert.equal(entry.blocked, true, 'Geänderte Rechte-Menge verlangt erneut Zustimmung');
  assert.equal(entry.consentRequired, true);
  assert.equal(entry.consentStale, true);
  assert.deepEqual(entry.pendingPermissions.slice().sort(), ['files', 'network']);
  assert.deepEqual(entry.consentDenied, ['files'], 'frühere Ablehnung wird markiert');
  assert.deepEqual(entry.consentPreviousPermissions, [], 'vorher war nichts erlaubt (Ablehnung)');
  result = await host.setConsent('filedemo', ['files']);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.granted, ['files']);
  assert.deepEqual(result.pending, ['network']);
  assert.deepEqual(consent.filedemo.declared, ['files', 'network'], 'declared kommt aus dem Manifest');
  entry = find(host, 'filedemo');
  assert.equal(entry.loaded, true);
  assert.equal(entry.consentRequired, false, 'Teil-Zustimmung ist eine Entscheidung');
  assert.equal(entry.consentStale, false);
  assert.deepEqual(entry.grantedPermissions, ['files']);
  assert.deepEqual(entry.pendingPermissions, ['network']);
  assert.deepEqual(entry.consentDenied, ['network']);
  assert.deepEqual(entry.consentPreviousPermissions, ['files'], 'nicht-stale: previous == granted');
  assert.equal((await host.run('filedemo/read', {})).message, 'file:geheim');
  await assert.rejects(() => host.run('filedemo/fetch', {}), /Netzwerk gesperrt/);
  ok('Teil-Zustimmung lädt mit Teil-Capabilities; offene und abgelehnte Rechte werden getrennt gemeldet');

  // --- 5. Neues Recht bridge: nur das Neue ist offen ---------------------
  writePlugin('filedemo', ['files', 'network', 'bridge']);
  await host.load();
  entry = find(host, 'filedemo');
  assert.equal(entry.blocked, true);
  assert.equal(entry.consentRequired, true);
  assert.equal(entry.consentStale, true);
  assert.deepEqual(entry.pendingPermissions, ['network', 'bridge']);
  assert.equal(entry.pendingPermissions.includes('files'), false, 'bereits erlaubtes files wird nicht erneut gefragt');
  assert.deepEqual(entry.consentDenied, ['network']);
  assert.deepEqual(entry.consentPreviousPermissions, ['files'], 'Stale: vorher erlaubtes Recht bleibt sichtbar');
  result = await host.setConsent('filedemo', ['files', 'bridge']);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.granted, ['files', 'bridge']);
  assert.deepEqual(result.pending, ['network']);
  assert.deepEqual(consent.filedemo.declared, ['files', 'network', 'bridge']);
  entry = find(host, 'filedemo');
  assert.equal(entry.loaded, true);
  assert.equal(entry.consentRequired, false);
  assert.deepEqual(entry.grantedPermissions.slice().sort(), ['bridge', 'files']);
  assert.deepEqual(entry.consentDenied, ['network']);
  assert.deepEqual(entry.consentPreviousPermissions.slice().sort(), ['bridge', 'files'], 'nicht-stale: previous == granted');
  assert.equal((await host.run('filedemo/read', {})).message, 'file:geheim');
  ok('Neues Recht fragt nur das Neue/Abgelehnte nach; bisher Erlaubtes bleibt erlaubt');

  // --- 6. Unsigniert + geänderter Code, gleiche Rechte -------------------
  writePlugin('filedemo', ['files', 'network', 'bridge'], '\n// Code geändert\n');
  await host.load();
  entry = find(host, 'filedemo');
  assert.equal(entry.blocked, true);
  assert.equal(entry.loaded, false);
  assert.equal(entry.consentRequired, true);
  assert.equal(entry.consentStale, true);
  assert.deepEqual(entry.grantedPermissions, []);
  assert.deepEqual(entry.pendingPermissions, ['network'], 'pending = deklariert − bisher erlaubt');
  assert.deepEqual(entry.consentDenied, ['network']);
  assert.deepEqual(entry.consentPreviousPermissions.slice().sort(), ['bridge', 'files']);
  await assert.rejects(() => host.run('filedemo/read', {}), /nicht bestätigt|gesperrt|nicht geladen/);
  result = await host.setConsent('filedemo', ['files', 'bridge']);
  assert.equal(result.ok, true);
  assert.equal(find(host, 'filedemo').loaded, true);
  ok('Unsigniertes Plugin mit geändertem moduleHash verlangt erneut Zustimmung (nur offene Rechte)');

  // --- 7. setConsent validiert gegen die Manifest-Deklaration ------------
  const before = JSON.stringify(consent.filedemo);
  result = await host.setConsent('filedemo', ['files', 'camera']);
  assert.equal(result.ok, false);
  assert.match(result.error, /nicht deklariert/);
  assert.equal(JSON.stringify(consent.filedemo), before, 'Store darf unverändert bleiben');
  result = await host.setConsent('filedemo', 'files');
  assert.equal(result.ok, false);
  assert.match(result.error, /Array oder null/);
  assert.equal(JSON.stringify(consent.filedemo), before);
  ok('setConsent lehnt nicht deklarierte Rechte und falsche Typen ohne Store-Änderung ab');

  // --- 8. Signiert + vertraut: moduleHash allein löst keine Frage aus ----
  const keys = crypto.generateKeyPairSync('ed25519');
  const publicKey = String(keys.publicKey.export({ type: 'spki', format: 'pem' }));
  const signPlugin = (file, source, input) => {
    const full = path.join(pluginDir, file);
    fs.writeFileSync(full, source, 'utf8');
    const moduleHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    const manifest = manifestProjection({ ...input, moduleHash });
    const signature = crypto.sign(null, Buffer.from(canonicalManifest(manifest), 'utf8'), keys.privateKey).toString('base64');
    fs.writeFileSync(`${full}.manifest.json`, JSON.stringify({ ...manifest, signature }, null, 2), 'utf8');
  };
  const signedManifest = {
    id: 'signeddemo',
    name: 'Signed Demo',
    version: '1.0.0',
    publisher: 'acme',
    permissions: ['files'],
    runtime: 'quickjs'
  };
  signPlugin('signeddemo.js', pluginSource('signeddemo', ['files']), signedManifest);
  const signedHost = makeHost({ trustedPublishers: { acme: publicKey } });
  await signedHost.load();
  entry = find(signedHost, 'signeddemo');
  assert.equal(entry.signed, true);
  assert.equal(entry.trusted, true);
  assert.equal(entry.blocked, true);
  assert.equal(entry.consentRequired, true);
  result = await signedHost.setConsent('signeddemo', ['files']);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(find(signedHost, 'signeddemo').loaded, true);
  signPlugin('signeddemo.js', pluginSource('signeddemo', ['files'], '\n// Neu signierter Code\n'), signedManifest);
  await signedHost.load();
  entry = find(signedHost, 'signeddemo');
  assert.equal(entry.trusted, true);
  assert.equal(entry.loaded, true, 'Signatur+Trust deckt den neuen Code ab');
  assert.equal(entry.blocked, false);
  assert.equal(entry.consentRequired, false);
  assert.equal(entry.consentStale, false);
  assert.deepEqual(entry.grantedPermissions, ['files']);
  assert.equal((await signedHost.run('signeddemo/read', {})).message, 'file:geheim');
  ok('Signiert+vertraut: geänderter moduleHash allein verlangt keine neue Zustimmung');

  // --- 9. Zustimmung von id A gilt nicht für id B ------------------------
  writePlugin('otherdemo', ['files']);
  await host.load();
  const other = find(host, 'otherdemo');
  assert.equal(Boolean(consent.filedemo), true, 'Record für A fehlt');
  assert.equal(Boolean(consent.otherdemo), false, 'Record für B darf nicht existieren');
  assert.equal(other.blocked, true);
  assert.equal(other.consentRequired, true);
  assert.deepEqual(other.pendingPermissions, ['files']);
  assert.deepEqual(other.consentDenied, []);
  assert.equal(find(host, 'filedemo').loaded, true);
  ok('Consent ist pro Plugin-ID gebunden (A gilt nicht für B)');

  // --- 10. Uninstall entfernt den Consent-Eintrag ------------------------
  const uninstalled = await host.uninstall('filedemo');
  assert.equal(uninstalled.ok, true, JSON.stringify(uninstalled));
  assert.equal(Object.prototype.hasOwnProperty.call(consent, 'filedemo'), false);
  assert.equal(find(host, 'filedemo'), undefined);
  assert.equal(find(host, 'otherdemo').blocked, true, 'Andere Plugins bleiben unberührt');
  ok('Uninstall löscht den Consent-Eintrag der Plugin-ID');

  // --- 11. Persistenz über den Config-Store ------------------------------
  const storeDir = path.join(root, 'store');
  const at = new Date().toISOString();
  const store = new ConfigStore(storeDir);
  store.load();
  store.patch({
    ui: {
      pluginConsent: {
        filedemo: {
          permissions: ['files', 'network', 'bogus'],
          declared: ['files', 'network', 'bridge', 'bogus'],
          at,
          moduleHash: 'a'.repeat(64),
          publisher: 'acme'
        },
        denied: { permissions: [], declared: ['files'], at, moduleHash: '', publisher: '' },
        legacy: { permissions: ['files'], at, moduleHash: 'b'.repeat(64), publisher: '' },
        baddate: { permissions: ['files'], declared: ['files'], at: 'gestern', moduleHash: 'c'.repeat(64), publisher: '' },
        ['x'.repeat(65)]: { permissions: ['files'], declared: ['files'], at, moduleHash: 'd'.repeat(64), publisher: '' }
      }
    }
  });
  const reloaded = new ConfigStore(storeDir);
  reloaded.load();
  const stored = reloaded.get().ui.pluginConsent;
  assert.deepEqual(stored.filedemo.permissions, ['files', 'network'], 'unbekannte Permission wird gefiltert');
  assert.deepEqual(stored.filedemo.declared, ['files', 'network', 'bridge'], 'declared wird ebenso gefiltert');
  assert.equal(stored.filedemo.at, at);
  assert.equal(stored.filedemo.moduleHash, 'a'.repeat(64));
  assert.equal(stored.filedemo.publisher, 'acme');
  assert.deepEqual(stored.denied.permissions, [], 'Ablehnung bleibt erhalten');
  assert.deepEqual(stored.denied.declared, ['files']);
  assert.deepEqual(stored.legacy.declared, ['files'], 'Alt-Record ohne declared fällt auf permissions zurück');
  assert.equal(Object.prototype.hasOwnProperty.call(stored, 'baddate'), false, 'unplausible Zeit wird verworfen');
  assert.equal(Object.prototype.hasOwnProperty.call(stored, 'x'.repeat(65)), false, 'zu lange ID wird verworfen');
  ok('Consent-Record mit declared überlebt Config-Store-Reload; Alt-Records werden migriert');

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} Consent-Tests bestanden.`);
}

main().catch((error) => {
  console.error('✗ Test fehlgeschlagen:', error && error.message ? error.message : error);
  console.error(error && error.stack ? error.stack : '');
  process.exit(1);
});
