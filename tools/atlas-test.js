'use strict';

/* Prüft Atlas-Größe und die generierte Icon-Namensliste. */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const atlas = fs.readFileSync(path.join(root, 'assets', 'vita', 'atlas.png'));
const header = fs.readFileSync(path.join(root, 'vita', 'src', 'atlas_icons.h'), 'utf8');

assert.equal(atlas.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'atlas.png ist eine PNG-Datei');
const width = atlas.readUInt32BE(16);
const height = atlas.readUInt32BE(20);
assert.equal(width, 512, 'Atlasbreite ist 512');
assert.equal(height % 64, 0, 'Atlas-Höhe ist ein Vielfaches von 64');

const count = Number((header.match(/#define VD_ATLAS_COUNT (\d+)/) || [])[1]);
const builtin = Number((header.match(/#define VD_ATLAS_BUILTIN (\d+)/) || [])[1]);
const names = [...header.matchAll(/^\s+"([a-z0-9._-]+)",$/gm)].map((match) => match[1]);
assert.ok(count >= 23, `mindestens 23 Icons (sind ${count})`);
assert.equal(builtin, 23, '23 eingebaute Icons');
assert.equal(names.length, count, 'Namensliste passt zum Zähler');
assert.ok(names.includes('weapon') && names.includes('material'), 'Item-Typ-Icons vorhanden');
assert.ok(count <= (width / 64) * (height / 64), 'Atlas hat genug Plätze');

console.log(`Atlas OK: ${width}x${height}, ${count} Icons (${builtin} eingebaut).`);
