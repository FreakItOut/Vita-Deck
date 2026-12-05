'use strict';

/* Vita Deck – PC-App (Renderer) */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const api = window.vitaDeck;

const ICONS = {
  postmaster: '<path d="M3 5h18v14H3V5Zm2 2v.4l7 5 7-5V7H5Zm14 2.1-7 5-7-5V17h14v-7.9Z"/>',
  vault: '<path d="M4 3h16v4H4V3Zm1 5h14v13H5V8Zm2 2v9h2v-9H7Zm4 0v9h2v-9h-2Zm4 0v9h2v-9h-2Z"/><path d="M10 10h4v3h-4z"/>',
  star: '<path d="M12 2.4 15 8.3l6.5.9-4.7 4.6 1.1 6.5-5.9-3.1-5.9 3.1 1.1-6.5L2.5 9.2 9 8.3l3-5.9Z"/>',
  calendar: '<path d="M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Zm0 6v8h14v-8H5Zm2-4v2h2V6H7Zm8 0v2h2V6h-2ZM7 13v2h2v-2H7Zm4 0v2h2v-2h-2Zm4 0v2h2v-2h-2Zm-8 4v1h10v-1H7Z"/>',
  xur: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm.1 15.5a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Zm1.5-5.2c-.7.5-.9.8-.9 1.6h-1.9c0-1.5.4-2.2 1.5-2.9.8-.6 1.1-.9 1.1-1.6 0-.7-.6-1.2-1.5-1.2-.8 0-1.4.4-1.8 1.2l-1.7-1A3.6 3.6 0 0 1 12 6.2c2 0 3.5 1.2 3.5 3 0 1.3-.6 2-1.9 3.1Z"/>',
  flag: '<path d="M6 2h2v20H6V2Zm3 2h11l-2.5 4L20 12H9V4Z"/>',
  loadout: '<path d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z"/><circle cx="7" cy="7" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="10" cy="17" r="2.2"/>',
  grid: '<rect x="3" y="3" width="8" height="8" rx="1.6"/><rect x="13" y="3" width="8" height="8" rx="1.6"/><rect x="3" y="13" width="8" height="8" rx="1.6"/><rect x="13" y="13" width="8" height="8" rx="1.6"/>',
  digest: '<path d="M3 5h11v2H5v10h10v-4h2v6H3V5Zm11 2 7 4-7 4V7Z"/>',
  overlay: '<rect x="3" y="3" width="13" height="13" rx="2"/><rect x="8" y="8" width="13" height="13" rx="2" opacity=".55"/>',
  refresh: '<path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-4.9 6H5.1A7 7 0 1 0 12 5Z"/>',
  pulse: '<path d="M2 11h4.2l2.1-6.2 4 12.4 2.1-6.2H22v2h-6.2l-2.6 7.7-4-12.4L7.9 13H2v-2Z"/>',
  build: '<path d="M21 6.5a5.5 5.5 0 0 1-7.1 5.2L7 18.5 5.5 17l6.8-6.8A5.5 5.5 0 0 1 17.5 3l-2.7 2.7 2.5 2.5L20 5.5c.6.9 1 2 1 3Z"/>',
  back: '<path d="M14.6 5 8 12l6.6 7 1.4-1.4L10.8 12l5.2-5.6L14.6 5Z"/>',
  collection: '<path d="M4 4h16v4H4V4Zm1 5h14v11H5V9Zm3 2v3h8v-3H8Zm0 5v2h8v-2H8Z"/>',
  vendor: '<path d="M3 4h18l-1.2 5H4.2L3 4Zm2 7h14v9H5v-9Zm3 2v5h3v-5H8Zm5 0v5h3v-5h-3Z"/>',
  bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  settings: '<path d="M11 2h2l.5 2.3 1.8.7 1.8-1.5 1.4 1.4-1.5 1.8.7 1.8L20 9v2l-2.3.5-.7 1.8 1.5 1.8-1.4 1.4-1.8-1.5-1.8.7L13 22h-2l-.5-2.3-1.8-.7-1.8 1.5-1.4-1.4 1.5-1.8-.7-1.8L2 13v-2l2.3-.5.7-1.8-1.5-1.8 1.4-1.4 1.8 1.5 1.8-.7L11 2Z"/><circle cx="12" cy="12" r="3.4" fill="#0f1522"/>',
  check: '<path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 7.4 18.7 6 9.5 16.2Z"/>',
  week: '<path d="M5 3h14a2 2 0 0 1 2 2v16H3V5a2 2 0 0 1 2-2Zm0 7v9h14v-9H5Zm2-5v3h2V5H7Zm8 0v3h2V5h-2ZM7 13h2v2H7v-2Zm4 0h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-8 3h2v2H7v-2Zm4 0h2v2h-2v-2Zm4 0h2v2h-2v-2Z"/>',
  picker: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm-1 2v3H8v2h3v3h2v-3h3v-2h-3V7h-2Z"/>',
  batch: '<path d="m12 2 9 5-9 5-9-5 9-5Zm-7.4 9.1L12 15l7.4-3.9L21 12l-9 5-9-5 1.6-.9Zm0 4L12 19l7.4-3.9L21 16l-9 5-9-5 1.6-.9Z"/>',
  workflow: '<path d="M5 3h5v5H5V3Zm9 13h5v5h-5v-5ZM7.5 8v4h9v4h-2v-2h-9V8h2Z"/>',
  toast: '<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 4v2h12V8H6Zm0 4v2h8v-2H6Z"/>',
  focus: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm-1 2v4H7v2h4v4h2v-4h4v-2h-4V7h-2Z"/>',
  weapon: '<path d="m3 19 8.5-8.5 2 2L5 21l-2-2Zm10-9 3-3 2 2-3 3-2-2Zm2.5-4.5L18 3l3 3-2.5 2.5-3-3Z"/>',
  armor: '<path d="m7 3 3 2h4l3-2 4 4-3 3v10H6V10L3 7l4-4Zm2 7v7h6v-7H9Z"/>',
  engram: '<path d="M12 2 21 10 12 22 3 10l9-8Zm0 4.5L6.6 10h10.8L12 6.5Z"/>',
  material: '<path d="m12 2 7 6-2 12H7L5 8l7-6Zm0 4.2L8.4 9.4h7.2L12 6.2Z"/>'
};

const ICON_KEYS = ['postmaster', 'vault', 'star', 'calendar', 'xur', 'flag', 'loadout', 'grid', 'digest', 'overlay', 'refresh', 'pulse', 'build', 'back', 'collection', 'vendor', 'bolt', 'settings', 'check', 'week', 'weapon', 'armor', 'engram', 'material'];

const COLORS = ['#e11b22', '#c9ced8', '#7cc7ff', '#b58cff', '#5fe0a0', '#f29b6b', '#67e0a3', '#9a9aa2'];
const CLASS_NAMES = ['Titan', 'Jäger', 'Warlock'];

const RENDER_THEMES = {
  destiny: { accent: '#e11b22', accent2: '#c9ced8' },
  crimson: { accent: '#e11b22', accent2: '#c9ced8' },
  graphite: { accent: '#9aa0aa', accent2: '#e11b22' },
  silver: { accent: '#c9ced8', accent2: '#e11b22' },
  solar: { accent: '#ff7a3d', accent2: '#ffd166' },
  void: { accent: '#b58cff', accent2: '#7cc7ff' },
  arc: { accent: '#7cc7ff', accent2: '#5fe0a0' },
  stasis: { accent: '#8fd8ff', accent2: '#c9a6ff' },
  strand: { accent: '#67e0a3', accent2: '#d6ff7a' },
  daylight: { accent: '#c41018', accent2: '#5b6472' },
  custom: { accent: '#e11b22', accent2: '#c9ced8' }
};

function applyRendererTheme(theme, preset) {
  const fallback = RENDER_THEMES[preset] || RENDER_THEMES.destiny;
  const accent = (theme && /^#[0-9a-f]{6}$/i.test(theme.accent || '')) ? theme.accent : fallback.accent;
  const accent2 = (theme && /^#[0-9a-f]{6}$/i.test(theme.accent2 || '')) ? theme.accent2 : fallback.accent2;
  const root = document.documentElement;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-strong', accent);
  root.style.setProperty('--accent-deep', `color-mix(in srgb, ${accent} 35%, #000)`);
  root.style.setProperty('--gold', accent2);
  root.style.setProperty('--gold-soft', accent2);
  document.body.classList.toggle('theme-light', preset === 'daylight');
}

function applyUiPreferences() {
  const ui = (state.config && state.config.ui) || {};
  document.body.classList.toggle('large-text', ui.largeText === true);
  document.body.classList.toggle('colorblind', ui.colorblind === true);
  document.body.classList.toggle('high-contrast', ui.highContrast === true);
  document.body.classList.toggle('reduced-motion', ui.reducedMotion === true);
  document.body.style.zoom = String(Math.max(100, Math.min(130, Number(ui.fontScale) || 100)) / 100);
  document.documentElement.lang = ui.language === 'en' ? 'en' : 'de';
  translateDom();
}

const I18N_EN = {
  'Übersicht': 'Overview',
  'Tastenfeld': 'Deck',
  'Verbindung': 'Connection',
  'Protokoll': 'Log',
  'Hilfe & Installation': 'Help & setup',
  'Hilfe &amp; Installation': 'Help & setup',
  'Dein Destiny-2-Tool auf dem zweiten Bildschirm.': 'Your Destiny 2 tool on a second screen.',
  'Deck-Editor': 'Deck editor',
  'Acht Tasten pro Seite, bis zu acht Seiten. Alles wird live zur Vita übertragen.': 'Eight tiles per page, up to eight pages. Everything is sent live to the Vita.',
  'Destiny 2 Tool anbinden, Brücke starten, Vita koppeln.': 'Connect the Destiny 2 tool, start the bridge, pair the Vita.',
  'Anfragen, Aktionen und Fehler der letzten Sitzung.': 'Requests, actions and errors from this session.',
  'Von der VPK auf die Vita bis zum ersten Tastendruck.': 'From the VPK to the first button press.',
  'Dein Deck.': 'Your deck.',
  'Auf der Vita.': 'On the Vita.',
  'Deck bearbeiten': 'Edit deck',
  'Vita verbinden': 'Connect Vita',
  'Server': 'Server',
  'Kopieren': 'Copy',
  'Letzte Vita': 'Last Vita',
  'LIVE-VORSCHAU': 'LIVE PREVIEW',
  'AKTIVITÄT': 'ACTIVITY',
  'Letzte Aktionen': 'Recent actions',
  'Leeren': 'Clear',
  'Tippen zum Testen. Bestätigungspflichtige Aktionen fragen vorher nach.': 'Tap to test. Actions requiring confirmation ask first.',
  'VITA LIVE': 'VITA LIVE',
  'Bildschirm & Gerät': 'Screen & device',
  'Keine Vita': 'No Vita',
  'Noch kein Bild': 'No screenshot yet',
  'Die Vita sendet einen Screenshot auf Anfrage.': 'The Vita sends a screenshot on request.',
  'Letzter Kontakt': 'Last contact',
  'Screenshot': 'Screenshot',
  'Bilder leeren': 'Clear images',
  'Fernsteuerung': 'Remote control',
  'Profil': 'Profile',
  'Profilname': 'Profile name',
  '+ Profil': '+ Profile',
  'Duplizieren': 'Duplicate',
  'Löschen': 'Delete',
  'Rückgängig': 'Undo',
  'Wiederholen': 'Redo',
  'Einfügen': 'Paste',
  '+ Seite': '+ Page',
  'Seite löschen': 'Delete page',
  'Vorlage': 'Template',
  'Vorlage laden …': 'Load template …',
  'Standard-Deck': 'Default deck',
  'Stream-Deck-Parität': 'Stream Deck parity',
  'Loadouts vom Tool': 'Loadouts from tool',
  'Leeres Deck': 'Empty deck',
  'Eigene': 'Custom',
  'Eigene Vorlage …': 'Custom template …',
  'Noch keine eigene Vorlage': 'No custom template yet',
  'Als Vorlage': 'Save as template',
  'Vorlage löschen': 'Delete template',
  'Akzent': 'Accent',
  'Tasten durchsuchen (Label, Aktion, Ziel) …': 'Search tiles (label, action, target) …',
  'Seitenname': 'Page name',
  'Deck-Titel': 'Deck title',
  'Aktualisierung': 'Refresh',
  'Gespeichert': 'Saved',
  'Speichert …': 'Saving …',
  'Klick auf eine Taste zum Bearbeiten. Das Raster entspricht 1:1 dem Vita-Layout (4 × 2).': 'Click a tile to edit. The grid matches the Vita layout 1:1 (4 × 2).',
  'Auswahl': 'Selected',
  'Badge': 'Badge',
  'Quelle': 'Source',
  'Destiny 2 Tool': 'Destiny 2 tool',
  'Prüfen': 'Check',
  'API-Adresse': 'API address',
  'Stream-Deck-Token': 'Stream Deck token',
  'Zeigen': 'Show',
  'Verbergen': 'Hide',
  'Im Destiny 2 Tool: Einstellungen → Sicherheit → Stream-Deck-API aktivieren. Der Token steht dort unter Integrationen.': 'In the Destiny 2 tool: Settings → Security → enable the Stream Deck API. The token is listed under Integrations.',
  'Tool-Pfad (optional)': 'Tool path (optional)',
  'Wählen': 'Choose',
  'Verbindung testen': 'Test connection',
  'Tool suchen': 'Find tool',
  'Tool starten': 'Start tool',
  'Vita-Brücke': 'Vita bridge',
  'Port': 'Port',
  'PIN': 'PIN',
  'Neu': 'New',
  'Netzwerk-Interface': 'Network interface',
  'Server-Suche im WLAN (UDP 7375)': 'LAN discovery (UDP 7375)',
  'Brücke beim Start öffnen': 'Start bridge on launch',
  'X-Vita-Deck-Header verlangen': 'Require X-Vita-Deck header',
  'Nur gekoppelte Geräte zulassen': 'Allow paired devices only',
  'Neue Kopplungen am PC bestätigen': 'Confirm new pairings on PC',
  'Konsolen-ID verpflichtend': 'Require console ID',
  'Kompatibilitätsmodus für Vita 1.2.x': 'Compatibility mode for Vita 1.2.x',
  'Screenshots behalten': 'Keep screenshots',
  'Brücke neu starten': 'Restart bridge',
  'Firewall prüfen': 'Check firewall',
  'GERÄTE': 'DEVICES',
  'Verbundene Vitas': 'Connected Vitas',
  'Gekoppelte Geräte': 'Paired devices',
  'Vita einrichten': 'Set up Vita',
  'Vita automatisch einrichten': 'Set up Vita automatically',
  'Vita suchen': 'Find Vita',
  'Vita-IP': 'Vita IP',
  'ONE-CLICK': 'ONE-CLICK',
  'VITA-ANSICHT': 'VITA VIEW',
  'Bildschirm und Status': 'Screen and status',
  'Screenshot anfordern': 'Request screenshot',
  'Vita-Logs abrufen': 'Fetch Vita logs',
  'Aktion abbrechen': 'Cancel action',
  'Noch kein Screenshot.': 'No screenshot yet.',
  'APP': 'APP',
  'Allgemein': 'General',
  'Große Schrift': 'Large text',
  'Hoher Kontrast': 'High contrast',
  'Sprache': 'Language',
  'Automatisch nach Updates suchen': 'Check for updates automatically',
  'Update-URL (generischer Feed)': 'Update URL (generic feed)',
  'Jetzt prüfen': 'Check now',
  'Herunterladen': 'Download',
  'Installieren': 'Install',
  'Vita Deck mit Windows starten': 'Start Vita Deck with Windows',
  'Konfiguration exportieren': 'Export configuration',
  'Konfiguration importieren': 'Import configuration',
  'Datenordner öffnen': 'Open data folder',
  'Protokolldatei öffnen': 'Open log file',
  'Support-Paket erstellen': 'Create support package',
  'DIAGNOSE': 'DIAGNOSTICS',
  'ANLEITUNG': 'GUIDE',
  'Installation auf der Vita': 'Install on the Vita',
  'Bedienung auf der Vita': 'Controls on the Vita',
  'Alle Aktionen (volle Stream-Deck-Parität)': 'All actions (full Stream Deck parity)',
  'Wenn nichts ankommt': 'When nothing arrives',
  'Sicherheit': 'Security',
  'Abbrechen': 'Cancel',
  'Bestätigen': 'Confirm',
  'Sicher?': 'Are you sure?',
  'Unbekannter Fehler.': 'Unknown error.',
  'Aktion wird vorbereitet …': 'Preparing action …',
  'Aktion läuft …': 'Action running …',
  'Aktualisiert': 'Refreshed',
  'Live-Daten wurden neu geladen.': 'Live data reloaded.',
  'Noch keine': 'None yet',
  'gestoppt': 'stopped',
  'offline': 'offline',
  'Fehler': 'Error',
  'Keine Verbindung': 'No connection',
  'Alles leer': 'Empty',
  'Platz vorhanden': 'Space available',
  'Fast voll': 'Almost full',
  'Alles erledigt': 'All done',
  'Punkte offen': 'Open items',
  'Freitag bis Reset': 'Friday until reset',
  'Weekly-Reset': 'Weekly reset',
  'Poststelle': 'Postmaster',
  'Tresor': 'Vault',
  'Godrolls': 'God rolls',
  'Checkliste': 'Checklist',
  'Materialien': 'Materials',
  'Fokus': 'Focus',
  'Fertig': 'Done',
  'Aktiv': 'Active',
  'Weg': 'Gone',
  'Ausgewählt': 'Selected',
  'Bearbeiten': 'Edit',
  'Testen': 'Test',
  'Taste': 'Tile',
  'Bezeichnung': 'Label',
  'Untertitel': 'Subtitle',
  'Symbol': 'Icon',
  'Farbe': 'Color',
  'Aktion': 'Action',
  'Anzeige': 'Display',
  'Zielseite': 'Target page',
  'Methode': 'Method',
  'Pfad': 'Path',
  'Loadout': 'Loadout',
  'Anwenden': 'Apply',
  'Öffnen': 'Open',
  'Schließen': 'Close',
  'Aktualisieren': 'Refresh',
  'Weiter': 'Next',
  'Zurück': 'Back',
  'Speichern': 'Save',
  'Fehlende Teile': 'Missing items',
  'Mods': 'Mods',
  'Artifact-Perks': 'Artifact perks'
};

Object.assign(I18N_EN, {
  'Doctor': 'Doctor',
  'Selbsttest': 'Self test',
  'Alles prüfen': 'Run all checks',
  'Neu laden': 'Reload',
  'Noch nicht geprüft.': 'Not checked yet.',
  'Backup-Browser': 'Backup browser',
  'Deck-Snapshot': 'Deck snapshot',
  'Config-Snapshot': 'Config snapshot',
  'Deck-Sicherungen': 'Deck backups',
  'Konfigurations-Snapshots': 'Configuration snapshots',
  'Wiederherstellen': 'Restore',
  'Noch keine Deck-Sicherungen.': 'No deck backups yet.',
  'Noch keine Konfigurations-Snapshots.': 'No configuration snapshots yet.',
  'Fehlercodes & Reparatur': 'Error codes & repair',
  'Verbindung öffnen': 'Open connection',
  'Protokoll öffnen': 'Open log',
  'Datenordner': 'Data folder',
  'Verlauf': 'History',
  'Änderungen': 'Changes',
  'Schließen': 'Close',
  'Snapshot': 'Snapshot',
  'Deck exportieren': 'Export deck',
  'Deck importieren': 'Import deck',
  'Favoriten-Seite': 'Favorites page',
  'Seite duplizieren': 'Duplicate page',
  'Livebild starten': 'Start live view',
  'Livebild stoppen': 'Stop live view',
  'Livebild aktiv': 'Live view active',
  'Token neu': 'New token',
  'Umbenennen': 'Rename',
  'Alle Geräte trennen': 'Disconnect all devices',
  'Alle trennen': 'Disconnect all',
  'Schriftgröße': 'Font size',
  'Animationen reduzieren': 'Reduce animations',
  'Update-Kanal': 'Update channel',
  'Vorherige Version …': 'Previous version …',
  'Vorherige Version installieren?': 'Install previous version?',
  'Als Favorit markieren (für die Favoriten-Seite)': 'Mark as favorite (for the favorites page)',
  'Keine Favoriten': 'No favorites',
  'Favoriten-Seite': 'Favorites page',
  'Deck exportiert': 'Deck exported',
  'Deck importiert': 'Deck imported',
  'Import fehlgeschlagen': 'Import failed',
  'Export fehlgeschlagen': 'Export failed',
  'Deck-Import': 'Deck import',
  'Deck-Import': 'Deck import',
  'Deck-Sicherung': 'Deck backup',
  'Konfiguration wiederherstellen?': 'Restore configuration?',
  'Deck wiederherstellen?': 'Restore deck?',
  'Wiederherstellung fehlgeschlagen': 'Restore failed',
  'Konfiguration wiederhergestellt': 'Configuration restored',
  'Deck wiederhergestellt': 'Deck restored',
  'Config-Snapshot': 'Config snapshot',
  'Keine Treffer für diesen Filter.': 'No matches for this filter.',
  'Noch keine Einträge.': 'No entries yet.',
  'Protokoll durchsuchen …': 'Search log …',
  'Alle Typen': 'All types',
  'Erfolg': 'Success',
  'Warnung': 'Warning',
  'Fehler': 'Error',
  'Protokoll exportiert': 'Log exported',
  'Export': 'Export',
  'Umbenennen': 'Rename',
  'Geräte-Profil': 'Device profile',
  'Geräte & Seiten': 'Devices & pages',
  'MULTI-VITA': 'MULTI-VITA',
  'Zielseite': 'Target page',
  'An alle': 'Send to all',
  'Gruppe senden': 'Send to group',
  'Gerätegruppe für Seitenwechsel': 'Device group for page changes',
  'Steuert die Seite je Vita. Ältere Bridges ohne Multi-Vita-API werden erkannt; die Kacheln bleiben sichtbar.': 'Controls the page per Vita. Older bridges without the multi-Vita API are detected; the tiles stay visible.',
  'GERÄTEGRUPPEN': 'DEVICE GROUPS',
  'Gerätegruppe': 'Device group',
  'Gerätegruppe löschen?': 'Delete device group?',
  'Gruppen': 'Groups',
  '+ Gruppe': '+ Group',
  'Gruppenname': 'Group name',
  'Geräte der Gruppe': 'Devices in the group',
  'Gruppen bündeln Vitas für gemeinsame Seitenwechsel. Namen und Auswahl werden in der Brücke gespeichert.': 'Groups bundle Vitas for shared page changes. Names and selection are stored in the bridge.',
  'Tote erneut': 'Retry dead',
  'Tote leeren': 'Clear dead',
  'Webhook-Queue': 'Webhook queue',
  'Webhook-Queue: —': 'Webhook queue: —',
  'Aktives Profil': 'Active profile',
  'Noch keine Geräte gekoppelt': 'No paired devices yet',
  'Alle Geräte trennen?': 'Disconnect all devices?',
  'Alle Geräte': 'All devices',
  'Geräte getrennt': 'Devices disconnected',
  'Token zurückgesetzt': 'Token reset',
  'Gerät entfernt': 'Device removed',
  'Gerät entfernen?': 'Remove device?',
  'Token zurücksetzen': 'Reset token',
  'Geräte-Token zurücksetzen?': 'Reset device token?',
  'Konfiguration': 'Configuration',
  'Brücke': 'Bridge',
  'LAN-Adresse': 'LAN address',
  'Destiny-2-Adresse': 'Destiny 2 address',
  'Destiny-2-Token': 'Destiny 2 token',
  'Destiny-2-API': 'Destiny 2 API',
  'D2-Schutzschalter': 'D2 circuit breaker',
  'Gekoppelte Geräte': 'Paired devices',
  'Vita-Verbindung': 'Vita connection',
  'Zeitabgleich': 'Time sync',
  'VPK': 'VPK',
  'Speicherplatz': 'Disk space',
  'Protokoll': 'Log',
  'Konfigurations-Backups': 'Configuration backups',
  'Windows-Firewall': 'Windows firewall',
  'Update-Feed': 'Update feed',
  'Alles in Ordnung.': 'Everything looks good.',
  'Prüfung abgeschlossen – Details ansehen.': 'Check finished – view details.',
  'Doctor fehlgeschlagen': 'Doctor failed',
  'Brücke starten': 'Start bridge',
  'Netzwerk prüfen': 'Check network',
  'Firewall anlegen': 'Create firewall rule',
  'Updates': 'Updates',
  'Backups': 'Backups',
  'Zeitversatz': 'Clock skew',
  'Vita-App aktualisieren': 'Update Vita app',
  'Livebild': 'Live view',
  'Screenshot': 'Screenshot',
  'Bilder leeren': 'Clear images',
  'Screenshot angefordert': 'Screenshot requested',
  'Screenshot wird für den PC erstellt …': 'Creating screenshot for the PC …',
  'Livebild wird gesendet …': 'Sending live view …',
  'Icon-Bibliothek': 'Icon library',
  'Eigene Icons': 'Custom icons',
  'Aktualisieren': 'Refresh',
  'Eigenes Tasten-Icon': 'Custom button icon',
  'Sperrzeit (Sekunden)': 'Cooldown (seconds)',
  'HMAC-Signatur (bei LAN-/Tool-Anforderung)': 'HMAC signature (for LAN/tool requirement)',
  'Notizen': 'Notes',
  'Erinnerungen': 'Reminders',
  'Queue & API': 'Queue & API',
  'Digest-Vorschau': 'Digest preview',
  'Tool-Suche (Suchbegriff als Ziel)': 'Tool search (query as target)',
  'Notizen anzeigen': 'Show notes',
  'Erinnerungen anzeigen': 'Show reminders',
  'Queue & API anzeigen': 'Show queue & API',
  'Digest-Vorschau anzeigen': 'Show digest preview',
  'Suchbegriff': 'Search term',
  'Fingerprint': 'Fingerprint',
  'Support-Paket erstellen': 'Create support bundle'
});

Object.assign(I18N_EN, {
  'Adresse übernommen': 'Address applied',
  'Akkuschonmodus': 'Battery saver',
  'Aktion ausgeführt': 'Action completed',
  'Aktion fehlgeschlagen': 'Action failed',
  'Aktion wiederholen': 'Retry action',
  'Aktivieren': 'Enable',
  'Aktivierung fehlgeschlagen': 'Activation failed',
  'Aktivitätsseite': 'Activity page',
  'Akzentfarbe': 'Accent color',
  'API aktiviert': 'API enabled',
  'API-Explorer': 'API explorer',
  'Aus Tool übernommen': 'Imported from tool',
  'Ausführen': 'Run',
  'Autostart': 'Start with Windows',
  'Befehl fehlgeschlagen': 'Command failed',
  'BESTÄTIGUNG': 'CONFIRM',
  'Brücke, API, Zeit, VPK, Firewall und Backups prüfen.': 'Checks bridge, API, clock, VPK, firewall and backups.',
  'DECK-IMPORT': 'DECK IMPORT',
  'Deck-Profil für dieses Gerät': 'Deck profile for this device',
  'DECK-VORLAGE': 'DECK TEMPLATE',
  'Destiny 2 Tool verbinden': 'Connect Destiny 2 tool',
  'Dieses Item als Detail-Taste auf der Vita öffnen': 'Open this item as a detail tile on the Vita',
  'Dieses Item als Icon der ausgewählten Deck-Taste verwenden': 'Use this item as the icon of the selected deck tile',
  'Eigene Farbe': 'Custom color',
  'EIGENE VORLAGE': 'CUSTOM TEMPLATE',
  'Eigenes PNG als Tasten-Icon hochladen (max. 512 KB)': 'Upload a custom PNG as the tile icon (max. 512 KB)',
  'EINRICHTUNG': 'SETUP',
  'Entfernen': 'Remove',
  'Ersetzen': 'Replace',
  'Exportiert': 'Exported',
  'Favorit': 'Favorite',
  'Galerie': 'Gallery',
  'Galerie exportiert': 'Gallery exported',
  'Geräte-Kopplung': 'Device pairing',
  'GERÄTE-KOPPLUNG': 'DEVICE PAIRING',
  'Geräte-Token zurücksetzen; die Vita muss sich neu koppeln.': 'Reset the device token; the Vita must pair again.',
  'Icon gelöscht': 'Icon deleted',
  'Icon löschen?': 'Delete icon?',
  'Icon-Cache': 'Icon cache',
  'Importieren': 'Import',
  'Importiert': 'Imported',
  'IP-Allowlist': 'IP allowlist',
  'Item-Details': 'Item details',
  'Jetzt aktualisieren': 'Refresh now',
  'Keine Loadouts': 'No loadouts',
  'Keine Vorlage gewählt': 'No template selected',
  'Kompatibilitätsmodus': 'Compatibility mode',
  'Konsolen-ID': 'Console ID',
  'Kopieren fehlgeschlagen': 'Copy failed',
  'Kopiert': 'Copied',
  'Koppeln erlauben': 'Allow pairing',
  'Kopplung abgelaufen': 'Pairing expired',
  'Kopplungs-Freigabe': 'Pairing approval',
  'Kopplungscode': 'Pairing code',
  'Laden': 'Load',
  'Leere Taste': 'Empty tile',
  'Letzte Seite': 'Last page',
  'Letztes Profil': 'Last profile',
  'Loadouts nicht verfügbar': 'Loadouts unavailable',
  'Maximal 8 Seiten': 'Maximum 8 pages',
  'Nach oben': 'Move up',
  'Nach unten': 'Move down',
  'Netzwerk': 'Network',
  'Neue PIN': 'New PIN',
  'Neue PIN erzeugen?': 'Generate a new PIN?',
  'Neue Vita koppeln?': 'Pair a new Vita?',
  'Nichts zum Einfügen': 'Nothing to paste',
  'Nur diese Tasten ausführen; keine Auswahl = alle Tasten': 'Run only these tiles; no selection = all tiles',
  'Nur in dieser Aktivität auslösen': 'Only trigger for this activity',
  'Regel für die gewählte Dauer pausieren': 'Pause the rule for the selected duration',
  'Regel ohne Meldung prüfen': 'Test the rule without notification',
  'Parameter entfernen': 'Remove parameter',
  'PIN erneuern': 'Renew PIN',
  'Port geändert': 'Port changed',
  'Profil angelegt': 'Profile created',
  'Profil dupliziert': 'Profile duplicated',
  'Profil gelöscht': 'Profile deleted',
  'Profil löschen': 'Delete profile',
  'Profile': 'Profiles',
  'Protokoll geleert': 'Log cleared',
  'Recht für dieses Gerät': 'Permission for this device',
  'Rollback fehlgeschlagen': 'Rollback failed',
  'Seite dupliziert': 'Page duplicated',
  'Seite gewechselt': 'Page changed',
  'SELBSTTEST': 'SELF-TEST',
  'Setup wählen': 'Choose setup',
  'Sicher exportiert': 'Exported safely',
  'Smart Page als letzte Seite einfügen?': 'Insert Smart Page as the last page?',
  'Snapshot erstellt': 'Snapshot created',
  'Snapshot fehlgeschlagen': 'Snapshot failed',
  'Speichern fehlgeschlagen': 'Save failed',
  'Startfehler': 'Startup error',
  'STREAM DECK FÜR DIE VITA': 'STREAM DECK FOR THE VITA',
  'Stream Deck importiert': 'Stream Deck imported',
  'Stream-Deck-API automatisch aktivieren?': 'Enable the Stream Deck API automatically?',
  'Stream-Deck-Import': 'Stream Deck import',
  'Stream-Deck-Profil übernehmen?': 'Apply the Stream Deck profile?',
  'Support-Paket': 'Support bundle',
  'Taste dupliziert': 'Tile duplicated',
  'Taste verschoben': 'Tile moved',
  'TASTENFELD': 'DECK',
  'Tool-Pfad': 'Tool path',
  'Tool-Start fehlgeschlagen': 'Tool start failed',
  'Tool-Übernahme': 'Tool import',
  'Übernehmen': 'Apply',
  'Ungültige PIN': 'Invalid PIN',
  'Ungültiger Port': 'Invalid port',
  'Update installieren?': 'Install update?',
  'Verbindung gespeichert': 'Connection saved',
  'Vergleich': 'Comparison',
  'Verhindert Doppeldrücke; 0 = keine Sperre': 'Prevents double presses; 0 = no cooldown',
  'Vita eingerichtet': 'Vita set up',
  'Vita gefunden': 'Vita found',
  'Vita koppeln': 'Pair Vita',
  'Vita-App aktualisieren?': 'Update the Vita app?',
  'Vita-Brücke starten': 'Start Vita bridge',
  'Vita-Einrichtung': 'Vita setup',
  'Vita-IP fehlt': 'Vita IP missing',
  'Vita-Logs': 'Vita logs',
  'Vita-Profile importieren?': 'Import Vita profiles?',
  'Vita-Screenshot': 'Vita screenshot',
  'Vita-Screenshots': 'Vita screenshots',
  'Vita-Suche': 'Vita search',
  'VITA-UPDATE': 'VITA UPDATE',
  'Vorlage aus Cache geladen': 'Template loaded from cache',
  'Vorlage geladen': 'Template loaded',
  'Vorlage gelöscht': 'Template deleted',
  'Vorlage gespeichert': 'Template saved',
  'Vorlage laden': 'Load template',
  'Vorlage nicht geladen': 'Template not loaded',
  'Vorlage rückgängig': 'Undo template',
  'VPK nicht gefunden': 'VPK not found',
  'Web-Dashboard': 'Web dashboard',
  'Wiederholt': 'Retried',
  'Wird ausgeführt …': 'Running …',
  'Zeitplan': 'Schedule',
  'Zeitplan angelegt': 'Schedule created',
  'Zeitplan gespeichert': 'Schedule saved',
  'Ziehen: tauschen · Strg+Ziehen: duplizieren': 'Drag: swap · Ctrl+drag: duplicate',
  'Zugang dieses Geräts läuft ab': 'This device’s access expires'
});

Object.assign(I18N_EN, {
  'Alle acht Tasten dieser Seite werden entfernt. Verweise auf diese Seite werden ungültig.': 'All eight tiles on this page will be removed. References to this page become invalid.',
  'Alle gekoppelten Vitas verlieren ihr Token und müssen sich neu mit der PIN koppeln.': 'All paired Vitas lose their token and must pair again with the PIN.',
  'Auf der Vita öffnet diese Taste die Detailansicht.': 'On the Vita this tile opens the detail view.',
  'Bild empfangen.': 'Image received.',
  'Bitte eine .vddeck- oder .json-Datei ablegen.': 'Drop a .vddeck or .json file.',
  'Bitte manuell markieren.': 'Please mark it manually.',
  'Bitte zuerst eine Taste auswählen.': 'Select a tile first.',
  'Body ist kein gültiges JSON.': 'Body is not valid JSON.',
  'Das aktuelle Deck wird vorher gesichert.': 'The current deck is backed up first.',
  'Das Deck hat bereits 8 Seiten. Die letzte Seite wird durch die Smart Page ersetzt.': 'The deck already has 8 pages. The last page will be replaced by the Smart Page.',
  'Das Profil und sein Deck werden entfernt. Die anderen Profile bleiben erhalten.': 'The profile and its deck will be removed. The other profiles remain.',
  'Das vorherige Deck wurde wiederhergestellt.': 'The previous deck was restored.',
  'Daten konnten nicht gelesen werden.': 'Data could not be read.',
  'Der Zeitplan wird entfernt. Bereits ausgeführte Aktionen bleiben.': 'The schedule will be removed. Actions already run remain.',
  'Destiny 2 Tool neu starten und danach testen.': 'Restart the Destiny 2 tool, then test again.',
  'Die Anfrage ist nicht mehr aktiv. Bitte auf der Vita erneut verbinden.': 'The request is no longer active. Reconnect on the Vita.',
  'Die Brücke startet automatisch neu.': 'The bridge restarts automatically.',
  'Die drei Serverprofile auf der Vita werden überschrieben. Die Vita danach neu starten.': 'The three server profiles on the Vita will be overwritten. Restart the Vita afterwards.',
  'Die Vita erhält die neuen Daten automatisch.': 'The Vita receives the new data automatically.',
  'Die Vita koppelt sich beim nächsten Statusabruf neu.': 'The Vita pairs again on its next status request.',
  'Die Vita lädt boot.log und crash-info.txt beim nächsten Statusabruf hoch.': 'The Vita uploads boot.log and crash-info.txt on its next status request.',
  'Die Vita muss sich danach mit einem neuen Einmal-Code (oder PIN) neu koppeln.': 'The Vita must then pair again with a new one-time code (or PIN).',
  'Die Vita sendet das Bild in den nächsten Sekunden.': 'The Vita sends the image within the next seconds.',
  'Die Vita übernimmt die PC-Zeit beim nächsten Statusabruf automatisch. Bei großen Abweichungen die Vita neu starten.': 'The Vita adopts the PC time on its next status request. For large differences, restart the Vita.',
  'Die Vita verliert die Verbindung und muss sich mit einem neuen Einmal-Code (oder PIN) neu koppeln.': 'The Vita loses the connection and must pair again with a new one-time code (or PIN).',
  'Die Vita verliert die Verbindung, bis die neue PIN dort eingetragen ist.': 'The Vita loses the connection until the new PIN is entered there.',
  'Eigenes Icon übernommen.': 'Custom icon applied.',
  'Erlaubt sind 1024 bis 65535.': 'Allowed range is 1024 to 65535.',
  'Export gespeichert.': 'Export saved.',
  'Für diesen Eintrag gibt es keinen Item-Hash.': 'This entry has no item hash.',
  'Hallo': 'Hello',
  'Im Browser geöffnet.': 'Opened in the browser.',
  'IP eintragen oder „Vita suchen“ verwenden.': 'Enter an IP or use “Find Vita”.',
  'IP unter Verbindung → Vita einrichten eintragen.': 'Enter the IP under Connection → Set up Vita.',
  'Kein früherer Stand vorhanden.': 'No earlier state available.',
  'Kein neuerer Stand vorhanden.': 'No newer state available.',
  'Keine passenden Tasten im aktuellen Deck gefunden.': 'No matching tiles found in the current deck.',
  'Keine Vita mit FTP/Vitacompanion gefunden. IP manuell eintragen.': 'No Vita with FTP/Vitacompanion found. Enter the IP manually.',
  'Konfiguration wurde übernommen.': 'Configuration applied.',
  'Löschauftrag gesendet. Die Vita räumt beim nächsten Statusabruf auf.': 'Delete request sent. The Vita cleans up on its next status request.',
  'Lösche zuerst eine Seite oder benenne sie in „Favoriten“ um.': 'Delete a page first or rename it to “Favorites”.',
  'Markiere zuerst Tasten im Inspector mit dem Stern.': 'First mark tiles with the star in the inspector.',
  'Mehr Seiten unterstützt die Vita-App nicht.': 'The Vita app does not support more pages.',
  'Mindestens 6, höchstens 8 Ziffern.': 'At least 6, at most 8 digits.',
  'Mindestens ein Profil muss bestehen bleiben.': 'At least one profile must remain.',
  'Mindestens eine Seite muss bestehen bleiben.': 'At least one page must remain.',
  'Neuer Einmal-Code erzeugt. Er gilt fünf Minuten.': 'New one-time code created. It is valid for five minutes.',
  'Nightfall im Tool prüfen': 'Check Nightfall in the tool',
  'Noch kein Screenshot vorhanden.': 'No screenshot yet.',
  'Noch keine Nutzungsdaten vorhanden.': 'No usage data yet.',
  'Nur die gespeicherte Vorlage wird entfernt. Das aktuelle Deck bleibt unverändert.': 'Only the saved template is removed. The current deck stays unchanged.',
  'PC und Vita müssen im selben LAN sein. Firewall für TCP 7374 und UDP 7375 freigeben.': 'PC and Vita must be on the same LAN. Allow TCP 7374 and UDP 7375 in the firewall.',
  'Pfad muss mit / beginnen.': 'Path must start with /.',
  'Plugin gespeichert. Datei doppelklicken zum Installieren.': 'Plugin saved. Double-click the file to install.',
  'Poststelle und Inventar aktualisiert': 'Postmaster and inventory updated',
  'Prüfung gestartet. Ergebnis erscheint unten.': 'Check started. The result appears below.',
  'UAC-Dialog bestätigen. Danach erneut prüfen.': 'Confirm the UAC dialog. Then check again.',
  'Unsignierte Plugins sind erlaubt. Nur vertrauenswürdige Dateien verwenden.': 'Unsigned plugins are allowed. Only use trusted files.',
  'Unsignierte Plugins werden blockiert.': 'Unsigned plugins are blocked.',
  'Verschlüsselte Konfiguration übernommen.': 'Encrypted configuration applied.',
  'Vita Deck sichert die Tool-Konfiguration, aktiviert die lokale API auf Port 7331 und erzeugt einen neuen Token. Danach das Destiny 2 Tool neu starten.': 'Vita Deck backs up the tool configuration, enables the local API on port 7331 and creates a new token. Then restart the Destiny 2 tool.',
  'Vita Deck wird beendet, das Update installiert und die App neu gestartet.': 'Vita Deck closes, installs the update and restarts the app.',
  'Vorschau veraltet, neu prüfen.': 'Preview is outdated; check again.',
  'Wähle das Setup einer früheren Version. Vita Deck wird danach beendet.': 'Choose the setup of an earlier version. Vita Deck then closes.',
  'Weise der Taste zuerst eine Aktion zu.': 'Assign an action to the tile first.',
  'Xûr prüfen': 'Check Xûr',
  'Zuerst eine eigene Vorlage auswählen.': 'Select a custom template first.',
  'Zuerst eine Taste kopieren.': 'Copy a tile first.',
  'Taste eingefügt': 'Tile pasted',
  'Brücke gestoppt': 'Bridge stopped',
  'Auswahl dupliziert': 'Selection duplicated',
  'Auswahl verschoben': 'Selection moved',
  'Seite eingefügt': 'Page inserted',
  'Auswahl füllen': 'Fill selection',
  'Auswahl gefüllt': 'Selection filled',
  'Tasten leeren': 'Clear tiles',
  'Tasten geleert': 'Tiles cleared',
  'Seitenvorlage': 'Page template',
  'Seite sichern': 'Save page',
  'Seite löschen': 'Delete page',
  'Noch keine Seitenvorlage': 'No page template yet',
  'Seitenvorlage …': 'Page template …',
  'SEITENVORLAGE': 'PAGE TEMPLATE',
  'Einfügen': 'Insert',
  'Vorlage speichern': 'Save template',
  'Seitenvorlage speichern': 'Save page template',
  'Seitenvorlage einfügen': 'Insert page template',
  'Seitenvorlage löschen': 'Delete page template',
  'Tageslicht': 'Daylight',
  'Die Seite wird als neue letzte Seite eingefügt. Das aktuelle Deck bleibt sonst unverändert.': 'The page is added as the new last page. The rest of the deck stays unchanged.',
  'Nur die gespeicherte Seitenvorlage wird entfernt. Das aktuelle Deck bleibt unverändert.': 'Only the saved page template is removed. The current deck stays unchanged.',
  'Seite aus Sicherung übernehmen?': 'Apply page from backup?',
  'Taste aus Sicherung übernehmen?': 'Apply tile from backup?',
  'Snippet eingefügt': 'Snippet inserted',
  'Loadout prüfen': 'Check loadout',
  'Prüfung fehlgeschlagen': 'Check failed',
  'Loadout unvollständig': 'Loadout incomplete',
  'Zeitplan sofort ausführen': 'Run schedule now',
  'OBS-Steuerung ist in dieser Version nicht verfügbar.': 'OBS control is not available in this version.',
  'Szenenliste ist in dieser Version nicht verfügbar.': 'Scene list is not available in this version.',
  'Verbindung steht.': 'Connection established.',
  'Verbindung wird aufgebaut …': 'Connecting …',
  'Verbindung fehlgeschlagen.': 'Connection failed.',
  'Verbindung getrennt.': 'Disconnected.',
  'Trennen fehlgeschlagen.': 'Disconnect failed.',
  'OBS erreichbar, aber keine Szenen gefunden.': 'OBS reachable, but no scenes found.',
  'OBS ist nicht erreichbar.': 'OBS is not reachable.',
  'Szenen konnten nicht geladen werden.': 'Scenes could not be loaded.',
  'Audit-Prüfung ist in dieser Version nicht verfügbar.': 'Audit verification is not available in this version.',
  'Prüfung fehlgeschlagen.': 'Check failed.',
  'Deck zusammenführen': 'Merge deck',
  'Deck zusammengeführt': 'Deck merged',
  'Zusammenführen fehlgeschlagen': 'Merge failed',
  'Zusammenführen nicht möglich': 'Merge not possible'
});

Object.assign(I18N_EN, {
  'Berechtigungen': 'Permissions',
  'Berechtigungen prüfen': 'Review permissions',
  'Berechtigungen offen': 'Permissions pending',
  'Berechtigungen erlaubt': 'Permissions allowed',
  'Berechtigungen abgelehnt': 'Permissions denied',
  'Berechtigungen speichern ist in dieser Version nicht verfügbar.': 'Saving permissions is not available in this version.',
  'Berechtigungen konnten nicht gespeichert werden.': 'Permissions could not be saved.',
  'Berechtigungen für': 'Permissions for',
  'Das Plugin läuft erst, wenn du die Rechte bestätigst.': 'The plugin only runs after you confirm its permissions.',
  'Dieses Plugin deklariert keine Rechte.': 'This plugin declares no permissions.',
  'Erlauben': 'Allow',
  'Ablehnen': 'Deny',
  'Erlaubt:': 'Allowed:',
  'Abgelehnt:': 'Denied:',
  'Rechte geändert': 'Permissions changed',
  'Plugin oder Rechte haben sich geändert – bitte erneut bestätigen.': 'The plugin or its permissions changed – please confirm again.',
  'Nicht geladen: Berechtigungen offen': 'Not loaded: permissions pending',
  'Nicht geladen: keine Berechtigungen': 'Not loaded: no permissions',
  'Alle deklarierten Rechte sind abgelehnt. Über „Berechtigungen prüfen“ erneut entscheiden.': 'All declared permissions are denied. Use "Review permissions" to decide again.',
  'Rechte prüfen und bestätigen, damit das Plugin lädt.': 'Review and confirm permissions so the plugin can load.',
  'Netzwerkzugriff (HTTP/HTTPS)': 'Network access (HTTP/HTTPS)',
  'Netzwerkzugriff (HTTP/HTTPS) – darf externe URLs aufrufen.': 'Network access (HTTP/HTTPS) – may call external URLs.',
  'Dateien im Plugin-Ordner': 'Files in the plugin folder',
  'Dateien im Plugin-Ordner lesen und schreiben (max. 1 MB).': 'Read and write files in the plugin folder (max. 1 MB).',
  'Brücke lesen': 'Read the bridge',
  'Brücke lesen (nur erlaubte GET-Endpunkte).': 'Read the bridge (allowed GET endpoints only).',
  'Lokales Netzwerk (private Adressen)': 'Local network (private addresses)',
  'Zugriff auf Geräte im eigenen Netz, z. B. 192.168.x.x, 10.x.x.x oder 127.0.0.1.': 'Access devices on your own network, e.g. 192.168.x.x, 10.x.x.x or 127.0.0.1.',
  'Rechte:': 'Permissions:',
  'keine': 'none',
  'erlaubt': 'allowed',
  'bisher erlaubt': 'previously allowed',
  'offen': 'pending',
  'abgelehnt': 'denied',
  'SICHERHEIT': 'SECURITY'
});

try {
  const pack = JSON.parse(localStorage.getItem('vitadeck.langpack') || 'null');
  if (pack && typeof pack === 'object') Object.assign(I18N_EN, pack);
} catch (error) { /* Sprachpaket ist optional. */ }

const I18N_RULES = [  [/^Gespeichert (\d{2}:\d{2})$/, 'Saved $1'],
  [/^Empfangen (\d{2}:\d{2}) · (.+)$/, 'Received $1 · $2'],
  [/^(\d+) Seite\(n\), (\d+) Tasten\./, '$1 page(s), $2 buttons.'],
  [/^(\d+) Seite\(n\) übernommen\./, '$1 page(s) imported.'],
  [/^(\d+) Tasten übernommen\./, '$1 buttons imported.'],
  [/^(\d+) OK · (\d+) Warnung\(en\) · (\d+) Fehler · (.+)$/, '$1 OK · $2 warning(s) · $3 error(s) · $4'],
  [/^Maximal (\d+) Seiten$/, 'Maximum $1 pages'],
  [/^(\d+) Gerät\(e\) · (\d+) mit Konsolen-ID$/, '$1 device(s) · $2 with console ID'],
  [/^Vita (\d+\.\d+\.\d+), PC (.+)\. Bitte/, 'Vita $1, PC $2. Please'],
  [/^(\d+) häufig genutzte Tasten übernommen\.$/, '$1 frequently used tiles applied.'],
  [/^"(.+)" geladen\.$/, '"$1" loaded.'],
  [/^Item-Icon für "(.+)" gesetzt\.$/, 'Item icon set for "$1".'],
  [/^"(.+)" öffnet Perks, Werte und Wishlist\.$/, '"$1" opens perks, stats and wishlist.'],
  [/^Die Vita sendet bis zu 60 Sekunden lang (\d+) Bild\/s\.$/, 'The Vita sends up to $1 frames/s for 60 seconds.'],
  [/^Gespeichert: (.+)$/, 'Saved: $1'],
  [/^(\d+) Seiten übernommen\.$/, '$1 pages applied.'],
  [/^Die Aktion wird jetzt im Destiny 2 Tool ausgeführt\./, 'The action now runs in the Destiny 2 tool.'],
  [/^(.+) möchte sich mit dieser Brücke verbinden\./, '$1 wants to connect to this bridge.'],
  [/^Icon (\S+) wird aus dem Cache entfernt\./, 'Icon $1 will be removed from the cache.'],
  [/^Vita Deck wird auf (.+) per FTP\/Vitacompanion neu installiert\./, 'Vita Deck will be reinstalled on $1 via FTP/Vitacompanion.']
];

function translateText(value, english) {
  if (!english) return value;
  const key = String(value || '').trim();
  if (I18N_EN[key]) return String(value).replace(key, I18N_EN[key]);
  for (const [pattern, replacement] of I18N_RULES) {
    if (pattern.test(key)) return key.replace(pattern, replacement);
  }
  return value;
}

const I18N_STATE = new WeakMap();

function labelUnnamedControls() {
  for (const element of $$('select, input, textarea')) {
    if (element.getAttribute('aria-label') || element.getAttribute('aria-labelledby')) continue;
    const wrapping = element.closest('label');
    let text = wrapping ? wrapping.textContent.trim() : '';
    if (!text && element.parentElement) {
      const label = element.parentElement.querySelector('label');
      if (label) text = label.textContent.trim();
    }
    if (!text) text = element.getAttribute('placeholder') || element.getAttribute('title') || '';
    if (!text) {
      if (element.tagName === 'SELECT') {
        const first = element.options && element.options[0] ? element.options[0].text : '';
        text = first || 'Auswahl';
      } else if (element.type === 'checkbox') {
        text = 'Option';
      } else {
        text = 'Eingabe';
      }
    }
    element.setAttribute('aria-label', text.slice(0, 80));
  }
}

function translateDom() {
  if (!state.config) return;
  const english = state.config.ui && state.config.ui.language === 'en';
  const root = document.body;
  if (!root) return;
  const textWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = textWalker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && !['SCRIPT', 'STYLE', 'CODE'].includes(parent.tagName)) {
      if (!I18N_STATE.has(node)) I18N_STATE.set(node, node.nodeValue);
      const original = I18N_STATE.get(node);
      const translated = translateText(original, english);
      if (translated !== original) node.nodeValue = translated;
      else if (!english) node.nodeValue = original;
    }
    node = textWalker.nextNode();
  }
  for (const element of $$('[placeholder], [title], [aria-label]')) {
    if (!I18N_STATE.has(element)) {
      I18N_STATE.set(element, {
        placeholder: element.getAttribute('placeholder'),
        title: element.getAttribute('title'),
        aria: element.getAttribute('aria-label')
      });
    }
    const original = I18N_STATE.get(element);
    for (const [attribute, key] of [['placeholder', 'placeholder'], ['title', 'title'], ['aria-label', 'aria']]) {
      const value = original[key];
      if (value == null) continue;
      const translated = translateText(value, english);
      element.setAttribute(attribute, translated);
    }
  }
  labelUnnamedControls();
}

function applyLanguagePlaceholders() {
  if (!state.config) return;
  const en = state.config.ui && state.config.ui.language === 'en';
  const map = en ? {
    '#deck-search': 'Search tiles (label, action, target) …',
    '#page-name': 'Page name',
    '#deck-title': 'Deck title',
    '#profile-name': 'Profile name',
    '#d2-url': 'http://127.0.0.1:7331',
    '#d2-token': 'Token from the Destiny 2 Tool',
    '#d2-path': 'C:\\Program Files\\Destiny 2 Tool\\Tool.exe',
    '#vita-setup-ip': '192.168.1.50'
  } : {
    '#deck-search': 'Tasten durchsuchen (Label, Aktion, Ziel) …',
    '#page-name': '',
    '#deck-title': '',
    '#profile-name': 'Profilname',
    '#d2-url': 'http://127.0.0.1:7331',
    '#d2-token': 'Token aus dem Destiny 2 Tool',
    '#d2-path': 'C:\\Program Files\\Destiny 2 Tool\\Tool.exe',
    '#vita-setup-ip': '192.168.1.50'
  };
  for (const [selector, value] of Object.entries(map)) {
    const node = $(selector);
    if (node) node.setAttribute('placeholder', value);
  }
}

function pairRequestText(request) {
  const consoleLabel = request.consoleId
    ? `Konsolen-ID ${String(request.consoleId).slice(0, 8)}…${String(request.consoleId).slice(-6)}`
    : 'keine Konsolen-ID (ältere Vita-App)';
  return `IP ${request.ip || '—'} · ${request.name || 'PS Vita'} · ${consoleLabel}`;
}

async function presentPairRequest(request) {
  const confirmed = await askConfirm({
    title: 'Neue Vita koppeln?',
    message: `${pairRequestText(request)} möchte sich mit dieser Brücke verbinden. Nur bestätigen, wenn die Vita dir gehört.`,
    confirmLabel: 'Koppeln erlauben',
    eyebrow: 'GERÄTE-KOPPLUNG',
    danger: false
  });
  const response = api ? await api.respondPair({ id: request.id, approve: confirmed === true }) : { ok: false };
  if (response && response.ok === false) {
    toast('Kopplung abgelaufen', 'Die Anfrage ist nicht mehr aktiv. Bitte auf der Vita erneut verbinden.', 'warn', 4000);
    return;
  }
  toast(
    confirmed ? 'Vita gekoppelt' : 'Kopplung abgelehnt',
    request.ip || '',
    confirmed ? 'success' : 'warn',
    3000
  );
}

async function queuePairRequest(request) {
  state.pairRequests.push({ ...request, receivedAt: Date.now() });
  if (state.pairRequests.length === 1) await processPairQueue();
}

async function processPairQueue() {
  while (state.pairRequests.length) {
    const next = state.pairRequests[0];
    if (Date.now() - (next.receivedAt || Date.now()) > 40000) {
      state.pairRequests.shift();
      continue;
    }
    if (modalResolve) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      continue;
    }
    await presentPairRequest(next);
    state.pairRequests.shift();
  }
}

const VIEW_META = {
  dashboard: {
    eyebrow: 'STREAM DECK FÜR DIE VITA',
    title: 'Übersicht',
    subtitle: 'Dein Destiny-2-Tool auf dem zweiten Bildschirm.'
  },
  deck: {
    eyebrow: 'TASTENFELD',
    title: 'Deck-Editor',
    subtitle: 'Acht Tasten pro Seite, bis zu acht Seiten. Alles wird live zur Vita übertragen.'
  },
  connection: {
    eyebrow: 'EINRICHTUNG',
    title: 'Verbindung',
    subtitle: 'Destiny 2 Tool anbinden, Brücke starten, Vita koppeln.'
  },
  doctor: {
    eyebrow: 'SELBSTTEST',
    title: 'Doctor',
    subtitle: 'Brücke, API, Zeit, VPK, Firewall und Backups prüfen.'
  },
  logs: {
    eyebrow: 'DIAGNOSE',
    title: 'Protokoll',
    subtitle: 'Anfragen, Aktionen und Fehler der letzten Sitzung.'
  },
  help: {
    eyebrow: 'ANLEITUNG',
    title: 'Hilfe & Installation',
    subtitle: 'Von der VPK auf die Vita bis zum ersten Tastendruck.'
  }
};

const state = {
  config: null,
  bridge: null,
  meta: null,
  statusData: null,
  logs: [],
  loadouts: [],
  plugins: null,
  pluginCatalog: null,
  selectedPage: 0,
  selectedButton: 0,
  view: 'dashboard',
  saveTimer: null,
  savePending: false,
  saving: false,
  configRevision: 0,
  polling: false,
  statusFetching: false,
  d2Test: null,
  compareMode: false,
  compareShots: [],
  undoDeck: null,
  deckSearch: '',
  history: [],
  historyIndex: -1,
  clipboard: null,
  selectedTiles: new Set(),
  dragIndex: -1,
  dragCopy: false,
  pageDragIndex: -1,
  templates: [],
  pageTemplates: [],
  pairRequests: [],
  lastScreenshot: null,
  screenshotPoll: null,
  liveTimer: null,
  liveUntil: 0,
  remoteTouch: null,
  doctor: null,
  obs: null,
  obsScenes: [],
  audit: null,
  backups: { deck: [], config: [] },
  logFilter: { search: '', type: '' },
  historyOpen: false,
  updateState: null,
  portableUpdate: null,
  heatmapSignature: '',
  healthSignature: ''
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'style') node.style.cssText = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function iconSvg(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.bolt}</svg>`;
}

function iconNode(name) {
  const text = String(name || '');
  if (text.startsWith('item:') && api && api.iconByHash) {
    const img = el('img', { class: 'icon-glyph tool-icon', alt: '' });
    api.iconByHash(text.slice(5)).then((result) => {
      if (result && result.ok && result.dataUrl) img.src = result.dataUrl;
    }).catch(() => {});
    return img;
  }
  const span = el('span', { class: 'icon-glyph', html: iconSvg(name) });
  return span.firstElementChild;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/* ---------- Profile, Verlauf und Tastenzwischenablage ---------- */

function deepEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function syncActiveProfile() {
  if (!state.config) return;
  if (!Array.isArray(state.config.profiles) || !state.config.profiles.length) {
    state.config.profiles = [{ id: 'default', name: 'Standard', deck: clone(state.config.deck) }];
    state.config.activeProfile = 'default';
  }
  let active = state.config.profiles.find((profile) => profile.id === state.config.activeProfile);
  if (!active) {
    active = state.config.profiles[0];
    state.config.activeProfile = active.id;
  }
  active.deck = clone(state.config.deck);
}

function historySnapshot(label) {
  syncActiveProfile();
  return {
    label,
    config: clone(state.config),
    selectedPage: state.selectedPage,
    selectedButton: state.selectedButton
  };
}

function updateHistoryButtons() {
  const undoButton = $('#btn-undo');
  const redoButton = $('#btn-redo');
  if (undoButton) undoButton.disabled = state.historyIndex <= 0;
  if (redoButton) redoButton.disabled = state.historyIndex >= state.history.length - 1;
}

function pushHistory(label) {
  if (!state.config) return;
  const snapshot = historySnapshot(label);
  const top = state.history[state.historyIndex];
  if (top && deepEqual(top.config, snapshot.config)) return;
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);
  if (state.history.length > 60) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function restoreHistory(entry) {
  if (!entry) return;
  state.config = clone(entry.config);
  state.selectedPage = Math.max(0, Math.min(entry.selectedPage || 0, state.config.deck.pages.length - 1));
  state.selectedButton = Math.max(0, Math.min(entry.selectedButton || 0, 7));
  applyRendererTheme(state.config.deck.theme, state.config.ui.themePreset);
  scheduleSave();
  renderEditor();
  renderDashboard();
  if (state.view === 'connection') renderConnection();
}

function undo() {
  if (state.historyIndex <= 0) {
    toast('Rückgängig', 'Kein früherer Stand vorhanden.', 'info', 1600);
    return;
  }
  state.historyIndex -= 1;
  const entry = state.history[state.historyIndex];
  restoreHistory(entry);
  toast('Rückgängig', entry.label || 'Letzte Änderung', 'success', 1600);
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) {
    toast('Wiederholen', 'Kein neuerer Stand vorhanden.', 'info', 1600);
    return;
  }
  state.historyIndex += 1;
  const entry = state.history[state.historyIndex];
  restoreHistory(entry);
  toast('Wiederholt', entry.label || 'Änderung', 'success', 1600);
}

function copyTile() {
  const page = selectedPage();
  if (!page) return;
  const indexes = state.selectedTiles.size > 1
    ? [...state.selectedTiles].sort((a, b) => a - b)
    : [state.selectedButton];
  state.clipboard = indexes.map((index) => clone(page.buttons[index])).filter(Boolean);
  toast(
    indexes.length > 1 ? 'Tasten kopiert' : 'Taste kopiert',
    indexes.length > 1 ? `${indexes.length} Tasten` : (page.buttons[indexes[0]] || {}).label || 'Leere Taste',
    'success',
    1800
  );
}

function fillSelection() {
  const page = selectedPage();
  if (!page) return;
  const indexes = [...state.selectedTiles].filter((index) => Number.isInteger(index) && index >= 0 && index < page.buttons.length);
  if (indexes.length < 2) {
    toast('Auswahl füllen', 'Mindestens zwei Tasten markieren (Strg+Klick).', 'info', 2200);
    return;
  }
  const template = clone(page.buttons[state.selectedButton]);
  indexes.forEach((index) => {
    const copy = clone(template);
    copy.id = `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}_${index}`;
    page.buttons[index] = copy;
  });
  pushHistory('Auswahl füllen');
  scheduleSave();
  renderEditor();
  toast('Auswahl gefüllt', `${indexes.length} Tasten`, 'success', 1800);
}

function clearSelection() {
  const page = selectedPage();
  if (!page) return;
  const indexes = [...state.selectedTiles].filter((index) => Number.isInteger(index) && index >= 0 && index < page.buttons.length);
  const targets = indexes.length ? indexes : [state.selectedButton];
  targets.forEach((index) => {
    page.buttons[index] = {
      id: `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}_${index}`,
      label: '', sub: '', icon: 'bolt', color: '#9a9aa2', op: 'none', target: '',
      method: 'GET', paramType: 'auto', confirm: false, wide: false, favorite: false,
      badgeMode: 'auto', badgeKey: 'auto', badgeText: ''
    };
  });
  pushHistory('Tasten leeren');
  scheduleSave();
  renderEditor();
  toast('Tasten geleert', `${targets.length} Tasten`, 'info', 1800);
}

function pasteTile() {
  const page = selectedPage();
  if (!state.clipboard || !state.config || !page) {
    toast('Nichts zum Einfügen', 'Zuerst eine Taste kopieren.', 'info', 1800);
    return;
  }
  const source = Array.isArray(state.clipboard) ? state.clipboard : [state.clipboard];
  const start = state.selectedButton;
  source.forEach((entry, offset) => {
    const target = start + offset;
    if (target >= page.buttons.length) return;
    const pasted = clone(entry);
    pasted.id = `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}_${offset}`;
    page.buttons[target] = pasted;
  });
  pushHistory(source.length > 1 ? 'Tasten einfügen' : 'Taste einfügen');
  scheduleSave();
  renderEditor();
  toast(
    source.length > 1 ? 'Tasten eingefügt' : 'Taste eingefügt',
    source.length > 1 ? `${source.length} Tasten` : (source[0] || {}).label || 'Leere Taste',
    'success',
    1800
  );
}

function clearTiles(indexes, label) {
  const page = selectedPage();
  if (!page || !state.config) return;
  const targets = (indexes && indexes.length ? indexes : [state.selectedButton])
    .filter((index) => index >= 0 && index < page.buttons.length);
  if (!targets.length) return;
  targets.forEach((index) => {
    const empty = clone(page.buttons[index] || {});
    empty.label = '';
    empty.sub = '';
    empty.icon = '';
    empty.op = 'none';
    empty.slot = 0;
    empty.code = '';
    page.buttons[index] = empty;
  });
  pushHistory(label || (targets.length > 1 ? 'Tasten leeren' : 'Taste leeren'));
  scheduleSave();
  renderEditor();
  toast(targets.length > 1 ? 'Tasten geleert' : 'Taste geleert',
    `${targets.length} ${targets.length === 1 ? 'Taste' : 'Tasten'}`, 'success', 1600);
}

function applyToolDrop(payload, page, index) {
  if (!payload || !page || !page.buttons[index]) return;
  const existing = page.buttons[index];
  const theme = (state.config && state.config.deck && state.config.deck.theme) || {};
  const makeId = () => `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  if (payload.kind === 'loadout') {
    page.buttons[index] = {
      ...clone(existing),
      label: String(payload.title || 'Loadout').slice(0, 40),
      sub: 'Loadout',
      icon: 'loadout',
      color: theme.accent2 || COLORS[1],
      op: 'loadout',
      target: String(payload.id || ''),
      confirm: false
    };
  } else {
    page.buttons[index] = {
      ...clone(existing),
      id: existing.id || makeId(),
      label: String(payload.title || 'Item').slice(0, 40),
      sub: String(payload.sub || '').slice(0, 60),
      icon: payload.hash ? `item:${payload.hash}` : 'star',
      color: theme.accent || COLORS[0],
      op: 'item',
      target: String(payload.hash || ''),
      confirm: false
    };
  }
  pushHistory('Aus Tool übernehmen');
  scheduleSave();
  renderEditor();
  toast('Aus Tool übernommen', String(payload.title || ''), 'success', 2200);
}

function profileById(id) {
  return (state.config && state.config.profiles || []).find((profile) => profile.id === id) || null;
}

function renderProfiles() {
  if (!state.config) return;
  const select = $('#profile-select');
  const nameInput = $('#profile-name');
  if (!select) return;
  const profiles = state.config.profiles || [];
  select.replaceChildren(...profiles.map((profile) => el('option', {
    value: profile.id,
    selected: profile.id === state.config.activeProfile
  }, profile.name)));
  const active = profileById(state.config.activeProfile) || profiles[0];
  if (nameInput) nameInput.value = active ? active.name : '';
}

function switchProfile(id) {
  if (!state.config || id === state.config.activeProfile) return;
  syncActiveProfile();
  const profile = profileById(id);
  if (!profile) return;
  state.config.activeProfile = profile.id;
  state.config.deck = clone(profile.deck);
  state.selectedPage = 0;
  state.selectedButton = 0;
  pushHistory('Profil wechseln');
  scheduleSave();
  applyRendererTheme(state.config.deck.theme, state.config.ui.themePreset);
  renderEditor();
  toast('Profil', profile.name, 'info', 1800);
}

function addProfile() {
  if (!state.config) return;
  syncActiveProfile();
  const deck = clone(state.config.deck);
  const id = `profile_${Date.now().toString(36)}`;
  const name = `Profil ${state.config.profiles.length + 1}`;
  state.config.profiles.push({ id, name, deck });
  state.config.activeProfile = id;
  state.config.deck = clone(deck);
  state.selectedPage = 0;
  state.selectedButton = 0;
  pushHistory('Profil anlegen');
  scheduleSave();
  renderEditor();
  toast('Profil angelegt', name, 'success', 1800);
}

function duplicateProfile() {
  if (!state.config) return;
  syncActiveProfile();
  const active = profileById(state.config.activeProfile);
  if (!active) return;
  const id = `profile_${Date.now().toString(36)}`;
  const name = `${active.name} Kopie`.slice(0, 24);
  const deck = clone(state.config.deck);
  state.config.profiles.push({ id, name, deck });
  state.config.activeProfile = id;
  state.config.deck = clone(deck);
  state.selectedPage = 0;
  state.selectedButton = 0;
  pushHistory('Profil duplizieren');
  scheduleSave();
  renderEditor();
  toast('Profil dupliziert', name, 'success', 1800);
}

function renameProfile(name) {
  if (!state.config) return;
  const active = profileById(state.config.activeProfile);
  if (!active) return;
  const cleaned = String(name || '').trim().slice(0, 24);
  if (!cleaned || cleaned === active.name) return;
  active.name = cleaned;
  pushHistory('Profil umbenennen');
  scheduleSave();
  renderProfiles();
}

async function deleteProfile() {
  if (!state.config) return;
  const profiles = state.config.profiles || [];
  if (profiles.length <= 1) {
    toast('Letztes Profil', 'Mindestens ein Profil muss bestehen bleiben.', 'warn', 2200);
    return;
  }
  const active = profileById(state.config.activeProfile);
  const confirmed = await askConfirm({
    title: `Profil „${active ? active.name : 'Profil'}“ löschen?`,
    message: 'Das Profil und sein Deck werden entfernt. Die anderen Profile bleiben erhalten.',
    confirmLabel: 'Profil löschen'
  });
  if (!confirmed) return;
  const index = profiles.findIndex((profile) => profile.id === state.config.activeProfile);
  profiles.splice(index, 1);
  const next = profiles[Math.max(0, index - 1)];
  state.config.activeProfile = next.id;
  state.config.deck = clone(next.deck);
  state.selectedPage = 0;
  state.selectedButton = 0;
  pushHistory('Profil löschen');
  scheduleSave();
  renderEditor();
  toast('Profil gelöscht', next.name, 'info', 1800);
}

function renderTemplates() {
  const select = $('#template-select');
  if (!select || !state.config) return;
  const templates = Array.isArray(state.config.templates) ? state.config.templates : [];
  const current = select.value;
  select.replaceChildren(
    el('option', { value: '' }, templates.length ? 'Eigene Vorlage …' : 'Noch keine eigene Vorlage'),
    ...templates.map((template) => el('option', {
      value: template.id,
      selected: template.id === current
    }, `${template.name} · ${template.deck.pages.length} S.`))
  );
  const remove = $('#btn-delete-template');
  if (remove) remove.disabled = !templates.length;
}

function saveTemplate() {
  if (!state.config) return;
  const suggested = `${state.config.deck.title || 'Deck'} ${new Date().toLocaleDateString('de-DE')}`.slice(0, 32);
  const name = String(window.prompt('Name der eigenen Vorlage:', suggested) || '').trim().slice(0, 32);
  if (!name) return;
  syncActiveProfile();
  if (!Array.isArray(state.config.templates)) state.config.templates = [];
  const id = `template_${Date.now().toString(36)}`;
  state.config.templates.push({
    id,
    name,
    createdAt: Date.now(),
    deck: clone(state.config.deck)
  });
  if (state.config.templates.length > 12) state.config.templates.shift();
  pushHistory('Vorlage speichern');
  scheduleSave();
  renderTemplates();
  toast('Vorlage gespeichert', name, 'success', 2200);
}

async function loadTemplate(id) {
  if (!state.config || !id) return;
  const template = (state.config.templates || []).find((entry) => entry.id === id);
  if (!template) return;
  const confirmed = await askConfirm({
    title: `Eigene Vorlage „${template.name}“ laden?`,
    message: `${template.deck.pages.length} Seite(n) ersetzen das aktuelle Deck. Eine Sicherung wird automatisch angelegt.`,
    confirmLabel: 'Vorlage laden',
    eyebrow: 'EIGENE VORLAGE'
  });
  if (!confirmed) return;
  await api.backupDeck(state.config.deck);
  state.undoDeck = clone(state.config.deck);
  state.config.deck = clone(template.deck);
  state.selectedPage = 0;
  state.selectedButton = 0;
  state.selectedTiles.clear();
  pushHistory('Eigene Vorlage laden');
  scheduleSave();
  renderEditor();
  $('#btn-undo-preset').hidden = false;
  toast('Vorlage geladen', template.name, 'success');
}

async function deleteTemplate() {
  if (!state.config) return;
  const select = $('#template-select');
  const id = select ? select.value : '';
  if (!id) {
    toast('Keine Vorlage gewählt', 'Zuerst eine eigene Vorlage auswählen.', 'info', 1800);
    return;
  }
  const template = (state.config.templates || []).find((entry) => entry.id === id);
  if (!template) return;
  const confirmed = await askConfirm({
    title: `Vorlage „${template.name}“ löschen?`,
    message: 'Nur die gespeicherte Vorlage wird entfernt. Das aktuelle Deck bleibt unverändert.',
    confirmLabel: 'Vorlage löschen'
  });
  if (!confirmed) return;
  state.config.templates = state.config.templates.filter((entry) => entry.id !== id);
  pushHistory('Vorlage löschen');
  scheduleSave();
  renderTemplates();
  toast('Vorlage gelöscht', template.name, 'info', 1800);
}

function renderPageTemplates() {
  const select = $('#page-template-select');
  if (!select || !state.config) return;
  const templates = Array.isArray(state.config.pageTemplates) ? state.config.pageTemplates : [];
  const current = select.value;
  select.replaceChildren(
    el('option', { value: '' }, templates.length ? 'Seitenvorlage …' : 'Noch keine Seitenvorlage'),
    ...templates.map((template) => el('option', {
      value: template.id,
      selected: template.id === current
    }, `${template.name} · ${template.page.cols}×${template.page.rows}`))
  );
  const remove = $('#btn-delete-page-template');
  if (remove) remove.disabled = !templates.length;
}

function savePageTemplate() {
  if (!state.config) return;
  const page = state.config.deck.pages[state.selectedPage];
  if (!page) return;
  const suggested = (page.name || 'Seite').slice(0, 32);
  const name = String(window.prompt('Name der Seitenvorlage:', suggested) || '').trim().slice(0, 32);
  if (!name) return;
  if (!Array.isArray(state.config.pageTemplates)) state.config.pageTemplates = [];
  state.config.pageTemplates.push({
    id: `page_template_${Date.now().toString(36)}`,
    name,
    createdAt: Date.now(),
    page: clone(page)
  });
  if (state.config.pageTemplates.length > 16) state.config.pageTemplates.shift();
  pushHistory('Seitenvorlage speichern');
  scheduleSave();
  renderPageTemplates();
  toast('Vorlage gespeichert', name, 'success', 2200);
}

async function insertPageTemplate(id) {
  if (!state.config || !id) return;
  const template = (state.config.pageTemplates || []).find((entry) => entry.id === id);
  if (!template) return;
  if (state.config.deck.pages.length >= 8) {
    toast('Maximal 8 Seiten', 'Mehr Seiten unterstützt die Vita-App nicht.', 'warn', 2200);
    return;
  }
  const confirmed = await askConfirm({
    title: `Seitenvorlage „${template.name}“ einfügen?`,
    message: 'Die Seite wird als neue letzte Seite eingefügt. Das aktuelle Deck bleibt sonst unverändert.',
    confirmLabel: 'Einfügen',
    eyebrow: 'SEITENVORLAGE'
  });
  if (!confirmed) return;
  const page = clone(template.page);
  page.id = `page_template_${Date.now().toString(36)}`;
  page.name = template.name.slice(0, 20);
  state.config.deck.pages.push(page);
  state.selectedPage = state.config.deck.pages.length - 1;
  state.selectedButton = 0;
  state.selectedTiles.clear();
  pushHistory('Seitenvorlage einfügen');
  scheduleSave();
  renderEditor();
  toast('Seite eingefügt', template.name, 'success', 2200);
}

async function deletePageTemplate() {
  if (!state.config) return;
  const select = $('#page-template-select');
  const id = select ? select.value : '';
  if (!id) {
    toast('Keine Vorlage gewählt', 'Zuerst eine Seitenvorlage auswählen.', 'info', 1800);
    return;
  }
  const template = (state.config.pageTemplates || []).find((entry) => entry.id === id);
  if (!template) return;
  const confirmed = await askConfirm({
    title: `Seitenvorlage „${template.name}“ löschen?`,
    message: 'Nur die gespeicherte Seitenvorlage wird entfernt. Das aktuelle Deck bleibt unverändert.',
    confirmLabel: 'Löschen'
  });
  if (!confirmed) return;
  state.config.pageTemplates = state.config.pageTemplates.filter((entry) => entry.id !== id);
  pushHistory('Seitenvorlage löschen');
  scheduleSave();
  renderPageTemplates();
  toast('Vorlage gelöscht', template.name, 'info', 1800);
}

async function exportPageFile() {
  if (!state.config) return;
  const page = state.config.deck.pages[state.selectedPage];
  if (!page) return;
  const result = await api.exportItem({ kind: 'page', name: page.name || 'Seite', data: page });
  if (result.ok) toast('Exportiert', result.path, 'success', 3000);
  else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error');
}

async function importPageFile() {
  if (!state.config) return;
  const result = await api.importItem('page');
  if (result.canceled) return;
  if (!result.ok) {
    toast('Import fehlgeschlagen', result.error || '', 'error');
    return;
  }
  if (state.config.deck.pages.length >= 8) {
    toast('Maximal 8 Seiten', 'Mehr Seiten unterstützt die Vita-App nicht.', 'warn', 2200);
    return;
  }
  const page = clone(result.data);
  page.id = `page_import_${Date.now().toString(36)}`;
  page.name = String(page.name || 'Import').slice(0, 20);
  state.config.deck.pages.push(page);
  state.selectedPage = state.config.deck.pages.length - 1;
  state.selectedButton = 0;
  state.selectedTiles.clear();
  pushHistory('Seite importieren');
  scheduleSave();
  renderEditor();
  toast('Importiert', page.name, 'success', 2200);
}

async function exportProfileFile() {
  if (!state.config) return;
  syncActiveProfile();
  const profile = profileById(state.config.activeProfile);
  if (!profile) return;
  const result = await api.exportItem({ kind: 'profile', name: profile.name || 'Profil', data: profile });
  if (result.ok) toast('Exportiert', result.path, 'success', 3000);
  else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error');
}

async function importProfileFile() {
  if (!state.config) return;
  const result = await api.importItem('profile');
  if (result.canceled) return;
  if (!result.ok) {
    toast('Import fehlgeschlagen', result.error || '', 'error');
    return;
  }
  const profile = clone(result.data);
  if (!profile.deck || !Array.isArray(profile.deck.pages)) {
    toast('Import fehlgeschlagen', 'Profil enthält kein Deck.', 'error');
    return;
  }
  profile.id = `profile_${Date.now().toString(36)}`;
  profile.name = String(profile.name || 'Profil').slice(0, 24);
  syncActiveProfile();
  state.config.profiles.push(profile);
  state.config.activeProfile = profile.id;
  pushHistory('Profil importieren');
  scheduleSave();
  renderProfiles();
  renderEditor();
  toast('Importiert', profile.name, 'success', 2200);
}

function duplicatePage() {  if (!state.config) return;
  if (state.config.deck.pages.length >= 8) {
    toast('Maximal 8 Seiten', 'Mehr Seiten unterstützt die Vita-App nicht.', 'warn');
    return;
  }
  const page = selectedPage();
  if (!page) return;
  const copy = clone(page);
  const stamp = Date.now().toString(36);
  copy.id = `page_${stamp}`;
  copy.name = `${page.name} Kopie`.slice(0, 20);
  copy.buttons = copy.buttons.map((button, index) => ({
    ...button,
    id: `${button.id.slice(0, 34)}_${stamp.slice(-3)}${index}`
  }));
  const index = state.selectedPage + 1;
  state.config.deck.pages.splice(index, 1, copy);
  state.selectedPage = index;
  state.selectedButton = 0;
  pushHistory('Seite duplizieren');
  scheduleSave();
  renderEditor();
  toast('Seite dupliziert', copy.name, 'success', 1800);
}

function createFavoritesPage() {
  if (!state.config) return;
  const buttons = [];
  for (const page of state.config.deck.pages) {
    for (const button of page.buttons || []) {
      if (button.favorite && buttons.length < 8) {
        buttons.push({
          ...clone(button),
          id: `fav_${Date.now().toString(36)}_${buttons.length}`
        });
      }
    }
  }
  if (!buttons.length) {
    toast('Keine Favoriten', 'Markiere zuerst Tasten im Inspector mit dem Stern.', 'warn', 4200);
    return;
  }
  let page = state.config.deck.pages.find((entry) => entry.name === 'Favoriten');
  if (!page) {
    if (state.config.deck.pages.length >= 8) {
      toast('Maximal 8 Seiten', 'Lösche zuerst eine Seite oder benenne sie in „Favoriten“ um.', 'warn');
      return;
    }
    page = { id: `page_fav_${Date.now().toString(36)}`, name: 'Favoriten', buttons: [] };
    state.config.deck.pages.push(page);
  }
  while (buttons.length < 8) {
    buttons.push({
      id: `fav_empty_${Date.now().toString(36)}_${buttons.length}`,
      label: '',
      sub: '',
      icon: 'bolt',
      color: '#9a9aa2',
      op: 'none',
      target: '',
      method: 'GET',
      confirm: false,
      badgeMode: 'auto',
      badgeKey: 'auto',
      badgeText: '',
      favorite: false
    });
  }
  page.buttons = buttons;
  state.selectedPage = state.config.deck.pages.indexOf(page);
  state.selectedButton = 0;
  pushHistory('Favoriten-Seite');
  scheduleSave();
  renderEditor();
  toast('Favoriten-Seite', `${buttons.length} Tasten übernommen.`, 'success', 3000);
}

async function exportDeck() {
  if (!state.config) return;
  syncActiveProfile();
  const result = await api.exportDeck(state.config.deck);
  if (result.ok) toast('Deck exportiert', result.path, 'success', 5000);
  else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error', 5000);
}

async function applyImportedDeck(result) {
  if (!result || !result.ok) {
    toast('Import fehlgeschlagen', (result && result.error) || 'Unbekannter Fehler.', 'error', 6000);
    return;
  }
  const summary = result.summary || {};
  const confirmed = await askConfirm({
    title: `Deck „${summary.name || result.deck.title}“ importieren?`,
    message: `${summary.pages || result.deck.pages.length} Seite(n), ${summary.buttons || 0} Tasten. Das aktuelle Deck wird ersetzt; eine Sicherung wird angelegt.`,
    confirmLabel: 'Deck importieren',
    eyebrow: 'DECK-IMPORT'
  });
  if (!confirmed) return;
  await api.backupDeck(state.config.deck);
  state.undoDeck = clone(state.config.deck);
  state.config.deck = result.deck;
  state.selectedPage = 0;
  state.selectedButton = 0;
  state.selectedTiles.clear();
  state.selectedTiles.add(0);
  pushHistory('Deck importieren');
  scheduleSave();
  renderEditor();
  $('#btn-undo-preset').hidden = false;
  toast('Deck importiert', summary.name || result.deck.title, 'success', 4000);
}

async function importDeck() {
  if (!api) return;
  const result = await api.importDeck();
  if (result.canceled) return;
  await applyImportedDeck(result);
}

/* ---------- Deck-Merge ---------- */

const MERGE_STRATEGY_LABELS = {
  incoming: 'Import gewinnt',
  current: 'Lokal gewinnt',
  manual: 'Nur prüfen'
};

const MERGE_KIND_LABELS = {
  'button-changed': 'Taste geändert',
  'button-added': 'Taste hinzugefügt',
  'button-deleted': 'Taste gelöscht',
  'page-added': 'Seite hinzugefügt',
  'page-deleted': 'Seite gelöscht',
  'page-name': 'Seitenname',
  'page-cols': 'Spalten',
  'page-rows': 'Zeilen'
};

let mergeSession = null;

function mergeApiReady() {
  return Boolean(api &&
    typeof api.importDeck === 'function' &&
    typeof api.mergePreview === 'function' &&
    typeof api.mergeApply === 'function');
}

function mergeDeckLookup(deck) {
  const pages = new Map();
  if (!deck || !Array.isArray(deck.pages)) return pages;
  deck.pages.forEach((page) => {
    if (page && typeof page === 'object' && page.id) pages.set(String(page.id), page);
  });
  return pages;
}

function mergeConflictInfo(conflict) {
  const item = conflict && typeof conflict === 'object' ? conflict : {};
  const pageId = String(item.pageId || '');
  const incomingPages = mergeDeckLookup(mergeSession && mergeSession.incoming);
  const currentPages = mergeDeckLookup(state.config && state.config.deck);
  const page = currentPages.get(pageId) || incomingPages.get(pageId) || null;
  const pageName = page && page.name ? String(page.name) : (pageId || 'Unbekannte Seite');
  let buttonLabel = String(item.label || '');
  if (!buttonLabel && page && Array.isArray(page.buttons)) {
    const found = page.buttons.find((button) => button && String(button.id || '') === String(item.buttonId || ''));
    if (found) buttonLabel = String(found.label || '');
  }
  const button = item.buttonId ? (buttonLabel || `Taste ${item.buttonId}`) : '—';
  const kind = MERGE_KIND_LABELS[item.kind] || String(item.field || item.kind || 'Konflikt');
  return { page: pageName, button, kind };
}

function closeMergeDialog() {
  const backdrop = $('#merge-backdrop');
  if (backdrop) backdrop.hidden = true;
  mergeSession = null;
}

function renderMergePreview(result, strategy) {
  const summary = result.summary && typeof result.summary === 'object' ? result.summary : {};
  const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];
  const summaryBox = $('#merge-summary');
  if (summaryBox) {
    const chips = [
      ['Seiten', summary.pages || 0],
      ['Tasten', summary.buttons || 0],
      ['Konflikte', conflicts.length],
      ['+ Seiten', summary.addedPages || 0],
      ['~ Seiten', summary.changedPages || 0],
      ['− Seiten', summary.removedPages || 0],
      ['+ Tasten', summary.addedButtons || 0],
      ['~ Tasten', summary.changedButtons || 0],
      ['− Tasten', summary.removedButtons || 0]
    ];
    summaryBox.replaceChildren(
      el('div', { class: 'merge-summary-grid' }, chips.map(([label, value]) => el('span', { class: 'merge-chip' }, [
        el('strong', { text: String(value) }),
        el('span', { text: label })
      ]))),
      el('p', { class: 'hint', text: `Strategie: ${MERGE_STRATEGY_LABELS[strategy] || strategy}` })
    );
  }
  const conflictBox = $('#merge-conflicts');
  if (conflictBox) {
    if (!conflicts.length) {
      conflictBox.replaceChildren(el('p', { class: 'merge-ok', text: 'Keine Konflikte – der Import kann ohne Rückfrage übernommen werden.' }));
    } else {
      conflictBox.replaceChildren(
        el('div', { class: 'merge-conflict-head', text: `${conflicts.length} Konflikt(e)` }),
        el('div', { class: 'merge-conflict-row is-head' }, [
          el('span', { text: 'Seite' }),
          el('span', { text: 'Taste' }),
          el('span', { text: 'Art' })
        ]),
        ...conflicts.map((conflict) => {
          const info = mergeConflictInfo(conflict);
          return el('div', { class: 'merge-conflict-row' }, [
            el('span', { class: 'merge-conflict-page', text: info.page, title: info.page }),
            el('span', { class: 'merge-conflict-button', text: info.button, title: info.button }),
            el('span', { class: 'merge-conflict-kind', text: info.kind, title: info.kind })
          ]);
        })
      );
    }
  }
  const hint = $('#merge-hint');
  if (hint) {
    hint.textContent = strategy === 'manual'
      ? 'Manueller Modus: nur Vorschau. Es wird nichts übernommen; Konflikte bleiben zur Prüfung stehen.'
      : 'Beim Zusammenführen wird vorher eine Sicherung des aktuellen Decks angelegt.';
  }
  const apply = $('#merge-apply');
  if (apply) {
    apply.disabled = strategy === 'manual' || !result.ok;
    apply.textContent = 'Zusammenführen';
  }
}

async function runMergePreview(strategy) {
  const session = mergeSession;
  if (!session) return;
  const requestId = ++session.requestId;
  session.strategy = strategy;
  session.preview = null;
  session.previewHash = '';
  session.confirming = false;
  const apply = $('#merge-apply');
  if (apply) {
    apply.disabled = true;
    apply.textContent = 'Zusammenführen';
  }
  const summaryBox = $('#merge-summary');
  if (summaryBox) summaryBox.textContent = 'Vorschau wird berechnet …';
  const conflictBox = $('#merge-conflicts');
  if (conflictBox) conflictBox.replaceChildren();
  const hint = $('#merge-hint');
  if (hint) hint.textContent = '';
  let result = null;
  try {
    result = await api.mergePreview({ incoming: session.incoming, strategy });
  } catch (error) {
    result = { ok: false, error: error.message || 'Vorschau fehlgeschlagen.' };
  }
  if (mergeSession !== session || session.requestId !== requestId) return;
  if (!result || result.ok !== true) {
    if (summaryBox) summaryBox.textContent = 'Vorschau fehlgeschlagen.';
    if (hint) hint.textContent = (result && result.error) || 'Unbekannter Fehler.';
    return;
  }
  session.preview = result;
  session.previewHash = typeof result.previewHash === 'string' ? result.previewHash : '';
  renderMergePreview(result, strategy);
}

async function requestMergeApply() {
  const session = mergeSession;
  if (!session || !session.preview || session.strategy === 'manual') return;
  const apply = $('#merge-apply');
  const hint = $('#merge-hint');
  if (!session.confirming) {
    session.confirming = true;
    if (apply) apply.textContent = 'Wirklich übernehmen';
    if (hint) hint.textContent = 'Bestätigen: Der Import wird jetzt übernommen und das aktuelle Deck vorher gesichert.';
    return;
  }
  session.confirming = false;
  if (apply) {
    apply.disabled = true;
    apply.textContent = 'Führe zusammen …';
  }
  if (hint) hint.textContent = 'Deck wird zusammengeführt …';
  let result = null;
  try {
    result = await api.mergeApply({
      incoming: session.incoming,
      strategy: session.strategy,
      previewHash: session.previewHash,
      confirmed: true
    });
  } catch (error) {
    result = { ok: false, error: error.message || 'Zusammenführen fehlgeschlagen.' };
  }
  if (mergeSession !== session) return;
  if (result && result.status === 409) {
    if (apply) {
      apply.disabled = true;
      apply.textContent = 'Zusammenführen';
    }
    if (hint) hint.textContent = 'Vorschau veraltet, neu prüfen …';
    toast('Vorschau veraltet', 'Vorschau veraltet, neu prüfen.', 'warn', 6000);
    await runMergePreview(session.strategy);
    return;
  }
  if (!result || result.ok !== true) {
    if (apply) {
      apply.disabled = false;
      apply.textContent = 'Zusammenführen';
    }
    if (result && Array.isArray(result.conflicts) && result.conflicts.length) {
      renderMergePreview({ ok: true, conflicts: result.conflicts, summary: result.summary || {} }, session.strategy);
      if (apply) apply.disabled = true;
    }
    if (hint) hint.textContent = (result && result.error) || 'Zusammenführen fehlgeschlagen.';
    toast('Zusammenführen fehlgeschlagen', (result && result.error) || 'Unbekannter Fehler.', 'error', 6500);
    return;
  }
  const summary = result.summary && typeof result.summary === 'object'
    ? result.summary
    : (session.preview && session.preview.summary) || {};
  const backup = String(result.backup || '');
  const warnings = Array.isArray(result.warnings) ? result.warnings.filter(Boolean) : [];
  closeMergeDialog();
  if (result.config && typeof result.config === 'object' && result.config.deck) {
    state.config = result.config;
  } else if (result.deck) {
    state.config.deck = result.deck;
  }
  state.bridge = result.bridge || state.bridge;
  const pages = state.config && state.config.deck && Array.isArray(state.config.deck.pages) ? state.config.deck.pages : [];
  state.selectedPage = Math.max(0, Math.min(state.selectedPage, pages.length - 1));
  const activePage = pages[state.selectedPage];
  const buttonCount = activePage && Array.isArray(activePage.buttons) ? activePage.buttons.length : 0;
  state.selectedButton = Math.max(0, Math.min(state.selectedButton, buttonCount - 1));
  state.selectedTiles.clear();
  if (buttonCount) state.selectedTiles.add(state.selectedButton);
  state.heatmapSignature = '';
  pushHistory('Deck zusammenführen');
  renderEditor();
  toast(
    'Deck zusammengeführt',
    `${Number(summary.pages) || pages.length} Seite(n), ${Number(summary.buttons) || 0} Taste(n)${backup ? ` · Sicherung: ${backup}` : ' · Sicherung angelegt'}`,
    'success',
    6500
  );
  if (warnings.length) toast('Hinweise', warnings.join(' '), 'warn', 7000);
}

async function openMergeDialog() {
  if (!state.config) return;
  if (!mergeApiReady()) {
    toast('Deck zusammenführen', 'Diese Funktion ist in dieser Version nicht verfügbar.', 'warn', 5000);
    return;
  }
  try {
    const imported = await api.importDeck();
    if (!imported || imported.canceled) return;
    if (!imported.ok || !imported.deck || !Array.isArray(imported.deck.pages)) {
      toast('Zusammenführen nicht möglich', (imported && imported.error) || 'Die Datei enthält kein gültiges Deck.', 'error', 6000);
      return;
    }
    const deck = imported.deck;
    const pages = deck.pages.length;
    const buttons = deck.pages.reduce((sum, page) => sum + (page && Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
    const name = deck.title || (imported.summary && imported.summary.name) || 'Import-Deck';
    mergeSession = { incoming: deck, strategy: 'incoming', preview: null, requestId: 0, confirming: false };
    const title = $('#merge-title');
    if (title) title.textContent = `„${name}“ zusammenführen`;
    const subtitle = $('#merge-subtitle');
    if (subtitle) subtitle.textContent = `${pages} Seite(n), ${buttons} Taste(n) im Import. Wähle, welcher Stand bei Konflikten gewinnt.`;
    const strategy = $('#merge-strategy');
    if (strategy) strategy.value = 'incoming';
    const apply = $('#merge-apply');
    if (apply) {
      apply.disabled = true;
      apply.textContent = 'Zusammenführen';
    }
    const conflicts = $('#merge-conflicts');
    if (conflicts) conflicts.replaceChildren();
    const hint = $('#merge-hint');
    if (hint) hint.textContent = '';
    const backdrop = $('#merge-backdrop');
    if (backdrop) backdrop.hidden = false;
    if (strategy) strategy.focus();
    await runMergePreview('incoming');
  } catch (error) {
    toast('Zusammenführen nicht möglich', error.message || 'Unbekannter Fehler.', 'error', 6500);
  }
}

function bundleSignatureInfo(result) {
  const rawStatus = result && (result.signatureStatus || (typeof result.signature === 'string' ? result.signature : ''));
  const status = String(rawStatus || '').toLowerCase();
  const signatureObject = result && result.signature && typeof result.signature === 'object' ? result.signature : null;
  const signed = Boolean(result && (result.signed === true || status === 'valid' || status === 'signed' || (signatureObject && (signatureObject.valid === true || signatureObject.signed === true))));
  const signer = String(
    (result && (result.signer || result.signerName || result.publicKey)) ||
    (signatureObject && (signatureObject.signer || signatureObject.name || signatureObject.publicKey)) ||
    ''
  );
  const verified = status === 'valid' || Boolean(signatureObject && signatureObject.valid === true);
  const label = signed
    ? `signiert${verified ? ' · Signatur gültig' : ''}${signer ? ` · Signer: ${signer}` : ' · Signer unbekannt'}`
    : 'unsigniert';
  return { signed, signer, label };
}

async function exportDeckBundle() {
  if (!api || !state.config || typeof api.exportDeckBundle !== 'function') {
    toast('Deck-Bundle', 'Export ist nicht verfügbar.', 'warn', 4000);
    return;
  }
  try {
    const result = await api.exportDeckBundle({ deck: state.config.deck, name: state.config.deck.title });
    if (!result || result.ok === false) {
      if (!result || !result.canceled) toast('Bundle-Export fehlgeschlagen', (result && result.error) || '', 'error', 6000);
      return;
    }
    const signature = result.signed ? 'signiert' : 'unsigniert';
    toast('Bundle exportiert', `${result.path || ''}${result.path ? ' · ' : ''}${signature}`, 'success', 6500);
  } catch (error) {
    toast('Bundle-Export fehlgeschlagen', error.message || '', 'error', 6000);
  }
}

async function importDeckBundle() {
  if (!api || typeof api.importDeckBundle !== 'function') {
    toast('Deck-Bundle', 'Import ist nicht verfügbar.', 'warn', 4000);
    return;
  }
  try {
    const result = await api.importDeckBundle({});
    if (!result || result.ok === false) {
      if (!result || !result.canceled) toast('Bundle-Import fehlgeschlagen', (result && result.error) || '', 'error', 6500);
      return;
    }
    if (!result.deck || !Array.isArray(result.deck.pages) || !result.deck.pages.length) {
      toast('Bundle-Import fehlgeschlagen', 'Bundle enthält kein gültiges Deck.', 'error', 6000);
      return;
    }
    const signature = bundleSignatureInfo(result);
    const deck = result.deck;
    const preview = result.preview && typeof result.preview === 'object' ? result.preview : {};
    const pages = Number(preview.pages) || deck.pages.length;
    const buttons = Number(preview.buttons) || deck.pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
    const pageNames = Array.isArray(preview.pageNames) && preview.pageNames.length ? preview.pageNames.join(', ') : '';
    const warning = result.warning ? `\n\nHinweis: ${result.warning}` : '';
    const confirmed = await askConfirm({
      title: 'Deck-Bundle importieren?',
      message: `Signatur: ${signature.label}.\n${pages} Seite(n), ${buttons} Taste(n)${pageNames ? `\nSeiten: ${pageNames}` : ''}${warning}\n\nDas aktuelle Deck wird ersetzt.`,
      confirmLabel: 'Importieren',
      eyebrow: 'DECK-BUNDLE'
    });
    if (!confirmed) return;
    state.undoDeck = clone(state.config.deck);
    state.config.deck = clone(deck);
    state.selectedPage = 0;
    state.selectedButton = 0;
    state.selectedTiles.clear();
    state.selectedTiles.add(0);
    pushHistory('Deck-Bundle importieren');
    scheduleSave();
    renderEditor();
    toast('Bundle importiert', `${pages} Seite(n) · ${signature.signed ? 'signiert' : 'unsigniert'}`, signature.signed ? 'success' : 'warn', 6000);
  } catch (error) {
    toast('Bundle-Import fehlgeschlagen', error.message || '', 'error', 6500);
  }
}

async function snapshotDeck() {
  if (!state.config) return;
  syncActiveProfile();
  const result = await api.backupDeck(state.config.deck);
  if (result.ok) {
    toast('Snapshot erstellt', result.name || 'Deck-Sicherung angelegt.', 'success', 3000);
    await loadBackups();
  } else {
    toast('Snapshot fehlgeschlagen', result.error || '', 'error', 5000);
  }
}

function renderHistory() {
  const panel = $('#history-panel');
  const list = $('#history-list');
  if (!panel || !list) return;
  panel.hidden = !state.historyOpen;
  if (!state.historyOpen) return;
  list.replaceChildren(...state.history.map((entry, index) => el('button', {
    class: `history-row ${index === state.historyIndex ? 'is-current' : ''}`,
    onclick: () => {
      state.historyIndex = index;
      restoreHistory(entry);
      renderHistory();
      toast('Verlauf', entry.label || 'Stand wiederhergestellt', 'success', 2200);
    }
  }, [
    el('span', { text: String(index + 1).padStart(2, '0') }),
    el('span', { text: entry.label || 'Änderung' })
  ])).reverse());
}

function formatTime(ms) {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    return '—';
  }
}

function formatDateTime(ms) {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    return '—';
  }
}

function ago(ms) {
  if (!ms) return 'Nie';
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 15000) return 'Gerade eben';
  if (diff < 60000) return `vor ${Math.floor(diff / 1000)} s`;
  if (diff < 3600000) return `vor ${Math.floor(diff / 60000)} min`;
  if (diff < 86400000) return `vor ${Math.floor(diff / 3600000)} h`;
  return `vor ${Math.floor(diff / 86400000)} T`;
}

function inFuture(ms) {
  if (!ms) return '—';
  const diff = ms - Date.now();
  if (diff <= 0) return 'jetzt';
  const minutes = Math.floor(diff / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days} T ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} min`;
  return `${Math.max(1, mins)} min`;
}

function formatCount(value) {
  const number = Number(value) || 0;
  if (number >= 10000) return `${Math.round(number / 1000)}k`;
  return String(number);
}

/* ---------- Toasts & Modal ---------- */

function isEnglish() {
  return Boolean(state.config && state.config.ui && state.config.ui.language === 'en');
}

function toast(title, message, type = 'info', duration = 4200) {
  const stack = $('#toast-stack');
  const english = isEnglish();
  const node = el('div', { class: `toast ${type}` }, [
    el('div', {}, [
      el('strong', { text: translateText(title, english) }),
      message ? el('span', { text: translateText(message, english) }) : null
    ])
  ]);
  stack.append(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateX(10px)';
    node.style.transition = '0.2s';
    setTimeout(() => node.remove(), 220);
  }, duration);
}

let modalResolve = null;
let modalPreviousFocus = null;

function openShortcuts() {
  const backdrop = $('#shortcuts-backdrop');
  if (!backdrop) return;
  backdrop.hidden = false;
  const close = $('#shortcuts-close');
  if (close) close.focus();
}

function closeShortcuts() {
  const backdrop = $('#shortcuts-backdrop');
  if (backdrop) backdrop.hidden = true;
}

$('#shortcuts-close').addEventListener('click', closeShortcuts);
$('#shortcuts-backdrop').addEventListener('click', (event) => {
  if (event.target === $('#shortcuts-backdrop')) closeShortcuts();
});
window.addEventListener('keydown', (event) => {
  const backdrop = $('#shortcuts-backdrop');
  if (event.key === 'Escape' && backdrop && !backdrop.hidden) {
    closeShortcuts();
    return;
  }
  const target = event.target;
  const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
  if (!typing && (event.key === 'F1' || (event.key === '?' && event.shiftKey))) {
    event.preventDefault();
    openShortcuts();
  }
});

function askConfirm({ title, message, confirmLabel = 'Bestätigen', eyebrow = 'BESTÄTIGEN', danger = true }) {
  const english = isEnglish();
  modalPreviousFocus = document.activeElement;
  $('#modal-eyebrow').textContent = translateText(eyebrow, english);
  $('#modal-title').textContent = translateText(title, english);
  $('#modal-message').textContent = translateText(message, english);
  const confirm = $('#modal-confirm');
  confirm.textContent = translateText(confirmLabel, english);
  confirm.classList.toggle('danger', danger);
  $('#modal-backdrop').hidden = false;
  confirm.focus();
  return new Promise((resolve) => {
    modalResolve = resolve;
  });
}

function settleModal(value) {
  if (!modalResolve) return;
  const resolve = modalResolve;
  modalResolve = null;
  $('#modal-backdrop').hidden = true;
  if (modalPreviousFocus && typeof modalPreviousFocus.focus === 'function') {
    try { modalPreviousFocus.focus(); } catch (error) { /* Fokus ist optional. */ }
  }
  modalPreviousFocus = null;
  resolve(value);
}

$('#modal-confirm').addEventListener('click', () => settleModal(true));
$('#modal-cancel').addEventListener('click', () => settleModal(false));
$('#modal-backdrop').addEventListener('click', (event) => {
  if (event.target === $('#modal-backdrop')) settleModal(false);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') settleModal(false);
  const backdrop = $('#modal-backdrop');
  if (!backdrop || backdrop.hidden || event.key !== 'Tab') return;
  const focusable = [$('#modal-cancel'), $('#modal-confirm')].filter(Boolean);
  if (!focusable.length) return;
  const index = focusable.indexOf(document.activeElement);
  if (event.shiftKey && index <= 0) {
    event.preventDefault();
    focusable[focusable.length - 1].focus();
  } else if (!event.shiftKey && index === focusable.length - 1) {
    event.preventDefault();
    focusable[0].focus();
  }
});

$('#merge-cancel').addEventListener('click', closeMergeDialog);
$('#merge-backdrop').addEventListener('click', (event) => {
  if (event.target === $('#merge-backdrop')) closeMergeDialog();
});
$('#merge-strategy').addEventListener('change', (event) => {
  const strategy = event.target.value;
  if (!mergeSession) return;
  if (!MERGE_STRATEGY_LABELS[strategy]) return;
  runMergePreview(strategy).catch(() => {});
});
$('#merge-apply').addEventListener('click', () => {
  requestMergeApply().catch(() => {});
});
window.addEventListener('keydown', (event) => {
  const backdrop = $('#merge-backdrop');
  if (!backdrop || backdrop.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMergeDialog();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [$('#merge-strategy'), $('#merge-cancel'), $('#merge-apply')]
    .filter((node) => node && !node.disabled);
  if (!focusable.length) return;
  const index = focusable.indexOf(document.activeElement);
  if (event.shiftKey && index <= 0) {
    event.preventDefault();
    focusable[focusable.length - 1].focus();
  } else if (!event.shiftKey && index === focusable.length - 1) {
    event.preventDefault();
    focusable[0].focus();
  }
});

async function copyText(text) {
  const value = String(text || '').trim();
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast('Kopiert', value, 'success', 2200);
  } catch (error) {
    const area = document.createElement('textarea');
    area.value = value;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('Kopiert', value, 'success', 2200);
    } catch (fallbackError) {
      toast('Kopieren fehlgeschlagen', 'Bitte manuell markieren.', 'error');
    }
    area.remove();
  }
}

/* ---------- Befehlspalette ---------- */

function paletteCommands() {
  return [
    { label: 'Übersicht öffnen', hint: 'Dashboard', run: () => setView('dashboard') },
    { label: 'Deck-Editor öffnen', hint: 'Tastenfeld', run: () => setView('deck') },
    { label: 'Verbindung öffnen', hint: 'Bridge', run: () => setView('connection') },
    { label: 'Doctor öffnen', hint: 'Diagnose', run: () => setView('doctor') },
    { label: 'Protokoll öffnen', hint: 'Logs', run: () => setView('logs') },
    { label: 'Hilfe öffnen', hint: 'Anleitung', run: () => setView('help') },
    { label: 'Doctor jetzt prüfen', hint: 'Selbsttest', run: async () => { setView('doctor'); await runDoctorChecks(); } },
    { label: 'Screenshot anfordern', hint: 'Vita', run: () => requestVitaScreenshot() },
    { label: 'Livebild starten/stoppen', hint: 'Vita', run: () => (state.liveTimer ? stopVitaLive() : startVitaLive()) },
    { label: 'Deck-Snapshot erstellen', hint: 'Sicherung', run: () => snapshotDeck() },
    { label: 'Deck exportieren', hint: '.vddeck', run: () => exportDeck() },
    { label: 'Deck importieren', hint: '.vddeck', run: () => importDeck() },
    { label: 'Letzte Aktion wiederholen', hint: 'Aktion', run: async () => { const r = await api.retryLastAction(); toast('Wiederholen', r.ok ? (r.message || 'Ausgeführt.') : (r.error || 'Keine Aktion.'), r.ok ? 'success' : 'warn'); } },
    { label: 'Brücke starten/stoppen', hint: 'Netzwerk', run: async () => { const r = bridgeRunning() ? await api.bridgeStop() : await api.bridgeStart(); state.bridge = r; renderLive(); renderConnection(); } },
    { label: 'Neue PIN erzeugen', hint: 'Sicherheit', run: async () => { const r = await api.rotatePin(); if (r.ok) { state.config = r.config; renderConnection(); toast('Neue PIN', r.pin, 'success'); } } },
    { label: 'Backup-Browser öffnen', hint: 'Doctor', run: async () => { setView('doctor'); await loadBackups(); } },
    { label: 'Vita aktualisieren', hint: 'Ein-Klick', run: () => updateVitaNow() }
  ];
}

function paletteRecent() {
  try {
    const value = JSON.parse(localStorage.getItem('vitadeck.palette.recent') || '[]');
    return Array.isArray(value) ? value.slice(0, 8) : [];
  } catch (error) {
    return [];
  }
}

function rememberPaletteCommand(command) {
  try {
    const recent = paletteRecent().filter((label) => label !== command.label);
    recent.unshift(command.label);
    localStorage.setItem('vitadeck.palette.recent', JSON.stringify(recent.slice(0, 8)));
  } catch (error) {
    // Verlauf ist optional.
  }
}

function fuzzyScore(text, query) {
  const haystack = String(text || '').toLowerCase();
  let position = 0;
  let score = 0;
  let last = -1;
  for (const character of String(query || '').toLowerCase()) {
    const found = haystack.indexOf(character, position);
    if (found < 0) return -1;
    score += found === last + 1 ? 4 : 1;
    if (found === 0) score += 3;
    last = found;
    position = found + 1;
  }
  return score;
}

function renderPalette() {
  const input = $('#palette-input');
  const list = $('#palette-list');
  if (!input || !list) return;
  const query = String(input.value || '').trim().toLowerCase();
  const recent = paletteRecent();
  const commands = paletteCommands()
    .map((command, index) => {
      const recentIndex = recent.indexOf(command.label);
      const score = query
        ? Math.max(fuzzyScore(command.label, query), fuzzyScore(`${command.label} ${command.hint}`, query) - 2)
        : (recentIndex >= 0 ? 100 - recentIndex : 0);
      return { command, score, index };
    })
    .filter((entry) => !query || entry.score >= 0)
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .slice(0, 20)
    .map((entry) => entry.command);
  if (!commands.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Kein Befehl gefunden.' }));
    return;
  }
  list.replaceChildren(...commands.map((command, index) => el('button', {
    class: `palette-item ${index === 0 ? 'is-active' : ''}`,
    onclick: () => runPaletteCommand(command)
  }, [
    el('strong', { text: command.label }),
    el('span', { text: recent.includes(command.label) && !query ? `Zuletzt · ${command.hint}` : command.hint })
  ])));
}

function runPaletteCommand(command) {
  if (!command) return;
  rememberPaletteCommand(command);
  closePalette();
  try { command.run(); } catch (error) { toast('Befehl fehlgeschlagen', error.message, 'error'); }
}

function openPalette() {
  const backdrop = $('#palette-backdrop');
  if (!backdrop) return;
  backdrop.hidden = false;
  const input = $('#palette-input');
  if (input) {
    input.value = '';
    input.focus();
  }
  renderPalette();
}

function closePalette() {
  const backdrop = $('#palette-backdrop');
  if (backdrop) backdrop.hidden = true;
}

/* ---------- Navigation ---------- */

function setView(view, updateHash = true) {
  if (!VIEW_META[view]) view = 'dashboard';
  state.view = view;
  $$('.nav-item').forEach((item) => {
    const active = item.dataset.view === view;
    item.classList.toggle('is-active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  $$('.view').forEach((section) => section.classList.toggle('is-active', section.dataset.view === view));
  const meta = VIEW_META[view];
  $('#view-eyebrow').textContent = meta.eyebrow;
  $('#view-title').textContent = meta.title;
  $('#view-subtitle').textContent = meta.subtitle;
  if (updateHash && location.hash !== `#${view}`) location.hash = view;
  if (view === 'deck') renderEditor();
  if (view === 'connection') renderConnection();
  if (view === 'logs') renderLogs();
  if (view === 'dashboard') renderDashboard();
  if (view === 'doctor') {
    renderDoctor();
    loadBackups().catch(() => {});
  }
  if (view === 'help') renderHelp();
  translateDom();
  $('.content').scrollTop = 0;
}

window.addEventListener('hashchange', () => {
  const view = location.hash.replace('#', '') || 'dashboard';
  if (view !== state.view) setView(view, false);
});

/* ---------- Live status ---------- */

function d2Online() {
  return Boolean(state.bridge && state.bridge.d2 && state.bridge.d2.online);
}

function bridgeRunning() {
  return Boolean(state.bridge && state.bridge.running);
}

function vitaOnline() {
  return Boolean(state.bridge && state.bridge.clients && state.bridge.clients.some((client) => client.online));
}

function latestVita() {
  const clients = (state.bridge && state.bridge.clients) || [];
  return clients.slice().sort((a, b) => b.lastSeen - a.lastSeen)[0] || null;
}

function primaryUrl() {
  const port = state.config ? state.config.server.port : 7374;
  if (state.bridge && state.bridge.running && state.bridge.urls && state.bridge.urls.length) return state.bridge.urls[0];
  const first = state.bridge && state.bridge.interfaces && state.bridge.interfaces[0];
  return first ? `http://${first.address}:${port}` : `http://PC-IP:${port}`;
}

function pairingPayload() {
  const url = primaryUrl();
  const port = state.config ? state.config.server.port : 7374;
  const pin = state.config ? state.config.server.pin : '';
  const pairing = state.bridge && state.bridge.pairing;
  const secret = pairing && pairing.oneTime && pairing.code ? pairing.code : pin;
  let host = 'PC-IP';
  try { host = new URL(url).hostname; } catch (error) { /* Fallback unten */ }
  return `vitadeck://pair?host=${encodeURIComponent(host)}&port=${port}&pin=${encodeURIComponent(secret)}`;
}

function renderLive() {
  const bridge = state.bridge || {};
  const status = state.bridge && state.bridge.d2;
  $('#pill-bridge').className = `pill ${bridge.running ? 'on' : bridge.error ? 'off' : ''}`;
  $('#pill-d2').className = `pill ${status && status.online ? 'on' : 'off'}`;
  $('#pill-vita').className = `pill ${vitaOnline() ? 'on' : ''}`;

  const dot = $('#side-bridge-dot');
  dot.className = `dot ${bridge.running ? 'on' : bridge.error ? 'off' : ''}`;
  $('#side-bridge-label').textContent = bridge.running ? 'Brücke läuft' : (bridge.error ? 'Brücke blockiert' : 'Brücke gestoppt');
  $('#side-pin').textContent = state.config ? `PIN ${state.config.server.pin}` : 'PIN —';

  $('#hero-url').textContent = primaryUrl();
  if ($('#character-select') && state.config) {
    const active = state.statusData && Number.isInteger(state.statusData.activeCharacter)
      ? state.statusData.activeCharacter
      : Number(state.config.ui.character ?? -1);
    $('#character-select').value = String(active);
  }
  $('#hero-pin').textContent = state.config ? state.config.server.pin : '-';
  const fingerprint = state.bridge && state.bridge.fingerprint ? state.bridge.fingerprint : '-';
  if ($('#hero-fingerprint')) $('#hero-fingerprint').textContent = fingerprint;
  if ($('#about-fingerprint')) $('#about-fingerprint').textContent = fingerprint;
  if ($('#side-fingerprint')) $('#side-fingerprint').textContent = fingerprint;
  const pairingCode = pairingPayload();
  const pairingNode = $('#pairing-code');
  if (pairingNode) pairingNode.textContent = pairingCode;
  const pairing = state.bridge && state.bridge.pairing;
  const oneCode = $('#pair-one-code');
  if (oneCode) oneCode.textContent = pairing && pairing.oneTime ? (pairing.code || '—') : 'PIN';
  const oneExpiry = $('#pair-one-expiry');
  if (oneExpiry) {
    oneExpiry.textContent = pairing && pairing.oneTime && pairing.expires
      ? `gültig bis ${new Date(pairing.expires).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`
      : 'Einmal-Code aus';
  }
  const qrNode = $('#pairing-qr');
  if (qrNode && typeof qrcode === 'function') {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(pairingCode);
      qr.make();
      qrNode.innerHTML = qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
    } catch (error) {
      qrNode.textContent = '';
    }
  }
  $('#hero-bridge').textContent = bridge.running ? `Port ${bridge.port}` : 'gestoppt';
  $('#hero-d2').textContent = status && status.online
    ? `${status.player || 'verbunden'}${state.bridge.metrics && state.bridge.metrics.d2 ? ` · ${state.bridge.metrics.d2.lastLatencyMs || 0} ms` : ''}`
    : (status && status.error ? 'Fehler' : 'offline');
  const vita = latestVita();
  $('#hero-vita').textContent = vita
    ? `${vita.ip}${vita.version ? ` · ${vita.version}` : ''} · ${ago(vita.lastSeen)}${vita.clockSkew ? ` · ${Math.round(Math.abs(vita.clockSkew) / 1000)} s Zeit` : ''}`
    : 'Noch keine';
  $('#hero-tile-count').textContent = state.config
    ? String(state.config.deck.pages.reduce((sum, page) => sum + page.buttons.length, 0))
    : '0';

  const bridgeTag = $('#bridge-tag');
  if (bridgeTag) {
    bridgeTag.textContent = bridge.running ? 'LÄUFT' : 'GESTOPPT';
    bridgeTag.className = `tag ${bridge.running ? 'on' : 'off'}`;
  }
  const d2Tag = $('#d2-tag');
  if (d2Tag) {
    d2Tag.textContent = status && status.online ? 'VERBUNDEN' : 'OFFLINE';
    d2Tag.className = `tag ${status && status.online ? 'on' : 'off'}`;
  }
  const bridgeState = $('#bridge-state');
  if (bridgeState) {
    const clients = (bridge.clients || []).filter((client) => client.online).length;
    bridgeState.textContent = bridge.running
      ? `${clients} Vita${clients === 1 ? '' : 's'} online · ${bridge.requests || 0} Anfragen`
      : (bridge.error || 'Nicht gestartet');
  }

  const readOnly = Boolean(bridge.readOnly || (state.statusData && state.statusData.readOnly));
  const readOnlyPill = $('#pill-readonly');
  if (readOnlyPill) readOnlyPill.hidden = !readOnly;
  renderActionState();
  renderVitaHeader();
}

function renderMetrics() {
  const container = $('#metrics');
  if (!container) return;
  const cards = (state.statusData && state.statusData.cards) || null;
  const online = state.statusData && state.statusData.online;
  const data = cards || {};
  const items = [
    {
      icon: 'postmaster',
      label: 'Poststelle',
      value: online ? String(data.postmaster || 0) : '—',
      sub: !online ? 'Keine Verbindung' : (data.postmaster >= 18 ? 'Dringend leeren' : data.postmaster > 0 ? 'Einsammeln empfohlen' : 'Alles leer'),
      tone: !online ? '' : data.postmaster >= 18 ? 'bad' : data.postmaster > 0 ? 'warn' : 'good',
      color: '#c9ced8'
    },
    {
      icon: 'vault',
      label: 'Tresor',
      value: online ? formatCount(data.vault) : '—',
      sub: !online ? 'Keine Verbindung' : (data.vault >= 1105 ? 'Fast voll' : 'Platz vorhanden'),
      tone: !online ? '' : data.vault >= 1105 ? 'bad' : 'good',
      color: '#7cc7ff'
    },
    {
      icon: 'star',
      label: 'Godrolls',
      value: online ? String(data.godrolls || 0) : '—',
      sub: !online ? 'Keine Verbindung' : (data.godrolls > 0 ? 'Im Inventar' : 'Noch keine'),
      tone: online && data.godrolls > 0 ? 'good' : '',
      color: '#b58cff'
    },
    {
      icon: 'check',
      label: 'Checkliste',
      value: online ? String(data.checklistOpen || 0) : '—',
      sub: !online ? 'Keine Verbindung' : (data.checklistOpen > 0 ? 'Punkte offen' : 'Alles erledigt'),
      tone: !online ? '' : data.checklistOpen > 0 ? 'warn' : 'good',
      color: '#67e0a3'
    },
    {
      icon: 'xur',
      label: 'Xûr',
      value: online ? (data.xurActive ? 'AKTIV' : 'WEG') : '—',
      sub: !online ? 'Keine Verbindung' : (data.xurActive ? `${data.xurItems || 0} Angebote` : 'Freitag bis Reset'),
      tone: online && data.xurActive ? 'good' : '',
      color: '#f29b6b'
    },
    {
      icon: 'calendar',
      label: 'Weekly-Reset',
      value: online ? inFuture(data.weeklyResetAt) : '—',
      sub: online ? formatDateTime(data.weeklyResetAt) : 'Keine Verbindung',
      tone: '',
      color: '#5fe0a0'
    }
  ];

  container.replaceChildren(...items.map((item) => el('div', { class: 'metric', style: `--metric-color:${item.color}` }, [
    el('div', { class: 'metric-label' }, [iconNode(item.icon), item.label]),
    el('div', { class: 'metric-value', text: item.value }),
    el('div', { class: `metric-sub ${item.tone}`, text: item.sub })
  ])));
}

function stateBadge(button) {
  if (!button || !state.statusData || !state.statusData.badges) return '';
  return state.statusData.badges[button.id] || '';
}

function renderOnboarding() {
  const card = $('#onboarding-card');
  const container = $('#onboarding-steps');
  if (!card || !container) return;
  if (localStorage.getItem('vitadeck.onboarding.hidden') === '1') {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const bridge = state.bridge || {};
  const d2 = bridge.d2 || {};
  const devices = bridge.devices || [];
  const vita = latestVita();
  const steps = [
    {
      done: d2.online === true,
      title: 'Destiny 2 Tool verbinden',
      text: d2.online ? (d2.player || 'API verbunden') : 'Tool starten und Stream-Deck-API aktivieren',
      action: () => setView('connection')
    },
    {
      done: bridge.running === true,
      title: 'Vita-Brücke starten',
      text: bridge.running ? (bridge.localUrl || `Port ${bridge.port || '—'}`) : 'Brücke starten und Port prüfen',
      action: () => setView('connection')
    },
    {
      done: devices.length > 0,
      title: 'Vita koppeln',
      text: devices.length ? `${devices.length} Gerät(e) registriert` : 'PIN auf der Vita eingeben',
      action: () => setView('connection')
    },
    {
      done: Boolean(vita),
      title: 'Vita verbinden',
      text: vita ? `${vita.ip || 'Vita'} · ${vita.version || 'verbunden'}` : 'Vita einschalten und verbinden',
      action: () => setView('connection')
    }
  ];
  container.replaceChildren(...steps.map((step) => el('div', { class: `onboarding-step ${step.done ? 'done' : ''}` }, [
    el('i', { text: step.done ? '✓' : '!' }),
    el('div', {}, [el('strong', { text: step.title }), el('span', { text: step.text })]),
    el('button', { class: 'ghost small', text: step.done ? 'Ansehen' : 'Öffnen', onclick: step.action })
  ])));
}

function renderUsage() {
  const container = $('#usage-list');
  if (!container) return;
  const usage = (state.bridge && state.bridge.usage) || [];
  if (!usage.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Aktionen. Die Heatmap füllt sich beim Benutzen der Vita.' }));
    return;
  }
  const max = Math.max(...usage.map((entry) => Number(entry.count) || 0), 1);
  container.replaceChildren(...usage.slice(0, 10).map((entry) => el('div', { class: 'usage-row' }, [
    el('span', { text: entry.label || entry.id }),
    el('div', { class: 'usage-bar' }, [el('i', { style: `width:${Math.max(4, (Number(entry.count) || 0) / max * 100)}%` })]),
    el('strong', { text: String(entry.count || 0) })
  ])));
}

async function createSmartPage() {
  const usage = (state.bridge && state.bridge.usage) || [];
  if (!usage.length) {
    toast('Smart Page', 'Noch keine Nutzungsdaten vorhanden.', 'warn');
    return;
  }
  const byId = new Map();
  for (const page of state.config.deck.pages) {
    for (const button of page.buttons) byId.set(button.id, button);
  }
  const picked = [];
  for (const entry of usage) {
    const button = byId.get(entry.id);
    if (!button || picked.some((item) => item.id === button.id)) continue;
    picked.push(button);
    if (picked.length >= 8) break;
  }
  if (!picked.length) {
    toast('Smart Page', 'Keine passenden Tasten im aktuellen Deck gefunden.', 'warn');
    return;
  }
  const buttons = picked.map((button, index) => ({
    ...clone(button),
    id: `smart_${index + 1}_${button.id}`.slice(0, 48),
    favorite: false
  }));
  while (buttons.length < 8) {
    buttons.push({
      id: `smart_empty_${buttons.length + 1}`,
      label: '', sub: '', icon: 'bolt', color: '#9a9aa2', op: 'none', target: '',
      method: 'GET', paramType: 'auto', confirm: false, wide: false, favorite: false,
      badgeMode: 'auto', badgeKey: 'auto', badgeText: ''
    });
  }
  const existing = state.config.deck.pages.findIndex((page) => page.id === 'page_smart');
  if (existing >= 0) {
    state.config.deck.pages[existing] = { id: 'page_smart', name: 'Smart', buttons };
    state.selectedPage = existing;
  } else if (state.config.deck.pages.length < 8) {
    state.config.deck.pages.push({ id: 'page_smart', name: 'Smart', buttons });
    state.selectedPage = state.config.deck.pages.length - 1;
  } else {
    const confirmed = await askConfirm({
      title: 'Smart Page als letzte Seite einfügen?',
      message: 'Das Deck hat bereits 8 Seiten. Die letzte Seite wird durch die Smart Page ersetzt.',
      confirmLabel: 'Ersetzen'
    });
    if (!confirmed) return;
    state.config.deck.pages[7] = { id: 'page_smart', name: 'Smart', buttons };
    state.selectedPage = 7;
  }
  state.selectedButton = 0;
  pushHistory('Smart Page erstellen');
  scheduleSave();
  renderEditor();
  renderDashboard();
  toast('Smart Page', `${picked.length} häufig genutzte Tasten übernommen.`, 'success', 4000);
}

function renderDashboard() {
  renderLive();
  renderMetrics();
  renderMultiVita();
  renderOnboarding();
  renderUsage();
  const deck = state.config && state.config.deck;
  if (!deck) return;
  const page = deck.pages[0];
  $('#dash-deck-title').textContent = page ? page.name : 'Übersicht';
  const grid = $('#dash-deck');
  if (!page) {
    grid.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Seite im Deck.' }));
    return;
  }
  grid.replaceChildren(...page.buttons.map((button) => {
    const empty = button.op === 'none' && !button.label;
    const tile = el('button', {
      class: `deck-tile ${empty ? 'is-empty' : ''}`,
      style: `--tile-color:${button.color}`,
      title: button.label ? `${button.label} testen` : 'Leere Taste',
      onclick: () => testButton(button, page)
    }, [
      button.badgeMode === 'none' ? null : el('span', { class: 'tile-badge', text: stateBadge(button) }),
      el('span', { class: 'tile-icon', html: iconSvg(button.icon) }),
      el('span', { class: 'tile-label', text: button.label || 'Leer' }),
      el('span', { class: 'tile-sub', text: button.sub || '' })
    ]);
    return tile;
  }));
  renderActivity();
  translateDom();
}

function renderActionTimeline() {
  const box = $('#action-timeline');
  if (!box) return;
  const actions = state.bridge && Array.isArray(state.bridge.actions) ? state.bridge.actions.slice().reverse() : [];
  if (!actions.length) {
    box.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Aktionen in dieser Sitzung.' }));
    return;
  }
  box.replaceChildren(...actions.map((entry) => el('div', { class: 'log-row' }, [
    el('span', { class: 'log-time', text: formatTime(entry.at) }),
    el('strong', { class: entry.ok ? 'log-ok' : 'log-err', text: entry.ok ? 'OK' : 'FEHLER' }),
    el('span', { text: `${entry.label || entry.id} · ${entry.tookMs || 0} ms · ${entry.ref || entry.id}` }),
    el('button', {
      class: 'ghost small', text: 'Ref',
      onclick: () => copyText(entry.ref || entry.id)
    })
  ])));
}

function renderActivity() {
  const container = $('#activity');
  if (!container) return;
  const actions = state.logs.filter((entry) => entry.type === 'success' || entry.type === 'error').slice(-20).reverse();
  if (!actions.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Aktionen. Tippe eine Taste in der Live-Vorschau.' }));
    return;
  }
  container.replaceChildren(...actions.map((entry) => el('div', { class: 'activity-row' }, [
    el('span', { class: 'activity-time', text: formatTime(entry.at) }),
    el('div', { class: 'activity-main' }, [
      entry.message,
      el('span', { text: entry.type === 'error' ? 'Fehler' : 'Erfolgreich' })
    ]),
    el('span', { class: `activity-state ${entry.type === 'error' ? 'fail' : ''}` })
  ])));
}

/* ---------- Deck editor ---------- */

function selectedPage() {
  if (!state.config) return null;
  return state.config.deck.pages[Math.min(state.selectedPage, state.config.deck.pages.length - 1)] || null;
}

function selectedButton() {
  const page = selectedPage();
  return page ? page.buttons[state.selectedButton] || null : null;
}

function setSaveState(kind, text) {
  const node = $('#save-state');
  if (!node) return;
  node.className = `save-state ${kind === 'saving' ? 'is-saving' : kind === 'error' ? 'is-error' : ''}`;
  node.textContent = text;
}

function scheduleSave() {
  syncActiveProfile();
  state.configRevision += 1;
  state.savePending = true;
  setSaveState('saving', 'Speichert …');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveConfig, 450);
}

async function saveConfig() {
  if (!api || !state.config) return;
  if (state.saving) {
    state.savePending = true;
    return;
  }
  syncActiveProfile();
  const revision = state.configRevision;
  state.saving = true;
  state.savePending = false;
  try {
    const result = await api.saveConfig(clone(state.config));
    if (result && result.ok) {
      if (revision === state.configRevision) {
        state.config = result.config;
      }
      state.bridge = result.bridge || state.bridge;
      setSaveState('saved', `Gespeichert ${formatTime(Date.now())}`);
      renderLive();
      if (state.view === 'connection') renderObsCard();
    } else {
      setSaveState('error', 'Speichern fehlgeschlagen');
    }
  } catch (error) {
    setSaveState('error', 'Speichern fehlgeschlagen');
    toast('Speichern fehlgeschlagen', error.message, 'error');
  } finally {
    state.saving = false;
    if (state.savePending) {
      state.savePending = false;
      scheduleSave();
    }
  }
}

function renderPageTabs() {
  const container = $('#page-tabs');
  if (!container || !state.config) return;
  const pages = state.config.deck.pages;
  container.replaceChildren(...pages.map((page, index) => el('button', {
    class: `page-tab ${index === state.selectedPage ? 'is-active' : ''}`,
    role: 'tab',
    draggable: 'true',
    'aria-selected': index === state.selectedPage ? 'true' : 'false',
    ondragstart: (event) => {
      state.pageDragIndex = index;
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    },
    ondragover: (event) => {
      if (state.pageDragIndex >= 0 && state.pageDragIndex !== index) event.preventDefault();
    },
    ondrop: (event) => {
      event.preventDefault();
      const from = state.pageDragIndex;
      state.pageDragIndex = -1;
      if (from < 0 || from === index) return;
      const moved = pages.splice(from, 1)[0];
      pages.splice(index, 0, moved);
      state.selectedPage = index;
      pushHistory('Seite verschieben');
      scheduleSave();
      renderEditor();
      toast('Seite verschoben', `${from + 1} → ${index + 1}`, 'success', 1800);
    },
    onclick: () => {
      state.selectedPage = index;
      state.selectedButton = 0;
      state.selectedTiles.clear();
      state.selectedTiles.add(0);
      renderEditor();
    }
  }, [el('span', { class: 'page-index', text: String(index + 1).padStart(2, '0') }), page.name])));
}

function renderEditorGrid() {
  const page = selectedPage();
  const grid = $('#editor-grid');
  if (!page || !grid) return;
  grid.style.gridTemplateColumns = `repeat(${page.cols || 4}, 1fr)`;
  grid.style.gridTemplateRows = `repeat(${page.rows || 2}, 1fr)`;
  grid.replaceChildren(...page.buttons.map((button, index) => {
    const active = index === state.selectedButton;
    const selected = state.selectedTiles.has(index);
    const empty = button.op === 'none' && !button.label;
    const tile = el('button', {
      class: `vita-tile ${active ? 'is-active' : ''} ${selected ? 'is-selected' : ''} ${empty ? 'is-empty' : ''} ${button.wide ? 'is-wide' : ''}`,
      style: `--tile-color:${button.color};grid-column:span ${Math.max(1, Math.min(4, Number(button.span) || (button.wide ? 2 : 1)))};grid-row:span ${Math.max(1, Math.min(2, Number(button.rows) || 1))}`,
      draggable: 'true',
      title: 'Ziehen: tauschen · Strg+Ziehen: duplizieren',
      'aria-label': `${button.label || 'Leere Taste'}${button.sub ? `, ${button.sub}` : ''}, Aktion ${button.op}`,
      onclick: (event) => selectButton(index, event),
      ondblclick: (event) => {
        event.preventDefault();
        testButton(button, page);
      },
      ondragstart: (event) => {
        state.dragIndex = index;
        state.dragCopy = Boolean(event.ctrlKey || event.metaKey);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = state.dragCopy ? 'copy' : 'move';
          event.dataTransfer.setData('text/plain', String(index));
        }
      },
      ondragover: (event) => {
        const types = event.dataTransfer ? Array.from(event.dataTransfer.types || []) : [];
        const toolDrag = types.includes('application/x-vitadeck-tool');
        if ((state.dragIndex < 0 && !toolDrag) || state.dragIndex === index) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = toolDrag ? 'copy' : 'move';
        tile.classList.add('is-drop');
      },
      ondragleave: () => tile.classList.remove('is-drop'),
      ondrop: (event) => {
        event.preventDefault();
        tile.classList.remove('is-drop');
        const toolRaw = event.dataTransfer && event.dataTransfer.getData('application/x-vitadeck-tool');
        if (toolRaw) {
          try {
            applyToolDrop(JSON.parse(toolRaw), page, index);
          } catch (error) {
            toast('Tool-Übernahme', 'Daten konnten nicht gelesen werden.', 'error');
          }
          state.dragIndex = -1;
          return;
        }
        const source = state.dragIndex >= 0 ? state.dragIndex : Number(event.dataTransfer && event.dataTransfer.getData('text/plain'));
        const copyMode = state.dragCopy;
        state.dragIndex = -1;
        state.dragCopy = false;
        if (!Number.isFinite(source) || source === index) return;
        const selection = [...state.selectedTiles]
          .filter((entry) => Number.isInteger(entry) && entry >= 0 && entry < page.buttons.length)
          .sort((a, b) => a - b);
        if (selection.length > 1 && selection.includes(source)) {
          let start = Math.max(0, Math.min(index, page.buttons.length - selection.length));
          const originals = selection.map((entry) => page.buttons[entry]);
          if (!copyMode) {
            for (const entry of selection) {
              page.buttons[entry] = {
                id: `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}_${entry}`,
                label: '', sub: '', icon: 'bolt', color: '#9a9aa2', op: 'none', target: '',
                method: 'GET', paramType: 'auto', confirm: false, wide: false, favorite: false,
                badgeMode: 'auto', badgeKey: 'auto', badgeText: ''
              };
            }
          }
          originals.forEach((button, offset) => {
            const target = start + offset;
            page.buttons[target] = copyMode
              ? { ...clone(button), id: `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}_${offset}` }
              : button;
          });
          state.selectedButton = start;
          state.selectedTiles.clear();
          for (let offset = 0; offset < selection.length; offset += 1) state.selectedTiles.add(start + offset);
          pushHistory(copyMode ? 'Auswahl duplizieren' : 'Auswahl verschieben');
          scheduleSave();
          renderEditor();
          toast(copyMode ? 'Auswahl dupliziert' : 'Auswahl verschoben', `${selection.length} Tasten`, 'success', 1800);
          return;
        }
        if (copyMode) {
          page.buttons[index] = {
            ...clone(page.buttons[source]),
            id: `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`
          };
          state.selectedButton = index;
          state.selectedTiles.clear();
          state.selectedTiles.add(index);
          pushHistory('Taste duplizieren');
          scheduleSave();
          renderEditor();
          toast('Taste dupliziert', `${source + 1} → ${index + 1}`, 'success', 1600);
          return;
        }
        const moved = page.buttons[source];
        page.buttons[source] = page.buttons[index];
        page.buttons[index] = moved;
        state.selectedButton = index;
        state.selectedTiles.clear();
        state.selectedTiles.add(index);
        pushHistory('Taste verschieben');
        scheduleSave();
        renderEditor();
        toast('Taste verschoben', `${source + 1} ↔ ${index + 1}`, 'success', 1600);
      },
      ondragend: () => {
        state.dragIndex = -1;
        state.dragCopy = false;
        $$('#editor-grid .vita-tile').forEach((node) => node.classList.remove('is-drop'));
      }
    }, [
      button.badgeMode === 'none' ? null : el('span', { class: 'vi-badge', text: stateBadge(button) }),
      button.favorite ? el('span', { class: 'vi-star', text: '★', title: 'Favorit' }) : null,
      el('span', { class: 'vi-icon' }, [iconNode(button.icon)]),
      el('span', { class: 'vi-label', text: button.label || 'Leer' }),
      el('span', { class: 'vi-sub', text: button.sub || '' }),
      el('span', { class: 'vi-edit', text: selected ? 'ausgewählt' : active ? 'bearbeiten' : '' })
    ]);
    return tile;
  }));

  $('#vita-page-name').textContent = page.name;
  const foot = $('#editor-foot');
  const cards = (state.statusData && state.statusData.cards) || {};
  const queue = state.statusData && state.statusData.queue;
  const queueCount = Array.isArray(queue) ? queue.length
    : (queue && Number.isFinite(Number(queue.count)) ? Number(queue.count)
      : (queue && Number.isFinite(Number(queue.pending)) ? Number(queue.pending) : 0));
  const footerData = [
    { label: 'Poststelle', value: String(cards.postmaster ?? '—'), tone: cards.postmaster > 0 ? 'warn' : 'good' },
    { label: 'Tresor', value: formatCount(cards.vault ?? 0), tone: '' },
    { label: 'Xûr', value: cards.xurActive ? 'AKTIV' : 'WEG', tone: cards.xurActive ? 'good' : '' },
    { label: 'Reset', value: inFuture(cards.weeklyResetAt), tone: '' },
    { label: 'Warteschlange', value: String(queueCount), tone: queueCount > 0 ? 'warn' : '' }
  ];
  foot.replaceChildren(
    ...footerData.map((item) => el('span', { class: `vita-chip ${item.tone}` }, [item.label, el('strong', { text: item.value })])),
    el('span', { class: 'vita-hint', text: 'START = Einstellungen' })
  );
}

function selectButton(index, event) {
  const shift = event && event.shiftKey;
  const toggle = event && (event.ctrlKey || event.metaKey);
  if (shift) {
    const start = Math.min(state.selectedButton, index);
    const end = Math.max(state.selectedButton, index);
    state.selectedTiles.clear();
    for (let cursor = start; cursor <= end; cursor += 1) state.selectedTiles.add(cursor);
  } else if (toggle) {
    if (state.selectedTiles.has(index)) state.selectedTiles.delete(index);
    else state.selectedTiles.add(index);
  } else {
    state.selectedTiles.clear();
    state.selectedTiles.add(index);
  }
  state.selectedButton = index;
  renderEditorGrid();
  renderInspector();
}

function pluginErrorText(entry) {
  if (!entry) return 'Unbekannter Plugin-Fehler.';
  if (typeof entry === 'string') return entry;
  return `${entry.file || entry.name || 'Plugin'}: ${entry.error || entry.message || 'Unbekannter Fehler'}`;
}

function applyPluginSnapshot(result) {
  if (!result) return false;
  if (result.plugins && Array.isArray(result.plugins.plugins)) {
    state.plugins = result.plugins;
    return true;
  }
  if (Array.isArray(result.plugins)) {
    state.plugins = {
      dir: result.dir || (state.plugins && state.plugins.dir) || '',
      plugins: result.plugins,
      errors: Array.isArray(result.errors) ? result.errors : ((state.plugins && state.plugins.errors) || [])
    };
    return true;
  }
  if (result.list && Array.isArray(result.list.plugins)) {
    state.plugins = result.list;
    return true;
  }
  return false;
}

const PLUGIN_SANDBOX_LABELS = {
  utilityProcess: 'Utility-Prozess',
  fork: 'Fork-Prozess',
  worker: 'Worker-Prozess'
};

function pluginSandboxLabel(kind) {
  const value = String(kind || '').trim();
  if (!value) return 'unbekannt';
  return PLUGIN_SANDBOX_LABELS[value] || value;
}

const PLUGIN_PERMISSION_INFO = {
  network: {
    label: 'Netzwerkzugriff (HTTP/HTTPS)',
    description: 'Netzwerkzugriff (HTTP/HTTPS) – darf externe URLs aufrufen.'
  },
  files: {
    label: 'Dateien im Plugin-Ordner',
    description: 'Dateien im Plugin-Ordner lesen und schreiben (max. 1 MB).'
  },
  bridge: {
    label: 'Brücke lesen',
    description: 'Brücke lesen (nur erlaubte GET-Endpunkte).'
  },
  'network-private': {
    label: 'Lokales Netzwerk (private Adressen)',
    description: 'Zugriff auf Geräte im eigenen Netz, z. B. 192.168.x.x, 10.x.x.x oder 127.0.0.1.'
  }
};

function pluginPermissionLabel(permission, english) {
  const info = PLUGIN_PERMISSION_INFO[permission];
  return translateText(info ? info.label : String(permission), english);
}

function pluginPermissionDescription(permission, english) {
  const info = PLUGIN_PERMISSION_INFO[permission];
  if (!info) return '';
  return translateText(info.description, english);
}

function pluginPermissionState(plugin) {
  const entry = plugin && typeof plugin === 'object' ? plugin : {};
  const declared = [];
  for (const value of Array.isArray(entry.permissions) ? entry.permissions : []) {
    const permission = String(value || '').trim();
    if (permission && !declared.includes(permission)) declared.push(permission);
  }
  const grantedProvided = Array.isArray(entry.grantedPermissions);
  const pendingProvided = Array.isArray(entry.pendingPermissions);
  const known = grantedProvided || pendingProvided
    || entry.consentRequired === true
    || entry.consentStale === true
    || (typeof entry.consentAt === 'string' && entry.consentAt.trim() !== '');
  const consentRequired = entry.consentRequired === true;
  const consentStale = entry.consentStale === true;
  const grantedSet = new Set(grantedProvided ? entry.grantedPermissions.map((value) => String(value || '')) : []);
  const pendingSet = new Set(pendingProvided ? entry.pendingPermissions.map((value) => String(value || '')) : []);
  const deniedSet = new Set(Array.isArray(entry.consentDenied) ? entry.consentDenied.map((value) => String(value || '')) : []);
  const previousSet = new Set(
    Array.isArray(entry.consentPreviousPermissions)
      ? entry.consentPreviousPermissions.map((value) => String(value || ''))
      : []
  );
  let granted = [];
  if (grantedProvided) {
    granted = declared.filter((permission) => grantedSet.has(permission));
  } else if (pendingProvided) {
    granted = declared.filter((permission) => !pendingSet.has(permission));
  } else if (known && !consentRequired) {
    granted = declared.slice();
  }
  // Sobald entschieden ist, sind alle nicht gewährten Rechte abgelehnt. Der
  // Host führt sie je nach Backend zusätzlich in pending oder consentDenied.
  const decided = Boolean(known) && !consentRequired && !consentStale;
  const denied = decided
    ? declared.filter((permission) => !granted.includes(permission))
    : declared.filter((permission) => deniedSet.has(permission) && !granted.includes(permission));
  const pending = decided
    ? []
    : declared.filter((permission) => !granted.includes(permission) && !denied.includes(permission));
  return {
    known: Boolean(known),
    declared,
    granted,
    pending,
    denied,
    previous: declared.filter((permission) => previousSet.has(permission)),
    consentRequired,
    consentStale,
    consentAt: typeof entry.consentAt === 'string' ? entry.consentAt : (entry.consentAt || ''),
    needsReview: consentRequired || consentStale
  };
}

function pluginById(id) {
  const list = (state.plugins && Array.isArray(state.plugins.plugins)) ? state.plugins.plugins : [];
  return list.find((plugin) => plugin && plugin.id === id) || null;
}

function pluginSignatureBadge(plugin) {
  if (plugin.trusted === true) {
    return el('span', {
      class: 'plugin-badge trusted',
      text: 'signiert · vertraut',
      title: plugin.publisher ? `Signiert von ${plugin.publisher}` : 'Signatur ist vertraut'
    });
  }
  if (plugin.signed === true) {
    return el('span', {
      class: 'plugin-badge warn',
      text: 'signiert · nicht vertraut',
      title: plugin.lastError || 'Publisher ist nicht vertraut'
    });
  }
  return el('span', {
    class: 'plugin-badge warn',
    text: 'unsigniert',
    title: plugin.warning || 'Plugin ist nicht signiert'
  });
}

function pluginBlockedInfo(plugin) {
  const consentRequired = Boolean(plugin) && plugin.consentRequired === true;
  const blocked = Boolean(plugin) && (
    consentRequired ||
    plugin.blocked === true ||
    (plugin.enabled === false && plugin.loaded === false && Boolean(plugin.lastError))
  );
  if (!blocked) return null;
  const error = String(plugin.lastError || '').trim();
  if (consentRequired) {
    return {
      label: 'Nicht geladen: Berechtigungen offen',
      hint: 'Rechte prüfen und bestätigen, damit das Plugin lädt.',
      detail: error
    };
  }
  if (plugin.signed !== true) {
    return {
      label: 'Nicht geladen: unsigniert',
      hint: 'Signatur erforderlich. Unter „Vertrauen“ den Public-Key des Publishers hinterlegen oder „Unsignierte Plugins erlauben“ bewusst aktivieren – nur für vertrauenswürdige Dateien.',
      detail: error
    };
  }
  if (/hash/i.test(error)) {
    return {
      label: 'Nicht geladen: Code-Hash',
      hint: 'Der Datei-Hash passt nicht zur Signatur. Plugin aus dem Katalog neu installieren und das Vertrauen prüfen.',
      detail: error
    };
  }
  if (plugin.trusted !== true) {
    return {
      label: 'Nicht geladen: nicht vertraut',
      hint: 'Unter „Vertrauen“ den Ed25519-Public-Key des Publishers hinterlegen und die Plugin-Liste neu laden.',
      detail: error
    };
  }
  if (/permission|consent|berechtig/i.test(error) && pluginPermissionState(plugin).denied.length) {
    return {
      label: 'Nicht geladen: keine Berechtigungen',
      hint: 'Alle deklarierten Rechte sind abgelehnt. Über „Berechtigungen prüfen“ erneut entscheiden.',
      detail: error
    };
  }
  return {
    label: 'Nicht geladen: blockiert',
    hint: 'Plugin blockiert. „Vertrauen“ prüfen oder „Unsignierte Plugins erlauben“ nur für vertrauenswürdige Dateien aktivieren.',
    detail: error
  };
}

function askPluginTrust(plugin) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const titleId = `plugin-trust-title-${Date.now()}`;
    const publisher = el('input', {
      type: 'text',
      class: 'mono',
      maxlength: '32',
      placeholder: 'publisher-id',
      'aria-label': 'Publisher-ID',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    publisher.value = String((plugin && plugin.publisher) || '');
    const key = el('textarea', {
      rows: '7',
      class: 'mono',
      placeholder: '-----BEGIN PUBLIC KEY-----',
      'aria-label': 'Ed25519 Public-Key (PEM)',
      spellcheck: 'false'
    });
    const error = el('p', { class: 'plugin-prompt-error', hidden: true });
    const cancel = el('button', { type: 'button', class: 'ghost', text: 'Abbrechen' });
    const confirm = el('button', { type: 'submit', class: 'primary', text: 'Vertrauen' });
    const form = el('form', { class: 'modal plugin-prompt', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId }, [
      el('span', { class: 'eyebrow', text: 'SICHERHEIT' }),
      el('h3', { id: titleId, text: 'Publisher vertrauen' }),
      el('p', {
        class: 'plugin-prompt-copy',
        text: 'Nur Ed25519-Public-Keys im PEM-Format. Signierte Plugins dieses Publishers werden nach dem Speichern neu geladen.'
      }),
      el('label', { class: 'plugin-prompt-field' }, ['Publisher-ID', publisher]),
      el('label', { class: 'plugin-prompt-field' }, ['Public-Key (PEM)', key]),
      error,
      el('div', { class: 'modal-actions' }, [cancel, confirm])
    ]);
    const backdrop = el('div', { class: 'modal-backdrop' }, [form]);

    const close = (value) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      if (previous && typeof previous.focus === 'function') {
        try { previous.focus(); } catch (focusError) { /* Fokus ist optional. */ }
      }
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [publisher, key, cancel, confirm];
      const index = focusable.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && index === focusable.length - 1) {
        event.preventDefault();
        focusable[0].focus();
      }
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const publisherValue = publisher.value.trim();
      const keyValue = key.value.trim();
      if (!publisherValue) {
        error.textContent = 'Publisher-ID erforderlich.';
        error.hidden = false;
        publisher.focus();
        return;
      }
      if (!keyValue) {
        error.textContent = 'Public-Key (PEM) erforderlich.';
        error.hidden = false;
        key.focus();
        return;
      }
      close({ publisher: publisherValue, publicKey: keyValue });
    });
    cancel.addEventListener('click', () => close(null));
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) close(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    if (publisher.value) key.focus();
    else publisher.focus();
  });
}

function askPluginConsent(plugin) {
  return new Promise((resolve) => {
    const english = isEnglish();
    const previous = document.activeElement;
    const perms = pluginPermissionState(plugin);
    const name = (plugin && (plugin.name || plugin.id)) || 'Plugin';
    const titleId = `plugin-consent-title-${Date.now()}`;
    const descId = `plugin-consent-desc-${Date.now()}`;
    const boxes = [];
    const options = perms.declared.map((permission) => {
      const granted = perms.known && perms.granted.includes(permission);
      const pending = perms.known && perms.pending.includes(permission);
      const denied = perms.known && perms.denied.includes(permission);
      const previouslyAllowed = Boolean(perms.consentStale && perms.known && perms.previous.includes(permission));
      const status = previouslyAllowed ? 'bisher erlaubt' : pending ? 'offen' : granted ? 'erlaubt' : denied ? 'abgelehnt' : '';
      const tone = previouslyAllowed ? 'is-previous' : pending ? 'is-pending' : granted ? 'is-granted' : 'is-denied';
      const box = el('input', {
        type: 'checkbox',
        value: permission,
        checked: granted || (perms.consentStale ? previouslyAllowed : pending)
      });
      boxes.push(box);
      const description = pluginPermissionDescription(permission, english);
      return el('label', { class: 'plugin-consent-option' }, [
        box,
        el('span', { class: 'plugin-consent-option-text' }, [
          el('strong', { text: pluginPermissionLabel(permission, english) }),
          description ? el('span', { text: description }) : null,
          status ? el('span', {
            class: `plugin-consent-status ${tone}`,
            text: translateText(status, english)
          }) : null
        ])
      ]);
    });
    const deny = el('button', {
      type: 'button',
      class: 'ghost danger-text',
      text: translateText('Ablehnen', english)
    });
    const allow = el('button', {
      type: 'submit',
      class: 'primary',
      text: translateText('Erlauben', english)
    });
    const form = el('form', {
      class: 'modal plugin-prompt plugin-consent-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': descId
    }, [
      el('span', { class: 'eyebrow', text: translateText('SICHERHEIT', english) }),
      el('h3', { id: titleId, text: `${translateText('Berechtigungen für', english)} ${name}` }),
      el('p', { id: descId, class: 'plugin-prompt-copy', text: translateText('Das Plugin läuft erst, wenn du die Rechte bestätigst.', english) }),
      perms.consentStale
        ? el('p', { class: 'plugin-prompt-copy plugin-consent-stale', text: translateText('Plugin oder Rechte haben sich geändert – bitte erneut bestätigen.', english) })
        : null,
      options.length
        ? el('div', { class: 'plugin-consent-list' }, options)
        : el('p', { class: 'plugin-prompt-copy', text: translateText('Dieses Plugin deklariert keine Rechte.', english) }),
      el('div', { class: 'modal-actions' }, [deny, allow])
    ]);
    const backdrop = el('div', { class: 'modal-backdrop' }, [form]);
    const focusable = [...boxes, deny, allow];

    const close = (value) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      if (previous && typeof previous.focus === 'function') {
        try { previous.focus(); } catch (focusError) { /* Fokus ist optional. */ }
      }
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const index = focusable.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && (index === -1 || index === focusable.length - 1)) {
        event.preventDefault();
        focusable[0].focus();
      }
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      close({
        permissions: boxes.filter((box) => box.checked).map((box) => box.value)
      });
    });
    deny.addEventListener('click', () => close({ permissions: [] }));
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) close(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    (boxes[0] || allow).focus();
  });
}

async function reviewPluginConsent(plugin, trigger) {
  if (!plugin || !plugin.id) return;
  const choice = await askPluginConsent(plugin);
  if (!choice) return;
  const pluginsApi = api && api.plugins ? api.plugins : null;
  if (!pluginsApi || typeof pluginsApi.setConsent !== 'function') {
    toast('Berechtigungen', 'Berechtigungen speichern ist in dieser Version nicht verfügbar.', 'error', 6000);
    return;
  }
  const name = plugin.name || plugin.id;
  try {
    const result = await pluginsApi.setConsent(plugin.id, choice.permissions);
    if (!result || result.ok === false) {
      toast('Berechtigungen', (result && result.error) || 'Berechtigungen konnten nicht gespeichert werden.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    toast(
      choice.permissions.length ? 'Berechtigungen erlaubt' : 'Berechtigungen abgelehnt',
      name,
      choice.permissions.length ? 'success' : 'warn',
      3500
    );
    const next = [...document.querySelectorAll('[data-plugin-consent]')]
      .find((node) => node.dataset.pluginConsent === plugin.id);
    const row = next ? null : [...document.querySelectorAll('[data-plugin-row]')]
      .find((node) => node.dataset.pluginRow === plugin.id);
    const target = next || (row ? row.querySelector('input, button') : null);
    if (target && typeof target.focus === 'function') {
      try { target.focus(); } catch (focusError) { /* Fokus ist optional. */ }
    }
  } catch (error) {
    toast('Berechtigungen', error.message || 'Berechtigungen konnten nicht gespeichert werden.', 'error', 6000);
  } finally {
    if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
      try { trigger.focus(); } catch (focusError) { /* Fokus ist optional. */ }
    }
  }
}

async function trustPlugin(plugin) {
  if (!api || !api.plugins || typeof api.plugins.trust !== 'function') {
    toast('Plugin vertrauen', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  const input = await askPluginTrust(plugin);
  if (!input) return;
  try {
    const result = await api.plugins.trust(input.publisher, input.publicKey);
    if (!result || result.ok === false) {
      toast('Plugin vertrauen', (result && result.error) || 'Vertrauen konnte nicht gespeichert werden.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    await refreshPluginCatalog();
    toast('Publisher vertraut', result.publisher || input.publisher, 'success', 3500);
  } catch (error) {
    toast('Plugin vertrauen', error.message || 'Vertrauen konnte nicht gespeichert werden.', 'error', 6000);
  }
}

async function untrustPlugin(plugin) {
  const publisher = String((plugin && plugin.publisher) || '').trim();
  if (!publisher) return;
  if (!api || !api.plugins || typeof api.plugins.untrust !== 'function') {
    toast('Vertrauen entziehen', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Vertrauen entziehen',
    message: `Dem Publisher ${publisher} wird nicht mehr vertraut. Signierte Plugins dieses Publishers werden gesperrt.`,
    confirmLabel: 'Vertrauen entziehen',
    eyebrow: 'SICHERHEIT',
    danger: true
  });
  if (!confirmed) return;
  try {
    const result = await api.plugins.untrust(publisher);
    if (!result || result.ok === false) {
      toast('Vertrauen entziehen', (result && result.error) || 'Vertrauen konnte nicht entzogen werden.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    await refreshPluginCatalog();
    toast('Vertrauen entzogen', publisher, 'warn', 3500);
  } catch (error) {
    toast('Vertrauen entziehen', error.message || 'Vertrauen konnte nicht entzogen werden.', 'error', 6000);
  }
}

async function installPluginVersion(id, version) {
  if (!api || !api.plugins || typeof api.plugins.install !== 'function') {
    toast('Plugin-Katalog', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  try {
    const result = await api.plugins.install(id, version);
    if (!result || result.ok === false) {
      toast('Plugin installieren', (result && result.error) || 'Installation fehlgeschlagen.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    await refreshPluginCatalog();
    toast('Plugin installiert', `${result.id || id}${result.version || version ? ` v${result.version || version}` : ''}`, 'success', 3500);
    const installed = pluginById(result.id || id);
    if (installed && installed.consentRequired === true) {
      await reviewPluginConsent(installed, null);
    }
  } catch (error) {
    toast('Plugin installieren', error.message || 'Installation fehlgeschlagen.', 'error', 6000);
  }
}

async function updatePlugin(plugin) {
  if (!api || !api.plugins || typeof api.plugins.update !== 'function') {
    toast('Plugin-Update', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  try {
    const result = await api.plugins.update(plugin.id);
    if (!result || result.ok === false) {
      toast('Plugin-Update', (result && result.error) || 'Update fehlgeschlagen.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    await refreshPluginCatalog();
    const version = result.version || plugin.catalogVersion || '';
    toast('Plugin aktualisiert', `${result.id || plugin.id}${version ? ` v${version}` : ''}`, 'success', 3500);
  } catch (error) {
    toast('Plugin-Update', error.message || 'Update fehlgeschlagen.', 'error', 6000);
  }
}

async function uninstallPlugin(id, name) {
  const pluginId = String(id || '').trim();
  if (!pluginId) return;
  if (!api || !api.plugins || typeof api.plugins.uninstall !== 'function') {
    toast('Plugin deinstallieren', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Plugin deinstallieren',
    message: `${name || pluginId} (${pluginId}) wird aus dem Plugin-Ordner entfernt.`,
    confirmLabel: 'Deinstallieren',
    eyebrow: 'PLUGIN ENTFERNEN',
    danger: true
  });
  if (!confirmed) return;
  try {
    const result = await api.plugins.uninstall(pluginId);
    if (!result || result.ok === false) {
      toast('Plugin deinstallieren', (result && result.error) || 'Deinstallation fehlgeschlagen.', 'error', 6000);
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    await refreshPluginCatalog();
    toast('Plugin deinstalliert', name || pluginId, 'warn', 3500);
  } catch (error) {
    toast('Plugin deinstallieren', error.message || 'Deinstallation fehlgeschlagen.', 'error', 6000);
  }
}

async function refreshPluginCatalog() {
  const container = $('#plugin-catalog-list');
  if (!container) return;
  if (!api || !api.plugins || typeof api.plugins.catalog !== 'function') {
    state.pluginCatalog = { plugins: [], error: 'Plugin-Katalog nicht verfügbar.' };
    renderPluginCatalog();
    return;
  }
  try {
    const result = await api.plugins.catalog();
    if (!result || result.ok === false) {
      state.pluginCatalog = { plugins: [], error: (result && result.error) || 'Katalog konnte nicht geladen werden.' };
      renderPluginCatalog();
      toast('Plugin-Katalog', state.pluginCatalog.error, 'error', 6000);
      return;
    }
    state.pluginCatalog = {
      dir: typeof result.dir === 'string' ? result.dir : '',
      plugins: Array.isArray(result.plugins) ? result.plugins : []
    };
    renderPluginCatalog();
  } catch (error) {
    state.pluginCatalog = { plugins: [], error: error.message || 'Katalog konnte nicht geladen werden.' };
    renderPluginCatalog();
    toast('Plugin-Katalog', state.pluginCatalog.error, 'error', 6000);
  }
}

function renderPluginCatalog() {
  const container = $('#plugin-catalog-list');
  if (!container) return;
  if (!state.pluginCatalog) {
    container.replaceChildren(el('p', { class: 'hint', text: 'Katalog wird geladen …' }));
    return;
  }
  const data = state.pluginCatalog;
  const entries = Array.isArray(data.plugins) ? data.plugins : [];
  const rows = [];
  if (data.dir) rows.push(el('div', { class: 'plugin-dir', text: data.dir }));
  for (const entry of entries) {
    const id = String((entry && entry.id) || '');
    if (!id) continue;
    const versions = (Array.isArray(entry.versions) ? entry.versions : [])
      .map((version) => String(version || ''))
      .filter(Boolean);
    const catalogVersion = String(entry.catalogVersion || versions[versions.length - 1] || '');
    const installedVersion = String(entry.installedVersion || '');
    const installed = entry.installed === true || Boolean(installedVersion);
    const updateAvailable = entry.updateAvailable === true;
    const select = el('select', { class: 'plugin-version-select', 'aria-label': `Version für ${id}` });
    const options = versions.length ? versions : (catalogVersion ? [catalogVersion] : []);
    for (const version of options) {
      select.append(el('option', { value: version, selected: version === catalogVersion }, version));
    }
    const actions = [
      select,
      el('button', {
        type: 'button', class: 'ghost small', text: 'Installieren',
        onclick: () => installPluginVersion(id, select.value || catalogVersion)
      })
    ];
    if (installed && updateAvailable) {
      actions.push(el('button', {
        type: 'button', class: 'primary small', text: 'Update',
        onclick: () => updatePlugin({ id, catalogVersion })
      }));
    }
    if (installed) {
      const installedPlugin = ((state.plugins && state.plugins.plugins) || []).find((plugin) => plugin && plugin.id === id);
      actions.push(el('button', {
        type: 'button', class: 'ghost small danger-text', text: 'Deinstallieren',
        onclick: () => uninstallPlugin(id, (installedPlugin && installedPlugin.name) || id)
      }));
    }
    const badges = [];
    if (updateAvailable) badges.push(el('span', { class: 'plugin-badge update', text: `Update v${catalogVersion}` }));
    if (!installed) badges.push(el('span', { class: 'plugin-badge', text: 'nicht installiert' }));
    const catalogPermissions = Array.isArray(entry.permissions)
      ? entry.permissions.map((permission) => String(permission || '').trim()).filter(Boolean)
      : (Array.isArray(entry.declaredPermissions)
        ? entry.declaredPermissions.map((permission) => String(permission || '').trim()).filter(Boolean)
        : (entry.manifest && Array.isArray(entry.manifest.permissions)
          ? entry.manifest.permissions.map((permission) => String(permission || '').trim()).filter(Boolean)
          : null));
    rows.push(el('div', { class: 'plugin-row' }, [
      el('div', { class: 'plugin-main' }, [
        el('div', { class: 'plugin-head' }, [
          el('strong', { text: id }),
          el('span', { class: 'plugin-version', text: `Katalog v${catalogVersion || '—'}` }),
          ...badges
        ]),
        el('div', {
          class: 'plugin-meta',
          text: installed ? `Installiert: v${installedVersion || '—'}` : 'Nicht installiert'
        }),
        el('div', { class: 'plugin-meta', text: options.length ? `Versionen: ${options.join(', ')}` : 'Keine Versionen im Katalog.' }),
        catalogPermissions
          ? el('div', { class: 'plugin-perms' }, [
            el('span', { class: 'plugin-perms-label', text: 'Rechte:' }),
            ...(catalogPermissions.length
              ? catalogPermissions.map((permission) => el('span', { class: 'plugin-perm', text: permission }))
              : [el('span', { class: 'plugin-perm none', text: 'keine' })])
          ])
          : null
      ]),
      el('div', { class: 'plugin-row-actions plugin-catalog-actions' }, actions)
    ]));
  }
  if (!entries.length) rows.push(el('p', { class: 'hint', text: data.error || 'Katalog ist leer.' }));
  container.replaceChildren(...rows);
  translateDom();
}

async function refreshPlugins() {
  const container = $('#plugin-list');
  if (!container) return;
  if (!api || !api.plugins || typeof api.plugins.list !== 'function') {
    container.replaceChildren(el('p', { class: 'plugin-errors', text: 'Plugin-System nicht verfügbar.' }));
    return;
  }
  try {
    applyPluginSnapshot(await api.plugins.list());
  } catch (error) {
    container.replaceChildren(el('p', { class: 'plugin-errors', text: error.message }));
    return;
  }
  renderPlugins();
}

async function setPluginEnabled(plugin, enabled) {
  if (!api || !api.plugins || typeof api.plugins.setEnabled !== 'function') {
    toast('Plugins', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  try {
    const result = await api.plugins.setEnabled(plugin.id, enabled === true);
    if (!result || result.ok === false) {
      toast('Plugin', (result && result.error) || 'Status konnte nicht geändert werden.', 'error', 5000);
      await refreshPlugins();
      return;
    }
    if (!applyPluginSnapshot(result)) await refreshPlugins();
    else renderPlugins();
    toast(enabled ? 'Plugin aktiviert' : 'Plugin deaktiviert', plugin.name || plugin.id, enabled ? 'success' : 'warn', 3000);
  } catch (error) {
    toast('Plugin', error.message || 'Status konnte nicht geändert werden.', 'error', 5000);
  }
}

async function reloadPlugin(plugin) {
  if (!api || !api.plugins || typeof api.plugins.reload !== 'function') {
    toast('Plugins', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  try {
    const result = await api.plugins.reload(plugin.id);
    if (!applyPluginSnapshot(result)) {
      await refreshPlugins();
      return;
    }
    renderPlugins();
    const errors = Array.isArray(result.errors) ? result.errors.length : 0;
    toast('Plugin neu geladen', `${plugin.name || plugin.id}${errors ? ` · ${errors} Fehler` : ''}`, errors ? 'warn' : 'success', 3500);
  } catch (error) {
    toast('Plugin-Ladefehler', error.message || 'Reload fehlgeschlagen.', 'error', 5000);
  }
}

async function showPluginLogs(plugin) {
  if (!api || !api.plugins || typeof api.plugins.logs !== 'function') {
    toast('Plugin-Logs', 'Plugin-System nicht verfügbar.', 'error', 4000);
    return;
  }
  try {
    const result = await api.plugins.logs(plugin.id);
    if (!result || result.ok === false) {
      toast('Plugin-Logs', (result && result.error) || 'Logs konnten nicht geladen werden.', 'error', 5000);
      return;
    }
    const lines = (Array.isArray(result.logs) ? result.logs : []).slice(-20)
      .map((entry) => `${entry && entry.at ? formatTime(entry.at) : '—'} [${(entry && entry.level) || 'info'}] ${(entry && entry.message) || ''}`);
    if (result.lastError) lines.unshift(`Letzter Fehler: ${result.lastError}`);
    await askConfirm({
      title: `Logs · ${plugin.name || plugin.id}`,
      message: lines.join('\n') || 'Keine Log-Einträge vorhanden.',
      confirmLabel: 'Schließen',
      eyebrow: 'PLUGIN-LOGS',
      danger: false
    });
  } catch (error) {
    toast('Plugin-Logs', error.message || 'Logs konnten nicht geladen werden.', 'error', 5000);
  }
}

function renderPlugins() {
  const container = $('#plugin-list');
  if (!container) return;
  const data = state.plugins && typeof state.plugins === 'object' ? state.plugins : { plugins: [], errors: [] };
  const plugins = Array.isArray(data.plugins) ? data.plugins : [];
  const rows = [];
  if (data.dir) rows.push(el('div', { class: 'plugin-dir', text: data.dir }));
  for (const plugin of plugins) {
    const enabled = plugin.enabled !== false;
    const actions = Array.isArray(plugin.actions) ? plugin.actions : [];
    const permState = pluginPermissionState(plugin);
    const permissionBadges = permState.declared.length
      ? permState.declared.map((permission) => {
        const granted = permState.known && permState.granted.includes(permission);
        const pending = permState.known && permState.pending.includes(permission);
        const denied = permState.known && permState.denied.includes(permission);
        const tone = granted ? 'is-granted' : pending ? 'is-pending' : denied ? 'is-denied' : '';
        return el('span', {
          class: `plugin-perm ${tone}`.trim(),
          title: granted ? 'erlaubt' : pending ? 'offen' : denied ? 'abgelehnt' : ''
        }, [
          el('span', { class: 'plugin-perm-name', text: String(permission) }),
          pending ? el('span', { class: 'plugin-perm-state', text: 'offen' }) : null,
          denied ? el('span', { class: 'plugin-perm-state', text: 'abgelehnt' }) : null
        ]);
      })
      : [el('span', { class: 'plugin-perm none', text: 'keine' })];
    const consentBlock = (() => {
      if (!permState.known) return null;
      if (permState.needsReview) {
        const stale = permState.consentStale;
        const required = permState.consentRequired;
        return el('div', { class: `plugin-consent ${stale ? 'is-stale' : 'is-pending'}` }, [
          el('strong', { text: required ? 'Berechtigungen offen' : 'Rechte geändert' }),
          required
            ? el('span', { text: 'Das Plugin läuft erst, wenn du die Rechte bestätigst.' })
            : null,
          stale
            ? el('span', { text: 'Plugin oder Rechte haben sich geändert – bitte erneut bestätigen.' })
            : null,
          el('button', {
            type: 'button',
            class: 'primary small',
            text: 'Berechtigungen prüfen',
            dataset: { pluginConsent: String(plugin.id) },
            onclick: (event) => reviewPluginConsent(plugin, event.currentTarget)
          })
        ]);
      }
      if (!permState.declared.length) return null;
      return el('div', { class: 'plugin-consent is-decided' }, [
        el('strong', { text: 'Erlaubt: ' }),
        el('span', { text: permState.granted.length ? permState.granted.join(', ') : 'keine' }),
        permState.denied.length ? el('strong', { text: 'Abgelehnt: ' }) : null,
        permState.denied.length ? el('span', { class: 'plugin-consent-denied', text: permState.denied.join(', ') }) : null
      ]);
    })();
    const sandbox = pluginSandboxLabel(plugin.sandbox || data.sandbox);
    const blockedInfo = pluginBlockedInfo(plugin);
    const warning = plugin.warning
      || (plugin.signed === true && plugin.trusted !== true ? (plugin.lastError || 'Signatur ist nicht vertraut.') : '');
    const detail = [`${actions.length} Aktion(en)`, `Sandbox: ${sandbox}`];
    if (plugin.catalogVersion) detail.push(`Katalog: v${plugin.catalogVersion}`);
    if (Number(plugin.logCount) > 0) detail.push(`${plugin.logCount} Log(s)`);
    const headBadges = [pluginSignatureBadge(plugin)];
    if (plugin.catalogUpdateAvailable) {
      headBadges.push(el('span', {
        class: 'plugin-badge update',
        text: `Update v${plugin.catalogVersion || '—'}`,
        title: `Katalogversion ${plugin.catalogVersion || '—'} verfügbar`
      }));
    }
    if (!enabled) headBadges.push(el('span', { class: 'plugin-badge', text: 'deaktiviert' }));
    const actionButtons = [
      el('label', { class: 'plugin-enabled', title: 'Plugin aktivieren' }, [
        el('input', {
          type: 'checkbox',
          checked: enabled,
          onchange: (event) => setPluginEnabled(plugin, event.target.checked)
        }),
        el('span', { text: 'Aktiv' })
      ]),
      el('button', {
        type: 'button', class: 'ghost small', text: 'Reload',
        onclick: () => reloadPlugin(plugin)
      }),
      el('button', {
        type: 'button', class: 'ghost small', text: 'Logs',
        onclick: () => showPluginLogs(plugin)
      })
    ];
    if (plugin.catalogUpdateAvailable) {
      actionButtons.push(el('button', {
        type: 'button', class: 'primary small', text: 'Update installieren',
        onclick: () => updatePlugin(plugin)
      }));
    }
    actionButtons.push(el('button', {
      type: 'button', class: 'ghost small', text: 'Vertrauen',
      title: 'Public-Key eines Publishers hinterlegen',
      onclick: () => trustPlugin(plugin)
    }));
    if (plugin.publisher) {
      actionButtons.push(el('button', {
        type: 'button', class: 'ghost small danger-text', text: 'Vertrauen entziehen',
        onclick: () => untrustPlugin(plugin)
      }));
    }
    actionButtons.push(el('button', {
      type: 'button', class: 'ghost small danger-text', text: 'Deinstallieren',
      onclick: () => uninstallPlugin(plugin.id, plugin.name || plugin.id)
    }));
    rows.push(el('div', { class: `plugin-row ${enabled ? '' : 'is-disabled'}`, dataset: { pluginRow: String(plugin.id) } }, [
      el('div', { class: 'plugin-main' }, [
        el('div', { class: 'plugin-head' }, [
          el('strong', { text: plugin.name || plugin.id }),
          el('span', { class: 'plugin-version', text: `v${plugin.version || '1.0.0'}` }),
          ...headBadges
        ]),
        plugin.description ? el('div', { class: 'plugin-description', text: plugin.description }) : null,
        el('div', { class: 'plugin-actions', text: actions.length ? actions.map((action) => (action && (action.title || action.key)) || String(action || '')).filter(Boolean).join(' · ') : 'Keine Aktionen' }),
        blockedInfo
          ? el('div', { class: 'plugin-blocked' }, [
            el('strong', { text: blockedInfo.label }),
            el('span', { text: blockedInfo.hint }),
            blockedInfo.detail ? el('span', { class: 'plugin-blocked-detail', text: blockedInfo.detail }) : null
          ])
          : (warning ? el('div', { class: 'plugin-warning', text: warning }) : null),
        el('div', { class: 'plugin-meta', text: detail.join(' · ') }),
        el('div', { class: 'plugin-perms' }, [
          el('span', { class: 'plugin-perms-label', text: 'Rechte:' }),
          ...permissionBadges
        ]),
        consentBlock,
        plugin.lastError && !blockedInfo ? el('div', { class: 'plugin-error', text: `Letzter Fehler: ${plugin.lastError}` }) : null
      ]),
      el('div', { class: 'plugin-row-actions' }, actionButtons)
    ]));
  }
  if (!plugins.length) rows.push(el('p', { class: 'hint', text: 'Noch keine Plugins installiert.' }));
  for (const error of data.errors || []) {
    rows.push(el('p', { class: 'plugin-errors', text: pluginErrorText(error) }));
  }
  container.replaceChildren(...rows);
  translateDom();
}

function renderActivityProfiles() {
  const container = $('#activity-profiles');
  if (!container || !state.config) return;
  const labels = { raid: 'Raid', nightfall: 'Nightfall', pvp: 'PvP', dungeon: 'Dungeon' };
  const profiles = state.config.deck.activityProfiles || {};
  const pageOptions = [['', 'Keine Seite']].concat(state.config.deck.pages.map((page) => [page.name, page.name]));
  const loadoutOptions = [['', 'Kein Loadout']].concat((state.loadouts || []).map((loadout) => [String(loadout.id), loadout.name]));
  const themeOptions = [['', 'Deck-Theme'], ['destiny', 'Destiny'], ['solar', 'Solar'], ['void', 'Void'], ['arc', 'Arc'], ['stasis', 'Stasis'], ['strand', 'Strand']];
  const makeSelect = (options, value, onChange) => {
    const select = el('select', { onchange: (event) => onChange(event.target.value) });
    for (const [optionValue, label] of options) {
      select.append(el('option', { value: optionValue, selected: optionValue === value }, label));
    }
    return select;
  };
  container.replaceChildren(...Object.keys(labels).map((key) => {
    const profile = profiles[key] || { page: '', loadout: '' };
    return el('div', { class: 'activity-profile-row' }, [
      el('strong', { text: labels[key] }),
      makeSelect(pageOptions, profile.page || '', (value) => {
        state.config.deck.activityProfiles = state.config.deck.activityProfiles || {};
        state.config.deck.activityProfiles[key] = { ...profile, page: value };
        pushHistory('Aktivitätsprofil ändern');
        scheduleSave();
      }),
      makeSelect(loadoutOptions, profile.loadout || '', (value) => {
        state.config.deck.activityProfiles = state.config.deck.activityProfiles || {};
        state.config.deck.activityProfiles[key] = { ...profile, loadout: value };
        pushHistory('Aktivitätsprofil ändern');
        scheduleSave();
      }),
      makeSelect(themeOptions, profile.theme || '', (value) => {
        state.config.deck.activityProfiles = state.config.deck.activityProfiles || {};
        state.config.deck.activityProfiles[key] = { ...profile, theme: value };
        pushHistory('Aktivitätsprofil ändern');
        scheduleSave();
      }),
      el('label', { class: 'switch' }, [
        el('input', {
          type: 'checkbox',
          checked: profile.autoLoadout === true,
          onchange: (event) => {
            state.config.deck.activityProfiles = state.config.deck.activityProfiles || {};
            state.config.deck.activityProfiles[key] = { ...profile, autoLoadout: event.target.checked };
            pushHistory('Aktivitätsprofil ändern');
            scheduleSave();
          }
        }),
        el('span'),
        'Auto'
      ])
    ]);
  }));
}

async function renderDeckGallery() {
  const container = $('#deck-gallery');
  if (!container) return;
  const result = await api.galleryList();
  const entries = (result && result.entries) || [];
  if (!entries.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Decks in der Galerie. „In Galerie speichern“ legt den aktuellen Stand ab.' }));
    return;
  }
  container.replaceChildren(...entries.map((entry) => el('div', { class: 'gallery-deck' }, [
    el('div', { class: 'gallery-deck-main' }, [
      el('strong', { text: entry.title }),
      el('span', { text: `${entry.pages} Seiten · ${formatDateTime(entry.at)} · ${Math.round(entry.size / 1024)} KB` })
    ]),
    el('button', {
      class: 'secondary small',
      text: 'Laden',
      onclick: async () => {
        const confirmed = await askConfirm({
          title: `Deck „${entry.title}“ laden?`,
          message: 'Das aktuelle Deck wird vorher gesichert.',
          confirmLabel: 'Laden'
        });
        if (!confirmed) return;
        const opened = await api.galleryOpen(entry.name);
        if (!opened.ok) {
          toast('Galerie', opened.error || 'Deck konnte nicht geladen werden.', 'error');
          return;
        }
        await snapshotDeck();
        state.config.deck = opened.deck;
        state.selectedPage = 0;
        state.selectedButton = 0;
        pushHistory('Deck aus Galerie laden');
        scheduleSave();
        renderEditor();
        renderDashboard();
        toast('Galerie', `„${opened.summary ? opened.summary.name : entry.title}“ geladen.`, 'success');
      }
    })
  ])));
}

function renderSnippets() {
  const select = $('#snippet-select');
  if (!select || !state.config) return;
  const snippets = Array.isArray(state.config.buttonSnippets) ? state.config.buttonSnippets : [];
  const current = select.value;
  select.replaceChildren(
    el('option', { value: '' }, snippets.length ? 'Snippet …' : 'Keine Snippets'),
    ...snippets.map((snippet) => el('option', { value: snippet.id, selected: snippet.id === current }, snippet.name))
  );
}

function saveSnippet() {
  if (!state.config) return;
  const page = state.config.deck.pages[state.selectedPage];
  const button = page && page.buttons[state.selectedButton];
  if (!button) return;
  if (button.op === 'none' && !button.label) {
    toast('Leere Taste', 'Weise der Taste zuerst eine Aktion zu.', 'info', 2000);
    return;
  }
  const name = String(window.prompt('Name des Snippets:', button.label || 'Snippet') || '').trim().slice(0, 32);
  if (!name) return;
  if (!Array.isArray(state.config.buttonSnippets)) state.config.buttonSnippets = [];
  state.config.buttonSnippets.push({
    id: `snippet_${Date.now().toString(36)}`,
    name,
    button: clone(button)
  });
  if (state.config.buttonSnippets.length > 24) state.config.buttonSnippets.shift();
  scheduleSave();
  renderSnippets();
  toast('Snippet gespeichert', name, 'success', 2000);
}

function insertSnippet(id) {
  if (!state.config || !id) return;
  const snippet = (state.config.buttonSnippets || []).find((entry) => entry.id === id);
  const page = state.config.deck.pages[state.selectedPage];
  if (!snippet || !page) return;
  const copy = clone(snippet.button);
  copy.id = `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  page.buttons[state.selectedButton] = copy;
  state.selectedTiles.clear();
  state.selectedTiles.add(state.selectedButton);
  pushHistory('Snippet einfügen');
  scheduleSave();
  renderEditor();
  toast('Snippet eingefügt', snippet.name, 'success', 2000);
}

const LINT_TARGET_OPS = ['live', 'stat', 'item', 'loadout', 'loadout-detail', 'search', 'page'];

const LINT_OP_LABELS = {
  stat: 'Anzeige',
  live: 'Live',
  'notes-view': 'Notizen',
  'reminders-view': 'Erinnerungen',
  'queue-view': 'Queue & API',
  'digest-view': 'Digest',
  search: 'Suche',
  palette: 'Befehlspalette',
  item: 'Item-Details',
  view: 'Tool-Ansicht',
  'view-next': 'Nächste Ansicht',
  'view-prev': 'Vorherige Ansicht',
  loadout: 'Loadout',
  'loadout-missing': 'Loadout ergänzen',
  'loadout-detail': 'Loadout-Details',
  'loadout-next': 'Nächstes Loadout',
  'loadout-prev': 'Vorheriges Loadout',
  focus: 'Overlay',
  toast: 'Meldung',
  vendor: 'Händler',
  collection: 'Sammlung',
  week: 'Wochenplan',
  vendors: 'Händler-Wunschrollen',
  picker: 'Rüstungs-Picker',
  character: 'Charakter',
  'postmaster-counter': 'Postfach-Zähler',
  'xur-remind': 'Xûr-Erinnerung',
  batch: 'Batch',
  workflow: 'Workflow',
  'webhook-test': 'Webhook-Test',
  'job-cancel': 'Job abbrechen',
  'checklist-toggle': 'Checkliste',
  'checklist-add': 'Checkliste ergänzen',
  'checklist-reset': 'Checkliste reset',
  'collect-postmaster': 'Poststelle leeren',
  digest: 'Digest',
  overlay: 'Overlay',
  'click-through': 'Maus-Durchlassen',
  inventory: 'Inventar',
  postmaster: 'Postfach',
  dashboard: 'Dashboard',
  settings: 'Einstellungen',
  notes: 'Notizen',
  checklist: 'Checkliste',
  'xur-window': 'Xûr-Fenster',
  'refresh-inventory': 'Inventar neu laden',
  'refresh-wishlist': 'Wunschliste neu laden',
  refresh: 'Caches leeren',
  'game-launch': 'Destiny 2',
  macro: 'Makro',
  page: 'Seite',
  custom: 'API-Anfrage',
  plugin: 'Plugin',
  none: 'Leer'
};

const LINT_LIVE_LABELS = {
  postmaster: 'Poststelle',
  vault: 'Tresor',
  godrolls: 'Godrolls',
  xur: 'Xûr',
  reset: 'Reset-Zeiten',
  checklist: 'Checkliste',
  materials: 'Materialien',
  tasks: 'Prioritäten'
};

function shortenDeckLabel(value, max = 28) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function labelFromDeckOp(button, deck) {
  const op = String((button && button.op) || 'none');
  const target = String((button && button.target) == null ? '' : button.target).trim();
  if (op === 'stat' && target) {
    const entry = STAT_OPTIONS.find(([value]) => value === target);
    if (entry) return String(entry[1]).split(' (')[0];
  }
  if (op === 'live' && target) {
    if (LINT_LIVE_LABELS[target]) return LINT_LIVE_LABELS[target];
    return target.charAt(0).toUpperCase() + target.slice(1);
  }
  if (op === 'page' && target !== '') {
    const page = deck && Array.isArray(deck.pages) ? deck.pages[Number(target)] : null;
    if (page && page.name) return page.name;
  }
  if ((op === 'search' || op === 'item') && target) return target;
  return LINT_OP_LABELS[op] || 'Aktion';
}

function lintTargetCandidates(deck, op) {
  const values = new Set();
  const pages = deck && Array.isArray(deck.pages) ? deck.pages : [];
  pages.forEach((page) => {
    (Array.isArray(page.buttons) ? page.buttons : []).forEach((button) => {
      if (!button || button.op !== op) return;
      const target = String(button.target == null ? '' : button.target).trim();
      if (!target) return;
      if (op === 'page') {
        const index = Number(target);
        if (Number.isInteger(index) && index >= 0 && index < pages.length) values.add(String(index));
      } else if (op === 'stat') {
        if (STAT_OPTIONS.some(([value]) => value === target)) values.add(target);
      } else if (op === 'live') {
        if (LINT_LIVE_LABELS[target]) values.add(target);
      } else {
        values.add(target);
      }
    });
  });
  return values.size === 1 ? [...values][0] : '';
}

function collectDeckLintFixes() {
  const deck = state.config && state.config.deck;
  if (!deck || !Array.isArray(deck.pages)) return null;
  const fixes = [];
  const counts = { pageIds: 0, buttonIds: 0, labels: 0, shortened: 0, targets: 0 };
  const pageIds = new Set();
  deck.pages.forEach((page, pageIndex) => {
    const original = String(page.id == null ? '' : page.id).trim();
    let id = original;
    if (!id || pageIds.has(id)) {
      let suffix = 1;
      let candidate = `page_${pageIndex + 1}`;
      while (pageIds.has(candidate)) {
        suffix += 1;
        candidate = `page_${pageIndex + 1}_${suffix}`;
      }
      id = candidate;
      counts.pageIds += 1;
    }
    pageIds.add(id);
    if (id !== original) {
      fixes.push({ text: `Seiten-ID ${original || '(leer)'} → ${id}`, apply: () => { page.id = id; } });
    }
  });
  const buttonIds = new Set();
  deck.pages.forEach((page, pageIndex) => {
    (Array.isArray(page.buttons) ? page.buttons : []).forEach((button, buttonIndex) => {
      if (!button || typeof button !== 'object') return;
      const original = String(button.id == null ? '' : button.id).trim();
      let id = original;
      if (!id || buttonIds.has(id)) {
        let suffix = 1;
        let candidate = `b_${pageIndex + 1}_${buttonIndex + 1}`;
        while (buttonIds.has(candidate)) {
          suffix += 1;
          candidate = `b_${pageIndex + 1}_${buttonIndex + 1}_${suffix}`;
        }
        id = candidate;
        counts.buttonIds += 1;
      }
      buttonIds.add(id);
      if (id !== original) {
        fixes.push({ text: `Tasten-ID ${original || '(leer)'} → ${id}`, apply: () => { button.id = id; } });
      }
    });
  });
  const candidates = {};
  LINT_TARGET_OPS.forEach((op) => { candidates[op] = lintTargetCandidates(deck, op); });
  deck.pages.forEach((page, pageIndex) => {
    (Array.isArray(page.buttons) ? page.buttons : []).forEach((button) => {
      if (!button || typeof button !== 'object') return;
      const op = String(button.op || 'none');
      const originalLabel = String(button.label == null ? '' : button.label);
      if (op !== 'none' && !originalLabel.trim()) {
        const label = shortenDeckLabel(labelFromDeckOp(button, deck)) || 'Aktion';
        counts.labels += 1;
        fixes.push({ text: `Label für ${op} → ${label}`, apply: () => { button.label = label; } });
      } else if (originalLabel.length > 28) {
        const label = shortenDeckLabel(originalLabel, 28);
        if (label !== originalLabel) {
          counts.shortened += 1;
          fixes.push({ text: `Label kürzen → ${label}`, apply: () => { button.label = label; } });
        }
      }
      if (!LINT_TARGET_OPS.includes(op)) return;
      const target = String(button.target == null ? '' : button.target).trim();
      let fill = '';
      if (!target) {
        if (op === 'page' && deck.pages.length === 2) fill = String(pageIndex === 0 ? 1 : 0);
        else fill = candidates[op] || '';
      } else if (op === 'page') {
        const index = Number(target);
        if (!Number.isInteger(index) || index < 0 || index >= deck.pages.length) fill = candidates.page || '';
      }
      if (fill) {
        counts.targets += 1;
        fixes.push({ text: `Ziel für ${op} → ${fill}`, apply: () => { button.target = fill; } });
      }
    });
  });
  return { list: fixes, counts };
}

async function autofixDeckLint() {
  if (!state.config) return;
  const result = collectDeckLintFixes();
  if (!result || !result.list.length) {
    runDeckLint();
    toast('Lint-Autofix', 'Keine automatisch behebbaren Probleme gefunden.', 'info', 4200);
    return;
  }
  const summary = [];
  if (result.counts.pageIds) summary.push(`${result.counts.pageIds} Seiten-ID(s) neu vergeben`);
  if (result.counts.buttonIds) summary.push(`${result.counts.buttonIds} Tasten-ID(s) neu vergeben`);
  if (result.counts.labels) summary.push(`${result.counts.labels} Label(s) aus der Aktion abgeleitet`);
  if (result.counts.shortened) summary.push(`${result.counts.shortened} Label(s) auf 28 Zeichen gekürzt`);
  if (result.counts.targets) summary.push(`${result.counts.targets} fehlende(s) Ziel(e) aus dem Deck ergänzt`);
  const confirmed = await askConfirm({
    title: 'Deck automatisch reparieren?',
    message: `${result.list.length} Korrektur(en):\n${summary.map((line) => `• ${line}`).join('\n')}\n\nAktionen, Webhooks und Bestätigungen bleiben unverändert.`,
    confirmLabel: 'Beheben',
    eyebrow: 'LINT-AUTOFIX',
    danger: false
  });
  if (!confirmed) return;
  result.list.forEach((fix) => {
    try { fix.apply(); } catch (error) { /* Eine einzelne Korrektur darf den Rest nicht stoppen. */ }
  });
  pushHistory('Lint-Autofix');
  scheduleSave();
  renderEditor();
  runDeckLint();
  toast('Lint-Autofix', `${result.list.length} Korrektur(en) angewendet.`, 'success', 5000);
}

function runDeckLint() {
  const list = $('#deck-lint-list');
  if (!list || !state.config) return;
  const issues = [];
  const pages = state.config.deck.pages || [];
  const ids = new Map();
  const pageIds = new Map();
  pages.forEach((page, pageIndex) => {
    if (pageIds.has(page.id)) issues.push({ page: pageIndex, text: `Seiten-ID doppelt: ${page.id}` });
    pageIds.set(page.id, pageIndex);
    (page.buttons || []).forEach((button, buttonIndex) => {
      if (ids.has(button.id)) issues.push({ page: pageIndex, button: buttonIndex, text: `Tasten-ID doppelt: ${button.id}` });
      ids.set(button.id, true);
      if (button.op !== 'none' && !button.label) issues.push({ page: pageIndex, button: buttonIndex, text: 'Aktion ohne Beschriftung' });
      if (button.op !== 'none' && ['live', 'stat', 'item', 'loadout', 'loadout-detail', 'search', 'page'].includes(button.op) && !button.target) {
        issues.push({ page: pageIndex, button: buttonIndex, text: `Ziel fehlt für ${button.op}` });
      }
      if (String(button.label || '').length > 28) issues.push({ page: pageIndex, button: buttonIndex, text: 'Label länger als 28 Zeichen' });
    });
  });
  if (pages.length > 8) issues.push({ text: 'Mehr als 8 Seiten werden von der Vita nicht geladen.' });
  if (!issues.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Keine Probleme gefunden.' }));
    return;
  }
  list.replaceChildren(...issues.slice(0, 30).map((issue) => el('button', {
    class: 'lint-row',
    onclick: () => {
      if (issue.page != null) {
        state.selectedPage = issue.page;
        if (issue.button != null) state.selectedButton = issue.button;
        renderEditor();
      }
    }
  }, [
    el('span', { class: 'lint-page', text: issue.page != null ? `S.${issue.page + 1}${issue.button != null ? `·T${issue.button + 1}` : ''}` : 'Deck' }),
    el('span', { text: issue.text })
  ])));
}

const RELEASE_HIGHLIGHTS = {
  '3.24.0': [
    'Charakter-Umschaltung auf PC und Vita',
    'Loadout-Liste je Klasse gefiltert',
    'Detail-Suche auf der Vita (L1 + Tastatur)',
    'Charakter-Aktion für Deck-Tasten'
  ],
  '3.23.0': [
    'Deck-Linter und interaktive Vorschau',
    'Tasten-Snippets und Seiten per Drag',
    'Charaktere, Loadout-Präflight, Xûr-Countdown',
    'PWA-Sitzung, Gastzugang, Origin-Schutz',
    'Delta-Status, Health-Endpunkt, Auto-Retry',
    'Vita-Verlauf, Akku-Automatik, Farbenblind-Palette'
  ]
};

function showWhatsNew() {
  if (state.meta && (state.meta.e2e || state.meta.smoke)) return;
  const version = state.meta && state.meta.appVersion;
  const highlights = RELEASE_HIGHLIGHTS[version];
  if (!version || !highlights) return;
  let known = '';
  try { known = localStorage.getItem('vitadeck.version') || ''; } catch (error) { known = ''; }
  if (known === version) return;
  try { localStorage.setItem('vitadeck.version', version); } catch (error) { /* optional */ }
  setTimeout(() => {
    askConfirm({
      title: `Neu in ${version}`,
      message: highlights.map((line) => `• ${line}`).join('\n'),
      confirmLabel: 'Verstanden',
      eyebrow: 'WAS IST NEU',
      danger: false
    }).catch(() => {});
  }, 800);
}

function canvasRoundRect(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function deckThumbColor(value) {
  const text = String(value == null ? '' : value).trim();
  return /^#[0-9a-f]{3,8}$/i.test(text) ? text : '#2a2228';
}

function deckThumbnail(page) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d');
  if (!ctx) return el('div', { class: 'timeline-thumb is-empty', text: '—' });
  ctx.fillStyle = '#08080a';
  ctx.fillRect(0, 0, 160, 90);
  const cols = Math.max(1, Math.min(5, Number(page && page.cols) || 4));
  const rows = Math.max(1, Math.min(3, Number(page && page.rows) || 2));
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(0, 0, 160, 11);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(6, 4, 24, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(136, 3, 18, 4);
  const pad = 6;
  const top = 15;
  const gap = 3;
  const cellWidth = (160 - pad * 2 - gap * (cols - 1)) / cols;
  const cellHeight = (90 - top - pad - gap * (rows - 1)) / rows;
  const buttons = Array.isArray(page && page.buttons) ? page.buttons : [];
  for (let cell = 0; cell < cols * rows; cell += 1) {
    const col = cell % cols;
    const row = Math.floor(cell / cols);
    const x = pad + col * (cellWidth + gap);
    const y = top + row * (cellHeight + gap);
    const button = buttons[cell] || {};
    const empty = button.op === 'none' && !button.label;
    canvasRoundRect(ctx, x, y, cellWidth, cellHeight, 2.5);
    if (empty) {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      continue;
    }
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = deckThumbColor(button.color);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
    const labelWidth = Math.max(3, Math.min(cellWidth - 6, Math.round(cellWidth * 0.5)));
    if (button.sub) {
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillRect(x + 4, y + cellHeight - 9, Math.max(2, labelWidth - 2), 1);
    }
    if (button.label) {
      ctx.fillStyle = 'rgba(8,8,10,0.55)';
      ctx.fillRect(x + 3, y + cellHeight - 6, labelWidth + 2, 3.5);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(x + 4, y + cellHeight - 5, labelWidth, 1.5);
    }
  }
  return el('img', {
    class: 'timeline-thumb',
    alt: `Miniatur: ${(page && page.name) || 'Seite'}`,
    width: '160',
    height: '90',
    src: canvas.toDataURL('image/png')
  });
}

async function renderDeckTimeline() {
  const box = $('#deck-timeline');
  if (!box) return;
  const result = await api.listBackups();
  const entries = result && result.ok && Array.isArray(result.deck) ? result.deck.slice(-8).reverse() : [];
  if (!entries.length) {
    box.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Deck-Sicherungen.' }));
    return;
  }
  const rows = [];
  for (const entry of entries) {
    const preview = await api.readBackup({ kind: 'deck', name: entry.name });
    const deck = preview && preview.ok ? preview.data : null;
    if (!deck) continue;
    const pages = Array.isArray(deck.pages) ? deck.pages : [];
    const current = state.config.deck;
    let changed = 0;
    const count = Math.min(pages.length, current.pages.length);
    for (let page = 0; page < count; page += 1) {
      for (let index = 0; index < 8; index += 1) {
        if (!deepEqual(pages[page].buttons[index], current.pages[page].buttons[index])) changed += 1;
      }
    }
    const mini = [pages[0]
      ? deckThumbnail(pages[0])
      : el('div', { class: 'timeline-thumb is-empty', text: '—' })];
    rows.push(el('div', { class: 'timeline-row' }, [
      el('div', { class: 'timeline-mini' }, mini),
      el('div', { class: 'timeline-main' }, [
        el('strong', { text: formatDateTime(entry.at) }),
        el('span', { text: `${pages.length} Seiten · ${changed} Unterschied(e) zum aktuellen Deck` })
      ]),
      el('button', {
        class: 'ghost small', text: 'Seite übernehmen',
        onclick: async () => {
          const answer = window.prompt(`Seite aus Sicherung wählen (1–${pages.length}):`, '1');
          const pageIndex = Math.max(1, Math.min(pages.length, Number(answer) || 0)) - 1;
          if (!Number(answer) || !pages[pageIndex]) return;
          const page = clone(pages[pageIndex]);
          page.id = `page_restore_${Date.now().toString(36)}`;
          state.config.deck.pages[state.selectedPage] = page;
          pushHistory('Seite aus Verlauf');
          scheduleSave();
          renderEditor();
          toast('Seite eingefügt', page.name, 'success', 2200);
        }
      }),
      el('button', {
        class: 'ghost small danger-text', text: 'Deck laden',
        onclick: async () => {
          const confirmed = await askConfirm({
            title: 'Sicherung als Deck laden?',
            message: `${pages.length} Seiten ersetzen das aktuelle Deck. Eine neue Sicherung wird vorher angelegt.`,
            confirmLabel: 'Laden'
          });
          if (!confirmed) return;
          await api.backupDeck(state.config.deck);
          state.config.deck = clone(deck);
          state.selectedPage = 0;
          state.selectedButton = 0;
          pushHistory('Deck aus Verlauf');
          scheduleSave();
          renderEditor();
          toast('Deck geladen', formatDateTime(entry.at), 'success', 2400);
        }
      })
    ]));
  }
  box.replaceChildren(...(rows.length ? rows : [el('div', { class: 'empty-state', text: 'Keine lesbaren Sicherungen.' })]));
}

function renderVitaPreview() {
  const box = $('#vita-preview');
  if (!box || !state.config) return;
  const page = state.config.deck.pages[state.selectedPage];
  if (!page) return;
  const cols = Number(page.cols) || 4;
  const rows = Number(page.rows) || 2;
  box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  box.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  const nameNode = $('#vita-preview-name');
  if (nameNode) nameNode.textContent = `${page.name || 'Seite'} · ${cols}×${rows}`;
  box.replaceChildren(...(page.buttons || []).slice(0, cols * rows).map((button, index) => {
    const empty = button.op === 'none' && !button.label;
    const span = Math.max(1, Math.min(cols, Number(button.span) || (button.wide ? 2 : 1)));
    const rowSpan = Math.max(1, Math.min(rows, Number(button.rows) || 1));
    return el('div', {
      class: `vp-tile ${empty ? 'is-empty' : ''} ${index === state.selectedButton ? 'is-active' : ''}`,
      title: `${button.label || 'Leer'} · ${button.op}`,
      style: `--vp-color:${button.color || '#e11b22'};grid-column:span ${span};grid-row:span ${rowSpan}`,
      onclick: () => { state.selectedButton = index; renderEditor(); },
      ondblclick: () => { state.selectedButton = index; testButton(page.buttons[index], page); }
    }, [
      el('strong', { text: button.label || '' }),
      el('span', { text: button.sub || '' })
    ]);
  }));
}

function usageValue(value) {
  if (value == null) return NaN;
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const candidate = value.count ?? value.clicks ?? value.presses ?? value.uses ?? value.value ?? value.total;
    return Number(candidate);
  }
  return Number(value);
}

function bridgeUsageEntries() {
  const raw = state.bridge && (state.bridge.usage || state.bridge.tileUsage || state.bridge.buttonUsage);
  if (!raw) return [];
  const entries = [];
  const add = (key, value, label) => {
    const count = usageValue(value);
    if (!Number.isFinite(count) || count < 0) return;
    const text = String(key == null ? '' : key);
    if (!text) return;
    entries.push({
      key: text,
      count,
      label: String(label || (value && typeof value === 'object' ? (value.label || value.title || value.name) : '') || '')
    });
  };
  const list = Array.isArray(raw)
    ? raw
    : [raw.tiles, raw.buttons, raw.items, raw.entries].find((value) => Array.isArray(value));
  if (list) {
    list.forEach((item, index) => {
      if (item == null) return;
      if (Array.isArray(item)) {
        add(item[0], item[1], '');
        return;
      }
      if (typeof item === 'number' || typeof item === 'string') {
        add(index, item, '');
        return;
      }
      const key = item.id ?? item.buttonId ?? item.key ?? item.target ?? item.label ?? index;
      add(key, item, item.label || item.title || item.name || '');
    });
    return entries;
  }
  const source = (raw.counts && typeof raw.counts === 'object' && !Array.isArray(raw.counts))
    ? raw.counts
    : (raw.byButton && typeof raw.byButton === 'object')
      ? raw.byButton
      : (raw.byTile && typeof raw.byTile === 'object')
        ? raw.byTile
        : (raw.tiles && typeof raw.tiles === 'object' && !Array.isArray(raw.tiles))
          ? raw.tiles
          : (raw.buttons && typeof raw.buttons === 'object' && !Array.isArray(raw.buttons))
            ? raw.buttons
            : (raw.items && typeof raw.items === 'object' && !Array.isArray(raw.items))
              ? raw.items
              : raw;
  const meta = new Set(['total', 'unused', 'count', 'updatedAt', 'updated_at', 'since', 'window', 'top']);
  Object.entries(source).forEach(([key, value]) => {
    if (meta.has(key)) return;
    add(key, value, '');
  });
  return entries;
}

function usageLookup(entries) {
  const lookup = new Map();
  entries.forEach((entry) => {
    if (entry.key) lookup.set(entry.key, (lookup.get(entry.key) || 0) + entry.count);
    if (entry.label && entry.label !== entry.key) {
      lookup.set(entry.label, (lookup.get(entry.label) || 0) + entry.count);
    }
  });
  return lookup;
}

function heatmapCount(button, lookup) {
  if (!button) return 0;
  if (button.id && lookup.has(String(button.id))) return lookup.get(String(button.id));
  if (button.label && lookup.has(String(button.label))) return lookup.get(String(button.label));
  return 0;
}

function renderDeckHeatmap() {
  const box = $('#deck-heatmap');
  const summary = $('#deck-heatmap-summary');
  if (!box || !state.config) return;
  const page = selectedPage();
  if (!page) return;
  const entries = bridgeUsageEntries();
  const lookup = usageLookup(entries);
  const tiles = [];
  const pages = state.config.deck.pages || [];
  pages.forEach((entry, pageIndex) => {
    (Array.isArray(entry.buttons) ? entry.buttons : []).forEach((button, buttonIndex) => {
      tiles.push({
        page: pageIndex,
        index: buttonIndex,
        button,
        count: heatmapCount(button, lookup),
        used: button.op !== 'none' || Boolean(button.label)
      });
    });
  });
  const signature = JSON.stringify([
    page.id,
    page.cols,
    page.rows,
    tiles.map((tile) => `${tile.page}:${tile.index}:${tile.count}:${tile.button.op}:${tile.button.label || ''}`)
  ]);
  if (state.heatmapSignature === signature) return;
  state.heatmapSignature = signature;
  const used = tiles.filter((tile) => tile.count > 0);
  const actionable = tiles.filter((tile) => tile.used);
  const unused = actionable.filter((tile) => tile.count === 0).length;
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);
  const top = used
    .slice()
    .sort((left, right) => right.count - left.count || left.page - right.page || left.index - right.index)
    .slice(0, 5);
  if (summary) {
    summary.textContent = entries.length
      ? `${used.length} von ${actionable.length} Tasten genutzt · ${unused} unbenutzt · ${total} Aufrufe`
      : 'Noch keine Nutzungsdaten von der Vita.';
  }
  const cols = Math.max(1, Math.min(5, Number(page.cols) || 4));
  const max = used.reduce((value, tile) => Math.max(value, tile.count), 0) || 1;
  const grid = el('div', {
    class: 'heatmap-grid',
    style: `grid-template-columns:repeat(${cols}, minmax(0, 1fr))`
  }, (page.buttons || []).map((button, index) => {
    const count = heatmapCount(button, lookup);
    const empty = button.op === 'none' && !button.label;
    const strength = count > 0 ? Math.round((0.16 + (count / max) * 0.62) * 100) : 0;
    return el('button', {
      type: 'button',
      class: `heatmap-cell ${count > 0 ? 'is-used' : 'is-unused'} ${empty ? 'is-empty' : ''}`,
      style: count > 0 ? `background:color-mix(in srgb, var(--accent) ${strength}%, var(--panel-2))` : '',
      title: `${button.label || (empty ? 'Leere Taste' : button.op)} · ${count} Aufruf(e)`,
      onclick: () => { state.selectedButton = index; renderEditor(); }
    }, [
      el('strong', { text: button.label || (empty ? 'Leer' : button.op) }),
      el('span', { text: `${count}×` })
    ]);
  }));
  const topList = top.length
    ? el('div', { class: 'heatmap-top' }, [
      el('span', { class: 'heatmap-top-title', text: 'Top 5' }),
      ...top.map((tile) => el('button', {
        type: 'button',
        class: 'heatmap-top-row',
        onclick: () => {
          state.selectedPage = tile.page;
          state.selectedButton = tile.index;
          renderEditor();
        }
      }, [
        el('span', { class: 'heatmap-top-count', text: `${tile.count}×` }),
        el('strong', { text: tile.button.label || tile.button.op || 'Taste' }),
        el('span', { class: 'heatmap-top-page', text: `S.${tile.page + 1}·T${tile.index + 1}` })
      ]))
    ])
    : el('div', { class: 'empty-state', text: entries.length ? 'Noch keine Taste ausgelöst.' : 'Sobald die Vita Tasten auslöst, erscheint hier die Heatmap.' });
  box.replaceChildren(el('div', { class: 'heatmap-body' }, [grid, topList]));
}

function buttonHealthMap() {
  const raw = state.bridge && state.bridge.buttonHealth;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
}

function focusHealthButton(index) {
  const page = selectedPage();
  if (!page || !Array.isArray(page.buttons) || index < 0 || index >= page.buttons.length) return;
  state.selectedButton = index;
  state.selectedTiles.clear();
  state.selectedTiles.add(index);
  renderEditorGrid();
  renderInspector();
  const tile = $$('#editor-grid .vita-tile')[index];
  if (!tile) return;
  try { tile.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (error) { /* optional */ }
  try { tile.focus({ preventScroll: true }); } catch (error) { /* optional */ }
}

function renderDeckHealth() {
  const summary = $('#deck-health-summary');
  const list = $('#deck-health-list');
  if (!summary || !list || !state.config) return;
  const page = selectedPage();
  if (!page) {
    summary.textContent = 'Keine Seite ausgewählt.';
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Wähle eine Seite, um ihre Tasten-Gesundheit zu sehen.' }));
    return;
  }
  const health = buttonHealthMap();
  const entries = [];
  (Array.isArray(page.buttons) ? page.buttons : []).forEach((button, index) => {
    if (!button || !button.id) return;
    const item = health[button.id];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const ok = Math.max(0, Math.round(Number(item.ok) || 0));
    const fail = Math.max(0, Math.round(Number(item.fail) || 0));
    const lastAt = Math.max(0, Number(item.lastAt) || 0);
    if (!ok && !fail && !lastAt) return;
    entries.push({
      index,
      button,
      ok,
      fail,
      avgMs: Math.max(0, Math.round(Number(item.avgMs) || 0)),
      lastError: String(item.lastError || ''),
      lastAt,
      openapiMissing: item.openapiMissing === true
    });
  });
  entries.sort((left, right) => (
    Number(right.fail > 0) - Number(left.fail > 0) ||
    right.fail - left.fail ||
    right.lastAt - left.lastAt ||
    left.index - right.index
  ));
  const signature = JSON.stringify([
    page.id,
    page.name,
    Array.isArray(page.buttons) ? page.buttons.length : 0,
    entries.map((entry) => [
      entry.index,
      entry.button.label || '',
      entry.ok,
      entry.fail,
      entry.avgMs,
      entry.lastError,
      entry.lastAt,
      entry.openapiMissing
    ])
  ]);
  if (state.healthSignature === signature) return;
  state.healthSignature = signature;
  const failing = entries.filter((entry) => entry.fail > 0).length;
  const missing = entries.filter((entry) => entry.openapiMissing).length;
  summary.textContent = entries.length
    ? `${entries.length} von ${page.buttons.length} Tasten mit Laufzeitdaten · ${failing} mit Fehlern${missing ? ` · ${missing}× OpenAPI fehlt` : ''}`
    : `Keine Laufzeitdaten für „${page.name}“.`;
  if (!entries.length) {
    list.replaceChildren(el('div', { class: 'empty-state' }, [
      el('strong', { text: 'Noch keine Laufzeitdaten für diese Seite.' }),
      el('span', { text: 'Löse eine Taste per Doppelklick oder über die Vita aus. Erfolge und Fehler erscheinen anschließend hier, Fehler zuerst.' })
    ]));
    return;
  }
  list.replaceChildren(...entries.map((entry) => {
    const label = entry.button.label || entry.button.sub || 'Leere Taste';
    return el('button', {
      type: 'button',
      class: `health-row ${entry.fail > 0 ? 'is-fail' : 'is-ok'}`,
      title: entry.lastError ? `Letzter Fehler: ${entry.lastError}` : 'Zur Taste springen',
      onclick: () => focusHealthButton(entry.index)
    }, [
      el('span', { class: 'health-state', text: entry.fail > 0 ? 'FAIL' : 'OK' }),
      el('span', { class: 'health-main' }, [
        el('strong', { text: label }),
        el('span', { text: `S.${state.selectedPage + 1} · T${entry.index + 1} · ${entry.ok} OK · ${entry.fail} Fehler` })
      ]),
      el('span', { class: 'health-ms', text: entry.avgMs ? `Ø ${entry.avgMs} ms` : '—' }),
      el('span', { class: 'health-last', text: entry.lastAt ? ago(entry.lastAt) : '—' }),
      entry.openapiMissing
        ? el('span', { class: 'health-badge', text: 'OpenAPI fehlt', title: 'Ein Tool-Pfad dieser Taste fehlt in der OpenAPI-Spezifikation.' })
        : null,
      entry.lastError ? el('span', { class: 'health-error', text: entry.lastError }) : null
    ]);
  }));
}

function renderEditor() {
  if (!state.config) return;
  applyUiPreferences();
  applyLanguagePlaceholders();
  renderProfiles();
  renderTemplates();
  renderPageTemplates();
  renderSnippets();
  renderVitaPreview();
  applyRendererTheme(state.config.deck.theme, state.config.ui.themePreset);
  const themeSelect = $('#theme-preset');
  if (themeSelect) themeSelect.value = state.config.ui.themePreset || 'destiny';
  if ($('#theme-accent')) $('#theme-accent').value = state.config.deck.theme.accent || '#e11b22';
  if ($('#theme-accent2')) $('#theme-accent2').value = state.config.deck.theme.accent2 || '#c9ced8';
  renderPageTabs();
  renderEditorGrid();
  renderInspector();
  const page = selectedPage();
  $('#page-name').value = page ? page.name : '';
  $('#page-layout').value = page ? `${page.cols || 4}x${page.rows || 2}` : '4x2';
  $('#deck-title').value = state.config.deck.title;
  $('#refresh-seconds').value = state.config.deck.refreshSeconds;
  $('#deck-low-power').checked = state.config.deck.lowPower === true;
  $('#deck-auto-page').checked = state.config.deck.autoPage === true;
  const mark = $('#vita-mark');
  if (mark) mark.textContent = state.config.deck.title;
  updateHistoryButtons();
  renderHistory();
  renderActivityProfiles();
  renderDeckHeatmap();
  renderDeckHealth();
  renderDeckGallery().catch(() => {});
}

function updateInspectorPreview(button) {
  const preview = $('#inspector-preview');
  if (!preview) return;
  preview.replaceChildren(el('div', { class: 'mini-tile', style: `--tile-color:${button.color}` }, [
    el('span', { class: 'mini-tile-icon', html: iconSvg(button.icon) }),
    el('div', { class: 'mini-tile-text' }, [
      el('strong', { text: button.label || 'Leere Taste' }),
      el('span', { text: button.sub || 'Kein Untertitel' })
    ])
  ]));
}

const STAT_OPTIONS = [
  ['summary', 'Zusammenfassung (/summary)'],
  ['status', 'Charaktere (/status)'],
  ['inventory', 'Inventar (/inventory)'],
  ['weekly', 'Weekly & Xûr (/weekly)'],
  ['xur', 'Xûr-Angebote (/xur)'],
  ['priorities', 'Prioritäten (/priorities)'],
  ['loadouts', 'Loadouts (/loadouts)'],
  ['actions', 'Aktionen (/actions)'],
  ['checklist', 'Checkliste (/checklist)'],
  ['materials', 'Materialien (/materials)'],
  ['postmaster', 'Postfach (/postmaster)'],
  ['reset', 'Reset-Zeiten (/reset)'],
  ['activities', 'Aktivitäten (/activities)'],
  ['nightfall', 'Nightfall (/nightfall)'],
  ['season', 'Saison-Ziele (/season)'],
  ['crafting', 'Crafting (/crafting)'],
  ['vendors', 'Händler-Wunschrollen (/vendors?wishlist=1)'],
  ['items', 'Godroll-Items (/items?filter=godroll)'],
  ['version', 'API-Status (/version)'],
  ['commands', 'API-Befehle (/commands)']
];

const WORKFLOW_TEMPLATES = [
  ['', 'Vorlage wählen …'],
  ['weekly', 'Weekly-Reset'],
  ['xur', 'Xûr-Check'],
  ['postmaster', 'Poststelle + Inventar'],
  ['nightfall', 'Nightfall öffnen']
];

function workflowTemplate(name) {
  const templates = {
    weekly: {
      stopOnError: true,
      steps: [
        { action: 'toast', params: { message: 'Weekly-Reset' } },
        { action: 'view', params: { view: 'week' } },
        { action: 'checklist/reset' }
      ]
    },
    xur: {
      stopOnError: true,
      steps: [
        { action: 'toast', params: { message: 'Xûr prüfen' } },
        { action: 'xur/open' },
        { action: 'view', params: { view: 'vendor' } }
      ]
    },
    postmaster: {
      stopOnError: true,
      steps: [
        { action: 'collect-postmaster' },
        { action: 'refresh-inventory' },
        { action: 'toast', params: { message: 'Poststelle und Inventar aktualisiert' } }
      ]
    },
    nightfall: {
      stopOnError: true,
      steps: [
        { action: 'view', params: { view: 'week' } },
        { action: 'toast', params: { message: 'Nightfall im Tool prüfen' } }
      ]
    }
  };
  return templates[name] || null;
}

function parseWorkflowSpec(body) {
  const raw = String(body || '').trim();
  if (!raw) return { steps: [] };
  try {
    const spec = JSON.parse(raw);
    if (!spec || typeof spec !== 'object' || !Array.isArray(spec.steps)) return null;
    return spec;
  } catch (error) {
    return null;
  }
}

function workflowParamsToText(params) {
  if (!params || typeof params !== 'object') return '';
  return Object.entries(params)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');
}

function workflowTextToParams(text) {
  const params = {};
  for (const line of String(text || '').split(/[\n,]+/)) {
    const index = line.indexOf('=');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    const raw = line.slice(index + 1).trim();
    if (!key) continue;
    try { params[key] = JSON.parse(raw); } catch (error) { params[key] = raw; }
  }
  return params;
}

const VIEW_OPTIONS = [
  ['overview', 'Übersicht'],
  ['builds', 'Builds'],
  ['week', 'Woche'],
  ['collection', 'Sammlung'],
  ['vendor', 'Händler']
];

function renderInspector() {
  const container = $('#inspector');
  const page = selectedPage();
  if (!container || !page) return;
  const button = page.buttons[state.selectedButton];
  if (!button) return;

  const makeSelect = (options, value, onChange) => {
    const select = el('select', { onchange: (event) => onChange(event.target.value) });
    for (const [optionValue, label] of options) {
      select.append(el('option', { value: optionValue, selected: optionValue === value }, label));
    }
    return select;
  };

  const set = (patch, rebuild = false) => {
    Object.assign(button, patch);
    state.config.deck.pages[state.selectedPage].buttons[state.selectedButton] = button;
    pushHistory('Taste bearbeiten');
    scheduleSave();
    updateInspectorPreview(button);
    renderEditorGrid();
    if (rebuild) renderInspector();
  };

  const applyBulk = (patch, label) => {
    const page = selectedPage();
    if (!page) return;
    for (const index of selectedIndexes) {
      if (page.buttons[index]) Object.assign(page.buttons[index], patch);
    }
    pushHistory(label || 'Mehrfachbearbeitung');
    scheduleSave();
    renderEditor();
  };

  const head = el('div', { class: 'inspector-head' }, [
    el('h3', { text: `Taste ${state.selectedButton + 1} von 8` }),
    el('button', { class: 'secondary small', text: '▶ Testen', onclick: () => testButton(button, page) })
  ]);

  const preview = el('div', { class: 'inspector-preview', id: 'inspector-preview' });

  const selectedIndexes = [...state.selectedTiles].filter((index) => index >= 0 && index < 8);
  const bulkPanel = selectedIndexes.length > 1 ? el('div', { class: 'inspector-section bulk-panel' }, [
    el('h4', { text: `Mehrfachbearbeitung · ${selectedIndexes.length} Tasten` }),
    el('div', { class: 'field' }, [
      el('label', { text: 'Farbe für Auswahl' }),
      el('div', { class: 'color-row' }, COLORS.map((color) => el('button', {
        type: 'button',
        class: 'color-swatch',
        style: `--swatch:${color}`,
        title: color,
        onclick: () => applyBulk({ color }, 'Auswahl einfärben')
      })))
    ]),
    el('div', { class: 'field-row-2' }, [
      el('div', { class: 'field' }, [
        el('label', { text: 'Badge-Modus' }),
        makeSelect([['auto', 'Automatisch'], ['none', 'Kein Badge'], ['text', 'Fester Text']], button.badgeMode, (value) => applyBulk({ badgeMode: value }, 'Auswahl-Badge'))
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Bestätigung' }),
        makeSelect([['keep', 'Unverändert'], ['on', 'An'], ['off', 'Aus']], 'keep', (value) => {
          if (value === 'keep') return;
          applyBulk({ confirm: value === 'on' }, 'Auswahl-Bestätigung');
        })
      ])
    ]),
    el('button', {
      class: 'ghost small danger-text',
      text: 'Auswahl leeren',
      onclick: () => applyBulk({ label: '', sub: '', op: 'none', target: '', icon: 'bolt', color: '#9a9aa2' }, 'Auswahl leeren')
    })
  ]) : null;

  const labelField = el('div', { class: 'field' }, [
    el('label', { text: 'Bezeichnung' }),
    el('input', {
      type: 'text',
      maxlength: '28',
      value: button.label,
      placeholder: 'z. B. Poststelle',
      onchange: () => pushHistory('Taste bearbeiten'),
      oninput: (event) => {
        button.label = event.target.value;
        scheduleSave();
        updateInspectorPreview(button);
        renderEditorGrid();
      }
    })
  ]);

  const subField = el('div', { class: 'field' }, [
    el('label', { text: 'Untertitel' }),
    el('input', {
      type: 'text',
      maxlength: '44',
      value: button.sub,
      placeholder: 'Kurze Erklärung',
      onchange: () => pushHistory('Taste bearbeiten'),
      oninput: (event) => {
        button.sub = event.target.value;
        scheduleSave();
        updateInspectorPreview(button);
        renderEditorGrid();
      }
    })
  ]);

  const iconPicker = el('div', { class: 'icon-picker' }, ICON_KEYS.map((key) => el('button', {
    type: 'button',
    class: `icon-choice ${button.icon === key ? 'is-active' : ''}`,
    title: key,
    'aria-label': `Symbol ${key}`,
    html: iconSvg(key),
    onclick: () => set({ icon: key }, true)
  })));

  const iconUpload = el('button', {
    type: 'button',
    id: 'icon-upload',
    class: 'ghost small',
    text: 'Eigenes PNG …',
    title: 'Eigenes PNG als Tasten-Icon hochladen (max. 512 KB)',
    onclick: async () => {
      const result = await api.uploadIcon();
      if (!result || result.canceled) return;
      if (!result.ok) {
        toast('Icon', result.error || 'Upload fehlgeschlagen.', 'error');
        return;
      }
      set({ icon: result.icon }, true);
      toast('Icon', 'Eigenes Icon übernommen.', 'success', 2500);
      renderCustomIcons();
    }
  });

  const colorRow = el('div', { class: 'color-row' }, [
    ...COLORS.map((color) => el('button', {
      type: 'button',
      class: `color-swatch ${button.color.toLowerCase() === color ? 'is-active' : ''}`,
      style: `--swatch:${color}`,
      title: color,
      'aria-label': `Farbe ${color}`,
      onclick: () => set({ color }, true)
    })),
    el('input', {
      type: 'color',
      value: button.color,
      title: 'Eigene Farbe',
      oninput: (event) => set({ color: event.target.value }, false)
    })
  ]);

  const opOptions = [
    ['stat', 'Anzeige (Live-Daten)'],
    ['live', 'Live-Kachel (Xûr/Reset/…)'],
    ['notes-view', 'Notizen anzeigen'],
    ['reminders-view', 'Erinnerungen anzeigen'],
    ['queue-view', 'Queue & API anzeigen'],
    ['digest-view', 'Digest-Vorschau anzeigen'],
    ['search', 'Tool-Suche (Suchbegriff als Ziel)'],
    ['palette', 'Befehlspalette öffnen'],
    ['item', 'Item-Details (Perks/Werte/Wishlist)'],
    ['view', 'Tool-Ansicht öffnen'],
    ['view-next', 'Nächste Tool-Ansicht'],
    ['view-prev', 'Vorherige Tool-Ansicht'],
    ['loadout', 'Loadout anwenden'],
    ['loadout-missing', 'Loadout ergänzen'],
    ['loadout-detail', 'Loadout-Details anzeigen'],
    ['loadout-next', 'Nächstes Loadout'],
    ['loadout-prev', 'Vorheriges Loadout'],
    ['focus', 'Overlay fokussieren'],
    ['toast', 'Meldung im Tool anzeigen'],
    ['vendor', 'Händler öffnen'],
    ['collection', 'Sammlung öffnen'],
    ['week', 'Wochenplan öffnen'],
    ['vendors', 'Händler mit Wunschrollen'],
    ['picker', 'Rüstungs-Picker öffnen'],
    ['character', 'Charakter wechseln'],
    ['postmaster-counter', 'Postfach-Zähler schalten'],
    ['xur-remind', 'Xûr-Erinnerung schalten'],
    ['batch', 'Batch (mehrere Aktionen)'],
    ['workflow', 'Workflow mit Bedingungen'],
    ['webhook-test', 'Webhook testen'],
    ['job-cancel', 'Hintergrund-Job abbrechen'],
    ['checklist-toggle', 'Checklisten-Punkt umschalten'],
    ['checklist-add', 'Checklisten-Punkt hinzufügen'],
    ['checklist-reset', 'Checkliste zurücksetzen'],
    ['collect-postmaster', 'Poststelle leeren'],
    ['digest', 'Weekly-Digest senden'],
    ['overlay', 'Overlay steuern'],
    ['click-through', 'Maus-Durchlassen'],
    ['inventory', 'Inventar öffnen'],
    ['postmaster', 'Postfach öffnen'],
    ['dashboard', 'Dashboard öffnen'],
    ['settings', 'Einstellungen öffnen'],
    ['notes', 'Notizen öffnen'],
    ['checklist', 'Checkliste öffnen'],
    ['xur-window', 'Xûr-Fenster öffnen'],
    ['refresh-inventory', 'Inventar neu laden'],
    ['refresh-wishlist', 'Wunschliste neu laden'],
    ['refresh', 'Caches leeren'],
    ['game-launch', 'Destiny 2 starten'],
    ['macro', 'Makro (mehrere API-Pfade)'],
    ['page', 'Seite wechseln'],
    ['custom', 'Eigene API-Anfrage'],
    ['plugin', 'Plugin-Aktion'],
    ['none', 'Leer / keine Aktion']
  ];
  const opSelect = makeSelect(opOptions, button.op, (value) => {
    const pluginActions = [];
    for (const plugin of (state.plugins && state.plugins.plugins) || []) {
      for (const action of plugin.actions) pluginActions.push([action.key, `${plugin.name}: ${action.title}`]);
    }
    const defaults = {
      stat: 'summary',
      live: 'postmaster',
      view: 'overview',
      page: String((state.selectedPage + 1) % state.config.deck.pages.length),
      loadout: state.loadouts[0] ? String(state.loadouts[0].id) : '',
      'loadout-missing': state.loadouts[0] ? String(state.loadouts[0].id) : '',
      'loadout-detail': state.loadouts[0] ? String(state.loadouts[0].id) : '',
      plugin: pluginActions[0] ? pluginActions[0][0] : '',
      toast: '',
      vendor: '',
      collection: 'overview',
      week: 'all',
      vendors: 'wishlist',
      picker: '0',
      'postmaster-counter': 'on',
      'xur-remind': 'on',
      batch: '',
      workflow: '',
      'job-cancel': '',
      'checklist-toggle': '',
      'checklist-add': '',
      overlay: 'toggle',
      settings: 'overlay',
      mini: 'toggle',
      macro: '',
      custom: '/summary'
    };
    const patch = { op: value, target: defaults[value] || '' };
    if (value !== 'workflow' && value !== 'custom') patch.body = '';
    if (value === 'workflow' && !parseWorkflowSpec(button.body)) {
      patch.body = JSON.stringify({ steps: [] }, null, 2);
    }
    if (value === 'checklist-toggle') patch.paramType = 'text';
    if (value === 'loadout' || value === 'loadout-missing' || value === 'loadout-detail') patch.paramType = 'id';
    set(patch, true);
  });
  opSelect.id = 'inspector-op';

  const spanSelect = makeSelect([
    ['1', '1 Spalte'],
    ['2', '2 Spalten'],
    ['3', '3 Spalten'],
    ['4', 'Volle Breite']
  ], String(button.span || (button.wide ? 2 : 1)), (value) => set({ span: Number(value), wide: Number(value) > 1 }, true));
  spanSelect.id = 'inspector-span';
  const rowSelect = makeSelect([
    ['1', '1 Zeile'],
    ['2', '2 Zeilen']
  ], String(button.rows || 1), (value) => set({ rows: Number(value) }, true));
  rowSelect.id = 'inspector-rows';
  const widthField = el('div', { class: 'field' }, [
    el('label', { text: 'Größe' }),
    spanSelect,
    rowSelect,
    (button.span || 1) > 1 || (button.rows || 1) > 1
      ? el('p', { class: 'field-note', text: 'Große Kacheln belegen mehrere Rasterzellen. Leere Tasten schaffen Platz.' })
      : null
  ]);

  const opField = el('div', { class: 'field' }, [
    el('label', { text: 'Aktion' }),
    opSelect
  ]);

  const LOADOUT_OPS = ['loadout', 'loadout-missing', 'loadout-detail'];
  const ACTION_ONLY_OPS = [
    'collect-postmaster', 'digest', 'click-through', 'inventory', 'postmaster', 'dashboard',
    'notes', 'checklist', 'checklist-reset', 'xur-window', 'refresh-inventory',
    'refresh-wishlist', 'refresh', 'game-launch', 'focus', 'view-next', 'view-prev',
    'loadout-next', 'loadout-prev', 'webhook-test'
  ];

  let targetField = null;
  if (button.op === 'stat') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Anzeige' }),
      makeSelect(STAT_OPTIONS, button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'live') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Live-Kachel' }),
      makeSelect([
        ['postmaster', 'Postfach'],
        ['xur', 'Xûr-Status'],
        ['reset', 'Reset-Countdown'],
        ['nightfall', 'Nightfall-Aktivität'],
        ['vault', 'Tresor']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'view') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Tool-Ansicht' }),
      makeSelect(VIEW_OPTIONS, button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'search') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Suchbegriff' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '60',
        placeholder: 'z. B. Gjallarhorn',
        oninput: (event) => set({ target: event.target.value })
      })
    ]);
  } else if (button.op === 'toast') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Meldung' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '200',
        placeholder: 'z. B. Weekly-Reset erledigt',
        oninput: (event) => set({ target: event.target.value })
      })
    ]);
  } else if (button.op === 'plugin') {
    const options = [];
    for (const plugin of (state.plugins && state.plugins.plugins) || []) {
      for (const action of plugin.actions) options.push([action.key, `${plugin.name}: ${action.title}`]);
    }
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Plugin-Aktion' }),
      options.length
        ? makeSelect(options, button.target, (value) => set({ target: value }, true))
        : el('input', {
            type: 'text',
            value: button.target,
            maxlength: '96',
            placeholder: 'plugin-id/aktion',
            oninput: (event) => set({ target: event.target.value })
          }),
      el('p', { class: 'target-hint', text: options.length ? 'Aktionen aus dem lokalen Plugin-Ordner.' : 'Noch kein Plugin geladen – unter Verbindung neu laden.' })
    ]);
  } else if (button.op === 'vendor') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Händler-Hash' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '160',
        placeholder: 'z. B. 2190858386 oder 2190858386|123456',
        oninput: (event) => set({ target: event.target.value })
      }),
      el('p', { class: 'target-hint', text: 'Optional Item-Hash mit | anhängen, um direkt ein Angebot zu öffnen.' })
    ]);
  } else if (button.op === 'collection') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Sammlungs-Tab' }),
      makeSelect([
        ['overview', 'Übersicht'],
        ['crafting', 'Crafting'],
        ['cleanup', 'Aufräumen'],
        ['sources', 'Quellen']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'week') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Wochenplan-Filter' }),
      makeSelect([
        ['all', 'Alle'],
        ['must', 'Pflicht'],
        ['rec', 'Empfohlen'],
        ['opt', 'Optional'],
        ['own', 'Eigene']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'vendors') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Händler-Filter' }),
      makeSelect([
        ['all', 'Alle Angebote'],
        ['wishlist', 'Nur Wunschrollen']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'picker') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Klasse' }),
      makeSelect([
        ['0', 'Titan'],
        ['1', 'Jäger'],
        ['2', 'Warlock']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'character') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Charakter wechseln' }),
      makeSelect([
        ['-1', 'Alle / Filter aus'],
        ['0', 'Titan'],
        ['1', 'Jäger'],
        ['2', 'Warlock']
      ], button.target || '-1', (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'postmaster-counter') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Postfach-Zähler' }),
      makeSelect([['on', 'Einschalten'], ['off', 'Ausschalten']], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'xur-remind') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Xûr-Erinnerung' }),
      makeSelect([['on', 'Einschalten'], ['off', 'Ausschalten']], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'batch') {
    const templates = [
      ['', 'Vorlage wählen …'],
      ['view:view=week,focus', 'Woche öffnen + Fokus'],
      ['overlay/show,vendors:wishlist=1', 'Overlay + Händler'],
      ['collect-postmaster,refresh-inventory,toast:message=Fertig', 'Poststelle + Inventar'],
      ['view:view=collection,collection:tab=crafting', 'Sammlung + Crafting']
    ];
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Batch-Aktionen' }),
      makeSelect(templates, '', (value) => {
        const template = templates.find((entry) => entry[0] === value);
        if (template && template[0]) set({ target: template[0] }, true);
      }),
      el('textarea', {
        rows: '4',
        maxlength: '500',
        value: button.target,
        placeholder: 'overlay/show\nvendors:wishlist=1',
        style: 'margin-top:6px',
        oninput: (event) => set({ target: event.target.value })
      }, button.target || ''),
      el('p', { class: 'target-hint', text: 'Eine Aktion pro Zeile oder kommagetrennt, optional mit :param=wert. Maximal 30 Schritte.' })
    ]);
  } else if (button.op === 'workflow') {
    const spec = parseWorkflowSpec(button.body);
    if (!spec) {
      targetField = el('div', { class: 'field' }, [
        el('label', { text: 'Workflow-JSON (ungültig)' }),
        el('textarea', {
          rows: '6',
          maxlength: '8000',
          value: button.body || '',
          oninput: (event) => set({ body: event.target.value })
        }, button.body || ''),
        el('p', { class: 'target-hint', text: 'Bitte gültiges JSON mit steps[] eintragen oder eine Vorlage wählen.' })
      ]);
    } else {
      const writeSpec = (rebuild = false) => set({ body: JSON.stringify(spec, null, 2) }, rebuild);
      const stepsBox = el('div', { class: 'workflow-steps' });
      if (!spec.steps.length) {
        stepsBox.append(el('div', { class: 'empty-state', text: 'Noch keine Schritte. Vorlage wählen oder Schritt hinzufügen.' }));
      }
      spec.steps.forEach((step, index) => {
        const updateStep = () => writeSpec(false);
        stepsBox.append(el('div', { class: 'workflow-step' }, [
          el('div', { class: 'workflow-step-head' }, [
            el('strong', { text: `Schritt ${index + 1}` }),
            el('div', { class: 'workflow-step-actions' }, [
              el('button', {
                type: 'button', class: 'ghost small', text: '↑', title: 'Nach oben',
                onclick: () => {
                  if (index <= 0) return;
                  const [moved] = spec.steps.splice(index, 1);
                  spec.steps.splice(index - 1, 0, moved);
                  writeSpec(true);
                }
              }),
              el('button', {
                type: 'button', class: 'ghost small', text: '↓', title: 'Nach unten',
                onclick: () => {
                  if (index >= spec.steps.length - 1) return;
                  const [moved] = spec.steps.splice(index, 1);
                  spec.steps.splice(index + 1, 0, moved);
                  writeSpec(true);
                }
              }),
              el('button', {
                type: 'button', class: 'ghost small danger', text: '×', title: 'Entfernen',
                onclick: () => { spec.steps.splice(index, 1); writeSpec(true); }
              })
            ])
          ]),
          el('div', { class: 'field-row-2' }, [
            el('div', { class: 'field' }, [
              el('label', { text: 'Aktion' }),
              el('input', {
                type: 'text', value: step.action || '', maxlength: '80', placeholder: 'view',
                oninput: (event) => { step.action = event.target.value.trim(); updateStep(); }
              })
            ]),
            el('div', { class: 'field' }, [
              el('label', { text: 'Bedingung (if)' }),
              el('input', {
                type: 'text', value: step.if || '', maxlength: '120', placeholder: 'checklist.mustOpen',
                oninput: (event) => { step.if = event.target.value.trim(); updateStep(); }
              })
            ])
          ]),
          (() => {
            if (!step.params || typeof step.params !== 'object' || Array.isArray(step.params)) step.params = {};
            const paramsBox = el('div', { class: 'workflow-params' });
            const parseValue = (text) => {
              const raw = String(text || '').trim();
              try { return JSON.parse(raw); } catch (error) { return raw; }
            };
            const renderParams = () => {
              const entries = Object.entries(step.params);
              const rows = entries.map(([key, value], paramIndex) => {
                const keyInput = el('input', {
                  type: 'text', value: key, maxlength: '40', placeholder: 'name', class: 'workflow-param-key',
                  onchange: (event) => {
                    const nextKey = event.target.value.trim();
                    if (!nextKey || (nextKey !== key && Object.prototype.hasOwnProperty.call(step.params, nextKey))) {
                      event.target.value = key;
                      return;
                    }
                    const rebuilt = {};
                    Object.entries(step.params).forEach(([entryKey, entryValue]) => {
                      rebuilt[entryKey === key ? nextKey : entryKey] = entryValue;
                    });
                    step.params = rebuilt;
                    updateStep();
                    renderParams();
                  }
                });
                const valueInput = el('input', {
                  type: 'text', value: typeof value === 'string' ? value : JSON.stringify(value), maxlength: '400', placeholder: 'wert',
                  oninput: (event) => { step.params[key] = parseValue(event.target.value); updateStep(); }
                });
                return el('div', { class: 'workflow-param-row' }, [
                  keyInput,
                  valueInput,
                  el('button', {
                    type: 'button', class: 'ghost small danger', text: '×', title: 'Parameter entfernen',
                    onclick: () => { delete step.params[key]; updateStep(); renderParams(); }
                  })
                ]);
              });
              rows.push(el('button', {
                type: 'button', class: 'ghost small', text: '+ Parameter',
                onclick: () => {
                  let name = 'param';
                  let suffix = 2;
                  while (Object.prototype.hasOwnProperty.call(step.params, name)) name = `param${suffix++}`;
                  step.params[name] = '';
                  updateStep();
                  renderParams();
                }
              }));
              paramsBox.replaceChildren(...rows);
            };
            renderParams();
            return el('div', { class: 'field' }, [
              el('label', { text: 'Parameter' }),
              paramsBox
            ]);
          })()
        ]));
      });
      const templateSelect = makeSelect(WORKFLOW_TEMPLATES, '', (value) => {
        const template = workflowTemplate(value);
        if (!template) return;
        spec.steps = template.steps;
        if (template.stopOnError != null) spec.stopOnError = template.stopOnError;
        writeSpec(true);
      });
      const testResult = el('pre', { class: 'api-result', hidden: true });
      targetField = el('div', { class: 'field' }, [
        el('label', { text: 'Workflow' }),
        templateSelect,
        stepsBox,
        el('div', { class: 'button-row' }, [
          el('button', {
            type: 'button', class: 'secondary small', text: 'Schritt hinzufügen',
            onclick: () => {
              spec.steps.push({ action: 'toast', params: { message: 'Hallo' } });
              writeSpec(true);
            }
          }),
          el('button', {
            type: 'button', class: 'ghost small', text: 'Schritte leeren',
            onclick: () => { spec.steps = []; writeSpec(true); }
          }),
          el('button', {
            type: 'button', class: 'ghost small', text: 'Trockenlauf testen',
            onclick: async () => {
              const result = await api.testAction({
                id: 'workflow_test',
                label: 'Workflow-Test',
                op: 'workflow',
                body: JSON.stringify(spec),
                dryRun: true
              });
              testResult.hidden = false;
              testResult.textContent = result.ok
                ? JSON.stringify(result.data || { ok: true, message: result.message }, null, 2)
                : `Fehler: ${result.error || result.message || 'unbekannt'}`;
            }
          })
        ]),
        testResult,
        el('p', { class: 'target-hint', text: 'POST /action/workflow. Bedingungen: if, equals, contains, not, gte, lte, exists. Variablen: {{postmaster}}, {{vault}}, {{godrolls}}, {{checklistOpen}}, {{xurActive}}, {{player}}, {{date}}, {{time}}.' })
      ]);
    }
  } else if (button.op === 'job-cancel') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Job-ID' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '80',
        placeholder: 'job-…',
        oninput: (event) => set({ target: event.target.value })
      })
    ]);
  } else if (LOADOUT_OPS.includes(button.op)) {
    const options = state.loadouts.length
      ? state.loadouts.map((loadout) => [String(loadout.id), `${loadout.name} · ${CLASS_NAMES[loadout.classType] || '—'}`])
      : [[button.target || '', button.target ? `ID ${button.target}` : 'Noch keine Loadouts geladen']];
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Loadout' }),
      makeSelect(options, String(button.target || ''), (value) => set({ target: value })),
      el('div', { class: 'field-note' }, [
        button.op === 'loadout-detail'
          ? 'Öffnet auf der Vita eine Detailansicht mit Items, Mods und Artifact-Perks. '
          : 'Loadouts werden aus dem Destiny 2 Tool geladen. ',
        el('button', {
          type: 'button',
          class: 'link-btn',
          text: 'Jetzt laden',
          onclick: () => loadLoadouts()
        })
      ])
    ]);
  } else if (button.op === 'checklist-toggle') {
    const mode = button.paramType === 'id' ? 'id' : 'text';
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Punkt-Referenz' }),
      makeSelect([['text', 'Nach Text suchen'], ['id', 'Nach ID']], mode, (value) => set({ paramType: value }, true)),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '120',
        placeholder: mode === 'id' ? 'Punkt-ID' : 'z. B. Wochenchallenges',
        style: 'margin-top:6px',
        oninput: (event) => set({ target: event.target.value })
      })
    ]);
  } else if (button.op === 'checklist-add') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Neuer Punkt' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '120',
        placeholder: 'z. B. Raid abschließen',
        oninput: (event) => set({ target: event.target.value })
      })
    ]);
  } else if (button.op === 'settings') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Einstellungs-Tab' }),
      makeSelect([
        ['overlay', 'Overlay'],
        ['overlaybar', 'Overlay-Leiste'],
        ['controller', 'Controller'],
        ['web', 'Web'],
        ['custom', 'Eigene'],
        ['display', 'Anzeige'],
        ['behavior', 'Verhalten'],
        ['security', 'Sicherheit'],
        ['bungie', 'Bungie'],
        ['diag', 'Diagnose'],
        ['about', 'Über']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'overlay') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Overlay-Aktion' }),
      makeSelect([
        ['toggle', 'Ein-/ausblenden'],
        ['show', 'Anzeigen'],
        ['hide', 'Ausblenden'],
        ['enter', 'Overlay-Modus betreten'],
        ['leave', 'Overlay-Modus verlassen']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'mini') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Minimodus' }),
      makeSelect([
        ['toggle', 'Umschalten'],
        ['on', 'Einschalten'],
        ['off', 'Ausschalten']
      ], button.target, (value) => set({ target: value }, true))
    ]);
  } else if (button.op === 'macro') {
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Makro-Pfade' }),
      el('input', {
        type: 'text',
        value: button.target,
        maxlength: '500',
        placeholder: '/action/refresh-inventory; /action/inventory',
        oninput: (event) => set({ target: event.target.value })
      }),
      el('p', { class: 'target-hint', text: 'Bis zu 8 Schritte, getrennt durch Semikolon oder Zeilenumbruch. Optional mit „POST “ beginnen.' })
    ]);
  } else if (button.op === 'page') {
    const options = state.config.deck.pages.map((item, index) => [String(index), `Seite ${index + 1} · ${item.name}`]);
    targetField = el('div', { class: 'field' }, [
      el('label', { text: 'Zielseite' }),
      makeSelect(options, String(button.target || '0'), (value) => set({ target: value }))
    ]);
  } else if (button.op === 'custom') {
    targetField = el('div', {}, [
      el('div', { class: 'field-row-2' }, [
        el('div', { class: 'field' }, [
          el('label', { text: 'Methode' }),
          makeSelect([
            ['GET', 'GET'],
            ['POST', 'POST'],
            ['PATCH', 'PATCH'],
            ['DELETE', 'DELETE']
          ], button.method || 'GET', (value) => set({ method: value }))
        ]),
        el('div', { class: 'field' }, [
          el('label', { text: 'Pfad' }),
          el('input', {
            type: 'text',
            value: button.target,
            placeholder: '/summary',
            oninput: (event) => set({ target: event.target.value })
          })
        ])
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'JSON-Body (optional)' }),
        el('textarea', {
          rows: '4',
          maxlength: '8000',
          placeholder: '{"text":"Neuer Punkt","done":true}',
          oninput: (event) => set({ body: event.target.value })
        }, button.body || '')
      ]),
      el('p', { class: 'target-hint', text: 'Pfad relativ zur Destiny-2-Tool-API, z. B. /summary, /items?limit=20 oder /checklist/c1. Body wird als JSON gesendet.' })
    ]);
  } else if (ACTION_ONLY_OPS.includes(button.op)) {
    targetField = el('p', { class: 'target-hint', text: 'Diese Aktion wird direkt an die lokale Stream-Deck-API des Destiny 2 Tools gesendet.' });
  } else {
    targetField = el('p', { class: 'target-hint', text: 'Diese Taste führt keine Serveraktion aus. Ideal als Platzhalter oder für Seitenwechsel.' });
  }

  const DRY_RUN_OPS = ['loadout', 'loadout-missing', 'batch', 'workflow', 'digest', 'collect-postmaster'];
  const dryRunField = DRY_RUN_OPS.includes(button.op)
    ? el('label', { class: 'switch' }, [
      el('input', {
        type: 'checkbox',
        checked: button.dryRun === true,
        onchange: (event) => set({ dryRun: event.target.checked })
      }),
      el('span'),
      'Trockenlauf (dryRun)'
    ])
    : null;

  const badgeModeSelect = makeSelect([
    ['auto', 'Automatisch aus Live-Daten'],
    ['none', 'Kein Badge'],
    ['text', 'Fester Text']
  ], button.badgeMode, (value) => set({ badgeMode: value }, true));

  const badgeField = el('div', { class: 'field' }, [
    el('label', { text: 'Badge' }),
    badgeModeSelect,
    button.badgeMode === 'text'
      ? el('input', {
        type: 'text',
        maxlength: '10',
        value: button.badgeText,
        placeholder: 'z. B. NEU',
        style: 'margin-top:6px',
        oninput: (event) => set({ badgeText: event.target.value })
      })
      : null,
    button.badgeMode === 'auto'
      ? el('select', {
        style: 'margin-top:6px',
        onchange: (event) => set({ badgeKey: event.target.value })
      }, [
        ['auto', 'Quelle: automatisch'],
        ['postmaster', 'Poststelle'],
        ['vault', 'Tresor'],
        ['godrolls', 'Godrolls'],
        ['checklist', 'Checkliste'],
        ['xur', 'Xûr'],
        ['tasks', 'Aufgaben'],
        ['loadouts', 'Loadouts'],
        ['light', 'Lichtstand'],
        ['reset', 'Weekly-Reset'],
        ['materials', 'Materialien'],
        ['commands', 'API-Befehle'],
        ['version', 'API-Version']
      ].map(([value, label]) => el('option', { value, selected: (button.badgeKey || 'auto') === value }, label)))
      : null
  ]);

  const confirmField = el('label', { class: 'checkbox-row' }, [
    el('input', {
      type: 'checkbox',
      checked: button.confirm === true,
      onchange: (event) => set({ confirm: event.target.checked })
    }),
    ' Vor dem Auslösen auf der Vita bestätigen lassen'
  ]);

  const cooldownField = el('div', { class: 'field' }, [
    el('label', { text: 'Sperrzeit (Sekunden)' }),
    el('input', {
      type: 'number',
      min: '0',
      max: '60',
      step: '1',
      value: String(Number(button.cooldown) || 0),
      title: 'Verhindert Doppeldrücke; 0 = keine Sperre',
      onchange: (event) => set({ cooldown: Math.max(0, Math.min(60, Math.round(Number(event.target.value) || 0))) }, true)
    })
  ]);

  const favoriteField = el('label', { class: 'favorite-toggle' }, [
    el('input', {
      type: 'checkbox',
      checked: button.favorite === true,
      onchange: (event) => set({ favorite: event.target.checked })
    }),
    ' ★ Als Favorit markieren (für die Favoriten-Seite)'
  ]);

  const preflight = el('button', {
    type: 'button',
    class: 'ghost small',
    text: 'Loadout prüfen',
    onclick: async () => {
      if (!['loadout', 'loadout-detail'].includes(button.op) || !button.target) {
        toast('Loadout prüfen', 'Zuerst eine Loadout-Aktion mit Ziel wählen.', 'info', 2200);
        return;
      }
      const result = await api.preflightLoadout(button.target);
      if (!result.ok) {
        toast('Prüfung fehlgeschlagen', result.error || 'Tool nicht erreichbar.', 'error');
      } else if (result.missing && result.missing.length) {
        toast('Loadout unvollständig', `${result.missing.length} fehlen: ${result.missing.slice(0, 3).join(', ')}`, 'warn', 6000);
      } else {
        toast('Loadout bereit', `${result.used || 0}/${result.total || 0} Teile vorhanden`, 'success');
      }
    }
  });

  const duplicate = el('button', {
    type: 'button',
    class: 'secondary small',
    text: 'Duplizieren',
    onclick: () => {
      const buttons = page.buttons;
      let targetIndex = buttons.findIndex((item) => item.op === 'none' && !item.label);
      if (targetIndex < 0) targetIndex = (state.selectedButton + 1) % 8;
      const copy = clone(button);
      copy.id = `${button.id.slice(0, 34)}_${Date.now().toString(36).slice(-4)}`;
      copy.label = `${button.label || 'Taste'} (Kopie)`.slice(0, 28);
      buttons[targetIndex] = copy;
      state.selectedButton = targetIndex;
      pushHistory('Taste duplizieren');
      scheduleSave();
      renderEditor();
    }
  });

  const clear = el('button', {
    type: 'button',
    class: 'ghost small danger-text',
    text: 'Leeren',
    onclick: () => {
      Object.assign(button, {
        label: '',
        sub: '',
        icon: 'bolt',
        color: '#9a9aa2',
        op: 'none',
        target: '',
        confirm: false,
        badgeMode: 'auto',
        badgeKey: 'auto',
        badgeText: ''
      });
      pushHistory('Taste leeren');
      scheduleSave();
      renderEditor();
    }
  });

  container.replaceChildren(...[
    head,
    bulkPanel,
    preview,
    labelField,
    subField,
    el('div', { class: 'field' }, [el('label', { text: 'Symbol' }), iconPicker, iconUpload]),
    el('div', { class: 'field' }, [el('label', { text: 'Farbe' }), colorRow]),
    widthField,
    opField,
    targetField,
    dryRunField,
    badgeField,
    confirmField,
    cooldownField,
    favoriteField,
    el('div', { class: 'inspector-actions' }, [duplicate, preflight, clear]),
    el('div', { class: 'inspector-section' }, [
      el('h4', { text: 'Live-Vorschau' }),
      el('p', { class: 'field-note', text: 'Badges und Fußzeile werden von der Brücke aus den Live-Daten berechnet. Auf der Vita erscheinen sie automatisch.' })
    ])
  ].filter(Boolean));
  updateInspectorPreview(button);
}

async function testButton(button, page) {
  if (!button) return;
  if (button.op === 'page') {
    const target = Number(button.target) || 0;
    state.selectedPage = Math.max(0, Math.min(state.config.deck.pages.length - 1, target));
    state.selectedButton = 0;
    renderEditor();
    toast('Seite gewechselt', state.config.deck.pages[state.selectedPage].name, 'success', 1800);
    return;
  }
  if (button.op === 'none' && !button.label) {
    toast('Leere Taste', 'Weise der Taste zuerst eine Aktion zu.', 'info', 2200);
    return;
  }
  if (button.confirm) {
    const confirmed = await askConfirm({
      title: button.label || 'Aktion ausführen?',
      message: button.sub || 'Diese Aktion wird jetzt im Destiny 2 Tool ausgeführt.',
      confirmLabel: 'Ausführen',
      eyebrow: 'BESTÄTIGUNG'
    });
    if (!confirmed) return;
  }
  if (button.op === 'stat') {
    toast(button.label || 'Anzeige', 'Auf der Vita öffnet diese Taste die Detailansicht.', 'info');
    return;
  }
  toast('Wird ausgeführt …', button.label || button.op, 'info', 1800);
  const result = await api.testAction(clone(button));
  if (result && result.ok) {
    toast('Aktion ausgeführt', result.message || button.label, 'success');
  } else {
    const reason = (result && (result.error || result.message)) || 'Unbekannter Fehler.';
    const hint = result && result.hint ? ` · ${result.hint}` : '';
    toast('Aktion fehlgeschlagen', `${reason}${hint}`, 'error', 8000);
  }
  state.logs = await api.getLogs();
  renderActivity();
  setTimeout(() => refreshStatus(true), 1200);
}

async function loadLoadouts(silent = false) {
  const result = await api.loadouts();
  if (result.ok && result.loadouts) {
    state.loadouts = result.loadouts;
    if (!silent) {
      if (state.loadouts.length) {
        toast(result.cached ? 'Loadouts aus Cache' : 'Loadouts geladen',
          result.cached
            ? `${state.loadouts.length} Einträge aus dem letzten Stand (Tool offline).`
            : `${state.loadouts.length} Einträge aus dem Destiny 2 Tool.`,
          result.cached ? 'warn' : 'success');
      } else {
        toast('Keine Loadouts', result.error || 'Im Tool sind keine Loadouts gespeichert.', 'warn');
      }
    }
  } else if (!silent) {
    toast('Loadouts nicht verfügbar', result.error || 'Destiny 2 Tool nicht erreichbar.', 'error', 6000);
  }
  renderInspector();
  renderLoadoutBrowser();
}

function renderLoadoutBrowser() {
  const container = $('#loadout-browser');
  if (!container) return;
  const query = String(($('#loadout-search') && $('#loadout-search').value) || '').toLowerCase();
  const classFilter = String(($('#loadout-class') && $('#loadout-class').value) || '');
  const loadouts = (state.loadouts || []).filter((loadout) => {
    if (classFilter && String(loadout.classType) !== classFilter) return false;
    return !query || String(loadout.name || '').toLowerCase().includes(query);
  });
  if (!loadouts.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: state.loadouts.length ? 'Keine Treffer.' : 'Noch keine Loadouts geladen.' }));
    return;
  }
  container.replaceChildren(...loadouts.map((loadout) => el('div', { class: 'loadout-row' }, [
    el('div', { class: 'loadout-main' }, [
      el('strong', { text: loadout.name || 'Loadout' }),
      el('span', { text: `${CLASS_NAMES[loadout.classType] || '—'} · ${Number(loadout.items) || 0} Teile` })
    ]),
    el('button', {
      class: 'secondary small',
      text: 'Anwenden',
      onclick: async () => {
        let details = '';
        const preview = await api.requestD2({ path: `/loadout?id=${encodeURIComponent(loadout.id)}`, method: 'GET' });
        if (preview.ok && preview.data && preview.data.loadout && Array.isArray(preview.data.loadout.items)) {
          const items = preview.data.loadout.items;
          const missing = items.filter((item) => item && (item.owned === false || item.missing === true || item.available === false)).length;
          details = missing
            ? `\n\n${missing} von ${items.length} Teilen fehlen und werden nicht angewendet.`
            : `\n\nAlle ${items.length} Teile sind vorhanden.`;
        }
        const confirmed = await askConfirm({
          title: `Loadout „${loadout.name}“ anwenden?`,
          message: `Die Aktion wird jetzt im Destiny 2 Tool ausgeführt.${details}`,
          confirmLabel: 'Anwenden'
        });
        if (!confirmed) return;
        const result = await api.testAction({ id: `browser_${loadout.id}`, label: loadout.name, op: 'loadout', target: loadout.id, method: 'GET' });
        toast('Loadout', result.ok ? (result.message || 'Angewendet.') : (result.error || result.message || 'Fehlgeschlagen.'), result.ok ? 'success' : 'error', 5000);
        await refreshStatus(true);
      }
    })
  ])));
}

/* ---------- Connection ---------- */

function applyToolIcon(row) {
  if (!row || !row.hash) {
    toast('Icon', 'Für diesen Eintrag gibt es keinen Item-Hash.', 'warn');
    return;
  }
  const page = state.config.deck.pages[state.selectedPage];
  const button = page && page.buttons[state.selectedButton];
  if (!button) {
    toast('Icon', 'Bitte zuerst eine Taste auswählen.', 'warn');
    return;
  }
  button.icon = `item:${row.hash}`;
  pushHistory('Item-Icon setzen');
  scheduleSave();
  renderEditor();
  toast('Icon', `Item-Icon für „${button.label || 'Taste'}“ gesetzt.`, 'success', 3000);
}

function applyToolDetail(row) {
  if (!row || !row.hash) {
    toast('Item-Details', 'Für diesen Eintrag gibt es keinen Item-Hash.', 'warn');
    return;
  }
  const page = state.config.deck.pages[state.selectedPage];
  const button = page && page.buttons[state.selectedButton];
  if (!button) {
    toast('Item-Details', 'Bitte zuerst eine Taste auswählen.', 'warn');
    return;
  }
  button.label = String(row.title || 'Item').slice(0, 40);
  const firstPart = String(row.sub || '').split('·')[0].trim();
  button.sub = (firstPart || 'Perks · Werte · Wishlist').slice(0, 40);
  button.op = 'item';
  button.target = String(row.hash);
  button.icon = `item:${row.hash}`;
  button.confirm = false;
  pushHistory('Item-Details setzen');
  scheduleSave();
  renderEditor();
  toast('Item-Details', `„${button.label}“ öffnet Perks, Werte und Wishlist.`, 'success', 3500);
}

async function loadToolData(kind) {
  const container = $('#tool-data-list');
  if (!container) return;
  state.lastToolKind = kind;
  const paths = {
    vendors: '/vendors?wishlist=1&limit=30',
    items: '/items?filter=godroll&limit=30',
    loadouts: '/loadouts'
  };
  container.replaceChildren(el('div', { class: 'empty-state', text: 'Lade …' }));
  const result = await api.requestD2({ path: paths[kind] || paths.vendors, method: 'GET' });
  if (!result.ok) {
    container.replaceChildren(el('div', { class: 'empty-state', text: result.error || 'Tool nicht erreichbar.' }));
    return;
  }
  const data = result.data || {};
  let rows = [];
  if (kind === 'vendors') {
    for (const group of (data.groups || [])) {
      for (const vendor of (group.vendors || [])) {
        for (const item of (vendor.items || [])) {
          rows.push({
            title: item.name || 'Angebot',
            sub: `${vendor.name || 'Händler'} · ${item.typeName || 'Angebot'}${item.owned ? ' · BESITZT' : ''}${item.wishlisted ? ' · WUNSCH' : ''}`,
            badge: item.godRoll ? 'GODROLL' : '',
            hash: item.hash || item.itemHash || 0,
            icon: item.icon || '',
            rarity: Number(item.rarity) || 0,
            power: Number(item.power) || 0
          });
        }
      }
    }
  } else if (kind === 'items') {
    rows = (data.items || []).map((item) => ({
      title: item.name || 'Item',
      sub: `${item.typeName || 'Item'} · ${item.location || '—'}${item.nearGodRoll ? ' · FAST' : ''}`,
      badge: item.godRoll ? 'GODROLL' : '',
      hash: item.hash || item.itemHash || 0,
      icon: item.icon || '',
      rarity: Number(item.rarity) || 0,
      power: Number(item.power) || 0
    }));
  } else {
    rows = (data.loadouts || []).map((loadout) => ({
      title: loadout.name || 'Loadout',
      sub: `${CLASS_NAMES[loadout.classType] || '—'} · ${Number(loadout.items) || 0} Teile`,
      badge: 'ANWENDEN',
      loadout
    }));
  }
  if (!rows.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Keine Daten geliefert. Bungie-Login/API-Key im Tool prüfen.' }));
    return;
  }
  const search = String(($('#tool-data-search') && $('#tool-data-search').value) || '').toLowerCase();
  const rarity = String(($('#tool-data-rarity') && $('#tool-data-rarity').value) || '');
  rows = rows.filter((row) => {
    if (search && !`${row.title} ${row.sub}`.toLowerCase().includes(search)) return false;
    if (rarity && String(row.rarity || '') !== rarity) return false;
    return true;
  });
  if (!rows.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Keine Treffer für die Suche.' }));
    return;
  }
  container.replaceChildren(...rows.slice(0, 40).map((row) => {
    const image = el('img', { class: 'tool-icon', alt: '' });
    if (row.icon && api && api.icon) {
      api.icon(row.icon).then((result) => {
        if (result && result.ok && result.dataUrl) image.src = result.dataUrl;
      }).catch(() => {});
    }
    return el('div', {
      class: `tool-data-row rarity-${row.rarity || 0}`,
      draggable: 'true',
      'data-loadout': row.loadout ? row.loadout.id : '',
      ondragstart: (event) => {
        if (!event.dataTransfer) return;
        const payload = row.loadout
          ? { kind: 'loadout', id: row.loadout.id, title: row.title }
          : { kind: 'item', hash: row.hash || 0, title: row.title, sub: row.sub, icon: row.icon || '' };
        event.dataTransfer.setData('application/x-vitadeck-tool', JSON.stringify(payload));
        event.dataTransfer.effectAllowed = 'copy';
      }
    }, [
      el('div', { class: 'tool-data-icon' }, [image]),
      el('div', { class: 'tool-data-main' }, [
        el('strong', { text: row.title }),
        el('span', { text: row.sub }),
        row.power ? el('span', { class: 'tool-power', text: `Power ${row.power}` }) : null
      ]),
      row.loadout ? el('div', { class: 'loadout-preview', 'data-loadout-preview': row.loadout.id }) : null,
      el('div', { class: 'tool-data-actions' }, [
        row.badge
          ? el('button', {
            class: 'secondary small',
            text: row.badge,
            onclick: row.loadout
              ? async () => {
                const result = await api.testAction({ id: `tool_${row.loadout.id}`, label: row.title, op: 'loadout', target: row.loadout.id, method: 'GET' });
                toast('Loadout', result.ok ? (result.message || 'Angewendet.') : (result.error || 'Fehlgeschlagen.'), result.ok ? 'success' : 'error', 4500);
              }
              : null
          })
          : null,
        row.hash
          ? el('button', {
            class: 'ghost small',
            text: 'Als Icon',
            title: 'Dieses Item als Icon der ausgewählten Deck-Taste verwenden',
            onclick: () => applyToolIcon(row)
          })
          : null,
        row.hash
          ? el('button', {
            class: 'ghost small',
            text: 'Als Detail',
            title: 'Dieses Item als Detail-Taste auf der Vita öffnen',
            onclick: () => applyToolDetail(row)
          })
          : null
      ])
    ]);
  }));
  for (const row of rows.filter((entry) => entry.loadout).slice(0, 20)) {
    const target = container.querySelector(`[data-loadout-preview="${row.loadout.id}"]`);
    if (!target) continue;
    api.requestD2({ path: `/loadout?id=${encodeURIComponent(row.loadout.id)}`, method: 'GET' }).then(async (preview) => {
      const items = preview && preview.ok && preview.data && preview.data.loadout && Array.isArray(preview.data.loadout.items)
        ? preview.data.loadout.items.slice(0, 4)
        : [];
      for (const item of items) {
        if (!item || !item.icon) continue;
        const icon = await api.icon(item.icon);
        if (icon && icon.ok && icon.dataUrl) {
          target.append(el('img', { src: icon.dataUrl, alt: item.name || '', title: item.name || '' }));
        }
      }
    }).catch(() => {});
  }
}

const OBS_ACTIVITY_KEYS = ['nightfall', 'pvp', 'raid', 'other'];

function obsApi() {
  const namespace = api && api.obs && typeof api.obs === 'object' ? api.obs : null;
  const pick = (name, fallback) => {
    if (namespace && typeof namespace[name] === 'function') return namespace[name].bind(namespace);
    if (api && typeof api[fallback] === 'function') return api[fallback].bind(api);
    return null;
  };
  return {
    status: pick('status', 'obsStatus'),
    connect: pick('connect', 'obsConnect'),
    disconnect: pick('disconnect', 'obsDisconnect'),
    testScene: pick('testScene', 'obsTestScene')
  };
}

function obsStatusSnapshot() {
  if (state.obs && typeof state.obs === 'object') return state.obs;
  if (state.bridge && state.bridge.obs && typeof state.bridge.obs === 'object') return state.bridge.obs;
  return null;
}

function obsSceneOptions() {
  const list = $('#obs-scene-options');
  if (!list) return;
  const scenes = state.obsScenes
    .map((scene) => String(scene || '').trim())
    .filter(Boolean)
    .slice(0, 100);
  list.replaceChildren(...scenes.map((scene) => el('option', { value: scene })));
}

function renderObsStatus(status) {
  const box = $('#obs-status');
  if (!box) return;
  const source = status && typeof status === 'object' ? status : {};
  const connected = source.connected === true;
  const connecting = source.connecting === true;
  const currentScene = String(source.currentScene || source.scene || '');
  const url = String(source.url || '');
  const lastError = String(source.lastError || '');
  const children = [
    el('span', {
      class: `obs-dot ${connected ? 'on' : connecting ? 'pending' : 'off'}`,
      'aria-hidden': 'true'
    }),
    el('strong', { text: connected ? 'OBS verbunden' : connecting ? 'OBS verbindet …' : 'OBS getrennt' }),
    el('span', { class: 'obs-meta', text: url || '—' }),
    el('span', { class: 'obs-meta', text: `Szene: ${currentScene || '—'}` })
  ];
  if (!connected && !connecting && source.enabled === false) {
    children.push(el('span', { class: 'obs-meta', text: 'Integration deaktiviert.' }));
  }
  box.replaceChildren(...children);
  const errorNode = $('#obs-last-error');
  if (errorNode) {
    if (lastError) {
      errorNode.hidden = false;
      errorNode.textContent = `Letzter Fehler: ${lastError}`;
    } else {
      errorNode.hidden = true;
      errorNode.textContent = '';
    }
  }
}

function renderObsCard() {
  if (!state.config) return;
  const config = state.config;
  const obs = config.obs && typeof config.obs === 'object' ? config.obs : (config.obs = {});
  const status = obsStatusSnapshot() || {};
  const enabled = obs.enabled === true;
  const connected = status.connected === true;
  const connecting = status.connecting === true;
  const tag = $('#obs-tag');
  if (tag) {
    tag.textContent = connected ? 'Verbunden' : enabled ? (connecting ? 'Verbinde …' : 'Getrennt') : 'Aus';
    tag.className = `tag ${connected ? 'on' : 'off'}`;
  }
  const toggle = $('#obs-enabled');
  if (toggle) toggle.checked = enabled;
  const urlInput = $('#obs-url');
  if (urlInput && document.activeElement !== urlInput) {
    urlInput.value = String(obs.url || status.url || '');
  }
  const map = obs.sceneMap && typeof obs.sceneMap === 'object' ? obs.sceneMap : {};
  for (const key of OBS_ACTIVITY_KEYS) {
    const input = $(`#obs-scene-${key}`);
    if (input && document.activeElement !== input) {
      input.value = String(map[key] || '');
    }
  }
  const passwordSet = status.passwordSet === true || Boolean(obs.password);
  const hint = $('#obs-password-hint');
  if (hint) {
    hint.textContent = passwordSet
      ? 'Passwort ist gesetzt. Leer lassen, um es unverändert zu lassen.'
      : 'Kein Passwort gesetzt. Nur ausfüllen, wenn OBS eines verlangt.';
  }
  renderObsStatus({ ...obs, ...status });
}

async function refreshObsStatus() {
  const calls = obsApi();
  if (!calls.status) {
    renderObsCard();
    return;
  }
  try {
    const result = await calls.status();
    const status = result && result.status && typeof result.status === 'object' ? result.status : result;
    if (status && typeof status === 'object') {
      state.obs = { ...(state.obs || {}), ...status };
    }
  } catch (error) {
    // Der zuletzt bekannte Status bleibt sichtbar.
  }
  renderObsCard();
}

function collectObsSettings() {
  if (!state.config) return null;
  const obs = state.config.obs && typeof state.config.obs === 'object'
    ? state.config.obs
    : (state.config.obs = {});
  const toggle = $('#obs-enabled');
  if (toggle) obs.enabled = toggle.checked;
  const urlInput = $('#obs-url');
  if (urlInput) obs.url = urlInput.value.trim();
  const previousMap = obs.sceneMap && typeof obs.sceneMap === 'object' ? obs.sceneMap : {};
  obs.sceneMap = {};
  for (const key of OBS_ACTIVITY_KEYS) {
    const input = $(`#obs-scene-${key}`);
    obs.sceneMap[key] = input ? input.value.trim() : String(previousMap[key] || '');
  }
  const passwordInput = $('#obs-password');
  const password = passwordInput ? passwordInput.value : '';
  if (password) {
    obs.password = password;
    passwordInput.value = '';
  }
  return obs;
}

function saveObsSettings() {
  collectObsSettings();
  scheduleSave();
}

async function flushObsSettings() {
  collectObsSettings();
  await saveConfig();
}

async function connectObs() {
  const calls = obsApi();
  if (!calls.connect) {
    toast('OBS', 'OBS-Steuerung ist in dieser Version nicht verfügbar.', 'warn', 5000);
    return;
  }
  await flushObsSettings();
  try {
    const result = await calls.connect();
    if (result && typeof result === 'object') {
      state.obs = { ...(state.obs || {}), ...result };
    }
    renderObsCard();
    if (state.obs && state.obs.connected === true) {
      toast('OBS', 'Verbindung steht.', 'success', 3500);
    } else if (state.obs && state.obs.connecting === true) {
      toast('OBS', 'Verbindung wird aufgebaut …', 'info', 3000);
    } else {
      toast('OBS', (state.obs && state.obs.lastError) || 'Verbindung fehlgeschlagen.', 'error', 6000);
    }
  } catch (error) {
    toast('OBS', (error && error.message) || 'Verbindung fehlgeschlagen.', 'error', 6000);
  }
}

async function disconnectObs() {
  const calls = obsApi();
  if (!calls.disconnect) {
    toast('OBS', 'OBS-Steuerung ist in dieser Version nicht verfügbar.', 'warn', 5000);
    return;
  }
  try {
    const result = await calls.disconnect();
    if (result && typeof result === 'object') {
      state.obs = { ...(state.obs || {}), ...result };
    }
    renderObsCard();
    toast('OBS', 'Verbindung getrennt.', 'info', 3000);
  } catch (error) {
    toast('OBS', (error && error.message) || 'Trennen fehlgeschlagen.', 'error', 6000);
  }
}

async function loadObsScenes(options = {}) {
  const calls = obsApi();
  if (!calls.testScene) {
    toast('OBS', 'Szenenliste ist in dieser Version nicht verfügbar.', 'warn', 5000);
    return null;
  }
  const announce = options.announce !== false;
  try {
    const result = await calls.testScene({});
    const scenes = result && Array.isArray(result.scenes)
      ? result.scenes.map((scene) => String(scene || '').trim()).filter(Boolean)
      : [];
    if (scenes.length) {
      state.obsScenes = scenes;
      obsSceneOptions();
    }
    if (result && result.ok === true) {
      state.obs = {
        ...(state.obs || {}),
        currentScene: String(result.currentScene || (state.obs && state.obs.currentScene) || '')
      };
      if (announce) {
        toast('OBS', scenes.length
          ? `${scenes.length} Szene(n) geladen.`
          : 'OBS erreichbar, aber keine Szenen gefunden.', 'success', 4000);
      }
    } else if (announce) {
      toast('OBS', (result && result.error) || 'OBS ist nicht erreichbar.', 'error', 6000);
    }
    renderObsCard();
    return result;
  } catch (error) {
    if (announce) toast('OBS', (error && error.message) || 'Szenen konnten nicht geladen werden.', 'error', 6000);
    return null;
  }
}

function wireObs() {
  if (!$('#obs-card')) return;
  const toggle = $('#obs-enabled');
  if (toggle) {
    toggle.addEventListener('change', () => {
      saveObsSettings();
      renderObsCard();
    });
  }
  for (const selector of ['#obs-url', '#obs-password', '#obs-scene-nightfall', '#obs-scene-pvp', '#obs-scene-raid', '#obs-scene-other']) {
    const node = $(selector);
    if (node) node.addEventListener('change', saveObsSettings);
  }
  const passwordToggle = $('#btn-toggle-obs-password');
  if (passwordToggle) {
    passwordToggle.addEventListener('click', () => {
      const field = $('#obs-password');
      if (!field) return;
      const show = field.type === 'password';
      field.type = show ? 'text' : 'password';
      passwordToggle.textContent = show ? 'Verbergen' : 'Zeigen';
    });
  }
  if ($('#btn-obs-connect')) $('#btn-obs-connect').addEventListener('click', connectObs);
  if ($('#btn-obs-disconnect')) $('#btn-obs-disconnect').addEventListener('click', disconnectObs);
  if ($('#btn-obs-test')) $('#btn-obs-test').addEventListener('click', () => loadObsScenes({ announce: true }));
  if ($('#btn-obs-scenes')) $('#btn-obs-scenes').addEventListener('click', () => loadObsScenes({ announce: true }));
  refreshObsStatus().catch(() => {});
}

function auditStatusLabel() {
  if (!api || typeof api.verifyAudit !== 'function') {
    return { text: 'Audit-Kette: in dieser Version nicht verfügbar.', state: 'pending' };
  }
  if (!state.audit) return { text: 'Audit-Kette: noch nicht geprüft.', state: 'pending' };
  const count = Number.isFinite(Number(state.audit.count)) ? Math.max(0, Math.round(Number(state.audit.count))) : 0;
  if (state.audit.ok === true) {
    return { text: `Audit-Kette: ${count} Einträge, OK`, state: 'ok' };
  }
  const brokenAt = state.audit.brokenAt;
  const where = brokenAt == null || brokenAt === '' ? 'unbekannter Stelle' : String(brokenAt);
  return { text: `Audit-Kette: ${count} Einträge, gebrochen bei ${where}`, state: 'broken' };
}

function renderAuditStatus() {
  const text = $('#audit-status-text');
  if (!text) return;
  const label = auditStatusLabel();
  text.textContent = label.text;
  text.className = `audit-status-text ${label.state}`;
}

async function verifyAuditChain() {
  const button = $('#btn-audit-verify');
  if (!api || typeof api.verifyAudit !== 'function') {
    toast('Audit-Kette', 'Audit-Prüfung ist in dieser Version nicht verfügbar.', 'warn', 5000);
    return;
  }
  if (button) {
    button.disabled = true;
    button.textContent = 'Prüfe …';
  }
  try {
    const result = await api.verifyAudit();
    state.audit = result && typeof result === 'object'
      ? result
      : { ok: false, count: 0, brokenAt: null };
    renderAuditStatus();
    const label = auditStatusLabel();
    toast('Audit-Kette', label.text, state.audit.ok === true ? 'success' : 'warn', 6000);
  } catch (error) {
    toast('Audit-Kette', (error && error.message) || 'Prüfung fehlgeschlagen.', 'error', 6000);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Prüfen';
    }
  }
}

function renderConnection() {
  if (!state.config) return;
  const config = state.config;
  $('#d2-url').value = config.d2.baseUrl || '';
  $('#d2-token').value = config.d2.token || '';
  if ($('#d2-hmac')) $('#d2-hmac').checked = config.d2.hmac === true;
  $('#d2-path').value = config.d2.path || '';
  $('#bridge-port').value = config.server.port;
  $('#bridge-pin').value = config.server.pin;
  $('#bridge-discovery').checked = config.server.discovery !== false;
  $('#bridge-autostart').checked = config.server.autoStart !== false;
  $('#bridge-require-header').checked = config.server.requireHeader !== false;
  $('#bridge-require-device').checked = config.server.requireDevice === true;
  $('#bridge-pair-approval').checked = config.server.pairApproval !== false;
  $('#bridge-require-console').checked = config.server.requireConsole === true;
  $('#bridge-legacy-compat').checked = config.server.legacyCompat === true;
  $('#bridge-shot-retention').value = config.server.screenshotRetention || 30;
  $('#bridge-allowlist').value = (config.server.allowlist || []).join(', ');
  $('#vita-setup-ip').value = config.ui.vitaIp || (latestVita() ? latestVita().ip : '');
  $('#ui-language').value = config.ui.language === 'en' ? 'en' : 'de';
  $('#ui-large-text').checked = config.ui.largeText === true;
  if ($('#ui-colorblind')) $('#ui-colorblind').checked = config.ui.colorblind === true;
  $('#ui-high-contrast').checked = config.ui.highContrast === true;
  $('#ui-font-scale').value = String(config.ui.fontScale || 100);
  $('#ui-reduced-motion').checked = config.ui.reducedMotion === true;
  $('#app-auto-update').checked = config.ui.autoUpdate === true;
  $('#update-feed').value = config.ui.updateFeed || '';
  $('#update-channel').value = config.ui.updateChannel === 'beta' ? 'beta' : 'stable';
  $('#require-update-signature').checked = config.ui.requireUpdateSignature !== false;
  const updateMeta = state.updateState;
  if (updateMeta) renderUpdateStatus(updateMeta);
  $('#app-autostart').checked = config.ui.autostartApp === true;
  $('#app-start-minimized').checked = config.ui.startMinimized === true;
  $('#app-close-tray').checked = config.ui.closeToTray !== false;
  $('#app-notifications').checked = config.ui.notifications !== false;
  if ($('#plugins-allow-unsigned')) $('#plugins-allow-unsigned').checked = config.ui.pluginsAllowUnsigned === true;
  applyBackupRetentionInputs();
  refreshPortableUpdateStatus().catch(() => {});
  $('#btn-bridge-toggle').textContent = bridgeRunning() ? 'Brücke stoppen' : 'Brücke starten';
  renderBindOptions();
  renderLive();
  renderAddresses();
  renderClients();
  renderPairedDevices();
  renderDeviceGroups();
  renderWebhookQueue();
  renderVitaHeader();
  renderSchedules();
  renderPairAudit();
  renderLoadoutBrowser();
  fetchVitaScreenshot(true).catch(() => {});
  renderVitaGallery();
  const meta = state.meta || {};
  $('#paths-hint').textContent = `Daten: ${meta.dataDir || '—'} · VPK: ${meta.vpkPath || '—'}${meta.portable ? ' · Portabel' : ''}`;
  if (state.d2Test) showD2Result(state.d2Test);
  renderPairedDevices();
  renderNotificationRules();
  renderSessions();
  renderClassProfiles();
  renderPlugins();
  renderPluginCatalog();
  if (!state.pluginCatalog && api && api.plugins && typeof api.plugins.catalog === 'function') {
    refreshPluginCatalog().catch(() => {});
  }
  renderCustomIcons();
  renderObsCard();
  refreshObsStatus().catch(() => {});
  translateDom();
}

const NOTIFY_METRICS = [
  ['postmaster', 'Poststelle'],
  ['vault', 'Tresor'],
  ['checklistOpen', 'Checkliste offen'],
  ['xurActive', 'Xûr aktiv'],
  ['godrolls', 'Godrolls']
];

const SNOOZE_OPTIONS = [
  ['15', '15 min'],
  ['60', '1 h'],
  ['240', '4 h'],
  ['1440', '24 h']
];

function normalizeTimestamp(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number') return value < 1e12 ? value * 1000 : value;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function ruleHistoryEntries() {
  const raw = state.bridge && (state.bridge.ruleHistory || state.bridge.rule_history);
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object') {
    list = Object.entries(raw).flatMap(([key, value]) => {
      if (Array.isArray(value)) {
        return value.map((item) => ({
          ...(item && typeof item === 'object' ? item : { value: item }),
          title: (item && typeof item === 'object' && item.title) || key
        }));
      }
      if (value && typeof value === 'object') return [{ ...value, title: value.title || key }];
      return [{ title: key, value }];
    });
  }
  return list
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const at = normalizeTimestamp(entry.at ?? entry.time ?? entry.timestamp ?? entry.ts ?? entry.createdAt);
      const title = String(entry.title ?? entry.rule ?? entry.name ?? entry.label ?? entry.metric ?? 'Regel');
      let value = entry.value ?? entry.message ?? entry.detail ?? entry.text ?? '';
      if (value && typeof value === 'object') value = JSON.stringify(value);
      return { at, title, value: String(value == null ? '' : value) };
    })
    .filter((entry) => entry.title || entry.value);
}

function renderRuleHistory() {
  const list = $('#rule-history-list');
  if (!list) return;
  const entries = ruleHistoryEntries().slice(-8).reverse();
  if (!entries.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Auslösungen protokolliert.' }));
    return;
  }
  list.replaceChildren(...entries.map((entry) => el('div', { class: 'rule-history-row' }, [
    el('span', { class: 'rule-history-time', text: entry.at ? formatTime(entry.at) : '—' }),
    el('strong', { text: entry.title }),
    el('span', { class: 'rule-history-value', text: entry.value })
  ])));
}

function automationApi() {
  if (!api) return { snooze: null, test: null };
  return {
    snooze: typeof api.snoozeAutomation === 'function'
      ? api.snoozeAutomation.bind(api)
      : (typeof api.snoozeRule === 'function' ? api.snoozeRule.bind(api) : null),
    test: typeof api.testAutomation === 'function'
      ? api.testAutomation.bind(api)
      : (typeof api.testRule === 'function' ? api.testRule.bind(api) : null)
  };
}

function ruleSnoozeUntil(rule) {
  const direct = normalizeTimestamp(rule && rule.snoozeUntil);
  if (direct) return direct;
  const bridgeRules = state.bridge && Array.isArray(state.bridge.notifications) ? state.bridge.notifications : [];
  const match = bridgeRules.find((entry) => entry && rule && String(entry.id) === String(rule.id));
  if (match) {
    const fromBridge = normalizeTimestamp(match.snoozeUntil);
    if (fromBridge) return fromBridge;
  }
  const sources = [
    state.bridge && state.bridge.ruleSnooze,
    state.bridge && state.bridge.ruleSnoozes,
    state.bridge && state.bridge.snoozes
  ];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    const value = normalizeTimestamp(source[rule.id]);
    if (value) return value;
  }
  return 0;
}

async function refreshAutomationState() {
  if (!api || typeof api.bridgeStatus !== 'function') return;
  try {
    state.bridge = await api.bridgeStatus();
  } catch (error) {
    // Die übrigen Brückendaten bleiben nutzbar.
  }
}

async function snoozeNotificationRule(rule, minutes) {
  const automation = automationApi();
  if (!automation.snooze) {
    toast('Snooze', 'Diese Brücke unterstützt Snooze noch nicht.', 'warn', 5000);
    return;
  }
  if (!rule || !rule.id) {
    toast('Snooze', 'Regel ohne ID kann nicht pausiert werden.', 'error', 4000);
    return;
  }
  const duration = Math.max(0, Math.round(Number(minutes) || 0));
  if (!duration) {
    toast('Snooze', 'Bitte eine Dauer wählen.', 'info', 2600);
    return;
  }
  try {
    const result = await automation.snooze(rule.id, duration);
    if (result && result.ok === false) {
      toast('Snooze', result.error || 'Regel konnte nicht pausiert werden.', 'error', 5000);
      return;
    }
    const until = normalizeTimestamp(result && (result.snoozeUntil || result.until));
    rule.snoozeUntil = until || Date.now() + duration * 60000;
    await refreshAutomationState();
    renderNotificationRules();
    toast('Regel pausiert', `${rule.title || rule.metric} bis ${formatDateTime(rule.snoozeUntil)}`, 'success', 5000);
  } catch (error) {
    toast('Snooze', error.message || 'Regel konnte nicht pausiert werden.', 'error', 5000);
  }
}

async function testNotificationRule(rule) {
  const automation = automationApi();
  if (!automation.test) {
    toast('Trockenlauf', 'Diese Brücke unterstützt den Trockenlauf noch nicht.', 'warn', 5000);
    return;
  }
  try {
    let result = await automation.test(rule.id);
    if (result && result.ok === false && /nicht gefunden|not found|unknown/i.test(String(result.error || ''))) {
      result = await automation.test(rule);
    }
    if (!result || result.ok === false) {
      toast('Trockenlauf', (result && result.error) || 'Regel konnte nicht geprüft werden.', 'error', 5000);
      return;
    }
    const fired = result.fired ?? result.wouldFire ?? result.matched;
    const parts = [];
    if (fired !== undefined) parts.push(fired ? 'würde auslösen' : 'würde nicht auslösen');
    if (result.value != null) parts.push(`Wert ${result.value}`);
    if (result.reason) parts.push(String(result.reason));
    else if (result.message) parts.push(String(result.message));
    toast('Trockenlauf', `${rule.title || rule.metric}: ${parts.join(' · ') || 'geprüft'}`, fired === false ? 'info' : 'success', 6500);
    await refreshAutomationState();
    renderRuleHistory();
  } catch (error) {
    toast('Trockenlauf', error.message || 'Regel konnte nicht geprüft werden.', 'error', 5000);
  }
}

function renderNotificationRules() {
  const list = $('#notification-list');
  if (!list || !state.config) return;
  const rules = Array.isArray(state.config.notifications) ? state.config.notifications : [];
  if (!rules.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Keine Regeln. „Regel hinzufügen“ startet mit Poststelle ≥ 18.' }));
    renderRuleHistory();
    return;
  }
  const change = () => { scheduleSave(); };
  list.replaceChildren(...rules.map((rule) => {
    const snoozeUntil = ruleSnoozeUntil(rule);
    const snoozed = snoozeUntil > Date.now();
    const snoozeSelect = el('select', { class: 'snooze-minutes', title: 'Snooze-Dauer' },
      SNOOZE_OPTIONS.map(([value, label]) => el('option', { value, selected: value === '60' }, label)));
    return el('div', { class: 'notification-row' }, [
      el('div', { class: 'notification-main' }, [
        el('label', { class: 'checkbox-row', title: 'Regel aktiv' }, [
          el('input', {
            type: 'checkbox',
            checked: rule.enabled !== false,
            onchange: (event) => { rule.enabled = event.target.checked; change(); }
          })
        ]),
        el('select', {
          onchange: (event) => { rule.metric = event.target.value; change(); }
        }, NOTIFY_METRICS.map(([value, label]) => el('option', {
          value, selected: rule.metric === value
        }, label))),
        el('select', {
          onchange: (event) => { rule.operator = event.target.value; change(); }
        }, [['gte', '≥'], ['lte', '≤'], ['eq', '=']].map(([value, label]) => el('option', {
          value, selected: rule.operator === value
        }, label))),
        el('input', {
          type: 'number', min: '0', max: '100000', value: String(rule.value), title: 'Schwelle',
          onchange: (event) => { rule.value = Math.max(0, Math.round(Number(event.target.value) || 0)); change(); }
        }),
        el('input', {
          type: 'number', min: '0', max: '10080', value: String(rule.cooldownMinutes || 0), title: 'Cooldown in Minuten',
          onchange: (event) => { rule.cooldownMinutes = Math.max(0, Math.round(Number(event.target.value) || 0)); change(); }
        }),
        el('input', {
          type: 'number', min: '-1', max: '7', value: String(rule.page ?? -1), title: 'Zielseite (-1 = keine)',
          onchange: (event) => { rule.page = Math.max(-1, Math.min(7, Math.round(Number(event.target.value) || -1))); change(); }
        }),
        el('button', {
          type: 'button', class: 'ghost small danger-text', text: '×', title: 'Regel entfernen',
          onclick: () => {
            state.config.notifications = rules.filter((entry) => entry.id !== rule.id);
            pushHistory('Benachrichtigungsregel löschen');
            scheduleSave();
            renderNotificationRules();
          }
        })
      ]),
      el('div', { class: 'notification-extra' }, [
        el('label', { class: 'notify-window', title: 'Zeitfenster (leer = immer)' }, [
          el('span', { text: 'Fenster' }),
          el('input', {
            type: 'time', value: rule.windowStart || '', 'aria-label': 'Zeitfenster Start',
            onchange: (event) => { rule.windowStart = event.target.value; change(); }
          }),
          el('span', { text: '–' }),
          el('input', {
            type: 'time', value: rule.windowEnd || '', 'aria-label': 'Zeitfenster Ende',
            onchange: (event) => { rule.windowEnd = event.target.value; change(); }
          })
        ]),
        el('input', {
          type: 'text', class: 'notify-activity', maxlength: '32', value: rule.activity || '',
          placeholder: 'Aktivität (leer = alle)', title: 'Nur in dieser Aktivität auslösen',
          onchange: (event) => { rule.activity = event.target.value.trim(); change(); }
        }),
        el('input', {
          type: 'url', class: 'notify-webhook', value: rule.webhook || '',
          placeholder: 'Webhook-URL (optional)', title: 'Optionaler Webhook',
          onchange: (event) => { rule.webhook = event.target.value.trim(); change(); }
        }),
        el('span', { class: 'notify-snooze', title: 'Snooze' }, [
          snoozeSelect,
          el('button', {
            type: 'button', class: 'ghost small', text: 'Snooze',
            title: 'Regel für die gewählte Dauer pausieren',
            onclick: () => snoozeNotificationRule(rule, Number(snoozeSelect.value) || 60)
          })
        ]),
        snoozed ? el('span', { class: 'notification-snoozed', text: `Pausiert bis ${formatDateTime(snoozeUntil)}` }) : null,
        el('button', {
          type: 'button', class: 'ghost small', text: 'Trockenlauf',
          title: 'Regel ohne Meldung prüfen',
          onclick: () => testNotificationRule(rule)
        })
      ])
    ]);
  }));
  renderRuleHistory();
}


function addNotificationRule() {
  if (!state.config) return;
  if (!Array.isArray(state.config.notifications)) state.config.notifications = [];
  state.config.notifications.push({
    id: `notify_${Date.now().toString(36)}`,
    enabled: true,
    metric: 'postmaster',
    operator: 'gte',
    value: 18,
    cooldownMinutes: 0,
    windowStart: '',
    windowEnd: '',
    activity: '',
    title: 'Postfach fast voll',
    body: '{value} Gegenstände warten in der Poststelle.'
  });
  pushHistory('Benachrichtigungsregel anlegen');
  scheduleSave();
  renderNotificationRules();
}

function renderClassProfiles() {
  const list = $('#class-profile-list');
  if (!list || !state.config) return;
  const profiles = Array.isArray(state.config.profiles) ? state.config.profiles : [];
  const mapping = state.config.ui.classProfiles || {};
  const classes = [['0', 'Titan'], ['1', 'Hunter'], ['2', 'Warlock']];
  list.replaceChildren(...classes.map(([value, label]) => el('label', { class: 'class-profile-row' }, [
    el('span', { text: label }),
    el('select', {
      onchange: (event) => {
        state.config.ui.classProfiles = { ...(state.config.ui.classProfiles || {}), [value]: event.target.value };
        scheduleSave();
      }
    }, [el('option', { value: '' }, 'Kein Profil'), ...profiles.map((profile) => el('option', {
      value: profile.id, selected: mapping[value] === profile.id
    }, profile.name))])
  ])));
}

async function refreshStorage() {
  const list = $('#storage-list');
  if (!list) return;
  const result = await api.storageStats();
  if (!result || !result.ok) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Speicher nicht lesbar.' }));
    return;
  }
  const mb = (bytes) => `${(Number(bytes || 0) / 1048576).toFixed(1)} MB`;
  list.replaceChildren(
    el('div', { class: 'storage-total', text: `Gesamt ${mb(result.total)} · ${result.root}` }),
    ...result.items.map((item) => el('div', { class: 'storage-row' }, [
      el('span', { text: item.name }),
      el('strong', { text: mb(item.bytes) })
    ]))
  );
}

function renderSessions() {
  const list = $('#session-list');
  if (!list) return;
  const sessions = state.bridge && Array.isArray(state.bridge.webSessions) ? state.bridge.webSessions : [];
  if (!sessions.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Keine aktiven Web-Sitzungen.' }));
    return;
  }
  list.replaceChildren(...sessions.map((session) => el('div', { class: 'session-row' }, [
    el('span', { class: `client-dot ${session.expires > Date.now() ? 'on' : ''}` }),
    el('span', { text: `${session.guest ? 'Gast' : 'Sitzung'} ${session.id} · ${session.expires > Date.now() ? `bis ${formatTime(session.expires)}` : 'abgelaufen'}` }),
    el('button', {
      class: 'ghost small danger-text', text: 'Widerrufen',
      onclick: async () => {
        const result = await api.revokeSession(session.id);
        if (result.ok) {
          toast('Sitzung beendet', session.id, 'success', 1800);
          pollBridge().then(renderSessions);
        } else {
          toast('Sitzung', result.error || 'Widerruf fehlgeschlagen.', 'error');
        }
      }
    })
  ])));
}

async function renderCustomIcons() {  const container = $('#custom-icon-list');
  if (!container) return;
  const result = await api.listIcons();
  const icons = result && Array.isArray(result.icons) ? result.icons : [];
  if (!icons.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine eigenen Icons. Im Editor „Eigenes PNG …“ wählen.' }));
    return;
  }
  container.replaceChildren(...icons.map((entry) => {
    const image = el('img', { alt: '' });
    api.iconByHash(entry.id).then((icon) => {
      if (icon && icon.ok && icon.dataUrl) image.src = icon.dataUrl;
    }).catch(() => {});
    return el('div', { class: 'custom-icon-row' }, [
      image,
      el('div', { class: 'custom-icon-main' }, [
        el('strong', { text: `Icon ${entry.id}` }),
        el('span', { text: `${Math.max(1, Math.round(entry.bytes / 1024))} KB` })
      ]),
      el('button', {
        class: 'ghost small danger-text',
        text: 'Löschen',
        onclick: async () => {
          const confirmed = await askConfirm({
            title: 'Icon löschen?',
            message: `Icon ${entry.id} wird aus dem Cache entfernt. Tasten, die es nutzen, zeigen danach das Ersatzsymbol.`,
            confirmLabel: 'Löschen'
          });
          if (!confirmed) return;
          const removed = await api.deleteIcon(entry.id);
          if (removed.ok) {
            toast('Icon gelöscht', entry.id, 'success', 2000);
            renderCustomIcons();
          } else {
            toast('Icon', removed.error || 'Löschen fehlgeschlagen.', 'error');
          }
        }
      })
    ]);
  }));
}

function showD2Result(result) {
  const box = $('#d2-result');
  box.hidden = false;
  box.className = `result-box ${result.ok ? 'ok' : 'err'}`;
  if (result.ok) {
    const mode = result.readOnly ? 'Nur Lesen' : 'Vollzugriff';
    const player = result.player ? ` · ${result.player}` : '';
    box.replaceChildren(
      el('strong', { text: 'Verbindung steht' }),
      el('span', { text: ` API ${result.apiVersion ? `v${result.apiVersion}` : '—'} · App ${result.appVersion || '—'} · ${result.commands || 0} Befehle · ${mode}${player}` })
    );
    return;
  }
  const error = String(result.error || 'Unbekannter Fehler.');
  const lower = error.toLowerCase();
  let title = 'Verbindung fehlgeschlagen';
  let steps = result.steps || [
    'Destiny 2 Tool starten und bei Bungie anmelden.',
    'Im Tool: Einstellungen → Sicherheit → Stream-Deck-API aktivieren.',
    'Port 7331 prüfen und den Token neu kopieren.'
  ];
  if (result.reachable === false || lower.includes('econnrefused') || lower.includes('nicht erreichbar')) {
    title = 'Tool nicht erreichbar';
    steps = result.steps || ['Destiny 2 Tool starten.', 'Im Tool die Stream-Deck-API aktivieren.', 'Port 7331 prüfen.'];
  } else if (result.reachable && result.tokenValid === false) {
    title = 'Token fehlt oder wurde abgelehnt';
    steps = result.steps || ['Token im Destiny 2 Tool neu erzeugen.', 'Token in Vita Deck einfügen und erneut testen.'];
  } else if (lower.includes('timeout') || lower.includes('zeit')) {
    steps = ['PC und Tool sind überlastet oder blockiert.', 'Firewall für die Tool-API prüfen.', 'Tool neu starten und erneut testen.'];
  }
  box.replaceChildren(
    el('strong', { text: title }),
    el('span', { text: ` ${error}` }),
    el('ul', { class: 'result-help' }, steps.map((step) => el('li', { text: step })))
  );
}

function renderAddresses() {
  const container = $('#bridge-urls');
  if (!container || !state.bridge) return;
  const entries = [];
  if (state.bridge.running) {
    entries.push({ label: 'Dieser PC', url: state.bridge.localUrl });
    for (const entry of state.bridge.interfaces || []) {
      entries.push({ label: `LAN · ${entry.name}`, url: `http://${entry.address}:${state.bridge.port}` });
    }
  }
  if (!entries.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Brücke starten, um die Adresse zu erhalten.' }));
    return;
  }
  container.replaceChildren(...entries.map((entry) => el('div', { class: 'address-row' }, [
    el('span', { text: entry.label }),
    el('em', { text: entry.url }),
    el('button', { class: 'ghost small', text: 'Kopieren', onclick: () => copyText(entry.url) })
  ])));
  if (state.bridge.udpError) {
    container.append(el('p', { class: 'hint', text: `Server-Suche nicht verfügbar: ${state.bridge.udpError}` }));
  }
}

function renderClients() {
  const container = $('#client-list');
  if (!container || !state.bridge) return;
  const clients = state.bridge.clients || [];
  $('#client-count').textContent = String(clients.filter((client) => client.online).length);
  if (!clients.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Vita verbunden. Sobald die App startet, erscheint sie hier.' }));
    return;
  }
  container.replaceChildren(...clients.map((client) => el('div', { class: 'client-row' }, [
    el('span', { class: `client-dot ${client.online ? 'on' : ''}` }),
    el('div', { class: 'client-main' }, [
      el('strong', { text: client.name || 'PS Vita' }),
      el('span', { text: `${client.ip}${client.version ? ` · App ${client.version}` : ''}` })
    ]),
    el('div', { class: 'client-meta' }, [
      `${client.actions || 0} Aktionen`,
      el('br'),
      ago(client.lastSeen)
    ])
  ])));
}

function renderBindOptions() {
  const select = $('#bridge-bind');
  if (!select || !state.config) return;
  const current = state.config.server.bindAddress || '0.0.0.0';
  const entries = [
    { address: '0.0.0.0', label: 'Alle Interfaces (empfohlen)' },
    { address: '127.0.0.1', label: 'Nur dieser PC (Vita kann nicht verbinden)' }
  ];
  for (const entry of (state.bridge && state.bridge.interfaces) || []) {
    if (!entries.some((candidate) => candidate.address === entry.address)) {
      entries.push({ address: entry.address, label: `${entry.name} · ${entry.address}` });
    }
  }
  if (!entries.some((entry) => entry.address === current)) {
    entries.push({ address: current, label: `Aktuell · ${current}` });
  }
  select.replaceChildren(...entries.map((entry) => el('option', {
    value: entry.address,
    selected: entry.address === current
  }, entry.label)));
}

function renderPairedDevices() {
  const container = $('#paired-list');
  if (!container || !state.bridge) return;
  const devices = state.bridge.devices || [];
  if (!devices.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Geräte gekoppelt. Die Vita koppelt sich beim ersten Verbinden automatisch.' }));
    return;
  }
  const updateDevice = (result) => {
    if (!result || !result.ok) return;
    state.config = result.config || state.config;
    state.bridge = result.bridge || state.bridge;
    renderConnection();
  };
  container.replaceChildren(...devices.map((device) => el('div', { class: 'paired-row' }, [
    el('span', { class: `client-dot ${device.online ? 'on' : ''}` }),
    el('div', { class: 'client-main' }, [
      el('strong', { text: device.name || 'PS Vita' }),
      el('span', {
        text: `${device.lastIp || device.id} · ${device.lastSeen ? ago(device.lastSeen) : 'nie verbunden'} · ${device.pairCount || 1}x gekoppelt${device.consoleBound ? ' · Konsole gebunden' : ''}`
      }),
      el('span', {
        class: 'device-meta-line',
        text: `${device.lastVersion ? 'App ' + device.lastVersion : 'Version unbekannt'} · ${device.id}`
      }),
      (device.state && device.online && Date.now() - (device.state.at || 0) < 120000)
        ? el('span', {
          class: 'device-meta-line',
          text: `Seite ${device.state.page}${device.state.pages ? `/${device.state.pages}` : ''} · ${device.state.mode || 'deck'}${device.state.overlay && device.state.overlay !== 'none' ? ` · ${device.state.overlay}` : ''}`
        })
        : null,
      (Array.isArray(device.history) && device.history.length)
        ? el('div', { class: 'device-history' }, device.history.slice(-3).reverse().map((entry) => el('span', {
          text: `${formatTime(entry.at)} · ${entry.label || entry.id} · ${entry.ok ? 'OK' : 'FEHLER'}`
        })))
        : null,
      (() => {
        const rights = device.rights || {};
        const items = [
          ['actions', 'Aktionen', true],
          ['writeActions', 'Schreibaktionen', true],
          ['screenshots', 'Screenshots', true],
          ['logs', 'Logs', true],
          ['deckEdit', 'Deck ändern', true],
          ['manageDevices', 'Geräte verwalten', false]
        ];
        return el('div', { class: 'device-rights' }, [
          ...items.map(([key, label, fallback]) => el('label', {
            class: 'checkbox-row',
            title: 'Recht für dieses Gerät'
          }, [
            el('input', {
              type: 'checkbox',
              checked: key in rights ? Boolean(rights[key]) : fallback,
              onchange: async (event) => {
                const next = { ...(device.rights || {}), [key]: event.target.checked };
                device.rights = next;
                updateDevice(await api.updateDeviceRights({ id: device.id, rights: next }));
              }
            }),
            el('span', { text: label })
          ])),
          (() => {
            const daysLeft = device.expiresAt
              ? Math.max(1, Math.ceil((Number(device.expiresAt) - Date.now()) / 86400000))
              : 0;
            return el('label', { class: 'checkbox-row', title: 'Zugang dieses Geräts läuft ab' }, [
              el('span', { text: 'Ablauf' }),
              el('select', {
                class: 'device-expiry',
                onchange: async (event) => {
                  const days = Number(event.target.value) || 0;
                  const expiresAt = days ? (Date.now() + days * 86400000) : 0;
                  updateDevice(await api.updateDeviceExpiry({ id: device.id, expiresAt }));
                }
              }, [
                el('option', { value: '0', selected: daysLeft === 0 }, 'unbegrenzt'),
                ...[7, 30, 90].map((days) => el('option', {
                  value: String(days),
                  selected: daysLeft > 0 && daysLeft <= days && (days === 7 || daysLeft > (days === 30 ? 7 : 30))
                }, `${days} Tage`))
              ])
            ]);
          })(),
          (() => {
            const pages = state.config && state.config.deck && Array.isArray(state.config.deck.pages)
              ? state.config.deck.pages : [];
            const options = pages.flatMap((page, pageIndex) => (page.buttons || [])
              .filter((button) => button && button.id)
              .map((button) => ({ id: button.id, label: `${pageIndex + 1} · ${button.label || 'Leer'}` })));
            if (!options.length) return null;
            const allowed = new Set(Array.isArray(rights.buttons) ? rights.buttons : []);
            return el('label', {
              class: 'checkbox-row device-allowlist',
              title: 'Nur diese Tasten ausführen; keine Auswahl = alle Tasten'
            }, [
              el('span', { text: 'Nur Tasten' }),
              el('select', {
                multiple: true,
                size: 4,
                onchange: async (event) => {
                  const buttons = [...event.target.selectedOptions].map((option) => option.value);
                  const next = { ...(device.rights || {}), buttons };
                  device.rights = next;
                  updateDevice(await api.updateDeviceRights({ id: device.id, rights: next }));
                }
              }, options.map((entry) => el('option', {
                value: entry.id,
                selected: allowed.has(entry.id)
              }, entry.label)))
            ]);
          })()
        ]);
      })()
    ]),
    (() => {
      const profiles = state.config.profiles || [];
      const configured = (state.config.server.devices || []).find((entry) => entry.id === device.id);
      return el('select', {
        class: 'device-profile',
        title: 'Deck-Profil für dieses Gerät',
        onchange: (event) => {
          if (configured) configured.profile = event.target.value;
          scheduleSave();
          toast('Geräte-Profil', event.target.value ? (profiles.find((p) => p.id === event.target.value) || {}).name || event.target.value : 'Aktives Profil', 'success', 2200);
        }
      }, [
        el('option', { value: '', selected: !configured || !configured.profile }, 'Aktives Profil'),
        ...profiles.map((profile) => el('option', {
          value: profile.id,
          selected: configured && configured.profile === profile.id
        }, profile.name))
      ]);
    })(),
    el('div', { class: 'device-actions' }, [
      el('button', {
        class: 'ghost small',
        text: 'Umbenennen',
        onclick: async () => {
          const name = String(window.prompt('Name für dieses Gerät:', device.name || 'PS Vita') || '').trim().slice(0, 32);
          if (!name) return;
          updateDevice(await api.renameDevice({ id: device.id, name }));
        }
      }),
      el('button', {
        class: 'ghost small',
        text: 'Token neu',
        title: 'Geräte-Token zurücksetzen; die Vita muss sich neu koppeln.',
        onclick: async () => {
          const confirmed = await askConfirm({
            title: 'Geräte-Token zurücksetzen?',
            message: 'Die Vita verliert die Verbindung und muss sich mit einem neuen Einmal-Code (oder PIN) neu koppeln.',
            confirmLabel: 'Token zurücksetzen'
          });
          if (!confirmed) return;
          updateDevice(await api.resetDeviceToken(device.id));
          toast('Token zurückgesetzt', 'Die Vita koppelt sich beim nächsten Statusabruf neu.', 'warn', 5000);
        }
      }),
      el('button', {
        class: 'ghost small danger-text',
        text: 'Entfernen',
        onclick: async () => {
          const confirmed = await askConfirm({
            title: 'Gerät entfernen?',
            message: 'Die Vita muss sich danach mit einem neuen Einmal-Code (oder PIN) neu koppeln.',
            confirmLabel: 'Entfernen'
          });
          if (!confirmed) return;
          const result = await api.removeDevice(device.id);
          if (result.ok) {
            state.config = result.config;
            state.bridge = result.bridge;
            renderConnection();
            toast('Gerät entfernt', device.name || device.id, 'success');
          }
        }
      })
    ])
  ])));
}

/* ---------- Multi-Vita, Gerätegruppen & Webhook-Queue ---------- */

const groupPageDrafts = new Map();

function bridgeDeviceList() {
  const devices = state.bridge && Array.isArray(state.bridge.devices) ? state.bridge.devices : [];
  return devices.filter((device) => device && typeof device === 'object' && device.id);
}

function deviceGroupList() {
  const sources = [
    state.bridge && state.bridge.deviceGroups,
    state.config && state.config.server && state.config.server.deviceGroups,
    state.config && state.config.deviceGroups
  ];
  const groups = sources.find((list) => Array.isArray(list)) || [];
  return groups.filter((group) => group && typeof group === 'object' && group.id);
}

function maxDeckPages() {
  const pages = state.config && state.config.deck && Array.isArray(state.config.deck.pages)
    ? state.config.deck.pages.length
    : 8;
  return Math.max(1, Math.min(8, Number(pages) || 8));
}

function normalizePage(value) {
  const page = Math.round(Number(value));
  if (!Number.isFinite(page)) return 1;
  return Math.max(1, Math.min(maxDeckPages(), page));
}

function devicePageState(device) {
  const info = device && device.state && typeof device.state === 'object' ? device.state : {};
  const read = (key) => {
    const direct = device ? device[key] : undefined;
    if (direct !== undefined && direct !== null && direct !== '') return direct;
    return info[key];
  };
  const page = Math.round(Number(read('page')));
  const pages = Math.round(Number(read('pages')));
  const batteryRaw = read('battery');
  const battery = batteryRaw === null || batteryRaw === undefined || batteryRaw === ''
    ? null
    : (Number.isFinite(Number(batteryRaw)) ? Math.max(0, Math.min(100, Math.round(Number(batteryRaw)))) : null);
  return {
    page: Number.isFinite(page) && page > 0 ? page : 0,
    pages: Number.isFinite(pages) && pages > 0 ? pages : 0,
    mode: String(read('mode') || 'deck'),
    overlay: String(read('overlay') || 'none'),
    battery,
    charging: read('charging') === true,
    online: device ? device.online === true : false
  };
}

function applyBridgeSnapshot(result) {
  if (!result || typeof result !== 'object') return;
  if (result.config) state.config = result.config;
  if (result.bridge) state.bridge = result.bridge;
  else if (state.bridge && Array.isArray(result.deviceGroups)) state.bridge.deviceGroups = result.deviceGroups;
  else if (state.bridge && Array.isArray(result.groups)) state.bridge.deviceGroups = result.groups;
  if (state.bridge && result.group && result.group.id) {
    const list = Array.isArray(state.bridge.deviceGroups) ? state.bridge.deviceGroups : [];
    const index = list.findIndex((entry) => entry && entry.id === result.group.id);
    if (index >= 0) list[index] = { ...list[index], ...result.group };
    else list.push(result.group);
    state.bridge.deviceGroups = list;
  }
}

async function sendPageToTarget(target, page, label) {
  if (!api || typeof api.sendPageTo !== 'function') {
    toast('Seitenwechsel', 'Diese Bridge unterstützt noch keine Multi-Vita-Seitenwechsel.', 'warn', 5000);
    return false;
  }
  // Die Brücke erwartet 0-basierte Seiten (0-7); die Anzeige ist 1-basiert.
  const displayPage = normalizePage(page);
  try {
    const result = await api.sendPageTo({ target, page: displayPage - 1 });
    if (result && result.ok === false) {
      toast('Seitenwechsel', result.error || 'Seite konnte nicht gesendet werden.', 'error', 5000);
      return false;
    }
    applyBridgeSnapshot(result);
    if (label) toast('Seitenwechsel', `${label} · Seite ${displayPage}`, 'success', 1600);
    return true;
  } catch (error) {
    toast('Seitenwechsel', (error && error.message) || 'Seite konnte nicht gesendet werden.', 'error', 5000);
    return false;
  }
}

function renderMultiVita() {
  const grid = $('#multi-vita-grid');
  const tag = $('#multi-vita-online');
  const pageInput = $('#multi-vita-page');
  const groupSelect = $('#multi-vita-group');
  const apiReady = Boolean(api && typeof api.sendPageTo === 'function');
  const pages = maxDeckPages();
  const devices = bridgeDeviceList();
  const online = devices.filter((device) => devicePageState(device).online).length;
  if (pageInput) {
    pageInput.max = String(pages);
    if (document.activeElement !== pageInput) pageInput.value = String(normalizePage(pageInput.value));
    pageInput.disabled = !apiReady || !devices.length;
    pageInput.title = apiReady ? 'Zielseite für „An alle“ und Gruppen' : 'Ältere Bridge ohne sendPageTo';
  }
  const allButton = $('#btn-multi-vita-all');
  if (allButton) {
    allButton.disabled = !apiReady || !devices.length;
    allButton.title = apiReady ? 'Zielseite an alle Vitas senden' : 'Ältere Bridge ohne sendPageTo';
  }
  if (tag) {
    tag.textContent = `${online}/${devices.length}`;
    tag.className = `tag ${online ? 'on' : 'off'}`;
  }

  const groups = deviceGroupList();
  if (groupSelect && document.activeElement !== groupSelect) {
    const selected = groupSelect.value;
    groupSelect.replaceChildren(...(groups.length
      ? groups.map((group) => el('option', { value: group.id }, String(group.name || group.id)))
      : [el('option', { value: '' }, 'Keine Gruppen')]));
    groupSelect.disabled = !groups.length || !apiReady || !devices.length;
    if (groups.some((group) => group.id === selected)) groupSelect.value = selected;
    else if (groups.length) groupSelect.value = groups[0].id;
  }
  const groupButton = $('#btn-multi-vita-group');
  if (groupButton) {
    const chosen = groups.find((group) => groupSelect && group.id === groupSelect.value);
    const hasDevices = Boolean(chosen && Array.isArray(chosen.deviceIds) && chosen.deviceIds.length);
    groupButton.disabled = !apiReady || !hasDevices;
    groupButton.title = !groups.length
      ? 'Zuerst eine Gruppe anlegen'
      : (hasDevices ? 'Zielseite an die gewählte Gruppe senden' : 'Die gewählte Gruppe enthält keine Geräte');
  }
  if (!grid) return;
  if (!devices.length) {
    grid.replaceChildren(el('div', {
      class: 'empty-state',
      text: 'Noch keine Vitas gekoppelt. Sobald eine Vita verbunden ist, erscheint hier ihre Kachel.'
    }));
    return;
  }
  grid.replaceChildren(...devices.map((device) => multiVitaTile(device, apiReady)));
}

function multiVitaTile(device, apiReady) {
  const info = devicePageState(device);
  const name = String(device.name || 'PS Vita');
  const canStep = apiReady && info.online && info.page > 0;
  const canPrev = canStep && info.page > 1;
  const canNext = canStep && (info.pages <= 0 || info.page < info.pages);
  const meta = [
    info.page ? `Seite ${info.page}${info.pages ? `/${info.pages}` : ''}` : 'Seite —',
    info.battery == null ? 'Akku —' : `Akku ${info.battery}%${info.charging ? ' ⚡' : ''}`,
    `${info.mode || 'deck'}${info.overlay && info.overlay !== 'none' ? ` · ${info.overlay}` : ''}`
  ];
  return el('div', { class: `multi-vita-tile ${info.online ? '' : 'is-offline'}` }, [
    el('div', { class: 'multi-vita-tile-head' }, [
      el('span', { class: `client-dot ${info.online ? 'on' : ''}` }),
      el('strong', { text: name, title: name }),
      el('span', { class: 'multi-vita-state', text: info.online ? 'online' : 'offline' })
    ]),
    el('div', { class: 'multi-vita-meta' }, meta.map((text) => el('span', { text }))),
    el('div', { class: 'button-row multi-vita-tile-actions' }, [
      el('button', {
        type: 'button',
        class: 'ghost small',
        text: '‹ Seite',
        disabled: !canPrev,
        title: canPrev ? 'Eine Seite zurück' : 'Nicht verfügbar',
        onclick: () => sendPageToTarget(device.id, info.page - 1, name).then(() => renderMultiVita())
      }),
      el('button', {
        type: 'button',
        class: 'ghost small',
        text: 'Seite ›',
        disabled: !canNext,
        title: canNext ? 'Eine Seite vor' : 'Nicht verfügbar',
        onclick: () => sendPageToTarget(device.id, info.page + 1, name).then(() => renderMultiVita())
      })
    ])
  ]);
}

function sendPageToAll() {
  const input = $('#multi-vita-page');
  return sendPageToTarget('all', input ? input.value : 1, 'Alle Vitas');
}

function sendPageToSelectedGroup() {
  const select = $('#multi-vita-group');
  const id = select ? select.value : '';
  if (!id) {
    toast('Seitenwechsel', 'Keine Gerätegruppe ausgewählt.', 'warn', 3000);
    return;
  }
  const group = deviceGroupList().find((entry) => entry.id === id);
  const input = $('#multi-vita-page');
  const page = normalizePage(input ? input.value : 1);
  sendPageToTarget(`group:${id}`, page, group ? String(group.name || 'Gruppe') : 'Gruppe')
    .then(() => renderMultiVita());
}

function deviceGroupsBusy() {
  const container = $('#device-group-list');
  const active = document.activeElement;
  return Boolean(container && active && container.contains(active) &&
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName));
}

function renderDeviceGroups() {
  const container = $('#device-group-list');
  if (!container) return;
  const apiReady = Boolean(api && typeof api.saveDeviceGroup === 'function');
  const addButton = $('#btn-group-add');
  if (addButton) {
    addButton.disabled = !apiReady;
    addButton.title = apiReady ? 'Neue Gerätegruppe anlegen' : 'Ältere Bridge ohne Gruppen-API';
  }
  const groups = deviceGroupList();
  if (!groups.length) {
    container.replaceChildren(el('div', {
      class: 'empty-state',
      text: 'Noch keine Gruppen. „+ Gruppe“ legt eine an, danach Geräte auswählen.'
    }));
    return;
  }
  const devices = bridgeDeviceList();
  container.replaceChildren(...groups.map((group) => deviceGroupRow(group, devices)));
}

function deviceGroupRow(group, devices) {
  const apiReady = Boolean(api && typeof api.sendPageTo === 'function');
  const canSave = Boolean(api && typeof api.saveDeviceGroup === 'function');
  const canDelete = Boolean(api && typeof api.deleteDeviceGroup === 'function');
  const selected = new Set((Array.isArray(group.deviceIds) ? group.deviceIds : []).map(String));
  const draftPage = groupPageDrafts.get(String(group.id)) || '1';
  const selectedOptions = devices
    .filter((device) => selected.has(String(device.id)))
    .map((device) => device.id);
  const hasDevices = selectedOptions.length > 0;
  return el('div', { class: 'device-group-row', dataset: { groupId: String(group.id) } }, [
    el('div', { class: 'device-group-main' }, [
      el('input', {
        type: 'text',
        class: 'device-group-name',
        value: String(group.name || ''),
        maxlength: '32',
        'aria-label': 'Gruppenname',
        disabled: !canSave,
        onchange: (event) => { saveDeviceGroupPatch(group, { name: event.target.value }); }
      }),
      el('select', {
        class: 'device-group-devices',
        multiple: true,
        size: Math.min(4, Math.max(2, devices.length || 2)),
        'aria-label': 'Geräte der Gruppe',
        disabled: !canSave || !devices.length,
        onchange: (event) => {
          saveDeviceGroupPatch(group, { deviceIds: [...event.target.selectedOptions].map((option) => option.value) });
        }
      }, devices.length
        ? devices.map((device) => el('option', {
          value: device.id,
          selected: selectedOptions.includes(device.id)
        }, `${String(device.name || 'PS Vita')}${devicePageState(device).online ? '' : ' (offline)'}`))
        : [el('option', { value: '', disabled: true }, 'Keine Geräte gekoppelt')])
    ]),
    el('div', { class: 'device-group-actions' }, [
      el('label', { class: 'device-group-page-label' }, [
        'Seite',
        el('input', {
          type: 'number',
          class: 'device-group-page',
          min: '1',
          max: String(maxDeckPages()),
          value: String(normalizePage(draftPage)),
          'aria-label': `Zielseite für ${group.name || 'Gruppe'}`,
          disabled: !hasDevices,
          oninput: (event) => { groupPageDrafts.set(String(group.id), event.target.value); }
        })
      ]),
      el('button', {
        type: 'button',
        class: 'secondary small',
        text: 'Gruppe senden',
        disabled: !apiReady || !hasDevices,
        title: hasDevices ? 'Zielseite an diese Gruppe senden' : 'Zuerst Geräte in der Gruppe auswählen',
        onclick: () => sendPageToTarget(
          `group:${group.id}`,
          groupPageDrafts.get(String(group.id)) || draftPage,
          String(group.name || 'Gruppe')
        )
      }),
      el('button', {
        type: 'button',
        class: 'ghost small danger-text',
        text: 'Löschen',
        disabled: !canDelete,
        onclick: () => removeDeviceGroup(group)
      })
    ])
  ]);
}

async function saveDeviceGroupPatch(group, patch) {
  if (!api || typeof api.saveDeviceGroup !== 'function') {
    toast('Gerätegruppe', 'Diese Bridge unterstützt noch keine Gerätegruppen.', 'warn', 5000);
    return false;
  }
  const next = {
    id: String(group.id),
    name: String(patch.name !== undefined ? patch.name : group.name || '').trim().slice(0, 32),
    deviceIds: (patch.deviceIds !== undefined ? patch.deviceIds : group.deviceIds || []).map(String).slice(0, 64)
  };
  if (!next.name) {
    toast('Gerätegruppe', 'Der Gruppenname darf nicht leer sein.', 'warn', 3000);
    renderDeviceGroups();
    return false;
  }
  try {
    const result = await api.saveDeviceGroup(next);
    if (result && result.ok === false) {
      toast('Gerätegruppe', result.error || 'Gruppe konnte nicht gespeichert werden.', 'error', 5000);
      renderDeviceGroups();
      return false;
    }
    applyBridgeSnapshot(result);
    if (state.bridge && (!result || (!result.bridge && !result.deviceGroups && !result.groups && !result.group))) {
      const list = Array.isArray(state.bridge.deviceGroups) ? state.bridge.deviceGroups : [];
      const index = list.findIndex((entry) => entry && entry.id === next.id);
      if (index >= 0) list[index] = { ...list[index], ...next };
      else list.push(next);
      state.bridge.deviceGroups = list;
    }
    renderDeviceGroups();
    renderMultiVita();
    return true;
  } catch (error) {
    toast('Gerätegruppe', (error && error.message) || 'Gruppe konnte nicht gespeichert werden.', 'error', 5000);
    renderDeviceGroups();
    return false;
  }
}

async function createDeviceGroup() {
  if (!api || typeof api.saveDeviceGroup !== 'function') {
    toast('Gerätegruppe', 'Diese Bridge unterstützt noch keine Gerätegruppen.', 'warn', 5000);
    return;
  }
  const groups = deviceGroupList();
  const next = {
    id: `group_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: `Gruppe ${groups.length + 1}`,
    deviceIds: []
  };
  const saved = await saveDeviceGroupPatch(next, {});
  if (saved) toast('Gerätegruppe', `„${next.name}“ angelegt.`, 'success', 2500);
}

async function removeDeviceGroup(group) {
  if (!api || typeof api.deleteDeviceGroup !== 'function') {
    toast('Gerätegruppe', 'Diese Bridge unterstützt noch keine Gerätegruppen.', 'warn', 5000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Gerätegruppe löschen?',
    message: `„${group.name || group.id}“ wird entfernt. Die Vitas bleiben gekoppelt und behalten ihre Seite.`,
    confirmLabel: 'Löschen'
  });
  if (!confirmed) return;
  try {
    const result = await api.deleteDeviceGroup(group.id);
    if (result && result.ok === false) {
      toast('Gerätegruppe', result.error || 'Gruppe konnte nicht gelöscht werden.', 'error', 5000);
      return;
    }
    applyBridgeSnapshot(result);
    if (state.bridge && (!result || (!result.bridge && !result.deviceGroups && !result.groups))) {
      state.bridge.deviceGroups = deviceGroupList().filter((entry) => entry.id !== group.id);
    }
    groupPageDrafts.delete(String(group.id));
    renderDeviceGroups();
    renderMultiVita();
    toast('Gerätegruppe', 'Gruppe gelöscht.', 'success', 2500);
  } catch (error) {
    toast('Gerätegruppe', (error && error.message) || 'Gruppe konnte nicht gelöscht werden.', 'error', 5000);
  }
}

function webhookCounts() {
  const queueRaw = state.bridge ? state.bridge.webhookQueue : undefined;
  const deadRaw = state.bridge ? state.bridge.webhookDead : undefined;
  const known = queueRaw !== undefined || deadRaw !== undefined;
  return {
    known,
    queue: Math.max(0, Math.round(Number(queueRaw) || 0)),
    dead: Math.max(0, Math.round(Number(deadRaw) || 0))
  };
}

function renderWebhookQueue() {
  const text = $('#webhook-queue-text');
  const retry = $('#btn-webhook-retry');
  const clear = $('#btn-webhook-clear');
  if (!text && !retry && !clear) return;
  const counts = webhookCounts();
  const canRetry = Boolean(api && typeof api.retryWebhooks === 'function');
  const canClear = Boolean(api && typeof api.clearWebhookDead === 'function');
  if (text) {
    text.textContent = counts.known
      ? `Webhook-Queue: ${counts.queue} offen · ${counts.dead} tot`
      : 'Webhook-Queue: nicht verfügbar (ältere Bridge)';
  }
  if (retry) {
    retry.disabled = !counts.known || !canRetry || counts.dead <= 0;
    retry.title = !canRetry
      ? 'Ältere Bridge ohne Webhook-API'
      : (counts.dead > 0 ? 'Tote Webhooks erneut einreihen' : 'Keine toten Webhooks');
  }
  if (clear) {
    clear.disabled = !counts.known || !canClear || counts.dead <= 0;
    clear.title = !canClear
      ? 'Ältere Bridge ohne Webhook-API'
      : (counts.dead > 0 ? 'Tote Webhooks endgültig entfernen' : 'Keine toten Webhooks');
  }
}

async function retryDeadWebhooks() {
  if (!api || typeof api.retryWebhooks !== 'function') {
    toast('Webhooks', 'Diese Bridge unterstützt keine Webhook-Warteschlange.', 'warn', 5000);
    return;
  }
  try {
    const result = await api.retryWebhooks();
    if (result && result.ok === false) {
      toast('Webhooks', result.error || 'Tote Webhooks konnten nicht erneut eingereiht werden.', 'error', 5000);
      return;
    }
    applyBridgeSnapshot(result);
    renderWebhookQueue();
    const retried = result && Number.isFinite(Number(result.retried)) ? Number(result.retried) : null;
    toast('Webhooks', retried != null
      ? `${retried} tote Webhooks erneut eingereiht.`
      : 'Tote Webhooks erneut eingereiht.', 'success', 3500);
  } catch (error) {
    toast('Webhooks', (error && error.message) || 'Tote Webhooks konnten nicht erneut eingereiht werden.', 'error', 5000);
  }
}

async function clearDeadWebhooks() {
  if (!api || typeof api.clearWebhookDead !== 'function') {
    toast('Webhooks', 'Diese Bridge unterstützt keine Webhook-Warteschlange.', 'warn', 5000);
    return;
  }
  try {
    const result = await api.clearWebhookDead();
    if (result && result.ok === false) {
      toast('Webhooks', result.error || 'Tote Webhooks konnten nicht geleert werden.', 'error', 5000);
      return;
    }
    applyBridgeSnapshot(result);
    renderWebhookQueue();
    const removed = result && Number.isFinite(Number(result.removed)) ? Number(result.removed) : null;
    toast('Webhooks', removed != null
      ? `${removed} tote Webhooks entfernt.`
      : 'Tote Webhooks entfernt.', 'success', 3500);
  } catch (error) {
    toast('Webhooks', (error && error.message) || 'Tote Webhooks konnten nicht geleert werden.', 'error', 5000);
  }
}

function wireDeviceControls() {
  if ($('#btn-multi-vita-all')) $('#btn-multi-vita-all').addEventListener('click', () => sendPageToAll());
  if ($('#btn-multi-vita-group')) $('#btn-multi-vita-group').addEventListener('click', sendPageToSelectedGroup);
  if ($('#btn-group-add')) $('#btn-group-add').addEventListener('click', () => createDeviceGroup());
  if ($('#btn-webhook-retry')) $('#btn-webhook-retry').addEventListener('click', () => retryDeadWebhooks());
  if ($('#btn-webhook-clear')) $('#btn-webhook-clear').addEventListener('click', () => clearDeadWebhooks());
  if ($('#multi-vita-page')) {
    $('#multi-vita-page').addEventListener('change', (event) => {
      event.target.value = String(normalizePage(event.target.value));
    });
  }
}

function renderDoctor() {
  const summary = $('#doctor-summary');
  const list = $('#doctor-list');
  if (!summary || !list) return;
  applyBackupRetentionInputs();
  renderAuditStatus();
  if (!state.doctor) {
    summary.className = 'doctor-summary';
    summary.textContent = 'Noch nicht geprüft. „Alles prüfen“ startet den Selbsttest.';
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Brücke, API, Zeit, VPK, Firewall und Backups werden geprüft.' }));
    return;
  }
  const result = state.doctor;
  summary.className = `doctor-summary ${result.status || ''}`;
  const ok = result.checks.filter((check) => check.status === 'ok').length;
  const warn = result.checks.filter((check) => check.status === 'warn').length;
  const fail = result.checks.filter((check) => check.status === 'fail').length;
  summary.textContent = `${ok} OK · ${warn} Warnung(en) · ${fail} Fehler · ${formatTime(result.at)}`;
  const latencyHistory = (state.bridge && state.bridge.metrics && state.bridge.metrics.d2 &&
    Array.isArray(state.bridge.metrics.d2.latencyHistory)) ? state.bridge.metrics.d2.latencyHistory : [];
  if (latencyHistory.length >= 2) {
    const width = 120;
    const height = 26;
    const max = Math.max(1, ...latencyHistory.map((entry) => Number(entry.ms) || 0));
    const points = latencyHistory.map((entry, index) => {
      const x = (index / Math.max(1, latencyHistory.length - 1)) * width;
      const y = height - 2 - ((Number(entry.ms) || 0) / max) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const last = Number(latencyHistory[latencyHistory.length - 1].ms) || 0;
    summary.append(el('span', {
      class: 'latency-spark',
      title: `Tool-Latenz: ${last} ms (max. ${max} ms)`,
      html: `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`
    }));
  }
  const fixLabels = {
    'bridge:start': 'Brücke starten',
    'doctor:connection': 'Verbindung öffnen',
    'doctor:network': 'Netzwerk prüfen',
    'doctor:clock': 'Zeitabgleich',
    'doctor:vpk': 'VPK anzeigen',
    'doctor:data': 'Datenordner',
    'doctor:logs': 'Protokoll',
    'doctor:backups': 'Backups',
    'doctor:firewall': 'Firewall anlegen',
    'doctor:update': 'Updates'
  };
  list.replaceChildren(...result.checks.map((check) => {
    const fix = check.fix ? el('button', {
      class: 'ghost small doctor-fix',
      text: fixLabels[check.fix] || 'Beheben',
      onclick: () => runDoctorFix(check.fix)
    }) : null;
    return el('div', { class: 'doctor-check' }, [
      el('span', { class: `doctor-dot ${check.status}` }),
      el('strong', { text: check.label }),
      el('span', { text: check.detail }),
      fix
    ]);
  }));
  const endpoints = state.bridge && state.bridge.metrics && state.bridge.metrics.d2
    ? state.bridge.metrics.d2.endpoints || []
    : [];
  if (endpoints.length) {
    list.append(el('div', { class: 'endpoint-stats' }, [
      el('div', { class: 'endpoint-head', text: 'Tool-Endpunkte (Ø / max, Aufrufe)' }),
      ...endpoints.map((entry) => el('div', { class: 'endpoint-row' }, [
        el('span', { class: 'endpoint-path', text: entry.path }),
        el('span', { text: `${entry.avg} / ${entry.max} ms · ${entry.count}×` })
      ]))
    ]));
  }
  renderBackups();
}

async function runDoctorChecks() {
  const button = $('#btn-doctor-run');
  if (button) {
    button.disabled = true;
    button.textContent = 'Prüfe …';
  }
  try {
    state.doctor = await api.doctor();
    renderDoctor();
    toast('Doctor', state.doctor.status === 'ok' ? 'Alles in Ordnung.' : 'Prüfung abgeschlossen – Details ansehen.', state.doctor.status === 'ok' ? 'success' : 'warn', 3500);
  } catch (error) {
    toast('Doctor fehlgeschlagen', error.message, 'error', 5000);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Alles prüfen';
    }
  }
}

async function runDoctorFix(fix) {
  if (!fix) return;
  if (fix === 'bridge:start') {
    const result = await api.bridgeStart();
    state.bridge = result;
    renderConnection();
    toast('Brücke', result.running ? `Port ${result.port}` : 'Start fehlgeschlagen.', result.running ? 'success' : 'error');
    return;
  }
  if (fix === 'doctor:connection') { setView('connection'); return; }
  if (fix === 'doctor:network') {
    toast('Netzwerk', 'PC und Vita müssen im selben LAN sein. Firewall für TCP 7374 und UDP 7375 freigeben.', 'info', 6000);
    return;
  }
  if (fix === 'doctor:clock') {
    toast('Zeitabgleich', 'Die Vita übernimmt die PC-Zeit beim nächsten Statusabruf automatisch. Bei großen Abweichungen die Vita neu starten.', 'info', 6000);
    return;
  }
  if (fix === 'doctor:vpk') { await api.openVpk(); return; }
  if (fix === 'doctor:data') { await api.openDataDir(); return; }
  if (fix === 'doctor:logs') { setView('logs'); return; }
  if (fix === 'doctor:backups') { await loadBackups(); return; }
  if (fix === 'doctor:firewall') {
    const result = await api.firewallAdd();
    toast('Firewall', result.ok ? 'UAC-Dialog bestätigen.' : (result.error || 'Regel konnte nicht angelegt werden.'), result.ok ? 'info' : 'error', 6000);
    return;
  }
  if (fix === 'doctor:update') { setView('connection'); return; }
}

function clampBackupRetention(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function applyBackupRetentionInputs() {
  if (!state.config) return;
  const ui = state.config.ui || {};
  const count = clampBackupRetention(ui.backupCount, 1, 50, 20);
  const days = clampBackupRetention(ui.backupDays, 1, 365, 30);
  ['#backup-count', '#backup-count-doctor'].forEach((selector) => {
    const node = $(selector);
    if (node) node.value = String(count);
  });
  ['#backup-days', '#backup-days-doctor'].forEach((selector) => {
    const node = $(selector);
    if (node) node.value = String(days);
  });
}

function setBackupRetention(key, rawValue, min, max, fallback) {
  if (!state.config) return;
  if (!state.config.ui) state.config.ui = {};
  state.config.ui[key] = clampBackupRetention(rawValue, min, max, fallback);
  applyBackupRetentionInputs();
  scheduleSave();
}

function wireBackupRetention() {
  ['#backup-count', '#backup-count-doctor'].forEach((selector) => {
    const node = $(selector);
    if (node) node.addEventListener('change', (event) => setBackupRetention('backupCount', event.target.value, 1, 50, 20));
  });
  ['#backup-days', '#backup-days-doctor'].forEach((selector) => {
    const node = $(selector);
    if (node) node.addEventListener('change', (event) => setBackupRetention('backupDays', event.target.value, 1, 365, 30));
  });
}

async function loadBackups() {
  const result = await api.listBackups();
  if (result && result.ok) {
    state.backups = { deck: result.deck || [], config: result.config || [] };
  }
  renderBackups();
}

function renderBackups() {
  const deckList = $('#backup-deck-list');
  const configList = $('#backup-config-list');
  if (!deckList || !configList) return;
  const makeRow = (entry, kind) => el('div', { class: 'backup-row' }, [
    el('div', { class: 'backup-label' }, [
      el('span', { text: `${formatDateTime(entry.at)} · ${Math.round(entry.size / 1024)} KB` }),
      entry.encrypted ? el('span', { class: 'backup-encrypted', text: 'verschlüsselt' }) : null
    ]),
    kind === 'deck' ? el('button', {
      class: 'ghost small',
      text: 'Seite übernehmen',
      onclick: async () => {
        const preview = await api.readBackup({ kind: 'deck', name: entry.name });
        const pages = preview && preview.ok && Array.isArray(preview.data.pages) ? preview.data.pages : [];
        if (!pages.length) {
          toast('Wiederherstellung fehlgeschlagen', 'Sicherung enthält keine Seiten.', 'error');
          return;
        }
        const answer = window.prompt(`Seite aus der Sicherung wählen (1–${pages.length}):`, '1');
        const index = Math.max(1, Math.min(pages.length, Number(answer) || 0)) - 1;
        if (!Number.isFinite(Number(answer)) || Number(answer) < 1) return;
        const target = state.config.deck.pages[state.selectedPage];
        if (!target) return;
        const confirmed = await askConfirm({
          title: 'Seite aus Sicherung übernehmen?',
          message: `Die aktuelle Seite „${target.name}“ wird durch „${pages[index].name}“ aus der Sicherung ersetzt. Das restliche Deck bleibt unverändert.`,
          confirmLabel: 'Übernehmen'
        });
        if (!confirmed) return;
        const page = clone(pages[index]);
        page.id = `page_restore_${Date.now().toString(36)}`;
        state.config.deck.pages[state.selectedPage] = page;
        state.selectedButton = 0;
        state.selectedTiles.clear();
        pushHistory('Seite aus Sicherung');
        scheduleSave();
        renderEditor();
        toast('Seite eingefügt', `${page.name} · aus Sicherung`, 'success', 2600);
      }
    }) : null,
    kind === 'deck' ? el('button', {
      class: 'ghost small',
      text: 'Taste übernehmen',
      onclick: async () => {
        const preview = await api.readBackup({ kind: 'deck', name: entry.name });
        const pages = preview && preview.ok && Array.isArray(preview.data.pages) ? preview.data.pages : [];
        if (!pages.length) {
          toast('Wiederherstellung fehlgeschlagen', 'Sicherung enthält keine Seiten.', 'error');
          return;
        }
        const answer = window.prompt(`Seite:Taste aus der Sicherung (z. B. 2:3), Seite 1–${pages.length}:`, '1:1');
        if (!answer) return;
        const [pageNumber, buttonNumber] = String(answer).split(':').map((value) => Number(value));
        const pageIndex = Math.max(1, Math.min(pages.length, pageNumber || 0)) - 1;
        const page = pages[pageIndex];
        const buttons = page && Array.isArray(page.buttons) ? page.buttons : [];
        const buttonIndex = Math.max(1, Math.min(buttons.length, buttonNumber || 0)) - 1;
        if (!pageNumber || !buttonNumber || !buttons[buttonIndex]) {
          toast('Wiederherstellung fehlgeschlagen', 'Seite:Taste ungültig.', 'error');
          return;
        }
        const current = state.config.deck.pages[state.selectedPage];
        if (!current || !current.buttons[state.selectedButton]) return;
        const confirmed = await askConfirm({
          title: 'Taste aus Sicherung übernehmen?',
          message: `Die Taste ${state.selectedButton + 1} auf „${current.name}“ wird durch Taste ${buttonIndex + 1} von „${page.name}“ ersetzt.`,
          confirmLabel: 'Übernehmen'
        });
        if (!confirmed) return;
        const replacement = clone(buttons[buttonIndex]);
        replacement.id = `b_restore_${Date.now().toString(36)}`;
        current.buttons[state.selectedButton] = replacement;
        state.selectedTiles.clear();
        state.selectedTiles.add(state.selectedButton);
        pushHistory('Taste aus Sicherung');
        scheduleSave();
        renderEditor();
        toast('Taste eingefügt', replacement.label || 'aus Sicherung', 'success', 2400);
      }
    }) : null,
    el('button', {
      class: 'ghost small',
      text: 'Wiederherstellen',
      onclick: async () => {
        let diffText = '';
        let encrypted = entry.encrypted === true;
        const preview = typeof api.previewBackup === 'function'
          ? await api.previewBackup({ kind, name: entry.name })
          : await api.readBackup({ kind, name: entry.name });
        if (preview && preview.ok) {
          encrypted = preview.encrypted === true || encrypted;
          if (kind === 'deck') {
            const backupDeck = preview.data || {};
            const current = state.config.deck;
            const pages = Array.isArray(backupDeck.pages) ? backupDeck.pages : [];
            const backupButtons = pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
            const currentButtons = (current.pages || []).reduce((sum, page) => sum + (page.buttons || []).length, 0);
            let changed = 0;
            const length = Math.min(pages.length, (current.pages || []).length);
            for (let page = 0; page < length; page += 1) {
              for (let index = 0; index < 8; index += 1) {
                if (!deepEqual(pages[page].buttons[index], current.pages[page].buttons[index])) changed += 1;
              }
            }
            diffText = `Sicherung: ${pages.length} Seiten / ${backupButtons} Tasten. Aktuell: ${current.pages.length} Seiten / ${currentButtons} Tasten. ${changed} Taste(n) unterscheiden sich auf gemeinsamen Seiten.`;
          } else {
            const summary = preview.summary || {};
            const profiles = Number(summary.profiles) || (preview.data && Array.isArray(preview.data.profiles) ? preview.data.profiles.length : 0);
            const pages = Number(summary.pages) || (preview.data && preview.data.deck && Array.isArray(preview.data.deck.pages) ? preview.data.deck.pages.length : 0);
            const buttons = Number(summary.buttons) || 0;
            diffText = `Snapshot: ${profiles} Profil(e), ${pages} Seite(n) / ${buttons} Taste(n)${summary.title ? ` · „${summary.title}“` : ''}.`;
          }
        } else if (preview && preview.error) {
          diffText = `Vorschau nicht verfügbar: ${preview.error}`;
        }
        if (encrypted) diffText = `${diffText}${diffText ? '\n\n' : ''}Verschlüsselte Sicherung – die Vorschau wurde mit dem App-Schlüssel geprüft.`;
        const confirmed = await askConfirm({
          title: kind === 'config' ? 'Konfiguration wiederherstellen?' : 'Deck wiederherstellen?',
          message: kind === 'config'
            ? `Die aktuelle Konfiguration wird durch diesen Snapshot ersetzt. Die Brücke startet bei Bedarf neu.${diffText ? `\n\n${diffText}` : ''}`
            : `Das aktuelle Deck wird durch diese Sicherung ersetzt. Eine neue Sicherung wird vorher angelegt.${diffText ? `\n\n${diffText}` : ''}`,
          confirmLabel: 'Wiederherstellen'
        });
        if (!confirmed) return;
        if (kind === 'config') {
          const result = await api.restoreConfigBackup(entry.name);
          if (result.ok) {
            state.config = result.config;
            state.bridge = result.bridge || state.bridge;
            applyUiPreferences();
            renderConnection();
            renderDashboard();
            toast('Konfiguration wiederhergestellt', entry.name, 'success', 4000);
          } else {
            toast('Wiederherstellung fehlgeschlagen', result.error || '', 'error');
          }
          return;
        }
        if (state.config) await api.backupDeck(state.config.deck);
        const result = await api.restoreDeckBackup(entry.name);
        if (result.ok) {
          state.config.deck = result.deck;
          state.selectedPage = 0;
          state.selectedButton = 0;
          state.selectedTiles.clear();
          state.selectedTiles.add(0);
          pushHistory('Deck-Sicherung');
          scheduleSave();
          renderEditor();
          toast('Deck wiederhergestellt', result.file || entry.name, 'success', 4000);
        } else {
          toast('Wiederherstellung fehlgeschlagen', result.error || '', 'error');
        }
      }
    })
  ]);
  deckList.replaceChildren(...(state.backups.deck.length
    ? state.backups.deck.slice(0, 20).map((entry) => makeRow(entry, 'deck'))
    : [el('div', { class: 'empty-state', text: 'Noch keine Deck-Sicherungen.' })]));
  configList.replaceChildren(...(state.backups.config.length
    ? state.backups.config.slice(0, 20).map((entry) => makeRow(entry, 'config'))
    : [el('div', { class: 'empty-state', text: 'Noch keine Konfigurations-Snapshots.' })]));
}

function nextScheduleClient(schedule, from = Date.now()) {
  const date = new Date(from);
  const [hour, minute] = String(schedule.time || '18:00').split(':').map((value) => Number(value) || 0);
  if (schedule.kind === 'reset') {
    const known = state.statusData && state.statusData.cards ? Number(state.statusData.cards.weeklyResetAt) || 0 : 0;
    if (known > from) return known + 60000;
    const next = new Date(from);
    next.setUTCHours(17, 0, 0, 0);
    const days = (2 - next.getUTCDay() + 7) % 7 || 7;
    next.setUTCDate(next.getUTCDate() + days);
    return next.getTime() + 60000;
  }
  if (schedule.kind === 'weekly') {
    const candidate = new Date(from);
    candidate.setHours(hour, minute, 0, 0);
    let diff = (Number(schedule.weekday) - candidate.getDay() + 7) % 7;
    if (diff === 0 && candidate.getTime() <= from) diff = 7;
    candidate.setDate(candidate.getDate() + diff);
    return candidate.getTime();
  }
  const candidate = new Date(from);
  candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() <= from) candidate.setDate(candidate.getDate() + 1);
  return candidate.getTime();
}

let editingScheduleId = null;

function resetScheduleForm() {
  editingScheduleId = null;
  $('#schedule-name').value = '';
  $('#schedule-time').value = '18:00';
  $('#btn-schedule-add').textContent = 'Hinzufügen';
  $('#btn-schedule-cancel').hidden = true;
}

function renderSchedules() {
  const container = $('#schedule-list');
  if (!container || !state.config) return;
  const schedules = state.config.schedules || [];
  if (!schedules.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Zeitpläne. Rechts Name, Aktion und Zeit wählen.' }));
    return;
  }
  const actionLabels = {
    digest: 'Weekly-Digest',
    refresh: 'Caches leeren',
    'refresh-inventory': 'Inventar',
    'refresh-wishlist': 'Wunschliste',
    'collect-postmaster': 'Poststelle'
  };
  const conditionLabels = {
    always: 'immer',
    online: 'nur online',
    postmaster: 'Postfach ≥ 18',
    xur: 'nur wenn Xûr da',
    checklist: 'nur bei offener Checkliste'
  };
  container.replaceChildren(...schedules.map((schedule) => el('div', { class: 'schedule-row' }, [
    el('label', { class: 'switch' }, [
      el('input', {
        type: 'checkbox',
        checked: schedule.enabled !== false,
        onchange: (event) => {
          schedule.enabled = event.target.checked;
          pushHistory('Zeitplan ändern');
          scheduleSave();
          renderSchedules();
        }
      }),
      el('span')
    ]),
    el('div', { class: 'schedule-main' }, [
      el('strong', { text: schedule.name }),
      el('span', {
        text: `${actionLabels[schedule.action] || schedule.action} · ${schedule.kind === 'weekly'
          ? `wöchentlich ${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][schedule.weekday] || ''} ${schedule.time}`
          : schedule.kind === 'reset' ? 'beim Weekly-Reset' : `täglich ${schedule.time}`} · ${conditionLabels[schedule.condition] || 'immer'}`
      }),
      schedule.history && schedule.history.length
        ? el('details', { class: 'schedule-history' }, [
          el('summary', { text: `${schedule.history.length} Lauf/Läufe` }),
          ...schedule.history.slice(-5).reverse().map((run) => el('div', {
            class: `schedule-run ${run.ok ? 'ok' : 'err'}`,
            text: `${formatDateTime(run.at)} · ${run.ok ? 'OK' : 'Fehler'}${run.message ? ` · ${run.message}` : ''}`
          }))
        ])
        : null
    ]),
    el('div', { class: 'schedule-meta' }, [
      el('span', { text: schedule.lastRun ? `zuletzt ${formatDateTime(schedule.lastRun)}${schedule.lastStatus === 'error' ? ' · Fehler' : ''}` : 'noch nie' }),
      el('strong', { text: schedule.enabled === false ? 'Pausiert' : `nächster ${formatDateTime(nextScheduleClient(schedule))}` })
    ]),
    el('div', { class: 'schedule-actions' }, [
      el('button', {
        class: 'ghost small',
        text: 'Jetzt',
        title: 'Zeitplan sofort ausführen',
        onclick: async () => {
          const result = await api.runSchedule(schedule.id);
          toast('Zeitplan', result && result.ok ? 'Wird ausgeführt.' : (result && result.error) || 'Start fehlgeschlagen.', result && result.ok ? 'success' : 'error', 2200);
          pollBridge().then(renderSchedules);
        }
      }),
      el('button', {
        class: 'ghost small',
        text: 'Bearbeiten',
        onclick: () => {
          editingScheduleId = schedule.id;
          $('#schedule-name').value = schedule.name;
          $('#schedule-action').value = schedule.action;
          $('#schedule-kind').value = schedule.kind;
          $('#schedule-time').value = schedule.time;
          $('#schedule-weekday').value = String(schedule.weekday);
          $('#schedule-condition').value = schedule.condition || 'always';
          $('#btn-schedule-add').textContent = 'Speichern';
          $('#btn-schedule-cancel').hidden = false;
          $('#schedule-name').focus();
        }
      }),
      el('button', {
        class: 'ghost small',
        text: 'Jetzt',
        onclick: async () => {
          const result = await api.runSchedule(schedule.id);
          toast('Zeitplan', result.ok ? (result.message || 'Ausgeführt.') : (result.error || 'Fehlgeschlagen.'), result.ok ? 'success' : 'error', 4500);
          await refreshStatus(true);
          renderSchedules();
        }
      }),
      el('button', {
        class: 'ghost small danger-text',
        text: 'Löschen',
        onclick: async () => {
          const confirmed = await askConfirm({
            title: `Zeitplan „${schedule.name}“ löschen?`,
            message: 'Der Zeitplan wird entfernt. Bereits ausgeführte Aktionen bleiben.',
            confirmLabel: 'Löschen'
          });
          if (!confirmed) return;
          state.config.schedules = (state.config.schedules || []).filter((entry) => entry.id !== schedule.id);
          pushHistory('Zeitplan löschen');
          scheduleSave();
          renderSchedules();
        }
      })
    ])
  ])));
}

function addSchedule() {
  if (!state.config) return;
  const name = ($('#schedule-name').value || '').trim().slice(0, 32) || 'Neuer Zeitplan';
  const condition = $('#schedule-condition').value || 'always';
  const fields = {
    name,
    action: $('#schedule-action').value,
    kind: $('#schedule-kind').value,
    time: $('#schedule-time').value || '18:00',
    weekday: Number($('#schedule-weekday').value) || 0,
    condition,
    requireOnline: condition === 'online'
  };
  if (!Array.isArray(state.config.schedules)) state.config.schedules = [];
  if (editingScheduleId) {
    const schedule = state.config.schedules.find((entry) => entry.id === editingScheduleId);
    if (!schedule) return;
    Object.assign(schedule, fields);
    pushHistory('Zeitplan bearbeiten');
    scheduleSave();
    renderSchedules();
    resetScheduleForm();
    toast('Zeitplan gespeichert', `${name} · ${fields.time}`, 'success', 3000);
    return;
  }
  const schedule = {
    id: `schedule_${Date.now().toString(36)}`,
    ...fields,
    enabled: true,
    lastRun: 0,
    lastStatus: '',
    lastMessage: '',
    history: []
  };
  state.config.schedules.push(schedule);
  pushHistory('Zeitplan anlegen');
  scheduleSave();
  renderSchedules();
  resetScheduleForm();
  toast('Zeitplan angelegt', `${name} · ${schedule.time}`, 'success', 3000);
}

function renderPairAudit() {
  const container = $('#pair-audit');
  if (!container || !state.config) return;
  const entries = (state.config.server.pairAudit || []).slice(-20).reverse();
  if (!entries.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: 'Noch keine Kopplungsversuche protokolliert.' }));
    return;
  }
  const labels = { success: 'OK', denied: 'Abgelehnt', invalid: 'PIN/Proof ungültig', expired: 'Abgelaufen' };
  container.replaceChildren(...entries.map((entry) => el('div', { class: 'audit-row' }, [
    el('span', { class: `audit-state ${entry.result}` }),
    el('div', { class: 'client-main' }, [
      el('strong', { text: entry.name || entry.ip || 'Unbekannt' }),
      el('span', { text: `${entry.ip || '—'} · ${formatDateTime(entry.at)}${entry.consoleId ? ' · Konsole' : ''}` })
    ]),
    el('span', { class: 'audit-label', text: labels[entry.result] || entry.result })
  ])));
}

function renderVitaHeader() {
  const vita = (state.bridge && state.bridge.vita) || latestVita();
  const badge = $('#vita-version');
  if (badge) badge.textContent = vita && vita.version ? `Vita ${vita.version}` : 'Keine Vita';
  const update = $('#vita-update');
  if (!update) return;
  const current = state.meta && state.meta.appVersion;
  const outdated = Boolean(vita && vita.version && current && vita.version !== current);
  if (outdated) {
    update.hidden = false;
    update.className = 'result-box err';
    update.replaceChildren(
      el('strong', { text: 'Vita-App aktualisieren' }),
      el('span', { text: `Vita ${vita.version}, PC ${current}. Bitte die neue VPK installieren und auf der Vita starten. Die Brücke akzeptiert ältere Apps nur im Kompatibilitätsmodus.` }),
      el('button', {
        class: 'secondary small',
        text: 'Vita jetzt aktualisieren',
        onclick: () => updateVitaNow()
      })
    );
  } else {
    update.hidden = true;
  }
  renderVitaDashboard();
}

async function updateVitaNow() {
  if (!api) return;
  const vita = latestVita();
  const host = (vita && vita.ip) || (state.config && state.config.ui.vitaIp) || '';
  if (!host) {
    toast('Vita-IP fehlt', 'IP unter Verbindung → Vita einrichten eintragen.', 'warn', 5000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Vita-App aktualisieren?',
    message: `Vita Deck wird auf ${host} per FTP/Vitacompanion neu installiert. Die Kopplung bleibt erhalten.`,
    confirmLabel: 'Jetzt aktualisieren',
    eyebrow: 'VITA-UPDATE'
  });
  if (!confirmed) return;
  const input = $('#vita-setup-ip');
  if (input) input.value = host;
  await runVitaSetup();
  setTimeout(() => pollBridge(), 2500);
}

function renderVitaDashboard() {
  const vita = (state.bridge && state.bridge.vita) || latestVita();
  const version = $('#dash-vita-version');
  if (version) {
    version.textContent = vita
      ? `Vita ${vita.version || '—'}${vita.outdated ? ' · veraltet' : ''}`
      : 'Keine Vita';
    version.className = `tag ${vita ? (vita.outdated ? 'warn' : 'on') : 'off'}`;
  }
  const ip = $('#dash-vita-ip');
  if (ip) ip.textContent = vita ? vita.ip || '—' : '—';
  const battery = $('#dash-vita-battery');
  if (battery) {
    battery.textContent = vita && vita.battery != null
      ? `${vita.battery}%${vita.charging ? ' ⚡' : ''}`
      : '—';
  }
  const health = $('#dash-vita-health');
  if (health) {
    health.textContent = vita
      ? `${vita.freeRamMb != null ? `${vita.freeRamMb} MB` : '—'} / ${vita.wifi == null ? '—' : vita.wifi ? 'WLAN' : 'offline'}`
      : '—';
  }
  const seen = $('#dash-vita-seen');
  if (seen) seen.textContent = vita ? ago(vita.lastSeen) : '—';
  const shotState = $('#dash-vita-shot-state');
  if (shotState) {
    shotState.textContent = state.lastScreenshot
      ? `${formatTime(state.lastScreenshot.at)} · ${ago(state.lastScreenshot.at)}`
      : 'Noch keiner';
  }
  const image = $('#dash-vita-shot');
  const placeholder = $('#dash-vita-placeholder');
  if (image) {
    if (state.lastScreenshot && state.lastScreenshot.dataUrl) {
      if (image.src !== state.lastScreenshot.dataUrl) image.src = state.lastScreenshot.dataUrl;
      image.hidden = false;
      if (placeholder) placeholder.hidden = true;
    } else {
      image.hidden = true;
      if (placeholder) placeholder.hidden = false;
    }
  }
}

function renderActionState() {
  const action = state.bridge && state.bridge.action;
  const banner = $('#action-banner');
  if (banner) {
    if (action && action.running) {
      banner.hidden = false;
      const current = Number(action.current) || 0;
      const total = Number(action.total) || 1;
      $('#action-text').textContent = `${action.label || 'Aktion'} · Schritt ${current}/${total}${action.message ? ` · ${action.message}` : ''}`;
    } else {
      banner.hidden = true;
    }
  }
  const cancel = $('#btn-vita-cancel');
  if (cancel) cancel.disabled = !(action && action.running);
  const bannerCancel = $('#btn-action-cancel');
  if (bannerCancel) bannerCancel.disabled = !(action && action.running);
}

function showVitaScreenshot(shot) {
  if (!shot || !shot.ok || !shot.dataUrl) return false;
  state.lastScreenshot = shot;
  const image = $('#vita-shot');
  if (image) {
    image.src = shot.dataUrl;
    image.hidden = false;
  }
  const text = $('#vita-shot-state');
  if (text) text.textContent = `Empfangen ${formatTime(shot.at)} · ${ago(shot.at)}`;
  renderVitaDashboard();
  renderVitaGallery();
  return true;
}

async function renderVitaGallery() {
  if (!api) return;
  const container = $('#vita-gallery');
  if (!container) return;
  try {
    const result = await api.vitaScreenshots();
    const shots = (result && result.shots) || [];
    container.replaceChildren(...shots.slice(0, 12).map((shot) => el('button', {
      class: `gallery-shot ${state.lastScreenshot && state.lastScreenshot.at === shot.at ? 'is-active' : ''} ${state.compareShots.includes(shot.at) ? 'is-compare' : ''}`,
      title: `${formatDateTime(shot.at)} · ${Math.round(shot.bytes / 1024)} KB`,
      text: formatTime(shot.at),
      onclick: async () => {
        if (state.compareMode) {
          state.compareShots = state.compareShots.includes(shot.at)
            ? state.compareShots.filter((at) => at !== shot.at)
            : [...state.compareShots, shot.at].slice(-2);
          renderVitaGallery();
          await renderVitaCompare();
          return;
        }
        const full = await api.vitaScreenshotAt(shot.at);
        if (full && full.ok) showVitaScreenshot(full);
      }
    })));
  } catch (error) {
    container.replaceChildren();
  }
}

async function renderVitaCompare() {
  const container = $('#vita-compare');
  if (!container) return;
  if (!state.compareMode || state.compareShots.length !== 2) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  const images = [];
  for (const at of state.compareShots) {
    const shot = await api.vitaScreenshotAt(at);
    images.push({ at, dataUrl: shot && shot.ok ? shot.dataUrl : '' });
  }
  container.hidden = false;
  container.replaceChildren(...images.map((image) => el('figure', {}, [
    image.dataUrl ? el('img', { src: image.dataUrl, alt: `Screenshot ${formatDateTime(image.at)}` }) : el('div', { class: 'empty-state', text: 'Bild fehlt' }),
    el('figcaption', { text: formatDateTime(image.at) })
  ])));
}

async function fetchVitaScreenshot(silent = true) {
  if (!api) return false;
  const shot = await api.vitaScreenshot();
  if (shot && shot.ok) return showVitaScreenshot(shot);
  if (!silent) toast('Screenshot', 'Noch kein Screenshot vorhanden.', 'info', 1800);
  return false;
}

async function requestVitaScreenshot() {
  if (!api) return;
  const result = await api.requestVitaScreenshot();
  if (!result.ok) {
    toast('Screenshot', result.error || 'Anfrage fehlgeschlagen.', 'error');
    return;
  }
  const text = $('#vita-shot-state');
  if (text) text.textContent = 'Angefordert – die Vita antwortet beim nächsten Statusabruf …';
  toast('Screenshot angefordert', 'Die Vita sendet das Bild in den nächsten Sekunden.', 'info', 3500);
  clearInterval(state.screenshotPoll);
  let tries = 0;
  state.screenshotPoll = setInterval(async () => {
    tries += 1;
    const shot = await api.vitaScreenshot();
    if (shot && shot.ok) {
      clearInterval(state.screenshotPoll);
      state.screenshotPoll = null;
      showVitaScreenshot(shot);
      toast('Vita-Screenshot', 'Bild empfangen.', 'success', 2200);
      return;
    }
    if (tries >= 25) {
      clearInterval(state.screenshotPoll);
      state.screenshotPoll = null;
      if (text) text.textContent = 'Keine Antwort. Bildschirmsperre und Verbindung prüfen.';
    }
  }, 1000);
}

async function startVitaLive() {
  if (!api || state.liveTimer) return;
  const requested = Number(($('#vita-live-fps') && $('#vita-live-fps').value) || 1);
  const fps = Math.max(1, Math.min(4, requested));
  const result = await api.startVitaStream({ seconds: 60, fps });
  if (!result.ok) {
    toast('Livebild', result.error || 'Stream konnte nicht gestartet werden.', 'error');
    return;
  }
  state.liveUntil = result.until || Date.now() + 60000;
  const button = $('#btn-vita-live');
  if (button) button.textContent = 'Livebild stoppen';
  const text = $('#vita-shot-state');
  if (text) text.textContent = `Livebild aktiv (${fps} Bild/s, max. 60 s) …`;
  let lastAt = 0;
  let busy = false;
  const frameDelay = fps >= 4 ? 220 : fps >= 2 ? 520 : 850;
  const tick = async () => {
    if (busy || Date.now() > state.liveUntil) {
      if (Date.now() > state.liveUntil) await stopVitaLive();
      return;
    }
    busy = true;
    try {
      await api.requestVitaScreenshot();
      await new Promise((resolve) => setTimeout(resolve, frameDelay));
      const shot = await api.vitaScreenshot();
      if (shot && shot.ok && shot.at !== lastAt) {
        lastAt = shot.at;
        showVitaScreenshot(shot);
      }
    } catch (error) {
      // Nächster Frame versucht es erneut.
    } finally {
      busy = false;
    }
  };
  state.liveTimer = setInterval(tick, fps >= 4 ? 420 : fps >= 2 ? 760 : 1300);
  tick();
  toast('Livebild', `Die Vita sendet bis zu 60 Sekunden lang ${fps} Bild/s.`, 'success', 3500);
}

async function stopVitaLive() {
  if (state.liveTimer) clearInterval(state.liveTimer);
  state.liveTimer = null;
  state.liveUntil = 0;
  if (api) await api.stopVitaStream().catch(() => {});
  const button = $('#btn-vita-live');
  if (button) button.textContent = 'Livebild starten';
  const text = $('#vita-shot-state');
  if (text) text.textContent = state.lastScreenshot ? `Letztes Bild ${formatTime(state.lastScreenshot.at)}` : 'Livebild beendet.';
}

async function clearVitaScreenshots() {
  if (!api) return;
  const result = await api.clearVitaScreenshots();
  if (!result.ok) {
    toast('Bilder leeren', result.error || 'Anfrage fehlgeschlagen.', 'error');
    return;
  }
  state.lastScreenshot = null;
  const image = $('#vita-shot');
  if (image) {
    image.hidden = true;
    image.removeAttribute('src');
  }
  const text = $('#vita-shot-state');
  if (text) text.textContent = 'Bilder werden auf der Vita geleert …';
  renderVitaDashboard();
  toast('Vita-Screenshots', 'Löschauftrag gesendet. Die Vita räumt beim nächsten Statusabruf auf.', 'success', 4000);
}

async function requestVitaLogs() {
  if (!api) return;
  const result = await api.requestVitaLogs();
  if (!result.ok) {
    toast('Vita-Logs', result.error || 'Anfrage fehlgeschlagen.', 'error');
    return;
  }
  toast('Vita-Logs', 'Die Vita lädt boot.log und crash-info.txt beim nächsten Statusabruf hoch.', 'info', 4500);
}

const REMOTE_KEYS = {
  select: 0x000001,
  start: 0x000008,
  up: 0x000010,
  right: 0x000020,
  down: 0x000040,
  left: 0x000080,
  l1: 0x000400,
  r1: 0x000800,
  triangle: 0x001000,
  circle: 0x002000,
  cross: 0x004000,
  square: 0x008000
};

async function sendVitaRemote(name) {
  if (!api) return;
  const bit = REMOTE_KEYS[name] || 0;
  if (!bit) return;
  const result = await api.remoteVita({ buttons: bit });
  if (!result.ok) toast('Fernsteuerung', result.error || 'Eingabe nicht gesendet.', 'error', 2500);
}

async function sendVitaTouch(event) {
  if (!api) return;
  const image = $('#vita-shot');
  if (!image || image.hidden) return;
  const rect = image.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = Math.max(0, Math.min(959, Math.round((event.clientX - rect.left) / rect.width * 960)));
  const y = Math.max(0, Math.min(543, Math.round((event.clientY - rect.top) / rect.height * 544)));
  const result = await api.remoteVita({ buttons: 0, touch: { x, y } });
  if (!result.ok) toast('Fernsteuerung', result.error || 'Touch nicht gesendet.', 'error', 2500);
}

function renderVitaSetupResult(result) {
  const box = $('#vita-setup-result');
  if (!box) return;
  box.hidden = false;
  box.className = `result-box ${result.ok ? 'ok' : 'err'}`;
  const steps = Array.isArray(result.steps) ? result.steps : [];
  box.replaceChildren(
    el('strong', { text: result.ok ? 'Vita ist eingerichtet' : 'Einrichtung unvollständig' }),
    el('span', { text: result.error || result.warning || (result.ok ? 'Vita Deck wurde installiert und gestartet.' : '') }),
    ...steps.map((step) => el('div', { class: 'setup-step' }, [
      el('span', { class: `setup-dot ${step.ok ? 'on' : 'off'}` }),
      el('div', {}, [el('strong', { text: step.label }), el('span', { text: step.detail || '' })])
    ]))
  );
}

async function runVitaSetup() {
  if (!api) return;
  const host = $('#vita-setup-ip').value.trim();
  if (!host) {
    toast('Vita-IP fehlt', 'IP eintragen oder „Vita suchen“ verwenden.', 'warn');
    return;
  }
  const button = $('#btn-vita-setup');
  const box = $('#vita-setup-result');
  button.disabled = true;
  button.textContent = 'Richte ein …';
  if (box) {
    box.hidden = false;
    box.className = 'result-box';
    box.replaceChildren(el('span', { text: 'Vitacompanion und FTP werden geprüft …' }));
  }
  try {
    const result = await api.setupVita({ host });
    if (result && result.ok) {
      state.config.ui.vitaIp = host;
      scheduleSave();
    }
    renderVitaSetupResult(result || { ok: false, error: 'Keine Antwort.' });
    if (result && result.ok) toast('Vita eingerichtet', host, 'success', 5000);
    else toast('Vita-Einrichtung', (result && (result.error || result.warning)) || 'Unvollständig.', 'warn', 7000);
    setTimeout(() => pollBridge(), 2500);
  } finally {
    button.disabled = false;
    button.textContent = 'Vita automatisch einrichten';
  }
}

function portableUpdateDownloaded(status) {
  return Boolean(status && (status.downloaded === true || status.update || status.updateFile || status.downloadedFile));
}

function portableUpdateCanRollback(status) {
  return Boolean(status && (status.canRollback === true || status.rollbackAvailable === true || status.rollback === true));
}

function renderPortableUpdateStatus(status) {
  const node = $('#portable-update-status');
  const install = $('#btn-portable-install');
  const rollback = $('#btn-portable-rollback');
  const downloaded = portableUpdateDownloaded(status);
  const canRollback = portableUpdateCanRollback(status);
  if (node) {
    if (!status) {
      node.textContent = 'Status nicht verfügbar.';
    } else if (status.portable === false) {
      node.textContent = `Portable-Modus nicht aktiv${status.version ? ` · Version ${status.version}` : ''}.`;
    } else if (downloaded) {
      const name = (status.update && (status.update.name || status.update.path)) || status.updateVersion || status.version || 'Paket';
      const at = status.update && status.update.at ? ` · ${formatDateTime(status.update.at)}` : '';
      node.textContent = `Update ${name} heruntergeladen${at}.`;
    } else if (status.available === true) {
      node.textContent = `Update ${status.version || ''} verfügbar.`;
    } else {
      node.textContent = `Kein Update geladen${status.version ? ` · Version ${status.version}` : ''}.`;
    }
  }
  if (install) install.disabled = !downloaded;
  if (rollback) rollback.disabled = !canRollback;
}

async function refreshPortableUpdateStatus() {
  const node = $('#portable-update-status');
  if (!node) return null;
  if (!api || typeof api.portableUpdateStatus !== 'function') {
    renderPortableUpdateStatus(null);
    return null;
  }
  try {
    const status = await api.portableUpdateStatus();
    state.portableUpdate = status && status.ok !== false ? status : null;
    renderPortableUpdateStatus(state.portableUpdate);
    return state.portableUpdate;
  } catch (error) {
    node.textContent = error.message || 'Status nicht verfügbar.';
    return null;
  }
}

async function downloadPortableUpdateAction() {
  if (!api || typeof api.downloadPortableUpdate !== 'function') {
    toast('Portables Update', 'Download ist nicht verfügbar.', 'warn', 4000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Portables Update laden?',
    message: `Lädt das im Update-Feed benannte Portable-Paket in den Update-Ordner. Die laufende App wird nicht verändert.`,
    confirmLabel: 'Laden',
    eyebrow: 'PORTABLES UPDATE',
    danger: false
  });
  if (!confirmed) return;
  toast('Portables Update', 'Download wird gestartet …', 'info', 2500);
  try {
    const result = await api.downloadPortableUpdate();
    if (result && result.ok) {
      toast('Download fertig', result.path || result.name || 'Portable-Paket geladen.', 'success', 6500);
    } else {
      toast('Download fehlgeschlagen', (result && result.error) || '', 'error', 7000);
    }
  } catch (error) {
    toast('Download fehlgeschlagen', error.message || '', 'error', 7000);
  } finally {
    await refreshPortableUpdateStatus();
  }
}

async function installPortableUpdateAction() {
  if (!api || typeof api.installPortableUpdate !== 'function') {
    toast('Portables Update', 'Installation ist nicht verfügbar.', 'warn', 4000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Portables Update installieren?',
    message: `Vita Deck beendet sich, ersetzt die Portable-EXE und startet neu. Bei einem Fehler bleibt die Rollback-Kopie erhalten.`,
    confirmLabel: 'Installieren',
    eyebrow: 'PORTABLES UPDATE'
  });
  if (!confirmed) return;
  try {
    const result = await api.installPortableUpdate();
    if (result && result.ok) {
      toast('Portables Update', 'Update wird beim Beenden eingespielt.', 'warn', 8000);
      await refreshPortableUpdateStatus();
    } else {
      toast('Installation fehlgeschlagen', (result && result.error) || '', 'error', 7000);
    }
  } catch (error) {
    toast('Installation fehlgeschlagen', error.message || '', 'error', 7000);
  }
}

async function rollbackPortableUpdateAction() {
  if (!api || typeof api.rollbackPortableUpdate !== 'function') {
    toast('Portables Update', 'Rollback ist nicht verfügbar.', 'warn', 4000);
    return;
  }
  const confirmed = await askConfirm({
    title: 'Portables Rollback starten?',
    message: `Die aktuelle Portable-EXE wird durch die vorherige Version (.old) ersetzt. Vita Deck beendet sich dafür und startet neu.`,
    confirmLabel: 'Rollback',
    eyebrow: 'PORTABLES UPDATE'
  });
  if (!confirmed) return;
  try {
    const result = await api.rollbackPortableUpdate();
    if (result && result.ok) {
      toast('Rollback', 'Rollback wird beim Beenden eingespielt.', 'warn', 8000);
      await refreshPortableUpdateStatus();
    } else {
      toast('Rollback fehlgeschlagen', (result && result.error) || '', 'error', 7000);
    }
  } catch (error) {
    toast('Rollback fehlgeschlagen', error.message || '', 'error', 7000);
  }
}

function renderUpdateStatus(status) {
  const box = $('#update-result');
  if (!box || !status) return;
  const updateLast = $('#update-last');
  if (updateLast && status.at) {
    const label = {
      idle: 'Bereit',
      checking: 'Prüfung läuft',
      available: 'Update verfügbar',
      current: 'Aktuell',
      downloading: 'Download läuft',
      ready: 'Installation bereit',
      error: 'Fehler'
    }[status.state] || status.state;
    updateLast.textContent = `Letzte Prüfung: ${formatDateTime(status.at)} · ${label}${status.version ? ` · ${status.version}` : ''}`;
  }
  if (status.state === 'idle' && !status.at) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const download = $('#btn-download-update');
  const install = $('#btn-install-update');
  const notes = typeof status.notes === 'string'
    ? status.notes
    : Array.isArray(status.notes)
      ? status.notes.map((entry) => (typeof entry === 'string' ? entry : entry && entry.note ? entry.note : '')).filter(Boolean).join('\n')
      : '';
  if (status.state === 'ready') {
    box.className = 'result-box ok';
    box.replaceChildren(
      el('strong', { text: `Update ${status.version || ''} bereit` }),
      el('span', { text: 'Nach der Installation startet Vita Deck neu.' }),
      notes ? el('p', { class: 'hint', text: notes.slice(0, 1200) }) : null
    );
    if (install) install.hidden = false;
  } else if (status.state === 'available') {
    box.className = 'result-box ok';
    box.replaceChildren(
      el('strong', { text: `Update ${status.version || ''} verfügbar` }),
      el('span', { text: 'Der Download kann jetzt gestartet werden.' }),
      notes ? el('p', { class: 'hint', text: notes.slice(0, 1200) }) : null
    );
    if (download) download.hidden = false;
  } else if (status.state === 'downloading') {
    const mb = (value) => `${(Number(value || 0) / (1024 * 1024)).toFixed(1)} MB`;
    const transferred = status.total
      ? `${mb(status.transferred)} / ${mb(status.total)}`
      : '';
    const speed = Number(status.bytesPerSecond) > 0
      ? `${Math.max(1, Math.round(status.bytesPerSecond / 1024))} KB/s`
      : '';
    box.className = 'result-box';
    box.replaceChildren(el('span', {
      text: `Update wird geladen … ${status.percent || 0}%${transferred ? ` · ${transferred}` : ''}${speed ? ` · ${speed}` : ''}`
    }));
  } else if (status.state === 'current') {
    box.className = 'result-box ok';
    box.replaceChildren(el('span', { text: 'Vita Deck ist aktuell.' }));
  } else if (status.state === 'error') {
    box.className = 'result-box err';
    box.replaceChildren(el('span', { text: status.error || 'Updateprüfung fehlgeschlagen.' }));
  } else if (status.state === 'checking') {
    box.className = 'result-box';
    box.replaceChildren(el('span', { text: 'Suche nach Updates …' }));
  }
}

async function checkForUpdates() {
  const result = await api.checkUpdate();
  if (!result.ok) {
    renderUpdateStatus({ state: 'error', error: result.error });
    return;
  }
  toast('Update', 'Prüfung gestartet. Ergebnis erscheint unten.', 'info', 3000);
}

async function detectVitaAddress() {
  if (!api) return;
  const button = $('#btn-vita-setup-detect');
  button.disabled = true;
  button.textContent = 'Suche …';
  try {
    const result = await api.discoverVita();
    if (!result.ok || !result.found || !result.found.length) {
      toast('Vita-Suche', 'Keine Vita mit FTP/Vitacompanion gefunden. IP manuell eintragen.', 'warn', 6000);
      return;
    }
    const first = result.found[0];
    $('#vita-setup-ip').value = first.host;
    state.config.ui.vitaIp = first.host;
    scheduleSave();
    toast('Vita gefunden', `${first.host}${first.companionReady ? ' · Vitacompanion' : ''}`, 'success', 4000);
  } finally {
    button.disabled = false;
    button.textContent = 'Vita suchen';
  }
}

const FAQ_ITEMS = [
  { q: 'Vita offline / keine Verbindung', a: 'Gleiches WLAN prüfen, PC-IP und PIN unter Verbindung kontrollieren, Firewall für TCP 7374 und UDP 7375 freigeben.', fix: 'doctor:network' },
  { q: 'Token abgelehnt / 401', a: 'Im Destiny 2 Tool die Stream-Deck-API neu aktivieren, Token kopieren und den Verbindungstest starten.', fix: 'doctor:connection' },
  { q: '429 / API limitiert', a: 'Das Tool ist kurz pausiert. Einige Sekunden warten; Vita Deck wiederholt GETs automatisch einmal.', fix: '' },
  { q: 'Vita koppelt nicht', a: 'Einmal-Code ist fünf Minuten gültig. Neuen Code erzeugen und auf der Vita erneut verbinden.', fix: 'doctor:connection' },
  { q: 'Update wird nicht gefunden', a: 'Update-URL, Kanal (Stable/Beta) und Signatur prüfen. Der Feed muss latest.yml und latest.yml.sig liefern.', fix: 'doctor:update' },
  { q: 'Aktion ohne Wirkung', a: 'Lesemodus, Ziel-ID und Geräterechte prüfen; die Fehlerhilfe nennt den nächsten Schritt.', fix: '' },
  { q: 'Hohe Latenz / Ruckeln', a: 'Akkuschonmodus, OLED-Timeout und Refresh-Intervall prüfen; Doctor zeigt Latenzen je Endpunkt.', fix: '' }
];

function renderFaq() {
  const list = $('#faq-list');
  if (!list) return;
  const query = String(($('#faq-search') && $('#faq-search').value) || '').trim().toLowerCase();
  const items = FAQ_ITEMS.filter((item) => !query || `${item.q} ${item.a}`.toLowerCase().includes(query));
  if (!items.length) {
    list.replaceChildren(el('div', { class: 'empty-state', text: 'Kein Eintrag gefunden.' }));
    return;
  }
  list.replaceChildren(...items.map((item) => el('div', { class: 'faq-item' }, [
    el('strong', { text: item.q }),
    el('p', { text: item.a }),
    item.fix ? el('button', {
      class: 'ghost small', text: 'Doctor öffnen',
      onclick: () => { setView('doctor'); runDoctorFix(item.fix); }
    }) : null
  ])));
}

function renderHelp() {
  const meta = state.meta || {};
  const stateNode = $('#help-vpk-state');
  if (stateNode) stateNode.textContent = meta.vpkExists ? 'VPK bereit' : 'VPK fehlt';
  renderFaq();
}

/* ---------- Logs ---------- */

async function exportAuditCsv() {
  if (!api || typeof api.exportAudit !== 'function') {
    toast('Audit-Export', 'Audit-Export ist in dieser Brücke noch nicht verfügbar.', 'warn', 5000);
    return;
  }
  try {
    const result = await api.exportAudit({ format: 'csv', mini: true });
    if (result && result.ok === false) {
      if (!result.canceled) toast('Audit-Export', result.error || 'Export fehlgeschlagen.', 'error', 5000);
      return;
    }
    const target = result && (result.path || result.file || result.target);
    toast('Audit-Export', target || 'Regel-Audit als CSV gespeichert.', 'success', 6000);
  } catch (error) {
    toast('Audit-Export', error.message || 'Export fehlgeschlagen.', 'error', 5000);
  }
}

function renderLogs() {
  const container = $('#log-table');
  if (!container) return;
  const search = String(state.logFilter.search || '').toLowerCase();
  const type = String(state.logFilter.type || '');
  const filtered = state.logs.filter((entry) => {
    if (type && entry.type !== type) return false;
    if (search && !`${entry.message} ${entry.device || ''} ${entry.action || ''}`.toLowerCase().includes(search)) return false;
    return true;
  });
  if (!filtered.length) {
    container.replaceChildren(el('div', { class: 'empty-state', text: state.logs.length ? 'Keine Treffer für diesen Filter.' : 'Noch keine Einträge.' }));
    return;
  }
  container.replaceChildren(...filtered.slice().reverse().map((entry) => el('div', { class: 'log-row' }, [
    el('span', { class: 'log-time', text: formatTime(entry.at) }),
    el('span', { class: `log-type ${entry.type}`, text: entry.type }),
    el('span', { class: 'log-message', text: entry.message })
  ])));
}

/* ---------- Data refresh ---------- */

async function refreshStatus(force = false) {
  if (!api || state.statusFetching) return;
  state.statusFetching = true;
  try {
    const result = await api.statusData(force);
    if (result && result.status) {
      state.statusData = result.status;
      if (state.bridge) {
        state.bridge.d2 = {
          ...(state.bridge.d2 || {}),
          online: result.status.online === true,
          error: result.status.error || '',
          player: result.status.player || '',
          checkedAt: result.status.generatedAt || Date.now()
        };
      }
      renderLive();
      if (state.view === 'dashboard') renderDashboard();
      if (state.view === 'deck') renderEditorGrid();
    }
  } catch (error) {
    // Offline-Zustand wird über die Brücke gemeldet.
  } finally {
    state.statusFetching = false;
  }
}

async function pollBridge() {
  if (!api || state.polling) return;
  state.polling = true;
  try {
    state.bridge = await api.bridgeStatus();
    renderLive();
    renderActionTimeline();
    if (state.view === 'connection') {
      renderAddresses();
      renderClients();
      renderPairedDevices();
      if (!deviceGroupsBusy()) renderDeviceGroups();
      renderWebhookQueue();
      renderSessions();
      renderRuleHistory();
      $('#btn-bridge-toggle').textContent = bridgeRunning() ? 'Brücke stoppen' : 'Brücke starten';
    }
    if (state.view === 'dashboard') renderMultiVita();
    if (state.view === 'deck') {
      renderDeckHeatmap();
      renderDeckHealth();
    }
  } catch (error) {
    // ignorieren
  } finally {
    state.polling = false;
  }
}

/* ---------- Event wiring ---------- */

function wireNavigation() {
  $$('.nav-item').forEach((item) => item.addEventListener('click', () => setView(item.dataset.view)));
  $('#btn-hero-deck').addEventListener('click', () => setView('deck'));
  $('#btn-smart-page').addEventListener('click', createSmartPage);
  $('#btn-web-dashboard').addEventListener('click', async () => {
    const result = await api.openDashboard();
    if (result.ok) toast('Web-Dashboard', 'Im Browser geöffnet.', 'success', 2500);
    else toast('Web-Dashboard', result.error || 'Konnte nicht geöffnet werden.', 'error');
  });
  $('#btn-onboarding-hide').addEventListener('click', () => {
    localStorage.setItem('vitadeck.onboarding.hidden', '1');
    renderOnboarding();
  });
  $('#btn-hero-connect').addEventListener('click', () => setView('connection'));
  $('#btn-dash-edit').addEventListener('click', () => setView('deck'));
  $('#btn-open-deck')?.addEventListener('click', () => setView('deck'));
  $$('[data-copy]').forEach((button) => {
    button.addEventListener('click', () => {
      const source = $(`#${button.dataset.copy}`);
      copyText(source ? source.textContent : '');
    });
  });
  $('#btn-refresh').addEventListener('click', async () => {
    $('#btn-refresh').classList.add('is-busy');
    await Promise.all([pollBridge(), refreshStatus(true)]);
    setTimeout(() => $('#btn-refresh').classList.remove('is-busy'), 500);
    toast('Aktualisiert', 'Live-Daten wurden neu geladen.', 'success', 1800);
  });
}

const PRESET_GALLERY = [
  { key: 'default', label: 'Standard-Deck' },
  { key: 'parity', label: 'Stream-Deck-Parität' },
  { key: 'blank', label: 'Leeres Deck' }
];

function presetDotTone(color) {
  const text = String(color || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  return `t${(hash % 4) + 1}`;
}

async function renderPresetGallery() {
  const container = $('#preset-gallery');
  if (!container) return;
  const entries = await Promise.all(PRESET_GALLERY.map(async (preset) => {
    const result = await api.preset(preset.key);
    return { ...preset, deck: result && result.ok ? result.deck : null };
  }));
  container.replaceChildren(...entries.map((entry) => {
    const pages = entry.deck && Array.isArray(entry.deck.pages) ? entry.deck.pages : [];
    const buttons = pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
    return el('button', {
      class: 'preset-tile',
      title: entry.deck ? `${entry.label} laden` : `${entry.label} nicht verfügbar`,
      disabled: !entry.deck,
      onclick: () => {
        const select = $('#preset-select');
        if (!select || !entry.deck) return;
        select.value = entry.key;
        select.dispatchEvent(new Event('change'));
      }
    }, [
      el('strong', { text: entry.label }),
      el('span', { text: entry.deck ? `${pages.length} Seiten · ${buttons} Tasten` : 'Nicht verfügbar' }),
      el('div', { class: 'preset-mini' }, pages.slice(0, 4).map((page) => el('span', { class: 'preset-mini-page' },
        (Array.isArray(page.buttons) ? page.buttons : []).slice(0, 8).map((button) => el('i', {
          class: presetDotTone(button.color)
        }))
      )))
    ]);
  }));
}

function wireEditor() {
  $('#profile-select').addEventListener('change', (event) => switchProfile(event.target.value));
  $('#profile-name').addEventListener('change', (event) => renameProfile(event.target.value));
  $('#profile-name').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.target.blur();
  });
  $('#btn-profile-add').addEventListener('click', addProfile);
  $('#btn-profile-duplicate').addEventListener('click', duplicateProfile);
  $('#btn-profile-delete').addEventListener('click', deleteProfile);
  $('#btn-deck-profile-export').addEventListener('click', exportProfileFile);
  $('#btn-deck-profile-import').addEventListener('click', importProfileFile);
  $('#btn-page-export').addEventListener('click', exportPageFile);
  $('#btn-page-import').addEventListener('click', importPageFile);
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);
  $('#btn-copy-tile').addEventListener('click', copyTile);
  $('#btn-paste-tile').addEventListener('click', pasteTile);
  $('#btn-fill-selection').addEventListener('click', fillSelection);
  $('#btn-clear-selection').addEventListener('click', clearSelection);
  $('#btn-deck-lint').addEventListener('click', runDeckLint);
  $('#btn-deck-lint-fix').addEventListener('click', autofixDeckLint);
  $('#btn-deck-history').addEventListener('click', () => renderDeckTimeline().catch(() => {}));
  $('#btn-heatmap-refresh')?.addEventListener('click', async () => {
    state.heatmapSignature = '';
    await refreshAutomationState();
    renderDeckHeatmap();
    renderRuleHistory();
  });
  $('#btn-deck-health')?.addEventListener('click', async () => {
    await pollBridge();
    renderDeckHealth();
  });
  $('#btn-save-snippet').addEventListener('click', saveSnippet);
  $('#snippet-select').addEventListener('change', (event) => {
    const id = event.target.value;
    event.target.value = '';
    if (id) insertSnippet(id);
  });
  $('#theme-preset').addEventListener('change', (event) => {
    const preset = RENDER_THEMES[event.target.value] ? event.target.value : 'destiny';
    const theme = RENDER_THEMES[preset];
    state.config.ui.themePreset = preset;
    state.config.deck.theme = {
      ...(state.config.deck.theme || {}),
      accent: theme.accent,
      accent2: theme.accent2
    };
    pushHistory('Akzentfarbe ändern');
    applyRendererTheme(state.config.deck.theme, preset);
    scheduleSave();
    toast('Akzentfarbe', event.target.options[event.target.selectedIndex].textContent, 'success', 1600);
  });
  $('#deck-low-power').addEventListener('change', (event) => {
    state.config.deck.lowPower = event.target.checked;
    pushHistory('Akkuschonmodus ändern');
    scheduleSave();
    toast('Akkuschonmodus', event.target.checked ? '30 fps und 20 s Refresh aktiv.' : 'Normale Leistung aktiv.', 'success', 2200);
  });
  $('#deck-auto-page').addEventListener('change', (event) => {
    state.config.deck.autoPage = event.target.checked;
    pushHistory('Aktivitätsseite ändern');
    scheduleSave();
    toast('Aktivitätsseite', event.target.checked ? 'Seiten mit Raid/Nightfall/PvP werden automatisch gewählt.' : 'Automatischer Seitenwechsel aus.', 'success', 3200);
  });
  $('#page-name').addEventListener('input', (event) => {
    const page = selectedPage();
    if (!page) return;
    page.name = event.target.value.slice(0, 20);
    scheduleSave();
    renderPageTabs();
    renderEditorGrid();
  });
  $('#page-name').addEventListener('change', () => pushHistory('Seitenname ändern'));
  $('#page-layout').addEventListener('change', (event) => {
    const page = selectedPage();
    if (!page) return;
    const [cols, rows] = String(event.target.value || '4x2').split('x').map(Number);
    page.cols = cols === 5 ? 5 : 4;
    page.rows = rows === 3 ? 3 : 2;
    const wanted = Math.min(12, page.cols * page.rows);
    while (page.buttons.length < wanted) {
      page.buttons.push({ id: `b_${Date.now().toString(36)}_${page.buttons.length}`, label: '', sub: '', icon: 'bolt', color: '#9a9aa2', op: 'none', target: '' });
    }
    if (page.buttons.length > wanted) page.buttons.length = wanted;
    state.selectedButton = Math.min(state.selectedButton, wanted - 1);
    pushHistory('Seitenraster ändern');
    scheduleSave();
    renderEditor();
  });

  $('#deck-title').addEventListener('input', (event) => {
    if (!state.config) return;
    state.config.deck.title = event.target.value.slice(0, 28);
    const mark = $('#vita-mark');
    if (mark) mark.textContent = state.config.deck.title || 'VITA DECK';
    scheduleSave();
  });
  $('#deck-title').addEventListener('change', () => pushHistory('Deck-Titel ändern'));

  $('#refresh-seconds').addEventListener('change', (event) => {
    if (!state.config) return;
    const seconds = Math.max(5, Math.min(120, Math.round(Number(event.target.value) || 12)));
    event.target.value = seconds;
    state.config.deck.refreshSeconds = seconds;
    pushHistory('Aktualisierung ändern');
    scheduleSave();
  });

  $('#btn-add-page').addEventListener('click', () => {
    if (!state.config || state.config.deck.pages.length >= 8) {
      toast('Maximal 8 Seiten', 'Mehr Seiten unterstützt die Vita-App nicht.', 'warn');
      return;
    }
    const index = state.config.deck.pages.length;    state.config.deck.pages.push({
      id: `page_${Date.now().toString(36)}`,
      name: `Seite ${index + 1}`,
      buttons: Array.from({ length: 8 }, (_, buttonIndex) => ({
        id: `b_page${index + 1}_${buttonIndex + 1}_${Date.now().toString(36).slice(-3)}`,
        label: '',
        sub: '',
        icon: 'bolt',
        color: '#9a9aa2',
        op: 'none',
        target: '',
        method: 'GET',
        confirm: false,
        badgeMode: 'auto',
        badgeText: ''
      }))
    });
    state.selectedPage = index;
    state.selectedButton = 0;
    pushHistory('Seite hinzufügen');
    scheduleSave();
    renderEditor();
  });

  $('#btn-page-delete').addEventListener('click', async () => {
    if (!state.config) return;
    if (state.config.deck.pages.length <= 1) {
      toast('Letzte Seite', 'Mindestens eine Seite muss bestehen bleiben.', 'warn');
      return;
    }
    const page = selectedPage();
    const confirmed = await askConfirm({
      title: `„${page.name}“ löschen?`,
      message: 'Alle acht Tasten dieser Seite werden entfernt. Verweise auf diese Seite werden ungültig.',
      confirmLabel: 'Seite löschen'
    });
    if (!confirmed) return;
    const deleted = state.selectedPage;
    state.config.deck.pages.splice(deleted, 1);
    for (const page of state.config.deck.pages) {
      for (const button of page.buttons) {
        if (button.op === 'page') {
          let target = Number(button.target);
          if (!Number.isFinite(target)) target = 0;
          if (target > deleted) target -= 1;
          if (target === deleted) target = 0;
          button.target = String(Math.max(0, Math.min(state.config.deck.pages.length - 1, target)));
        }
      }
    }
    state.selectedPage = Math.max(0, state.selectedPage - 1);
    state.selectedButton = 0;
    pushHistory('Seite löschen');
    scheduleSave();
    renderEditor();
  });

  $('#btn-save-template').addEventListener('click', saveTemplate);
  $('#btn-delete-template').addEventListener('click', deleteTemplate);
  $('#btn-save-page-template').addEventListener('click', savePageTemplate);
  $('#btn-delete-page-template').addEventListener('click', deletePageTemplate);
  $('#page-template-select').addEventListener('change', async (event) => {
    const id = event.target.value;
    event.target.value = '';
    if (id) await insertPageTemplate(id);
  });
  $('#btn-duplicate-page').addEventListener('click', duplicatePage);
  $('#btn-snapshot').addEventListener('click', snapshotDeck);
  $('#btn-export-deck').addEventListener('click', exportDeck);
  $('#btn-import-deck').addEventListener('click', importDeck);
  $('#btn-merge-deck').addEventListener('click', () => {
    openMergeDialog().catch(() => {});
  });
  $('#btn-export-deck-bundle').addEventListener('click', exportDeckBundle);
  $('#btn-import-deck-bundle').addEventListener('click', importDeckBundle);
  $('#btn-gallery-web').addEventListener('click', async () => {
    const result = await api.openGallery();
    if (result.ok) toast('Galerie', 'Im Browser geöffnet.', 'success', 2500);
    else toast('Galerie', result.error || 'Konnte nicht geöffnet werden.', 'error');
  });
  $('#btn-gallery-save').addEventListener('click', async () => {
    const result = await api.gallerySave(state.config.deck);
    if (result.ok) {
      toast('Galerie', `Gespeichert: ${result.file}`, 'success', 5000);
      renderDeckGallery();
    } else {
      toast('Galerie', result.error || 'Speichern fehlgeschlagen.', 'error');
    }
  });
  $('#btn-import-streamdeck').addEventListener('click', async () => {
    const result = await api.importStreamDeck();
    if (!result.ok) {
      if (!result.canceled) toast('Stream-Deck-Import', result.error || 'Fehlgeschlagen.', 'error', 6000);
      return;
    }
    const confirmed = await askConfirm({
      title: 'Stream-Deck-Profil übernehmen?',
      message: `${result.pages} Seite(n) aus „${result.deck.title}“ werden als Vita-Deck geladen. Das aktuelle Deck wird vorher gesichert.`,
      confirmLabel: 'Übernehmen'
    });
    if (!confirmed) return;
    await snapshotDeck();
    state.config.deck = result.deck;
    state.selectedPage = 0;
    state.selectedButton = 0;
    pushHistory('Stream-Deck-Profil importieren');
    scheduleSave();
    renderEditor();
    renderDashboard();
    toast('Stream Deck importiert', `${result.pages} Seiten übernommen.`, 'success', 5000);
  });
  $('#btn-favorites-page').addEventListener('click', createFavoritesPage);
  $('#btn-history-toggle').addEventListener('click', () => {
    state.historyOpen = !state.historyOpen;
    renderHistory();
  });
  $('#btn-history-close').addEventListener('click', () => {
    state.historyOpen = false;
    renderHistory();
  });
  $('#template-select').addEventListener('change', async (event) => {
    const id = event.target.value;
    event.target.value = '';
    if (id) await loadTemplate(id);
  });

  $('#preset-select').addEventListener('change', async (event) => {    const preset = event.target.value;
    const presetLabel = event.target.options[event.target.selectedIndex].textContent;
    event.target.value = '';
    if (!preset) return;
    const result = await api.preset(preset);
    if (!result.ok) {
      toast('Vorlage nicht geladen', result.error || 'Unbekannter Fehler.', 'error', 6000);
      return;
    }
    const deck = result.deck;
    const pageCount = Array.isArray(deck.pages) ? deck.pages.length : 0;
    const buttonCount = Array.isArray(deck.pages)
      ? deck.pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0)
      : 0;
    const warning = result.warning ? `\n\nHinweis: ${result.warning}` : '';
    const confirmed = await askConfirm({
      title: `Vorlage „${presetLabel}“ laden?`,
      message: `${pageCount} Seiten mit ${buttonCount} Tasten ersetzen das aktuelle Deck. Eine Sicherung wird automatisch angelegt.${warning}`,
      confirmLabel: 'Vorlage laden',
      eyebrow: 'DECK-VORLAGE'
    });
    if (!confirmed) return;
    const backup = await api.backupDeck(state.config.deck);
    state.undoDeck = clone(state.config.deck);
    state.config.deck = deck;
    state.selectedPage = 0;
    state.selectedButton = 0;
    pushHistory('Vorlage laden');
    scheduleSave();
    renderEditor();
    $('#btn-undo-preset').hidden = false;
    if (result.warning) {
      toast('Vorlage aus Cache geladen', result.warning, 'warn', 8000);
    } else {
      toast('Vorlage geladen', `${pageCount} Seite(n) übernommen.${backup.ok ? ' Sicherung angelegt.' : ''}`, 'success');
    }
  });

  $('#btn-undo-preset').addEventListener('click', () => {
    if (!state.undoDeck) return;
    state.config.deck = state.undoDeck;
    state.undoDeck = null;
    state.selectedPage = 0;
    state.selectedButton = 0;
    $('#btn-undo-preset').hidden = true;
    pushHistory('Vorlage rückgängig');
    scheduleSave();
    renderEditor();
    toast('Vorlage rückgängig', 'Das vorherige Deck wurde wiederhergestellt.', 'success');
  });

  const searchInput = $('#deck-search');
  const searchResults = $('#deck-search-results');
  const runSearch = () => {
    const query = String(searchInput.value || '').trim().toLowerCase();
    state.deckSearch = query;
    if (!query) {
      searchResults.hidden = true;
      searchResults.replaceChildren();
      return;
    }
    const hits = [];
    state.config.deck.pages.forEach((page, pageIndex) => {
      (page.buttons || []).forEach((button, buttonIndex) => {
        const haystack = `${button.label} ${button.sub} ${button.op} ${button.target}`.toLowerCase();
        if (haystack.includes(query)) hits.push({ page, button, pageIndex, buttonIndex });
      });
    });
    searchResults.hidden = false;
    if (!hits.length) {
      searchResults.replaceChildren(el('div', { class: 'empty-state', text: 'Keine Treffer.' }));
      return;
    }
    searchResults.replaceChildren(...hits.slice(0, 12).map((hit) => el('button', {
      type: 'button',
      class: 'search-result',
      onclick: () => {
        state.selectedPage = hit.pageIndex;
        state.selectedButton = hit.buttonIndex;
        searchResults.hidden = true;
        searchInput.value = '';
        state.deckSearch = '';
        renderEditor();
      }
    }, [
      el('strong', { text: `S${hit.pageIndex + 1} · T${hit.buttonIndex + 1}` }),
      el('span', { text: `${hit.page.name}: ${hit.button.label || 'Leer'} — ${hit.button.op}${hit.button.target ? ` · ${hit.button.target}` : ''}` })
    ])));
  };
  searchInput.addEventListener('input', runSearch);
  document.addEventListener('click', (event) => {
    if (event.target !== searchInput && !searchResults.contains(event.target)) searchResults.hidden = true;
  });

  const screen = $('#vita-screen');
  if (screen) {
    screen.addEventListener('dragover', (event) => {
      if (event.dataTransfer && [...event.dataTransfer.types].includes('Files')) {
        event.preventDefault();
        screen.classList.add('is-drop');
      }
    });
    screen.addEventListener('dragleave', () => screen.classList.remove('is-drop'));
    screen.addEventListener('drop', async (event) => {
      screen.classList.remove('is-drop');
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file) return;
      event.preventDefault();
      if (!/\.(vddeck|json)$/i.test(file.name)) {
        toast('Deck-Import', 'Bitte eine .vddeck- oder .json-Datei ablegen.', 'warn');
        return;
      }
      try {
        const text = await file.text();
        await applyImportedDeck(await api.importDeckData(text));
      } catch (error) {
        toast('Deck-Import', error.message, 'error', 5000);
      }
    });
  }
}

function wireConnection() {
  wireBackupRetention();
  wireObs();
  const reloadPlugins = async () => {
    if (!api || !api.plugins || typeof api.plugins.reload !== 'function') return false;
    const result = await api.plugins.reload();
    if (applyPluginSnapshot(result)) {
      renderPlugins();
      renderEditor();
      await refreshPluginCatalog();
      toast('Plugins', `${state.plugins.plugins.length} geladen.`, 'success', 2500);
      return true;
    }
    return false;
  };
  $('#btn-plugin-reload').addEventListener('click', () => reloadPlugins().catch((error) => toast('Plugins', error.message, 'error')));
  const catalogButton = $('#btn-plugin-catalog');
  if (catalogButton) {
    catalogButton.addEventListener('click', () => {
      refreshPluginCatalog().catch((error) => toast('Plugin-Katalog', error.message, 'error', 6000));
    });
  }
  const allowUnsigned = $('#plugins-allow-unsigned');
  if (allowUnsigned) {
    allowUnsigned.addEventListener('change', async (event) => {
      const enabled = event.target.checked === true;
      if (!api || !api.plugins || typeof api.plugins.reload !== 'function') {
        event.target.checked = !enabled;
        toast('Unsignierte Plugins', 'Plugin-System nicht verfügbar.', 'error', 4000);
        return;
      }
      state.config.ui.pluginsAllowUnsigned = enabled;
      scheduleSave();
      await saveConfig();
      try {
        const reloaded = await reloadPlugins();
        if (!reloaded) {
          toast('Unsignierte Plugins', 'Plugin-Liste konnte nicht neu geladen werden.', 'error', 5000);
          return;
        }
        toast(
          'Unsignierte Plugins',
          enabled
            ? 'Unsignierte Plugins sind erlaubt. Nur vertrauenswürdige Dateien verwenden.'
            : 'Unsignierte Plugins werden blockiert.',
          enabled ? 'warn' : 'info',
          5000
        );
      } catch (error) {
        toast('Unsignierte Plugins', error.message || 'Plugin-Liste konnte nicht neu geladen werden.', 'error', 5000);
      }
    });
  }
  $('#btn-plugin-folder').addEventListener('click', async () => {
    if (!api || !api.plugins || typeof api.plugins.openDir !== 'function') {
      toast('Plugins', 'Plugin-System nicht verfügbar.', 'error', 4000);
      return;
    }
    const result = await api.plugins.openDir();
    if (!result || !result.ok) toast('Plugins', (result && result.error) || 'Ordner konnte nicht geöffnet werden.', 'error');
  });
  $('#btn-streamdeck-export').addEventListener('click', async () => {
    const result = await api.exportStreamDeckPlugin();
    if (result.ok) toast('Stream Deck', 'Plugin gespeichert. Datei doppelklicken zum Installieren.', 'success', 4000);
    else if (!result.canceled) toast('Stream Deck', result.error || 'Export fehlgeschlagen.', 'error');
  });
  const saveD2 = () => {
    state.config.d2.baseUrl = $('#d2-url').value.trim();
    state.config.d2.token = $('#d2-token').value.trim();
    if ($('#d2-hmac')) state.config.d2.hmac = $('#d2-hmac').checked;
    state.d2Test = null;
    $('#d2-result').hidden = true;
    scheduleSave();
  };
  $('#d2-url').addEventListener('change', saveD2);
  $('#d2-token').addEventListener('change', saveD2);
  if ($('#d2-hmac')) $('#d2-hmac').addEventListener('change', saveD2);

  $('#btn-toggle-token').addEventListener('click', () => {
    const field = $('#d2-token');
    const show = field.type === 'password';
    field.type = show ? 'text' : 'password';
    $('#btn-toggle-token').textContent = show ? 'Verbergen' : 'Zeigen';
  });

  $('#btn-test-d2').addEventListener('click', async () => {
    const button = $('#btn-test-d2');
    button.disabled = true;
    button.textContent = 'Prüfe …';
    try {
      const result = await api.testD2({
        baseUrl: $('#d2-url').value.trim(),
        token: $('#d2-token').value.trim(),
        hmac: $('#d2-hmac') ? $('#d2-hmac').checked : false
      });
      state.d2Test = result;
      showD2Result(result);
      if (result.ok) {
        const previous = state.config.d2;
        state.config.d2 = {
          baseUrl: $('#d2-url').value.trim(),
          token: $('#d2-token').value.trim()
        };
        await saveConfig();
        if (previous.baseUrl !== state.config.d2.baseUrl || previous.token !== state.config.d2.token) {
          toast('Verbindung gespeichert', 'Die Vita erhält die neuen Daten automatisch.', 'success');
        }
        refreshStatus(true);
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Verbindung testen';
    }
  });

  $('#btn-tool-vendors').addEventListener('click', () => loadToolData('vendors'));
  $('#btn-tool-items').addEventListener('click', () => loadToolData('items'));
  $('#btn-tool-loadouts').addEventListener('click', () => loadToolData('loadouts'));
  const refreshToolFilter = () => { if (state.lastToolKind) loadToolData(state.lastToolKind); };
  $('#tool-data-search').addEventListener('input', refreshToolFilter);
  $('#tool-data-rarity').addEventListener('change', refreshToolFilter);
  $('#btn-icon-cache-clear').addEventListener('click', async () => {
    const result = await api.clearIcons();
    if (result.ok) toast('Icon-Cache', `${result.removed} Dateien gelöscht.`, 'success', 3000);
    else toast('Icon-Cache', result.error || 'Konnte nicht geleert werden.', 'error');
  });
  $('#api-method').addEventListener('change', () => {
    $('#api-tag').textContent = $('#api-method').value;
  });
  $('#btn-api-clear').addEventListener('click', () => {
    $('#api-path').value = '';
    $('#api-body').value = '';
    $('#api-result').hidden = true;
  });
  $('#btn-api-send').addEventListener('click', async () => {
    const path = $('#api-path').value.trim();
    if (!path.startsWith('/') || path.startsWith('//')) {
      toast('API-Explorer', 'Pfad muss mit / beginnen.', 'error');
      return;
    }
    const button = $('#btn-api-send');
    button.disabled = true;
    button.textContent = 'Sende …';
    try {
      const method = $('#api-method').value;
      const bodyText = $('#api-body').value.trim();
      if (bodyText) {
        try { JSON.parse(bodyText); } catch (error) {
          toast('API-Explorer', 'Body ist kein gültiges JSON.', 'error');
          return;
        }
      }
      const result = await api.requestD2({ path, method, body: bodyText || null });
      const out = $('#api-result');
      out.hidden = false;
      out.className = `api-result ${result.ok ? '' : 'err'}`;
      out.textContent = result.ok
        ? JSON.stringify(result.data, null, 2)
        : `Fehler: ${result.error || 'Unbekannt.'}`;
    } finally {
      button.disabled = false;
      button.textContent = 'Anfrage senden';
    }
  });

  $('#btn-d2-enable').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Stream-Deck-API automatisch aktivieren?',
      message: 'Vita Deck sichert die Tool-Konfiguration, aktiviert die lokale API auf Port 7331 und erzeugt einen neuen Token. Danach das Destiny 2 Tool neu starten.',
      confirmLabel: 'Aktivieren'
    });
    if (!confirmed) return;
    const button = $('#btn-d2-enable');
    button.disabled = true;
    button.textContent = 'Aktiviere …';
    try {
      const result = await api.enableD2Api();
      if (!result.ok) {
        toast('Aktivierung fehlgeschlagen', result.error || '', 'error', 7000);
        return;
      }
      $('#d2-url').value = 'http://127.0.0.1:7331';
      $('#d2-token').value = result.token;
      state.config.d2 = { ...(state.config.d2 || {}), baseUrl: 'http://127.0.0.1:7331', token: result.token };
      const box = $('#d2-result');
      box.hidden = false;
      box.className = 'result-box ok';
      box.replaceChildren(
        el('strong', { text: 'API aktiviert' }),
        el('span', { text: ' Tool-Konfiguration gesichert. Bitte das Destiny 2 Tool jetzt neu starten.' }),
        el('ul', { class: 'result-help' }, [
          el('li', { text: `Konfiguration: ${result.file}` }),
          el('li', { text: `Backup: ${result.backup}` }),
          el('li', { text: 'Danach „Verbindung testen“ drücken.' })
        ])
      );
      toast('API aktiviert', 'Destiny 2 Tool neu starten und danach testen.', 'success', 8000);
    } finally {
      button.disabled = false;
      button.textContent = 'API automatisch aktivieren';
    }
  });

  $('#btn-discover-d2').addEventListener('click', async () => {
    const button = $('#btn-discover-d2');
    button.disabled = true;
    button.textContent = 'Suche …';
    const list = $('#d2-discovery');
    try {
      const result = await api.discoverD2();
      list.hidden = false;
      if (!result.ports || !result.ports.length) {
        list.replaceChildren(el('div', { class: 'empty-state', text: 'Kein Destiny 2 Tool auf 127.0.0.1:7300–7400 gefunden.' }));
        return;
      }
      list.replaceChildren(...result.ports.map((entry) => el('div', { class: 'discovery-item' }, [
        el('code', { text: `${entry.baseUrl}${entry.health && entry.health.running === false ? ' (API gestoppt)' : ''}` }),
        el('button', {
          class: 'secondary',
          text: 'Übernehmen',
          onclick: async () => {
            $('#d2-url').value = entry.baseUrl;
            saveD2();
            await saveConfig();
            toast('Adresse übernommen', entry.baseUrl, 'success');
            setView('connection');
          }
        })
      ])));
    } finally {
      button.disabled = false;
      button.textContent = 'Tool suchen';
    }
  });

  $('#bridge-port').addEventListener('change', () => {
    const port = Number($('#bridge-port').value);
    if (!Number.isFinite(port) || port < 1024 || port > 65535) {
      toast('Ungültiger Port', 'Erlaubt sind 1024 bis 65535.', 'error');
      $('#bridge-port').value = state.config.server.port;
      return;
    }
    state.config.server.port = Math.round(port);
    scheduleSave();
    toast('Port geändert', 'Die Brücke startet automatisch neu.', 'info');
  });

  $('#bridge-pin').addEventListener('change', () => {
    const pin = $('#bridge-pin').value.trim();
    if (!/^\d{6,8}$/.test(pin)) {
      toast('Ungültige PIN', 'Mindestens 6, höchstens 8 Ziffern.', 'error');
      $('#bridge-pin').value = state.config.server.pin;
      return;
    }
    state.config.server.pin = pin;
    scheduleSave();
  });

  $('#bridge-discovery').addEventListener('change', (event) => {
    state.config.server.discovery = event.target.checked;
    scheduleSave();
  });
  $('#bridge-autostart').addEventListener('change', (event) => {
    state.config.server.autoStart = event.target.checked;
    scheduleSave();
  });

  $('#bridge-bind').addEventListener('change', (event) => {
    state.config.server.bindAddress = event.target.value || '0.0.0.0';
    scheduleSave();
    toast('Netzwerk-Interface', 'Die Brücke startet automatisch neu.', 'info');
  });

  $('#bridge-require-header').addEventListener('change', (event) => {
    state.config.server.requireHeader = event.target.checked;
    scheduleSave();
  });
  $('#bridge-require-device').addEventListener('change', (event) => {
    state.config.server.requireDevice = event.target.checked;
    scheduleSave();
    toast(
      'Geräte-Kopplung',
      event.target.checked
        ? 'Nur noch gekoppelte Vitas dürfen zugreifen.'
        : 'Auch die PIN-Anmeldung älterer Vitas ist erlaubt.',
      event.target.checked ? 'success' : 'warn'
    );
  });
  $('#bridge-pair-approval').addEventListener('change', (event) => {
    state.config.server.pairApproval = event.target.checked;
    scheduleSave();
    toast('Kopplungs-Freigabe', event.target.checked ? 'Neue Geräte müssen am PC bestätigt werden.' : 'Neue Geräte werden automatisch akzeptiert.', event.target.checked ? 'success' : 'warn');
  });
  $('#bridge-require-console').addEventListener('change', (event) => {
    state.config.server.requireConsole = event.target.checked;
    scheduleSave();
    toast('Konsolen-ID', event.target.checked ? 'Nur Vitas mit gebundener Konsolen-ID dürfen koppeln.' : 'Konsolen-ID wird bei neuen Kopplungen weiterhin gebunden.', 'info');
  });
  $('#bridge-legacy-compat').addEventListener('change', (event) => {
    state.config.server.legacyCompat = event.target.checked;
    scheduleSave();
    toast('Kompatibilitätsmodus', event.target.checked ? 'Vita 1.2.x darf wieder per PIN zugreifen. Bitte bald aktualisieren.' : 'Nur aktuelle Vita-Apps werden akzeptiert.', event.target.checked ? 'warn' : 'success');
  });
  $('#bridge-shot-retention').addEventListener('change', (event) => {
    const value = Math.max(1, Math.min(100, Math.round(Number(event.target.value) || 30)));
    event.target.value = value;
    state.config.server.screenshotRetention = value;
    scheduleSave();
  });
  $('#bridge-allowlist').addEventListener('change', (event) => {
    state.config.server.allowlist = String(event.target.value || '')
      .split(/[,\s]+/)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .slice(0, 32);
    scheduleSave();
    toast('IP-Allowlist', state.config.server.allowlist.length ? state.config.server.allowlist.join(', ') : 'Alle IPs erlaubt.', 'info', 4000);
  });
  $('#ui-language').addEventListener('change', (event) => {
    state.config.ui.language = event.target.value === 'en' ? 'en' : 'de';
    applyUiPreferences();
    applyLanguagePlaceholders();
    scheduleSave();
    toast('Sprache', state.config.ui.language === 'en' ? 'English selected. Some dynamic messages remain German.' : 'Deutsch ausgewählt.', 'info', 3000);
  });
  $('#ui-large-text').addEventListener('change', (event) => {
    state.config.ui.largeText = event.target.checked;
    applyUiPreferences();
    scheduleSave();
  });
  if ($('#ui-colorblind')) $('#ui-colorblind').addEventListener('change', (event) => {
    state.config.ui.colorblind = event.target.checked;
    applyUiPreferences();
    scheduleSave();
  });
  $('#ui-high-contrast').addEventListener('change', (event) => {
    state.config.ui.highContrast = event.target.checked;
    applyUiPreferences();
    scheduleSave();
  });
  $('#ui-font-scale').addEventListener('change', (event) => {
    state.config.ui.fontScale = Math.max(100, Math.min(130, Number(event.target.value) || 100));
    applyUiPreferences();
    scheduleSave();
  });
  $('#ui-reduced-motion').addEventListener('change', (event) => {
    state.config.ui.reducedMotion = event.target.checked;
    applyUiPreferences();
    scheduleSave();
  });
  $('#app-auto-update').addEventListener('change', (event) => {
    state.config.ui.autoUpdate = event.target.checked;
    scheduleSave();
  });
  $('#update-feed').addEventListener('change', (event) => {
    state.config.ui.updateFeed = event.target.value.trim();
    scheduleSave();
  });
  $('#update-channel').addEventListener('change', (event) => {
    state.config.ui.updateChannel = event.target.value === 'beta' ? 'beta' : 'stable';
    scheduleSave();
  });
  $('#require-update-signature').addEventListener('change', (event) => {
    state.config.ui.requireUpdateSignature = event.target.checked;
    scheduleSave();
  });
  $('#btn-check-update').addEventListener('click', checkForUpdates);
  $('#btn-portable-download').addEventListener('click', downloadPortableUpdateAction);
  $('#btn-portable-install').addEventListener('click', installPortableUpdateAction);
  $('#btn-portable-rollback').addEventListener('click', rollbackPortableUpdateAction);
  $('#btn-download-update').addEventListener('click', async () => {
    const result = await api.downloadUpdate();
    if (!result.ok) toast('Update', result.error || '', 'error');
  });
  $('#btn-install-update').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Update installieren?',
      message: 'Vita Deck wird beendet, das Update installiert und die App neu gestartet.',
      confirmLabel: 'Installieren'
    });
    if (confirmed) await api.installUpdate();
  });
  $('#btn-rollback').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Vorherige Version installieren?',
      message: 'Wähle das Setup einer früheren Version. Vita Deck wird danach beendet.',
      confirmLabel: 'Setup wählen'
    });
    if (!confirmed) return;
    const result = await api.installRollback();
    if (result.ok) toast('Rollback', result.path, 'warn', 6000);
    else if (!result.canceled) toast('Rollback fehlgeschlagen', result.error || '', 'error');
  });

  $('#btn-firewall').addEventListener('click', async () => {
    const box = $('#firewall-state');
    box.hidden = false;
    box.className = 'result-box';
    box.replaceChildren(el('span', { text: 'Prüfe Windows-Firewall …' }));
    const result = await api.firewallStatus();
    if (!result.ok) {
      box.className = 'result-box err';
      box.replaceChildren(el('strong', { text: 'Prüfung fehlgeschlagen' }), el('span', { text: result.error || '' }));
      return;
    }
    if (result.exists) {
      box.className = 'result-box ok';
      box.replaceChildren(el('strong', { text: 'Firewall-Regel vorhanden' }), el('span', { text: `TCP ${state.config.server.port} ist für private Netzwerke freigegeben.` }));
      return;
    }
    box.className = 'result-box err';
    box.replaceChildren(
      el('strong', { text: 'Keine Regel „Vita Deck“ gefunden' }),
      el('span', { text: 'Ohne Freigabe kann die Vita die Brücke nicht erreichen.' }),
      el('button', {
        class: 'secondary small',
        text: 'Regel jetzt anlegen (UAC)',
        onclick: async () => {
          const added = await api.firewallAdd();
          if (added.ok) {
            toast('Firewall', 'UAC-Dialog bestätigen. Danach erneut prüfen.', 'info', 6000);
            setTimeout(() => $('#btn-firewall').click(), 4000);
          } else {
            toast('Firewall', added.error || 'Regel konnte nicht angelegt werden.', 'error', 6000);
          }
        }
      })
    );
  });

  $('#btn-d2-path').addEventListener('click', async () => {
    const result = await api.chooseD2Path();
    if (result.ok) {
      state.config = result.config;
      renderConnection();
      toast('Tool-Pfad', result.path, 'success', 5000);
    } else if (!result.canceled) {
      toast('Tool-Pfad', result.error || '', 'error');
    }
  });

  $('#btn-d2-start').addEventListener('click', async () => {
    const button = $('#btn-d2-start');
    button.disabled = true;
    button.textContent = 'Starte …';
    try {
      const result = await api.startD2();
      if (result.ok) {
        toast(result.already ? 'Tool läuft bereits' : 'Tool gestartet', '', 'success', 4000);
        setTimeout(() => refreshStatus(true), 2500);
      } else {
        toast('Tool-Start fehlgeschlagen', result.error || 'Pfad prüfen.', 'error', 6000);
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Tool starten';
    }
  });

  $('#btn-support').addEventListener('click', async () => {
    const result = await api.exportSupport();
    if (result.ok) toast('Support-Paket', result.path, 'success', 6000);
    else if (!result.canceled) toast('Support-Paket', result.error || '', 'error', 6000);
  });

  $('#btn-vita-shot').addEventListener('click', requestVitaScreenshot);
  $('#btn-vita-live').addEventListener('click', () => (state.liveTimer ? stopVitaLive() : startVitaLive()));
  $('#btn-dash-vita-shot').addEventListener('click', requestVitaScreenshot);
  $('#btn-schedule-add').addEventListener('click', addSchedule);
  $('#btn-schedule-cancel').addEventListener('click', resetScheduleForm);
  $('#btn-loadouts-reload').addEventListener('click', () => loadLoadouts(false));
  $('#loadout-search').addEventListener('input', renderLoadoutBrowser);
  $('#loadout-class').addEventListener('change', renderLoadoutBrowser);
  $('#btn-vita-clear').addEventListener('click', clearVitaScreenshots);
  $('#btn-vita-export').addEventListener('click', async () => {
    const result = await api.exportVitaScreenshots();
    if (result.ok) toast('Galerie exportiert', `${result.count} Bilder · ${result.path}`, 'success', 6000);
    else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error', 6000);
  });
  $('#btn-vita-compare').addEventListener('click', async () => {
    state.compareMode = !state.compareMode;
    state.compareShots = [];
    $('#btn-vita-compare').classList.toggle('is-active', state.compareMode);
    await renderVitaGallery();
    await renderVitaCompare();
    toast('Vergleich', state.compareMode ? 'Zwei Screenshots auswählen.' : 'Vergleich beendet.', 'info', 2500);
  });
  $('#btn-dash-vita-clear').addEventListener('click', clearVitaScreenshots);
  $('#btn-vita-logs').addEventListener('click', requestVitaLogs);
  $('#btn-dash-vita-remote').addEventListener('click', () => setView('connection'));
  $('#btn-vita-setup').addEventListener('click', runVitaSetup);
  $('#btn-vita-setup-detect').addEventListener('click', detectVitaAddress);
  $('#btn-profile-export').addEventListener('click', async () => {
    const result = await api.exportProfiles();
    if (result.ok) toast('Profile', 'Export gespeichert.', 'success', 3000);
    else if (!result.canceled) toast('Profile', result.error || 'Export fehlgeschlagen.', 'error');
  });
  $('#btn-profile-import').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Vita-Profile importieren?',
      message: 'Die drei Serverprofile auf der Vita werden überschrieben. Die Vita danach neu starten.',
      confirmLabel: 'Importieren'
    });
    if (!confirmed) return;
    const result = await api.importProfiles();
    if (result.ok) toast('Profile', `${result.written} Profile importiert, aktiv ${result.active}.`, 'success', 5000);
    else if (!result.canceled) toast('Profile', result.error || 'Import fehlgeschlagen.', 'error');
  });
  $('#vita-shot').addEventListener('click', sendVitaTouch);
  $$('#vita-remote [data-remote]').forEach((button) => {
    button.addEventListener('click', () => sendVitaRemote(button.dataset.remote));
  });
  const cancelAction = async () => {
    const result = await api.cancelAction();
    toast(
      'Aktion abbrechen',
      result.ok ? 'Abbruch angefordert.' : 'Es läuft gerade keine Aktion.',
      result.ok ? 'warn' : 'info',
      3000
    );
  };
  $('#btn-vita-cancel').addEventListener('click', cancelAction);
  $('#btn-action-cancel').addEventListener('click', cancelAction);
  $('#btn-retry-action').addEventListener('click', async () => {
    const result = await api.retryLastAction();
    toast('Aktion wiederholen', result.ok ? (result.message || 'Aktion ausgeführt.') : (result.error || 'Fehlgeschlagen.'), result.ok ? 'success' : 'error', 5000);
    await refreshStatus(true);
  });

  $('#btn-bridge-toggle').addEventListener('click', async () => {
    const result = bridgeRunning() ? await api.bridgeStop() : await api.bridgeStart();
    state.bridge = result;
    renderLive();
    renderConnection();
    toast(bridgeRunning() ? 'Brücke gestartet' : 'Brücke gestoppt', bridgeRunning() ? `Port ${result.port}` : 'Die Vita kann keine Daten mehr laden.', bridgeRunning() ? 'success' : 'warn');
  });

  $('#btn-rotate-pin').addEventListener('click', async () => {    const confirmed = await askConfirm({
      title: 'Neue PIN erzeugen?',
      message: 'Die Vita verliert die Verbindung, bis die neue PIN dort eingetragen ist.',
      confirmLabel: 'PIN erneuern'
    });
    if (!confirmed) return;
    const result = await api.rotatePin();
    if (result.ok) {
      state.config = result.config;
      renderConnection();
      toast('Neue PIN', result.pin, 'success', 5000);
    }
  });

  $('#btn-new-pair-code').addEventListener('click', async () => {
    const result = await api.issuePairToken();
    if (result && result.ok) {
      state.bridge = result.bridge;
      renderLive();
      toast('Kopplungscode', 'Neuer Einmal-Code erzeugt. Er gilt fünf Minuten.', 'success', 4000);
    } else {
      toast('Kopplungscode', (result && result.error) || 'Konnte nicht erzeugt werden.', 'error');
    }
  });

  $('#app-autostart').addEventListener('change', async (event) => {
    const result = await api.setAutostart(event.target.checked);
    if (!result.ok) {
      toast('Autostart', result.error || 'Konnte nicht gesetzt werden.', 'error');
      event.target.checked = !event.target.checked;
    } else {
      state.config.ui.autostartApp = event.target.checked;
      toast('Autostart', event.target.checked ? 'Vita Deck startet mit Windows.' : 'Autostart deaktiviert.', 'success');
    }
  });
  $('#app-start-minimized').addEventListener('change', (event) => {
    state.config.ui.startMinimized = event.target.checked;
    scheduleSave();
  });
  $('#app-close-tray').addEventListener('change', (event) => {
    state.config.ui.closeToTray = event.target.checked;
    scheduleSave();
  });
  $('#app-notifications').addEventListener('change', (event) => {
    state.config.ui.notifications = event.target.checked;
    scheduleSave();
  });

  $('#btn-export-config').addEventListener('click', async () => {
    const result = await api.exportConfig();
    if (result.ok) toast('Exportiert', result.path, 'success', 5000);
    else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error');
  });
  $('#btn-export-config-secure').addEventListener('click', async () => {
    const password = window.prompt('Passwort für den verschlüsselten Export (mind. 8 Zeichen):', '');
    if (!password) return;
    const includeSecrets = !window.confirm('Secrets (PIN, Tokens) mitschicken?\nOK = ja, Abbrechen = nur Einstellungen.');
    const result = await api.exportConfigSecure({ password, includeSecrets });
    if (result.ok) toast('Sicher exportiert', result.path, 'success', 6000);
    else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error', 6000);
  });
  $('#btn-import-config').addEventListener('click', async () => {
    const result = await api.importConfig();
    if (result.ok) {
      const pages = Array.isArray(result.config.deck && result.config.deck.pages) ? result.config.deck.pages.length : 0;
      const profiles = Array.isArray(result.config.profiles) ? result.config.profiles.length : 0;
      const devices = Array.isArray(result.config.server && result.config.server.devices) ? result.config.server.devices.length : 0;
      const templates = Array.isArray(result.config.templates) ? result.config.templates.length : 0;
      const confirmed = await askConfirm({
        title: 'Konfiguration importieren?',
        message: `Die Datei enthält ${pages} Seite(n), ${profiles} Profil(e), ${devices} Gerät(e) und ${templates} Vorlage(n). Die aktuelle Konfiguration wird ersetzt; eine Sicherung wird vorher angelegt.`,
        confirmLabel: 'Importieren',
        eyebrow: 'MIGRATION'
      });
      if (!confirmed) return;
      state.config = result.config;
      state.selectedPage = 0;
      renderConnection();
      renderDashboard();
      toast('Importiert', 'Konfiguration wurde übernommen.', 'success');
    } else if (result.encrypted) {
      const password = window.prompt('Diese Datei ist verschlüsselt. Passwort eingeben:', '');
      if (!password) return;
      const decrypted = await api.importConfigSecure({ password, path: result.path });
      if (decrypted.ok) {
        state.config = decrypted.config;
        state.bridge = decrypted.bridge || state.bridge;
        state.selectedPage = 0;
        renderConnection();
        renderDashboard();
        toast('Importiert', 'Verschlüsselte Konfiguration übernommen.', 'success');
      } else {
        toast('Import fehlgeschlagen', decrypted.error || '', 'error', 6000);
      }
    } else if (!result.canceled) {
      toast('Import fehlgeschlagen', result.error || '', 'error', 6000);
    }
  });
  $('#btn-import-config-secure').addEventListener('click', async () => {
    const password = window.prompt('Passwort der verschlüsselten Konfiguration:', '');
    if (!password) return;
    const result = await api.importConfigSecure({ password });
    if (result.ok) {
      state.config = result.config;
      state.bridge = result.bridge || state.bridge;
      state.selectedPage = 0;
      renderConnection();
      renderDashboard();
      toast('Importiert', 'Verschlüsselte Konfiguration übernommen.', 'success');
    } else if (!result.canceled) {
      toast('Import fehlgeschlagen', result.error || '', 'error', 6000);
    }
  });
  $('#btn-open-data-2').addEventListener('click', () => api.openDataDir());
  if ($('#btn-icon-refresh')) $('#btn-icon-refresh').addEventListener('click', renderCustomIcons);
  if ($('#btn-notification-add')) $('#btn-notification-add').addEventListener('click', addNotificationRule);
  if ($('#btn-session-refresh')) $('#btn-session-refresh').addEventListener('click', () => pollBridge().then(renderSessions));
  if ($('#btn-storage-refresh')) $('#btn-storage-refresh').addEventListener('click', refreshStorage);
  if ($('#btn-guest-link')) $('#btn-guest-link').addEventListener('click', async () => {
    const result = await api.guestLink();
    if (result && result.ok) {
      await copyText(result.url);
      toast('Kopiert', 'Gastlink ist 60 Minuten lesend gültig.', 'success', 5000);
    } else {
      toast('Gastlink', (result && result.error) || 'Konnte nicht erstellt werden.', 'error');
    }
  });
  if ($('#btn-preset-gallery')) $('#btn-preset-gallery').addEventListener('click', () => renderPresetGallery().catch(() => {}));
  $('#btn-open-log').addEventListener('click', () => api.openLog());
  $('#btn-open-vpk').addEventListener('click', async () => {
    const result = await api.openVpk();
    if (!result.ok) toast('VPK nicht gefunden', result.error || '', 'warn', 6000);
  });
  $('#btn-open-data').addEventListener('click', () => api.openDataDir());
}

function wireDoctor() {
  $('#btn-doctor-run').addEventListener('click', runDoctorChecks);
  $('#btn-doctor-refresh').addEventListener('click', async () => {
    await Promise.all([runDoctorChecks(), pollBridge(), refreshStatus(true)]);
  });
  $('#btn-doctor-connection').addEventListener('click', () => setView('connection'));
  $('#btn-doctor-logs').addEventListener('click', () => setView('logs'));
  $('#btn-doctor-audit').addEventListener('click', exportAuditCsv);
  if ($('#btn-audit-verify')) $('#btn-audit-verify').addEventListener('click', verifyAuditChain);
  $('#btn-doctor-data').addEventListener('click', () => api.openDataDir());
  $('#btn-backup-deck').addEventListener('click', async () => {
    await snapshotDeck();
    await loadBackups();
  });
  $('#btn-backup-config').addEventListener('click', async () => {
    const result = await api.createConfigBackup();
    if (result.ok) toast('Config-Snapshot', result.file || 'Erstellt.', 'success', 3000);
    await loadBackups();
  });
  $('#btn-devices-remove-all').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Alle Geräte trennen?',
      message: 'Alle gekoppelten Vitas verlieren ihr Token und müssen sich neu mit der PIN koppeln.',
      confirmLabel: 'Alle trennen'
    });
    if (!confirmed) return;
    const result = await api.removeAllDevices();
    if (result.ok) {
      state.config = result.config;
      state.bridge = result.bridge;
      renderConnection();
      toast('Geräte getrennt', `${result.count} Eintrag/Einträge entfernt.`, 'warn', 4000);
    }
  });
  $('#btn-log-export').addEventListener('click', async () => {
    const result = await api.exportLog('txt');
    if (result.ok) toast('Protokoll exportiert', result.path, 'success', 5000);
    else if (!result.canceled) toast('Export fehlgeschlagen', result.error || '', 'error', 5000);
  });
  $('#log-search').addEventListener('input', () => {
    state.logFilter.search = $('#log-search').value;
    renderLogs();
  });
  $('#log-type').addEventListener('change', () => {
    state.logFilter.type = $('#log-type').value;
    renderLogs();
  });
}

function wireLogs() {
  $('#btn-audit-export').addEventListener('click', exportAuditCsv);
  $('#btn-log-clear').addEventListener('click', async () => {
    await api.clearLog();
    state.logs = [];
    renderLogs();
    renderActivity();
    toast('Protokoll geleert', '', 'success', 1800);
  });
  $('#btn-log-copy').addEventListener('click', () => {
    const text = state.logs.map((entry) => `${new Date(entry.at).toLocaleString('de-DE')} [${entry.type}] ${entry.message}`).join('\n');
    copyText(text);
  });
  $('#btn-clear-activity').addEventListener('click', () => {
    state.logs = [];
    renderActivity();
  });
  $('#btn-retry-last').addEventListener('click', async () => {
    const result = await api.retryLastAction();
    toast('Wiederholen', result.ok ? (result.message || 'Aktion ausgeführt.') : (result.error || 'Keine Aktion vorhanden.'), result.ok ? 'success' : 'warn', 4500);
    await refreshStatus(true);
  });
}

/* ---------- Init ---------- */

async function init() {
  if (!api) {
    document.body.innerHTML = '<div style="padding:40px;font-family:Segoe UI;color:#fff">Die Electron-Brücke konnte nicht geladen werden. Bitte die App über <code>npm start</code> starten.</div>';
    return;
  }
  try {
    const initial = await api.getState();
    state.config = initial.config;
    state.bridge = initial.bridge;
    state.meta = initial.meta;
    state.logs = initial.logs || [];
    state.updateState = initial.update || null;
    applyUiPreferences();
    applyRendererTheme(state.config.deck.theme, state.config.ui.themePreset);
    state.history = [historySnapshot('Start')];
    state.historyIndex = 0;
    state.selectedTiles.add(0);
    $('#app-version').textContent = initial.meta.appVersion;
    if ($('#about-version')) $('#about-version').textContent = initial.meta.appVersion;
    const aboutSupport = $('#btn-about-support');
    if (aboutSupport) aboutSupport.addEventListener('click', () => { const main = $('#btn-support'); if (main) main.click(); });
    renderLive();
    renderDashboard();
    if (location.hash) {
      const view = location.hash.replace('#', '');
      if (VIEW_META[view]) setView(view, false);
    }
    const isE2E = Boolean(state.meta && state.meta.e2e);
    if (!isE2E) {
      await Promise.all([refreshStatus(false), loadLoadouts(true), pollBridge(), refreshPlugins(), refreshPluginCatalog()]);
    }
    renderEditor();
    renderPresetGallery().catch(() => {});
    renderDeckTimeline().catch(() => {});
    if (!isE2E) fetchVitaScreenshot(true).catch(() => {});
  } catch (error) {
    toast('Startfehler', error.message, 'error', 8000);
  }

  wireNavigation();
  wireEditor();
  wireConnection();
  wireDeviceControls();
  wireDoctor();
  wireLogs();
  if ($('#btn-mini-deck')) $('#btn-mini-deck').addEventListener('click', () => api.openMini());
  if ($('#faq-search')) $('#faq-search').addEventListener('input', renderFaq);
  if ($('#character-select')) $('#character-select').addEventListener('change', async (event) => {
    const result = await api.setCharacter(Number(event.target.value));
    if (result && result.ok) {
      state.config = result.config || state.config;
      const mapped = state.config.ui && state.config.ui.classProfiles
        ? state.config.ui.classProfiles[String(result.character)]
        : '';
      if (mapped && mapped !== state.config.activeProfile) switchProfile(mapped);
      toast('Charakter', event.target.options[event.target.selectedIndex].textContent, 'success', 1800);
      refreshStatus(true).catch(() => {});
    } else {
      toast('Charakter', (result && result.error) || 'Umschalten fehlgeschlagen.', 'error');
    }
  });
  const applyCustomTheme = () => {
    state.config.ui.themePreset = 'custom';
    state.config.deck.theme = {
      ...(state.config.deck.theme || {}),
      accent: $('#theme-accent').value,
      accent2: $('#theme-accent2').value
    };
    applyRendererTheme(state.config.deck.theme, 'custom');
    scheduleSave();
  };
  if ($('#theme-accent')) $('#theme-accent').addEventListener('input', applyCustomTheme);
  if ($('#theme-accent2')) $('#theme-accent2').addEventListener('input', applyCustomTheme);
  if ($('#btn-lang-pack')) $('#btn-lang-pack').addEventListener('click', async () => {
    const result = await api.loadLanguagePack();
    if (result && result.ok) {
      Object.assign(I18N_EN, result.strings);
      try { localStorage.setItem('vitadeck.langpack', JSON.stringify(result.strings)); } catch (error) { /* optional */ }
      translateDom();
      toast('Sprachpaket', `${result.count} Texte geladen.`, 'success', 3000);
    } else if (result && !result.canceled) {
      toast('Sprachpaket', result.error || 'Laden fehlgeschlagen.', 'error');
    }
  });
  showWhatsNew();

  api.onLog((entry) => {
    state.logs.push(entry);
    while (state.logs.length > 1000) state.logs.shift();
    if (state.view === 'logs') renderLogs();
    if (state.view === 'dashboard') renderActivity();
    if (entry.type === 'error') renderLive();
  });

  if (typeof api.onObsStatus === 'function') {
    api.onObsStatus((status) => {
      if (!status || typeof status !== 'object') return;
      state.obs = { ...(state.obs || {}), ...status };
      renderObsCard();
    });
  }

  if (api.onPairRequest) {
    api.onPairRequest((request) => {
      queuePairRequest(request).catch(() => {
        if (api.respondPair) api.respondPair({ id: request.id, approve: false }).catch(() => {});
      });
    });
  }

  if (api.onDevicesChanged) {
    api.onDevicesChanged(async () => {
      await pollBridge();
      if ($('#paired-list')) renderPairedDevices();
    });
  }

  if (api.onVitaSetupProgress) {
    api.onVitaSetupProgress((entry) => {
      const box = $('#vita-setup-result');
      if (!box || !entry) return;
      box.hidden = false;
      box.className = 'result-box';
      box.replaceChildren(el('span', { text: entry.message || 'Einrichtung läuft …' }));
    });
  }

  if (api.onUpdateStatus) {
    api.onUpdateStatus((status) => {
      state.updateState = status;
      renderUpdateStatus(status);
    });
  }

  if (api.onNavigate) {
    api.onNavigate((view) => {
      if (view && VIEW_META[view]) setView(view);
    });
  }

  setInterval(pollBridge, 3000);
  setInterval(() => refreshStatus(false), 12000);
  setInterval(() => {
    if (state.view === 'connection') renderClients();
    if (state.view === 'dashboard') renderActivity();
  }, 15000);

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    const editing = target && ['input', 'textarea', 'select'].includes(String(target.tagName || '').toLowerCase());
    if (editing || state.view !== 'deck') return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      const page = selectedPage();
      if (!page) return;
      event.preventDefault();
      state.selectedTiles.clear();
      page.buttons.forEach((entry, index) => state.selectedTiles.add(index));
      renderEditorGrid();
      renderInspector();
      return;
    }
    if (!event.ctrlKey && !event.altKey && !event.metaKey &&
        (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      clearTiles([...state.selectedTiles]);
    }
  });

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    const editing = target && ['input', 'textarea', 'select'].includes(String(target.tagName || '').toLowerCase());
    if (event.ctrlKey || event.altKey || event.metaKey || editing) return;
    if (state.view !== 'deck' || event.key === 'Escape') return;
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Enter') {
      const button = selectedButton();
      if (button) testButton(button, selectedPage());
      return;
    }
    const page = selectedPage();
    const cols = Math.max(1, Number(page && page.cols) || 4);
    const rows = Math.max(1, Number(page && page.rows) || 2);
    const slots = page ? page.buttons.length : cols * rows;
    const column = state.selectedButton % cols;
    const row = Math.floor(state.selectedButton / cols);
    let next = state.selectedButton;
    if (event.key === 'ArrowLeft' && column > 0) next -= 1;
    if (event.key === 'ArrowRight' && column < cols - 1 && next + 1 < slots) next += 1;
    if (event.key === 'ArrowUp' && row > 0) next -= cols;
    if (event.key === 'ArrowDown' && row < rows - 1 && next + cols < slots) next += cols;
    selectButton(next);
    const tile = $$('#editor-grid .vita-tile')[next];
    if (tile) tile.focus();
  });

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openPalette();
      return;
    }
    if (event.key === 'Escape' && !$('#palette-backdrop').hidden) closePalette();
  });
  $('#palette-input').addEventListener('input', renderPalette);
  $('#palette-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = paletteCommands().find((command) => command.label.toLowerCase().includes(String($('#palette-input').value || '').toLowerCase()));
      runPaletteCommand(first);
    }
  });
  $('#palette-backdrop').addEventListener('click', (event) => {
    if (event.target === $('#palette-backdrop')) closePalette();
  });

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveConfig().catch(() => {});
      return;
    }
    if (event.ctrlKey && event.key.toLowerCase() === 'r') {
      event.preventDefault();
      refreshStatus(true);
      pollBridge();
      return;
    }
    const target = event.target;
    const editing = target && ['input', 'textarea', 'select'].includes(String(target.tagName || '').toLowerCase());
    if (!event.ctrlKey || event.altKey || event.metaKey || editing) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
      event.preventDefault();
      redo();
    } else if (key === 'c') {
      event.preventDefault();
      copyTile();
    } else if (key === 'v') {
      event.preventDefault();
      pasteTile();
    }
  });
}

init();
