'use strict';

/*
 * Vita3K-Smoke-Test ohne echte Vita.
 *
 *   node tools/vita3k-smoke.js [--vpk dist/VitaDeck.vpk] [--port 7374] [--pin 123456]
 *
 * Ohne --port/--pin nutzt der Test das aktive Profil der emulierten Vita
 * und richtet es auf den lokalen Testserver aus.
 *
 * Startet Testserver + Vita3K, wartet auf das Deck und prüft
 * Befehlspalette, Buchstaben-Tastatur und Screenshot-Galerie über die
 * Remote-Schnittstelle. Screenshots werden als Beleg gespeichert; ein
 * Pixelvergleich findet nicht statt, weil Vita3K-Vulkan-Captures je nach
 * Treiber schwarz ankommen.
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const os = require('node:os');

function hostIpv4() {
  const interfaces = os.networkInterfaces();
  let fallback = '';
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (!entry || entry.family !== 'IPv4' || entry.internal) continue;
      if (!fallback) fallback = entry.address;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) return entry.address;
    }
  }
  return fallback || '127.0.0.1';
}

function vitaHome() {
  if (process.env.VITA3K_HOME) return process.env.VITA3K_HOME;
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'Vita3K', 'Vita3K');
}

function readSettingsFile(file) {
  const values = {};
  if (!fs.existsSync(file)) return values;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([a-z_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

/* Passt das gespeicherte Vita3K-Profil an den Testserver an, damit die
 * emulierte Vita ohne manuelle Einrichtung koppelt. */
function prepareVita3kProfile(port, pin, host) {
  const dir = path.join(vitaHome(), 'ux0', 'data', 'vitadeck');
  fs.mkdirSync(dir, { recursive: true });
  let profile = 1;
  const profileFile = path.join(dir, 'profile.txt');
  if (fs.existsSync(profileFile)) {
    const parsed = Number(fs.readFileSync(profileFile, 'utf8').trim());
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 3) profile = parsed;
  }
  const settingsFile = path.join(dir, profile === 1 ? 'settings.txt' : `settings-${profile}.txt`);
  const values = readSettingsFile(settingsFile);
  values.ip = host;
  values.port = String(port);
  values.pin = pin;
  delete values.device_id;
  delete values.device_token;
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  fs.writeFileSync(settingsFile, `${lines.join('\n')}\n`, 'utf8');
  return { dir, profile, settingsFile, host };
}

const PORT = Number(argValue('--port', '0')) || 0;
const PIN = String(argValue('--pin', '') || '');
let DEBUG = 0;
const VPK = path.resolve(root, argValue('--vpk', 'dist/VitaDeck.vpk'));
const VITA3K = argValue('--vita3k',
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Vita3K', 'Vita3K.exe'));
const outDir = path.join(root, 'build', 'hardware');
const reportPath = path.join(outDir, 'vita3k-smoke.json');

const checks = [];
const children = [];

function pass(name, detail) {
  checks.push({ name, ok: true, detail: detail || '' });
  console.log(`  OK  ${name}${detail ? ` (${detail})` : ''}`);
}

function fail(name, detail) {
  checks.push({ name, ok: false, detail: detail || '' });
  console.log(`  !!  ${name}${detail ? ` (${detail})` : ''}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getJson(url, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (error) { json = null; }
    return { status: response.status, json };
  } catch (error) {
    return { status: 0, json: null, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function waitFor(label, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await getJson(`http://127.0.0.1:${DEBUG}/test/state`);
    const state = last && last.json ? last.json.vitaState : null;
    if (state && predicate(state)) return state;
    await sleep(700);
  }
  return last && last.json ? last.json.vitaState : null;
}

async function remote(key) {
  await getJson(`http://127.0.0.1:${DEBUG}/test/remote?key=${encodeURIComponent(key)}`);
}

function stopAll() {
  for (const child of children) {
    if (child && !child.killed) {
      try { child.kill(); } catch (error) { /* ignorieren */ }
    }
  }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  if (!fs.existsSync(VPK)) {
    throw new Error(`VPK fehlt: ${VPK}`);
  }
  if (!fs.existsSync(VITA3K)) {
    throw new Error(`Vita3K nicht gefunden: ${VITA3K}`);
  }

  const vitaDir = path.join(vitaHome(), 'ux0', 'data', 'vitadeck');
  let activeProfile = 1;
  const profileFile = path.join(vitaDir, 'profile.txt');
  if (fs.existsSync(profileFile)) {
    const parsed = Number(fs.readFileSync(profileFile, 'utf8').trim());
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 3) activeProfile = parsed;
  }
  const activeSettings = path.join(vitaDir, activeProfile === 1 ? 'settings.txt' : `settings-${activeProfile}.txt`);
  const existing = readSettingsFile(activeSettings);
  const port = PORT || Number(existing.port) || 7374;
  const pin = PIN || existing.pin || '123456';
  const host = argValue('--host', '') || hostIpv4();
  DEBUG = port + 1000;
  prepareVita3kProfile(port, pin, host);

  const server = spawn(process.execPath, [
    path.join(__dirname, 'vita3k-test-server.js'),
    '--port', String(port),
    '--pin', pin
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(server);

  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const ping = await getJson(`http://127.0.0.1:${port}/api/ping`);
    if (ping.status === 200) { ready = true; break; }
    await sleep(300);
  }
  if (!ready) throw new Error('Testserver wurde nicht bereit.');
  pass('Testserver bereit', `Port ${port} · Profil ${activeProfile} · ${host}`);

  const game = spawn(VITA3K, ['--frontend', 'sdl', VPK], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  children.push(game);
  const gameLog = [];
  let gameExited = false;
  game.stdout.on('data', (chunk) => gameLog.push(chunk.toString('utf8')));
  game.stderr.on('data', (chunk) => gameLog.push(chunk.toString('utf8')));
  game.on('exit', (code) => {
    gameExited = true;
    if (code) fail('Vita3K beendet', `Code ${code}: ${gameLog.join('').slice(-400)}`);
  });

  let booted = null;
  const bootDeadline = Date.now() + 180000;
  while (Date.now() < bootDeadline && !gameExited) {
    const state = await waitFor('boot', (entry) => Number(entry.page) >= 1 && Number(entry.pages) >= 1, 2500);
    if (state && Number(state.page) >= 1) { booted = state; break; }
  }
  if (booted) {
    pass('Vita Deck gestartet', `Seite ${booted.page}/${booted.pages}`);
  } else {
    fail('Vita Deck nicht gestartet');
    return;
  }

  await remote('palette');
  const palette = await waitFor('palette', (state) => state.overlay === 'palette', 15000);
  if (palette) pass('Befehlspalette geöffnet', `${palette.paletteCount} Befehle`);
  else fail('Befehlspalette nicht geöffnet');

  await remote('start');
  const keys = await waitFor('keys', (state) => state.overlay === 'keys', 12000);
  if (keys) pass('Buchstaben-Tastatur geöffnet');
  else fail('Buchstaben-Tastatur nicht geöffnet');

  await remote('circle');
  const back = await waitFor('palette-back', (state) => state.overlay === 'palette', 12000);
  if (back) pass('Buchstaben-Tastatur geschlossen');
  else fail('Buchstaben-Tastatur nicht geschlossen');

  await remote('circle');
  const closed = await waitFor('palette-closed', (state) => state.overlay !== 'palette', 12000);
  if (closed) pass('Befehlspalette geschlossen');
  else fail('Befehlspalette nicht geschlossen');

  await remote('gallery');
  const gallery = await waitFor('gallery', (state) => state.overlay === 'gallery', 12000);
  if (gallery) pass('Screenshot-Galerie geöffnet');
  else fail('Screenshot-Galerie nicht geöffnet');

  await remote('circle');
  const galleryClosed = await waitFor('gallery-closed', (state) => state.overlay !== 'gallery', 12000);
  if (galleryClosed) pass('Screenshot-Galerie geschlossen');
  else fail('Screenshot-Galerie nicht geschlossen');

  await remote('r1');
  const pageTwoState = await waitFor('page-two', (state) => Number(state.page) === 2, 10000);

  const configBefore = await getJson(`http://127.0.0.1:${DEBUG}/test/config`);
  const pagesBefore = configBefore.json && Array.isArray(configBefore.json.pages) ? configBefore.json.pages : [];
  const currentPage = pageTwoState ? Number(pageTwoState.page) || 1 : 1;
  const moveIndex = Math.min(pagesBefore.length - 1, Math.max(0, currentPage - 1));
  await getJson(`http://127.0.0.1:${DEBUG}/test/touch?x=800&y=510`);
  const pagesState = await waitFor('pages', (state) => state.overlay === 'pages', 10000);
  if (pagesState) pass('Seiten-Overlay geöffnet');
  else fail('Seiten-Overlay nicht geöffnet');
  if (pagesState && moveIndex > 0) {
    await remote('l1');
    await waitFor('pages-closed', (state) => state.overlay !== 'pages', 10000);
    let pagesAfter = [];
    let moved = false;
    const moveDeadline = Date.now() + 12000;
    while (Date.now() < moveDeadline) {
      const configAfter = await getJson(`http://127.0.0.1:${DEBUG}/test/config`, 8000);
      pagesAfter = configAfter.json && Array.isArray(configAfter.json.pages) ? configAfter.json.pages : [];
      moved = pagesAfter.length === pagesBefore.length &&
        pagesAfter[moveIndex - 1] && pagesAfter[moveIndex - 0] &&
        pagesAfter[moveIndex - 1].id === pagesBefore[moveIndex].id &&
        pagesAfter[moveIndex].id === pagesBefore[moveIndex - 1].id;
      if (moved) break;
      await sleep(600);
    }
    if (moved) pass('Seite per L1 verschoben', `${moveIndex + 1} → ${moveIndex}`);
    else fail('Seite nicht verschoben');
  }
}

main()
  .catch((error) => {
    fail('Ausführung', error.message);
  })
  .finally(async () => {
    stopAll();
    await sleep(1200);
    const failed = checks.filter((entry) => !entry.ok).length;
    const report = {
      ok: failed === 0 && checks.length > 0,
      createdAt: new Date().toISOString(),
      vpk: path.relative(root, VPK),
      vita3k: VITA3K,
      checks
    };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log('');
    if (report.ok) {
      console.log(`Vita3K-Smoke bestanden: ${checks.length}/${checks.length} Prüfungen.`);
    } else {
      console.log(`Vita3K-Smoke fehlgeschlagen: ${failed} Fehler, ${checks.length - failed} OK.`);
    }
    console.log(`Bericht: ${reportPath}`);
    process.exit(report.ok ? 0 : 1);
  });
