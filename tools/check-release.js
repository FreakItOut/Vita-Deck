'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { verifyUpdateSignature } = require('../electron/update-signature');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const allowMissing = process.argv.includes('--allow-missing');
const checks = [];
const failures = [];

function check(label, ok, detail = '') {
  checks.push({ label, ok: Boolean(ok), detail });
  if (!ok && !(allowMissing && detail === 'missing')) failures.push(`${label}${detail ? `: ${detail}` : ''}`);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

function firstMatch(file, pattern) {
  if (!fs.existsSync(file)) return '';
  const match = fs.readFileSync(file, 'utf8').match(pattern);
  return match ? match[1] : '';
}

const vpk = path.join(root, 'dist', 'VitaDeck.vpk');
const portable = path.join(root, 'release', `Vita Deck ${version}.exe`);
const setup = path.join(root, 'release', `Vita Deck Setup ${version}.exe`);
const blockmap = `${setup}.blockmap`;
const sumsFile = path.join(root, 'release', 'SHA256SUMS.txt');
const bundled = path.join(root, 'release', 'win-unpacked', 'resources', 'app.asar.unpacked', 'assets', 'vita', 'VitaDeck.vpk');

check('dist/VitaDeck.vpk vorhanden', fs.existsSync(vpk), fs.existsSync(vpk) ? '' : 'missing');
check('Portable vorhanden', fs.existsSync(portable), fs.existsSync(portable) ? '' : 'missing');
check('Setup vorhanden', fs.existsSync(setup), fs.existsSync(setup) ? '' : 'missing');
check('Blockmap für Delta-Updates vorhanden', fs.existsSync(blockmap), fs.existsSync(blockmap) ? '' : 'missing');
check('SHA256SUMS.txt vorhanden', fs.existsSync(sumsFile), fs.existsSync(sumsFile) ? '' : 'missing');

if (fs.existsSync(vpk) && fs.existsSync(bundled)) {
  check('VPK in win-unpacked byte-identisch', sha256(vpk) === sha256(bundled));
}

const texts = [
  ['README.md', path.join(root, 'README.md')],
  ['README.en.md', path.join(root, 'README.en.md')],
  ['ANLEITUNG.md', path.join(root, 'ANLEITUNG.md')],
  ['VERIFICATION.md', path.join(root, 'VERIFICATION.md')],
  ['CHANGELOG.md', path.join(root, 'CHANGELOG.md')]
];
for (const [name, file] of texts) {
  check(`${name} nennt ${version}`, fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(version));
}

const vpkHash = fs.existsSync(vpk) ? sha256(vpk) : '';
const readme = path.join(root, 'README.md');
const readmeHash = firstMatch(readme, /dist\/VitaDeck\.vpk[\s\S]{0,120}?([0-9A-F]{64})/i);
check('README-VPK-Hash stimmt', !readmeHash || readmeHash.toUpperCase() === vpkHash, readmeHash ? `${readmeHash} != ${vpkHash}` : 'kein Hash gefunden');

if (fs.existsSync(sumsFile)) {
  const sums = fs.readFileSync(sumsFile, 'utf8').toUpperCase();
  for (const [name, file] of [['VPK', vpk], ['Portable', portable], ['Setup', setup], ['Blockmap', blockmap]]) {
    if (!fs.existsSync(file)) continue;
    const hash = sha256(file);
    check(`SHA256SUMS ${name}`, sums.includes(hash), hash);
  }
}

const latest = path.join(root, 'release', 'latest.yml');
const latestSig = path.join(root, 'release', 'latest.yml.sig');
if (fs.existsSync(latest)) {
  const signed = fs.existsSync(latestSig) &&
    verifyUpdateSignature(fs.readFileSync(latest, 'utf8'), fs.readFileSync(latestSig, 'utf8'));
  check('latest.yml signiert', signed, signed ? '' : 'Signatur fehlt oder ist ungültig');
}
if (fs.existsSync(sumsFile) && fs.existsSync(`${sumsFile}.sig`)) {
  check('SHA256SUMS.txt signiert',
    verifyUpdateSignature(fs.readFileSync(sumsFile, 'utf8'), fs.readFileSync(`${sumsFile}.sig`, 'utf8')));
}

check('Kein Testartefakt release/VitaDeckData', !fs.existsSync(path.join(root, 'release', 'VitaDeckData')));

const readmeEn = path.join(root, 'README.en.md');
check('README.en.md vorhanden', fs.existsSync(readmeEn), fs.existsSync(readmeEn) ? '' : 'Datei fehlt');
if (fs.existsSync(readmeEn)) {
  const readmeEnHash = firstMatch(readmeEn, /dist\/VitaDeck\.vpk[\s\S]{0,120}?([0-9A-F]{64})/i);
  check('README.en.md-VPK-Hash stimmt', !readmeEnHash || readmeEnHash.toUpperCase() === vpkHash, readmeEnHash ? `${readmeEnHash} != ${vpkHash}` : 'kein Hash gefunden');
}

for (const entry of checks) {
  console.log(`${entry.ok ? 'OK  ' : 'FAIL'} ${entry.label}${entry.detail && !entry.ok ? ` (${entry.detail})` : ''}`);
}
if (failures.length) {
  console.error(`\nRelease-Prüfung fehlgeschlagen: ${failures.length} Punkt(e).`);
  process.exit(1);
}
console.log(`\nRelease ${version} ist konsistent.`);
