'use strict';

/*
 * Ein-Klick-Einrichtung fuer die PS Vita.
 *
 * Nutzt bewusst nur die bereits dokumentierten Wege:
 *   - Vitacompanion auf TCP 1338 (version, quit, promote, launch)
 *   - VitaShell-FTP auf TCP 1337 (anonymous)
 *
 * Die VPK wird lokal entpackt und als Verzeichnis nach
 * ux0:data/vitadeck-install hochgeladen. Vitacompanion installiert es
 * anschliessend mit `promote`.
 */

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { execFile } = require('node:child_process');

const FTP_PORT = 1337;
const COMPANION_PORT = 1338;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tcpProbe(host, port, timeout = 900) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (error) { /* egal */ }
      resolve(ok);
    };
    socket.setTimeout(timeout);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function runCompanion(host, command, timeout = 8000) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port: COMPANION_PORT });
    let text = '';
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (error) { /* egal */ }
      resolve({ ok, text: text.trim() });
    };
    socket.setTimeout(timeout);
    socket.once('connect', () => {
      try { socket.write(`${command}\n`); } catch (error) { finish(false); }
    });
    socket.on('data', (chunk) => {
      text += chunk.toString('utf8');
      if (text.length > 16384) finish(true);
    });
    socket.once('close', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    setTimeout(() => finish(true), Math.min(timeout, 2500));
  });
}

class FtpClient {
  constructor(host, port = FTP_PORT) {
    this.host = host;
    this.port = port;
    this.socket = null;
    this.buffer = '';
    this.lines = [];
    this.responses = [];
    this.waiters = [];
  }

  attachParser() {
    this.socket.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      let index = this.buffer.indexOf('\n');
      while (index >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '');
        this.buffer = this.buffer.slice(index + 1);
        this.lines.push(line);
        if (/^\d{3} /.test(line)) {
          this.responses.push(this.lines.join('\n'));
          this.lines = [];
          this.pump();
        }
        index = this.buffer.indexOf('\n');
      }
    });
  }

  pump() {
    while (this.waiters.length && this.responses.length) {
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      waiter.resolve(this.responses.shift());
    }
  }

  async connect() {
    this.socket = net.createConnection({ host: this.host, port: this.port });
    this.socket.setTimeout(12000);
    this.attachParser();
    await new Promise((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('error', reject);
      this.socket.once('timeout', () => reject(new Error('FTP-Zeitüberschreitung.')));
    });
    const greeting = await this.readResponse();
    if (!/^220/m.test(greeting)) throw new Error(`FTP-Begrüßung fehlt: ${greeting.slice(0, 80)}`);
    await this.command('USER anonymous');
    await this.command('PASS vita@deck');
    await this.command('TYPE I');
  }

  readResponse(timeout = 12000) {
    if (this.responses.length) return Promise.resolve(this.responses.shift());
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve: (value) => { resolve(value); },
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0) this.waiters.splice(index, 1);
          reject(new Error('FTP-Zeitüberschreitung.'));
        }, timeout)
      };
      waiter.resolve = (value) => {
        clearTimeout(waiter.timer);
        resolve(value);
      };
      this.waiters.push(waiter);
    });
  }

  async command(command, timeout = 12000) {
    this.socket.write(`${command}\r\n`);
    const response = await this.readResponse(timeout);
    const code = Number(response.match(/^(\d{3})/m)?.[1] || 0);
    return { code, response };
  }

  async ensureDirectory(remotePath) {
    const parts = String(remotePath || '').split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const result = await this.command(`MKD ${current}`);
      if (result.code && ![257, 250, 550, 521].includes(result.code)) {
        // Manche Server liefern 550 fuer "exists"; alles andere ist ein Hinweis.
      }
    }
  }

  async enterPassive() {
    const result = await this.command('PASV');
    const match = result.response.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
    if (!match) throw new Error('FTP-PASV konnte nicht gelesen werden.');
    const host = `${match[1]}.${match[2]}.${match[3]}.${match[4]}`;
    const port = Number(match[5]) * 256 + Number(match[6]);
    return { host, port };
  }

  async upload(localFile, remoteFile) {
    const remoteDir = path.posix.dirname(remoteFile);
    if (remoteDir && remoteDir !== '.') await this.ensureDirectory(remoteDir);
    const passive = await this.enterPassive();
    const data = net.createConnection({ host: passive.host, port: passive.port });
    await new Promise((resolve, reject) => {
      data.once('connect', resolve);
      data.once('error', reject);
      data.once('timeout', () => reject(new Error('FTP-Datenverbindung Zeitüberschreitung.')));
      data.setTimeout(12000);
    });
    const preliminary = await this.command(`STOR ${remoteFile}`, 12000);
    if (![125, 150, 226].includes(preliminary.code)) {
      data.destroy();
      throw new Error(`FTP-STOR ${remoteFile}: ${preliminary.response.slice(0, 80)}`);
    }
    await new Promise((resolve, reject) => {
      const stream = fs.createReadStream(localFile);
      stream.once('error', reject);
      data.once('error', reject);
      data.once('close', resolve);
      stream.pipe(data);
    });
    await this.readResponse(15000);
  }

  async download(remoteFile) {
    const passive = await this.enterPassive();
    const data = net.createConnection({ host: passive.host, port: passive.port });
    await new Promise((resolve, reject) => {
      data.once('connect', resolve);
      data.once('error', reject);
      data.setTimeout(12000);
      data.once('timeout', () => reject(new Error('FTP-Datenverbindung Zeitüberschreitung.')));
    });
    const preliminary = await this.command(`RETR ${remoteFile}`, 12000);
    if (![125, 150].includes(preliminary.code)) {
      data.destroy();
      return null;
    }
    const chunks = [];
    await new Promise((resolve) => {
      data.on('data', (chunk) => chunks.push(chunk));
      data.once('close', resolve);
      data.once('error', resolve);
    });
    await this.readResponse(15000);
    return Buffer.concat(chunks).toString('utf8');
  }

  async close() {
    try { await this.command('QUIT', 2000); } catch (error) { /* egal */ }
    try { this.socket.destroy(); } catch (error) { /* egal */ }
  }
}

function walkFiles(root) {
  const result = [];
  const stack = [''];
  while (stack.length) {
    const relative = stack.pop();
    const full = path.join(root, relative);
    const entries = fs.readdirSync(full, { withFileTypes: true });
    for (const entry of entries) {
      const next = relative ? path.join(relative, entry.name) : entry.name;
      if (entry.isDirectory()) stack.push(next);
      else if (entry.isFile()) result.push(next);
    }
  }
  return result.sort();
}

function expandVpk(vpkFile) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-vpk-'));
  const zipFile = path.join(target, 'VitaDeck.zip');
  const destination = path.join(target, 'files');
  try {
    fs.copyFileSync(vpkFile, zipFile);
    fs.mkdirSync(destination, { recursive: true });
  } catch (error) {
    fs.rmSync(target, { recursive: true, force: true });
    return Promise.reject(new Error(`VPK konnte nicht vorbereitet werden: ${error.message}`));
  }
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      `Expand-Archive -LiteralPath ${JSON.stringify(zipFile)} -DestinationPath ${JSON.stringify(destination)} -Force`
    ], { timeout: 30000, windowsHide: true }, (error, stdout, stderr) => {
      try { fs.rmSync(zipFile, { force: true }); } catch (cleanupError) { /* egal */ }
      if (error) {
        fs.rmSync(target, { recursive: true, force: true });
        reject(new Error(`VPK konnte nicht entpackt werden: ${stderr || error.message}`));
        return;
      }
      resolve(destination);
    });
  });
}

function mergeSettings(existing, config) {
  const lines = String(existing || '').split(/\r?\n/).filter(Boolean);
  const keep = lines.filter((line) => !/^(ip|port|pin)=/.test(line));
  keep.unshift(`ip=${config.ip}`, `port=${config.port}`, `pin=${config.pin}`);
  return `${keep.join('\n')}\n`;
}

async function setupVita(options = {}) {
  const host = String(options.host || '').trim();
  const vpkFile = String(options.vpkFile || '');
  const config = options.config || {};
  const progress = typeof options.progress === 'function' ? options.progress : () => {};
  const steps = [];
  if (!host || !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return { ok: false, error: 'Bitte eine gültige Vita-IP eintragen.' };
  }
  if (!vpkFile || !fs.existsSync(vpkFile)) {
    return { ok: false, error: 'VPK fehlt. Bitte zuerst die PC-App vollständig installieren.' };
  }

  progress({ step: 'detect', message: 'Prüfe Vita und Vitacompanion …' });
  const companion = await runCompanion(host, 'version', 5000);
  const companionReady = companion.ok && /vitacompanion/i.test(companion.text);
  steps.push({
    ok: companionReady,
    label: 'Vitacompanion',
    detail: companionReady ? companion.text.split(/\r?\n/)[0].slice(0, 80) : 'nicht erreichbar (Port 1338)'
  });

  let ftp = null;
  try {
    ftp = new FtpClient(host);
    await ftp.connect();
    steps.push({ ok: true, label: 'VitaShell-FTP', detail: `Port ${FTP_PORT} verbunden` });
  } catch (error) {
    steps.push({ ok: false, label: 'VitaShell-FTP', detail: error.message });
    return { ok: false, error: `FTP auf Port ${FTP_PORT} nicht erreichbar. VitaShell/FTP auf der Vita starten.`, steps };
  }

  let temp = '';
  try {
    if (companionReady) {
      const quit = await runCompanion(host, 'quit VDEC00001', 5000);
      const quitFailed = /error/i.test(quit.text || '');
      steps.push({
        ok: true,
        label: 'Vita Deck beenden',
        detail: quitFailed ? 'war nicht gestartet' : (quit.text.slice(0, 80) || 'beendet')
      });
      await wait(700);
    }

    progress({ step: 'extract', message: 'Entpacke VPK …' });
    temp = await expandVpk(vpkFile);
    const files = walkFiles(temp);
    progress({ step: 'upload', message: `${files.length} Dateien werden hochgeladen …` });
    let uploaded = 0;
    for (const relative of files) {
      const remote = `ux0:data/vitadeck-install/${relative.split(path.sep).join('/')}`;
      await ftp.upload(path.join(temp, relative), remote);
      uploaded += 1;
      if (uploaded % 4 === 0 || uploaded === files.length) {
        progress({ step: 'upload', message: `${uploaded}/${files.length} Dateien hochgeladen …` });
      }
    }
    steps.push({ ok: true, label: 'Dateien', detail: `${uploaded} Dateien nach ux0:data/vitadeck-install` });

    const existing = await ftp.download('ux0:data/vitadeck/settings.txt');
    const settings = mergeSettings(existing, {
      ip: config.ip || '',
      port: Number(config.port) || 7374,
      pin: config.pin || ''
    });
    const settingsTemp = path.join(temp, 'settings.txt');
    fs.writeFileSync(settingsTemp, settings, 'utf8');
    await ftp.upload(settingsTemp, 'ux0:data/vitadeck/settings.txt');
    steps.push({
      ok: Boolean(config.ip && config.pin),
      label: 'Serverdaten',
      detail: existing ? 'settings.txt aktualisiert, Kopplung erhalten' : 'settings.txt neu angelegt'
    });

    if (companionReady) {
      progress({ step: 'install', message: 'Installiere Vita Deck …' });
      const promote = await runCompanion(host, 'promote ux0:data/vitadeck-install', 20000);
      const promoteOk = /promot|install|ok|success|done/i.test(promote.text) || promote.text === '';
      steps.push({ ok: promoteOk, label: 'Installation', detail: promote.text.slice(0, 120) || 'promote ausgeführt' });
      if (!promoteOk) {
        return { ok: false, error: `Installation meldete: ${promote.text || 'keine Antwort'}`, steps };
      }
      await wait(900);
      const launch = await runCompanion(host, 'launch VDEC00001', 8000);
      steps.push({ ok: launch.ok, label: 'Vita Deck starten', detail: launch.text.slice(0, 80) || 'launch ausgeführt' });
    } else {
      steps.push({
        ok: false,
        label: 'Installation',
        detail: 'Vitacompanion fehlt. Dateien liegen bereit; bitte in VitaShell ux0:data/vitadeck-install installieren.'
      });
    }

    return {
      ok: companionReady,
      host,
      steps,
      warning: companionReady ? '' : 'Vitacompanion 1.10 auf der Vita installieren, damit Installieren und Starten automatisch laufen.'
    };
  } catch (error) {
    return { ok: false, error: error.message, steps };
  } finally {
    try { await ftp.close(); } catch (error) { /* egal */ }
    if (temp) {
      try { fs.rmSync(path.dirname(temp), { recursive: true, force: true }); } catch (error) { /* egal */ }
    }
  }
}

async function detectVita(host) {
  const companion = await runCompanion(host, 'version', 3500);
  const ftp = await tcpProbe(host, FTP_PORT, 1200);
  return {
    ok: ftp || (companion.ok && /vitacompanion/i.test(companion.text)),
    host,
    companion: companion.ok ? companion.text.split(/\r?\n/)[0].slice(0, 80) : '',
    companionReady: companion.ok && /vitacompanion/i.test(companion.text),
    ftp
  };
}

function localSubnets() {
  const result = new Set();
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const parts = entry.address.split('.');
      if (parts.length !== 4) continue;
      result.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
    }
  }
  return [...result];
}

async function discoverVita(timeoutMs = 6000) {
  const subnets = localSubnets();
  const hosts = [];
  for (const subnet of subnets) {
    for (let last = 1; last <= 254; last += 1) hosts.push(`${subnet}.${last}`);
  }
  const found = [];
  const queue = hosts.slice();
  const started = Date.now();
  const workers = Array.from({ length: 48 }, async () => {
    while (queue.length && Date.now() - started < timeoutMs) {
      const host = queue.shift();
      if (!host) return;
      const open = await tcpProbe(host, COMPANION_PORT, 320);
      if (open) {
        const result = await detectVita(host);
        if (result.ok) found.push(result);
      }
      if (Date.now() - started >= timeoutMs) return;
    }
  });
  await Promise.all(workers);
  return found;
}

module.exports = {
  setupVita,
  detectVita,
  discoverVita,
  runCompanion,
  FtpClient,
  FTP_PORT,
  COMPANION_PORT
};
