'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, safeStorage, Tray, nativeImage, Notification, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (error) {
  autoUpdater = null;
}

const { ConfigStore, cleanDeck, cleanConfig, csvCell, isolatedProfileDir, cleanupProfileDir, appendLogFile, installCrashWatchdog } = require('./config-store');
const { DeckBridge } = require('./bridge');
const { ObsClient } = require('./obs');
const { PluginHost } = require('./plugin-host');
const { IconService } = require('./icon-service');
const { setupVita, detectVita, discoverVita } = require('./vita-setup');
const { exportProfiles, importProfiles } = require('./vita-profiles');
const { redactText, redactConfig } = require('./redact');
const { runDoctor } = require('./doctor');
const { makeDeckFile, importDeckPayload, mergeDecks, deckPreviewHash } = require('./deck-file');
const { parseStreamDeckProfile } = require('./streamdeck-import');
const { enableD2Api } = require('./d2-integration');
const { encryptConfig, decryptConfig, isEncryptedConfig, isKeyEncryptedConfig, createDeckBundle, readDeckBundle, verifySha512, verifyUpdateFile, isPathInside } = require('./secure-config');
const { encodeDeckBackup, backupFileName, resolveBackupFile, pruneBackups, readDeckBackupFile } = require('./deck-backup');
const { verifyUpdateSignature } = require('./update-signature');
const { APP_NAME, APP_VERSION, PROTOCOL_VERSION, defaultDeck, blankDeck, parityDeck, loadoutDeck } = require('./defaults');

app.setName(APP_NAME);

const SMOKE = process.argv.includes('--smoke');
// E2E (Playwright) nutzt ein isoliertes Profil, ohne den eingebauten Smoke-Test.
const E2E = process.argv.includes('--e2e');
const ISOLATED_TEST = SMOKE || E2E;
// Der Smoke-Test nutzt ein eigenes Profil und darf parallel zur
// installierten App laufen.
const gotLock = ISOLATED_TEST || app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const PORTABLE_DIR = process.env.PORTABLE_EXECUTABLE_DIR || '';
if (!ISOLATED_TEST && PORTABLE_DIR) {
  app.setPath('userData', path.join(PORTABLE_DIR, 'VitaDeckData'));
}

let isolatedProfilePath = '';
if (ISOLATED_TEST) {
  // Reproduzierbare Screenshots und Tests: eigenes Profil pro Prozess.
  // Parallele Smokes/E2E-Läufe dürfen sich nicht gegenseitig blockieren.
  isolatedProfilePath = isolatedProfileDir(os.tmpdir(), E2E ? 'e2e' : 'smoke');
  fs.mkdirSync(isolatedProfilePath, { recursive: true });
  app.setPath('userData', isolatedProfilePath);
}

const rootDir = path.join(__dirname, '..');
let mainWindow = null;
let store = null;
let bridge = null;
let plugins = null;
let icons = null;
let obs = null;
let tray = null;
let trayRefresh = null;
let isQuitting = false;
const pendingPairRequests = new Map();
let pairRequestSeq = 0;
let updateState = { state: 'idle', at: 0, version: '' };

const logs = [];
const logFile = () => path.join(app.getPath('userData'), 'logs', 'vita-deck.log');
const logJsonlFile = () => path.join(app.getPath('userData'), 'logs', 'vita-deck.jsonl');
const loadoutCacheFile = () => path.join(app.getPath('userData'), 'loadouts-cache.json');

function readLoadoutCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(loadoutCacheFile(), 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item === 'object' && item.id)
      .slice(0, 20)
      .map((item) => ({
        id: String(item.id).slice(0, 80),
        name: String(item.name || 'Loadout').slice(0, 40),
        classType: Number(item.classType) || 0,
        items: Number(item.items) || 0
      }));
  } catch (error) {
    return [];
  }
}

function writeLoadoutCache(list) {
  if (!Array.isArray(list) || !list.length) return;
  try {
    fs.mkdirSync(path.dirname(loadoutCacheFile()), { recursive: true });
    fs.writeFileSync(loadoutCacheFile(), `${JSON.stringify(list.slice(0, 20), null, 2)}\n`, 'utf8');
  } catch (error) {
    // Der Loadout-Cache ist optional.
  }
}

function encryptToken(text) {
  try {
    if (!text || !safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.encryptString(String(text)).toString('base64');
  } catch (error) {
    return '';
  }
}

function decryptToken(encoded) {
  try {
    if (!encoded || !safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(Buffer.from(String(encoded), 'base64'));
  } catch (error) {
    return '';
  }
}

// Schlüssel für verschlüsselte Config-Snapshots. Er wird einmal zufällig
// erzeugt und über safeStorage (DPAPI/Schlüsselbund) geschützt abgelegt.
function backupKeyFile() {
  return path.join(app.getPath('userData'), 'backup-key.bin');
}

function loadBackupKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const file = backupKeyFile();
    if (fs.existsSync(file)) {
      const key = Buffer.from(safeStorage.decryptString(fs.readFileSync(file)), 'base64');
      if (key.length === 32) return key;
    }
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(key.toString('base64')));
    addLog('info', 'Backup-Schlüssel angelegt (safeStorage).');
    return key;
  } catch (error) {
    addLog('warn', `Backup-Schlüssel nicht verfügbar: ${error.message}`);
    return null;
  }
}

// Eigener Schlüssel für den Audit-Checkpoint (HMAC am Kettenanfang). Bewusst
// getrennt vom Backup-Schlüssel: Audit-Anker und Backup-Passwort sollen sich
// nicht gegenseitig kompromittieren. Ohne safeStorage bleibt die Kette
// hash-verankert (`anchored: 'hash'`), das ist kein Fehler.
function auditKeyFile() {
  return path.join(app.getPath('userData'), 'audit-key.bin');
}

function loadAuditKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const file = auditKeyFile();
    if (fs.existsSync(file)) {
      const key = Buffer.from(safeStorage.decryptString(fs.readFileSync(file)), 'base64');
      if (key.length === 32) return key;
    }
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(key.toString('base64')));
    addLog('info', 'Audit-Schlüssel angelegt (safeStorage).');
    return key;
  } catch (error) {
    addLog('warn', `Audit-Schlüssel nicht verfügbar: ${error.message}`);
    return null;
  }
}

// Optionaler privater Ed25519-Schlüssel für signierte Deck-Bundles. Fehlt er,
// wird das Bundle unsigniert exportiert (unsigned-Flag).
function bundlePrivateKey() {
  const candidates = [
    process.env.VITADECK_BUNDLE_PRIVATE_KEY,
    process.env.VITADECK_UPDATE_PRIVATE_KEY,
    path.join(rootDir, 'build', 'update-private-key.pem')
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return fs.readFileSync(candidate, 'utf8');
    } catch (error) {
      // nächster Kandidat
    }
  }
  return '';
}

function isEncryptedSnapshotFile(file) {
  let handle = null;
  try {
    handle = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(512);
    const read = fs.readSync(handle, buffer, 0, buffer.length, 0);
    return /"format"\s*:\s*"vitadeck-config-(aes|secure)"/.test(buffer.subarray(0, read).toString('utf8'));
  } catch (error) {
    return false;
  } finally {
    if (handle != null) {
      try { fs.closeSync(handle); } catch (error) { /* egal */ }
    }
  }
}

const LOG_MAX_BYTES = 2 * 1024 * 1024;

function redactLog(text) {
  return redactText(text, store && store.get());
}

function addLog(type, message, meta = {}) {
  const entry = {
    at: Date.now(),
    type: ['info', 'success', 'warn', 'error'].includes(type) ? type : 'info',
    message: redactLog(String(message || '')).slice(0, 500)
  };
  if (meta && meta.device) entry.device = String(meta.device).slice(0, 64);
  if (meta && meta.action) entry.action = String(meta.action).slice(0, 64);
  if (meta && meta.code != null) entry.code = Number(meta.code) || 0;
  logs.push(entry);
  while (logs.length > 1000) logs.shift();
  try {
    appendLogFile(logFile(), `${new Date(entry.at).toISOString()} [${entry.type}] ${entry.message}\n`, {
      maxBytes: LOG_MAX_BYTES,
      maxFiles: 3
    });
    appendLogFile(logJsonlFile(), `${JSON.stringify(entry)}\n`, {
      maxBytes: LOG_MAX_BYTES,
      maxFiles: 2
    });
  } catch (error) {
    // Wenn das Log nicht geschrieben werden kann, bleibt der Ringpuffer.
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log:entry', entry);
  }
}

// Crash-Watchdog: unbehandelte Fehler landen in crash-info.txt statt still zu beenden.
const CRASH_RESTART_ARG = '--crash-restarted';
const RESTARTED_FROM_CRASH = process.argv.includes(CRASH_RESTART_ARG);
let crashReportWritten = false;

installCrashWatchdog({
  process,
  directory: app.getPath('userData'),
  version: `${APP_NAME} ${APP_VERSION}`,
  getLogs: () => logs,
  log: (type, message) => addLog(type, message),
  notify: (title, body, type) => notify(title, body, type),
  onCrash: () => { crashReportWritten = true; },
  shouldRestart: () => {
    if (ISOLATED_TEST || RESTARTED_FROM_CRASH) return false;
    try {
      return Boolean(store && store.get().ui && store.get().ui.autoRestartOnCrash === true);
    } catch (error) {
      return false;
    }
  },
  relaunch: () => {
    const args = process.argv.slice(1).filter((arg) => arg !== CRASH_RESTART_ARG);
    app.relaunch({ args: [...args, CRASH_RESTART_ARG] });
    isQuitting = true;
  },
  quit: () => app.quit()
});

app.on('will-quit', () => {
  if (!ISOLATED_TEST || crashReportWritten) return;
  if (process.env.VITADECK_KEEP_PROFILE === '1') return;
  // Nur das eigene, pro Prozess eindeutige Profil aufräumen.
  cleanupProfileDir(isolatedProfilePath);
});

function scrubSecretText(text) {
  return redactText(text, store && store.get());
}

function scrubLogFiles() {
  const files = [logFile(), `${logFile()}.1`, `${logFile()}.2`];
  for (const file of files) {
    try {
      if (!fs.existsSync(file)) continue;
      const before = fs.readFileSync(file, 'utf8');
      const after = scrubSecretText(before);
      if (after !== before) {
        fs.writeFileSync(file, after, 'utf8');
        addLog('warn', `Alte Zugangsdaten im Protokoll ${path.basename(file)} redigiert.`);
      }
    } catch (error) {
      // Die Bereinigung darf den Start nicht verhindern.
    }
  }
}

function notify(title, body, type = 'info') {
  const ui = (store && store.get().ui) || {};
  if (ui.notifications === false || ISOLATED_TEST) return;
  if (!Notification.isSupported()) return;
  const canRetry = type === 'error' && Boolean(bridge && bridge.lastActionButton);
  try {
    const notification = new Notification({
      title: String(title || 'Vita Deck').slice(0, 80),
      body: String(body || '').slice(0, 240),
      silent: type === 'info',
      // Electron unterstützt Aktions-Schaltflächen nur auf macOS; Windows
      // ignoriert sie. Der Klick auf die Benachrichtigung öffnet überall das Deck.
      ...(canRetry && process.platform === 'darwin' ? { actions: [{ type: 'button', text: 'Wiederholen' }] } : {})
    });
    notification.on('click', () => {
      showMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:navigate', 'deck');
    });
    if (canRetry) {
      notification.on('action', () => {
        showMainWindow();
        bridge.retryLastAction('Benachrichtigung (Wiederholen)')
          .then((result) => addLog(result && result.ok ? 'success' : 'warn', `Wiederholen: ${result && (result.message || result.error) || 'ohne Antwort'}`))
          .catch((error) => addLog('warn', `Wiederholen fehlgeschlagen: ${error.message}`));
      });
    }
    notification.show();
  } catch (error) {
    addLog('warn', `Benachrichtigung fehlgeschlagen: ${error.message}`);
  }
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// --- Windows-Integration: JumpList, Startargumente, Taskbar-Fortschritt ---

function quoteWindowsArg(value) {
  return `"${String(value || '').replace(/"/g, '\\"')}"`;
}

function jumpListArgs(flag) {
  const parts = [];
  if (!app.isPackaged) parts.push(quoteWindowsArg(app.getAppPath()));
  if (flag) parts.push(flag);
  return parts.join(' ');
}

function setupJumpList() {
  if (process.platform !== 'win32' || ISOLATED_TEST) return;
  try {
    const iconPath = path.join(rootDir, 'assets', 'icon.png');
    const task = (title, description, flag) => ({
      type: 'task',
      title,
      description,
      program: process.execPath,
      args: jumpListArgs(flag),
      ...(fs.existsSync(iconPath) ? { iconPath, iconIndex: 0 } : {})
    });
    const result = app.setJumpList([{
      type: 'tasks',
      items: [
        task('Deck öffnen', 'Vita Deck öffnen', '--open=deck'),
        task('Doctor', 'Diagnose im Vita Deck öffnen', '--open=doctor'),
        task('Poststelle sammeln', 'Poststelle über die Brücke sammeln', '--collect-postmaster')
      ]
    }]);
    if (result) addLog('warn', `JumpList konnte nicht gesetzt werden: ${result}`);
    else addLog('info', 'JumpList mit Deck, Doctor und Poststelle gesetzt.');
  } catch (error) {
    addLog('warn', `JumpList konnte nicht gesetzt werden: ${error.message}`);
  }
}

function launchIntent(argv) {
  const args = Array.isArray(argv) ? argv.map((entry) => String(entry)) : [];
  if (args.includes('--collect-postmaster')) return 'collect-postmaster';
  if (args.includes('--open=doctor') || args.includes('--doctor')) return 'doctor';
  if (args.includes('--open=deck') || args.includes('--deck')) return 'deck';
  return '';
}

function runLaunchIntent(intent) {
  if (!intent) return;
  if (intent === 'collect-postmaster') {
    if (!bridge) return;
    showMainWindow();
    addLog('info', 'Poststelle über Windows-Aufgabe gestartet.');
    bridge.runButton({
      id: 'jumplist_postmaster',
      label: 'Poststelle',
      op: 'collect-postmaster',
      target: '',
      confirm: false
    }, 'Windows-Aufgabe').then((result) => {
      addLog(result && result.ok ? 'success' : 'warn', `Windows-Aufgabe: ${result && (result.message || result.error) || 'ohne Antwort'}`);
    }).catch((error) => addLog('warn', `Windows-Aufgabe fehlgeschlagen: ${error.message}`));
    return;
  }
  showMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:navigate', intent === 'doctor' ? 'doctor' : 'deck');
  }
}

function updateTaskbarProgress(state) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    if (state && state.running === true) {
      const total = Number(state.total) || 0;
      const current = Number(state.current) || 0;
      const value = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
      mainWindow.setProgressBar(value, { mode: 'normal' });
    } else {
      mainWindow.setProgressBar(-1);
    }
  } catch (error) {
    // Der Taskbar-Fortschritt ist optional.
  }
}

let miniWindow = null;
function openMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.show();
    return miniWindow;
  }
  miniWindow = new BrowserWindow({
    width: 460,
    height: 300,
    minWidth: 360,
    minHeight: 240,
    alwaysOnTop: true,
    title: 'Vita Deck Mini',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  miniWindow.loadFile(path.join(__dirname, '..', 'renderer', 'mini.html'));
  miniWindow.on('closed', () => { miniWindow = null; });
  return miniWindow;
}

function createTray() {  if (tray || ISOLATED_TEST) return;
  const iconPath = [
    path.join(rootDir, 'assets', 'icon.png'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'assets', 'icon.png'),
    path.join(process.resourcesPath || '', 'assets', 'icon.png')
  ].find((candidate) => candidate && fs.existsSync(candidate));
  if (!iconPath) return;
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath));
    tray.setToolTip('Vita Deck');
    const refreshMenu = () => {
      if (!tray) return;
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Fenster öffnen', click: showMainWindow },
        { label: bridge && bridge.running ? 'Brücke stoppen' : 'Brücke starten', click: () => {
          if (bridge.running) bridge.stop(); else bridge.start();
          addLog('info', bridge.running ? 'Brücke über Tray gestartet.' : 'Brücke über Tray gestoppt.');
          refreshMenu();
        } },
        { label: 'Doctor öffnen', click: () => {
          showMainWindow();
          if (mainWindow) mainWindow.webContents.send('app:navigate', 'doctor');
        } },
        { label: 'Poststelle sammeln', click: () => {
          if (bridge) bridge.runButton({ id: 'tray_postmaster', label: 'Poststelle', op: 'collect-postmaster', target: '', confirm: false }, 'Tray').catch(() => {});
        } },
        { label: 'Seite weiter', click: () => { if (bridge) bridge.remoteControl(0x800); } },
        { label: 'Mini-Deck', click: () => openMiniWindow() },
        { type: 'separator' },
        { label: 'Beenden', click: () => { isQuitting = true; app.quit(); } }
      ]));
    };
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
    refreshMenu();
    trayRefresh = refreshMenu;
  } catch (error) {
    addLog('warn', `Tray konnte nicht erstellt werden: ${error.message}`);
  }
}

function directorySize(target) {
  try {
    const stat = fs.statSync(target);
    if (stat.isFile()) return stat.size;
    let total = 0;
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      const child = path.join(target, entry.name);
      if (entry.isDirectory()) total += directorySize(child);
      else {
        try { total += fs.statSync(child).size; } catch (error) { /* egal */ }
      }
    }
    return total;
  } catch (error) {
    return 0;
  }
}

function vpkPath() {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'assets', 'vita', 'VitaDeck.vpk'),
    path.join(process.resourcesPath || '', 'assets', 'vita', 'VitaDeck.vpk'),
    path.join(rootDir, 'dist', 'VitaDeck.vpk'),
    path.join(rootDir, 'assets', 'vita', 'VitaDeck.vpk')
  ];
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate;
    } catch (error) {
      // nächster Kandidat
    }
  }
  return path.join(rootDir, 'dist', 'VitaDeck.vpk');
}

function meta() {
  return {
    appName: APP_NAME,
    appVersion: APP_VERSION,
    protocol: PROTOCOL_VERSION,
    electron: process.versions.electron,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    dataDir: app.getPath('userData'),
    configPath: store ? store.file : '',
    e2e: E2E,
    smoke: SMOKE,
    vpkPath: vpkPath(),
    vpkExists: fs.existsSync(vpkPath()),
    logsPath: logFile(),
    portable: Boolean(PORTABLE_DIR),
    portableDir: PORTABLE_DIR,
    packaged: app.isPackaged
  };
}

function runPowerShell(script, timeout = 20000) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      timeout,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024
    }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: error ? String(error.message || error) : ''
      });
    });
  });
}

function quotePowerShell(value) {
  return `'${String(value || '').replace(/'/g, "''")}'`;
}

function buildState() {
  return {
    config: store.get(),
    bridge: bridge.status(),
    meta: meta(),
    logs: logs.slice(-150),
    presets: ['default', 'parity', 'blank'],
    audit: store ? store.auditStatus() : null,
    update: updateState,
    doctor: null
  };
}

function listBackupFiles(kind) {
  const dir = path.join(app.getPath('userData'), kind === 'config' ? 'config-backups' : 'deck-backups');
  let names = [];
  try { names = fs.readdirSync(dir).filter((name) => /\.json$/i.test(name)); } catch (error) { return []; }
  return names.map((name) => {
    const file = path.join(dir, name);
    let size = 0;
    let at = 0;
    try {
      const stat = fs.statSync(file);
      size = stat.size;
      at = stat.mtimeMs;
    } catch (error) { /* egal */ }
    return { name, size, at, encrypted: isEncryptedSnapshotFile(file) };
  }).sort((a, b) => b.at - a.at).slice(0, 60);
}

// Deck-Sicherungen nutzen dieselbe Verschlüsselung und Retention wie
// Konfigurations-Snapshots (ui.backupEncrypt, ui.backupCount/backupDays).
function deckBackupPayload(deck) {
  const ui = (store && store.get().ui) || {};
  return encodeDeckBackup(deck || {}, {
    key: store && store.backupKey,
    encrypt: ui.backupEncrypt !== false
  });
}

function pruneDeckBackups(dir) {
  const ui = (store && store.get().ui) || {};
  return pruneBackups(dir, { maxCount: ui.backupCount, maxDays: ui.backupDays });
}

function writeDeckBackup(deck) {
  const dir = path.join(app.getPath('userData'), 'deck-backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = backupFileName(new Date());
  const file = path.join(dir, name);
  const payload = deckBackupPayload(deck);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  pruneDeckBackups(dir);
  return { file, name, encrypted: isKeyEncryptedConfig(payload) };
}

let lastMergePreview = null;

function backupFile(kind, name) {
  const dir = path.join(app.getPath('userData'), kind === 'config' ? 'config-backups' : 'deck-backups');
  if (kind === 'deck') {
    const file = resolveBackupFile(dir, name);
    return file && fs.existsSync(file) ? file : '';
  }
  const base = path.basename(String(name || ''));
  if (!/\.json$/i.test(base)) return '';
  const file = path.join(dir, base);
  return fs.existsSync(file) ? file : '';
}

function backupListPayload() {
  return { ok: true, deck: listBackupFiles('deck'), config: listBackupFiles('config') };
}

function decodeDeckBackup(file) {
  const decoded = readDeckBackupFile(file, { key: store && store.backupKey });
  if (!decoded.ok) throw new Error(decoded.error);
  return { data: decoded.data, encrypted: decoded.encrypted };
}

function readBackupPayload(kind, name) {
  const file = backupFile(kind, name);
  if (!file) return { ok: false, error: 'Sicherung nicht gefunden.' };
  if (kind === 'config') {
    try {
      const preview = store.previewSnapshot(file);
      return { ok: true, encrypted: preview.encrypted, data: preview.data, summary: preview.summary };
    } catch (error) {
      return { ok: false, encrypted: isEncryptedSnapshotFile(file), error: error.message };
    }
  }
  try {
    const decoded = decodeDeckBackup(file);
    return { ok: true, encrypted: decoded.encrypted, data: decoded.data };
  } catch (error) {
    return { ok: false, encrypted: isEncryptedSnapshotFile(file), error: error.message };
  }
}

function restoreConfigSnapshot(name) {
  const file = backupFile('config', name);
  if (!file) return { ok: false, error: 'Konfigurations-Snapshot nicht gefunden.' };
  try {
    const previous = store.get();
    const result = store.restoreSnapshot(file);
    const next = store.get();
    restartBridgeIfNeeded(previous, next);
    addLog('success', `Konfigurations-Snapshot geladen: ${path.basename(file)}.`);
    return { ok: true, encrypted: result.encrypted === true, config: next, bridge: bridge.status() };
  } catch (error) {
    return { ok: false, error: `Snapshot ist ungültig: ${error.message}` };
  }
}

function nextScheduleAt(schedule, from = Date.now()) {
  const date = new Date(from);
  const [hour, minute] = String(schedule.time || '18:00').split(':').map((value) => Number(value) || 0);
  if (schedule.kind === 'reset') {
    const known = bridge && bridge.d2 && bridge.d2.data && bridge.d2.data.cards
      ? Number(bridge.d2.data.cards.weeklyResetAt) || 0
      : 0;
    if (known > from) return known + 60000;
    const next = new Date(from);
    next.setUTCHours(17, 0, 0, 0);
    const day = next.getUTCDay();
    const days = (2 - day + 7) % 7 || 7;
    next.setUTCDate(next.getUTCDate() + days);
    return next.getTime() + 60000;
  }
  const candidate = new Date(from);
  candidate.setHours(hour, minute, 0, 0);
  if (schedule.kind === 'weekly') {
    const weekday = Number(schedule.weekday);
    let diff = (weekday - candidate.getDay() + 7) % 7;
    if (diff === 0 && candidate.getTime() <= from) diff = 7;
    candidate.setDate(candidate.getDate() + diff);
    return candidate.getTime();
  }
  if (candidate.getTime() <= from) candidate.setDate(candidate.getDate() + 1);
  return candidate.getTime();
}

const scheduleRuntime = new Map();
let scheduleRunning = false;

async function runDueSchedules() {
  if (scheduleRunning || !store || !bridge || !bridge.running) return;
  scheduleRunning = true;
  try {
    const config = store.get();
    const schedules = Array.isArray(config.schedules) ? config.schedules : [];
    const now = Date.now();
    for (const schedule of schedules) {
      if (!schedule.enabled) {
        scheduleRuntime.delete(schedule.id);
        continue;
      }
      let due = scheduleRuntime.get(schedule.id);
      if (!due || due < now - 24 * 60 * 60 * 1000) {
        due = nextScheduleAt(schedule, Math.max(now, schedule.lastRun || now));
        scheduleRuntime.set(schedule.id, due);
      }
      if (now < due) continue;
      scheduleRuntime.set(schedule.id, nextScheduleAt(schedule, now + 60000));
      if (config.server.readOnly || bridge.readOnly) {
        addLog('warn', `Zeitplan „${schedule.name}“ übersprungen: Nur-Lesen-Modus.`);
        continue;
      }
      const cards = (bridge.d2 && bridge.d2.data && bridge.d2.data.cards) || {};
      const condition = schedule.condition || (schedule.requireOnline ? 'online' : 'always');
      let skipReason = '';
      if (!(bridge.d2 && bridge.d2.online) && (condition === 'online' || schedule.requireOnline)) {
        skipReason = 'Destiny 2 Tool offline';
      } else if (condition === 'postmaster' && Number(cards.postmaster) < 18) {
        skipReason = `Postfach erst bei 18 (aktuell ${Number(cards.postmaster) || 0})`;
      } else if (condition === 'xur' && cards.xurActive !== true) {
        skipReason = 'Xûr ist nicht vor Ort';
      } else if (condition === 'checklist' && Number(cards.checklistOpen) <= 0) {
        skipReason = 'Keine offenen Checklisten-Punkte';
      }
      if (skipReason) {
        addLog('warn', `Zeitplan „${schedule.name}“ übersprungen: ${skipReason}.`);
        continue;
      }
      const result = await bridge.runButton({
        id: `schedule_${schedule.id}`,
        label: schedule.name,
        op: schedule.action,
        target: '',
        method: 'GET'
      }, 'Zeitplan');
      store.markScheduleRun(schedule.id, Date.now(), result);
      addLog(result.ok ? 'success' : 'error', `Zeitplan „${schedule.name}“: ${result.message || result.error || 'ausgeführt'}`);
      if (!result.ok) notify('Zeitplan fehlgeschlagen', `${schedule.name}: ${result.error || result.message}`, 'error');
    }
  } finally {
    scheduleRunning = false;
  }
}

function startScheduler() {
  setTimeout(() => runDueSchedules().catch(() => {}), 15000);
  setInterval(() => runDueSchedules().catch(() => {}), 30000);
}

function restartBridgeIfNeeded(previous, next) {
  const serverChanged =
    previous.server.port !== next.server.port ||
    previous.server.bindAddress !== next.server.bindAddress ||
    previous.server.discovery !== next.server.discovery ||
    previous.server.autoStart !== next.server.autoStart;
  const d2Changed =
    previous.d2.baseUrl !== next.d2.baseUrl ||
    previous.d2.token !== next.d2.token;
  if (serverChanged) {
    bridge.start();
  }
  if (d2Changed) {
    bridge.cache.at = 0;
    bridge.d2 = { online: false, error: '', checkedAt: 0, data: null };
    if (typeof bridge.startD2Events === 'function') bridge.startD2Events();
    addLog('info', 'Destiny-2-Verbindung geändert.');
  }
  const obsChanged = JSON.stringify(previous.obs || null) !== JSON.stringify(next.obs || null);
  if (obsChanged && obs) {
    obs.setConfig(next.obs);
    addLog('info', next.obs && next.obs.enabled ? 'OBS-Integration aktualisiert.' : 'OBS-Integration deaktiviert.');
  }
}

function autostartOptions(enabled) {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  return {
    openAtLogin: enabled === true,
    path: portable || process.execPath,
    args: app.isPackaged ? [] : [app.getAppPath()]
  };
}

function broadcastUpdate(status) {
  updateState = { ...status, at: Date.now() };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:status', updateState);
}

function updateFeedUrl(config) {
  const ui = (config && config.ui) || {};
  let base = String(ui.updateFeed || '').replace(/\/+$/, '');
  if (!base) return '';
  if (/\/(stable|beta)$/i.test(base)) return `${base}/`;
  const channel = ui.updateChannel === 'beta' ? 'beta' : 'stable';
  return `${base}/${channel}/`;
}

async function verifyUpdateFeed(config) {
  const ui = (config && config.ui) || {};
  if (ui.requireUpdateSignature === false) return { ok: true, skipped: true };
  const feed = updateFeedUrl(config);
  if (!feed) return { ok: false, error: 'Keine Update-URL eingestellt.' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const yml = await fetch(`${feed}latest.yml`, { signal: controller.signal, cache: 'no-store' });
    if (!yml.ok) throw new Error(`latest.yml nicht erreichbar (HTTP ${yml.status}).`);
    const text = await yml.text();
    const sig = await fetch(`${feed}latest.yml.sig`, { signal: controller.signal, cache: 'no-store' });
    if (!sig.ok) throw new Error('Signatur latest.yml.sig fehlt.');
    const signature = (await sig.text()).trim();
    if (!verifyUpdateSignature(text, signature)) throw new Error('Update-Signatur ist ungültig.');
    return { ok: true, text, signature };
  } catch (error) {
    return { ok: false, error: error && error.name === 'AbortError' ? 'Zeitüberschreitung bei der Update-Prüfung.' : error.message };
  } finally {
    clearTimeout(timer);
  }
}

function notifyUpdate(info) {
  if (!Notification.isSupported()) return;
  try {
    const notification = new Notification({
      title: 'Vita Deck Update',
      body: `Version ${info && info.version ? info.version : 'neu'} ist verfügbar.`
    });
    notification.on('click', () => showMainWindow());
    notification.show();
  } catch (error) { /* Benachrichtigung ist optional. */ }
}

function setupAutoUpdater() {
  if (!autoUpdater || SMOKE || !app.isPackaged) return;
  const ui = store.get().ui || {};
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => broadcastUpdate({ state: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    broadcastUpdate({
      state: 'available',
      version: info && info.version,
      notes: info && info.releaseNotes
    });
    notifyUpdate(info);
  });
  autoUpdater.on('update-not-available', () => broadcastUpdate({ state: 'current' }));
  autoUpdater.on('download-progress', (progress) => broadcastUpdate({
    state: 'downloading',
    percent: Math.round(Number(progress && progress.percent) || 0),
    transferred: Number(progress && progress.transferred) || 0,
    total: Number(progress && progress.total) || 0,
    bytesPerSecond: Number(progress && progress.bytesPerSecond) || 0
  }));
  autoUpdater.on('update-downloaded', (info) => broadcastUpdate({
    state: 'ready',
    version: info && info.version
  }));
  autoUpdater.on('error', (error) => {
    broadcastUpdate({ state: 'error', error: error && error.message ? error.message : String(error) });
    addLog('warn', `Auto-Update: ${error && error.message ? error.message : error}`);
  });
  if (ui.autoUpdate === true && ui.updateFeed) {
    try {
      autoUpdater.setFeedURL({ provider: 'generic', url: updateFeedUrl(store.get()) });
      setTimeout(async () => {
        const verified = await verifyUpdateFeed(store.get());
        if (!verified.ok) {
          broadcastUpdate({ state: 'error', error: verified.error });
          addLog('warn', `Auto-Update blockiert: ${verified.error}`);
          return;
        }
        autoUpdater.checkForUpdates().catch(() => {});
      }, 6000);
    } catch (error) {
      addLog('warn', `Auto-Update-Feed ungültig: ${error.message}`);
    }
  }
}

async function checkForUpdates(manual) {
  if (!autoUpdater) return { ok: false, error: 'electron-updater ist nicht verfügbar.' };
  if (!app.isPackaged) return { ok: false, error: 'Updateprüfung ist nur in der installierten App verfügbar.' };
  const ui = store.get().ui || {};
  if (!ui.updateFeed) return { ok: false, error: 'Keine Update-URL eingestellt.' };
  try {
    const verified = await verifyUpdateFeed(store.get());
    if (!verified.ok) {
      broadcastUpdate({ state: 'error', error: verified.error });
      addLog('warn', `Updateprüfung blockiert: ${verified.error}`);
      return { ok: false, error: verified.error };
    }
    autoUpdater.setFeedURL({ provider: 'generic', url: updateFeedUrl(store.get()) });
    const result = await autoUpdater.checkForUpdates();
    if (manual) addLog('info', `Updateprüfung gestartet (${updateFeedUrl(store.get())}).`);
    return { ok: true, update: result && result.updateInfo ? result.updateInfo : null };
  } catch (error) {
    addLog('warn', `Updateprüfung fehlgeschlagen: ${error.message}`);
    return { ok: false, error: error.message };
  }
}

// ---------------------------------------------------------------------------
// Portable-Selbstersetzung: Download mit Feed-/Signaturprüfung, Rollback-Kopie
// und ein Helfer-CMD, das erst nach dem Prozessende ersetzt. Alle Pfade werden
// geprüft (nur Portable-Modus, nur eigener Ordner).
// ---------------------------------------------------------------------------

let portableUpdate = { file: '', url: '', name: '', sha512: '', at: 0, rollback: '' };

function portableUpdateGuard() {
  const dir = PORTABLE_DIR;
  const exe = process.execPath;
  const packaged = app.isPackaged === true;
  const portable = packaged && Boolean(dir) && /\.exe$/i.test(exe);
  return {
    portable,
    packaged,
    dir,
    exe,
    exeInside: portable && isPathInside(exe, dir),
    updatesDir: path.join(app.getPath('userData'), 'updates')
  };
}

// Batch-Dateien: keine Zeichen, die cmd.exe interpolieren würde, und nur
// ASCII-Pfade, damit die Codepage den Pfad nicht verändert.
function batchSafe(value) {
  const text = String(value || '');
  return Boolean(text) && !/["%^&|<>!\r\n]/.test(text) && /^[\x20-\x7e]+$/.test(text);
}

async function updateFeedDocument(config) {
  const verified = await verifyUpdateFeed(config);
  if (!verified.ok) return verified;
  if (verified.text) return verified;
  const feed = updateFeedUrl(config);
  if (!feed) return { ok: false, error: 'Keine Update-URL eingestellt.' };
  try {
    const response = await fetch(`${feed}latest.yml`, { cache: 'no-store' });
    if (!response.ok) return { ok: false, error: `latest.yml nicht erreichbar (HTTP ${response.status}).` };
    return { ok: true, text: await response.text(), skipped: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function downloadUpdatePackage() {
  const guard = portableUpdateGuard();
  if (guard.portable && !guard.exeInside) {
    return { ok: false, portable: true, error: 'Die laufende EXE liegt nicht im Portable-Ordner. Download abgelehnt.' };
  }
  const config = store.get();
  const document = await updateFeedDocument(config);
  if (!document.ok) return { ok: false, portable: guard.portable, error: document.error };
  const pathMatch = String(document.text || '').match(/^path:\s*(.+)$/m);
  if (!pathMatch) return { ok: false, portable: guard.portable, error: 'Kein Paket im Feed benannt.' };
  const shaMatch = String(document.text || '').match(/^sha512:\s*([A-Za-z0-9+/=]+)\s*$/m);
  const expectedSha = shaMatch ? shaMatch[1] : '';
  const signatureRequired = config.ui.requireUpdateSignature !== false;
  const signatureVerified = document.skipped !== true;
  if (!expectedSha) {
    return {
      ok: false,
      portable: guard.portable,
      error: 'Der Feed enthält keine SHA-512-Prüfsumme. Download abgelehnt (Hash-Pflicht).'
    };
  }
  let url = null;
  try {
    url = new URL(pathMatch[1].trim(), updateFeedUrl(config));
  } catch (error) {
    return { ok: false, portable: guard.portable, error: 'Paketpfad im Feed ist ungültig.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, portable: guard.portable, error: 'Nur HTTP(S)-Downloads sind erlaubt.' };
  }
  let name = '';
  try { name = path.basename(decodeURIComponent(url.pathname)); } catch (error) { name = ''; }
  if (!/\.exe$/i.test(name) || !batchSafe(name)) {
    return { ok: false, portable: guard.portable, error: 'Der Feed verweist auf kein gültiges Setup (.exe).' };
  }
  const targetDir = guard.portable ? guard.updatesDir : app.getPath('downloads');
  try {
    fs.mkdirSync(targetDir, { recursive: true });
  } catch (error) {
    return { ok: false, portable: guard.portable, error: error.message };
  }
  const file = path.join(targetDir, name);
  if (!isPathInside(file, guard.portable ? app.getPath('userData') : targetDir)) {
    return { ok: false, portable: guard.portable, error: 'Zielpfad liegt außerhalb des erlaubten Ordners.' };
  }
  let buffer = null;
  try {
    const response = await fetch(url);
    if (!response.ok) return { ok: false, portable: guard.portable, error: `Download HTTP ${response.status}` };
    buffer = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    return { ok: false, portable: guard.portable, error: `Download fehlgeschlagen: ${error.message}` };
  }
  if (!buffer || buffer.length < 1024) {
    return { ok: false, portable: guard.portable, error: 'Das geladene Paket ist unplausibel klein.' };
  }
  const shaOk = expectedSha ? verifySha512(buffer, expectedSha) : null;
  if (shaOk === false) {
    return { ok: false, portable: guard.portable, error: 'SHA-512 des Downloads stimmt nicht mit dem signierten Feed überein.' };
  }
  try {
    fs.writeFileSync(file, buffer);
  } catch (error) {
    return { ok: false, portable: guard.portable, error: error.message };
  }
  let rollback = '';
  if (guard.portable && guard.exeInside) {
    try {
      rollback = `${guard.exe}.old`;
      if (!fs.existsSync(rollback)) fs.copyFileSync(guard.exe, rollback);
    } catch (error) {
      rollback = '';
      addLog('warn', `Rollback-Kopie konnte nicht angelegt werden: ${error.message}`);
    }
  }
  portableUpdate = {
    file,
    url: url.toString(),
    name,
    sha512: expectedSha,
    at: Date.now(),
    rollback,
    signatureRequired,
    signatureVerified
  };
  addLog('info', `Update geladen: ${name}${shaOk ? ' (SHA-512 geprüft)' : ''}${signatureRequired ? ' · Feed signiert' : ' · Signaturprüfung deaktiviert'}${rollback ? ' · Rollback-Kopie bereit' : ''}.`);
  if (!guard.portable) shell.showItemInFolder(file);
  return {
    ok: true,
    portable: guard.portable,
    packaged: guard.packaged,
    path: file,
    name,
    size: buffer.length,
    sha512: expectedSha,
    sha512Ok: shaOk,
    signatureRequired,
    signatureVerified,
    feedSigned: signatureVerified,
    rollback,
    warning: guard.portable ? '' : 'Kein Portable-Modus: nur Download, keine Selbstersetzung.'
  };
}

function portableHelperScript(kind, guard, source, log) {
  const pid = process.pid;
  const lines = [
    '@echo off',
    'setlocal enableextensions',
    `set "TARGET=${guard.exe}"`,
    `set "SOURCE=${source}"`,
    `set "BACKUP=${guard.exe}.old"`,
    `set "LOG=${log}"`,
    `echo [%date% %time%] ${kind} gestartet >> "%LOG%"`,
    'set /a WAIT=0',
    ':wait',
    `tasklist /FI "PID eq ${pid}" /NH 2>NUL | find "${pid}" >NUL`,
    'if errorlevel 1 goto apply',
    'set /a WAIT+=1',
    'if %WAIT% GEQ 90 goto apply',
    'timeout /t 1 /nobreak >NUL',
    'goto wait',
    ':apply',
    'set /a TRIES=0',
    ':retry',
    'copy /Y "%SOURCE%" "%TARGET%" >>"%LOG%" 2>&1',
    'if not errorlevel 1 goto verify',
    'set /a TRIES+=1',
    'if %TRIES% GEQ 12 goto rollback',
    'timeout /t 1 /nobreak >NUL',
    'goto retry',
    ':verify',
    'for %%A in ("%SOURCE%") do set "EXPECT=%%~zA"',
    'for %%A in ("%TARGET%") do set "GOT=%%~zA"',
    'if not "%EXPECT%"=="%GOT%" goto rollback',
    'echo [%date% %time%] Uebernommen >> "%LOG%"',
    'start "" "%TARGET%"',
    'exit /b 0',
    ':rollback',
    'echo [%date% %time%] Rollback >> "%LOG%"',
    'if exist "%BACKUP%" copy /Y "%BACKUP%" "%TARGET%" >>"%LOG%" 2>&1',
    'if exist "%TARGET%" start "" "%TARGET%"',
    'exit /b 1',
    ''
  ];
  return lines.join('\r\n');
}

function startPortableHelper(kind, guard, source) {
  try {
    fs.mkdirSync(guard.updatesDir, { recursive: true });
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const log = path.join(guard.updatesDir, `${kind}.log`);
  if (![guard.exe, source, log].every(batchSafe)) {
    return { ok: false, error: 'Pfade enthalten unerlaubte Zeichen; Helfer abgelehnt.' };
  }
  const script = path.join(guard.updatesDir, `${kind}.cmd`);
  try {
    fs.writeFileSync(script, portableHelperScript(kind, guard, source, log), 'utf8');
    const child = spawn('cmd.exe', ['/d', '/s', '/c', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    return { ok: true, script, log };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function installPortableUpdate() {
  const guard = portableUpdateGuard();
  if (!guard.portable) {
    return { ok: false, portable: false, error: 'Selbstersetzung ist nur im Portable-Modus möglich.' };
  }
  if (!guard.exeInside) {
    return { ok: false, portable: true, error: 'Die laufende EXE liegt nicht im Portable-Ordner.' };
  }
  const state = portableUpdate;
  if (!state.file || !fs.existsSync(state.file)) {
    return { ok: false, portable: true, error: 'Kein heruntergeladenes Update. Zuerst Download starten.' };
  }
  if (path.resolve(state.file).toLowerCase() === path.resolve(guard.exe).toLowerCase()) {
    return { ok: false, portable: true, error: 'Update und laufende EXE sind identisch.' };
  }
  if (!isPathInside(state.file, app.getPath('userData'))) {
    return { ok: false, portable: true, error: 'Update liegt außerhalb des Update-Ordners.' };
  }
  const rollback = `${guard.exe}.old`;
  if (!fs.existsSync(rollback)) {
    return { ok: false, portable: true, error: 'Rollback-Kopie fehlt. Sicherheitshalber keine Selbstersetzung.' };
  }
  if (!state.sha512) {
    return { ok: false, portable: true, hashOk: false, error: 'Keine SHA-512-Prüfsumme gespeichert. Installation abgelehnt.' };
  }
  const integrity = verifyUpdateFile(state.file, state.sha512);
  if (!integrity.ok) {
    addLog('warn', `Portable-Installation abgelehnt: ${integrity.error}`);
    return { ok: false, portable: true, hashOk: false, error: integrity.error };
  }
  const helper = startPortableHelper('apply-update', guard, state.file);
  if (!helper.ok) return { ok: false, portable: true, error: helper.error };
  addLog('warn', `Portable-Update wird nach dem Beenden eingespielt: ${state.name}.`);
  setTimeout(() => {
    isQuitting = true;
    app.quit();
  }, 600);
  return {
    ok: true,
    portable: true,
    restarting: true,
    target: guard.exe,
    update: state.file,
    rollback,
    script: helper.script
  };
}

function rollbackPortableUpdate() {
  const guard = portableUpdateGuard();
  if (!guard.portable) {
    return { ok: false, portable: false, error: 'Rollback ist nur im Portable-Modus möglich.' };
  }
  if (!guard.exeInside) {
    return { ok: false, portable: true, error: 'Die laufende EXE liegt nicht im Portable-Ordner.' };
  }
  const rollback = `${guard.exe}.old`;
  if (!fs.existsSync(rollback)) {
    return { ok: false, portable: true, error: 'Keine Rollback-Kopie (.old) vorhanden.' };
  }
  if (!isPathInside(rollback, guard.dir)) {
    return { ok: false, portable: true, error: 'Rollback-Pfad liegt außerhalb des Portable-Ordners.' };
  }
  const helper = startPortableHelper('rollback', guard, rollback);
  if (!helper.ok) return { ok: false, portable: true, error: helper.error };
  addLog('warn', 'Rollback der Portable-EXE wird nach dem Beenden eingespielt.');
  setTimeout(() => {
    isQuitting = true;
    app.quit();
  }, 600);
  return { ok: true, portable: true, restarting: true, target: guard.exe, rollback, script: helper.script };
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#07080b',
    show: false,
    autoHideMenuBar: true,
    title: APP_NAME,
    icon: fs.existsSync(path.join(rootDir, 'assets', 'icon.png'))
      ? path.join(rootDir, 'assets', 'icon.png')
      : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  mainWindow = window;
  Menu.setApplicationMenu(null);

  window.once('ready-to-show', () => {
    const minimize = store.get().ui.startMinimized === true && !SMOKE;
    if (!minimize) window.show();
    if (process.argv.includes('--dev')) window.webContents.openDevTools({ mode: 'detach' });
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    const target = String(url || '');
    if (!target.startsWith('file://')) event.preventDefault();
  });

  window.on('close', (event) => {
    const closeToTray = store.get().ui.closeToTray !== false;
    if (!isQuitting && closeToTray && tray) {
      event.preventDefault();
      window.hide();
    }
  });

  window.on('closed', () => {
    mainWindow = null;
  });

  const smoke = process.argv.includes('--smoke');
  if (smoke) {
    window.webContents.once('did-finish-load', () => {
      setTimeout(() => runSmoke(window).catch((error) => {
        console.error('Smoke-Test fehlgeschlagen:', error);
        app.exit(1);
      }), 1200);
    });
  }

  await window.loadFile(path.join(rootDir, 'renderer', 'index.html'));
}

async function runSmoke(window) {
  const outDir = path.join(rootDir, 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const view of ['dashboard', 'deck', 'connection', 'doctor', 'help']) {
    await window.webContents.executeJavaScript(`location.hash = '#${view}'`);
    if (view === 'doctor') {
      await window.webContents.executeJavaScript(`document.querySelector('#btn-doctor-run')?.click()`);
      await wait(3200);
    } else {
      await wait(650);
    }
    const image = await window.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${view}.png`), image.toPNG());
    addLog('info', `Screenshot erstellt: ${view}.png`);
  }
  if (process.argv.includes('--smoke-ui')) {
    const result = await window.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const result = {};
      location.hash = '#connection';
      await wait(400);
      document.querySelector('#btn-test-d2').click();
      await wait(2200);
      result.d2 = document.querySelector('#d2-result').textContent.trim().slice(0, 160);
      location.hash = '#deck';
      await wait(450);
      const tabs = [...document.querySelectorAll('.page-tab')];
      if (tabs[1]) tabs[1].click();
      await wait(350);
      result.page = document.querySelector('#vita-page-name').textContent;
      const tiles = [...document.querySelectorAll('#editor-grid .vita-tile')];
      if (tiles[0]) {
        tiles[0].click();
        await wait(150);
        tiles[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(450);
      }
      result.modal = !document.querySelector('#modal-backdrop').hidden;
      if (result.modal) document.querySelector('#modal-confirm').click();
      await wait(2600);
      result.toasts = [...document.querySelectorAll('.toast')].map((node) => node.textContent.trim());
      location.hash = '#logs';
      await wait(350);
      result.logRows = document.querySelectorAll('.log-row').length;
      location.hash = '#deck';
      await wait(350);
      result.profileBefore = document.querySelectorAll('#profile-select option').length;
      document.querySelector('#btn-profile-add').click();
      await wait(450);
      result.profileAfter = document.querySelectorAll('#profile-select option').length;
      document.querySelector('#btn-undo').click();
      await wait(450);
      result.profileUndo = document.querySelectorAll('#profile-select option').length;
      const theme = document.querySelector('#theme-preset');
      theme.value = 'void';
      theme.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(250);
      result.themeAccent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      document.querySelector('#btn-copy-tile').click();
      document.querySelector('#btn-paste-tile').click();
      await wait(350);
      result.copyToasts = [...document.querySelectorAll('.toast')].map((node) => node.textContent.trim()).slice(-2);
      const language = document.querySelector('#ui-language');
      language.value = 'en';
      language.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(250);
      result.navEnglish = document.querySelector('.nav-item span').textContent.trim();
      result.titleEnglish = document.querySelector('#view-title').textContent.trim();
      const large = document.querySelector('#ui-large-text');
      large.checked = true;
      large.dispatchEvent(new Event('change', { bubbles: true }));
      const contrast = document.querySelector('#ui-high-contrast');
      contrast.checked = true;
      contrast.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(150);
      result.uiLarge = document.body.classList.contains('large-text');
      result.uiContrast = document.body.classList.contains('high-contrast');
      language.value = 'de';
      language.dispatchEvent(new Event('change', { bubbles: true }));
      large.checked = false;
      large.dispatchEvent(new Event('change', { bubbles: true }));
      contrast.checked = false;
      contrast.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(200);
      result.navGerman = document.querySelector('.nav-item span').textContent.trim();
      const fontScale = document.querySelector('#ui-font-scale');
      fontScale.value = '115';
      fontScale.dispatchEvent(new Event('change', { bubbles: true }));
      const motion = document.querySelector('#ui-reduced-motion');
      motion.checked = true;
      motion.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(150);
      result.fontScale = document.body.style.zoom;
      result.reducedMotion = document.body.classList.contains('reduced-motion');
      fontScale.value = '100';
      fontScale.dispatchEvent(new Event('change', { bubbles: true }));
      motion.checked = false;
      motion.dispatchEvent(new Event('change', { bubbles: true }));
      location.hash = '#deck';
      await wait(350);
      const deckTiles = [...document.querySelectorAll('#editor-grid .vita-tile')];
      result.previewTiles = document.querySelectorAll('#vita-preview .vp-tile').length;
      if (deckTiles[0]) {
        deckTiles[0].click();
        await wait(200);
      }
      const opSelect = document.querySelector('#inspector-op');
      result.opOptions = opSelect ? opSelect.options.length : 0;
      result.opHasWorkflow = opSelect ? [...opSelect.options].some((option) => option.value === 'workflow') : false;
      if (opSelect) {
        opSelect.value = 'workflow';
        opSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await wait(250);
        result.workflowBody = Boolean(document.querySelector('#inspector .workflow-steps') || document.querySelector('#inspector textarea'));
        const addStep = [...document.querySelectorAll('#inspector button')].find((node) => node.textContent.includes('Schritt hinzufügen'));
        if (addStep) {
          addStep.click();
          await wait(300);
        }
        result.workflowSteps = document.querySelectorAll('#inspector .workflow-step').length;
        result.workflowParams = document.querySelectorAll('#inspector .workflow-param-row').length;
        const addParam = [...document.querySelectorAll('#inspector button')].find((node) => node.textContent.trim() === '+ Parameter');
        if (!result.workflowParams && addParam) {
          addParam.click();
          await wait(250);
          result.workflowParams = document.querySelectorAll('#inspector .workflow-param-row').length;
        }
        result.wideField = Boolean(document.querySelector('#inspector-span') && document.querySelector('#inspector-rows'));
      }
      document.querySelector('#btn-history-toggle').click();
      await wait(200);
      result.historyRows = document.querySelectorAll('#history-list .history-row').length;
      document.querySelector('#btn-history-close').click();
      location.hash = '#doctor';
      await wait(450);
      document.querySelector('#btn-doctor-run').click();
      await wait(3200);
      result.doctorChecks = document.querySelectorAll('#doctor-list .doctor-check').length;
      result.doctorSummary = document.querySelector('#doctor-summary').textContent.trim().slice(0, 80);
      result.backupDeck = Boolean(document.querySelector('#backup-deck-list'));
      location.hash = '#connection';
      await wait(500);
      const scheduleName = document.querySelector('#schedule-name');
      scheduleName.value = 'Smoke Digest';
      document.querySelector('#btn-schedule-add').click();
      await wait(300);
      result.scheduleRows = document.querySelectorAll('#schedule-list .schedule-row').length;
      result.auditList = Boolean(document.querySelector('#pair-audit'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      await wait(200);
      result.paletteVisible = !document.querySelector('#palette-backdrop').hidden;
      result.paletteItems = document.querySelectorAll('#palette-list .palette-item').length;
      document.querySelector('#palette-backdrop').click();
      location.hash = '#connection';
      await wait(400);
      result.bindOptions = document.querySelectorAll('#bridge-bind option').length;
      result.apiExplorer = Boolean(document.querySelector('#api-explorer-card'));
      result.toolData = Boolean(document.querySelector('#tool-data-card'));
      result.characterOptions = document.querySelectorAll('#character-select option').length;
      result.onboarding = Boolean(document.querySelector('#onboarding-card'));
      result.updateSignature = Boolean(document.querySelector('#require-update-signature'));
      result.lowPower = Boolean(document.querySelector('#deck-low-power'));
      result.vitaVersion = document.querySelector('#vita-version').textContent.trim();
      result.pairedText = document.querySelector('#paired-list').textContent.trim().slice(0, 80);
      result.notificationRules = document.querySelectorAll('#notification-list .notification-row').length;
      result.vitaShotButton = Boolean(document.querySelector('#btn-vita-shot'));
      location.hash = '#help';
      await wait(350);
      result.aboutVersion = document.querySelector('#about-version').textContent.trim();
      result.aboutLogo = Boolean(document.querySelector('.about-card img'));
      result.aboutFingerprint = document.querySelector('#about-fingerprint').textContent.trim();
      location.hash = '#deck';
      await wait(350);
      result.themePresets = document.querySelectorAll('#theme-preset option').length;
      result.iconUpload = Boolean(document.querySelector('#icon-upload'));
      result.queueChip = document.querySelector('#editor-foot').textContent.includes('Warteschlange');
      return result;
    })()`);
    console.log('SMOKE_UI', JSON.stringify(result));
    const failures = [];
    if (result.profileUndo !== 1) failures.push(`profileUndo=${result.profileUndo}`);
    if (result.navEnglish !== 'Overview') failures.push(`navEnglish=${result.navEnglish}`);
    if (result.titleEnglish !== 'Deck editor') failures.push(`titleEnglish=${result.titleEnglish}`);
    if (result.uiLarge !== true) failures.push('uiLarge');
    if (result.uiContrast !== true) failures.push('uiContrast');
    if (result.fontScale !== '1.15') failures.push(`fontScale=${result.fontScale}`);
    if (result.reducedMotion !== true) failures.push('reducedMotion');
    if (result.doctorChecks < 5) failures.push(`doctorChecks=${result.doctorChecks}`);
    if (result.historyRows < 1) failures.push(`historyRows=${result.historyRows}`);
    if (result.scheduleRows < 1) failures.push(`scheduleRows=${result.scheduleRows}`);
    if (result.paletteVisible !== true) failures.push('paletteVisible');
    if (result.opHasWorkflow !== true) failures.push('opHasWorkflow');
    if (result.workflowBody !== true) failures.push('workflowBody');
    if (result.workflowSteps < 1) failures.push(`workflowSteps=${result.workflowSteps}`);
    if (result.workflowParams < 1) failures.push(`workflowParams=${result.workflowParams}`);
    if (result.previewTiles < 8) failures.push(`previewTiles=${result.previewTiles}`);
    if (result.notificationRules < 1) failures.push(`notificationRules=${result.notificationRules}`);
    if (result.characterOptions !== 4) failures.push(`characterOptions=${result.characterOptions}`);
    if (result.wideField !== true) failures.push('wideField');
    if (result.apiExplorer !== true) failures.push('apiExplorer');
    if (result.toolData !== true) failures.push('toolData');
    if (result.onboarding !== true) failures.push('onboarding');
    if (result.updateSignature !== true) failures.push('updateSignature');
    if (result.lowPower !== true) failures.push('lowPower');
    if (!result.vitaShotButton) failures.push('vitaShotButton');
    if (result.aboutLogo !== true) failures.push('aboutLogo');
    if (result.themePresets < 9) failures.push(`themePresets=${result.themePresets}`);
    if (result.iconUpload !== true) failures.push('iconUpload');
    if (result.queueChip !== true) failures.push('queueChip');
    if (failures.length) {
      console.error(`SMOKE_UI_FAIL ${failures.join(', ')}`);
      app.exit(1);
    }
    console.log('SMOKE_UI_OK');
  }
  app.quit();
}

function auditCsv(snapshot) {
  const rows = [];
  const push = (row) => rows.push(row.map(csvCell).join(','));
  push(['section', 'at', 'id', 'label', 'op', 'ok', 'error', 'ip', 'name', 'result', 'device', 'detail']);
  for (const entry of snapshot.actions || []) {
    push(['action', entry.at || '', entry.id || '', entry.label || '', entry.op || '', entry.ok === false ? 'false' : 'true', entry.error || '', '', '', '', '', '']);
  }
  for (const entry of snapshot.pairAudit || []) {
    push(['pair', entry.at || '', '', '', '', '', '', entry.ip || '', entry.name || '', entry.result || '', '', entry.consoleId ? `console:${entry.consoleId}` : '']);
  }
  for (const device of snapshot.devices || []) {
    push([
      'device', device.lastSeen || device.createdAt || 0, device.id || '', device.name || '', '', '', '',
      device.lastIp || '', device.name || '', '',
      device.id || '',
      `created:${device.createdAt || 0} pairs:${device.pairCount || 0} version:${device.lastVersion || ''} profile:${device.profile || ''}`
    ]);
    for (const entry of device.history || []) {
      push(['device_history', entry.at || 0, entry.id || '', entry.label || '', entry.op || '', entry.ok === false ? 'false' : 'true', '', '', '', '', device.id || '', '']);
    }
  }
  return `${rows.join('\n')}\n`;
}

function registerIpc() {
  ipcMain.handle('app:state', () => buildState());

  ipcMain.handle('config:save', (event, input) => {
    const previous = store.get();
    const next = store.replace(input);
    restartBridgeIfNeeded(previous, next);
    addLog('success', 'Konfiguration gespeichert.');
    return { ok: true, config: next, bridge: bridge.status() };
  });

  ipcMain.handle('config:patch', (event, partial) => {
    const previous = store.get();
    const next = store.patch(partial);
    restartBridgeIfNeeded(previous, next);
    return { ok: true, config: next, bridge: bridge.status() };
  });

  ipcMain.handle('config:export', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Vita-Deck-Konfiguration exportieren',
      defaultPath: path.join(app.getPath('documents'), 'vita-deck-konfiguration.json'),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(result.filePath, `${JSON.stringify(store.get(), null, 2)}\n`, 'utf8');
    addLog('success', `Konfiguration exportiert: ${result.filePath}`);
    return { ok: true, path: result.filePath };
  });

  ipcMain.handle('audit:export', async (event, payload = {}) => {
    const format = String((payload && payload.format) || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
    const snapshot = bridge.auditSnapshot();
    // Extern prüfbarer Audit-Anhang: nur Hashes und Metadaten, keine Nutzdaten.
    // Bestehende Felder und ihre Reihenfolge bleiben unverändert.
    snapshot.audit = store
      ? store.auditExport()
      : { status: null, checkpoint: null, entries: [] };
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Vita-Deck-Audit exportieren',
      defaultPath: path.join(app.getPath('documents'), `vita-deck-audit-${stamp}.${format}`),
      filters: format === 'csv'
        ? [{ name: 'CSV', extensions: ['csv'] }]
        : [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    const body = format === 'csv'
      ? auditCsv(snapshot)
      : `${JSON.stringify(snapshot, null, 2)}\n`;
    fs.writeFileSync(result.filePath, body, 'utf8');
    addLog('success', `Audit exportiert (${format.toUpperCase()}): ${result.filePath}`);
    return {
      ok: true,
      format,
      path: result.filePath,
      actions: (snapshot.actions || []).length,
      pairAudit: (snapshot.pairAudit || []).length,
      devices: (snapshot.devices || []).length
    };
  });

  ipcMain.handle('audit:verify', () => store.auditStatus());

  ipcMain.handle('config:import', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Vita-Deck-Konfiguration importieren',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json', 'vdcfg'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      const raw = fs.readFileSync(result.filePaths[0], 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (isEncryptedConfig(parsed)) {
        return { ok: false, encrypted: true, path: result.filePaths[0], error: 'Diese Datei ist verschlüsselt.' };
      }
      const previous = store.get();
      const next = store.replace(parsed);
      restartBridgeIfNeeded(previous, next);
      addLog('success', `Konfiguration importiert: ${result.filePaths[0]}`);
      return { ok: true, config: next };
    } catch (error) {
      addLog('error', `Import fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('config:exportSecure', async (event, payload = {}) => {
    const password = String(payload.password || '');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Verschlüsselte Konfiguration exportieren',
      defaultPath: path.join(app.getPath('documents'), 'vita-deck-konfiguration.vdcfg'),
      filters: [{ name: 'Vita Deck Secure Config', extensions: ['vdcfg'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      const envelope = encryptConfig(store.get(), password, { includeSecrets: payload.includeSecrets !== false });
      fs.writeFileSync(result.filePath, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
      addLog('success', 'Verschlüsselte Konfiguration exportiert.');
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('config:importSecure', async (event, payload = {}) => {
    const password = String(payload.password || '');
    let filePath = String(payload.path || '');
    if (!filePath) {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Verschlüsselte Konfiguration importieren',
        properties: ['openFile'],
        filters: [{ name: 'Vita Deck Secure Config', extensions: ['vdcfg', 'json'] }]
      });
      if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
      filePath = result.filePaths[0];
    }
    try {
      const envelope = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
      const decrypted = decryptConfig(envelope, password);
      const previous = store.get();
      const next = store.replace(decrypted);
      restartBridgeIfNeeded(previous, next);
      addLog('success', 'Verschlüsselte Konfiguration importiert.');
      return { ok: true, config: next, bridge: bridge.status() };
    } catch (error) {
      return { ok: false, error: `Entschlüsselung fehlgeschlagen: ${error.message}` };
    }
  });

  ipcMain.handle('bridge:status', () => bridge.status());
  ipcMain.handle('lang:load', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Sprachpaket laden',
      properties: ['openFile'],
      filters: [{ name: 'Sprachpaket', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Ungültiges Format.');
      const strings = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof key === 'string' && typeof value === 'string') strings[key] = value;
      }
      if (!Object.keys(strings).length) throw new Error('Keine Übersetzungen gefunden.');
      return { ok: true, strings, count: Object.keys(strings).length };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('mini:open', () => { openMiniWindow(); return { ok: true }; });
  ipcMain.handle('storage:stats', () => {
    const root = app.getPath('userData');
    const items = [];
    try {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        const full = path.join(root, entry.name);
        items.push({ name: entry.name + (entry.isDirectory() ? '/' : ''), bytes: directorySize(full) });
      }
    } catch (error) { /* leer */ }
    items.sort((a, b) => b.bytes - a.bytes);
    return { ok: true, root, items: items.slice(0, 20), total: items.reduce((sum, item) => sum + item.bytes, 0) };
  });
  ipcMain.handle('plugins:list', () => (plugins ? plugins.list() : { dir: '', plugins: [], errors: [] }));
  ipcMain.handle('plugins:reload', async (event, id) => {
    if (!plugins) return { dir: '', plugins: [], errors: [] };
    const list = await plugins.reload(id);
    if (list.skipped) {
      addLog('info', `Plugin ${list.reloaded} ist deaktiviert; Reload ohne Laden übersprungen.`);
    } else {
      addLog('info', `Plugins neu geladen${list.reloaded && list.reloaded !== 'all' ? ` (${list.reloaded})` : ''}: ${list.plugins.length}, Fehler: ${list.errors.length}.`);
    }
    return list;
  });
  ipcMain.handle('plugins:setEnabled', async (event, id, enabled) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const result = await plugins.setEnabled(id, enabled === true);
    if (!result.ok) return result;
    addLog('info', `Plugin ${result.id} ${result.enabled ? 'aktiviert' : 'deaktiviert'}.`);
    return { ...result, plugins: result.list };
  });
  ipcMain.handle('plugins:setConsent', async (event, id, permissions) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.', plugins: null };
    const result = await plugins.setConsent(id, permissions == null ? null : permissions);
    if (!result.ok) return { ...result, plugins: plugins.list() };
    addLog('info', `Plugin ${result.id}: Berechtigungen bestätigt (${result.granted.length ? result.granted.join(', ') : 'keine'}).`);
    return { ...result, plugins: plugins.list() };
  });
  ipcMain.handle('plugins:trust', async (event, publisher, publicKey) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const validated = plugins.trustPublisher(publisher, publicKey);
    if (!validated.ok) return validated;
    const trusted = { ...((store.get().ui && store.get().ui.trustedPublishers) || {}) };
    trusted[validated.publisher] = validated.publicKey;
    try {
      store.patch({ ui: { trustedPublishers: trusted } });
    } catch (error) {
      return { ok: false, error: `Trust-Store konnte nicht gespeichert werden: ${error.message}` };
    }
    await plugins.load();
    addLog('info', `Plugin-Publisher ${validated.publisher} vertraut.`);
    return {
      ok: true,
      publisher: validated.publisher,
      publicKey: validated.publicKey,
      list: plugins.list()
    };
  });
  ipcMain.handle('plugins:untrust', async (event, publisher) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const id = String(publisher || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) return { ok: false, error: 'Publisher-ID ungültig.' };
    const trusted = { ...((store.get().ui && store.get().ui.trustedPublishers) || {}) };
    if (!Object.prototype.hasOwnProperty.call(trusted, id)) {
      return { ok: false, error: `Publisher ${id} ist nicht vertraut.` };
    }
    delete trusted[id];
    try {
      store.patch({ ui: { trustedPublishers: trusted } });
    } catch (error) {
      return { ok: false, error: `Trust-Store konnte nicht gespeichert werden: ${error.message}` };
    }
    await plugins.load();
    addLog('info', `Plugin-Publisher ${id} wird nicht mehr vertraut; signierte Plugins werden gesperrt.`);
    return { ok: true, publisher: id, trusted: false, list: plugins.list() };
  });
  ipcMain.handle('plugins:catalog', async () => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    return plugins.catalog();
  });
  ipcMain.handle('plugins:install', async (event, id, version) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const result = await plugins.install(id, version);
    if (result.ok) addLog('info', `Plugin ${result.id}@${result.version} installiert.`);
    return result;
  });
  ipcMain.handle('plugins:uninstall', async (event, id) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const result = await plugins.uninstall(id);
    if (result.ok) addLog('info', `Plugin ${result.id} deinstalliert.`);
    return result;
  });
  ipcMain.handle('plugins:update', async (event, id) => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    const result = await plugins.update(id);
    if (result.ok) addLog('info', `Plugin ${result.id} auf ${result.version} aktualisiert.`);
    return result;
  });
  ipcMain.handle('plugins:logs', (event, id) => (plugins ? plugins.logs(id) : { ok: false, error: 'Plugin-System nicht bereit.' }));
  ipcMain.handle('plugins:openDir', async () => {
    if (!plugins) return { ok: false, error: 'Plugin-System nicht bereit.' };
    plugins.ensureDir();
    try {
      await shell.openPath(plugins.dir);
      return { ok: true, dir: plugins.dir };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('icons:get', async (event, iconPath) => {
    if (!icons) return { ok: false, error: 'Icon-Cache nicht bereit.' };
    const dataUrl = await icons.dataUrl(iconPath);
    if (!dataUrl) return { ok: false, error: 'Icon nicht verfügbar.' };
    return { ok: true, dataUrl };
  });
  ipcMain.handle('icons:hash', async (event, hash) => {
    if (!icons || !bridge) return { ok: false, error: 'Icon-Cache nicht bereit.' };
    const iconPath = bridge.itemIcons.get(String(hash));
    if (!iconPath) return { ok: false, error: 'Kein Icon für diesen Hash.' };
    if (path.isAbsolute(iconPath) && fs.existsSync(iconPath)) {
      const data = fs.readFileSync(iconPath);
      return data.length > 8 ? { ok: true, dataUrl: `data:image/png;base64,${data.toString('base64')}` } : { ok: false, error: 'Icon nicht verfügbar.' };
    }
    const dataUrl = await icons.dataUrl(iconPath);
    if (!dataUrl) return { ok: false, error: 'Icon nicht verfügbar.' };
    return { ok: true, dataUrl };
  });
  ipcMain.handle('icons:clear', () => {
    if (!icons) return { ok: false, error: 'Icon-Cache nicht bereit.' };
    const removed = icons.clear();
    addLog('info', `Icon-Cache geleert: ${removed} Dateien.`);
    return { ok: true, removed };
  });
  ipcMain.handle('bridge:start', () => {
    const status = bridge.start();
    addLog('info', 'Brücke manuell gestartet.');
    if (trayRefresh) trayRefresh();
    return status;
  });
  ipcMain.handle('bridge:stop', () => {
    const status = bridge.stop();
    addLog('warn', 'Brücke gestoppt.');
    if (trayRefresh) trayRefresh();
    return status;
  });
  ipcMain.handle('bridge:rotatePin', () => {
    const pin = store.rotatePin();
    addLog('success', 'Neue PIN erzeugt.');
    return { ok: true, pin, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:cancelAction', () => ({ ok: bridge.cancelAction() }));
  ipcMain.handle('automation:snooze', (event, id, minutes) => bridge.snoozeAutomation(id, minutes));
  ipcMain.handle('automation:test', (event, id) => bridge.testAutomation(id));
  ipcMain.handle('bridge:retryLast', async () => bridge.retryLastAction('PC (Wiederholen)'));
  ipcMain.handle('obs:status', () => bridge.obsStatus());
  ipcMain.handle('obs:connect', () => {
    if (!obs) return { ok: false, ...bridge.obsStatus(), error: 'OBS ist nicht geladen.' };
    return { ok: true, ...obs.connect() };
  });
  ipcMain.handle('obs:disconnect', () => {
    if (!obs) return { ok: false, ...bridge.obsStatus(), error: 'OBS ist nicht geladen.' };
    return { ok: true, ...obs.disconnect() };
  });
  ipcMain.handle('obs:testScene', async (event, payload) => {
    if (!obs) return { ok: false, error: 'OBS ist nicht geladen.' };
    return obs.testScene(payload);
  });
  ipcMain.handle('session:revoke', (event, id) => bridge.revokeWebSession(id));
  ipcMain.handle('character:set', (event, value) => {    const result = bridge.setCharacter(Number(value));
    if (result.ok) store.patch({ ui: { character: result.character } });
    return { ...result, config: store.get() };
  });
  ipcMain.handle('bridge:guest', () => {
    const guest = bridge.createWebSession(store.get().server.pin, { guest: true, minutes: 60 });
    if (!guest.ok) return guest;
    const urls = bridge.status().urls || [];
    const base = urls[0] || `http://127.0.0.1:${bridge.status().port || 7374}`;
    return { ok: true, url: `${base}/dashboard?guest=${guest.token}`, expires: guest.expires };
  });
  ipcMain.handle('schedule:run', async (event, id) => {
    const schedule = (store.get().schedules || []).find((entry) => entry.id === id);
    if (!schedule) return { ok: false, error: 'Zeitplan nicht gefunden.' };
    const result = await bridge.runButton({
      id: `schedule_${schedule.id}`,
      label: schedule.name,
      op: schedule.action,
      target: '',
      method: 'GET'
    }, 'Zeitplan (manuell)');
    store.markScheduleRun(schedule.id, Date.now(), result);
    return result;
  });
  ipcMain.handle('schedule:next', () => {
    const now = Date.now();
    return (store.get().schedules || []).map((schedule) => ({
      id: schedule.id,
      next: nextScheduleAt(schedule, Math.max(now, schedule.lastRun || now))
    }));
  });
  ipcMain.handle('vita:startStream', (event, payload) => bridge.startStream(payload && payload.seconds, payload && payload.fps));
  ipcMain.handle('vita:stopStream', () => bridge.stopStream());
  ipcMain.handle('bridge:removeDevice', (event, id) => {
    const removed = store.removeDevice(String(id || ''));
    if (removed) {
      addLog('warn', 'Vita-Gerät entfernt.');
      bridge.pushNotice({ type: 'device', title: 'Gerät entfernt', body: 'Der Zugang wurde beendet. Bitte neu koppeln.' });
    }
    return { ok: removed, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:renameDevice', (event, payload) => {
    const id = String((payload && payload.id) || '');
    const name = String((payload && payload.name) || '').trim().slice(0, 32);
    if (!id || !name) return { ok: false, error: 'ID oder Name fehlt.' };
    const ok = store.renameDevice(id, name);
    if (ok) addLog('success', `Vita-Gerät umbenannt: ${name}.`);
    return { ok, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:resetDeviceToken', (event, id) => {
    const ok = store.resetDeviceToken(String(id || ''));
    if (ok) addLog('warn', 'Geräte-Token zurückgesetzt; die Vita muss sich neu koppeln.');
    return { ok, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:updateDeviceRights', (event, payload) => {
    const id = String((payload && payload.id) || '');
    if (!id) return { ok: false, error: 'ID fehlt.' };
    const ok = store.updateDeviceRights(id, payload && payload.rights);
    if (ok) addLog('info', 'Geräte-Rechte aktualisiert.');
    return { ok, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:updateDeviceExpiry', (event, payload) => {
    const id = String((payload && payload.id) || '');
    if (!id) return { ok: false, error: 'ID fehlt.' };
    const ok = store.updateDeviceExpiry(id, Number(payload && payload.expiresAt) || 0);
    if (ok) addLog('info', 'Geräte-Ablauf aktualisiert.');
    return { ok, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:pairToken', () => {
    bridge.issuePairToken();
    return { ok: true, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('bridge:removeAllDevices', () => {
    const count = store.removeAllDevices();
    if (count) addLog('warn', `Alle ${count} gekoppelten Geräte entfernt.`);
    return { ok: true, count, config: store.get(), bridge: bridge.status() };
  });
  ipcMain.handle('vita:requestScreenshot', () => ({ ok: true, requestedAt: bridge.requestScreenshot() }));
  ipcMain.handle('vita:clearScreenshots', () => ({ ok: true, requestedAt: bridge.requestScreenshotClear() }));
  ipcMain.handle('vita:requestLogs', () => ({ ok: true, requestedAt: bridge.requestVitaLogs() }));
  ipcMain.handle('vita:remote', (event, payload) => bridge.remoteControl(payload && payload.buttons, payload && payload.touch, payload && payload.deviceId));
  ipcMain.handle('devices:remote', (event, payload) => bridge.remoteToTarget(payload || {}));
  ipcMain.handle('devices:page', (event, payload) => bridge.pageToTarget(payload || {}));
  ipcMain.handle('groups:save', (event, payload) => {
    const result = bridge.saveDeviceGroup(payload || {});
    return { ...result, bridge: bridge.status() };
  });
  ipcMain.handle('groups:delete', (event, payload) => {
    const result = bridge.deleteDeviceGroup(payload && typeof payload === 'object' ? payload.id : payload);
    return { ...result, bridge: bridge.status() };
  });
  ipcMain.handle('groups:list', () => ({ ...bridge.listDeviceGroups(), bridge: bridge.status() }));
  ipcMain.handle('webhooks:retry', (event, id) => ({ ...bridge.retryWebhook(id), bridge: bridge.status() }));
  ipcMain.handle('webhooks:retryAll', () => ({ ...bridge.retryAllWebhooks(), bridge: bridge.status() }));
  ipcMain.handle('webhooks:clearDead', () => ({ ...bridge.clearWebhookDead(), bridge: bridge.status() }));
  ipcMain.handle('profiles:export', async () => {
    const host = store.get().ui.vitaIp || (bridge.latestClient() && bridge.latestClient().ip) || '';
    if (!host) return { ok: false, error: 'Vita-IP fehlt. Zuerst verbinden.' };
    try {
      const result = await exportProfiles(host);
      const picked = await dialog.showSaveDialog(mainWindow, {
        title: 'Vita-Profile exportieren',
        defaultPath: 'VitaDeck-Profile.vdprofiles.json',
        filters: [{ name: 'Vita Deck Profile', extensions: ['json'] }]
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(picked.filePath, result.json, 'utf8');
      addLog('success', `Vita-Profile exportiert: ${picked.filePath}`);
      return { ok: true, file: picked.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('profiles:import', async () => {
    const host = store.get().ui.vitaIp || (bridge.latestClient() && bridge.latestClient().ip) || '';
    if (!host) return { ok: false, error: 'Vita-IP fehlt. Zuerst verbinden.' };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Vita-Profile importieren',
      properties: ['openFile'],
      filters: [{ name: 'Vita Deck Profile', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    try {
      const data = fs.readFileSync(picked.filePaths[0], 'utf8');
      const result = await importProfiles(host, data);
      addLog('success', `Vita-Profile importiert: ${result.written}, aktiv ${result.active}.`);
      return result;
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('vita:detect', async (event, payload) => {    const host = String((payload && payload.host) || store.get().ui.vitaIp || '').trim();
    if (!host) {
      const found = await discoverVita(6500);
      return { ok: found.length > 0, found };
    }
    return detectVita(host);
  });
  ipcMain.handle('vita:discover', async () => {
    const found = await discoverVita(6500);
    return { ok: found.length > 0, found };
  });
  ipcMain.handle('vita:setup', async (event, payload) => {
    const config = store.get();
    const host = String((payload && payload.host) || store.get().ui.vitaIp || '').trim();
    const ui = config.ui || {};
    const bridgeStatus = bridge.status();
    const urls = bridgeStatus.urls || [];
    const pairing = bridgeStatus.pairing;
    const setupSecret = pairing && pairing.oneTime && pairing.code ? pairing.code : config.server.pin;
    const result = await setupVita({
      host,
      vpkFile: vpkPath(),
      config: {
        ip: config.server.bindAddress && config.server.bindAddress !== '0.0.0.0'
          ? config.server.bindAddress
          : (urls[0] ? new URL(urls[0]).hostname : ''),
        port: config.server.port,
        pin: setupSecret
      },
      progress: (entry) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('vita:setup-progress', entry);
        }
      }
    });
    if (host) store.patch({ ui: { ...ui, vitaIp: host } });
    addLog(result.ok ? 'success' : 'warn',
      result.ok ? `Vita automatisch eingerichtet: ${host}.` : `Vita-Einrichtung: ${result.error || result.warning || 'unvollständig'}`);
    return result;
  });
  ipcMain.handle('pair:respond', (event, payload) => {
    const id = String((payload && payload.id) || '');
    const pending = pendingPairRequests.get(id);
    if (!pending) return { ok: false, error: 'Kopplungsanfrage nicht mehr aktiv.' };
    pending.resolve(payload && payload.approve === true);
    addLog(payload && payload.approve === true ? 'success' : 'warn',
      payload && payload.approve === true
        ? `Kopplung von ${pending.info.ip} bestätigt.`
        : `Kopplung von ${pending.info.ip} abgelehnt.`);
    return { ok: true };
  });
  ipcMain.handle('vita:screenshot', () => {
    if (!bridge.lastScreenshot || !bridge.lastScreenshot.buffer) return { ok: false };
    return {
      ok: true,
      at: bridge.lastScreenshot.at,
      dataUrl: `data:image/png;base64,${bridge.lastScreenshot.buffer.toString('base64')}`
    };
  });
  ipcMain.handle('vita:screenshots', () => ({
    ok: true,
    shots: (bridge.screenshots || []).map((shot) => ({ at: shot.at, bytes: shot.buffer.length }))
  }));
  ipcMain.handle('vita:screenshotAt', (event, at) => {
    const shot = (bridge.screenshots || []).find((entry) => entry.at === Number(at));
    if (!shot) return { ok: false };
    return {
      ok: true,
      at: shot.at,
      dataUrl: `data:image/png;base64,${shot.buffer.toString('base64')}`
    };
  });
  ipcMain.handle('vita:exportScreenshots', async () => {
    const shots = bridge.screenshots || [];
    if (!shots.length) return { ok: false, error: 'Keine Screenshots in der Galerie.' };
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Vita-Screenshots exportieren',
      defaultPath: path.join(app.getPath('pictures'), `VitaDeck-Screenshots-${stamp}.zip`),
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-shots-'));
    try {
      for (const shot of shots) {
        const name = `vita-${new Date(shot.at).toISOString().replace(/[:.]/g, '-')}.png`;
        fs.writeFileSync(path.join(temp, name), shot.buffer);
      }
      const zip = await runPowerShell(
        `Compress-Archive -Path ${quotePowerShell(path.join(temp, '*'))} -DestinationPath ${quotePowerShell(result.filePath)} -Force`,
        30000
      );
      if (!zip.ok) throw new Error(zip.error || zip.stderr || 'ZIP fehlgeschlagen.');
      addLog('success', `Screenshot-Galerie exportiert: ${result.filePath}`);
      return { ok: true, path: result.filePath, count: shots.length };
    } catch (error) {
      addLog('error', `Screenshot-Export fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
  ipcMain.handle('d2:choosePath', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Destiny 2 Tool auswählen',
      properties: ['openFile'],
      filters: [{ name: 'Programm', extensions: ['exe'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const file = result.filePaths[0];
    store.patch({ d2: { path: file } });
    addLog('info', `Destiny-2-Tool-Pfad gesetzt: ${file}`);
    return { ok: true, path: file, config: store.get() };
  });
  ipcMain.handle('d2:start', async () => {
    const config = store.get();
    const health = await bridge.probe(config.d2.baseUrl, config.d2.token);
    if (health.ok) return { ok: true, already: true };
    const exe = String(config.d2.path || '');
    if (!exe || !fs.existsSync(exe)) {
      return { ok: false, error: 'Kein gültiger Tool-Pfad. Bitte unter Verbindung auswählen.' };
    }
    try {
      const child = spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
      child.unref();
      addLog('info', 'Destiny 2 Tool gestartet.');
      return { ok: true, started: true };
    } catch (error) {
      addLog('error', `Tool-Start fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('firewall:status', async () => {
    const output = await new Promise((resolve) => {
      execFile('netsh.exe', ['advfirewall', 'firewall', 'show', 'rule', 'name=Vita Deck'], {
        timeout: 10000,
        windowsHide: true
      }, (error, stdout, stderr) => resolve(`${stdout || ''}${stderr || ''}`));
    });
    const exists = /Vita Deck/i.test(output) && !/No rules match|Keine Regeln|no rules/i.test(output);
    return { ok: true, exists, output: output.slice(0, 4000) };
  });
  ipcMain.handle('firewall:add', async () => {
    const port = store.get().server.port;
    const file = path.join(app.getPath('temp'), 'vitadeck-firewall.ps1');
    try {
      fs.writeFileSync(file,
        `New-NetFirewallRule -DisplayName 'Vita Deck' -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Allow -Profile Private -ErrorAction Stop\r\n`,
        'utf8');
      const script = `Start-Process -FilePath powershell.exe -Verb RunAs -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',${quotePowerShell(file)})`;
      const result = await runPowerShell(script, 15000);
      addLog('info', 'Windows-Firewall: UAC-Dialog zur Regelanlage geöffnet.');
      return { ok: result.ok, launched: result.ok, error: result.ok ? '' : (result.error || result.stderr) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('support:export', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Vita-Deck-Support-Paket speichern',
      defaultPath: path.join(app.getPath('documents'), `vita-deck-support-${new Date().toISOString().slice(0, 10)}.zip`),
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    const target = result.filePath.toLowerCase().endsWith('.zip') ? result.filePath : `${result.filePath}.zip`;
    const temp = path.join(app.getPath('temp'), `vitadeck-support-${Date.now()}`);
    try {
      fs.mkdirSync(temp, { recursive: true });
      const config = redactConfig(store.get());
      fs.writeFileSync(path.join(temp, 'config.redacted.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
      fs.writeFileSync(path.join(temp, 'meta.json'), `${JSON.stringify(meta(), null, 2)}\n`, 'utf8');
      fs.writeFileSync(path.join(temp, 'bridge.json'), `${JSON.stringify(bridge.status(), null, 2)}\n`, 'utf8');
      try {
        const diagnosis = await bridge.d2Diagnose();
        fs.writeFileSync(path.join(temp, 'd2-diagnose.json'), `${JSON.stringify(diagnosis, null, 2)}\n`, 'utf8');
      } catch (error) {
        fs.writeFileSync(path.join(temp, 'd2-diagnose.json'), `${JSON.stringify({ ok: false, error: error.message }, null, 2)}\n`, 'utf8');
      }
      if (bridge.lastScreenshot && bridge.lastScreenshot.buffer) {
        fs.writeFileSync(path.join(temp, 'vita-screenshot.png'), bridge.lastScreenshot.buffer);
      }
      const logFiles = [logFile(), `${logFile()}.1`, `${logFile()}.2`, logJsonlFile(), `${logJsonlFile()}.1`];
      const secrets = [store.get().server.pin, store.get().d2.token]
        .filter((secret) => secret && String(secret).length >= 4)
        .map(String);
      for (const file of logFiles) {
        if (!fs.existsSync(file)) continue;
        try {
          let text = fs.readFileSync(file, 'utf8');
          for (const secret of secrets) text = text.split(secret).join('***');
          fs.writeFileSync(path.join(temp, path.basename(file)), scrubSecretText(text), 'utf8');
        } catch (error) {
          // Einzelne Logdateien dürfen das Paket nicht verhindern.
        }
      }
      try {
        const logDir = path.join(app.getPath('userData'), 'logs');
        for (const entry of fs.readdirSync(logDir)) {
          if (!/^vita-.*\.(log|txt)$/i.test(entry)) continue;
          fs.copyFileSync(path.join(logDir, entry), path.join(temp, entry));
        }
      } catch (error) {
        // Vita-Logs sind optional.
      }
      if (fs.existsSync(loadoutCacheFile())) fs.copyFileSync(loadoutCacheFile(), path.join(temp, 'loadouts-cache.json'));
      if (bridge.lastScreenshot && bridge.lastScreenshot.buffer) {
        fs.writeFileSync(path.join(temp, 'vita-screenshot.png'), bridge.lastScreenshot.buffer);
      }
      const zip = await runPowerShell(
        `Compress-Archive -Path ${quotePowerShell(path.join(temp, '*'))} -DestinationPath ${quotePowerShell(target)} -Force`,
        30000
      );
      fs.rmSync(temp, { recursive: true, force: true });
      if (!zip.ok) return { ok: false, error: zip.error || zip.stderr || 'ZIP fehlgeschlagen.' };
      addLog('success', `Support-Paket erstellt: ${target}`);
      return { ok: true, path: target };
    } catch (error) {
      try { fs.rmSync(temp, { recursive: true, force: true }); } catch (cleanupError) { /* egal */ }
      addLog('error', `Support-Paket fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('bridge:testAction', async (event, button) => {
    if (!button || typeof button !== 'object') return { ok: false, error: 'Keine Taste.' };
    const result = await bridge.runButton(button, 'PC (Test)');
    return result;
  });
  ipcMain.handle('bridge:refresh', async () => {
    const data = await bridge.buildStatus(true);
    return { ok: true, status: data, bridge: bridge.status() };
  });
  ipcMain.handle('bridge:statusData', async (event, force) => {
    const data = await bridge.buildStatus(force === true);
    return { ok: true, status: data };
  });
  ipcMain.handle('doctor:run', async () => {
    const result = await runDoctor({
      store,
      bridge,
      app,
      vpkPath,
      logFile
    });
    result.audit = store.auditStatus();
    addLog(result.ok ? 'success' : 'warn', `Doctor: ${result.checks.filter((check) => check.status === 'ok').length}/${result.checks.length} OK, Status ${result.status}.`);
    return result;
  });

  ipcMain.handle('loadout:preflight', async (event, id) => bridge.preflightLoadout(id));
  ipcMain.handle('d2:test', async (event, payload) => {    const result = await bridge.testConnection(payload && payload.baseUrl, payload && payload.token, payload && payload.hmac === true);
    addLog(result.ok ? 'success' : 'error', result.ok ? 'Destiny-2-Tool verbunden.' : `Verbindungstest: ${result.error}`);
    return result;
  });
  ipcMain.handle('d2:enableApi', async () => {
    return enableD2Api({ appData: app.getPath('appData'), store, log: addLog });
  });
  ipcMain.handle('d2:diagnose', async (event, payload = {}) => {
    const result = await bridge.d2Diagnose(payload.baseUrl, payload.token);
    addLog(result.ok ? 'success' : 'warn', `D2-Diagnose: ${result.ok ? `API ${result.apiVersion || '?'}` : (result.error || 'nicht erreichbar')}`);
    return result;
  });
  ipcMain.handle('d2:request', async (event, payload = {}) => {
    try {
      const data = await bridge.d2Request(String(payload.path || ''), payload.method, payload.body);
      addLog('info', `Tool-API: ${String(payload.method || 'GET').toUpperCase()} ${payload.path}`);
      return { ok: true, data };
    } catch (error) {
      addLog('warn', `Tool-API fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('d2:discover', async () => {
    const result = await bridge.discoverD2();
    addLog('info', `Tool-Suche: ${result.ports.length} Treffer.`);
    return result;
  });
  ipcMain.handle('d2:loadouts', async () => {
    try {
      const status = await bridge.buildStatus(true);
      const live = Array.isArray(status.loadouts) ? status.loadouts : [];
      const list = status.online && live.length ? live : (bridge.lastLoadouts || []);
      return {
        ok: true,
        loadouts: list,
        online: status.online,
        cached: !status.online && list.length > 0,
        error: status.error || ''
      };
    } catch (error) {
      return { ok: false, loadouts: bridge.lastLoadouts || [], error: error.message };
    }
  });

  ipcMain.handle('deck:preset', async (event, name) => {    if (name === 'blank') return { ok: true, deck: blankDeck() };
    if (name === 'parity') return { ok: true, deck: parityDeck() };
    if (name === 'loadouts') {
      try {
        const status = await bridge.buildStatus(true);
        const live = Array.isArray(status.loadouts) ? status.loadouts : [];
        if (!status.online) {
          const fallback = live.length ? live : bridge.lastLoadouts;
          if (fallback && fallback.length) {
            return {
              ok: true,
              deck: loadoutDeck(fallback),
              warning: 'Destiny 2 Tool nicht erreichbar. Es wird der zuletzt geladene Loadout-Stand verwendet.'
            };
          }
          return {
            ok: false,
            error: `Destiny 2 Tool nicht erreichbar. Bitte das Tool starten und die Stream-Deck-API aktivieren. Details: ${status.error || 'unbekannt'}`
          };
        }
        if (!live.length) return { ok: false, error: 'Keine Loadouts im Destiny 2 Tool gespeichert.' };
        return { ok: true, deck: loadoutDeck(live) };
      } catch (error) {
        return { ok: false, error: `Loadouts konnten nicht geladen werden: ${error.message}` };
      }
    }
    return { ok: true, deck: defaultDeck() };
  });

  ipcMain.handle('deck:importStreamDeck', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Stream-Deck-Profil importieren',
      properties: ['openFile', 'openDirectory'],
      filters: [{ name: 'Stream Deck Profil', extensions: ['streamDeckProfile', 'zip'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    let source = result.filePaths[0];
    let temp = '';
    try {
      if (fs.statSync(source).isFile()) {
        temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-sd-'));
        const zip = await runPowerShell(
          `Expand-Archive -Path ${quotePowerShell(source)} -DestinationPath ${quotePowerShell(temp)} -Force`,
          30000
        );
        if (!zip.ok) throw new Error(zip.error || zip.stderr || 'ZIP konnte nicht entpackt werden.');
        source = temp;
      }
      const deck = parseStreamDeckProfile(source);
      addLog('info', `Stream-Deck-Profil gelesen: ${deck.title} (${deck.pages.length} Seiten).`);
      return { ok: true, deck, pages: deck.pages.length };
    } catch (error) {
      addLog('error', `Stream-Deck-Import fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    } finally {
      if (temp) fs.rmSync(temp, { recursive: true, force: true });
    }
  });
  ipcMain.handle('deck:galleryList', () => {
    const dir = path.join(app.getPath('userData'), 'deck-gallery');
    fs.mkdirSync(dir, { recursive: true });
    const entries = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.vddeck')) continue;
      try {
        const file = path.join(dir, entry.name);
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        const deck = parsed && parsed.format === 'vitadeck-deck' ? parsed.deck : parsed;
        if (!deck || !Array.isArray(deck.pages)) continue;
        entries.push({
          name: entry.name,
          title: String(parsed.name || deck.title || entry.name).slice(0, 40),
          pages: deck.pages.length,
          at: fs.statSync(file).mtimeMs,
          size: fs.statSync(file).size
        });
      } catch (error) {
        // Defekte Galerie-Dateien ignorieren.
      }
    }
    entries.sort((a, b) => b.at - a.at);
    return { ok: true, entries };
  });
  ipcMain.handle('deck:gallerySave', (event, deck) => {
    if (!deck || !Array.isArray(deck.pages)) return { ok: false, error: 'Kein Deck.' };
    const dir = path.join(app.getPath('userData'), 'deck-gallery');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const slug = String(deck.title || 'deck').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40) || 'deck';
    const file = path.join(dir, `${slug}-${stamp}.vddeck`);
    fs.writeFileSync(file, `${JSON.stringify(makeDeckFile(deck), null, 2)}\n`, 'utf8');
    addLog('success', `Deck in Galerie gespeichert: ${path.basename(file)}`);
    return { ok: true, file: path.basename(file) };
  });
  ipcMain.handle('deck:galleryOpen', (event, name) => {
    const safe = path.basename(String(name || ''));
    if (!safe.toLowerCase().endsWith('.vddeck')) return { ok: false, error: 'Ungültige Datei.' };
    const file = path.join(app.getPath('userData'), 'deck-gallery', safe);
    if (!fs.existsSync(file)) return { ok: false, error: 'Galerie-Datei fehlt.' };
    const result = importDeckPayload(fs.readFileSync(file, 'utf8'));
    return result;
  });
  ipcMain.handle('icon:upload', async () => {
    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Eigenes Tasten-Icon wählen',
        filters: [{ name: 'PNG-Bild', extensions: ['png'] }],
        properties: ['openFile']
      });
      if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
      const data = fs.readFileSync(result.filePaths[0]);
      if (data.length > 512 * 1024) return { ok: false, error: 'Das PNG darf höchstens 512 KB groß sein.' };
      const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (data.length < 24 || !data.subarray(0, 8).equals(signature)) {
        return { ok: false, error: 'Keine gültige PNG-Datei.' };
      }
      const width = data.readUInt32BE(16);
      const height = data.readUInt32BE(20);
      if (width < 8 || height < 8 || width > 1024 || height > 1024) {
        return { ok: false, error: 'Das PNG muss zwischen 8 und 1024 Pixel groß sein.' };
      }
      const id = String(900000000 + crypto.randomInt(0, 99999999));
      const dir = path.join(app.getPath('userData'), 'custom-icons');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.png`), data);
      if (bridge) bridge.registerItemIcon(id, path.join(dir, `${id}.png`));
      addLog('info', `Eigenes Tasten-Icon ${id} (${width}x${height}).`);
      return { ok: true, icon: `item:${id}`, id, width, height };
    } catch (error) {
      addLog('warn', `Icon-Upload fehlgeschlagen: ${error.message}`);
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('icon:list', async () => {
    const dir = path.join(app.getPath('userData'), 'custom-icons');
    try {
      const entries = fs.readdirSync(dir)
        .map((name) => {
          const match = name.match(/^(\d{1,20})\.png$/i);
          if (!match) return null;
          const full = path.join(dir, name);
          try { return { id: match[1], bytes: fs.statSync(full).size }; } catch (error) { return null; }
        })
        .filter(Boolean)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { ok: true, icons: entries };
    } catch (error) {
      return { ok: true, icons: [] };
    }
  });
  ipcMain.handle('icon:delete', async (event, id) => {
    const key = String(id || '');
    if (!/^\d{1,20}$/.test(key)) return { ok: false, error: 'Ungültige Icon-ID.' };
    const file = path.join(app.getPath('userData'), 'custom-icons', `${key}.png`);
    try {
      if (fs.existsSync(file)) fs.rmSync(file, { force: true });
      if (bridge) bridge.unregisterItemIcon(key);
      addLog('info', `Eigenes Tasten-Icon ${key} gelöscht.`);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('deck:backup', async (event, deck) => {
    try {
      const result = writeDeckBackup(deck);
      return { ok: true, file: result.file, name: result.name };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  // Drei-Wege-Merge: Vorschau liefert Konflikte, Apply schreibt erst nach
  // Bestätigung und legt vorher eine Deck-Sicherung an.
  ipcMain.handle('deck:mergePreview', (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {};
    const current = source.current && Array.isArray(source.current.pages) ? source.current : store.get().deck;
    const incoming = source.incoming && source.incoming.format === 'vitadeck-deck' && source.incoming.deck
      ? source.incoming.deck
      : source.incoming;
    const base = source.base && typeof source.base === 'object' && Array.isArray(source.base.pages) ? source.base : null;
    const result = mergeDecks(base, current, incoming, {
      strategy: source.strategy,
      onlyPages: source.onlyPages
    });
    lastMergePreview = result.ok === true
      ? { previewHash: result.previewHash, at: Date.now(), strategy: String(source.strategy || '') }
      : null;
    return result;
  });

  ipcMain.handle('deck:mergeApply', async (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {};
    if (source.confirmed !== true) {
      return { ok: false, error: 'Zusammenführen wurde nicht bestätigt.' };
    }
    const current = store.get().deck;
    const incoming = source.incoming && source.incoming.format === 'vitadeck-deck' && source.incoming.deck
      ? source.incoming.deck
      : source.incoming;
    const base = source.base && typeof source.base === 'object' && Array.isArray(source.base.pages) ? source.base : null;
    const result = mergeDecks(base, current, incoming, {
      strategy: source.strategy,
      onlyPages: source.onlyPages
    });
    if (!result.ok) return result;
    const expectedHash = typeof source.previewHash === 'string' && /^[0-9a-f]{64}$/i.test(source.previewHash)
      ? source.previewHash.toLowerCase()
      : (lastMergePreview && lastMergePreview.previewHash ? lastMergePreview.previewHash : '');
    if (expectedHash && expectedHash !== result.previewHash) {
      return {
        ok: false,
        status: 409,
        error: 'Die Vorschau ist veraltet. Bitte erneut prüfen und zusammenführen.',
        previewHash: result.previewHash,
        conflicts: result.conflicts,
        summary: result.summary
      };
    }
    const manual = result.summary && result.summary.strategy === 'manual';
    if (manual && result.conflicts.length) {
      return {
        ok: false,
        error: `${result.conflicts.length} Konflikt(e) müssen zuerst entschieden werden.`,
        conflicts: result.conflicts,
        deck: result.deck,
        summary: result.summary
      };
    }
    let backup = null;
    try {
      backup = writeDeckBackup(current);
    } catch (error) {
      return { ok: false, error: `Sicherung vor dem Zusammenführen fehlgeschlagen: ${error.message}` };
    }
    try {
      const desiredButtons = result.deck.pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
      const next = store.patch({ deck: result.deck });
      const storedButtons = next.deck.pages.reduce((sum, page) => sum + (Array.isArray(page.buttons) ? page.buttons.length : 0), 0);
      const warnings = [];
      if (next.deck.pages.length !== result.deck.pages.length) {
        warnings.push(`Deck wurde beim Speichern auf ${next.deck.pages.length} Seiten begrenzt.`);
      }
      if (storedButtons < desiredButtons) {
        warnings.push(`Deck wurde beim Speichern auf ${storedButtons} Tasten begrenzt (${desiredButtons - storedButtons} entfernt).`);
      }
      lastMergePreview = null;
      addLog('success', `Deck zusammengeführt: ${result.summary.addedPages} Seite(n) neu, ${result.summary.changedPages} geändert, ${result.conflicts.length} Konflikt(e).`);
      return {
        ok: true,
        deck: next.deck,
        config: next,
        bridge: bridge.status(),
        backup: backup.name,
        warnings,
        summary: result.summary,
        conflicts: result.conflicts
      };
    } catch (error) {
      return { ok: false, error: `Deck konnte nicht gespeichert werden: ${error.message}`, backup: backup.name };
    }
  });

  ipcMain.handle('backup:list', () => backupListPayload());
  ipcMain.handle('backups:list', () => backupListPayload());
  ipcMain.handle('backup:restoreDeck', (event, name) => {
    const file = backupFile('deck', name);
    if (!file) return { ok: false, error: 'Deck-Sicherung nicht gefunden.' };
    try {
      const decoded = decodeDeckBackup(file);
      const deck = cleanDeck(decoded.data);
      addLog('success', `Deck-Sicherung geladen: ${path.basename(file)}.`);
      return { ok: true, deck, file: path.basename(file), encrypted: decoded.encrypted };
    } catch (error) {
      return { ok: false, encrypted: isEncryptedSnapshotFile(file), error: `Sicherung ist ungültig: ${error.message}` };
    }
  });
  ipcMain.handle('backup:restoreConfig', (event, name) => restoreConfigSnapshot(name));
  ipcMain.handle('backups:restore', (event, name) => restoreConfigSnapshot(name));
  ipcMain.handle('backup:createConfig', () => {
    const file = store.snapshotConfig('manual');
    return { ok: Boolean(file), file, encrypted: Boolean(file) && isEncryptedSnapshotFile(file) };
  });
  ipcMain.handle('backup:read', (event, payload = {}) => readBackupPayload(payload.kind === 'config' ? 'config' : 'deck', payload.name));
  ipcMain.handle('backups:preview', (event, payload = {}) => readBackupPayload(payload.kind === 'config' ? 'config' : 'deck', payload.name));

  ipcMain.handle('deck:shareExport', async (event, deck) => {
    const payload = makeDeckFile(deck);
    const safeName = String(payload.name || 'vita-deck').replace(/[^a-zA-Z0-9._-]+/g, '-');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Deck exportieren',
      defaultPath: path.join(app.getPath('documents'), `${safeName}.vddeck`),
      filters: [{ name: 'Vita-Deck-Datei', extensions: ['vddeck', 'json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      addLog('success', `Deck exportiert: ${result.filePath}.`);
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('deck:shareImport', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Deck importieren',
      properties: ['openFile'],
      filters: [{ name: 'Vita-Deck-Datei', extensions: ['vddeck', 'json'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      return importDeckPayload(fs.readFileSync(result.filePaths[0], 'utf8'));
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('item:export', async (event, payload = {}) => {
    const kind = payload.kind === 'profile' ? 'profile' : 'page';
    const data = payload.data && typeof payload.data === 'object' ? payload.data : null;
    if (!data) return { ok: false, error: 'Keine Daten zum Exportieren.' };
    const title = kind === 'profile' ? 'Profil exportieren' : 'Seite exportieren';
    const name = String(payload.name || (kind === 'profile' ? 'Profil' : data.name) || 'Vita Deck')
      .replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60);
    const result = await dialog.showSaveDialog(mainWindow, {
      title,
      defaultPath: path.join(app.getPath('documents'), `${name}.vd${kind}.json`),
      filters: [{ name: kind === 'profile' ? 'Vita-Profil' : 'Vita-Seite', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, `${JSON.stringify({ kind: `vd${kind}`, version: 1, data }, null, 2)}\n`, 'utf8');
      addLog('success', `${kind === 'profile' ? 'Profil' : 'Seite'} exportiert: ${result.filePath}.`);
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('item:import', async (event, requestedKind) => {
    const kind = requestedKind === 'profile' ? 'profile' : 'page';
    const result = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'profile' ? 'Profil importieren' : 'Seite importieren',
      properties: ['openFile'],
      filters: [{ name: kind === 'profile' ? 'Vita-Profil' : 'Vita-Seite', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
      if (!parsed || parsed.kind !== `vd${kind}` || !parsed.data || typeof parsed.data !== 'object') {
        return { ok: false, error: 'Datei ist keine gültige Vita-Seite bzw. kein Profil.' };
      }
      return { ok: true, data: parsed.data };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('deck:shareImportData', (event, payload) => {
    if (!payload || typeof payload.text !== 'string') return { ok: false, error: 'Keine Dateidaten.' };
    return importDeckPayload(payload.text);
  });

  // Signierte .vddeck-Bundles: SHA-256 immer, Ed25519 nur mit Schlüssel.
  ipcMain.handle('deck:exportBundle', async (event, payload = {}) => {
    const source = payload && payload.deck && Array.isArray(payload.deck.pages) ? payload.deck : store.get().deck;
    let bundle = null;
    try {
      bundle = createDeckBundle(cleanDeck(source), {
        appVersion: APP_VERSION,
        privateKey: bundlePrivateKey()
      });
    } catch (error) {
      return { ok: false, error: error.message };
    }
    let filePath = String(payload.path || '');
    if (!filePath) {
      const safeName = String(bundle.name || 'vita-deck').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60) || 'vita-deck';
      const picked = await dialog.showSaveDialog(mainWindow, {
        title: 'Deck-Bundle exportieren',
        defaultPath: path.join(app.getPath('documents'), `${safeName}.vddeck`),
        filters: [{ name: 'Vita-Deck-Bundle', extensions: ['vddeck'] }]
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      filePath = picked.filePath;
    }
    if (!/\.(vddeck|json)$/i.test(filePath)) return { ok: false, error: 'Bitte eine .vddeck-Datei wählen.' };
    try {
      fs.writeFileSync(filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
      addLog('success', `Deck-Bundle exportiert: ${filePath} (${bundle.signed ? 'signiert' : 'unsigniert'}).`);
      return {
        ok: true,
        path: filePath,
        name: bundle.name,
        hash: bundle.integrity.hash,
        signed: bundle.signed,
        unsigned: bundle.unsigned,
        pages: bundle.deck.pages.length,
        buttons: bundle.deck.pages.reduce((sum, page) => sum + page.buttons.length, 0)
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('deck:importBundle', async (event, payload = {}) => {
    let text = typeof payload.text === 'string' ? payload.text : '';
    let filePath = String(payload.path || '');
    if (!text) {
      if (!filePath) {
        const picked = await dialog.showOpenDialog(mainWindow, {
          title: 'Deck-Bundle importieren',
          properties: ['openFile'],
          filters: [{ name: 'Vita-Deck-Bundle', extensions: ['vddeck', 'json'] }]
        });
        if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
        filePath = picked.filePaths[0];
      }
      try {
        text = fs.readFileSync(filePath, 'utf8');
      } catch (error) {
        return { ok: false, error: `Bundle nicht lesbar: ${error.message}` };
      }
    }
    const result = readDeckBundle(text);
    if (!result.ok) {
      addLog('warn', `Deck-Bundle abgelehnt: ${result.error || 'unbekannt'}`);
      return result;
    }
    const deck = cleanDeck(result.deck);
    const buttons = deck.pages.reduce((sum, page) => sum + page.buttons.length, 0);
    addLog('info', `Deck-Bundle geprüft: ${result.name || path.basename(filePath || 'Bundle')} · Seite ${result.signatureStatus}.`);
    return {
      ok: true,
      requiresConfirm: true,
      deck,
      name: result.name,
      hash: result.hash,
      hashOk: result.hashOk,
      signed: result.signed,
      unsigned: result.unsigned,
      signatureStatus: result.signatureStatus,
      exportedAt: result.exportedAt,
      file: filePath ? path.basename(filePath) : '',
      preview: { pages: deck.pages.length, buttons, pageNames: deck.pages.slice(0, 8).map((page) => page.name) }
    };
  });

  ipcMain.handle('app:openDataDir', async () => {
    await shell.openPath(app.getPath('userData'));
    return { ok: true };
  });
  ipcMain.handle('app:openVpk', async () => {
    const file = vpkPath();
    if (fs.existsSync(file)) {
      shell.showItemInFolder(file);
      return { ok: true };
    }
    addLog('warn', 'VPK noch nicht gebaut.');
    return { ok: false, error: 'VPK noch nicht gebaut. Zuerst „build:vita“ ausführen.' };
  });
  ipcMain.handle('app:openLog', async () => {
    const file = logFile();
    if (fs.existsSync(file)) await shell.openPath(file);
    return { ok: true };
  });
  ipcMain.handle('app:openDashboard', async () => {
    const pin = store.get().server.pin;
    const port = bridge.port || store.get().server.port;
    const url = `http://127.0.0.1:${port}/dashboard?pin=${encodeURIComponent(pin)}`;
    try {
      await shell.openExternal(url);
      addLog('info', 'Web-Dashboard im Browser geöffnet.');
      return { ok: true, url };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('app:openGallery', async () => {
    const pin = store.get().server.pin;
    const port = bridge.port || store.get().server.port;
    const url = `http://127.0.0.1:${port}/gallery?pin=${encodeURIComponent(pin)}`;
    try {
      await shell.openExternal(url);
      addLog('info', 'Deck-Galerie im Browser geöffnet.');
      return { ok: true, url };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('app:exportStreamDeckPlugin', async () => {
    const source = path.join(__dirname, '..', 'assets', 'streamdeck', 'VitaDeck.streamDeckPlugin');
    if (!fs.existsSync(source)) return { ok: false, error: 'Stream-Deck-Plugin fehlt im Paket.' };
    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Stream-Deck-Plugin speichern',
      defaultPath: 'VitaDeck.streamDeckPlugin',
      filters: [{ name: 'Stream Deck Plugin', extensions: ['streamDeckPlugin'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      fs.copyFileSync(source, picked.filePath);
      shell.showItemInFolder(picked.filePath);
      addLog('success', `Stream-Deck-Plugin gespeichert: ${picked.filePath}`);
      return { ok: true, file: picked.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('app:checkUpdate', () => checkForUpdates(true));
  ipcMain.handle('app:downloadUpdate', async () => {
    if (!autoUpdater) return { ok: false, error: 'Updater nicht verfügbar.' };
    try {
      const verified = await verifyUpdateFeed(store.get());
      if (!verified.ok) return { ok: false, error: verified.error };
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('app:downloadPortable', () => downloadUpdatePackage());
  ipcMain.handle('update:downloadPortable', () => downloadUpdatePackage());
  ipcMain.handle('update:installPortable', () => installPortableUpdate());
  ipcMain.handle('update:rollback', () => rollbackPortableUpdate());
  ipcMain.handle('update:portableStatus', () => {
    const guard = portableUpdateGuard();
    return {
      ok: true,
      portable: guard.portable,
      packaged: guard.packaged,
      exeInside: guard.exeInside,
      exe: guard.exe,
      signatureRequired: store.get().ui.requireUpdateSignature !== false,
      update: portableUpdate.file
        ? {
          name: portableUpdate.name,
          path: portableUpdate.file,
          at: portableUpdate.at,
          sha512: portableUpdate.sha512,
          signatureRequired: portableUpdate.signatureRequired === true,
          signatureVerified: portableUpdate.signatureVerified === true
        }
        : null,
      rollbackAvailable: Boolean(guard.exe) && fs.existsSync(`${guard.exe}.old`),
      version: APP_VERSION
    };
  });
  ipcMain.handle('app:installUpdate', () => {
    if (!autoUpdater) return { ok: false, error: 'Updater nicht verfügbar.' };
    setTimeout(() => autoUpdater.quitAndInstall(false, true), 200);
    return { ok: true };
  });
  ipcMain.handle('app:installRollback', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Vorherige Vita-Deck-Version installieren',
      properties: ['openFile'],
      filters: [{ name: 'Vita Deck Setup', extensions: ['exe'] }]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      const child = spawn(result.filePaths[0], [], { detached: true, stdio: 'ignore' });
      child.unref();
      addLog('warn', `Rollback-Installer gestartet: ${result.filePaths[0]}.`);
      return { ok: true, path: result.filePaths[0] };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('app:setAutostart', (event, enabled) => {
    const value = enabled === true;
    try {
      app.setLoginItemSettings(autostartOptions(value));
      store.patch({ ui: { autostartApp: value } });
      addLog('info', value ? 'Autostart aktiviert.' : 'Autostart deaktiviert.');
      return { ok: true, enabled: value };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('log:list', () => logs.slice(-1000));
  ipcMain.handle('log:query', (event, filter = {}) => {
    const search = String(filter.search || '').toLowerCase();
    const type = String(filter.type || '');
    const from = Number(filter.from) || 0;
    const to = Number(filter.to) || 0;
    return logs.filter((entry) => {
      if (type && entry.type !== type) return false;
      if (from && entry.at < from) return false;
      if (to && entry.at > to) return false;
      if (search && !`${entry.message} ${entry.device || ''} ${entry.action || ''}`.toLowerCase().includes(search)) return false;
      return true;
    }).slice(-1000);
  });
  ipcMain.handle('log:export', async (event, format = 'txt') => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Protokoll exportieren',
      defaultPath: path.join(app.getPath('documents'), `vita-deck-log-${new Date().toISOString().slice(0, 10)}.${format === 'csv' ? 'csv' : 'txt'}`),
      filters: format === 'csv'
        ? [{ name: 'CSV', extensions: ['csv'] }]
        : [{ name: 'Text', extensions: ['txt'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      let text = '';
      if (format === 'csv') {
        text = 'Zeit;Typ;Gerät;Aktion;Meldung\n' + logs.map((entry) => [
          csvCell(new Date(entry.at).toISOString()),
          csvCell(entry.type),
          csvCell(entry.device || ''),
          csvCell(entry.action || ''),
          csvCell(entry.message)
        ].join(';')).join('\n') + '\n';
      } else {
        text = logs.map((entry) => `${new Date(entry.at).toISOString()} [${entry.type}] ${entry.message}`).join('\n') + '\n';
      }
      fs.writeFileSync(result.filePath, redactText(text, store.get()), 'utf8');
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('log:clear', () => {
    logs.length = 0;
    try { fs.writeFileSync(logFile(), '', 'utf8'); } catch (error) { /* egal */ }
    try { fs.writeFileSync(logJsonlFile(), '', 'utf8'); } catch (error) { /* egal */ }
    return { ok: true };
  });
  ipcMain.handle('window:minimize', () => {
    if (mainWindow) mainWindow.minimize();
    return { ok: true };
  });
}

app.whenReady().then(async () => {
  if (process.platform === 'win32' && !ISOLATED_TEST) {
    try { app.setAppUserModelId('com.freakitout.vitadeck'); } catch (error) { /* optional */ }
  }
  store = new ConfigStore(app.getPath('userData'), {
    encrypt: encryptToken,
    decrypt: decryptToken,
    auditKey: loadAuditKey()
  });
  store.load();
  store.setBackupKey(loadBackupKey());
  scrubLogFiles();

  plugins = new PluginHost({
    dir: path.join(app.getPath('userData'), 'plugins'),
    catalogDir: store.get().ui.pluginCatalogDir || path.join(app.getPath('userData'), 'plugin-catalog'),
    log: addLog,
    disabled: store.get().ui.disabledPlugins,
    trustedPublishers: () => store.get().ui.trustedPublishers,
    allowUnsigned: () => store.get().ui.pluginsAllowUnsigned === true,
    consent: () => store.get().ui.pluginConsent,
    onConsent: (id, record) => {
      const key = String(id || '').trim().toLowerCase();
      if (!key) return;
      const consent = { ...((store.get().ui && store.get().ui.pluginConsent) || {}) };
      if (record === null) delete consent[key];
      else consent[key] = record;
      store.patch({ ui: { pluginConsent: consent } });
    },
    actionTimeout: 5000,
    onChange: (disabled) => {
      try {
        store.patch({ ui: { disabledPlugins: disabled } });
      } catch (error) {
        addLog('warn', `Plugin-Status konnte nicht gespeichert werden: ${error.message}`);
      }
    }
  });
  await plugins.load();

  icons = new IconService({
    dir: path.join(app.getPath('userData'), 'icons'),
    log: addLog
  });

  const obsConfig = store.get().obs || {};
  obs = new ObsClient({
    enabled: obsConfig.enabled === true,
    url: obsConfig.url,
    password: obsConfig.password,
    sceneMap: obsConfig.sceneMap,
    log: (level, message) => addLog(level, message),
    onStatus: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('obs:status', status);
    }
  });

  bridge = new DeckBridge({
    getConfig: () => store.get(),
    galleryDir: path.join(app.getPath('userData'), 'deck-gallery'),
    plugins,
    icons,
    obs,
    onActionState: updateTaskbarProgress,
    onActivity: (activity) => {
      if (!obs) return;
      obs.applyActivity(activity && activity.key).catch((error) => {
        addLog('warn', `OBS-Szene: ${error.message}`);
      });
    },
    onLoadouts: writeLoadoutCache,
    onPair: (device) => {
      const saved = store.addDevice(device);
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('devices:changed');
      return saved;
    },
    onDeviceAction: (id, entry) => store.recordDeviceAction(id, entry),
    onGroupSave: (group) => store.saveDeviceGroup(group),
    onGroupDelete: (id) => store.deleteDeviceGroup(id),
    onWebhookQueueChange: (queue) => store.patch({ ui: { webhookQueue: queue } }),
    onPairApprove: (info) => new Promise((resolve) => {
      pairRequestSeq += 1;
      const id = `pair_${pairRequestSeq}`;
      const timeout = setTimeout(() => {
        if (!pendingPairRequests.has(id)) return;
        pendingPairRequests.delete(id);
        resolve(false);
      }, 45000);
      pendingPairRequests.set(id, {
        info,
        resolve: (value) => {
          clearTimeout(timeout);
          pendingPairRequests.delete(id);
          resolve(value === true);
        }
      });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pair:request', {
          id,
          ip: info.ip,
          name: info.name,
          consoleId: info.consoleId || ''
        });
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      } else {
        clearTimeout(timeout);
        pendingPairRequests.delete(id);
        resolve(false);
      }
    }),
    onVitaLog: (payload) => {
      try {
        const dir = path.join(app.getPath('userData'), 'logs');
        fs.mkdirSync(dir, { recursive: true });
        const stamp = new Date(payload.at || Date.now()).toISOString().replace(/[:.]/g, '-');
        const base = String(payload.name || 'vita.log').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 60);
        const file = path.join(dir, `vita-${stamp}-${base}`);
        fs.writeFileSync(file, scrubSecretText(payload.body.toString('utf8')), 'utf8');
        return path.basename(file);
      } catch (error) {
        return '';
      }
    },
    onDeviceSeen: (id, meta) => store.touchDevice(id, meta),
    onDeviceRemove: (id) => store.removeDevice(id),
    onDeckChange: (deck) => store.patch({ deck }),
    onCharacter: (value) => store.patch({ ui: { character: value } }),
    onProfileAction: (id) => {
      const profile = (store.get().profiles || []).find((entry) => entry && entry.id === String(id));
      if (!profile) return { ok: false, error: 'Profil nicht gefunden.' };
      store.patch({ activeProfile: profile.id });
      addLog('info', `Profil per Automation gewechselt: ${profile.name || profile.id}`);
      return { ok: true, id: profile.id };
    },
    onPairAudit: (entry) => store.addPairAudit(entry),
    onNotice: (event) => {
      if (!event) return;
      notify(event.title || 'Vita Deck', event.body || '', event.type === 'action' ? 'error' : 'info');
      addLog('info', `Benachrichtigung: ${event.title || event.type || 'Ereignis'}${event.body ? ` - ${event.body}` : ''}`);
    },
    log: addLog
  });
  bridge.lastLoadouts = readLoadoutCache();

  // Action-Audits in die Hashkette übernehmen, ohne die Bridge zu verändern.
  const runButtonOriginal = bridge.runButton.bind(bridge);
  bridge.runButton = async (...args) => {
    const button = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const auditData = (result) => ({
      at: (result && result.at) || Date.now(),
      id: String(button.id || '').slice(0, 48),
      label: String(button.label || '').slice(0, 40),
      op: String(button.op || '').slice(0, 24),
      ok: !result || result.ok !== false,
      tookMs: Number(result && result.tookMs) || 0
    });
    try {
      const result = await runButtonOriginal(...args);
      try { store.appendAudit('action', auditData(result)); } catch (error) { /* Audit optional */ }
      return result;
    } catch (error) {
      try {
        store.appendAudit('action', {
          ...auditData(null),
          error: String((error && error.message) || error || '').slice(0, 160)
        });
      } catch (auditError) { /* Audit optional */ }
      throw error;
    }
  };

  let vitaWatchdogNotified = false;
  setInterval(() => {
    try {
      if (!bridge || !bridge.clients || bridge.clients.size === 0) return;
      const client = bridge.latestClient();
      const online = client && client.lastSeen && Date.now() - client.lastSeen < 90000;
      if (online) { vitaWatchdogNotified = false; return; }
      if (vitaWatchdogNotified) return;
      vitaWatchdogNotified = true;
      notify('Vita offline', 'Die Vita hat sich seit über 90 Sekunden nicht gemeldet.');
      addLog('warn', 'Watchdog: Vita offline.');
    } catch (error) { /* Watchdog ist optional. */ }
  }, 120000).unref();

  try {
    globalShortcut.register('Control+Alt+P', () => {
      bridge.runButton({ id: 'hotkey_postmaster', label: 'Poststelle', op: 'collect-postmaster', target: '', confirm: false }, 'Hotkey').catch(() => {});
    });
    globalShortcut.register('Control+Alt+Right', () => bridge.remoteControl(0x800));
    globalShortcut.register('Control+Alt+Left', () => bridge.remoteControl(0x400));
    globalShortcut.register('Control+Alt+D', () => {
      showMainWindow();
      if (mainWindow) mainWindow.webContents.send('app:navigate', 'deck');
    });
  } catch (error) { /* Hotkeys sind optional. */ }

  addLog('info', `${APP_NAME} ${APP_VERSION} gestartet.`);

  try {
    app.setLoginItemSettings(autostartOptions(store.get().ui.autostartApp === true));
  } catch (error) {
    addLog('warn', `Autostart konnte nicht gesetzt werden: ${error.message}`);
  }

  registerIpc();

  try {
    const dir = path.join(app.getPath('userData'), 'custom-icons');
    fs.mkdirSync(dir, { recursive: true });
    for (const file of fs.readdirSync(dir)) {
      const match = file.match(/^(\d{1,20})\.png$/i);
      if (!match) continue;
      bridge.registerItemIcon(match[1], path.join(dir, file));
    }
    addLog('info', 'Eigene Tasten-Icons geladen.');
  } catch (error) {
    addLog('warn', `Eigene Tasten-Icons konnten nicht geladen werden: ${error.message}`);
  }

  if (store.get().server.autoStart !== false) {
    bridge.start();
  } else {
    addLog('info', 'Brücke nicht automatisch gestartet (Einstellung).');
  }
  startScheduler();

  if (store.get().obs.enabled && !ISOLATED_TEST) obs.connect();

  await createWindow();
  createTray();
  setupJumpList();
  runLaunchIntent(launchIntent(process.argv));
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

app.on('second-instance', (event, argv) => {
  showMainWindow();
  runLaunchIntent(launchIntent(argv));
});

app.on('before-quit', () => {
  isQuitting = true;
  if (obs) obs.stop();
  if (bridge) bridge.stop();
  if (tray) {
    try { tray.destroy(); } catch (error) { /* egal */ }
    tray = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
