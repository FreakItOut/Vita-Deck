'use strict';

// Zentrale Standardwerte. Diese Datei ist die einzige Quelle für das
// mitgelieferte Deck, damit PC-App, Brücke und Doku dieselben Aktionen nutzen.

const { version: APP_VERSION } = require('../package.json');

const APP_NAME = 'Vita Deck';
const PROTOCOL_VERSION = 3;
const MIN_CLIENT_VERSION = '1.3.0';
const MIN_PIN_LENGTH = 6;
const MAX_PIN_LENGTH = 8;
const DEFAULT_BRIDGE_PORT = 7374;
const DISCOVERY_PORT = 7375;
const BIND_ALL = '0.0.0.0';
const DEFAULT_SCREENSHOT_RETENTION = 30;

const COLORS = {
  red: '#e11b22',
  gold: '#c9ced8',
  blue: '#aab3c2',
  violet: '#8f0f15',
  teal: '#5fe0a0',
  green: '#67e0a3',
  orange: '#e06a70',
  slate: '#707078'
};

const THEME = {
  accent: '#e11b22',
  accent2: '#c9ced8',
  bg: '#08080a',
  panel: '#131316',
  text: '#f2f3f5',
  muted: '#9a9aa2'
};

// Optionale Akzent-Paletten. Hintergrund, Panel und Schrift bleiben dunkel,
// damit das Destiny-2-Tool-Aussehen erhalten bleibt.
const THEME_PRESETS = {
  destiny: { ...THEME },
  crimson: { ...THEME },
  graphite: { ...THEME, accent: '#9aa0aa', accent2: '#e11b22' },
  silver: { ...THEME, accent: '#c9ced8', accent2: '#e11b22' },
  solar: { ...THEME, accent: '#ff7a3d', accent2: '#ffd166' },
  void: { ...THEME, accent: '#b58cff', accent2: '#7cc7ff' },
  arc: { ...THEME, accent: '#7cc7ff', accent2: '#5fe0a0' },
  stasis: { ...THEME, accent: '#8fd8ff', accent2: '#c9a6ff' },
  strand: { ...THEME, accent: '#67e0a3', accent2: '#d6ff7a' },
  daylight: { ...THEME, accent: '#c41018', accent2: '#5b6472' }
};

function button(id, label, sub, icon, color, op, target, extra) {
  return {
    id,
    label,
    sub: sub || '',
    icon: icon || 'bolt',
    color: color || COLORS.red,
    op,
    target: target || '',
    method: 'GET',
    paramType: 'auto',
    dryRun: false,
    confirm: false,
    wide: false,
    favorite: false,
    badgeMode: 'auto',
    badgeKey: '',
    badgeText: '',
    ...extra
  };
}

function defaultDeck() {
  return {
    version: 2,
    title: 'Vita Deck',
    refreshSeconds: 12,
    lowPower: false,
    autoPage: false,
    activityProfiles: {
      raid: { page: '', loadout: '', theme: '', autoLoadout: false },
      nightfall: { page: '', loadout: '', theme: '', autoLoadout: false },
      pvp: { page: '', loadout: '', theme: '', autoLoadout: false },
      dungeon: { page: '', loadout: '', theme: '', autoLoadout: false }
    },
    theme: { ...THEME },
    pages: [
      {
        id: 'page_dashboard',
        name: 'Übersicht',
        buttons: [
          button('b_postmaster', 'Poststelle', 'Einsammeln & prüfen', 'postmaster', COLORS.gold, 'stat', 'summary', { badgeKey: 'postmaster' }),
          button('b_vault', 'Tresor', 'Platz im Lager', 'vault', COLORS.blue, 'stat', 'inventory', { badgeKey: 'vault' }),
          button('b_godrolls', 'Godrolls', 'Gute Rolls im Blick', 'star', COLORS.violet, 'stat', 'inventory', { badgeKey: 'godrolls' }),
          button('b_weekly', 'Weekly', 'Reset & Xûr', 'calendar', COLORS.teal, 'stat', 'weekly', { badgeKey: 'reset' }),
          button('b_xur', 'Xûr', 'Händler-Status', 'xur', COLORS.gold, 'stat', 'xur', { badgeKey: 'xur' }),
          button('b_priorities', 'Prioritäten', 'Was jetzt zählt', 'flag', COLORS.red, 'stat', 'priorities', { badgeKey: 'tasks' }),
          button('b_loadouts', 'Loadouts', 'Gespeicherte Builds', 'loadout', COLORS.green, 'stat', 'loadouts', { badgeKey: 'loadouts' }),
          button('b_actions', 'Aktionen', 'Seite 2', 'grid', COLORS.slate, 'page', '1')
        ]
      },
      {
        id: 'page_actions',
        name: 'Aktionen',
        buttons: [
          {
            ...button('b_collect', 'Poststelle leeren', 'Sammelt alles ein', 'postmaster', COLORS.gold, 'collect-postmaster', ''),
            confirm: true
          },
          {
            ...button('b_digest', 'Weekly-Digest', 'An Discord senden', 'digest', COLORS.red, 'digest', ''),
            confirm: true
          },
          button('b_overlay', 'Overlay', 'Ein- oder ausblenden', 'overlay', COLORS.teal, 'overlay', 'toggle'),
          button('b_refresh', 'Caches leeren', 'Wunschlisten neu laden', 'refresh', COLORS.blue, 'refresh', ''),
          button('b_inventory_open', 'Inventar', 'Im Tool öffnen', 'vault', COLORS.blue, 'inventory', ''),
          button('b_postmaster_open', 'Postfach', 'Im Tool öffnen', 'postmaster', COLORS.gold, 'postmaster', ''),
          button('b_palette', 'Befehle', 'Suchen & ausführen', 'grid', COLORS.violet, 'palette', ''),
          button('b_destiny_page', 'Destiny', 'Seite 3', 'pulse', COLORS.violet, 'page', '2')
        ]
      },
      {
        id: 'page_destiny',
        name: 'Destiny',
        buttons: [
          button('b_checklist', 'Checkliste', 'Wochenfortschritt', 'check', COLORS.green, 'stat', 'checklist', { badgeKey: 'checklist' }),
          button('b_materials', 'Materialien', 'Währungen & Ressourcen', 'collection', COLORS.gold, 'stat', 'materials', { badgeKey: 'materials' }),
          button('b_postmaster_stat', 'Postfach', 'Inhalt je Charakter', 'postmaster', COLORS.blue, 'stat', 'postmaster', { badgeKey: 'postmaster' }),
          button('b_reset', 'Reset-Zeiten', 'Daily & Weekly', 'refresh', COLORS.teal, 'stat', 'reset', { badgeKey: 'reset' }),
          button('b_version', 'API-Status', 'Version & Modus', 'settings', COLORS.slate, 'stat', 'version'),
          button('b_tool_settings', 'Tool-Einstellungen', 'Direkt öffnen', 'settings', COLORS.violet, 'settings', 'overlay'),
          button('b_notes', 'Notizen', 'Raid-Callouts', 'collection', COLORS.orange, 'notes', ''),
          button('b_system_page', 'System', 'Seite 4', 'grid', COLORS.slate, 'page', '3')
        ]
      },
      {
        id: 'page_system',
        name: 'System',
        buttons: [
          button('b_mini', 'Mini-Modus', 'Tool verkleinern', 'grid', COLORS.blue, 'mini', 'toggle'),
          button('b_xur_window', 'Xûr-Fenster', 'Im Tool öffnen', 'xur', COLORS.gold, 'xur-window', ''),
          button('b_click_through', 'Maus durchlassen', 'Click-Through', 'overlay', COLORS.teal, 'click-through', ''),
          button('b_refresh_inventory', 'Inventar neu laden', 'Snapshot aktualisieren', 'refresh', COLORS.green, 'refresh-inventory', ''),
          button('b_refresh_wishlist', 'Wunschliste neu', 'Godroll-Daten', 'star', COLORS.violet, 'refresh-wishlist', ''),
          {
            ...button('b_game_launch', 'Destiny 2 starten', 'Spiel starten', 'build', COLORS.red, 'game-launch', ''),
            confirm: true
          },
          button('b_dashboard', 'Dashboard', 'Tool-Übersicht', 'pulse', COLORS.slate, 'dashboard', ''),
          button('b_back_system', 'Zurück', 'Seite 1', 'back', COLORS.slate, 'page', '0')
        ]
      },
      {
        id: 'page_checklist',
        name: 'Checkliste',
        buttons: [
          button('b_check_toggle', 'Punkt abhaken', 'Nach Text suchen', 'check', COLORS.green, 'checklist-toggle', 'Wochenchallenges', { paramType: 'text' }),
          button('b_check_add', 'Punkt hinzufügen', 'Neuer Eintrag', 'collection', COLORS.blue, 'checklist-add', 'Neuer Punkt'),
          button('b_check_reset', 'Checkliste reset', 'Woche zurücksetzen', 'refresh', COLORS.red, 'checklist-reset', '', { confirm: true }),
          button('b_check_open', 'Checkliste', 'Im Tool öffnen', 'check', COLORS.teal, 'checklist', ''),
          button('b_notes2', 'Notizen', 'Raid-Callouts', 'collection', COLORS.orange, 'notes', ''),
          button('b_xur_window2', 'Xûr-Fenster', 'Im Tool öffnen', 'xur', COLORS.gold, 'xur-window', ''),
          button('b_mini2', 'Mini-Modus', 'Tool verkleinern', 'grid', COLORS.slate, 'mini', 'toggle'),
          button('b_check_back', 'Zurück', 'Seite 1', 'back', COLORS.slate, 'page', '0')
        ]
      },
      {
        id: 'page_views',
        name: 'Ansichten',
        buttons: [
          button('b_view_overview', 'Übersicht öffnen', 'Im Destiny 2 Tool', 'pulse', COLORS.gold, 'view', 'overview'),
          button('b_view_builds', 'Builds öffnen', 'Im Destiny 2 Tool', 'build', COLORS.violet, 'view', 'builds'),
          button('b_view_week', 'Woche öffnen', 'Im Destiny 2 Tool', 'calendar', COLORS.teal, 'view', 'week'),
          button('b_view_collection', 'Sammlung', 'Im Destiny 2 Tool', 'collection', COLORS.blue, 'view', 'collection'),
          button('b_view_vendor', 'Händler', 'Im Destiny 2 Tool', 'vendor', COLORS.orange, 'view', 'vendor'),
          button('b_settings_bungie', 'Bungie-Tab', 'Tool-Einstellungen', 'settings', COLORS.red, 'settings', 'bungie'),
          button('b_loadout_missing', 'Loadout ergänzen', 'Im Editor wählen', 'loadout', COLORS.green, 'loadout-missing', ''),
          button('b_views_back', 'Zurück', 'Seite 1', 'back', COLORS.slate, 'page', '0')
        ]
      }
    ]
  };
}

function blankDeck() {
  const deck = defaultDeck();
  deck.title = 'Mein Deck';
  deck.pages = [
    {
      id: 'page_1',
      name: 'Seite 1',
      buttons: Array.from({ length: 8 }, (_, index) => button(
        `b_${index + 1}`,
        '',
        '',
        'bolt',
        COLORS.slate,
        'none',
        ''
      ))
    }
  ];
  return deck;
}

function parityDeck() {
  const deck = defaultDeck();
  deck.title = 'Vita Deck · Parität';
  deck.pages.push({
    id: 'page_extras',
    name: 'Erweitert',
    buttons: [
      button('b_checklist_reset', 'Checkliste reset', 'Woche zurücksetzen', 'refresh', COLORS.red, 'checklist-reset', '', { confirm: true }),
      button('b_overlay_enter', 'Overlay-Modus', 'Betreten', 'overlay', COLORS.teal, 'overlay', 'enter'),
      button('b_overlay_leave', 'Overlay-Modus', 'Verlassen', 'overlay', COLORS.slate, 'overlay', 'leave'),
      button('b_mini_on', 'Mini-Modus an', 'Tool verkleinern', 'grid', COLORS.blue, 'mini', 'on'),
      button('b_mini_off', 'Mini-Modus aus', 'Tool vergrößern', 'grid', COLORS.slate, 'mini', 'off'),
      button('b_game_launch', 'Destiny 2 starten', 'Spiel starten', 'build', COLORS.red, 'game-launch', '', { confirm: true }),
      button('b_custom_api', 'API-Befehle', 'Eigene Anfrage', 'settings', COLORS.violet, 'custom', '/commands'),
      button('b_parity_back', 'Zurück', 'Seite 1', 'back', COLORS.slate, 'page', '0')
    ]
  });
  deck.pages.push({
    id: 'page_api',
    name: 'API 1.5',
    buttons: [
      button('b_api_vendors', 'Händler', 'Nur Wunschrollen', 'vendor', COLORS.gold, 'vendors', 'wishlist'),
      button('b_api_week', 'Wochenplan', 'Pflichtziele', 'week', COLORS.teal, 'week', 'must'),
      button('b_api_picker', 'Rüstungs-Picker', 'Titan', 'picker', COLORS.blue, 'picker', '0'),
      button('b_api_batch', 'Batch', 'Overlay + Händler', 'batch', COLORS.violet, 'batch', 'overlay/show,vendors:wishlist=1'),
      button('b_api_workflow', 'Workflow', 'Weekly-Reset', 'loadout', COLORS.orange, 'workflow', '', {
        body: JSON.stringify({ stopOnError: true, steps: [
          { action: 'toast', params: { message: 'Weekly-Reset' } },
          { action: 'view', params: { view: 'week' } },
          { action: 'checklist/reset' }
        ] }, null, 2)
      }),
      button('b_api_focus', 'Fokus', 'Overlay fokussieren', 'pulse', COLORS.green, 'focus', ''),
      button('b_api_toast', 'Meldung', 'Im Tool anzeigen', 'digest', COLORS.gold, 'toast', 'Vita Deck'),
      button('b_api_back', 'Zurück', 'Seite 1', 'back', COLORS.slate, 'page', '0')
    ]
  });
  return deck;
}

function loadoutDeck(loadouts) {
  const deck = defaultDeck();
  const list = Array.isArray(loadouts) ? loadouts.slice(0, 6) : [];
  const colors = [COLORS.violet, COLORS.blue, COLORS.teal, COLORS.gold, COLORS.green, COLORS.orange];
  const applyButtons = list.map((loadout, index) => button(
    `b_loadout_${index + 1}`,
    String(loadout.name || `Loadout ${index + 1}`).slice(0, 24),
    'X anwenden',
    'loadout',
    colors[index % colors.length],
    'loadout',
    String(loadout.id || '')
  ));
  while (applyButtons.length < 6) {
    applyButtons.push(button(`b_loadout_empty_${applyButtons.length + 1}`, '', '', 'grid', COLORS.slate, 'none', ''));
  }
  applyButtons.push(button('b_loadout_details_page', 'Details', 'Quadrat oder lang tippen', 'collection', COLORS.slate, 'none', ''));
  applyButtons.push(button('b_loadouts_back', 'Zurück', 'Zur Übersicht', 'back', COLORS.slate, 'page', '0'));

  deck.pages.push({
    id: 'page_loadouts',
    name: 'Loadouts',
    buttons: applyButtons
  });
  return deck;
}

function defaultConfig() {
  const deck = defaultDeck();
  return {
    version: 4,
    server: {
      port: DEFAULT_BRIDGE_PORT,
      pin: String(Math.floor(100000 + Math.random() * 900000)),
      bindAddress: BIND_ALL,
      discovery: true,
      autoStart: true,
      requireHeader: true,
      requireDevice: false,
      legacyCompat: false,
      pairApproval: true,
      requireConsole: false,
      screenshotRetention: DEFAULT_SCREENSHOT_RETENTION,
      allowlist: [],
      pairAudit: [],
      devices: []
    },
    d2: {
      baseUrl: 'http://127.0.0.1:7331',
      token: '',
      path: '',
      autoStart: false
    },
    obs: {
      enabled: false,
      url: 'ws://127.0.0.1:4455',
      password: '',
      sceneMap: { nightfall: '', pvp: '', raid: '', other: '' }
    },
    profiles: [{ id: 'default', name: deck.title || 'Standard', deck }],
    activeProfile: 'default',
    deck,
    deviceGroups: [],
    templates: [],
    pageTemplates: [],
    notifications: [
      { id: 'notify_postmaster', enabled: true, metric: 'postmaster', operator: 'gte', value: 18, cooldownMinutes: 0, windowStart: '', windowEnd: '', activity: '', actions: [], snoozeUntil: 0, page: -1, webhook: '', title: 'Postfach fast voll', body: '{value} Gegenstände warten in der Poststelle.' },
      { id: 'notify_xur', enabled: true, metric: 'xurActive', operator: 'eq', value: 1, cooldownMinutes: 360, windowStart: '', windowEnd: '', activity: '', actions: [], snoozeUntil: 0, page: -1, webhook: '', title: 'Xûr ist da', body: 'Neue Angebote im Destiny 2 Tool verfügbar.' },
      { id: 'notify_checklist', enabled: false, metric: 'checklistOpen', operator: 'gte', value: 1, cooldownMinutes: 1440, windowStart: '', windowEnd: '', activity: '', actions: [], snoozeUntil: 0, page: -1, webhook: '', title: 'Checkliste offen', body: '{value} Punkte sind noch offen.' }
    ],
    buttonSnippets: [],
    schedules: [],
    ui: {
      autostartApp: false,
      openLogOnError: false,
      themePreset: 'destiny',
      language: 'de',
      largeText: false,
      colorblind: false,
      character: -1,
      classProfiles: {},
      highContrast: false,
      fontScale: 100,
      reducedMotion: false,
      autoUpdate: false,
      updateFeed: '',
      updateChannel: 'stable',
      requireUpdateSignature: true,
      vitaIp: '',
      notifications: true,
      closeToTray: true,
      startMinimized: false,
      trustedPublishers: {},
      pluginCatalogDir: '',
      pluginsAllowUnsigned: false,
      pluginConsent: {}
    }
  };
}

module.exports = {
  APP_NAME,
  APP_VERSION,
  PROTOCOL_VERSION,
  MIN_CLIENT_VERSION,
  MIN_PIN_LENGTH,
  MAX_PIN_LENGTH,
  DEFAULT_BRIDGE_PORT,
  DISCOVERY_PORT,
  BIND_ALL,
  DEFAULT_SCREENSHOT_RETENTION,
  COLORS,
  THEME,
  THEME_PRESETS,
  defaultDeck,
  blankDeck,
  parityDeck,
  loadoutDeck,
  defaultConfig
};
