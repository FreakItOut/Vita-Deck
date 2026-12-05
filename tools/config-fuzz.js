'use strict';

/*
 * Sanitizer-Fuzz-Test: erzeugt zufällige und absichtlich kaputte
 * Konfigurationen und prüft, dass cleanConfig/cleanDeck niemals werfen
 * und immer eine verwendbare Struktur liefern.
 */

const assert = require('node:assert');
const { cleanConfig, cleanDeck } = require('../electron/config-store');

const VALUES = [null, undefined, 0, 1, -1, 3.14, '', 'x', '#ff4655', 'none', 'loadout-detail', [], {}, true, false, 'A'.repeat(600), 'ä'.repeat(120)];

function randomValue(depth = 0) {
  if (depth > 3) return VALUES[Math.floor(Math.random() * VALUES.length)];
  if (Math.random() < 0.25) {
    const array = [];
    const length = Math.floor(Math.random() * 5);
    for (let i = 0; i < length; i += 1) array.push(randomValue(depth + 1));
    return array;
  }
  if (Math.random() < 0.35) {
    const object = {};
    const keys = ['id', 'name', 'label', 'sub', 'icon', 'color', 'op', 'target', 'method', 'paramType', 'confirm', 'badgeMode', 'badgeKey', 'badgeText', 'pages', 'buttons', 'deck', 'theme'];
    const count = Math.floor(Math.random() * 6);
    for (let i = 0; i < count; i += 1) object[keys[Math.floor(Math.random() * keys.length)]] = randomValue(depth + 1);
    return object;
  }
  return VALUES[Math.floor(Math.random() * VALUES.length)];
}

let checks = 0;
for (let i = 0; i < 600; i += 1) {
  const input = randomValue();
  const config = cleanConfig(input);
  assert.equal(config.version, 4);
  assert.equal(config.deck.pages.length >= 1, true);
  assert.equal(config.deck.pages.length <= 8, true);
  assert.equal(config.deck.pages.every((page) => page.buttons.length === 8), true);
  assert.equal(config.profiles.length >= 1, true);
  assert.equal(Array.isArray(config.schedules), true);
  assert.equal(Array.isArray(config.server.allowlist), true);
  assert.equal(Array.isArray(config.server.pairAudit), true);
  assert.equal(config.deck.pages.every((page) => page.buttons.every((button) => typeof button.favorite === 'boolean')), true);
  assert.equal(config.profiles.some((profile) => profile.id === config.activeProfile), true);
  assert.equal(config.profiles.some((profile) => profile.deck === config.deck), true);
  const deck = cleanDeck(randomValue());
  assert.equal(deck.pages.length >= 1, true);
  assert.equal(deck.pages.length <= 8, true);
  assert.equal(deck.pages.every((page) => page.buttons.length === 8), true);
  checks += 1;
}

console.log(`Fuzz-Test: ${checks} Konfigurationen ohne Fehler verarbeitet.`);
