'use strict';

/*
 * Mock für die lokale Stream-Deck-API des Destiny 2 Tools.
 * Dient zum Testen von Vita Deck ohne laufendes Destiny 2 Tool.
 *
 *   npm run mock
 *
 * Token: 0123456789abcdef0123456789abcdef
 * Port:  7331
 */

const http = require('node:http');

const DEFAULT_TOKEN = '0123456789abcdef0123456789abcdef';
const CLASSES = [
  { id: 'char_titan', classType: 0, light: 2017 },
  { id: 'char_hunter', classType: 1, light: 2014 },
  { id: 'char_warlock', classType: 2, light: 2019 }
];

const LOADOUTS = [
  { id: 'lo_solar_titan', name: 'Solar Titan · Raid', classType: 0, items: 10 },
  { id: 'lo_void_hunter', name: 'Void Hunter · GM', classType: 1, items: 10 },
  { id: 'lo_arc_warlock', name: 'Arc Warlock · Solo', classType: 2, items: 10 },
  { id: 'lo_strand_titan', name: 'Strand Titan · DPS', classType: 0, items: 10 }
];

const XUR_ITEMS = [
  { name: 'Gjallarhorn', seller: 'Xûr', owned: true },
  { name: 'Heart of Inmost Light', seller: 'Xûr', owned: false },
  { name: 'Orpheus Rig', seller: 'Xûr', owned: false },
  { name: 'Crown of Tempests', seller: 'Xûr', owned: true },
  { name: 'Hawkmoon', seller: 'Xûr', owned: false }
];

const LOADOUT_ITEMS = [
  { name: 'Conditional Finality', bucket: 1498876634, rarity: 'exotic', owned: true, icon: 'weapon' },
  { name: 'Zaouli\'s Bane', bucket: 2465295065, rarity: 'legendary', owned: false, icon: 'weapon' },
  { name: 'Apex Predator', bucket: 953998645, rarity: 'legendary', owned: true, icon: 'weapon' },
  { name: 'Helm of the Deep', bucket: 3448274439, rarity: 'legendary', owned: true, icon: 'armor' },
  { name: 'Grips of the Deep', bucket: 3551918588, rarity: 'legendary', owned: false },
  { name: 'Plate of the Deep', bucket: 14239492, rarity: 'legendary', owned: true },
  { name: 'Greaves of the Deep', bucket: 20886954, rarity: 'legendary', owned: true },
  { name: 'Mark of the Deep', bucket: 1585787867, rarity: 'legendary', owned: true },
  { name: 'Bump in the Night', bucket: 953998645, rarity: 'legendary', owned: true },
  { name: 'Forbearance', bucket: 2465295065, rarity: 'legendary', owned: true }
];

function loadoutDetail(id) {
  const base = LOADOUTS.find((entry) => String(entry.id) === String(id || ''));
  if (!base) return { ok: false, error: 'Loadout nicht gefunden.' };
  return {
    ok: true,
    loadout: {
      id: base.id,
      name: base.name,
      classType: base.classType,
      characterId: 'char_titan',
      folder: 'Endgame',
      tags: ['Raid', 'DPS'],
      items: LOADOUT_ITEMS,
      mods: [
        { hash: 101, name: 'Harmonic Resonance' },
        { hash: 102, name: 'Font of Might' },
        { hash: 103, name: 'Bossing' }
      ],
      artifactPerks: [
        { hash: 201, name: 'Solar Fulmination' },
        { hash: 202, name: 'Singeing' }
      ]
    }
  };
}

function now() {
  return Date.now();
}

function dailyReset() {
  const date = new Date();
  date.setUTCHours(17, 0, 0, 0);
  if (date.getTime() <= Date.now()) date.setUTCDate(date.getUTCDate() + 1);
  return date.getTime();
}

function weeklyReset() {
  const date = new Date();
  const day = date.getUTCDay();
  const daysUntilTuesday = (2 - day + 7) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + daysUntilTuesday);
  date.setUTCHours(17, 0, 0, 0);
  return date.getTime();
}

function createPayloads(readOnly = false) {
  const fetchedAt = now();
  const summary = {
    ok: true,
    player: 'FreakItOut#4812',
    resetAt: dailyReset(),
    weeklyResetAt: weeklyReset(),
    postmaster: 7,
    vault: 1042,
    godrolls: 12,
    checklistOpen: 3,
    xurActive: true,
    fetchedAt
  };
  const status = {
    ok: true,
    player: 'FreakItOut#4812',
    characters: CLASSES,
    fetchedAt,
    offline: false
  };
  const inventory = {
    ok: true,
    vault: 1042,
    backpack: 218,
    equipped: 30,
    postmaster: 7,
    godrolls: 12,
    fetchedAt
  };
  const weekly = {
    ok: true,
    resetAt: weeklyReset(),
    xurActive: true,
    xurItems: XUR_ITEMS.length,
    player: 'FreakItOut#4812'
  };
  const xur = { ok: true, active: true, items: XUR_ITEMS };
  const priorities = {
    ok: true,
    tasks: [
      { kind: 'postmaster', title: 'Poststelle leeren (7)', severity: 'medium' },
      { kind: 'godrolls', title: '12 Godrolls im Inventar', severity: 'low' },
      { kind: 'checklist', title: '3 offene Checklisten-Punkte', severity: 'low' }
    ]
  };
  const loadouts = {
    ok: true,
    loadouts: LOADOUTS
  };
  const checklist = {
    ok: true,
    week: 'Woche 12',
    total: 9,
    open: 3,
    done: 6,
    items: [
      { id: 'c1', text: 'Wochenchallenges', done: false, group: 'weekly', repeat: 'weekly', char: '' },
      { id: 'c2', text: 'Raid abschließen', done: false, group: 'own', repeat: 'weekly', char: '' },
      { id: 'c3', text: 'Xûr besuchen', done: false, group: 'own', repeat: 'weekly', char: '' },
      { id: 'c4', text: 'GMs abschließen', done: true, group: 'weekly', repeat: 'weekly', char: '' }
    ]
  };
  const materials = {
    ok: true,
    fetchedAt,
    items: [
      { hash: 1, name: 'Legendäre Splitter', quantity: 4210, typeName: 'Währung' },
      { hash: 2, name: 'Glanz', quantity: 1875, typeName: 'Währung' },
      { hash: 3, name: 'Aufwertungsmodule', quantity: 34, typeName: 'Material' },
      { hash: 4, name: 'Prismen', quantity: 7, typeName: 'Material' }
    ]
  };
  const postmaster = {
    ok: true,
    total: 7,
    characters: [
      { characterId: 'char_titan', count: 4, items: [{ name: 'Adept Waffe', typeName: 'Waffe' }, { name: 'Rüstung', typeName: 'Rüstung' }] },
      { characterId: 'char_hunter', count: 2, items: [{ name: 'Engramm', typeName: 'Engramm' }] },
      { characterId: 'char_warlock', count: 1, items: [{ name: 'Material', typeName: 'Material' }] }
    ]
  };
  const reset = {
    ok: true,
    now: fetchedAt,
    dailyResetAt: dailyReset(),
    weeklyResetAt: weeklyReset(),
    xurActive: true
  };
  const version = {
    ok: true,
    app: 'Destiny 2 Tool by FreakItOut',
    version: '1.1.0',
    apiVersion: 1,
    port: 7331,
    readOnly: readOnly === true,
    platform: 'win32'
  };
  const commands = {
    ok: true,
    tokenRequired: true,
    actions: [
      { method: 'GET', path: '/action/view', params: { view: 'overview|builds|week|collection|vendor' } },
      { method: 'GET', path: '/action/loadout', params: { id: 'Loadout-ID' } },
      { method: 'GET', path: '/action/loadout/missing', params: { id: 'Loadout-ID' } },
      { method: 'GET', path: '/action/checklist/toggle', params: { id: 'Punkt-ID' } },
      { method: 'GET', path: '/action/checklist/add', params: { text: 'Neuer Punkt' } },
      { method: 'GET', path: '/action/checklist/reset' },
      { method: 'GET', path: '/action/overlay' },
      { method: 'GET', path: '/action/mini' },
      { method: 'GET', path: '/action/game/launch' }
    ]
  };
  const activities = {
    ok: true,
    fetchedAt,
    activities: {
      char_titan: { hash: 101, name: 'Der Glaskammer', modeHash: 4, modeName: 'Raid', playlistHash: 0, startedAt: new Date(fetchedAt - 3600000).toISOString() },
      char_hunter: { hash: 102, name: 'Nightfall: Der Wächter', modeHash: 46, modeName: 'Nightfall', playlistHash: 0, startedAt: new Date(fetchedAt - 1200000).toISOString() },
      char_warlock: { hash: 103, name: 'Prüfungsraum', modeHash: 84, modeName: 'Prüfung', playlistHash: 0, startedAt: new Date(fetchedAt - 600000).toISOString() }
    }
  };
  const nightfall = {
    ok: true,
    activity: 'Nightfall: Der Wächter',
    items: [{
      hash: 102,
      name: 'Nightfall: Der Wächter',
      milestone: 'Weekly Nightfall',
      modifiers: [
        { hash: 1, name: 'Eiserner', desc: 'Keine Wiederbelebungen.' },
        { hash: 2, name: 'Singende Klinge', desc: 'Solar-Schaden verstärkt.' },
        { hash: 3, name: 'Champions: Barriere', desc: 'Barriere-Champions.' }
      ]
    }],
    fetchedAt
  };
  const season = {
    ok: true,
    seasonName: 'Saison der Verlorenen',
    completed: 2,
    fetchedAt,
    items: [
      { hash: 1, name: 'Wöchentliche Herausforderung', progress: 1, completion: 1, complete: true },
      { hash: 2, name: 'Nightfall abschließen', progress: 3, completion: 5, complete: false },
      { hash: 3, name: 'Raid abschließen', progress: 1, completion: 1, complete: true },
      { hash: 4, name: 'Waffen bauen', progress: 0, completion: 2, complete: false }
    ]
  };
  const crafting = {
    ok: true,
    fetchedAt,
    craftables: [
      { hash: 201, itemHash: 301, name: 'Ammit AR2', typeName: 'Waffe', source: 'Häkchen' },
      { hash: 202, itemHash: 302, name: 'Taipan-4fr', typeName: 'Waffe', source: 'Relikt' },
      { hash: 203, itemHash: 303, name: 'IKELOS SMG', typeName: 'Waffe', source: 'Saison' }
    ],
    recipes: [{ hash: 202, name: 'Taipan-4fr', materials: [{ name: 'Resonanz', count: 3 }] }]
  };
  const vendors = {
    ok: true,
    fetchedAt,
    wishlistOnly: true,
    total: 2,
    groups: [{
      name: 'Händler',
      vendors: [{
        hash: 2190858386,
        name: 'Xûr',
        location: 'Turm',
        total: 2,
        items: [
          { hash: 101, name: 'Gjallarhorn', typeName: 'Waffe', owned: true, wishlisted: true, godRoll: true },
          { hash: 102, name: 'Orpheus Rig', typeName: 'Rüstung', owned: false, wishlisted: true, godRoll: false }
        ]
      }]
    }]
  };
  const items = {
    ok: true,
    total: 2,
    fetchedAt,
    items: [
      { hash: 201, name: 'Ammit AR2', typeName: 'Waffe', location: 'vault', godRoll: true },
      { hash: 202, name: 'Taipan-4fr', typeName: 'Waffe', location: 'vault', nearGodRoll: true }
    ]
  };
  const itemDetail = {
    ok: true,
    location: 'vault',
    fetchedAt,
    item: {
      hash: 201,
      instanceId: 'inst-201',
      name: 'Ammit AR2',
      typeName: 'Waffe',
      icon: '/common/destiny2_content/icons/ammit-ar2.png',
      rarity: 6,
      tierType: 6,
      tierTypeName: 'Legendär',
      power: 1810,
      classType: 3,
      bucket: 1498876634,
      flavor: 'Omolon-Präzisions-Automatikgewehr.',
      description: 'Ein verlässliches Automatikgewehr mit hoher Stabilität.',
      perks: [
        { hash: 11, n: 'Kugelumlenkung', p: 'Lauf', god: true },
        { hash: 12, n: 'Vorratsraum', p: 'Magazin', god: true },
        { hash: 13, n: 'Überladung', p: 'Trait', god: true },
        { hash: 14, n: 'Ruhige Hand', p: 'Trait', god: false }
      ],
      stats: [
        { hash: 1, label: 'Reichweite', value: 65 },
        { hash: 2, label: 'Stabilität', value: 48 },
        { hash: 3, label: 'Handhabung', value: 52 },
        { hash: 4, label: 'Nachladen', value: 44 },
        { hash: 5, label: 'Zielerfassung', value: 70 }
      ],
      godRoll: true,
      nearGodRoll: false,
      wishlisted: true,
      godNotes: 'PvE · 4/4 Perks',
      godSource: 'DIM Wishlist',
      godOptions: ['Kugelumlenkung', 'Vorratsraum', 'Überladung'],
      godPerks: [11, 12, 13],
      godTags: ['PvE']
    }
  };
  return { summary, status, inventory, weekly, xur, priorities, loadouts, checklist, materials, postmaster, reset, version, commands, activities, nightfall, season, crafting, vendors, items, itemDetail };
}

function createMockServer(options = {}) {
  const token = options.token || DEFAULT_TOKEN;
  const port = Number(options.port) || 7331;
  const host = options.host || '127.0.0.1';
  const actions = [];
  const requests = [];
  let rateLimitedOnce = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${host}:${port}`);
    const queryToken = String(url.searchParams.get('token') || '');
    const headerToken = String(req.headers['x-d2-token'] || '');
    const provided = queryToken || headerToken;
    requests.push({ path: url.pathname, queryToken: Boolean(queryToken), headerToken: Boolean(headerToken) });
    const send = (status, body, contentType = 'application/json; charset=utf-8') => {
      const payload = contentType.startsWith('text/')
        ? Buffer.from(String(body), 'utf8')
        : Buffer.from(JSON.stringify(body), 'utf8');
      res.writeHead(status, { 'Content-Type': contentType, 'Content-Length': payload.length });
      res.end(payload);
    };
    if (url.pathname === '/health') {
      send(200, { ok: true, running: true });
      return;
    }
    if (options.rateLimitOnce && !rateLimitedOnce && url.pathname === '/summary') {
      rateLimitedOnce = true;
      res.setHeader('Retry-After', '0');
      send(429, { ok: false, error: 'Rate limit.' });
      return;
    }
    if (options.requireHeaderOnly && queryToken) {
      send(401, { ok: false, error: 'Token nur im Header erlaubt.' });
      return;
    }
    if (options.requireHmac) {
      const timestamp = Number(req.headers['x-d2-timestamp'] || 0);
      const signature = String(req.headers['x-d2-signature'] || '');
      if (!timestamp || !signature || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 120) {
        send(401, { ok: false, error: 'HMAC-Signatur fehlt.', code: 'hmac_required' });
        return;
      }
      const params = [];
      for (const [key, value] of url.searchParams || []) {
        if (['token', 'sig', 'exp'].includes(key)) continue;
        params.push([key, value]);
      }
      params.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      const query = params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
      const payload = `${req.method.toUpperCase()}\n${url.pathname}\n${query}\n${timestamp}`;
      const expected = require('node:crypto').createHmac('sha256', token).update(payload).digest('hex');
      if (signature !== expected) {
        send(401, { ok: false, error: 'HMAC-Signatur ungültig.', code: 'hmac_invalid' });
        return;
      }
    }
    if (provided !== token) {
      send(401, { ok: false, error: 'Token ungültig.' });
      return;
    }
    const payloads = createPayloads(options.readOnly === true);
    if (url.pathname === '/summary' || url.pathname === '/dashboard') return send(200, payloads.summary);
    if (url.pathname === '/status') return send(200, payloads.status);
    if (url.pathname === '/inventory') return send(200, payloads.inventory);
    if (url.pathname === '/weekly') return send(200, payloads.weekly);
    if (url.pathname === '/xur') return send(200, payloads.xur);
    if (url.pathname === '/priorities') return send(200, payloads.priorities);
    if (url.pathname === '/loadouts') return send(200, payloads.loadouts);
    if (url.pathname === '/loadout') return send(200, loadoutDetail(url.searchParams.get('id')));
    if (url.pathname === '/checklist') return send(200, payloads.checklist);
    if (url.pathname === '/materials' || url.pathname === '/currencies') return send(200, payloads.materials);
    if (url.pathname === '/postmaster') return send(200, payloads.postmaster);
    if (url.pathname === '/reset') return send(200, payloads.reset);
    if (url.pathname === '/version') return send(200, payloads.version);
    if (url.pathname === '/commands') return send(200, payloads.commands);
    if (url.pathname === '/openapi.yaml') {
      const { D2_ALL_PATHS } = require('../electron/d2-paths');
      const extra = ['/action/focus-mode', '/inventory/transfers'];
      const lines = ['openapi: 3.0.3', 'info:', '  title: Destiny 2 Tool (Mock)', '  version: 1.5.0', 'paths:'];
      for (const path of [...D2_ALL_PATHS, ...extra]) {
        lines.push(`  ${path}:`, '    get:', '      summary: Mock');
      }
      return send(200, lines.join('\n'), 'text/yaml; charset=utf-8');
    }
    if (url.pathname === '/activities') return send(200, payloads.activities);
    if (url.pathname === '/nightfall') return send(200, payloads.nightfall);
    if (url.pathname === '/season') return send(200, payloads.season);
    if (url.pathname === '/crafting') return send(200, payloads.crafting);
    if (url.pathname === '/vendors') return send(200, payloads.vendors);
    if (url.pathname === '/items') return send(200, payloads.items);
    if (url.pathname === '/notes') {
      return send(200, {
        ok: true,
        notes: 'Raid am Samstag, 20:00. Loadout vorher prüfen.',
        active: 'Raid-Vorbereitung',
        notesList: [
          { id: 'n1', name: 'Raid-Vorbereitung', text: 'Mods prüfen, Ammo kaufen.' },
          { id: 'n2', name: 'Nightfall', text: 'Diese Woche: Barrier + Overload.' }
        ]
      });
    }
    if (url.pathname === '/reminders') {
      return send(200, {
        ok: true,
        reminders: [
          { id: 'r1', text: 'Xûr checken', time: '18:00', repeat: 'weekly' },
          { id: 'r2', text: 'Raid-Start', time: '20:00', repeat: 'once' }
        ]
      });
    }
    if (url.pathname === '/queue') {
      return send(200, {
        ok: true,
        bungie: { waiting: 0, requests: 42, rateLimits: 1, lastStatus: 200, last429At: 0, throttleMs: 120 },
        api: { requests: 128, errors: 1, actions: 9 }
      });
    }
    if (url.pathname === '/digest/preview') {
      return send(200, {
        ok: true,
        preview: { postmaster: 12, checklistOpen: 5, checklistMust: 2, xurActive: true, xurItems: 5, dailyResetAt: now() + 3600000, weeklyResetAt: now() + 86400000 }
      });
    }
    if (url.pathname === '/search') {
      const q = String(url.searchParams.get('q') || '').toLowerCase();
      const foundItems = (payloads.items && payloads.items.items ? payloads.items.items : [])
        .filter((item) => String(item.name || '').toLowerCase().includes(q)).slice(0, 5);
      const foundLoadouts = LOADOUTS.filter((entry) => entry.name.toLowerCase().includes(q)).slice(0, 5);
      return send(200, {
        ok: true,
        query: q,
        items: foundItems.length ? foundItems : [{ name: 'Gjallarhorn', typeName: 'Raketenwerfer' }],
        loadouts: foundLoadouts.length ? foundLoadouts.map((entry) => ({ id: entry.id, name: entry.name, items: entry.items })) : [],
        checklist: [{ id: 'c1', text: 'Nightfall abschließen', done: false, group: 'must' }]
      });
    }
    if (url.pathname === '/characters') {
      return send(200, { ok: true, characters: CLASSES, fetchedAt: now() });
    }
    if (url.pathname === '/metrics') return send(200, { ok: true, requests: 128, errors: 1, actions: 9 });
    if (url.pathname === '/metrics.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('vitadeck_requests 128\nvitadeck_errors 1\n');
      return;
    }
    if (url.pathname === '/audit') return send(200, { ok: true, entries: [] });
    if (url.pathname === '/logs') return send(200, { ok: true, lines: [] });
    if (url.pathname === '/tokens') return send(200, { ok: true, tokens: [] });
    if (url.pathname === '/changelog') return send(200, { ok: true, version: '1.5.0', changes: [] });
    if (url.pathname.startsWith('/item/')) {
      const id = decodeURIComponent(url.pathname.slice('/item/'.length));
      if (id === '201' || id === 'inst-201') return send(200, payloads.itemDetail);
      return send(404, { ok: false, error: 'Item nicht gefunden.' });
    }
    if (url.pathname.startsWith('/vendor/')) {
      return send(200, {
        ok: true,
        vendorHash: Number(url.pathname.split('/')[2]) || 0,
        vendorName: 'Xûr',
        items: payloads.vendors.groups[0].vendors[0].items,
        fetchedAt: payloads.vendors.fetchedAt
      });
    }
    if (url.pathname === '/actions') return send(200, { ok: true, actions: actions.slice(-20) });
    if (url.pathname.startsWith('/jobs/') && url.pathname.endsWith('/cancel')) {
      actions.push({ at: now(), action: 'jobs/cancel', id: url.pathname.split('/')[2] || '' });
      return send(202, { ok: true });
    }
    if (req.method === 'PATCH' && /^\/checklist\/[^/]+$/.test(url.pathname)) {
      actions.push({ at: now(), action: 'checklist/update', id: url.pathname.split('/')[2] || '' });
      return send(200, { ok: true });
    }
    if (req.method === 'POST' && (url.pathname === '/action/workflow' || url.pathname === '/action/batch')) {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        let spec = {};
        try { spec = raw ? JSON.parse(raw) : {}; } catch (error) { spec = {}; }
        const steps = Array.isArray(spec.steps) ? spec.steps : [];
        const results = steps.slice(0, 30).map((step, index) => {
          const action = String((step && step.action) || '').replace(/^\/action\//, '') || `step-${index + 1}`;
          actions.push({ at: now(), action, ...(step && step.params ? step.params : {}) });
          return { action, ok: true, status: 202 };
        });
        send(200, { ok: true, results });
      });
      return;
    }
    if (url.pathname.startsWith('/action/')) {
      const actionPath = url.pathname.slice('/action/'.length);
      const params = {};
      for (const [key, value] of url.searchParams) {
        if (key !== 'token') params[key] = value;
      }
      actions.push({ at: now(), action: actionPath, ...params });
      const result = { ok: true, ...params };
      if (actionPath === 'digest') return send(200, { ...result, sent: true, channel: 'discord' });
      if (actionPath === 'collect-postmaster') return send(200, { ...result, collected: 7 });
      return send(202, result);
    }
    send(404, { ok: false, error: 'Unbekannter Pfad.' });
  });

  return {
    token,
    port,
    server,
    actions,
    requests,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve({ port, token });
        });
      });
    },
    stop() {
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}

module.exports = { createMockServer, DEFAULT_TOKEN };

if (require.main === module) {
  const mock = createMockServer({ port: Number(process.env.PORT) || 7331 });
  mock.start().then(() => {
    console.log(`Mock Destiny 2 Tool läuft auf http://127.0.0.1:${mock.port}`);
    console.log(`Token: ${mock.token}`);
    console.log('Beenden mit Ctrl+C.');
  }).catch((error) => {
    console.error('Mock konnte nicht starten:', error.message);
    process.exit(1);
  });
  process.on('SIGINT', async () => {
    await mock.stop();
    process.exit(0);
  });
}
