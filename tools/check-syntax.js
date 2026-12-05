'use strict';

/*
  Syntaxprüfung aller JavaScript-Dateien ohne zusätzliche Abhängigkeit.

  Aufruf:
    node tools/check-syntax.js
    node tools/check-syntax.js electron renderer tools

  Ergebnis:
    build/syntax-report.json
*/

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'build', 'dist', 'release', 'coverage', 'test-results', 'playwright-report']);

function parseDirs(argv) {
  const dirs = argv.filter((arg) => !arg.startsWith('--'));
  if (dirs.length) return dirs;
  return ['electron', 'renderer', 'tools'];
}

function walk(directory, output) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, output);
    else if (entry.isFile() && /\.(c?js|mjs)$/i.test(entry.name)) output.push(full);
  }
}

const dirs = parseDirs(process.argv.slice(2));
const files = [];
for (const dir of dirs) walk(path.resolve(root, dir), files);
files.sort();

const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(0, 6).join('\n');
    failures.push({ file: path.relative(root, file).replace(/\\/g, '/'), error: detail });
  }
}

const report = {
  tool: 'vita-deck-check-syntax',
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  dirs,
  checked: files.length,
  failures
};

const outPath = path.join(root, 'build', 'syntax-report.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

for (const failure of failures) {
  console.error(`FAIL ${failure.file}\n${failure.error}\n`);
}
console.log(`Syntax: ${files.length - failures.length}/${files.length} Dateien OK (${dirs.join(', ')})`);
console.log(`Bericht: ${path.relative(root, outPath).replace(/\\/g, '/')}`);
if (failures.length) process.exit(1);
