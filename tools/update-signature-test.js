'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { signUpdateText, verifyUpdateSignature } = require('../electron/update-signature');

const root = path.resolve(__dirname, '..');
const keyPath = path.join(root, 'build', 'update-private-key.pem');
const text = 'version: 9.9.9\nfiles:\n  - url: test.exe\n';
assert.equal(verifyUpdateSignature(text, ''), false);
assert.equal(verifyUpdateSignature(text, 'AAAA'), false);

if (fs.existsSync(keyPath)) {
  const signature = signUpdateText(text, fs.readFileSync(keyPath, 'utf8'));
  assert.equal(verifyUpdateSignature(text, signature), true);
  assert.equal(verifyUpdateSignature(`${text}\n# manipuliert`, signature), false);
  const feed = path.join(root, 'release', 'latest.yml');
  if (fs.existsSync(feed) && fs.existsSync(`${feed}.sig`)) {
    assert.equal(verifyUpdateSignature(fs.readFileSync(feed, 'utf8'), fs.readFileSync(`${feed}.sig`, 'utf8')), true, 'latest.yml-Signatur');
  }
  console.log('Update-Signatur: Ed25519, Tamper-Schutz OK');
} else {
  console.log('Update-Signatur: nur Negativtests (kein privater Schlüssel vorhanden)');
}
