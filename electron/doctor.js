'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

function command(file, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        text: `${stdout || ''}${stderr || ''}`.trim(),
        error: error ? String(error.message || error) : ''
      });
    });
  });
}

function fileHash(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
  } catch (error) {
    return '';
  }
}

function folderFiles(dir, pattern) {
  try {
    return fs.readdirSync(dir).filter((name) => pattern.test(name));
  } catch (error) {
    return [];
  }
}

async function runDoctor(options = {}) {
  const { store, bridge, app, vpkPath, logFile } = options;
  const config = store.get();
  const checks = [];
  const add = (id, label, status, detail, fix = '') => {
    checks.push({ id, label, status, detail: String(detail || ''), fix });
  };

  add('config', 'Konfiguration', 'ok', `Schema v${config.version}, ${config.profiles.length} Profil(e), ${config.deck.pages.length} Seite(n)`);
  add('bridge', 'Brücke', bridge.running ? 'ok' : 'fail',
    bridge.running ? `${bridge.bindAddress}:${bridge.port} · UDP ${bridge.udp ? 'aktiv' : 'aus'}` : (bridge.error || 'Brücke ist gestoppt.'),
    bridge.running ? '' : 'bridge:start');
  const lan = bridge.status().interfaces || [];
  add('lan', 'LAN-Adresse', lan.length ? 'ok' : 'warn',
    lan.length ? lan.map((entry) => `${entry.address}`).join(', ') : 'Keine LAN-IPv4-Adresse gefunden.',
    lan.length ? '' : 'doctor:network');

  const d2 = config.d2 || {};
  if (!d2.baseUrl) {
    add('d2-url', 'Destiny-2-Adresse', 'fail', 'Keine API-Adresse eingestellt.', 'doctor:connection');
  } else {
    const started = Date.now();
    const diagnosis = await bridge.d2Diagnose(d2.baseUrl, d2.token);
    const latency = Date.now() - started;
    add('d2-health', 'Destiny-2-API', diagnosis.reachable ? 'ok' : 'fail',
      diagnosis.reachable
        ? `${d2.baseUrl} · HTTP ${diagnosis.http || 200} · ${latency} ms`
        : (diagnosis.error || `HTTP ${diagnosis.http || '—'}`),
      diagnosis.reachable ? '' : 'doctor:connection');
    if (diagnosis.reachable && !diagnosis.tokenValid) {
      add('d2-token', 'Destiny-2-Token', 'fail', diagnosis.error || 'Token fehlt oder wurde abgelehnt.', 'doctor:connection');
    } else if (!d2.token) {
      add('d2-token', 'Destiny-2-Token', 'warn', 'Kein Token gespeichert.', 'doctor:connection');
    }
    if (diagnosis.tokenValid) {
      add('d2-version', 'Tool-API', 'ok',
        `API ${diagnosis.apiVersion || '—'} · App ${diagnosis.appVersion || '—'} · ${diagnosis.commands || 0} Befehle · ${diagnosis.readOnly ? 'Nur Lesen' : 'Vollzugriff'}`);
      if (bridge.d2OpenApiDiff) {
        const diff = await bridge.d2OpenApiDiff(d2.baseUrl, d2.token);
        if (!diff.ok && Array.isArray(diff.removed) && diff.removed.length) {
          add('d2-openapi', 'API-Pfade', 'fail',
            `${diff.removed.length} Pfad(e) fehlen: ${diff.removed.slice(0, 3).join(', ')}`, 'doctor:connection');
        } else if (diff.ok) {
          add('d2-openapi', 'API-Pfade', diff.added.length ? 'warn' : 'ok',
            `${diff.count} Pfade${diff.added.length ? ` · ${diff.added.length} neu: ${diff.added.slice(0, 3).join(', ')}` : ' · vollständig'}`,
            diff.added.length ? 'doctor:connection' : '');
        } else {
          add('d2-openapi', 'API-Pfade', 'warn', diff.error || 'OpenAPI nicht lesbar.', '');
        }
      }
    }
    const metrics = bridge.d2Metrics ? bridge.d2Metrics() : null;
    if (metrics && metrics.circuitOpenUntil > Date.now()) {
      add('d2-circuit', 'D2-Schutzschalter', 'warn', `API pausiert bis ${new Date(metrics.circuitOpenUntil).toLocaleTimeString('de-DE')}.`, '');
    }
  }
  const authFailures = bridge.status().authFailures || [];
  if (authFailures.length) {
    add('auth-failures', 'Fehlgeschlagene Anmeldungen', 'warn',
      `${authFailures.length} IP(s) gesperrt: ${authFailures.map((entry) => entry.ip).slice(0, 3).join(', ')}`,
      'doctor:connection');
  }
  if (store && store.recovery) {
    add('config-recovery', 'Konfiguration', 'warn',
      `${store.recovery.usedBackup ? 'Aus Sicherung wiederhergestellt' : 'Zurückgesetzt'}: ${String(store.recovery.error || '').slice(0, 90)}`,
      'doctor:data');
  }

  const devices = config.server.devices || [];
  const latest = bridge.latestClient ? bridge.latestClient() : null;
  add('devices', 'Gekoppelte Geräte', devices.length ? 'ok' : 'warn',
    devices.length
      ? `${devices.length} Gerät(e) · ${devices.filter((device) => device.consoleId).length} mit Konsolen-ID`
      : 'Noch keine Vita gekoppelt.',
    devices.length ? '' : 'doctor:connection');
  add('vita-online', 'Vita-Verbindung', latest ? 'ok' : 'warn',
    latest ? `${latest.ip}${latest.version ? ` · ${latest.version}` : ''} · ${Math.abs(latest.clockSkew || 0)} ms Zeitversatz` : 'Keine Vita gesehen.',
    latest ? '' : 'doctor:connection');
  if (latest && Math.abs(latest.clockSkew || 0) > 120000) {
    add('clock', 'Zeitabgleich', 'warn', `Zeitversatz ${Math.round(Math.abs(latest.clockSkew) / 1000)} s.`, 'doctor:clock');
  } else if (latest) {
    add('clock', 'Zeitabgleich', 'ok', 'Vita und PC liegen innerhalb von zwei Minuten.');
  }
  if (latest && latest.battery != null) {
    add('vita-battery', 'Vita-Akku', latest.battery > 15 || latest.charging ? 'ok' : 'warn',
      `${latest.battery}%${latest.charging ? ' · lädt' : ''} · ${latest.freeRamMb != null ? `${latest.freeRamMb} MB RAM` : 'RAM —'} · ${latest.wifi === false ? 'WLAN getrennt' : 'WLAN verbunden'}`,
      latest.battery > 15 || latest.charging ? '' : 'doctor:connection');
  }

  const vpk = vpkPath();
  if (vpk && fs.existsSync(vpk)) {
    const size = fs.statSync(vpk).size;
    add('vpk', 'VPK', size > 100000 ? 'ok' : 'warn', `${path.basename(vpk)} · ${size} Bytes · ${fileHash(vpk).slice(0, 12)}…`, 'doctor:vpk');
  } else {
    add('vpk', 'VPK', 'fail', 'VPK fehlt. Bitte die PC-App vollständig installieren.', 'doctor:vpk');
  }

  try {
    const stats = fs.statfsSync(app.getPath('userData'));
    const free = Number(stats.bfree) * Number(stats.bsize);
    add('disk', 'Speicherplatz', free > 100 * 1024 * 1024 ? 'ok' : 'warn',
      `${(free / (1024 * 1024 * 1024)).toFixed(1)} GB frei`,
      free > 100 * 1024 * 1024 ? '' : 'doctor:data');
  } catch (error) {
    add('disk', 'Speicherplatz', 'warn', 'Konnte nicht ermittelt werden.', 'doctor:data');
  }

  try {
    fs.mkdirSync(path.dirname(logFile()), { recursive: true });
    fs.accessSync(path.dirname(logFile()), fs.constants.W_OK);
    add('logs', 'Protokoll', 'ok', path.dirname(logFile()), 'doctor:logs');
  } catch (error) {
    add('logs', 'Protokoll', 'fail', 'Log-Verzeichnis nicht schreibbar.', 'doctor:logs');
  }

  const backups = folderFiles(path.join(app.getPath('userData'), 'config-backups'), /^config-.*\.json$/);
  add('backups', 'Konfigurations-Backups', backups.length ? 'ok' : 'warn',
    `${backups.length} Snapshot(s) · ${folderFiles(path.join(app.getPath('userData'), 'deck-backups'), /\.json$/).length} Deck-Sicherung(en)`,
    'doctor:backups');

  const firewall = await command('netsh.exe', ['advfirewall', 'firewall', 'show', 'rule', 'name=Vita Deck'], 6000);
  const firewallExists = /Vita Deck/i.test(firewall.text) && !/No rules match|Keine Regeln|no rules/i.test(firewall.text);
  add('firewall', 'Windows-Firewall', firewallExists ? 'ok' : 'warn',
    firewallExists ? `Regel für TCP ${config.server.port} vorhanden.` : 'Keine Regel „Vita Deck“ gefunden.',
    firewallExists ? '' : 'doctor:firewall');

  if (config.ui && config.ui.updateFeed) {
    add('update-feed', 'Update-Feed', 'ok', config.ui.updateFeed, 'doctor:update');
  } else {
    add('update-feed', 'Update-Feed', 'warn', 'Kein Update-Feed eingestellt.', 'doctor:update');
  }

  const rank = { ok: 0, warn: 1, fail: 2 };
  const status = checks.reduce((worst, check) => (rank[check.status] > rank[worst] ? check.status : worst), 'ok');
  return {
    ok: status !== 'fail',
    status,
    at: Date.now(),
    host: os.hostname(),
    version: config.version,
    checks
  };
}

module.exports = { runDoctor };
