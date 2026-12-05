'use strict';

/*
 * Erzeugt release/latest.yml fuer den generischen electron-updater-Feed.
 * Die Datei wird zusammen mit dem NSIS-Setup auf einen beliebigen
 * HTTP(S)-Server hochgeladen und in der App als Update-URL eingetragen.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { signUpdateText } = require('../electron/update-signature');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const file = path.join(root, 'release', `Vita Deck Setup ${version}.exe`);
if (!fs.existsSync(file)) {
  console.error(`Setup fehlt: ${file}`);
  process.exit(1);
}
const data = fs.readFileSync(file);
const sha512 = crypto.createHash('sha512').update(data).digest('base64');
const name = path.basename(file);
const blockmap = `${file}.blockmap`;
const hasBlockmap = fs.existsSync(blockmap);
const changelogPath = path.join(root, 'CHANGELOG.md');
let releaseNotes = '';
if (fs.existsSync(changelogPath)) {
  const markdown = fs.readFileSync(changelogPath, 'utf8');
  const start = markdown.indexOf(`## [${version}]`);
  if (start >= 0) {
    const end = markdown.indexOf('\n## [', start + 1);
    releaseNotes = markdown.slice(start, end > 0 ? end : undefined)
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').trim())
      .filter(Boolean)
      .slice(0, 16)
      .join('\n');
  }
}
const entry = [
  `version: ${version}`,
  'files:',
  `  - url: ${name}`,
  `    sha512: ${sha512}`,
  `    size: ${data.length}`,
  `path: ${name}`,
  `sha512: ${sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  ...(releaseNotes ? ['releaseNotes: |', ...releaseNotes.split('\n').map((line) => `  ${line}`)] : []),
  ''
].join('\n');
const target = path.join(root, 'release', 'latest.yml');
fs.writeFileSync(target, entry, 'utf8');
const privateKeyPath = process.env.VITADECK_UPDATE_PRIVATE_KEY || path.join(root, 'build', 'update-private-key.pem');
let signature = '';
if (fs.existsSync(privateKeyPath)) {
  signature = signUpdateText(entry, fs.readFileSync(privateKeyPath, 'utf8'));
  fs.writeFileSync(`${target}.sig`, `${signature}\n`, 'utf8');
} else {
  console.warn('WARNUNG: Kein Update-Schlüssel gefunden; latest.yml bleibt unsigniert.');
}
for (const channel of ['stable', 'beta']) {
  const dir = path.join(root, 'release', 'feed', channel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'latest.yml'), entry, 'utf8');
  if (signature) fs.writeFileSync(path.join(dir, 'latest.yml.sig'), `${signature}\n`, 'utf8');
  if (hasBlockmap) {
    fs.copyFileSync(blockmap, path.join(dir, path.basename(blockmap)));
  }
}
if (hasBlockmap) {
  console.log(`Blockmap für Delta-Updates: ${path.basename(blockmap)} (${fs.statSync(blockmap).size} Bytes)`);
} else {
  console.warn('WARNUNG: Keine Blockmap gefunden; Updates laden das Setup vollständig.');
}
const sums = path.join(root, 'release', 'SHA256SUMS.txt');
if (signature && fs.existsSync(sums)) {
  fs.writeFileSync(`${sums}.sig`, `${signUpdateText(fs.readFileSync(sums, 'utf8'), fs.readFileSync(privateKeyPath, 'utf8'))}\n`, 'utf8');
}
console.log(`latest.yml erstellt: ${target} (+ feed/stable, feed/beta)${signature ? ' · signiert' : ' · UNSIGNIERT'}`);
