'use strict';

/* Setzt eine Demo-Konfiguration für lokale UI-Tests (nicht für den Normalbetrieb). */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defaultConfig } = require('../electron/defaults');

const directory = process.argv[2] || path.join(process.env.APPDATA || os.homedir(), 'Vita Deck');
const config = defaultConfig();
config.server.pin = '424242';
config.d2.baseUrl = 'http://127.0.0.1:7331';
config.d2.token = '0123456789abcdef0123456789abcdef';

fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(path.join(directory, 'config.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
console.log('Demo-Konfiguration geschrieben:', path.join(directory, 'config.json'));
