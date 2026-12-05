'use strict';

/*
 * Prüft, dass alle statischen Toast-Titel/-Meldungen und Dialogtexte
 * eine englische Übersetzung besitzen.
 */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
const start = source.indexOf('const I18N_EN');
const end = source.indexOf('function isEnglish');
if (start < 0 || end < 0) throw new Error('I18N-Block nicht gefunden.');

// isEnglish nutzt state; für den Test neutralisieren.
const sandboxSource = `${source.slice(start, end).replace('function isEnglish()', 'function isEnglish()')}
function translateText(value, english) {
  if (!english) return value;
  const key = String(value || '').trim();
  if (I18N_EN[key]) return String(value).replace(key, I18N_EN[key]);
  for (const [pattern, replacement] of I18N_RULES) {
    if (pattern.test(key)) return key.replace(pattern, replacement);
  }
  return value;
}
return { I18N_EN, I18N_RULES, translateText };`;
const { I18N_EN, translateText } = new Function(sandboxSource)();

const strings = new Set();
for (const match of source.matchAll(/toast\(\s*'((?:[^'\\]|\\.)*)'/g)) strings.add(match[1]);
for (const match of source.matchAll(/toast\(\s*"((?:[^"\\]|\\.)*)"/g)) strings.add(match[1]);
for (const match of source.matchAll(/(?:title|confirmLabel|eyebrow):\s*'((?:[^'\\]|\\.)*)'/g)) strings.add(match[1]);
for (const match of source.matchAll(/(?:title|confirmLabel|eyebrow):\s*"((?:[^"\\]|\\.)*)"/g)) strings.add(match[1]);
for (const match of source.matchAll(/(?:message|toast\([^,]+):\s*'((?:[^'\\]|\\.)*)'/g)) strings.add(match[1]);

const identity = (value) => I18N_EN[value] === value;
const ascii = (value) => /^[\x20-\x7e]*$/.test(value) && !/[äöüÄÖÜß]/.test(value);
const missing = [];
for (const value of strings) {
  if (!value.trim()) continue;
  const translated = translateText(value, true);
  if (translated !== value) continue;
  if (identity(value)) continue;
  if (ascii(value)) continue;
  missing.push(value);
}

assert.equal(missing.length, 0, `Fehlende EN-Übersetzungen (${missing.length}):\n${missing.join('\n')}`);
assert.equal(translateText('3 Seite(n) übernommen.', true), '3 page(s) imported.');
assert.equal(translateText('Gespeichert: deck.json', true), 'Saved: deck.json');
assert.equal(translateText('Icon gelöscht', true), 'Icon deleted');
assert.equal(translateText('Icon gelöscht', false), 'Icon gelöscht');

console.log(`I18N OK: ${strings.size} Texte, ${Object.keys(I18N_EN).length} Übersetzungen, ${missing.length} offen.`);
