'use strict';

/*
 * Baut aus den Build-Ergebnissen ein selbsttragendes Veröffentlichungs-Bundle.
 *
 * Hintergrund: tools/make-update-feed.js legt nur latest.yml, die Signatur und
 * die Blockmap in release/feed/<channel>/ ab. latest.yml verweist aber auf das
 * Setup. Wer den Feed-Ordner unverändert hochlädt, erhält beim ersten
 * Auto-Update einen HTTP 404. Dieses Werkzeug kopiert deshalb alle Dateien,
 * die der Feed benötigt, in release/publish/<channel>/.
 *
 * Aufruf:
 *   node tools/make-publish-bundle.js
 *   node tools/make-publish-bundle.js --channel stable
 *   node tools/make-publish-bundle.js --channel beta
 *   node tools/make-publish-bundle.js --dry-run
 *
 * Erzeugt:
 *   release/publish/stable/   (latest.yml, .sig, Setup, Blockmap, SHA256SUMS)
 *   release/publish/beta/     (wie stable; derselbe Feed-Stand)
 *   release/publish/shared/   (VPK, Stream-Deck-Plugin, Docs, Lizenz)
 *   release/publish/MANIFEST.txt (Datei, Bytes, SHA-256)
 *
 * Jeder Fehler bricht mit Exit-Code 1 ab. Es wird nichts hochgeladen.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { verifyUpdateSignature } = require('../electron/update-signature');

const root = path.resolve(__dirname, '..');
const CHANNELS = ['stable', 'beta'];
const PACKAGE_REFERENCE = 'release/Vita Deck Setup';
const VPK_REFERENCE = 'dist/VitaDeck.vpk';
const errors = [];
const checks = [];

function fail(message) {
  errors.push(message);
}

function ok(label, detail = '') {
  checks.push({ label, detail });
}

function stripQuotes(value) {
  const trimmed = String(value || '').trim();
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseArgs(argv) {
  const options = { channel: 'both', dryRun: false, verifyOnly: false, publishDir: '', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--verify-only') {
      options.verifyOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--channel') {
      const value = argv[index + 1];
      if (!value) fail('--channel benötigt einen Wert: stable, beta oder both.');
      else options.channel = value;
      index += 1;
    } else if (arg.startsWith('--channel=')) {
      options.channel = arg.slice('--channel='.length);
    } else if (arg === '--publish-dir') {
      const value = argv[index + 1];
      if (!value) fail('--publish-dir benötigt einen Pfad.');
      else options.publishDir = value;
      index += 1;
    } else if (arg.startsWith('--publish-dir=')) {
      options.publishDir = arg.slice('--publish-dir='.length);
    } else {
      fail(`Unbekanntes Argument: ${arg}`);
    }
  }
  if (!['stable', 'beta', 'both'].includes(options.channel)) {
    fail(`Ungültiger Kanal "${options.channel}". Erlaubt: stable, beta, both.`);
  }
  if (options.dryRun && options.verifyOnly) {
    fail('--dry-run und --verify-only schließen sich aus.');
  }
  return options;
}

function hashFile(file, algorithm) {
  const hash = crypto.createHash(algorithm);
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    let read = 0;
    do {
      read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (read > 0) hash.update(buffer.subarray(0, read));
    } while (read > 0);
  } finally {
    fs.closeSync(fd);
  }
  return hash;
}

function sha256File(file) {
  return hashFile(file, 'sha256').digest('hex').toUpperCase();
}

function sha512File(file) {
  return hashFile(file, 'sha512').digest('base64');
}

function sizeOf(file) {
  return fs.statSync(file).size;
}

function parseLatestYml(text) {
  const result = { version: '', path: '', sha512: '', files: [] };
  let inFiles = false;
  let inBlock = false;
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (inBlock) {
      if (raw.trim() === '' || /^\s+\S/.test(raw)) continue;
      inBlock = false;
    }
    if (/^\S/.test(raw)) {
      inFiles = false;
      const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(raw);
      if (!match) continue;
      const key = match[1];
      const value = stripQuotes(match[2]);
      if (key === 'files') {
        inFiles = true;
        continue;
      }
      if (key === 'releaseNotes' && /^\|/.test(value)) {
        inBlock = true;
        continue;
      }
      if (key === 'version' || key === 'path' || key === 'sha512') result[key] = value;
      continue;
    }
    if (!inFiles) continue;
    const item = /^\s*-\s*([A-Za-z][\w-]*):\s*(.*)$/.exec(raw);
    if (item) {
      current = {};
      current[item[1]] = stripQuotes(item[2]);
      result.files.push(current);
      continue;
    }
    const field = /^\s+([A-Za-z][\w-]*):\s*(.*)$/.exec(raw);
    if (field && current) current[field[1]] = stripQuotes(field[2]);
  }
  return result;
}

function parseChecksums(text) {
  const entries = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9A-Fa-f]{64})\s{2}(.+?)\s+\((\d+) Bytes\)\s*$/.exec(line);
    if (match) {
      entries.set(match[2].trim(), { sha256: match[1].toUpperCase(), size: Number(match[3]) });
    }
  }
  return entries;
}

function walkFiles(directory, base = directory, output = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walkFiles(full, base, output);
    else if (entry.isFile()) output.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return output;
}

function formatBytes(bytes) {
  return `${bytes.toLocaleString('de-DE')} Bytes`;
}

function printTable(rows) {
  const headers = ['Ordner', 'Dateien', 'Gesamtgröße'];
  const widths = [
    Math.max(headers[0].length, ...rows.map((row) => row.folder.length)),
    Math.max(headers[1].length, ...rows.map((row) => String(row.files).length)),
    Math.max(headers[2].length, ...rows.map((row) => row.size.length))
  ];
  const line = (cells) => cells.map((cell, index) => cell.padEnd(widths[index])).join('  ');
  console.log(line(headers));
  console.log(line(widths.map((width) => '-'.repeat(width))));
  for (const row of rows) console.log(line([row.folder, String(row.files), row.size]));
}

function copyFileChecked(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  const stat = fs.lstatSync(destination);
  if (stat.isSymbolicLink()) fail(`Kopie ist ein Symlink: ${destination}`);
  if (!stat.isFile()) fail(`Kopie ist keine Datei: ${destination}`);
  if (stat.size !== sizeOf(source)) {
    fail(`Kopierte Datei hat falsche Größe: ${destination} (${stat.size} statt ${sizeOf(source)})`);
  }
  if (sha256File(destination) !== sha256File(source)) {
    fail(`Kopierte Datei weicht ab: ${destination}`);
  }
}

function removeIfExists(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function verifyPublishedChannel(directory, channel) {
  const latestFile = path.join(directory, 'latest.yml');
  if (!fs.existsSync(latestFile)) {
    fail(`${channel}: latest.yml fehlt in ${directory}.`);
    return null;
  }
  const text = fs.readFileSync(latestFile, 'utf8');
  const data = parseLatestYml(text);
  if (data.version !== version) {
    fail(`${channel}: latest.yml nennt Version ${data.version || '(keine)'}, erwartet ${version}.`);
  }
  const signatureFile = `${latestFile}.sig`;
  if (!fs.existsSync(signatureFile) || !fs.readFileSync(signatureFile, 'utf8').trim()) {
    fail(`${channel}: latest.yml.sig fehlt oder ist leer.`);
  } else if (!verifyUpdateSignature(text, fs.readFileSync(signatureFile, 'utf8'))) {
    fail(`${channel}: latest.yml.sig ist keine gültige Signatur.`);
  }
  for (const entry of data.files) {
    if (!entry.url) {
      fail(`${channel}: latest.yml enthält einen files-Eintrag ohne url.`);
      continue;
    }
    const referenced = path.join(directory, entry.url);
    if (!fs.existsSync(referenced)) {
      fail(`${channel}: latest.yml verweist auf "${entry.url}", die Datei fehlt im Kanalordner.`);
      continue;
    }
    if (entry.size && sizeOf(referenced) !== Number(entry.size)) {
      fail(`${channel}: "${entry.url}" hat ${sizeOf(referenced)} Bytes, latest.yml nennt ${entry.size}.`);
    }
    if (entry.sha512 && sha512File(referenced) !== entry.sha512) {
      fail(`${channel}: sha512 von "${entry.url}" stimmt nicht mit latest.yml überein.`);
    }
  }
  if (data.path) {
    const referenced = path.join(directory, data.path);
    if (!fs.existsSync(referenced)) {
      fail(`${channel}: latest.yml path "${data.path}" existiert nicht im Kanalordner.`);
    } else if (data.sha512 && sha512File(referenced) !== data.sha512) {
      fail(`${channel}: sha512 von "${data.path}" stimmt nicht mit latest.yml überein.`);
    }
  }
  const sumsFile = path.join(directory, 'SHA256SUMS.txt');
  if (!fs.existsSync(sumsFile)) {
    fail(`${channel}: SHA256SUMS.txt fehlt im Kanalordner.`);
  } else {
    const entries = parseChecksums(fs.readFileSync(sumsFile, 'utf8'));
    const setupEntry = entries.get(`${PACKAGE_REFERENCE} ${version}.exe`);
    if (!setupEntry) {
      fail(`${channel}: SHA256SUMS.txt enthält keinen Setup-Eintrag.`);
    } else {
      const setupFile = path.join(directory, `Vita Deck Setup ${version}.exe`);
      if (!fs.existsSync(setupFile)) {
        fail(`${channel}: Setup fehlt im Kanalordner.`);
      } else if (setupEntry.sha256 !== sha256File(setupFile)) {
        fail(`${channel}: SHA-256 des Setups stimmt nicht mit SHA256SUMS.txt überein.`);
      }
    }
    const vpkEntry = entries.get(VPK_REFERENCE);
    const vpkFile = path.join(path.dirname(directory), 'shared', 'dist', 'VitaDeck.vpk');
    if (vpkEntry && fs.existsSync(vpkFile) && vpkEntry.sha256 !== sha256File(vpkFile)) {
      fail(`${channel}: VPK-Hash stimmt nicht mit SHA256SUMS.txt überein.`);
    }
  }
  const files = walkFiles(directory);
  let total = 0;
  for (const name of files) total += sizeOf(path.join(directory, name));
  return { files: files.length, size: formatBytes(total) };
}

function verifyPublishedShared(directory, channels) {
  const names = [
    'dist/VitaDeck.vpk',
    'dist/streamdeck/VitaDeck.streamDeckPlugin',
    'README.md',
    'README.en.md',
    'CHANGELOG.md',
    'VERIFICATION.md',
    'LICENSE'
  ];
  let total = 0;
  let count = 0;
  for (const name of names) {
    const file = path.join(directory, name);
    if (!fs.existsSync(file)) {
      fail(`shared: Datei fehlt: ${name}`);
      continue;
    }
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) fail(`shared: ${name} ist ein Symlink.`);
    if (stat.size === 0) fail(`shared: ${name} ist leer.`);
    total += stat.size;
    count += 1;
  }
  const vpkFile = path.join(directory, 'dist', 'VitaDeck.vpk');
  for (const channel of channels) {
    const sumsFile = path.join(path.dirname(directory), channel, 'SHA256SUMS.txt');
    if (!fs.existsSync(sumsFile) || !fs.existsSync(vpkFile)) continue;
    const entry = parseChecksums(fs.readFileSync(sumsFile, 'utf8')).get(VPK_REFERENCE);
    if (entry && entry.sha256 !== sha256File(vpkFile)) {
      fail(`shared: VPK-Hash stimmt nicht mit SHA256SUMS.txt (${channel}) überein.`);
    }
    if (entry && entry.size !== sizeOf(vpkFile)) {
      fail(`shared: VPK-Größe stimmt nicht mit SHA256SUMS.txt (${channel}) überein.`);
    }
  }
  return { files: count, size: formatBytes(total) };
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log([
    'Aufruf: node tools/make-publish-bundle.js [--channel stable|beta|both] [--dry-run]',
    '',
    '  --channel      Kanalordner, die gebaut werden (Default: both)',
    '  --dry-run      Nur prüfen, nichts schreiben',
    '  --verify-only  Vorhandenes Bundle unter release/publish/ prüfen, nichts schreiben',
    '  --publish-dir  Abweichendes Bundle-Verzeichnis für --verify-only',
    '  --help         Diese Hilfe'
  ].join('\n'));
  process.exit(0);
}

if (errors.length) {
  for (const message of errors) console.error(`FEHLER ${message}`);
  process.exit(1);
}

const packageFile = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
const version = String(pkg.version || '');
if (!version) fail('package.json enthält keine Version.');

if (options.verifyOnly) {
  const base = options.publishDir
    ? path.resolve(root, options.publishDir)
    : path.join(root, 'release', 'publish');
  const channels = options.channel === 'both' ? CHANNELS : [options.channel];
  const rows = [];
  for (const channel of channels) {
    const directory = path.join(base, channel);
    const summary = verifyPublishedChannel(directory, channel);
    if (summary) rows.push({ folder: path.relative(base, directory), files: summary.files, size: summary.size });
  }
  const sharedDir = path.join(base, 'shared');
  const sharedSummary = verifyPublishedShared(sharedDir, channels);
  rows.push({ folder: path.relative(base, sharedDir), files: sharedSummary.files, size: sharedSummary.size });
  console.log('');
  printTable(rows);
  if (errors.length) {
    console.error(`\nBundle-Prüfung fehlgeschlagen: ${errors.length} Fehler.`);
    for (const message of errors) console.error(`  FEHLER ${message}`);
    process.exit(1);
  }
  console.log(`\nBundle in ${base} ist vollständig und konsistent.`);
  process.exit(0);
}

const releaseDir = path.join(root, 'release');
const latestPath = path.join(releaseDir, 'latest.yml');
const latestSigPath = `${latestPath}.sig`;
const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');
const sumsSigPath = `${sumsPath}.sig`;
const setupPath = path.join(releaseDir, `Vita Deck Setup ${version}.exe`);
const blockmapPath = `${setupPath}.blockmap`;
const publishDir = path.join(releaseDir, 'publish');

if (!fs.existsSync(latestPath)) fail(`latest.yml fehlt: ${path.relative(root, latestPath)}`);
if (!fs.existsSync(setupPath)) fail(`Setup fehlt: ${path.relative(root, setupPath)}`);
if (!fs.existsSync(sumsPath)) fail(`SHA256SUMS.txt fehlt: ${path.relative(root, sumsPath)}`);

if (errors.length) {
  for (const message of errors) console.error(`FEHLER ${message}`);
  console.error('\nZuerst "npm run dist" ausführen.');
  process.exit(1);
}

const latestText = fs.readFileSync(latestPath, 'utf8');
const latest = parseLatestYml(latestText);
const sumsText = fs.readFileSync(sumsPath, 'utf8');
const sums = parseChecksums(sumsText);

if (latest.version !== version) {
  fail(`latest.yml nennt Version ${latest.version || '(keine)'}, package.json ${version}.`);
}
if (latest.path !== path.basename(setupPath)) {
  fail(`latest.yml path "${latest.path}" passt nicht zum Setup "${path.basename(setupPath)}".`);
}
if (!latest.files.length) fail('latest.yml enthält keine files-Einträge.');
if (!latest.sha512) fail('latest.yml enthält keine sha512-Prüfsumme.');
if (!fs.existsSync(blockmapPath)) fail(`Blockmap fehlt: ${path.relative(root, blockmapPath)}`);

const setupSize = fs.existsSync(setupPath) ? sizeOf(setupPath) : 0;
const setupSha512 = fs.existsSync(setupPath) ? sha512File(setupPath) : '';
const setupSha256 = fs.existsSync(setupPath) ? sha256File(setupPath) : '';
const setupName = path.basename(setupPath);

if (latest.sha512 && setupSha512 && latest.sha512 !== setupSha512) {
  fail(`sha512 des Setups stimmt nicht mit latest.yml überein (latest.yml: ${latest.sha512}, Datei: ${setupSha512}).`);
}
for (const entry of latest.files) {
  if (entry.url && entry.url !== setupName) {
    fail(`latest.yml verweist auf unbekannte Datei "${entry.url}" (erwartet "${setupName}").`);
  }
  if (entry.size && Number(entry.size) !== setupSize) {
    fail(`latest.yml-Größe für "${entry.url}" ist ${entry.size}, Datei hat ${setupSize} Bytes.`);
  }
  if (entry.sha512 && setupSha512 && entry.sha512 !== setupSha512) {
    fail(`files[].sha512 für "${entry.url}" stimmt nicht mit der Setup-Datei überein.`);
  }
}
if (latest.path !== setupName) {
  fail(`latest.yml path "${latest.path}" existiert nicht im Kanalordner (nur "${setupName}" wird kopiert).`);
}

if (!fs.existsSync(latestSigPath) || !fs.readFileSync(latestSigPath, 'utf8').trim()) {
  fail(`latest.yml.sig fehlt oder ist leer: ${path.relative(root, latestSigPath)}`);
} else if (!verifyUpdateSignature(latestText, fs.readFileSync(latestSigPath, 'utf8'))) {
  fail('latest.yml.sig ist keine gültige Signatur für latest.yml.');
}

if (!fs.existsSync(sumsSigPath) || !fs.readFileSync(sumsSigPath, 'utf8').trim()) {
  fail(`SHA256SUMS.txt.sig fehlt oder ist leer: ${path.relative(root, sumsSigPath)}`);
} else if (!verifyUpdateSignature(sumsText, fs.readFileSync(sumsSigPath, 'utf8'))) {
  fail('SHA256SUMS.txt.sig ist keine gültige Signatur für SHA256SUMS.txt.');
}

const vpkPath = path.join(root, 'dist', 'VitaDeck.vpk');
const pluginPath = path.join(root, 'dist', 'streamdeck', 'VitaDeck.streamDeckPlugin');
const sharedSources = [
  ['dist/VitaDeck.vpk', vpkPath],
  ['dist/streamdeck/VitaDeck.streamDeckPlugin', pluginPath],
  ['README.md', path.join(root, 'README.md')],
  ['README.en.md', path.join(root, 'README.en.md')],
  ['CHANGELOG.md', path.join(root, 'CHANGELOG.md')],
  ['VERIFICATION.md', path.join(root, 'VERIFICATION.md')],
  ['LICENSE', path.join(root, 'LICENSE')]
];
for (const [name, file] of sharedSources) {
  if (!fs.existsSync(file)) fail(`Shared-Datei fehlt: ${name} (${path.relative(root, file)})`);
}

const vpkSum = sums.get(VPK_REFERENCE);
if (!vpkSum) {
  fail(`SHA256SUMS.txt enthält keinen Eintrag für ${VPK_REFERENCE}.`);
} else if (fs.existsSync(vpkPath)) {
  if (vpkSum.size !== sizeOf(vpkPath)) {
    fail(`SHA256SUMS-Größe für ${VPK_REFERENCE} ist ${vpkSum.size}, Datei hat ${sizeOf(vpkPath)} Bytes.`);
  }
  if (vpkSum.sha256 !== sha256File(vpkPath)) {
    fail(`SHA256 in SHA256SUMS.txt stimmt nicht für ${VPK_REFERENCE}.`);
  }
}

const setupSum = sums.get(`${PACKAGE_REFERENCE} ${version}.exe`);
if (!setupSum) {
  fail(`SHA256SUMS.txt enthält keinen Eintrag für ${PACKAGE_REFERENCE} ${version}.exe.`);
} else if (fs.existsSync(setupPath)) {
  if (setupSum.size !== setupSize) {
    fail(`SHA256SUMS-Größe für das Setup ist ${setupSum.size}, Datei hat ${setupSize} Bytes.`);
  }
  if (setupSum.sha256 !== setupSha256) {
    fail(`SHA256 in SHA256SUMS.txt stimmt nicht für das Setup.`);
  }
}

if (errors.length) {
  console.error('Bundle-Prüfung fehlgeschlagen:\n');
  for (const message of errors) console.error(`  FEHLER ${message}`);
  console.error('\nEs wurde nichts geschrieben.');
  process.exit(1);
}

const channels = options.channel === 'both' ? CHANNELS : [options.channel];
const channelFiles = [
  'latest.yml',
  'latest.yml.sig',
  setupName,
  `${setupName}.blockmap`,
  'SHA256SUMS.txt',
  'SHA256SUMS.txt.sig'
];

const table = [];
const manifest = [];
if (!options.dryRun) removeIfExists(publishDir);
for (const channel of channels) {
  const directory = path.join(publishDir, channel);
  if (!options.dryRun) {
    removeIfExists(directory);
    fs.mkdirSync(directory, { recursive: true });
    for (const name of channelFiles) {
      copyFileChecked(path.join(releaseDir, name), path.join(directory, name));
    }
  }

  // Im Dry-Run wird gegen release/ geprüft: Die Feed-Ordner enthalten nur
  // latest.yml, Signatur und Blockmap; das vollständige Bundle mit Setup
  // entsteht erst beim echten Lauf.
  const base = options.dryRun ? releaseDir : directory;
  let fileCount = 0;
  let totalSize = 0;
  for (const name of channelFiles) {
    const file = path.join(base, name);
    if (!fs.existsSync(file)) {
      fail(`${channel}: Datei fehlt nach dem Kopieren: ${name}`);
      continue;
    }
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) fail(`${channel}: ${name} ist ein Symlink.`);
    if (stat.size === 0) fail(`${channel}: ${name} ist leer.`);
    if (name === setupName && stat.size !== setupSize) {
      fail(`${channel}: Setup hat ${stat.size} Bytes, erwartet ${setupSize}.`);
    }
    if (name === `${setupName}.blockmap` && stat.size !== sizeOf(blockmapPath)) {
      fail(`${channel}: Blockmap hat ${stat.size} Bytes, erwartet ${sizeOf(blockmapPath)}.`);
    }
    fileCount += 1;
    totalSize += stat.size;
    if (!options.dryRun) {
      manifest.push({ channel, file: `${channel}/${name}`, size: stat.size, sha256: sha256File(file) });
    }
  }

  // Jede in latest.yml referenzierte Datei muss vorhanden sein und die
  // angegebene Größe haben. Im Dry-Run ist die Quelle release/, weil der
  // Feed-Ordner das Setup nicht enthält; das Bundle entsteht erst danach.
  const verifyDir = options.dryRun ? releaseDir : directory;
  for (const entry of latest.files) {
    const file = path.join(verifyDir, entry.url);
    if (!fs.existsSync(file)) {
      fail(`${channel}: latest.yml verweist auf "${entry.url}", Datei fehlt in ${path.relative(root, verifyDir).replace(/\\/g, '/')}.`);
      continue;
    }
    if (entry.size && sizeOf(file) !== Number(entry.size)) {
      fail(`${channel}: "${entry.url}" hat ${sizeOf(file)} Bytes, latest.yml nennt ${entry.size}.`);
    }
  }
  if (!options.dryRun) {
    const setupCopy = path.join(directory, setupName);
    if (sha512File(setupCopy) !== latest.sha512) {
      fail(`${channel}: sha512 der Setup-Kopie weicht von latest.yml ab.`);
    }
    const sumsCopy = path.join(directory, 'SHA256SUMS.txt');
    const sumsEntries = parseChecksums(fs.readFileSync(sumsCopy, 'utf8'));
    const vpkEntry = sumsEntries.get(VPK_REFERENCE);
    if (!vpkEntry || vpkEntry.sha256 !== vpkSum.sha256) {
      fail(`${channel}: VPK-Prüfsumme in der kopierten SHA256SUMS.txt weicht ab.`);
    }
    const setupEntry = sumsEntries.get(`${PACKAGE_REFERENCE} ${version}.exe`);
    if (!setupEntry || setupEntry.sha256 !== setupSha256) {
      fail(`${channel}: Setup-Prüfsumme in der kopierten SHA256SUMS.txt weicht ab.`);
    }
  }

  table.push({ folder: options.dryRun ? `${path.relative(root, releaseDir).replace(/\\/g, '/')} (Quelle)` : `release/publish/${channel}`, files: fileCount, size: formatBytes(totalSize) });
}

if (!options.dryRun) {
  const sharedDir = path.join(publishDir, 'shared');
  removeIfExists(sharedDir);
  fs.mkdirSync(sharedDir, { recursive: true });
  let sharedSize = 0;
  for (const [name, source] of sharedSources) {
    const destination = path.join(sharedDir, name);
    copyFileChecked(source, destination);
    if (!fs.existsSync(destination)) {
      fail(`shared: Datei fehlt nach dem Kopieren: ${name}`);
      continue;
    }
    const stat = fs.lstatSync(destination);
    sharedSize += stat.size;
    manifest.push({ channel: 'shared', file: `shared/${name}`, size: stat.size, sha256: sha256File(destination) });
  }
  table.push({ folder: 'release/publish/shared', files: sharedSources.length, size: formatBytes(sharedSize) });
}

if (!options.dryRun && !errors.length) {
  manifest.sort((left, right) => left.file.localeCompare(right.file));
  const manifestPath = path.join(publishDir, 'MANIFEST.txt');
  const lines = [
    `Vita Deck ${version} - Publish-Bundle`,
    `Erstellt: ${new Date().toISOString()}`,
    `Kanaele: ${channels.join(', ')}`,
    '',
    '# Datei\tBytes\tSHA-256'
  ];
  for (const entry of manifest) lines.push(`${entry.file}\t${entry.size}\t${entry.sha256}`);
  lines.push('');
  fs.writeFileSync(manifestPath, lines.join('\n'), 'utf8');
  ok('MANIFEST.txt geschrieben', path.relative(root, manifestPath));
}

if (!errors.length) {
  ok('latest.yml signiert und gültig');
  ok('SHA256SUMS.txt signiert und gültig');
  ok('SHA-512 des Setups stimmt mit latest.yml');
  ok('SHA-256 für Setup und VPK stimmen mit SHA256SUMS.txt');
  ok(`Version ${version}`);
}

console.log('');
printTable(table);
console.log('');
for (const entry of checks) console.log(`OK   ${entry.label}${entry.detail ? ` (${entry.detail})` : ''}`);

if (errors.length) {
  console.error(`\nBundle fehlgeschlagen: ${errors.length} Fehler.`);
  for (const message of errors) console.error(`  FEHLER ${message}`);
  process.exit(1);
}

if (options.dryRun) {
  console.log('\nDry-Run: Quellen sind vollständig und konsistent. Es wurde nichts geschrieben.');
} else {
  console.log(`\nBundle bereit: ${path.relative(root, publishDir)} (Kanaele: ${channels.join(', ')})`);
  console.log('Hochladen ist nicht Teil dieses Skripts; siehe docs/PUBLISHING.md.');
}
