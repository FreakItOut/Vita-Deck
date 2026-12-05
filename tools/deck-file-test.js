'use strict';

const assert = require('node:assert');
const { makeDeckFile, importDeckPayload, mergeDecks } = require('../electron/deck-file');
const { defaultDeck } = require('../electron/defaults');

const deck = defaultDeck();
deck.title = 'Testdeck';
deck.pages[0].buttons[0].favorite = true;
const file = makeDeckFile(deck);
assert.equal(file.format, 'vitadeck-deck');
assert.equal(file.deck.title, 'Testdeck');
const imported = importDeckPayload(JSON.stringify(file));
assert.equal(imported.ok, true);
assert.equal(imported.summary.pages, deck.pages.length);
assert.equal(imported.deck.pages[0].buttons[0].favorite, true);
const raw = importDeckPayload(JSON.stringify(deck));
assert.equal(raw.ok, true);
const invalid = importDeckPayload('{"foo":3}');
assert.equal(invalid.ok, false);
const broken = importDeckPayload('{nope');
assert.equal(broken.ok, false);
deck.pages[0].cols = 5;
deck.pages[0].rows = 2;
const layoutImported = importDeckPayload(JSON.stringify(makeDeckFile(deck)));
assert.equal(layoutImported.ok, true);
assert.equal(layoutImported.deck.pages[0].cols, 5);
assert.equal(layoutImported.deck.pages[0].rows, 2);
assert.equal(layoutImported.deck.pages[0].buttons.length, 10);
const grid43 = importDeckPayload(JSON.stringify({
  ...deck,
  pages: [{ id: 'page_43', name: 'Raster', cols: 4, rows: 3, buttons: new Array(12).fill({}) }]
}));
assert.equal(grid43.ok, true);
assert.equal(grid43.deck.pages[0].rows, 3);
assert.equal(grid43.deck.pages[0].buttons.length, 12);
console.log('Deck-Datei: Export/Import/Favoriten OK');

/* ---------------------------------------------------------------------------
 * Deck-Merge: drei Wege, Konflikte und Strategien.
 * ------------------------------------------------------------------------- */

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makePage(id, name) {
  return {
    id,
    name,
    cols: 4,
    rows: 2,
    buttons: Array.from({ length: 8 }, (_, index) => ({
      id: `${id}_b${index}`,
      label: `${name} ${index + 1}`,
      sub: '',
      icon: 'bolt',
      color: '#e11b22',
      op: 'stat',
      target: 'summary',
      method: 'GET',
      paramType: 'auto',
      dryRun: false,
      confirm: false,
      wide: false,
      favorite: false,
      badgeMode: 'auto',
      badgeKey: '',
      badgeText: ''
    }))
  };
}

function makeDeck(title) {
  return {
    version: 2,
    title: title || 'Merge-Test',
    refreshSeconds: 12,
    lowPower: false,
    autoPage: false,
    pages: [makePage('page_a', 'Seite A'), makePage('page_b', 'Seite B')]
  };
}

// 1) Identische Stände: keine Änderung, keine Konflikte.
{
  const base = makeDeck();
  const current = clone(base);
  const incoming = clone(base);
  const result = mergeDecks(base, current, incoming, { strategy: 'manual' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.summary.pages, 2);
  assert.equal(result.summary.buttons, 16);
  assert.equal(result.summary.addedPages, 0);
  assert.equal(result.summary.removedPages, 0);
  assert.equal(result.summary.changedPages, 0);
  assert.deepEqual(result.deck, base);
  assert.equal(result.summary.baseUsed, true);
  assert.equal(result.summary.strategy, 'manual');
}

// 2) Nur lokal geändert: Import übernimmt die lokale Änderung, kein Konflikt.
{
  const base = makeDeck();
  const current = clone(base);
  current.title = 'Lokaler Titel';
  current.pages[0].name = 'Lokal A';
  current.pages[0].buttons[0].label = 'Lokale Taste';
  const incoming = clone(base);
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.deck.title, 'Lokaler Titel');
  assert.equal(result.deck.pages[0].name, 'Lokal A');
  assert.equal(result.deck.pages[0].buttons[0].label, 'Lokale Taste');
  // Summary beschreibt, was der Merge gegenüber dem lokalen Stand ändert.
  assert.equal(result.summary.changedPages, 0);
  assert.equal(result.summary.changedButtons, 0);
}

// 3) Nur importseitig geändert: Änderung wird übernommen.
{
  const base = makeDeck();
  const current = clone(base);
  const incoming = clone(base);
  incoming.pages[1].name = 'Import B';
  incoming.pages[1].buttons[3].label = 'Import-Taste';
  const result = mergeDecks(base, current, incoming, { strategy: 'current' });
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.deck.pages[1].name, 'Import B');
  assert.equal(result.deck.pages[1].buttons[3].label, 'Import-Taste');
  assert.equal(result.summary.changedPages, 1);
  assert.equal(result.summary.changedButtons, 1);
}

// 4) Beide Seiten ändern dieselbe Taste: Konflikt, Strategie entscheidet.
{
  const base = makeDeck();
  const current = clone(base);
  current.pages[0].buttons[2].label = 'Lokal';
  const incoming = clone(base);
  incoming.pages[0].buttons[2].label = 'Import';
  const pageId = base.pages[0].id;
  const buttonId = base.pages[0].buttons[2].id;

  const toIncoming = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(toIncoming.ok, true);
  assert.equal(toIncoming.conflicts.length, 1);
  const conflict = toIncoming.conflicts[0];
  assert.equal(conflict.pageId, pageId);
  assert.equal(conflict.buttonId, buttonId);
  assert.equal(conflict.kind, 'button-changed');
  assert.equal(conflict.resolution, 'incoming');
  assert.equal(conflict.applied, true);
  assert.equal(toIncoming.deck.pages[0].buttons[2].label, 'Import');

  const toCurrent = mergeDecks(base, current, incoming, { strategy: 'current' });
  assert.equal(toCurrent.conflicts.length, 1);
  assert.equal(toCurrent.conflicts[0].resolution, 'current');
  assert.equal(toCurrent.deck.pages[0].buttons[2].label, 'Lokal');

  const manual = mergeDecks(base, current, incoming, { strategy: 'manual' });
  assert.equal(manual.conflicts.length, 1);
  assert.equal(manual.conflicts[0].resolution, 'manual');
  assert.equal(manual.conflicts[0].applied, false);
  assert.equal(manual.deck.pages[0].buttons[2].label, 'Lokal');
  // Nicht konfliktbehaftete Teile werden auch bei manual gemischt.
  assert.equal(manual.deck.pages.filter((page) => page.id === pageId).length, 1);
}

// 4b) Beide Seiten ändern den Seitennamen: Konflikt auf Seitenebene.
{
  const base = makeDeck();
  const current = clone(base);
  current.pages[0].name = 'Lokal A';
  const incoming = clone(base);
  incoming.pages[0].name = 'Import A';
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].pageId, 'page_a');
  assert.equal(result.conflicts[0].buttonId, '');
  assert.equal(result.conflicts[0].kind, 'page-name');
  assert.equal(result.conflicts[0].field, 'name');
  assert.equal(result.deck.pages[0].name, 'Import A');
  // Ohne strategy gilt 'incoming'.
  const defaulted = mergeDecks(base, current, incoming);
  assert.equal(defaulted.summary.strategy, 'incoming');
  assert.equal(defaulted.deck.pages[0].name, 'Import A');
}

// 5) Neue Seite im Import wird angehängt.
{
  const base = makeDeck();
  const current = clone(base);
  const incoming = clone(base);
  incoming.pages.push(makePage('page_neu', 'Neu'));
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.summary.addedPages, 1);
  assert.equal(result.summary.addedButtons, 8);
  assert.equal(result.deck.pages.length, 3);
  assert.equal(result.deck.pages[2].id, 'page_neu');
  assert.equal(result.deck.pages[2].buttons.length, 8);
}

// 6) Gelöschte Seite im Import: lokal unverändert -> gelöscht.
{
  const base = makeDeck();
  const current = clone(base);
  const incoming = clone(base);
  incoming.pages = incoming.pages.filter((page) => page.id !== 'page_b');
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.summary.removedPages, 1);
  assert.equal(result.summary.removedButtons, 8);
  assert.deepEqual(result.deck.pages.map((page) => page.id), ['page_a']);
}

// 6b) Gelöschte Seite im Import, aber lokal geändert -> Konflikt.
{
  const base = makeDeck();
  const current = clone(base);
  current.pages[1].name = 'Lokal geändert';
  const incoming = clone(base);
  incoming.pages = incoming.pages.filter((page) => page.id !== 'page_b');
  const toCurrent = mergeDecks(base, current, incoming, { strategy: 'current' });
  assert.equal(toCurrent.conflicts.length, 1);
  assert.equal(toCurrent.conflicts[0].kind, 'page-deleted');
  assert.equal(toCurrent.conflicts[0].pageId, 'page_b');
  assert.equal(toCurrent.conflicts[0].buttonId, '');
  assert.equal(toCurrent.deck.pages.length, 2);

  const toIncoming = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(toIncoming.conflicts.length, 1);
  assert.equal(toIncoming.deck.pages.length, 1);
}

// 7) Ohne Basis: gleiche id mit unterschiedlichem Inhalt ist ein Konflikt.
{
  const current = makeDeck('A');
  const incoming = makeDeck('B');
  incoming.pages[0].name = 'Anders';
  const result = mergeDecks(null, current, incoming, { strategy: 'manual' });
  assert.equal(result.ok, true);
  assert.equal(result.summary.baseUsed, false);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].kind, 'page-added');
  assert.equal(result.conflicts[0].pageId, 'page_a');
  assert.equal(result.deck.title, 'A');
  assert.equal(result.deck.pages[0].name, 'Seite A');
}

// 8) onlyPages: nicht gewählte Seiten bleiben exakt lokal.
{
  const base = makeDeck();
  const current = clone(base);
  current.pages[0].buttons[0].label = 'Lokal';
  const incoming = clone(base);
  incoming.pages[0].buttons[0].label = 'Import';
  incoming.pages[1].name = 'Import B';
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming', onlyPages: ['page_b'] });
  assert.deepEqual(result.summary.onlyPages, ['page_b']);
  assert.equal(result.deck.pages[0].buttons[0].label, 'Lokal');
  assert.equal(result.deck.pages[1].name, 'Import B');
}

// 9) Neue Taste auf beiden Seiten -> Konflikt.
{
  const base = makeDeck();
  const current = clone(base);
  current.pages[0].buttons.push({ ...makePage('page_x', 'X').buttons[0], id: 'b_doppelt', label: 'Lokal' });
  const incoming = clone(base);
  incoming.pages[0].buttons.push({ ...makePage('page_x', 'X').buttons[0], id: 'b_doppelt', label: 'Import' });
  const result = mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].kind, 'button-added');
  assert.equal(result.conflicts[0].buttonId, 'b_doppelt');
  assert.equal(result.deck.pages[0].buttons.some((button) => button.label === 'Import'), true);
}

// 10) Ungültige Eingaben und Strategie werden abgelehnt; Eingaben bleiben unverändert.
{
  const base = makeDeck();
  const current = clone(base);
  const incoming = clone(base);
  const before = JSON.stringify(current);
  assert.equal(mergeDecks(base, current, null, {}).ok, false);
  assert.equal(mergeDecks(base, { pages: 'nein' }, incoming, {}).ok, false);
  assert.equal(mergeDecks(base, current, incoming, { strategy: 'chaos' }).ok, false);
  mergeDecks(base, current, incoming, { strategy: 'incoming' });
  assert.equal(JSON.stringify(current), before, 'Merge darf lokales Deck nicht verändern');
}

console.log('Deck-Merge: identisch, einseitig, Konflikt, neue/gelöschte Seite, manual, onlyPages OK');
