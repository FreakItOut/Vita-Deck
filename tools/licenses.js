'use strict';

/*
  Einfacher Lizenz-Scanner ohne zusätzliche Abhängigkeit.

  Quelle ist package-lock.json (lockfileVersion 3). Fehlt dort eine
  Lizenzangabe, wird node_modules/<paket>/package.json gelesen.

  Aufruf:
    node tools/licenses.js
    node tools/licenses.js --production-only
    node tools/licenses.js --fail-on-unknown --fail-on-copyleft

  Ergebnis:
    build/licenses.json  – vollständige, maschinenlesbare Liste
    build/licenses.md    – Übersicht für Menschen
*/

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = {
    outDir: 'build',
    json: '',
    markdown: '',
    productionOnly: false,
    failOnUnknown: false,
    failOnCopyleft: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
    if (arg === '--out-dir' || arg.startsWith('--out-dir=')) {
      options.outDir = value;
      if (!arg.includes('=')) i += 1;
    } else if (arg === '--json' || arg.startsWith('--json=')) {
      options.json = value;
      if (!arg.includes('=')) i += 1;
    } else if (arg === '--markdown' || arg.startsWith('--markdown=')) {
      options.markdown = value;
      if (!arg.includes('=')) i += 1;
    } else if (arg === '--production-only') {
      options.productionOnly = true;
    } else if (arg === '--fail-on-unknown') {
      options.failOnUnknown = true;
    } else if (arg === '--fail-on-copyleft') {
      options.failOnCopyleft = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('node tools/licenses.js [--out-dir build] [--json pfad] [--markdown pfad] [--production-only] [--fail-on-unknown] [--fail-on-copyleft]');
      process.exit(0);
    }
  }
  if (!options.json) options.json = path.join(options.outDir, 'licenses.json');
  if (!options.markdown) options.markdown = path.join(options.outDir, 'licenses.md');
  return options;
}

const options = parseArgs(process.argv.slice(2));

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function packageNameFromPath(key) {
  const marker = 'node_modules/';
  const index = key.lastIndexOf(marker);
  return index === -1 ? key : key.slice(index + marker.length);
}

function normalizeLicense(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeLicense(entry)).filter(Boolean).join(' OR ');
  }
  if (typeof value === 'object') {
    return String(value.type || value.name || value.id || '').trim();
  }
  return '';
}

function licenseFromInstalled(packageName) {
  const file = path.join(root, 'node_modules', packageName, 'package.json');
  if (!fs.existsSync(file)) return '';
  try {
    const installed = readJson(file);
    return normalizeLicense(installed.license || installed.licenses);
  } catch {
    return '';
  }
}

function isUnknown(license) {
  return !license || /^UNKNOWN$|^UNLICENSED$|^SEE LICENSE IN/i.test(license);
}

const COPYLEFT = /\b(A?GPL|LGPL|MPL|EPL|CDDL|OSL|SSPL|CC-BY-SA)\b/i;

const lockFile = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockFile)) {
  console.error('package-lock.json fehlt. Zuerst "npm install" ausführen.');
  process.exit(2);
}

const lock = readJson(lockFile);
const rootPackage = readJson(path.join(root, 'package.json'));
const entries = Object.entries(lock.packages || {}).filter(([key]) => key !== '');

const packages = [];
for (const [key, entry] of entries) {
  if (!entry || entry.link) continue;
  const name = packageNameFromPath(key);
  const license = normalizeLicense(entry.license) || licenseFromInstalled(name);
  const production = entry.dev !== true;
  packages.push({
    name,
    version: entry.version || '0.0.0',
    license: license || 'UNKNOWN',
    production,
    optional: Boolean(entry.optional),
    dev: entry.dev === true,
    path: key,
    resolved: entry.resolved || ''
  });
}

packages.sort((a, b) => (a.name === b.name ? a.path.localeCompare(b.path) : a.name.localeCompare(b.name)));

const visible = options.productionOnly ? packages.filter((entry) => entry.production) : packages;

const summary = new Map();
for (const entry of visible) {
  const bucket = summary.get(entry.license) || { license: entry.license, production: 0, development: 0, total: 0 };
  if (entry.production) bucket.production += 1;
  else bucket.development += 1;
  bucket.total += 1;
  summary.set(entry.license, bucket);
}

const licenseRows = [...summary.values()].sort((a, b) => b.total - a.total || a.license.localeCompare(b.license));
const unknown = visible.filter((entry) => isUnknown(entry.license));
const copyleft = visible.filter((entry) => COPYLEFT.test(entry.license));
const productionUnknown = unknown.filter((entry) => entry.production);
const productionCopyleft = copyleft.filter((entry) => entry.production);

const report = {
  tool: 'vita-deck-licenses',
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  source: path.relative(root, lockFile).replace(/\\/g, '/'),
  package: {
    name: rootPackage.name,
    version: rootPackage.version,
    license: normalizeLicense(rootPackage.license) || 'UNKNOWN'
  },
  filter: options.productionOnly ? 'production' : 'all',
  counts: {
    total: visible.length,
    production: visible.filter((entry) => entry.production).length,
    development: visible.filter((entry) => !entry.production).length,
    optional: visible.filter((entry) => entry.optional).length,
    unknown: unknown.length,
    copyleft: copyleft.length
  },
  licenses: licenseRows,
  flags: {
    unknown: unknown.map((entry) => `${entry.name}@${entry.version}`),
    copyleft: copyleft.map((entry) => `${entry.name}@${entry.version} (${entry.license})`)
  },
  packages: visible.map((entry) => ({
    name: entry.name,
    version: entry.version,
    license: entry.license,
    scope: entry.production ? (entry.optional ? 'optional' : 'required') : 'excluded',
    dev: entry.dev
  }))
};

function renderMarkdown(data) {
  const lines = [];
  lines.push('# Lizenzbericht');
  lines.push('');
  lines.push(`Erzeugt: ${data.generatedAt}`);
  lines.push('');
  lines.push(`Paket: \`${data.package.name}@${data.package.version}\` (${data.package.license})`);
  lines.push('');
  lines.push(`Pakete: **${data.counts.total}** · Produktion **${data.counts.production}** · Entwicklung **${data.counts.development}** · optional **${data.counts.optional}**`);
  lines.push('');
  lines.push('## Übersicht');
  lines.push('');
  lines.push('| Lizenz | Produktion | Entwicklung | Gesamt |');
  lines.push('|---|---:|---:|---:|');
  for (const row of data.licenses) {
    lines.push(`| ${row.license.replace(/\|/g, '\\|')} | ${row.production} | ${row.development} | ${row.total} |`);
  }
  lines.push('');
  lines.push('## Produktionspakete');
  lines.push('');
  lines.push('| Paket | Version | Lizenz | Umfang |');
  lines.push('|---|---|---|---|');
  for (const entry of data.packages.filter((item) => item.scope !== 'excluded')) {
    lines.push(`| ${entry.name} | ${entry.version} | ${entry.license} | ${entry.scope} |`);
  }
  lines.push('');
  lines.push('## Prüfhinweise');
  lines.push('');
  if (!data.flags.unknown.length && !data.flags.copyleft.length) {
    lines.push('Keine unbekannten oder auffälligen Lizenzen.');
  } else {
    if (data.flags.unknown.length) {
      lines.push(`- Unbekannt/prüfen (${data.flags.unknown.length}): ${data.flags.unknown.join(', ')}`);
    }
    if (data.flags.copyleft.length) {
      lines.push(`- Copyleft/Review (${data.flags.copyleft.length}): ${data.flags.copyleft.join(', ')}`);
    }
  }
  lines.push('');
  lines.push('_Automatisch erzeugt von `tools/licenses.js`; keine Rechtsberatung._');
  lines.push('');
  return lines.join('\n');
}

const jsonPath = path.resolve(root, options.json);
const markdownPath = path.resolve(root, options.markdown);
fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
fs.mkdirSync(path.dirname(markdownPath), { recursive: true });
fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
fs.writeFileSync(markdownPath, renderMarkdown(report));

console.log(`Lizenzen: ${report.counts.total} Pakete (${report.counts.production} Produktion, ${report.counts.development} Entwicklung)`);
console.log(`Unbekannt: ${report.counts.unknown} · Copyleft/Review: ${report.counts.copyleft}`);
console.log(`JSON:     ${path.relative(root, jsonPath).replace(/\\/g, '/')}`);
console.log(`Markdown: ${path.relative(root, markdownPath).replace(/\\/g, '/')}`);

let failed = false;
if (options.failOnUnknown && productionUnknown.length) {
  console.error(`\nProduktionspakete ohne klare Lizenz: ${productionUnknown.map((entry) => entry.name).join(', ')}`);
  failed = true;
}
if (options.failOnCopyleft && productionCopyleft.length) {
  console.error(`\nCopyleft in Produktionspaketen: ${productionCopyleft.map((entry) => entry.name).join(', ')}`);
  failed = true;
}
if (failed) process.exit(1);
