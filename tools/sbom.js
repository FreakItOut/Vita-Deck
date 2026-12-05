'use strict';

/*
  Minimale CycloneDX-ähnliche SBOM aus package-lock.json – ohne zusätzliche
  Abhängigkeit.

  Aufruf:
    node tools/sbom.js
    node tools/sbom.js --out build/sbom.cdx.json

  Ergebnis:
    build/sbom.cdx.json (CycloneDX 1.5, npm-Komponenten mit purl, Hashes,
    Lizenzen und Abhängigkeitskanten)
*/

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = { out: path.join('build', 'sbom.cdx.json') };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
    if (arg === '--out' || arg.startsWith('--out=')) {
      options.out = value;
      if (!arg.includes('=')) i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('node tools/sbom.js [--out build/sbom.cdx.json]');
      process.exit(0);
    }
  }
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

// purl: pkg:npm/%40scope/name@version bzw. pkg:npm/name@version
function purlFor(name, version) {
  const encoded = name.startsWith('@')
    ? `${encodeURIComponent(name.slice(0, name.indexOf('/')))}/${name.slice(name.indexOf('/') + 1)}`
    : encodeURIComponent(name);
  return `pkg:npm/${encoded}@${encodeURIComponent(version)}`;
}

function normalizeLicense(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map((entry) => normalizeLicense(entry)).filter(Boolean).join(' OR ');
  if (typeof value === 'object') return String(value.type || value.name || value.id || '').trim();
  return '';
}

function hashesFromIntegrity(integrity) {
  if (!integrity) return [];
  const map = { sha512: 'SHA-512', sha384: 'SHA-384', sha256: 'SHA-256', sha1: 'SHA-1' };
  const hashes = [];
  for (const token of String(integrity).trim().split(/\s+/)) {
    const dash = token.indexOf('-');
    if (dash === -1) continue;
    const algorithm = map[token.slice(0, dash).toLowerCase()];
    if (!algorithm) continue;
    try {
      const hex = Buffer.from(token.slice(dash + 1), 'base64').toString('hex');
      if (hex) hashes.push({ alg: algorithm, content: hex });
    } catch {
      /* Ungültige Integrität wird ignoriert. */
    }
  }
  return hashes;
}

function stableUuid(seed) {
  const hex = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const lock = readJson(path.join(root, 'package-lock.json'));
const pkg = readJson(path.join(root, 'package.json'));
const lockPackages = lock.packages || {};
const entries = Object.entries(lockPackages).filter(([key, entry]) => key !== '' && entry && !entry.link);

const components = new Map();
const pathVersion = new Map();

for (const [key, entry] of entries) {
  const name = packageNameFromPath(key);
  const version = entry.version || '0.0.0';
  const purl = purlFor(name, version);
  pathVersion.set(key, purl);
  if (components.has(purl)) continue;
  const license = normalizeLicense(entry.license);
  components.set(purl, {
    type: 'library',
    'bom-ref': purl,
    name,
    version,
    purl,
    scope: entry.dev === true ? 'excluded' : (entry.optional ? 'optional' : 'required'),
    ...(license ? { licenses: [{ license: { name: license } }] } : {}),
    hashes: hashesFromIntegrity(entry.integrity)
  });
}

function resolveDependency(parentKey, dependencyName) {
  const candidates = [];
  if (parentKey) candidates.push(`${parentKey}/node_modules/${dependencyName}`);
  candidates.push(`node_modules/${dependencyName}`);
  for (const candidate of candidates) {
    if (pathVersion.has(candidate)) return pathVersion.get(candidate);
  }
  for (const key of pathVersion.keys()) {
    if (key.endsWith(`/node_modules/${dependencyName}`)) return pathVersion.get(key);
  }
  return '';
}

const rootRef = purlFor(pkg.name, pkg.version);
const dependencies = [];
let unresolvedEdges = 0;

for (const [key, entry] of [['', lockPackages[''] || {}], ...entries]) {
  const parentRef = key === '' ? rootRef : pathVersion.get(key);
  if (!parentRef) continue;
  const declared = { ...(entry.dependencies || {}), ...(entry.optionalDependencies || {}) };
  const dependsOn = [];
  for (const dependencyName of Object.keys(declared)) {
    const ref = resolveDependency(key, dependencyName);
    if (ref) {
      if (ref !== parentRef && !dependsOn.includes(ref)) dependsOn.push(ref);
    } else {
      unresolvedEdges += 1;
    }
  }
  if (!dependsOn.length) continue;
  dependsOn.sort();
  const existing = dependencies.find((item) => item.ref === parentRef);
  if (existing) {
    existing.dependsOn = [...new Set([...existing.dependsOn, ...dependsOn])].sort();
  } else {
    dependencies.push({ ref: parentRef, dependsOn });
  }
}

const timestamp = process.env.SOURCE_DATE_EPOCH
  ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
  : new Date().toISOString();

const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${stableUuid(`${pkg.name}@${pkg.version}:npm-lock`)}`,
  version: 1,
  metadata: {
    timestamp,
    tools: {
      components: [{ type: 'application', name: 'vita-deck-sbom', version: pkg.version }]
    },
    component: {
      type: 'application',
      'bom-ref': rootRef,
      name: pkg.name,
      version: pkg.version,
      purl: rootRef,
      licenses: [{ license: { id: normalizeLicense(pkg.license) || 'UNKNOWN' } }]
    }
  },
  components: [...components.values()].sort((a, b) => a.purl.localeCompare(b.purl)),
  dependencies: dependencies.sort((a, b) => a.ref.localeCompare(b.ref))
};

// Minimale interne Validierung: eindeutige bom-refs und auflösbare Kanten.
const refs = new Set(bom.components.map((component) => component['bom-ref']));
refs.add(rootRef);
const brokenEdges = bom.dependencies.reduce(
  (total, item) => total + item.dependsOn.filter((ref) => !refs.has(ref)).length,
  0
);

const outPath = path.resolve(root, options.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(bom, null, 2)}\n`);

const byScope = bom.components.reduce((counts, component) => {
  counts[component.scope] = (counts[component.scope] || 0) + 1;
  return counts;
}, {});

console.log(`SBOM: ${bom.components.length} Komponenten (required ${byScope.required || 0}, optional ${byScope.optional || 0}, excluded ${byScope.excluded || 0})`);
console.log(`Kanten: ${bom.dependencies.length} · unaufgelöst: ${unresolvedEdges} · defekt: ${brokenEdges}`);
console.log(`Datei:  ${path.relative(root, outPath).replace(/\\/g, '/')}`);
if (brokenEdges) {
  console.error(`SBOM enthält ${brokenEdges} Abhängigkeitskante(n) ohne Komponente.`);
  process.exit(1);
}
