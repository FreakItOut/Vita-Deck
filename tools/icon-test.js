'use strict';

/* Prüft Icon-Pfad-Sanitizing, Item-Icon-Format und den Deck-Validator. */

const assert = require('node:assert');
const { cleanIconPath } = require('../electron/icon-service');
const { cleanDeck } = require('../electron/config-store');
const { defaultDeck } = require('../electron/defaults');

const valid = '/common/destiny2_content/icons/abc123.png';
assert.equal(cleanIconPath(valid), valid);
assert.equal(cleanIconPath(`https://www.bungie.net${valid}`), valid);
assert.equal(cleanIconPath('/common/destiny2_content/icons/../secret.png'), '');
assert.equal(cleanIconPath('/etc/passwd'), '');
assert.equal(cleanIconPath('https://example.com/x.png'), '');

const deck = defaultDeck();
deck.pages[0].buttons[0].icon = 'item:9876543210';
deck.pages[0].buttons[1].icon = 'bad path!';
const cleaned = cleanDeck(deck);
assert.equal(cleaned.pages[0].buttons[0].icon, 'item:9876543210');
assert.equal(cleaned.pages[0].buttons[1].icon, 'bolt');

console.log('Icon-Pipeline OK: Pfade, Item-Hash und Deck-Validierung.');
