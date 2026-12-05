'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { FtpClient } = require('./vita-setup');

const FILES = [
  ['1', 'ux0:data/vitadeck/settings.txt'],
  ['2', 'ux0:data/vitadeck/settings-2.txt'],
  ['3', 'ux0:data/vitadeck/settings-3.txt']
];

async function exportProfiles(host) {
  if (!host) throw new Error('Vita-IP fehlt.');
  const ftp = new FtpClient(host);
  await ftp.connect();
  try {
    const profiles = [];
    for (const [id, remote] of FILES) {
      try {
        profiles.push({ id: Number(id), content: await ftp.download(remote) });
      } catch (error) {
        profiles.push({ id: Number(id), content: '' });
      }
    }
    let active = 1;
    try {
      active = Number((await ftp.download('ux0:data/vitadeck/profile.txt')).trim()) || 1;
    } catch (error) { /* Standardprofil */ }
    return {
      ok: true,
      json: JSON.stringify({ app: 'Vita Deck', version: 1, exportedAt: Date.now(), active, profiles }, null, 2)
    };
  } finally {
    try { await ftp.close(); } catch (error) { /* egal */ }
  }
}

async function importProfiles(host, data) {
  if (!host) throw new Error('Vita-IP fehlt.');
  let parsed = null;
  try { parsed = JSON.parse(data); } catch (error) { throw new Error('Profildatei ist kein gültiges JSON.'); }
  if (!parsed || parsed.app !== 'Vita Deck' || !Array.isArray(parsed.profiles)) {
    throw new Error('Unbekanntes Profilformat.');
  }
  const temp = path.join(require('node:os').tmpdir(), `vitadeck-profile-${process.pid}.txt`);
  const ftp = new FtpClient(host);
  await ftp.connect();
  let written = 0;
  try {
    for (const entry of parsed.profiles) {
      const id = Number(entry && entry.id);
      if (id < 1 || id > 3 || typeof entry.content !== 'string') continue;
      const remote = FILES.find((item) => Number(item[0]) === id);
      if (!remote) continue;
      fs.writeFileSync(temp, entry.content, 'utf8');
      await ftp.upload(temp, remote[1]);
      written++;
    }
    const active = Math.max(1, Math.min(3, Number(parsed.active) || 1));
    fs.writeFileSync(temp, `${active}\n`, 'utf8');
    await ftp.upload(temp, 'ux0:data/vitadeck/profile.txt');
    return { ok: true, written, active };
  } finally {
    try { fs.unlinkSync(temp); } catch (error) { /* egal */ }
    try { await ftp.close(); } catch (error) { /* egal */ }
  }
}

module.exports = { exportProfiles, importProfiles };
