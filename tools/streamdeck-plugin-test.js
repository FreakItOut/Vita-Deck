'use strict';

/* Statische Prüfung des Stream-Deck-Plugins (ohne Elgato-Hardware). */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'streamdeck-plugin', 'com.freakitout.vitadeck.sdPlugin');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const plugin = fs.readFileSync(path.join(dir, 'plugin.js'), 'utf8');
const inspector = fs.readFileSync(path.join(dir, 'propertyinspector', 'index.html'), 'utf8');

assert.equal(manifest.UUID, 'com.freakitout.vitadeck');
assert.ok(Array.isArray(manifest.Actions) && manifest.Actions.length >= 1);
assert.equal(manifest.Actions[0].UUID, 'com.freakitout.vitadeck.action');
assert.equal(manifest.CodePath, 'plugin.js');
assert.equal(manifest.PropertyInspectorPath, 'propertyinspector/index.html');
assert.ok(fs.existsSync(path.join(dir, 'icon.png')));
assert.match(plugin, /registerEvent|registerPlugin/);
assert.match(plugin, /\/api\/action\/custom/);
assert.match(plugin, /Sec-WebSocket-Key/);
assert.match(inspector, /connectElgatoStreamDeckSocket/);
const packaged = path.join(root, 'dist', 'streamdeck', 'VitaDeck.streamDeckPlugin');
assert.ok(fs.existsSync(packaged), 'VitaDeck.streamDeckPlugin wurde gebaut');
assert.ok(fs.statSync(packaged).size > 10000);

console.log('Stream-Deck-Plugin OK: Manifest, WebSocket, Aktion und Paket.');
