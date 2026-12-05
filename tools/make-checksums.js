'use strict';

/* Erzeugt release/SHA256SUMS.txt für VPK, Portable und Installer. */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const release = path.join(root, 'release');
const targets = [
  path.join(root, 'dist', 'VitaDeck.vpk'),
  path.join(release, `Vita Deck ${version}.exe`),
  path.join(release, `Vita Deck Setup ${version}.exe`),
  path.join(release, 'win-unpacked', 'resources', 'app.asar.unpacked', 'assets', 'vita', 'VitaDeck.vpk')
];
const blockmap = path.join(release, `Vita Deck Setup ${version}.exe.blockmap`);
if (fs.existsSync(blockmap)) targets.push(blockmap);

const lines = [];
lines.push(`Vita Deck ${version} - SHA-256`);
lines.push(`Erstellt: ${new Date().toISOString()}`);
lines.push('');

let vpkHash = '';
for (const file of targets) {
  if (!fs.existsSync(file)) {
    console.error(`Fehlt: ${path.relative(root, file)}`);
    process.exit(1);
  }
  const data = fs.readFileSync(file);
  const hash = crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
  const relative = path.relative(root, file).replace(/\\/g, '/');
  lines.push(`${hash}  ${relative}  (${data.length} Bytes)`);
  if (relative === 'dist/VitaDeck.vpk') vpkHash = hash;
  if (relative.includes('app.asar.unpacked') && vpkHash && hash !== vpkHash) {
    console.error('Die VPK im PC-Paket weicht von dist/VitaDeck.vpk ab.');
    process.exit(1);
  }
}

lines.push('');
lines.push('Die VPK in release/win-unpacked ist byte-identisch zu dist/VitaDeck.vpk.');
lines.push('');
fs.mkdirSync(release, { recursive: true });
fs.writeFileSync(path.join(release, 'SHA256SUMS.txt'), `${lines.join('\n')}`, 'utf8');
console.log(`SHA256SUMS.txt erstellt (${version}).`);
