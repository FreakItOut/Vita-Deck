'use strict';

const crypto = require('node:crypto');
const { cleanDeck } = require('./config-store');
const { APP_VERSION } = require('./defaults');

const MERGE_STRATEGIES = new Set(['incoming', 'current', 'manual']);
const DEFAULT_MERGE_STRATEGY = 'incoming';

function makeDeckFile(deck) {
  return {
    format: 'vitadeck-deck',
    version: 1,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    name: deck && deck.title ? String(deck.title).slice(0, 32) : 'Vita Deck',
    deck
  };
}

function importDeckPayload(text) {
  let parsed = null;
  try { parsed = JSON.parse(String(text || '')); } catch (error) {
    return { ok: false, error: 'Die Datei ist kein gültiges JSON.' };
  }
  const source = parsed && parsed.format === 'vitadeck-deck' ? parsed.deck : parsed;
  if (!source || typeof source !== 'object' || !Array.isArray(source.pages)) {
    return { ok: false, error: 'Kein Vita-Deck in dieser Datei gefunden.' };
  }
  const deck = cleanDeck(source);
  const buttons = deck.pages.reduce((sum, page) => sum + page.buttons.length, 0);
  return {
    ok: true,
    deck,
    summary: {
      name: deck.title,
      pages: deck.pages.length,
      buttons,
      format: parsed && parsed.format ? String(parsed.format) : 'deck'
    }
  };
}

/* ---------------------------------------------------------------------------
 * Drei-Wege-Zusammenführung (Deck-Merge)
 *
 * Seiten und Tasten werden über ihre id zugeordnet. Basis ist ein
 * gemeinsamer Ausgangsstand; fehlt er, gilt ein leeres Deck als Basis.
 * - Nur eine Seite hat sich geändert  -> Änderung wird übernommen.
 * - Beide Seiten haben sich geändert  -> Konflikt {pageId, buttonId, kind}.
 * - strategy 'incoming' | 'current' entscheidet den Konflikt.
 * - strategy 'manual' übernimmt keine konfliktbehaftete Änderung und
 *   liefert den Konflikt zur Bestätigung zurück.
 * ------------------------------------------------------------------------- */

function cloneValue(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

// Schlüssel-sortierte Darstellung, damit die Reihenfolge der JSON-Felder
// keinen falschen Unterschied erzeugt.
function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortValue(value[key]);
    return sorted;
  }
  return value;
}

function sameValue(a, b) {
  return JSON.stringify(sortValue(a)) === JSON.stringify(sortValue(b));
}

// Stabiler Hash über den zusammengeführten Deck-Stand. Preview liefert ihn,
// Apply lehnt eine veraltete Vorschau ab, wenn der Hash nicht mehr passt.
function deckPreviewHash(deck) {
  return crypto.createHash('sha256')
    .update(JSON.stringify(sortValue(deck || {})))
    .digest('hex');
}

function isDeckLike(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.pages);
}

function deckPageMap(deck) {
  const map = new Map();
  if (!deck) return map;
  for (const page of deck.pages) {
    if (!page || typeof page !== 'object') continue;
    const id = String(page.id || '');
    if (!id || map.has(id)) continue;
    map.set(id, page);
  }
  return map;
}

function deckButtonMap(page) {
  const map = new Map();
  if (!page || !Array.isArray(page.buttons)) return map;
  for (const button of page.buttons) {
    if (!button || typeof button !== 'object') continue;
    const id = String(button.id || '');
    if (!id || map.has(id)) continue;
    map.set(id, button);
  }
  return map;
}

function buttonId(button) {
  return button && typeof button === 'object' ? String(button.id || '') : '';
}

function buttonLabel(button) {
  return button && typeof button === 'object' ? String(button.label || '') : '';
}

// Konflikt-Auflösung. 'manual' und 'current' behalten den lokalen Stand.
function pick(strategy, currentValue, incomingValue) {
  return strategy === 'incoming' ? incomingValue : currentValue;
}

function makeConflict(conflict, strategy) {
  return {
    pageId: String(conflict.pageId || ''),
    buttonId: String(conflict.buttonId || ''),
    kind: String(conflict.kind || 'conflict'),
    field: String(conflict.field || ''),
    label: String(conflict.label || ''),
    resolution: strategy,
    applied: strategy !== 'manual'
  };
}

function mergeButtons(basePage, currentPage, incomingPage, strategy, addConflict) {
  const baseButtons = basePage && Array.isArray(basePage.buttons) ? basePage.buttons : [];
  const currentButtons = Array.isArray(currentPage.buttons) ? currentPage.buttons : [];
  const incomingButtons = Array.isArray(incomingPage.buttons) ? incomingPage.buttons : [];
  const baseMap = deckButtonMap(basePage);
  const currentMap = deckButtonMap(currentPage);
  const incomingMap = deckButtonMap(incomingPage);
  const pageId = String(currentPage.id || '');

  const order = [];
  const seen = new Set();
  const addId = (button) => {
    const id = buttonId(button);
    if (!id || seen.has(id)) return;
    seen.add(id);
    order.push(id);
  };
  currentButtons.forEach(addId);
  incomingButtons.forEach(addId);
  baseButtons.forEach(addId);

  // id -> Tastenobjekt | null (gelöscht)
  const resolved = new Map();
  for (const id of order) {
    const base = baseMap.get(id);
    const current = currentMap.get(id);
    const incoming = incomingMap.get(id);

    if (base && current && incoming) {
      if (sameValue(current, base)) {
        resolved.set(id, sameValue(incoming, base) ? current : cloneValue(incoming));
        continue;
      }
      if (sameValue(incoming, base) || sameValue(current, incoming)) {
        resolved.set(id, current);
        continue;
      }
      addConflict({
        pageId,
        buttonId: id,
        kind: 'button-changed',
        label: buttonLabel(current) || buttonLabel(incoming)
      });
      resolved.set(id, cloneValue(pick(strategy, current, incoming)));
      continue;
    }

    if (current && incoming) {
      // Ohne Basis: in beiden vorhanden, aber unbekannter Ausgangsstand.
      if (sameValue(current, incoming)) {
        resolved.set(id, current);
        continue;
      }
      addConflict({
        pageId,
        buttonId: id,
        kind: 'button-added',
        label: buttonLabel(current) || buttonLabel(incoming)
      });
      resolved.set(id, cloneValue(pick(strategy, current, incoming)));
      continue;
    }

    if (current && !incoming) {
      if (!base) {
        resolved.set(id, current);
        continue;
      }
      if (sameValue(current, base)) {
        resolved.set(id, null);
        continue;
      }
      addConflict({
        pageId,
        buttonId: id,
        kind: 'button-deleted',
        label: buttonLabel(current)
      });
      resolved.set(id, strategy === 'incoming' ? null : current);
      continue;
    }

    if (!current && incoming) {
      if (!base) {
        resolved.set(id, cloneValue(incoming));
        continue;
      }
      if (sameValue(incoming, base)) {
        resolved.set(id, null);
        continue;
      }
      addConflict({
        pageId,
        buttonId: id,
        kind: 'button-deleted',
        label: buttonLabel(incoming)
      });
      resolved.set(id, strategy === 'incoming' ? cloneValue(incoming) : null);
      continue;
    }

    // In beiden Seiten gelöscht.
    resolved.set(id, null);
  }

  const merged = [];
  // 1) Positionen des lokalen Decks beibehalten.
  for (const button of currentButtons) {
    const id = buttonId(button);
    if (!id || !resolved.has(id)) continue;
    const value = resolved.get(id);
    resolved.delete(id);
    if (value) merged.push(cloneValue(value));
  }
  // 2) Neue bzw. wiederhergestellte Tasten an ihrer Import-Position einfügen.
  incomingButtons.forEach((button, index) => {
    const id = buttonId(button);
    if (!id || !resolved.has(id)) return;
    const value = resolved.get(id);
    resolved.delete(id);
    if (!value) return;
    merged.splice(Math.min(index, merged.length), 0, cloneValue(value));
  });
  return merged;
}

function mergePage(basePage, currentPage, incomingPage, strategy, addConflict) {
  const page = cloneValue(currentPage);
  const pageId = String(currentPage.id || '');
  for (const field of ['name', 'cols', 'rows']) {
    const base = basePage[field];
    const current = currentPage[field];
    const incoming = incomingPage[field];
    if (sameValue(current, incoming) || sameValue(incoming, base)) continue;
    if (sameValue(current, base)) {
      page[field] = cloneValue(incoming);
      continue;
    }
    addConflict({ pageId, buttonId: '', kind: `page-${field}`, field });
    page[field] = cloneValue(pick(strategy, current, incoming));
  }
  page.buttons = mergeButtons(basePage, currentPage, incomingPage, strategy, addConflict);
  return page;
}

function summarizeDeck(deck) {
  const pages = Array.isArray(deck && deck.pages) ? deck.pages : [];
  return pages.reduce((sum, page) => (
    sum + (page && Array.isArray(page.buttons) ? page.buttons.length : 0)
  ), 0);
}

function diffDeck(currentDeck, mergedDeck) {
  const currentPages = deckPageMap(currentDeck);
  const mergedPages = deckPageMap(mergedDeck);
  const summary = {
    addedPages: 0,
    removedPages: 0,
    changedPages: 0,
    addedButtons: 0,
    removedButtons: 0,
    changedButtons: 0
  };

  for (const [id, page] of mergedPages) {
    const source = currentPages.get(id);
    if (!source) {
      summary.addedPages += 1;
      summary.addedButtons += Array.isArray(page.buttons) ? page.buttons.length : 0;
      continue;
    }
    const sourceButtons = deckButtonMap(source);
    const mergedButtons = deckButtonMap(page);
    let pageChanged = !sameValue(
      { name: source.name, cols: source.cols, rows: source.rows },
      { name: page.name, cols: page.cols, rows: page.rows }
    );
    for (const [buttonIdValue, button] of mergedButtons) {
      if (!sourceButtons.has(buttonIdValue)) {
        summary.addedButtons += 1;
        pageChanged = true;
      } else if (!sameValue(button, sourceButtons.get(buttonIdValue))) {
        summary.changedButtons += 1;
        pageChanged = true;
      }
    }
    for (const sourceId of sourceButtons.keys()) {
      if (!mergedButtons.has(sourceId)) {
        summary.removedButtons += 1;
        pageChanged = true;
      }
    }
    if (pageChanged) summary.changedPages += 1;
  }

  for (const [id, page] of currentPages) {
    if (mergedPages.has(id)) continue;
    summary.removedPages += 1;
    summary.removedButtons += Array.isArray(page.buttons) ? page.buttons.length : 0;
  }
  return summary;
}

/**
 * Führt drei Deck-Stände zusammen.
 *
 * @param {object|null} baseDeck Gemeinsamer Ausgangsstand (optional).
 * @param {object} currentDeck Lokaler Stand.
 * @param {object} incomingDeck Zu importierender Stand.
 * @param {{strategy?: 'incoming'|'current'|'manual', onlyPages?: string[]}} [options]
 * @returns {{ok: boolean, deck?: object, conflicts: Array, summary?: object, error?: string}}
 */
function mergeDecks(baseDeck, currentDeck, incomingDeck, options = {}) {
  const settings = options && typeof options === 'object' ? options : {};
  const strategy = settings.strategy == null || settings.strategy === ''
    ? DEFAULT_MERGE_STRATEGY
    : String(settings.strategy);
  if (!MERGE_STRATEGIES.has(strategy)) {
    return { ok: false, conflicts: [], error: `Unbekannte Merge-Strategie: ${strategy}` };
  }
  if (!isDeckLike(currentDeck)) {
    return { ok: false, conflicts: [], error: 'Aktuelles Deck fehlt oder ist ungültig.' };
  }
  if (!isDeckLike(incomingDeck)) {
    return { ok: false, conflicts: [], error: 'Import-Deck fehlt oder ist ungültig.' };
  }
  if (baseDeck != null && !isDeckLike(baseDeck)) {
    return { ok: false, conflicts: [], error: 'Ausgangsstand (base) ist kein gültiges Deck.' };
  }

  const onlyPages = Array.isArray(settings.onlyPages)
    ? new Set(settings.onlyPages.map((entry) => String(entry || '')).filter(Boolean))
    : null;
  const useOnlyPages = Boolean(onlyPages && onlyPages.size);

  const base = baseDeck || { pages: [] };
  const basePages = deckPageMap(base);
  const currentPages = deckPageMap(currentDeck);
  const incomingPages = deckPageMap(incomingDeck);

  const conflicts = [];
  const addConflict = (conflict) => conflicts.push(makeConflict(conflict, strategy));
  // id -> Seite | null
  const resolvedPages = new Map();

  const order = [];
  const seen = new Set();
  const addPageId = (id) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    order.push(id);
  };
  currentDeck.pages.forEach((page) => addPageId(String(page && page.id || '')));
  incomingDeck.pages.forEach((page) => addPageId(String(page && page.id || '')));
  base.pages.forEach((page) => addPageId(String(page && page.id || '')));

  for (const id of order) {
    const basePage = basePages.get(id);
    const currentPage = currentPages.get(id);
    const incomingPage = incomingPages.get(id);

    if (useOnlyPages && !onlyPages.has(id)) {
      if (currentPage) resolvedPages.set(id, cloneValue(currentPage));
      continue;
    }

    if (basePage && currentPage && incomingPage) {
      resolvedPages.set(id, mergePage(basePage, currentPage, incomingPage, strategy, addConflict));
      continue;
    }

    if (!basePage && currentPage && incomingPage) {
      if (sameValue(currentPage, incomingPage)) {
        resolvedPages.set(id, cloneValue(currentPage));
        continue;
      }
      addConflict({ pageId: id, kind: 'page-added' });
      resolvedPages.set(id, cloneValue(pick(strategy, currentPage, incomingPage)));
      continue;
    }

    if (currentPage && !incomingPage) {
      if (!basePage) {
        // Nur lokal vorhanden: bleibt unangetastet.
        resolvedPages.set(id, cloneValue(currentPage));
        continue;
      }
      if (sameValue(currentPage, basePage)) {
        resolvedPages.set(id, null);
        continue;
      }
      addConflict({ pageId: id, kind: 'page-deleted' });
      resolvedPages.set(id, strategy === 'incoming' ? null : cloneValue(currentPage));
      continue;
    }

    if (!currentPage && incomingPage) {
      if (!basePage) {
        resolvedPages.set(id, cloneValue(incomingPage));
        continue;
      }
      if (sameValue(incomingPage, basePage)) {
        resolvedPages.set(id, null);
        continue;
      }
      addConflict({ pageId: id, kind: 'page-deleted' });
      resolvedPages.set(id, strategy === 'incoming' ? cloneValue(incomingPage) : null);
      continue;
    }

    // In beiden Ständen nicht mehr vorhanden.
    resolvedPages.set(id, null);
  }

  const mergedPages = [];
  const placed = new Set();
  for (const page of currentDeck.pages) {
    const id = String(page && page.id || '');
    if (!id || placed.has(id) || !resolvedPages.has(id)) continue;
    const value = resolvedPages.get(id);
    placed.add(id);
    if (value) mergedPages.push(cloneValue(value));
  }
  incomingDeck.pages.forEach((page, index) => {
    const id = String(page && page.id || '');
    if (!id || placed.has(id) || !resolvedPages.has(id)) return;
    const value = resolvedPages.get(id);
    placed.add(id);
    if (!value) return;
    mergedPages.splice(Math.min(index, mergedPages.length), 0, cloneValue(value));
  });

  const deck = cloneValue(currentDeck);
  // Deckweite Felder (Titel, Raster, Theme …) nur mischen, wenn alle Seiten
  // übernommen werden. Bei onlyPages bleiben sie bewusst lokal.
  if (!useOnlyPages) {
    const fieldKeys = new Set([
      ...Object.keys(base),
      ...Object.keys(currentDeck),
      ...Object.keys(incomingDeck)
    ]);
    for (const key of fieldKeys) {
      if (key === 'pages') continue;
      const baseValue = base[key];
      const currentValue = currentDeck[key];
      const incomingValue = incomingDeck[key];
      if (sameValue(currentValue, incomingValue) || sameValue(incomingValue, baseValue)) continue;
      if (sameValue(currentValue, baseValue)) {
        deck[key] = cloneValue(incomingValue);
        continue;
      }
      deck[key] = cloneValue(pick(strategy, currentValue, incomingValue));
    }
  }
  deck.pages = mergedPages;

  const diff = diffDeck(currentDeck, deck);
  return {
    ok: true,
    deck,
    previewHash: deckPreviewHash(deck),
    conflicts,
    summary: {
      strategy,
      baseUsed: baseDeck != null,
      onlyPages: useOnlyPages ? [...onlyPages] : [],
      title: String(deck.title || ''),
      pages: mergedPages.length,
      buttons: summarizeDeck(deck),
      conflicts: conflicts.length,
      ...diff
    }
  };
}

module.exports = { makeDeckFile, importDeckPayload, mergeDecks, deckPreviewHash };
