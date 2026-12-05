'use strict';

/*
  Prüft die Ops-Werkzeuge ohne Netzwerk und ohne VitaSDK.

  Aufruf:
    node tools/ops-tools-test.js
*/

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'build', 'ops-test');
fs.mkdirSync(outDir, { recursive: true });

let passed = 0;
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`OK   ${label}`);
  } else {
    failures.push(`${label}${detail ? ` – ${detail}` : ''}`);
    console.log(`FAIL ${label}${detail ? ` – ${detail}` : ''}`);
  }
}

function runTool(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

// 1. npm-Skripte
const pkg = readJson('package.json');
const scripts = pkg.scripts || {};
check('Skript audit:deps vorhanden', scripts['audit:deps'] === 'npm audit --omit=dev --audit-level=high', scripts['audit:deps']);
for (const name of ['licenses', 'sbom', 'health:score', 'verify:repro', 'check:syntax']) {
  check(`Skript ${name} vorhanden`, typeof scripts[name] === 'string' && scripts[name].length > 0);
}
check('test-Kette enthält test:ops', /test:ops/.test(scripts.test || ''));

// 2. Health-Score (Fixture)
const healthJson = 'build/ops-test/health.json';
const healthMd = 'build/ops-test/health.md';
const health = runTool(['tools/health-score.js', '--skip-network', '--json', healthJson, '--markdown', healthMd]);
check('health-score --skip-network läuft', health.status === 0, health.stderr.trim());
if (fs.existsSync(path.join(root, healthJson))) {
  const report = readJson(healthJson);
  check('Health-Score 0–100', Number.isFinite(report.score) && report.score >= 0 && report.score <= 100, String(report.score));
  check('Health-Modus fixture', report.mode === 'fixture');
  check('Health-Ampel gültig', ['gut', 'beobachten', 'angeschlagen', 'kritisch'].includes(report.status), report.status);
  const weight = (report.components || []).reduce((sum, item) => sum + item.weight, 0);
  check('Health-Gewichte summieren 100', weight === 100, String(weight));
  check('Health-Markdown vorhanden', fs.existsSync(path.join(root, healthMd)) && read(healthMd).includes('Health-Score'));
} else {
  check('Health-JSON geschrieben', false);
}
const healthFail = runTool(['tools/health-score.js', '--skip-network', '--fail-under', '101', '--json', healthJson, '--markdown', healthMd]);
check('health-score --fail-under greift', healthFail.status === 1, `Exit ${healthFail.status}`);

// 3. Lizenzen
const licenses = runTool(['tools/licenses.js', '--json', 'build/ops-test/licenses.json', '--markdown', 'build/ops-test/licenses.md']);
check('licenses läuft', licenses.status === 0, licenses.stderr.trim());
if (fs.existsSync(path.join(root, 'build/ops-test/licenses.json'))) {
  const report = readJson('build/ops-test/licenses.json');
  check('Lizenzbericht hat Pakete', report.counts.total > 0 && report.packages.length === report.counts.total);
  check('Lizenz-Summen stimmen', report.licenses.reduce((sum, row) => sum + row.total, 0) === report.counts.total);
  check('Produktionspakete erfasst', report.counts.production > 0);
  check('Lizenz-Markdown vorhanden', fs.existsSync(path.join(root, 'build/ops-test/licenses.md')));
}

// 4. SBOM
const sbom = runTool(['tools/sbom.js', '--out', 'build/ops-test/sbom.cdx.json']);
check('sbom läuft', sbom.status === 0, sbom.stderr.trim());
if (fs.existsSync(path.join(root, 'build/ops-test/sbom.cdx.json'))) {
  const bom = readJson('build/ops-test/sbom.cdx.json');
  check('SBOM ist CycloneDX 1.5', bom.bomFormat === 'CycloneDX' && bom.specVersion === '1.5');
  check('SBOM hat Komponenten', Array.isArray(bom.components) && bom.components.length > 0);
  const refs = new Set(bom.components.map((component) => component['bom-ref']));
  refs.add(bom.metadata.component['bom-ref']);
  check('SBOM-refs eindeutig', refs.size === bom.components.length + 1);
  const broken = bom.dependencies.reduce((sum, item) => sum + item.dependsOn.filter((ref) => !refs.has(ref)).length, 0);
  check('SBOM-Kanten auflösbar', broken === 0, `${broken} defekt`);
  check('SBOM hat Produktionsumfang', bom.components.some((component) => component.scope === 'required'));
}

// 5. Syntaxprüfung
const syntax = runTool(['tools/check-syntax.js']);
check('check-syntax läuft', syntax.status === 0, syntax.stderr.trim());
if (fs.existsSync(path.join(root, 'build/syntax-report.json'))) {
  const report = readJson('build/syntax-report.json');
  check('Keine Syntaxfehler', report.failures.length === 0 && report.checked > 0, `${report.failures.length}/${report.checked}`);
}

// 6. Workflows
const ci = read('.github/workflows/ci.yml');
check('CI-Matrix Node 20/22', /node:\s*\[20,\s*22\]/.test(ci));
for (const needle of ['npm run check:syntax', 'npm run licenses', 'npm run sbom', 'npm run --silent audit:deps', 'build/audit.json', 'upload-artifact']) {
  check(`CI enthält ${needle}`, ci.includes(needle));
}
const vita = read('.github/workflows/vita.yml');
check('Vita-Workflow hat Repro-Schalter', vita.includes('verify_repro') && vita.includes('verify-repro.ps1'));
check('Vita-Workflow ist workflow_dispatch', /workflow_dispatch:/.test(vita));

// 7. PowerShell-Skript parst (ohne Ausführung)
const parse = spawnSync('powershell', [
  '-NoProfile', '-Command',
  "$e=$null;$t=$null;[System.Management.Automation.Language.Parser]::ParseFile('" +
    path.join(root, 'tools', 'verify-repro.ps1').replace(/'/g, "''") +
    "',[ref]$t,[ref]$e)|Out-Null;if($e.Count){$e|ForEach-Object{$_.Message};exit 1}else{exit 0}"
], { encoding: 'utf8' });
check('verify-repro.ps1 parst', parse.status === 0, (parse.stdout || parse.stderr || '').trim());

console.log(`\nOps-Tests: ${passed} OK, ${failures.length} FAIL`);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
