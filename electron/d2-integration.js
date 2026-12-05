'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function d2ConfigCandidates(appData) {
  const names = [
    "FreakItOut's Destiny 2 Tool",
    'frakitouts-destiny-2-tool',
    "FreakItOut's Destiny 2 Tool Lenastheo Limited Edition",
    'frakitouts-destiny-2-tool-lenastheo'
  ];
  const candidates = names.map((name) => path.join(appData, name, 'config.json'));
  try {
    for (const entry of fs.readdirSync(appData, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/destiny/i.test(entry.name)) continue;
      candidates.push(path.join(appData, entry.name, 'config.json'));
    }
  } catch (error) {
    // Scan ist optional.
  }
  return [...new Set(candidates)].filter((file) => {
    try { return fs.existsSync(file) && fs.statSync(file).isFile(); } catch (error) { return false; }
  });
}

function enableD2Api({ appData, store, log = () => {} }) {
  const files = d2ConfigCandidates(appData);
  if (!files.length) {
    return {
      ok: false,
      error: 'Destiny-2-Tool-Konfiguration nicht gefunden. Bitte den Tool-Pfad prüfen oder die API manuell aktivieren.'
    };
  }
  const file = files[0];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const backup = file.replace(/\.json$/i, '') + `.vitadeck-backup-${Date.now()}.json`;
    fs.copyFileSync(file, backup);
    const integrations = raw.integrations && typeof raw.integrations === 'object' ? raw.integrations : {};
    const localApi = integrations.localApi && typeof integrations.localApi === 'object' ? integrations.localApi : {};
    const token = crypto.randomBytes(24).toString('hex');
    localApi.enabled = true;
    localApi.port = 7331;
    localApi.token = token;
    localApi.tokenEnc = '';
    localApi.allowQueryToken = true;
    if (!Array.isArray(localApi.lanIpAllowlist)) localApi.lanIpAllowlist = [];
    integrations.localApi = localApi;
    raw.integrations = integrations;
    fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
    if (store && typeof store.patch === 'function') {
      store.patch({ d2: { baseUrl: 'http://127.0.0.1:7331', token } });
    }
    log('info', `Destiny-2-API aktiviert: ${file} (Backup: ${path.basename(backup)})`);
    return {
      ok: true,
      file,
      backup,
      token,
      restartRequired: true,
      message: 'Stream-Deck-API aktiviert. Destiny 2 Tool neu starten, danach Verbindung testen.'
    };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = { d2ConfigCandidates, enableD2Api };
