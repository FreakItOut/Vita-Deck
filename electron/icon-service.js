'use strict';

// Lädt Bungie-Icon-PNGs aus Manifest-Pfaden und cached sie lokal.
// Die Pfade stammen aus dem Destiny-2-Tool (Inventar, Händler, Godrolls).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ICON_HOST = 'https://www.bungie.net';
const ICON_PREFIX = '/common/destiny2_content/icons/';

function cleanIconPath(value) {
  let text = String(value == null ? '' : value).trim();
  if (/^https?:\/\/www\.bungie\.net\//i.test(text)) text = text.replace(/^https?:\/\/www\.bungie\.net/i, '');
  if (!text.startsWith(ICON_PREFIX)) return '';
  if (!/^\/common\/destiny2_content\/icons\/[A-Za-z0-9_./-]+\.png$/i.test(text)) return '';
  if (text.includes('..')) return '';
  return text;
}

class IconService {
  constructor(options = {}) {
    this.dir = typeof options.dir === 'string' ? options.dir : '';
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.pending = new Map();
    this.memory = new Map();
  }

  ensureDir() {
    if (!this.dir) return false;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      return true;
    } catch (error) {
      return false;
    }
  }

  key(iconPath) {
    return crypto.createHash('sha1').update(iconPath).digest('hex').slice(0, 24);
  }

  file(iconPath) {
    return path.join(this.dir, `${this.key(iconPath)}.png`);
  }

  async get(iconPath) {
    const clean = cleanIconPath(iconPath);
    if (!clean || !this.ensureDir()) return null;
    const file = this.file(clean);
    if (fs.existsSync(file)) {
      try {
        const buffer = fs.readFileSync(file);
        if (buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50) return buffer;
      } catch (error) { /* neu laden */ }
    }
    if (this.pending.has(clean)) return this.pending.get(clean);
    const promise = (async () => {
      try {
        const response = await fetch(`${ICON_HOST}${clean}`, {
          headers: {
            'User-Agent': 'VitaDeck/3.0 (+https://github.com/FreakItOut/vita-deck)',
            'Accept': 'image/png'
          },
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50) throw new Error('keine PNG-Antwort');
        fs.writeFileSync(file, buffer);
        this.log('info', `Bungie-Icon geladen: ${clean} (${buffer.length} Bytes).`);
        return buffer;
      } catch (error) {
        this.log('warn', `Bungie-Icon fehlgeschlagen: ${clean} (${error.message}).`);
        return null;
      } finally {
        this.pending.delete(clean);
      }
    })();
    this.pending.set(clean, promise);
    return promise;
  }

  async dataUrl(iconPath) {
    const buffer = await this.get(iconPath);
    if (!buffer) return '';
    return `data:image/png;base64,${buffer.toString('base64')}`;
  }

  clear() {
    if (!this.dir) return 0;
    let removed = 0;
    try {
      for (const name of fs.readdirSync(this.dir)) {
        if (!/\.png$/i.test(name)) continue;
        try {
          fs.unlinkSync(path.join(this.dir, name));
          removed++;
        } catch (error) { /* ignorieren */ }
      }
    } catch (error) { /* leer */ }
    return removed;
  }
}

module.exports = { IconService, cleanIconPath };
