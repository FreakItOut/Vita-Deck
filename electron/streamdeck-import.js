'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { THEME, COLORS } = require('./defaults');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    return null;
  }
}

function findRootManifest(dir) {
  const direct = path.join(dir, 'manifest.json');
  if (fs.existsSync(direct)) return direct;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(dir, entry.name, 'manifest.json');
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

function pageDirectories(dir) {
  const result = [];
  const profiles = path.join(dir, 'Profiles');
  if (fs.existsSync(profiles)) {
    for (const entry of fs.readdirSync(profiles, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = path.join(profiles, entry.name, 'manifest.json');
      if (fs.existsSync(manifest)) result.push({ id: entry.name, manifest });
    }
  }
  const pages = path.join(dir, 'Pages');
  if (fs.existsSync(pages)) {
    for (const entry of fs.readdirSync(pages, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = path.join(pages, entry.name, 'manifest.json');
      if (fs.existsSync(manifest)) result.push({ id: entry.name, manifest });
    }
  }
  return result;
}

function actionButton(action, index, pageCount, pageIndex) {
  const source = action && typeof action === 'object' ? action : {};
  const state = Array.isArray(source.States) && source.States[0] ? source.States[0] : {};
  const label = String(state.Title || source.Name || '').replace(/\s+/g, ' ').trim().slice(0, 28);
  const uuid = String(source.UUID || source.ActionID || '');
  const settings = source.Settings && typeof source.Settings === 'object' ? source.Settings : {};
  let op = 'none';
  let target = '';
  let sub = String((source.Plugin && source.Plugin.Name) || source.Name || 'Stream Deck').slice(0, 44);
  if (/\.page\.(next|previous)$/i.test(uuid)) {
    op = 'page';
    target = String(uuid.endsWith('previous')
      ? (pageIndex + pageCount - 1) % pageCount
      : (pageIndex + 1) % pageCount);
    sub = uuid.endsWith('previous') ? 'Vorherige Seite' : 'Nächste Seite';
  } else if (/profile\.openchild$/i.test(uuid)) {
    sub = 'Stream-Deck-Ordner';
  } else if (/system\.website$/i.test(uuid) || /openurl/i.test(uuid)) {
    const url = String(settings.URL || settings.url || '');
    try {
      const parsed = new URL(url);
      if (parsed.origin === 'http://127.0.0.1:7331' || parsed.origin === 'http://localhost:7331') {
        op = 'custom';
        target = `${parsed.pathname}${parsed.search}`;
        sub = 'D2-API aus Stream Deck';
      } else {
        sub = url.slice(0, 44);
      }
    } catch (error) {
      sub = url.slice(0, 44);
    }
  }
  const icon = /postmaster|postfach/i.test(label) ? 'postmaster'
    : /xûr|xur/i.test(label) ? 'xur'
      : /loadout/i.test(label) ? 'loadout'
        : /woche|week|reset/i.test(label) ? 'week'
          : /händler|vendor/i.test(label) ? 'vendor'
            : /check/i.test(label) ? 'check'
              : /overlay/i.test(label) ? 'overlay'
                : /inventar|vault/i.test(label) ? 'vault'
                  : /seite|page/i.test(label) ? 'back'
                    : 'grid';
  return {
    id: `sd_${pageIndex + 1}_${index + 1}`,
    label: label || 'Stream Deck',
    sub,
    icon,
    color: COLORS[index % COLORS.length],
    op,
    target,
    method: 'GET',
    paramType: 'auto',
    dryRun: false,
    confirm: false,
    wide: false,
    favorite: false,
    badgeMode: 'auto',
    badgeKey: 'auto',
    badgeText: ''
  };
}

function parseStreamDeckProfile(dir) {
  const rootManifest = findRootManifest(dir);
  if (!rootManifest) throw new Error('manifest.json nicht gefunden.');
  const root = readJson(rootManifest) || {};
  const rootDir = path.dirname(rootManifest);
  const order = root && root.Pages && Array.isArray(root.Pages.Pages) ? root.Pages.Pages.map(String) : [];
  const pageDirs = pageDirectories(rootDir);
  if (!pageDirs.length) throw new Error('Keine Stream-Deck-Seiten im Profil gefunden.');
  const ordered = order.length
    ? [...order.map((id) => pageDirs.find((entry) => entry.id.toUpperCase() === id.toUpperCase())).filter(Boolean),
      ...pageDirs.filter((entry) => !order.some((id) => id.toUpperCase() === entry.id.toUpperCase()))]
    : pageDirs;
  const pages = ordered.slice(0, 8).map((page, pageIndex) => {
    const manifest = readJson(page.manifest) || {};
    const controllers = Array.isArray(manifest.Controllers) ? manifest.Controllers : [];
    const actions = controllers.find((entry) => entry && entry.Actions)?.Actions || {};
    const buttons = Array.from({ length: 8 }, (_, index) => {
      const column = index % 4;
      const row = Math.floor(index / 4);
      return actionButton(actions[`${column},${row}`], index, Math.min(ordered.length, 8), pageIndex);
    });
    return {
      id: `sd_page_${pageIndex + 1}`,
      name: String(manifest.Name || `Stream Deck ${pageIndex + 1}`).slice(0, 24),
      buttons
    };
  });
  return {
    version: 2,
    title: String(root.Name || 'Stream Deck Import').slice(0, 28),
    refreshSeconds: 12,
    lowPower: false,
    theme: { ...THEME },
    pages
  };
}

module.exports = { parseStreamDeckProfile };
