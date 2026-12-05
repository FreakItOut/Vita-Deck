'use strict';

/*
  Audit-Checkpoint (Format v2): persistenter Anker am Kettenanfang.

  Prüft Trimmen, Neustart-Persistenz, Löschen/Ersetzen des Anfangs,
  Legacy-Migration, HMAC-Anker und die Deckelung bei 500 Einträgen.
*/

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  ConfigStore,
  AUDIT_CHAIN_MAX,
  AUDIT_GENESIS,
  auditEntryHash,
  auditCheckpointAnchor,
  auditCheckpointMac,
  sha256Hex
} = require('../electron/config-store');

const passed = [];

function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `vitadeck-${label}-`));
}

function auditPath(directory) {
  return path.join(directory, 'audit-chain.json');
}

function readChainFile(directory) {
  return JSON.parse(fs.readFileSync(auditPath(directory), 'utf8'));
}

function writeChainFile(directory, payload) {
  fs.writeFileSync(auditPath(directory), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

// Baut eine formal gültige Kette ohne ConfigStore (für v1-Dateien/Tests).
function buildEntries(count, startPrev = AUDIT_GENESIS, baseAt = 1700000000000) {
  const entries = [];
  let prevHash = startPrev;
  for (let index = 0; index < count; index += 1) {
    const at = baseAt + index;
    const dataHash = sha256Hex(`audit-test-${index}`);
    const hash = auditEntryHash(prevHash, at, 'action', dataHash);
    entries.push({ at, kind: 'action', dataHash, prevHash, hash });
    prevHash = hash;
  }
  return entries;
}

function rechainFromGenesis(entries) {
  let previous = AUDIT_GENESIS;
  return entries.map((entry) => {
    const hash = auditEntryHash(previous, entry.at, entry.kind, entry.dataHash);
    const next = { ...entry, prevHash: previous, hash };
    previous = hash;
    return next;
  });
}

// --- 1) 501 Appends: Deckel, dropped, Anker auf dem zweiten Eintrag --------
{
  const directory = tempDir('audit-cp-trim');
  const store = new ConfigStore(directory);
  store.load();
  store.appendAudit('action', { index: 0 });
  store.appendAudit('action', { index: 1 });
  const secondHash = store.auditChain[1].hash;
  for (let index = 2; index < 501; index += 1) store.appendAudit('action', { index });

  assert.equal(store.auditChain.length, AUDIT_CHAIN_MAX);
  assert.equal(store.auditTrimmed, true);
  const file = readChainFile(directory);
  assert.equal(Array.isArray(file), false, 'Datei ist v2-Objekt');
  assert.equal(file.version, 2);
  assert.equal(file.entries.length, AUDIT_CHAIN_MAX);
  assert.ok(file.checkpoint && typeof file.checkpoint === 'object');
  assert.equal(file.checkpoint.dropped, 1);
  assert.equal(file.checkpoint.count, AUDIT_CHAIN_MAX);
  assert.equal(file.checkpoint.firstHash, secondHash, 'Anker zeigt auf den neuen Anfang');
  assert.equal(file.checkpoint.firstHash, file.entries[0].hash);
  assert.equal(file.checkpoint.firstPrevHash, file.entries[0].prevHash);
  assert.equal(file.checkpoint.mac, '', 'ohne Schlüssel kein MAC');
  assert.equal(file.checkpoint.anchor, auditCheckpointAnchor(file.checkpoint));
  assert.match(file.checkpoint.anchor, /^[0-9a-f]{64}$/);
  assert.ok(file.checkpoint.at > 0);

  const verified = store.verifyAuditChain();
  assert.equal(verified.ok, true);
  assert.equal(verified.count, 500);
  assert.equal(verified.checkpoint, true);
  assert.equal(verified.macVerified, null);
  const status = store.auditStatus();
  assert.deepEqual(Object.keys(status).sort(), [
    'anchored', 'brokenAt', 'checkpointAt', 'count', 'dropped',
    'macVerified', 'ok', 'reason', 'status', 'trimmed'
  ]);
  assert.equal(status.ok, true);
  assert.equal(status.trimmed, true);
  assert.equal(status.dropped, 1);
  assert.equal(status.anchored, 'hash');
  assert.ok(status.checkpointAt > 0);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('501 Appends: 500 gedeckelt, dropped=1, Anker auf zweitem Eintrag, Datei v2');
}

// --- 11) Mehrfaches Trimmen bleibt gedeckelt und verifiziert --------------
{
  const directory = tempDir('audit-cp-multi');
  const store = new ConfigStore(directory);
  store.load();
  for (let index = 0; index < 1001; index += 1) store.appendAudit('action', { index });
  assert.equal(store.auditChain.length, AUDIT_CHAIN_MAX);
  assert.equal(store.verifyAuditChain().ok, true);
  assert.equal(store.auditStatus().dropped, 1001 - AUDIT_CHAIN_MAX);
  assert.equal(readChainFile(directory).checkpoint.dropped, 501);
  assert.ok(store.auditChain[0].prevHash !== AUDIT_GENESIS);
  const reload = new ConfigStore(directory);
  reload.load();
  assert.equal(reload.auditChain.length, AUDIT_CHAIN_MAX);
  assert.equal(reload.verifyAuditChain().ok, true);
  assert.equal(reload.auditStatus().trimmed, true);
  assert.equal(reload.auditStatus().dropped, 501);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('Mehrfaches Trimmen: Deckel 500, dropped kumuliert, nach Neustart gültig');
}

// --- 2) Neustart: trimmed/dropped überleben -----------------------------
{
  const directory = tempDir('audit-cp-restart');
  const store = new ConfigStore(directory);
  store.load();
  for (let index = 0; index < 501; index += 1) store.appendAudit('action', { index });
  const restarted = new ConfigStore(directory);
  restarted.load();
  assert.equal(restarted.auditTrimmed, true, 'trimmed überlebt Neustart');
  assert.equal(restarted.auditStatus().dropped, 1, 'dropped überlebt Neustart');
  assert.equal(restarted.auditStatus().trimmed, true);
  assert.equal(restarted.verifyAuditChain().ok, true);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('Neustart: trimmed=true und dropped=1 bleiben erhalten');
}

// --- 3) Ersten Eintrag löschen -> checkpoint-Fehler ----------------------
{
  const directory = tempDir('audit-cp-delete');
  const store = new ConfigStore(directory);
  store.load();
  for (let index = 0; index < 501; index += 1) store.appendAudit('action', { index });
  const file = readChainFile(directory);
  file.entries = file.entries.slice(1);
  writeChainFile(directory, file);
  const tampered = new ConfigStore(directory);
  tampered.load();
  const verified = tampered.verifyAuditChain();
  assert.equal(verified.ok, false);
  assert.equal(verified.brokenAt, 0);
  assert.equal(verified.reason, 'checkpoint');
  const status = tampered.auditStatus();
  assert.equal(status.status, 'corrupt');
  assert.equal(status.reason, 'checkpoint');
  assert.equal(status.ok, false);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('Anfang gelöscht: brokenAt=0, Status corrupt, reason=checkpoint');
}

// --- 4) Anfang selbstkonsistent gefälscht -> checkpoint-Fehler ----------
{
  const directory = tempDir('audit-cp-forge');
  const store = new ConfigStore(directory);
  store.load();
  for (let index = 0; index < 501; index += 1) store.appendAudit('action', { index });
  const file = readChainFile(directory);
  // Ganze Kette ab GENESIS neu rechnen: intern konsistent, aber neuer Anfang.
  file.entries = rechainFromGenesis(file.entries);
  writeChainFile(directory, file);
  const forged = new ConfigStore(directory);
  forged.load();
  const verified = forged.verifyAuditChain();
  assert.equal(verified.ok, false);
  assert.equal(verified.brokenAt, 0);
  assert.equal(verified.reason, 'checkpoint');
  assert.equal(forged.auditStatus().reason, 'checkpoint');
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('Selbstkonsistent gefälschter Anfang: checkpoint-Fehler');
}

// --- 5) Manipulation in der Mitte -> bestehende chain-Semantik ----------
{
  const directory = tempDir('audit-cp-middle');
  const store = new ConfigStore(directory);
  store.load();
  for (let index = 0; index < 200; index += 1) store.appendAudit('action', { index });
  const file = readChainFile(directory);
  file.entries[100].dataHash = 'f'.repeat(64);
  writeChainFile(directory, file);
  const tampered = new ConfigStore(directory);
  tampered.load();
  const verified = tampered.verifyAuditChain();
  assert.equal(verified.ok, false);
  assert.equal(verified.brokenAt, 100);
  assert.equal(verified.reason, 'chain');
  assert.equal(tampered.auditStatus().reason, 'chain');
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('Manipulation in der Mitte: reason=chain');
}

// --- 6) Fehlende und unlesbare Datei -----------------------------------
{
  const missingDir = tempDir('audit-cp-missing');
  const missingStore = new ConfigStore(missingDir);
  missingStore.load();
  assert.equal(missingStore.auditStatus().reason, 'missing');
  assert.equal(missingStore.auditStatus().status, 'corrupt');
  fs.rmSync(missingDir, { recursive: true, force: true });

  const brokenDir = tempDir('audit-cp-broken');
  const brokenStore = new ConfigStore(brokenDir);
  brokenStore.load();
  fs.writeFileSync(auditPath(brokenDir), '{ kaputt', 'utf8');
  const unreadable = new ConfigStore(brokenDir);
  unreadable.load();
  assert.equal(unreadable.auditStatus().reason, 'unreadable');
  assert.equal(unreadable.auditStatus().status, 'corrupt');
  fs.rmSync(brokenDir, { recursive: true, force: true });
  passed.push('Datei fehlt/unlesbar: missing bzw. unreadable bleibt erhalten');
}

// --- 7) v1-Array mit GENESIS: lädt, ok, hash-Anker, Append -> v2 -------
{
  const directory = tempDir('audit-cp-v1');
  writeChainFile(directory, buildEntries(2));
  const store = new ConfigStore(directory);
  store.load();
  assert.equal(store.auditChain.length, 2);
  assert.equal(store.auditLegacy, true);
  assert.equal(store.auditCheckpoint, null);
  assert.equal(Array.isArray(readChainFile(directory)), true, 'v1 bleibt bis zum Append v1');
  const verified = store.verifyAuditChain();
  assert.equal(verified.ok, true);
  assert.equal(verified.checkpoint, false);
  const status = store.auditStatus();
  assert.equal(status.ok, true);
  assert.equal(status.anchored, 'hash');
  assert.equal(status.trimmed, false);
  assert.equal(status.dropped, 0);
  store.appendAudit('action', { index: 'neu' });
  const file = readChainFile(directory);
  assert.equal(file.version, 2);
  assert.equal(file.entries.length, 3);
  assert.equal(file.checkpoint.count, 3);
  assert.equal(file.checkpoint.dropped, 0);
  assert.equal(file.checkpoint.firstHash, file.entries[0].hash);
  assert.equal(file.checkpoint.firstPrevHash, AUDIT_GENESIS);
  assert.equal(store.verifyAuditChain().ok, true);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('v1-Array: lädt als legacy, hash-Anker, nächster Append schreibt v2 mit Checkpoint');
}

// --- 8) v1-Array, bereits gekürzt: Migration setzt Checkpoint ----------
{
  const directory = tempDir('audit-cp-v1-trimmed');
  const entries = buildEntries(2, 'a'.repeat(64));
  writeChainFile(directory, entries);
  const store = new ConfigStore(directory);
  store.load();
  assert.equal(store.auditTrimmed, true);
  assert.ok(store.auditCheckpoint, 'Checkpoint wird sofort angelegt');
  assert.equal(store.auditCheckpoint.dropped, 0, 'unbekannte Verluste = 0');
  assert.equal(store.auditCheckpoint.firstHash, entries[0].hash);
  const file = readChainFile(directory);
  assert.equal(file.version, 2, 'Migration schreibt v2');
  assert.equal(file.checkpoint.firstPrevHash, entries[0].prevHash);
  assert.equal(store.verifyAuditChain().ok, true);
  const status = store.auditStatus();
  assert.equal(status.ok, true);
  assert.equal(status.trimmed, true);
  assert.equal(status.dropped, 0);
  assert.equal(status.anchored, 'hash');
  const reload = new ConfigStore(directory);
  reload.load();
  assert.equal(reload.auditStatus().trimmed, true, 'Legacy-Trim bleibt nach Neustart sichtbar');
  assert.equal(reload.auditStatus().dropped, 0);
  assert.equal(reload.verifyAuditChain().ok, true);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('v1 ohne GENESIS: trimmed=true, Checkpoint angelegt, ok, dropped=0');
}

// --- 9) HMAC-Anker -----------------------------------------------------
{
  const key = crypto.randomBytes(32);
  const directory = tempDir('audit-cp-hmac');
  const store = new ConfigStore(directory, { auditKey: key });
  store.load();
  store.appendAudit('action', { index: 1 });
  const file = readChainFile(directory);
  assert.match(file.checkpoint.mac, /^[0-9a-f]{64}$/);
  assert.equal(file.checkpoint.mac, auditCheckpointMac(key, file.checkpoint.anchor));
  const verified = store.verifyAuditChain();
  assert.equal(verified.ok, true);
  assert.equal(verified.checkpoint, true);
  assert.equal(verified.macVerified, true);
  const status = store.auditStatus();
  assert.equal(status.ok, true);
  assert.equal(status.anchored, 'hmac');
  assert.equal(status.macVerified, true);

  // Hex-Schlüssel und Funktionsschlüssel lösen denselben MAC auf.
  const viaHex = new ConfigStore(directory, { auditKey: key.toString('hex') });
  viaHex.load();
  assert.equal(viaHex.verifyAuditChain().macVerified, true);
  const viaFn = new ConfigStore(directory, { auditKey: () => key });
  viaFn.load();
  assert.equal(viaFn.verifyAuditChain().macVerified, true);

  // Ein gekipptes Byte im MAC -> eigener Fehler.
  const flipped = JSON.parse(JSON.stringify(file));
  flipped.checkpoint.mac = (flipped.checkpoint.mac[0] === 'a' ? 'b' : 'a') + flipped.checkpoint.mac.slice(1);
  writeChainFile(directory, flipped);
  const macBroken = new ConfigStore(directory, { auditKey: key });
  macBroken.load();
  const macResult = macBroken.verifyAuditChain();
  assert.equal(macResult.ok, false);
  assert.equal(macResult.brokenAt, 0);
  assert.equal(macResult.reason, 'checkpoint-mac');
  assert.equal(macResult.macVerified, false);
  const macStatus = macBroken.auditStatus();
  assert.equal(macStatus.status, 'corrupt');
  assert.equal(macStatus.reason, 'checkpoint-mac');

  // Ohne Schlüssel (z. B. anderer Rechner): MAC unprüfbar, Kette bleibt ok.
  writeChainFile(directory, file);
  const noKey = new ConfigStore(directory);
  noKey.load();
  const noKeyResult = noKey.verifyAuditChain();
  assert.equal(noKeyResult.ok, true);
  assert.equal(noKeyResult.macVerified, false);
  const noKeyStatus = noKey.auditStatus();
  assert.equal(noKeyStatus.ok, true);
  assert.equal(noKeyStatus.anchored, 'hash');
  assert.equal(noKeyStatus.macVerified, false);
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('HMAC: hmac-Anker verifiziert, gekippter MAC=checkpoint-mac, ohne Schlüssel hash-Anker');
}

// --- 10) dropped > 0 bei GENESIS-Anfang widerspricht sich -------------
{
  const directory = tempDir('audit-cp-contra');
  const entries = buildEntries(2);
  const checkpoint = {
    count: entries.length,
    dropped: 3,
    firstHash: entries[0].hash,
    firstPrevHash: entries[0].prevHash,
    at: 1700000000000,
    anchor: '',
    mac: ''
  };
  checkpoint.anchor = auditCheckpointAnchor(checkpoint);
  writeChainFile(directory, { version: 2, entries, checkpoint });
  const store = new ConfigStore(directory);
  store.load();
  const verified = store.verifyAuditChain();
  assert.equal(verified.ok, false);
  assert.equal(verified.brokenAt, 0);
  assert.equal(verified.reason, 'checkpoint');
  assert.equal(store.auditStatus().reason, 'checkpoint');
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('dropped>0 mit GENESIS-Anfang: Widerspruch erkannt');
}

// --- Zusatz: Export enthält nur Hashes/Metadaten -----------------------
{
  const directory = tempDir('audit-cp-export');
  const store = new ConfigStore(directory);
  store.load();
  store.appendAudit('action', { id: 'geheim-123', op: 'toast' });
  const exported = store.auditExport();
  assert.equal(exported.status.ok, true);
  assert.equal(exported.checkpoint.count, 1);
  assert.equal(exported.entries.length, 1);
  assert.match(exported.entries[0].hash, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(exported).includes('geheim-123'), false, 'keine Nutzdaten im Export');
  fs.rmSync(directory, { recursive: true, force: true });
  passed.push('auditExport: Status + Checkpoint + Hashes, ohne Nutzdaten');
}

console.log(`Audit-Checkpoint: ${passed.length} Prüfungen OK`);
for (const line of passed) console.log(`  - ${line}`);
