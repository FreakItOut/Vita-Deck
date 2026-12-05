'use strict';

/*
 * Prüft lokal, ob das Publish-Bundle für ein GitHub-Release bereit ist.
 *
 * Kein Netzwerkzugriff, keine gh-Aufrufe, keine Schreibzugriffe.
 * Geprüft wird release/publish/ (oder --publish-dir):
 *   - alle 20 Bundle-Dateien vorhanden und nicht leer
 *   - latest.yml in stable/ und beta/ identisch (sonst ist ein Kanal veraltet)
 *   - latest.yml.sig mit dem ausgelieferten Public Key gültig
 *   - path/files[].url existieren im Kanalordner mit exakter Größe
 *   - SHA-512 des Setups stimmt mit latest.yml
 *   - SHA256SUMS.txt und dessen Signatur stimmen
 *   - MANIFEST.txt nennt jede Datei mit passender Größe und SHA-256
 *   - package.json == latest.yml == MANIFEST.txt-Kopf
 *   - Git: Arbeitsbaum sauber, Tag v<version> noch frei, release/ nicht getrackt
 *
 * Aufruf:
 *   node tools/check-gh-release.js
 *   node tools/check-gh-release.js --json
 *   node tools/check-gh-release.js --publish-dir <verzeichnis>
 *   node tools/check-gh-release.js --skip-git
 *   node tools/check-gh-release.js --help
 *
 * Exit-Code 1, sobald ein Blocker gefunden wird. Hinweise (z. B. ein bereits
 * vorhandener Tag) ändern den Exit-Code nicht.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { verifyUpdateSignature } = require('../electron/update-signature');

const root = path.resolve(__dirname, '..');
const CHANNELS = ['stable', 'beta'];
const SETUP_PREFIX = 'release/Vita Deck Setup';
const SHARED_FILES = [
  'dist/VitaDeck.vpk',
  'dist/streamdeck/VitaDeck.streamDeckPlugin',
  'README.md',
  'README.en.md',
  'CHANGELOG.md',
  'VERIFICATION.md',
  'LICENSE'
];

const checks = [];
const files = [];
const hints = [];
const hashCache = new Map();

function record(label, ok, detail = '') {
  checks.push({ label, status: ok ? 'ok' : 'fail', detail });
  return Boolean(ok);
}

function fail(label, detail = '') {
  return record(label, false, detail);
}

function hint(label, detail = '') {
  hints.push({ label, detail });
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
  const options = { json: false, skipGit: false, publishDir: '', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--skip-git') {
      options.skipGit = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--publish-dir') {
      const value = argv[index + 1];
      if (!value) {
        console.error('FEHLER --publish-dir benötigt einen Pfad.');
        process.exit(1);
      }
      options.publishDir = value;
      index += 1;
    } else if (arg.startsWith('--publish-dir=')) {
      options.publishDir = arg.slice('--publish-dir='.length);
    } else {
      console.error(`FEHLER Unbekanntes Argument: ${arg}`);
      process.exit(1);
    }
  }
  return options;
}

function hashFile(file, algorithm) {
  const key = `${algorithm}\0${file}`;
  if (hashCache.has(key)) return hashCache.get(key);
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
  const digest = hash.digest(algorithm === 'sha512' ? 'base64' : 'hex');
  const value = algorithm === 'sha512' ? digest : digest.toUpperCase();
  hashCache.set(key, value);
  return value;
}

function sha256(file) {
  return hashFile(file, 'sha256');
}

function sha512(file) {
  return hashFile(file, 'sha512');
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

function formatMiB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function shortenList(items, limit = 5) {
  if (items.length <= limit) return items.join(', ');
  return `${items.slice(0, limit).join(', ')} … (+${items.length - limit})`;
}

function printTable(headers, rows) {
  const widths = headers.map((header, index) =>
    Math.max(String(header).length, ...rows.map((row) => String(row[index]).length)));
  const line = (cells) => cells
    .map((cell, index) => String(cell).padEnd(widths[index]))
    .join('  ');
  console.log(line(headers));
  console.log(line(widths.map((width) => '-'.repeat(width))));
  for (const row of rows) console.log(line(row));
}

function buildExpected(version) {
  const setup = `Vita Deck Setup ${version}.exe`;
  const channelFiles = [
    'latest.yml',
    'latest.yml.sig',
    'SHA256SUMS.txt',
    'SHA256SUMS.txt.sig',
    setup,
    `${setup}.blockmap`
  ];
  const expected = [];
  for (const channel of CHANNELS) {
    for (const name of channelFiles) expected.push(`${channel}/${name}`);
  }
  for (const name of SHARED_FILES) expected.push(`shared/${name}`);
  expected.push('MANIFEST.txt');
  return expected;
}

function runGit(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) {
    return {
      ok: false,
      out: '',
      err: (result.error && result.error.message) || String(result.stderr || '').trim()
    };
  }
  return { ok: true, out: String(result.stdout || '').trim(), err: '' };
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log([
    'Aufruf: node tools/check-gh-release.js [--json] [--publish-dir <pfad>] [--skip-git]',
    '',
    '  --json          Maschinenlesbare Ausgabe statt Tabelle',
    '  --publish-dir   Abweichendes Bundle-Verzeichnis (Default: release/publish)',
    '  --skip-git      Git-Prüfungen überspringen (z. B. für eine Kopie außerhalb des Repos)',
    '  --help          Diese Hilfe',
    '',
    'Prüft ausschließlich lokal, ohne Netzwerk und ohne gh-Aufrufe.'
  ].join('\n'));
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '');
const tag = `v${version}`;
const publishDir = options.publishDir
  ? path.resolve(root, options.publishDir)
  : path.join(root, 'release', 'publish');
const publishLabel = path.relative(root, publishDir).replace(/\\/g, '/') || '.';
const expected = buildExpected(version);

let stableVersion = '';
let betaVersion = '';
let manifestVersion = '';

if (!fs.existsSync(publishDir)) {
  fail('Bundle-Verzeichnis', `fehlt: ${publishLabel}`);
} else {
  const missing = [];
  for (const relative of expected) {
    const file = path.join(publishDir, relative);
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch {
      missing.push(relative);
      continue;
    }
    if (!stat.isFile()) {
      missing.push(`${relative} (keine reguläre Datei)`);
      continue;
    }
    if (stat.size === 0) {
      missing.push(`${relative} (leer)`);
      continue;
    }
    files.push({ path: relative, bytes: stat.size });
  }
  record('Bundle-Dateien vollständig', missing.length === 0,
    `${files.length}/${expected.length} vorhanden und nicht leer${missing.length ? `; fehlt: ${shortenList(missing)}` : ''}`);

  const expectedSet = new Set(expected);
  const extra = walkFiles(publishDir).filter((relative) => !expectedSet.has(relative));
  if (extra.length) {
    hint('Zusätzliche Dateien im Bundle', `${shortenList(extra)} – gehören sie zum Build?`);
  }

  // ---- Kanalordner: latest.yml, Signatur, Setup, Prüfsummen ----
  function checkChannel(channel) {
    const directory = path.join(publishDir, channel);
    const latestFile = path.join(directory, 'latest.yml');
    if (!fs.existsSync(latestFile)) return '';
    const text = fs.readFileSync(latestFile, 'utf8');
    const data = parseLatestYml(text);

    record(`latest.yml Version (${channel})`, data.version === version,
      data.version === version ? data.version : `${data.version || '(keine)'} statt ${version}`);

    const signatureFile = `${latestFile}.sig`;
    if (!fs.existsSync(signatureFile) || !fs.readFileSync(signatureFile, 'utf8').trim()) {
      fail(`latest.yml.sig (${channel})`, 'fehlt oder ist leer');
    } else {
      const valid = verifyUpdateSignature(text, fs.readFileSync(signatureFile, 'utf8'));
      record(`latest.yml.sig gültig (${channel})`, valid, valid ? '' : 'Signatur passt nicht zum Inhalt');
    }

    const problems = [];
    if (!data.files.length) problems.push('keine files-Einträge');
    for (const entry of data.files) {
      if (!entry.url) {
        problems.push('files-Eintrag ohne url');
        continue;
      }
      if (path.basename(entry.url) !== entry.url) {
        problems.push(`Pfad außerhalb des Kanalordners: ${entry.url}`);
        continue;
      }
      const referenced = path.join(directory, entry.url);
      if (!fs.existsSync(referenced)) {
        problems.push(`fehlt: ${entry.url}`);
        continue;
      }
      if (entry.size && sizeOf(referenced) !== Number(entry.size)) {
        problems.push(`${entry.url}: ${sizeOf(referenced)} statt ${entry.size} Bytes`);
      }
      if (entry.sha512 && sha512(referenced) !== entry.sha512) {
        problems.push(`${entry.url}: SHA-512 weicht ab`);
      }
    }

    const setupName = `Vita Deck Setup ${version}.exe`;
    const setupFile = path.join(directory, setupName);
    const setupEntry = data.files.find((entry) => entry.url === setupName);
    if (!data.path) {
      problems.push('path fehlt');
    } else if (path.basename(data.path) !== data.path) {
      problems.push(`path außerhalb des Kanalordners: ${data.path}`);
    } else if (!fs.existsSync(path.join(directory, data.path))) {
      problems.push(`path fehlt: ${data.path}`);
    }
    if (!data.sha512) problems.push('sha512 fehlt');

    record(`latest.yml-Verweise (${channel})`, problems.length === 0,
      problems.length ? shortenList(problems) :
        `${data.files.length} ${data.files.length === 1 ? 'Verweis' : 'Verweise'} geprüft`);

    if (setupEntry && fs.existsSync(setupFile)) {
      const actualSize = sizeOf(setupFile);
      const sizeOk = Number(setupEntry.size) === actualSize;
      record(`Setup-Größe (${channel})`, sizeOk,
        sizeOk ? formatBytes(actualSize) : `${formatBytes(actualSize)} statt ${setupEntry.size}`);
      const hashOk = sha512(setupFile) === data.sha512 &&
        (!setupEntry.sha512 || sha512(setupFile) === setupEntry.sha512);
      record(`SHA-512 Setup (${channel})`, hashOk, hashOk ? 'stimmt mit latest.yml' : 'weicht von latest.yml ab');
    } else {
      fail(`Setup (${channel})`, `${setupName} oder Eintrag in latest.yml fehlt`);
    }

    const sumsFile = path.join(directory, 'SHA256SUMS.txt');
    const sumsSigFile = `${sumsFile}.sig`;
    if (!fs.existsSync(sumsFile)) {
      fail(`SHA256SUMS.txt (${channel})`, 'fehlt');
    } else {
      const sumsText = fs.readFileSync(sumsFile, 'utf8');
      if (!fs.existsSync(sumsSigFile) || !fs.readFileSync(sumsSigFile, 'utf8').trim()) {
        fail(`SHA256SUMS.txt.sig (${channel})`, 'fehlt oder ist leer');
      } else {
        const valid = verifyUpdateSignature(sumsText, fs.readFileSync(sumsSigFile, 'utf8'));
        record(`SHA256SUMS.txt.sig gültig (${channel})`, valid,
          valid ? '' : 'Signatur passt nicht zum Inhalt');
      }
      const entry = parseChecksums(sumsText).get(`${SETUP_PREFIX} ${version}.exe`);
      if (!entry) {
        fail(`SHA256SUMS.txt Eintrag (${channel})`, `kein Eintrag für ${SETUP_PREFIX} ${version}.exe`);
      } else if (fs.existsSync(setupFile)) {
        const hashOk = entry.sha256 === sha256(setupFile) && entry.size === sizeOf(setupFile);
        record(`SHA-256 Setup laut SHA256SUMS (${channel})`, hashOk,
          hashOk ? '' : 'SHA-256 oder Größe weicht ab');
      }
    }
    return data.version;
  }

  stableVersion = checkChannel('stable');
  betaVersion = checkChannel('beta');

  const stableLatest = path.join(publishDir, 'stable', 'latest.yml');
  const betaLatest = path.join(publishDir, 'beta', 'latest.yml');
  if (fs.existsSync(stableLatest) && fs.existsSync(betaLatest)) {
    const same = sha256(stableLatest) === sha256(betaLatest);
    record('Kanäle identisch (latest.yml)', same,
      same ? 'stable und beta zeigen denselben Feed' : 'stable und beta unterscheiden sich – ein Kanal ist veraltet');
  }

  // ---- MANIFEST.txt ----
  const manifestFile = path.join(publishDir, 'MANIFEST.txt');
  if (!fs.existsSync(manifestFile)) {
    fail('MANIFEST.txt', 'fehlt');
  } else {
    const text = fs.readFileSync(manifestFile, 'utf8');
    const header = (text.split(/\r?\n/)[0] || '').trim();
    const headerMatch = /^Vita Deck (\S+) - Publish-Bundle$/.exec(header);
    manifestVersion = headerMatch ? headerMatch[1] : '';
    record('MANIFEST.txt-Kopf', manifestVersion === version,
      manifestVersion ? `Version ${manifestVersion}` : `unlesbar: ${header.slice(0, 60)}`);

    const entries = new Map();
    for (const line of text.split(/\r?\n/)) {
      const match = /^(.+?)\t(\d+)\t([0-9A-Fa-f]{64})\s*$/.exec(line);
      if (match) entries.set(match[1].replace(/\\/g, '/'), {
        size: Number(match[2]),
        sha256: match[3].toUpperCase()
      });
    }

    const problems = [];
    if (!entries.size) problems.push('keine Einträge');
    for (const [relative, info] of entries) {
      const file = path.join(publishDir, relative);
      if (!fs.existsSync(file)) {
        problems.push(`fehlt: ${relative}`);
        continue;
      }
      if (sizeOf(file) !== info.size) {
        problems.push(`${relative}: ${sizeOf(file)} statt ${info.size} Bytes`);
      } else if (sha256(file) !== info.sha256) {
        problems.push(`${relative}: SHA-256 weicht ab`);
      }
    }
    record('MANIFEST.txt-Prüfsummen', problems.length === 0,
      problems.length ? shortenList(problems) : `${entries.size} Dateien geprüft`);

    const manifestSet = new Set(entries.keys());
    const expectedSetForManifest = new Set(expected.filter((relative) => relative !== 'MANIFEST.txt'));
    const notInManifest = [...expectedSetForManifest].filter((relative) => !manifestSet.has(relative));
    const notInBundle = [...manifestSet].filter((relative) => !expectedSetForManifest.has(relative));
    const coverageOk = notInManifest.length === 0 && notInBundle.length === 0;
    let detail = `${manifestSet.size} Einträge`;
    if (!coverageOk) {
      const parts = [];
      if (notInManifest.length) parts.push(`nicht im MANIFEST: ${shortenList(notInManifest)}`);
      if (notInBundle.length) parts.push(`nicht im Bundle: ${shortenList(notInBundle)}`);
      detail = parts.join('; ');
    }
    record('MANIFEST.txt-Abdeckung', coverageOk, detail);
  }

  // ---- Versionskonsistenz ----
  const versions = [
    ['package.json', version],
    ['stable/latest.yml', stableVersion],
    ['beta/latest.yml', betaVersion],
    ['MANIFEST.txt', manifestVersion]
  ];
  const inconsistent = versions.filter(([, value]) => value !== version);
  record('Versionskonsistenz', inconsistent.length === 0,
    inconsistent.length ? shortenList(inconsistent.map(([name, value]) => `${name}=${value || '(leer)'}`)) : version);

  // GitHub speichert Assets ohne Ordner. stable/ und beta/ haben sechs gleiche
  // Dateinamen; ein einzelnes Release kann sie nur einmal vergeben.
  const byName = new Map();
  for (const relative of expected) {
    if (relative === 'MANIFEST.txt') continue;
    const name = path.basename(relative);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(relative);
  }
  const duplicates = [...byName.entries()].filter(([, list]) => list.length > 1);
  if (duplicates.length) {
    hint('GitHub-Assets sind flach',
      `${duplicates.length} Dateinamen doppelt (z. B. ${duplicates[0][0]}); stable/ und beta/ nicht in dasselbe Release legen – siehe docs/PUBLISHING.md.`);
  }
}

// ---- Git-Zustand ----
if (options.skipGit) {
  hint('Git-Prüfungen übersprungen', '--skip-git gesetzt');
} else {
  const inside = runGit(['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.out !== 'true') {
    fail('Git-Repository', inside.err || 'kein Git-Arbeitsbaum');
  } else {
    const status = runGit(['status', '--porcelain']);
    const statusLines = status.ok ? status.out.split(/\r?\n/).filter(Boolean) : [];
    record('Git-Arbeitsbaum sauber', status.ok && statusLines.length === 0,
      statusLines.length ? `${statusLines.length} offene Änderung(en): ${shortenList(statusLines, 3)}` :
        (status.ok ? 'keine offenen Änderungen' : status.err));

    const tagResult = runGit(['tag', '-l', tag]);
    if (tagResult.ok && tagResult.out) {
      hint('Tag existiert bereits', `${tag} ist bereits gesetzt – vermutlich wurde das Release schon angelegt.`);
    } else {
      record(`Tag ${tag} frei`, true, 'noch kein Tag mit dieser Version');
    }

    const tracked = runGit(['ls-files', 'release']);
    const trackedLines = tracked.ok ? tracked.out.split(/\r?\n/).filter(Boolean) : [];
    record('release/ nicht getrackt', tracked.ok && trackedLines.length === 0,
      trackedLines.length ? `${trackedLines.length} getrackte Datei(en): ${shortenList(trackedLines, 3)}` :
        (tracked.ok ? 'keine Build-Artefakte im Index' : tracked.err));

    const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
    const head = runGit(['rev-parse', '--short', 'HEAD']);
    if (branch.ok && head.ok) {
      record('Git-Stand', true, `${branch.out} @ ${head.out}`);
    }

    const remote = runGit(['remote', '-v']);
    if (remote.ok && !remote.out) {
      hint('Kein Git-Remote', 'Vor git push origin … ein Remote anlegen (siehe docs/PUBLISHING.md, Schritt A.1).');
    }
  }
}

// ---- Ausgabe ----
const blockers = checks.filter((entry) => entry.status === 'fail');
const totalBytes = files.reduce((sum, entry) => sum + entry.bytes, 0);
const ready = blockers.length === 0;

if (options.json) {
  const payload = {
    tool: 'vita-deck-check-gh-release',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    version,
    tag,
    publishDir: publishLabel,
    ready,
    totals: { files: files.length, expectedFiles: expected.length, bytes: totalBytes },
    files,
    checks,
    blockers: blockers.map((entry) => ({
      label: entry.label,
      detail: entry.detail
    })),
    hints
  };
  console.log(JSON.stringify(payload, null, 2));
  process.exit(ready ? 0 : 1);
}

console.log('GitHub-Release-Prüfung (lokal, ohne Netzwerk)');
console.log(`Version ${version} · Bundle ${publishLabel}`);
console.log('');

if (files.length) {
  console.log(`Bundle-Dateien (${files.length}/${expected.length}, ${formatMiB(totalBytes)})`);
  const rows = files.map((entry) => [entry.path, formatBytes(entry.bytes)]);
  printTable(['Datei', 'Bytes'], rows);
  console.log('');
}

printTable(['Prüfung', 'Status', 'Detail'],
  checks.map((entry) => [entry.label, entry.status === 'ok' ? 'OK' : 'FAIL', entry.detail]));

if (hints.length) {
  console.log('');
  console.log('Hinweise (kein Blocker):');
  for (const entry of hints) {
    console.log(`  HINWEIS ${entry.label}${entry.detail ? `: ${entry.detail}` : ''}`);
  }
}

if (ready) {
  console.log('');
  console.log(`Bereit für "gh release create ${tag}": ${files.length} Dateien, ${formatMiB(totalBytes)}.`);
  console.log('Es wurde nichts geprüft, hochgeladen oder verändert (kein Netzwerk, keine gh-Aufrufe).');
  process.exit(0);
}

console.error('');
console.error(`NICHT BEREIT: ${blockers.length} Blocker.`);
for (const entry of blockers) {
  console.error(`  BLOCKER ${entry.label}${entry.detail ? `: ${entry.detail}` : ''}`);
}
process.exit(1);
