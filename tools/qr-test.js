'use strict';

/* Prüft QR-Payload, Encoder und die Vita-Decoder-Quellen. */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const qrcode = require('qrcode-generator');

const root = path.join(__dirname, '..');
const payload = 'vitadeck://pair?host=192.168.1.10&port=7374&pin=123456';
const qr = qrcode(0, 'M');
qr.addData(payload);
qr.make();
assert.ok(qr.getModuleCount() >= 21, 'QR-Matrix hat Module');
assert.match(payload, /^vitadeck:\/\/pair\?host=[^&]+&port=\d+&pin=\d{4,8}$/);
assert.ok(fs.existsSync(path.join(root, 'renderer', 'vendor', 'qrcode.js')));
const vitaQr = fs.readFileSync(path.join(root, 'vita', 'src', 'qr.c'), 'utf8');
assert.match(vitaQr, /vd_qr_scan_pair/);
assert.match(vitaQr, /quirc_decode/);
assert.match(vitaQr, /vitadeck:\/\/pair/);
assert.ok(fs.existsSync(path.join(root, 'vita', 'src', 'quirc', 'version_db.c')));

console.log(`QR OK: Payload, Matrix ${qr.getModuleCount()}x${qr.getModuleCount()}, quirc vorhanden.`);
