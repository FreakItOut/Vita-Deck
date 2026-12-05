'use strict';

// Vita Deck – Stream-Deck-Plugin ohne externe Abhängigkeiten.
// Verbindet sich mit dem lokalen Stream-Deck-WebSocket und sendet Aktionen
// per HTTP an die Vita-Deck-Brücke.

const net = require('node:net');
const crypto = require('node:crypto');
const http = require('node:http');

function readArgs() {
  const args = {};
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = String(process.argv[i] || '').replace(/^-/, '');
    if (key) args[key] = process.argv[i + 1];
  }
  return args;
}

const args = readArgs();
const port = Number(args.port) || 0;
const pluginUUID = args.pluginUUID || '';
const registerEvent = args.registerEvent || 'registerPlugin';

class StreamDeckSocket {
  constructor() {
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.handshaken = false;
    this.closed = false;
  }

  connect() {
    if (!port) {
      console.error('Stream Deck Port fehlt.');
      return;
    }
    this.socket = net.connect({ host: '127.0.0.1', port }, () => {
      const key = crypto.randomBytes(16).toString('base64');
      this.socket.write(
        'GET / HTTP/1.1\r\n' +
        `Host: 127.0.0.1:${port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${key}\r\n` +
        'Sec-WebSocket-Version: 13\r\n\r\n'
      );
    });
    this.socket.on('data', (chunk) => this.receive(chunk));
    this.socket.on('error', (error) => console.error('WebSocket-Fehler:', error.message));
    this.socket.on('close', () => {
      this.closed = true;
      setTimeout(() => {
        this.closed = false;
        this.buffer = Buffer.alloc(0);
        this.handshaken = false;
        this.connect();
      }, 3000);
    });
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (!this.handshaken) {
      const end = this.buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      const headers = this.buffer.slice(0, end).toString('utf8');
      this.buffer = this.buffer.slice(end + 4);
      if (!/^HTTP\/1\.1 101/i.test(headers)) {
        console.error('WebSocket-Handshake fehlgeschlagen.');
        this.socket.destroy();
        return;
      }
      this.handshaken = true;
      this.sendRaw(JSON.stringify({ event: registerEvent, uuid: pluginUUID }));
    }
    this.parseFrames();
  }

  parseFrames() {
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const high = this.buffer.readUInt32BE(2);
        const low = this.buffer.readUInt32BE(6);
        length = high * 0x100000000 + low;
        offset = 10;
      }
      let mask = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        mask = this.buffer.slice(offset, offset + 4);
        offset += 4;
      }
      if (this.buffer.length < offset + length) return;
      const payload = Buffer.from(this.buffer.slice(offset, offset + length));
      this.buffer = this.buffer.slice(offset + length);
      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      if (opcode === 8) {
        this.socket.end();
        return;
      }
      if (opcode === 9) {
        this.sendFrame(10, payload);
        continue;
      }
      if (opcode === 10) continue;
      if (opcode === 1 || opcode === 0) {
        this.onText(payload.toString('utf8'), fin);
      }
    }
  }

  onText(text, fin) {
    if (!fin) return;
    let message = null;
    try { message = JSON.parse(text); } catch (error) { return; }
    if (message) handleMessage(message);
  }

  sendFrame(opcode, payload) {
    if (!this.socket || !this.handshaken) return;
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    const mask = crypto.randomBytes(4);
    let header = null;
    if (data.length < 126) {
      header = Buffer.alloc(2);
      header[1] = 0x80 | data.length;
    } else if (data.length < 65536) {
      header = Buffer.alloc(4);
      header[1] = 0x80 | 126;
      header.writeUInt16BE(data.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 0x80 | 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(data.length, 6);
    }
    header[0] = 0x80 | opcode;
    const masked = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  sendRaw(text) {
    this.sendFrame(1, Buffer.from(text, 'utf8'));
  }

  send(message) {
    this.sendRaw(JSON.stringify(message));
  }
}

const socket = new StreamDeckSocket();

function sendTitle(context, title) {
  const text = String(title || '').slice(0, 40);
  const entry = contexts.get(context);
  if (entry) {
    if (entry.lastTitle === text) return;
    entry.lastTitle = text;
  }
  socket.send({ event: 'setTitle', context, payload: { title: text, target: 0, state: 0 } });
}

function showAlert(context) {
  socket.send({ event: 'showAlert', context });
  const entry = contexts.get(context);
  if (!entry) return;
  entry.errorUntil = Date.now() + 5000;
  entry.okUntil = 0;
  paintTile(context);
  scheduleStateRefresh(context, 5200);
}

function showOk(context) {
  socket.send({ event: 'showOk', context });
  const entry = contexts.get(context);
  if (!entry) return;
  entry.okUntil = Date.now() + 1500;
  entry.errorUntil = 0;
  paintTile(context);
  scheduleStateRefresh(context, 1700);
}

const REMOTE_L1 = 0x400;
const REMOTE_R1 = 0x800;

function normalizeSteps(value) {
  if (!Array.isArray(value)) return [];
  const steps = [];
  for (const raw of value.slice(0, 8)) {
    if (!raw || typeof raw !== 'object') continue;
    const op = String(raw.op || '').trim().slice(0, 24);
    if (!op) continue;
    steps.push({
      op,
      target: String(raw.target || '').trim().slice(0, 160),
      delayMs: Math.max(0, Math.min(10000, Math.round(Number(raw.delayMs) || 0)))
    });
  }
  return steps;
}

function normalizePage(value) {
  const page = Math.round(Number(value) || 0);
  return page >= 1 && page <= 8 ? page : 0;
}

function normalizeActivityPages(value) {
  const source = value && typeof value === 'object' ? value : {};
  const alias = {
    nightfall: 'nightfall',
    nachtfall: 'nightfall',
    pvp: 'pvp',
    crucible: 'pvp',
    schmelztiegel: 'pvp',
    raid: 'raid',
    other: 'other',
    sonstiges: 'other'
  };
  const pages = { nightfall: 0, pvp: 0, raid: 0, other: 0 };
  for (const [rawKey, rawPage] of Object.entries(source)) {
    const key = alias[String(rawKey || '').toLowerCase()];
    if (!key) continue;
    const page = normalizePage(rawPage);
    if (page) pages[key] = page;
  }
  return pages;
}

function normalizeFlag(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const text = String(value).trim().toLowerCase();
  if (text === 'false' || text === '0' || text === 'off' || text === 'aus' || text === 'nein' || text === 'no') return false;
  if (text === 'true' || text === '1' || text === 'on' || text === 'an' || text === 'ja' || text === 'yes') return true;
  return fallback;
}

function normalizeSettings(settings) {
  const value = settings && typeof settings === 'object' ? settings : {};
  return {
    host: String(value.host || '127.0.0.1').trim().slice(0, 64),
    port: Math.max(1, Math.min(65535, Number(value.port) || 7374)),
    pin: String(value.pin || '').trim().slice(0, 12),
    buttonId: String(value.buttonId || '').trim().slice(0, 80),
    op: String(value.op || 'toast').trim().slice(0, 24),
    target: String(value.target || '').trim().slice(0, 160),
    label: String(value.label || 'Vita Deck').trim().slice(0, 40),
    steps: normalizeSteps(value.steps),
    activityPages: normalizeActivityPages(value.activityPages),
    // Abwärtskompatibel: fehlende Flags bedeuten "an".
    dynamicImage: normalizeFlag(value.dynamicImage, true),
    imageBadge: normalizeFlag(value.imageBadge, true),
    iconData: /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(value.iconData || '')) && String(value.iconData).length < 120000
      ? String(value.iconData)
      : ''
  };
}

function getJson(host, portNumber, path, callback) {
  const request = http.request({
    host,
    port: portNumber,
    path,
    method: 'GET',
    headers: { 'X-Vita-Deck': '1' },
    timeout: 6000
  }, (response) => {
    let text = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => { text += chunk; });
    response.on('end', () => {
      let json = null;
      try { json = JSON.parse(text); } catch (error) { json = null; }
      callback(response.statusCode, json);
    });
  });
  request.on('timeout', () => request.destroy(new Error('Zeitüberschreitung.')));
  request.on('error', () => callback(0, null));
  request.end();
}

const contexts = new Map();
let feedbackTimer = null;
let cooldownTimer = null;
const activitySeen = new Map();
const groupBusy = new Set();

const DEFAULT_TILE_COLOR = '#10131a';
// Gesamtlimit für Multi-Actions: danach wird der Ablauf mit Fehler beendet.
const MULTI_ACTION_DEADLINE_MS = 30000;

// Dedupe über den Inhalt, nicht über die Länge: gleich lange, aber andere
// Icons müssen ein Update auslösen.
function imageKey(value) {
  return crypto.createHash('sha256').update(String(value == null ? '' : value), 'utf8').digest('hex').slice(0, 32);
}

function ensureEntry(context, settings) {
  let entry = contexts.get(context);
  if (!entry) {
    entry = {
      settings: settings || {},
      lastTitle: '',
      lastImageKey: '',
      baseTitle: '',
      tile: null,
      cooldownUntil: 0,
      errorUntil: 0,
      okUntil: 0,
      stateTimer: null
    };
    contexts.set(context, entry);
  } else if (settings) {
    entry.settings = settings;
  }
  return entry;
}

function normalizeColor(value) {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  const stripped = text.replace(/[^#0-9a-f]/gi, '').slice(0, 7);
  return /^#[0-9a-f]{6}$/i.test(stripped) ? stripped : DEFAULT_TILE_COLOR;
}

function escapeXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLabel(value, maxChars, maxLines) {
  const clean = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';
  let truncated = false;
  for (const word of words) {
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
    }
    let rest = word;
    while (rest.length > maxChars && lines.length < maxLines) {
      lines.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
      if (lines.length >= maxLines && rest) truncated = true;
    }
    current = rest;
  }
  if (current && lines.length < maxLines) lines.push(current);
  else if (current) truncated = true;
  const usedChars = lines.join('').replace(/\s/g, '').length;
  const allChars = clean.replace(/\s/g, '').length;
  if (lines.length && (truncated || usedChars < allChars)) {
    const last = lines[lines.length - 1].replace(/\s+$/, '');
    lines[lines.length - 1] = `${last.slice(0, Math.max(1, maxChars - 1))}…`;
  }
  return lines.slice(0, maxLines);
}

function buildTileSvg(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const color = normalizeColor(opts.color);
  const state = String(opts.state || '');
  const countdown = String(opts.countdown || '');
  const badge = String(opts.badge || '').trim().slice(0, 6);
  const progress = String(opts.progress || '').trim().slice(0, 6);
  const subline = String(opts.subline || '').trim().slice(0, 18);
  const lines = wrapLabel(opts.label, countdown ? 12 : 11, 2);
  const fontSize = lines.length > 1 ? 10.5 : 12.5;
  const lineHeight = 12;
  const topOffset = countdown ? 10 : 0;

  const svg = [];
  svg.push('<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">');
  svg.push(`<rect width="72" height="72" rx="10" fill="${color}"/>`);
  svg.push('<rect x="1" y="1" width="70" height="70" rx="9" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>');
  if (state === 'error') {
    svg.push('<rect x="1.5" y="1.5" width="69" height="69" rx="9" fill="none" stroke="#ff5b5b" stroke-width="3"/>');
  } else if (state === 'ok') {
    svg.push('<rect x="1.5" y="1.5" width="69" height="69" rx="9" fill="none" stroke="#48d597" stroke-width="3"/>');
  } else if (state === 'cooldown') {
    svg.push('<rect x="1.5" y="1.5" width="69" height="69" rx="9" fill="none" stroke="#f0b429" stroke-width="3"/>');
  }

  if (badge) {
    const width = Math.max(14, 7 + badge.length * 5.2);
    const x = 72 - width - 4;
    svg.push(`<rect x="${x.toFixed(1)}" y="4" width="${width.toFixed(1)}" height="13" rx="6.5" fill="#f2f3f5"/>`);
    svg.push(`<text x="${(x + width / 2).toFixed(1)}" y="13.4" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="9" font-weight="700" fill="#10131a">${escapeXml(badge)}</text>`);
  }
  if (progress) {
    const width = Math.max(18, 7 + progress.length * 5.2);
    svg.push(`<rect x="4" y="4" width="${width.toFixed(1)}" height="13" rx="6.5" fill="rgba(0,0,0,0.45)" stroke="rgba(255,255,255,0.25)" stroke-width="0.5"/>`);
    svg.push(`<text x="${(4 + width / 2).toFixed(1)}" y="13.4" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="9" font-weight="700" fill="#f2f3f5">${escapeXml(progress)}</text>`);
  }

  if (lines.length) {
    const firstBaseline = 38 - ((lines.length - 1) * lineHeight) / 2 - topOffset;
    lines.forEach((line, index) => {
      svg.push(`<text x="36" y="${(firstBaseline + index * lineHeight).toFixed(1)}" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="${fontSize}" font-weight="600" fill="#f2f3f5">${escapeXml(line)}</text>`);
    });
  } else if (!countdown) {
    svg.push('<text x="36" y="42" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="12" font-weight="600" fill="rgba(242,243,245,0.55)">—</text>');
  }

  if (countdown) {
    svg.push(`<text x="36" y="58" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="16" font-weight="700" fill="#f0b429">${escapeXml(countdown)}</text>`);
  } else if (subline) {
    svg.push(`<text x="36" y="60" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="7.5" fill="rgba(242,243,245,0.72)">${escapeXml(subline)}</text>`);
  }

  if (state === 'ok') {
    svg.push('<circle cx="61" cy="61" r="9" fill="#48d597"/>');
    svg.push('<path d="M56.5 61.5 l3 3 l6 -6" fill="none" stroke="#0b1b12" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>');
  } else if (state === 'error') {
    svg.push('<circle cx="61" cy="61" r="9" fill="#ff5b5b"/>');
    svg.push('<text x="61" y="65.5" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="13" font-weight="700" fill="#2a0b0b">!</text>');
  }

  svg.push('</svg>');
  return svg.join('');
}

function paintTile(context, options) {
  const entry = contexts.get(context);
  if (!entry) return;
  const s = normalizeSettings(entry.settings);
  if (s.iconData) return;
  const opts = options && typeof options === 'object' ? options : {};
  const now = Date.now();
  let state = String(opts.state || '');
  let countdown = String(opts.countdown || '');
  if (!state && entry.cooldownUntil > now) {
    state = 'cooldown';
    countdown = `${Math.max(1, Math.ceil((entry.cooldownUntil - now) / 1000))}s`;
  } else if (!state && entry.errorUntil > now) {
    state = 'error';
  } else if (!state && entry.okUntil > now) {
    state = 'ok';
  }
  const tile = entry.tile || {};
  sendImage(context, tile.color || DEFAULT_TILE_COLOR, tile.label != null ? tile.label : s.label, {
    settings: s,
    dynamic: s.dynamicImage,
    badge: s.imageBadge ? (tile.badge || '') : '',
    progress: opts.progress || '',
    subline: opts.subline || '',
    state,
    countdown
  });
}

function scheduleStateRefresh(context, delay) {
  const entry = contexts.get(context);
  if (!entry) return;
  if (entry.stateTimer) clearTimeout(entry.stateTimer);
  entry.stateTimer = setTimeout(() => {
    entry.stateTimer = null;
    if (!contexts.has(context)) return;
    paintTile(context);
  }, Math.max(250, Number(delay) || 1700));
  if (entry.stateTimer.unref) entry.stateTimer.unref();
}

function cooldownSeconds(entry) {
  return Math.max(1, Math.ceil((entry.cooldownUntil - Date.now()) / 1000));
}

function cooldownTitle(entry, seconds) {
  const s = normalizeSettings(entry.settings);
  const label = (entry.tile && entry.tile.label) || s.label || 'Vita Deck';
  return `${label} · ${seconds}s`;
}

function noteCooldown(context, waitMs) {
  const entry = contexts.get(context);
  if (!entry) return;
  const ms = Math.max(0, Math.min(15 * 60 * 1000, Math.round(Number(waitMs) || 0)));
  if (!ms) return;
  entry.cooldownUntil = Math.max(entry.cooldownUntil || 0, Date.now() + ms);
  entry.errorUntil = 0;
  entry.okUntil = 0;
  ensureCooldownTicker();
  cooldownTick();
}

function noteError(context, ms) {
  const entry = contexts.get(context);
  if (!entry) return;
  entry.errorUntil = Date.now() + Math.max(500, Math.min(60000, Math.round(Number(ms) || 5000)));
  entry.okUntil = 0;
  paintTile(context);
  scheduleStateRefresh(context, 5200);
}

function ensureCooldownTicker() {
  if (cooldownTimer) return;
  cooldownTimer = setInterval(cooldownTick, 1000);
}

function cooldownTick() {
  const now = Date.now();
  let active = false;
  let expired = false;
  for (const [context, entry] of contexts) {
    if (entry.cooldownUntil > now) {
      active = true;
      sendTitle(context, cooldownTitle(entry, cooldownSeconds(entry)));
      paintTile(context);
    } else if (entry.cooldownUntil) {
      entry.cooldownUntil = 0;
      expired = true;
      if (entry.baseTitle) sendTitle(context, entry.baseTitle);
      paintTile(context);
    }
  }
  if (!active && cooldownTimer) {
    clearInterval(cooldownTimer);
    cooldownTimer = null;
  }
  if (expired) setTimeout(refreshFeedback, 250);
}

function startFeedback() {
  if (feedbackTimer) return;
  feedbackTimer = setInterval(refreshFeedback, 5000);
  refreshFeedback();
}

function refreshFeedback() {
  const groups = new Map();
  for (const [context, entry] of contexts) {
    const s = normalizeSettings(entry.settings);
    if (!s.pin) continue;
    const key = `${s.host}:${s.port}:${s.pin}`;
    if (!groups.has(key)) groups.set(key, { key, settings: s, items: [] });
    groups.get(key).items.push({ context, settings: s, entry });
  }
  for (const group of groups.values()) {
    if (groupBusy.has(group.key)) continue;
    groupBusy.add(group.key);
    const query = `pin=${encodeURIComponent(group.settings.pin)}`;
    getJson(group.settings.host, group.settings.port, `/api/status?${query}&wait=0`, (statusCode, status) => {
      const waitMs = cooldownWaitMs(statusCode, status);
      if (waitMs) {
        for (const item of group.items) noteCooldown(item.context, waitMs);
        groupBusy.delete(group.key);
        return;
      }
      if (statusCode !== 200 || !status) {
        for (const item of group.items) noteError(item.context, 6000);
        groupBusy.delete(group.key);
        return;
      }
      try {
        applyActivity(group, status);
      } catch (error) {
        console.error('Aktivitätswechsel fehlgeschlagen:', error.message);
      }
      if (!group.items.some((item) => item.settings.buttonId)) {
        groupBusy.delete(group.key);
        return;
      }
      getJson(group.settings.host, group.settings.port, `/api/config?${query}`, (configStatus, config) => {
        try {
          if (configStatus === 200 && config) {
            updateButtonFeedback(group, config, status);
          } else {
            for (const item of group.items) {
              if (item.settings.buttonId) noteError(item.context, 6000);
            }
          }
        } finally {
          groupBusy.delete(group.key);
        }
      });
    });
  }
}

function cooldownWaitMs(statusCode, json) {
  if (statusCode !== 429 || !json || typeof json !== 'object') return 0;
  const raw = json.waitMs != null
    ? json.waitMs
    : (json.retryAfterMs != null ? json.retryAfterMs : (json.retryAfter != null ? Number(json.retryAfter) * 1000 : 0));
  const ms = Math.round(Number(raw) || 0);
  return Math.max(0, Math.min(15 * 60 * 1000, ms));
}

function badgeForButton(button, status) {
  if (!button) return '';
  const badges = (status && status.badges && typeof status.badges === 'object') ? status.badges : {};
  if (button.badgeKey && badges[button.badgeKey] != null) return String(badges[button.badgeKey]);
  if (button.badgeMode === 'none') return '';
  const cards = (status && status.cards) || {};
  const haystack = `${String(button.label || '')} ${String(button.id || '')}`;
  if (button.op === 'postmaster-counter' || /post/i.test(haystack)) return cards.postmaster != null ? String(cards.postmaster) : '';
  if (button.op === 'checklist' || /checklist/i.test(haystack)) return cards.checklistOpen != null ? String(cards.checklistOpen) : '';
  if (button.op === 'xur' || /xûr|xur/i.test(haystack)) return cards.xurActive ? 'DA' : '';
  return '';
}

function updateButtonFeedback(group, config, status) {
  for (const item of group.items) {
    const s = item.settings;
    const entry = ensureEntry(item.context, s);
    const button = (config.pages || []).flatMap((page) => page.buttons || []).find((candidate) => candidate.id === s.buttonId);
    if (!button) continue;
    const label = String(button.label || s.label).slice(0, 40);
    const badge = badgeForButton(button, status).slice(0, 24);
    entry.tile = {
      color: normalizeColor(button.color || DEFAULT_TILE_COLOR),
      label,
      badge
    };
    entry.baseTitle = badge ? `${label} · ${badge}` : label;
    if (entry.cooldownUntil > Date.now()) {
      sendTitle(item.context, cooldownTitle(entry, cooldownSeconds(entry)));
    } else {
      if (entry.cooldownUntil) entry.cooldownUntil = 0;
      sendTitle(item.context, entry.baseTitle);
    }
    paintTile(item.context);
  }
}

function activityPageFor(items, key) {
  let fallback = 0;
  for (const item of items) {
    const pages = item.settings.activityPages;
    if (!pages) continue;
    if (!fallback && pages.other) fallback = pages.other;
    if (key && pages[key]) return pages[key];
  }
  return fallback;
}

function applyActivity(group, status) {
  const activity = status && status.activity && typeof status.activity === 'object' ? status.activity : null;
  if (!activity) return;
  const key = String(activity.key || '').trim().toLowerCase();
  const seen = activitySeen.get(group.key);
  if (!seen) {
    activitySeen.set(group.key, { key, at: Date.now() });
    while (activitySeen.size > 200) activitySeen.delete(activitySeen.keys().next().value);
    return;
  }
  if (seen.key === key) return;
  seen.key = key;
  seen.at = Date.now();
  if (!key) return;
  const target = activityPageFor(group.items, key);
  if (!target) return;
  navigateToPage(group.settings, target, (ok, message) => {
    if (!ok) console.error(`Aktivitätsseite ${target} nicht erreicht: ${message || 'Fehler'}`);
  });
}

function postRemote(settings, buttons, callback) {
  if (!settings.pin) {
    callback(false, 'PIN fehlt');
    return;
  }
  postJson(settings.host, settings.port, `/api/remote?pin=${encodeURIComponent(settings.pin)}`, { buttons }, (status, json) => {
    const ok = status >= 200 && status < 300 && (!json || json.ok !== false);
    callback(ok, ok ? 'Gesendet' : ((json && (json.error || json.message)) || `Fehler ${status}`));
  });
}

function navigateToPage(settings, page, callback, attempt, lastPage, stalled) {
  const target = normalizePage(page);
  if (!target) {
    callback(false, 'Seite ungültig');
    return;
  }
  const tries = Number(attempt) || 0;
  if (tries > 16) {
    callback(false, 'Zielseite nicht erreicht');
    return;
  }
  const query = `pin=${encodeURIComponent(settings.pin)}`;
  getJson(settings.host, settings.port, `/api/status?${query}&wait=0`, (statusCode, data) => {
    const state = data && data.vitaState;
    if (statusCode !== 200 || !state) {
      callback(false, 'Status nicht verfügbar');
      return;
    }
    const pages = Math.max(1, Math.min(64, Number(state.pages) || 1));
    const current = Math.max(1, Math.min(pages, Number(state.page) || 1));
    if (target > pages) {
      callback(false, `Seite ${target} fehlt (${pages})`);
      return;
    }
    if (current === target) {
      callback(true, `Seite ${target}`);
      return;
    }
    const stall = Number(lastPage) === current ? (Number(stalled) || 0) + 1 : 0;
    if (stall >= 4) {
      callback(false, 'Vita reagiert nicht');
      return;
    }
    const forward = ((target - current + pages) % pages) <= pages / 2;
    postRemote(settings, forward ? REMOTE_R1 : REMOTE_L1, (ok, message) => {
      if (!ok) {
        callback(false, message);
        return;
      }
      setTimeout(() => navigateToPage(settings, target, callback, tries + 1, current, stall), 650);
    });
  });
}

function applyIcon(context, settings) {
  const s = normalizeSettings(settings);
  const entry = contexts.get(context);
  if (!s.iconData) {
    if (entry) entry.lastImageKey = '';
    return false;
  }
  socket.send({
    event: 'setImage',
    context,
    payload: { image: s.iconData, target: 0, state: 0 }
  });
  if (entry) entry.lastImageKey = `icon:${imageKey(s.iconData)}`;
  return true;
}

function sendImage(context, color, label, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const entry = contexts.get(context);
  const s = normalizeSettings(opts.settings || (entry && entry.settings) || {});
  const dynamic = opts.dynamic !== false && s.dynamicImage !== false;
  const safeColor = normalizeColor(color);
  const badge = s.imageBadge === false ? '' : String(opts.badge || '');
  let svg = '';
  if (dynamic) {
    svg = buildTileSvg({
      color: safeColor,
      label,
      badge,
      progress: opts.progress,
      subline: opts.subline,
      state: opts.state,
      countdown: opts.countdown
    });
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" rx="10" fill="${safeColor}"/></svg>`;
  }
  const key = `${dynamic ? 'dyn' : 'plain'}:${imageKey(svg)}`;
  if (entry) {
    if (entry.lastImageKey === key) return;
    entry.lastImageKey = key;
  }
  socket.send({
    event: 'setImage',
    context,
    payload: {
      image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
      target: 0,
      state: 0
    }
  });
}

function postJson(host, portNumber, path, body, callback) {  const data = Buffer.from(JSON.stringify(body), 'utf8');
  const request = http.request({
    host,
    port: portNumber,
    path,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': data.length,
      'X-Vita-Deck': '1'
    },
    timeout: 12000
  }, (response) => {
    let text = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => { text += chunk; });
    response.on('end', () => {
      let json = null;
      try { json = JSON.parse(text); } catch (error) { json = null; }
      callback(response.statusCode, json, text);
    });
  });
  request.on('timeout', () => request.destroy(new Error('Zeitüberschreitung.')));
  request.on('error', (error) => callback(0, null, error.message));
  request.write(data);
  request.end();
}

function showPageOnDial(context, settings) {
  const query = `pin=${encodeURIComponent(settings.pin)}`;
  getJson(settings.host, settings.port, `/api/status?${query}&wait=0`, (status, data) => {
    if (status !== 200 || !data || !data.vitaState) return;
    const state = data.vitaState;
    const name = state.pageName || 'Seite';
    sendTitle(context, `${name} · ${state.page}/${state.pages}`);
  });
}

function noteActionFailure(context, status, json, fallback) {
  const waitMs = cooldownWaitMs(status, json);
  if (waitMs) {
    noteCooldown(context, waitMs);
    return;
  }
  sendTitle(context, (json && (json.error || json.message)) || fallback || `Fehler ${status}`);
  showAlert(context);
}

function trigger(context, settings) {
  const s = normalizeSettings(settings);
  const entry = ensureEntry(context, settings || {});
  if (!entry.tile) entry.tile = { color: DEFAULT_TILE_COLOR, label: s.label, badge: '' };
  entry.errorUntil = 0;
  entry.okUntil = 0;
  if (!s.pin) {
    sendTitle(context, 'PIN fehlt');
    showAlert(context);
    return;
  }
  if (s.steps.length) {
    runSteps(context, s, s.steps);
    return;
  }
  if (s.op === 'page') {
    const page = Math.round(Number(s.target) || 0) + 1;
    sendTitle(context, `Seite ${page}`);
    navigateToPage(s, page, (ok, message) => {
      if (ok) {
        sendTitle(context, message || `Seite ${page}`);
        showOk(context);
        setTimeout(() => showPageOnDial(context, s), 700);
      } else {
        sendTitle(context, message || 'Seitenwechsel fehlgeschlagen');
        showAlert(context);
      }
    });
    return;
  }
  if (s.op === 'view-next' || s.op === 'view-prev') {
    const forward = s.op === 'view-next';
    sendTitle(context, forward ? 'Seite +' : 'Seite −');
    postRemote(s, forward ? REMOTE_R1 : REMOTE_L1, (ok, message) => {
      if (ok) {
        showOk(context);
        setTimeout(() => showPageOnDial(context, s), 700);
      } else {
        sendTitle(context, message || 'Seitenwechsel fehlgeschlagen');
        showAlert(context);
      }
    });
    return;
  }
  const query = `pin=${encodeURIComponent(s.pin)}`;
  const custom = !s.buttonId;
  const path = custom ? `/api/action/custom?${query}` : `/api/action?${query}&async=1`;
  const body = custom
    ? {
        button: {
          id: `streamdeck_${Date.now().toString(36)}`,
          label: s.label,
          op: s.op,
          target: s.target,
          confirm: false
        }
      }
    : { id: s.buttonId, async: true };
  sendTitle(context, 'Sende …');
  postJson(s.host, s.port, path, body, (status, json) => {
    const ok = status >= 200 && status < 300 && (!json || json.ok !== false);
    if (ok) {
      sendTitle(context, (json && json.message) || 'Gesendet');
      showOk(context);
    } else {
      noteActionFailure(context, status, json, `Fehler ${status}`);
    }
  });
}

function actionStep(settings, step, index, callback) {
  const op = String(step.op || '').toLowerCase();
  const query = `pin=${encodeURIComponent(settings.pin)}`;
  if (op === 'button' || op === 'taste' || op === 'id') {
    const id = String(step.target || settings.buttonId || '').trim();
    if (!id) {
      callback(false, 'Tasten-ID fehlt');
      return;
    }
    postJson(settings.host, settings.port, `/api/action?${query}&async=1`, { id, async: true }, (status, json) => {
      const ok = status >= 200 && status < 300 && (!json || json.ok !== false);
      callback(ok, ok ? ((json && json.message) || `Taste ${id}`) : ((json && (json.error || json.message)) || `Fehler ${status}`), status, json);
    });
    return;
  }
  if (op === 'page' || op === 'seite') {
    navigateToPage(settings, step.target, callback);
    return;
  }
  if (op === 'page-next' || op === 'view-next') {
    postRemote(settings, REMOTE_R1, callback);
    return;
  }
  if (op === 'page-prev' || op === 'view-prev') {
    postRemote(settings, REMOTE_L1, callback);
    return;
  }
  const button = {
    id: `streamdeck_${Date.now().toString(36)}_${index}`,
    label: settings.label,
    op: step.op,
    target: step.target,
    confirm: false
  };
  postJson(settings.host, settings.port, `/api/action/custom?${query}`, { button }, (status, json) => {
    const ok = status >= 200 && status < 300 && (!json || json.ok !== false);
    callback(ok, ok ? ((json && json.message) || 'Gesendet') : ((json && (json.error || json.message)) || `Fehler ${status}`), status, json);
  });
}

function runSteps(context, settings, steps) {
  const s = normalizeSettings(settings);
  const total = steps.length;
  const deadlineAt = Date.now() + MULTI_ACTION_DEADLINE_MS;
  let index = 0;
  let done = false;
  let stepTimer = null;
  let deadlineTimer = null;

  const stop = () => {
    done = true;
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = null;
    }
    if (deadlineTimer) {
      clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
  };

  const timeoutMessage = () => `Zeitlimit ${Math.round(MULTI_ACTION_DEADLINE_MS / 1000)} s überschritten`;

  const paintStep = () => {
    const step = steps[index];
    const op = String(step.op || 'Schritt');
    const progress = `${index + 1}/${total}`;
    const entry = contexts.get(context);
    if (entry) {
      entry.tile = { color: '#1b2433', label: op, badge: '' };
      entry.errorUntil = 0;
      entry.okUntil = 0;
    }
    sendTitle(context, `${progress} ${op}`.slice(0, 40));
    paintTile(context, { progress });
  };

  const finishOk = () => {
    if (done) return;
    stop();
    const entry = contexts.get(context);
    if (entry) {
      entry.tile = { color: '#10251a', label: 'OK', badge: '' };
      entry.errorUntil = 0;
      entry.okUntil = Date.now() + 1500;
    }
    sendTitle(context, `Fertig · ${total} Schritte`);
    socket.send({ event: 'showOk', context });
    paintTile(context);
    setTimeout(() => {
      const current = contexts.get(context);
      if (!current) return;
      current.tile = null;
      current.okUntil = 0;
      refreshFeedback();
    }, 1500);
  };

  const finishError = (message) => {
    if (done) return;
    stop();
    const entry = contexts.get(context);
    if (entry) entry.tile = { color: '#2a1418', label: '!', badge: '' };
    sendTitle(context, message || 'Ablauf fehlgeschlagen');
    showAlert(context);
    setTimeout(() => {
      const current = contexts.get(context);
      if (!current) return;
      current.tile = null;
      refreshFeedback();
    }, 5400);
  };

  deadlineTimer = setTimeout(() => {
    if (done) return;
    finishError(timeoutMessage());
  }, MULTI_ACTION_DEADLINE_MS);

  const next = () => {
    stepTimer = null;
    if (done) return;
    if (index >= total) {
      finishOk();
      return;
    }
    if (Date.now() >= deadlineAt) {
      finishError(timeoutMessage());
      return;
    }
    paintStep();
    const step = steps[index];
    actionStep(s, step, index, (ok, message, status, json) => {
      if (done) return;
      if (!ok) {
        const waitMs = cooldownWaitMs(status, json);
        if (waitMs) {
          const entry = contexts.get(context);
          if (entry) {
            entry.tile = { color: DEFAULT_TILE_COLOR, label: s.label, badge: '' };
            entry.errorUntil = 0;
            entry.okUntil = 0;
          }
          stop();
          sendTitle(context, `${index + 1}/${total} ${message || 'Gesperrt'}`.slice(0, 40));
          noteCooldown(context, waitMs);
          return;
        }
        finishError(`${index + 1}/${total} ${message || 'Fehler'}`);
        return;
      }
      const progress = `${index + 1}/${total}`;
      const entry = contexts.get(context);
      if (entry) {
        entry.tile = { color: '#10251a', label: 'OK', badge: '' };
        entry.okUntil = Date.now() + 900;
      }
      paintTile(context, { progress });
      index += 1;
      const delay = Math.max(0, Math.min(10000, Number(step.delayMs) || 0));
      const remaining = deadlineAt - Date.now();
      if (remaining <= 0) {
        finishError(timeoutMessage());
        return;
      }
      // Kurzes "OK" sichtbar lassen, auch wenn keine Pause eingestellt ist.
      // Die Pause wird auf die Restzeit bis zur Gesamt-Deadline begrenzt.
      stepTimer = setTimeout(next, Math.min(Math.max(delay, 500), remaining));
    });
  };
  next();
}

function handleMessage(message) {
  if (!message || typeof message !== 'object') return;
  switch (message.event) {
    case 'keyDown':
      trigger(message.context, message.payload && message.payload.settings);
      break;
    case 'dialDown':
      trigger(message.context, message.payload && message.payload.settings);
      break;
    case 'dialRotate': {
      const rawSettings = message.payload && message.payload.settings ? message.payload.settings : {};
      const settings = normalizeSettings(rawSettings);
      const ticks = Number(message.payload && message.payload.ticks) || 0;
      if (!ticks) break;
      const entry = ensureEntry(message.context, rawSettings);
      if (!entry.tile) entry.tile = { color: DEFAULT_TILE_COLOR, label: settings.label, badge: '' };
      if (!settings.pin) {
        sendTitle(message.context, 'PIN fehlt');
        showAlert(message.context);
        break;
      }
      const forward = ticks > 0;
      sendTitle(message.context, forward ? 'Seite +' : 'Seite −');
      postRemote(settings, forward ? REMOTE_R1 : REMOTE_L1, (ok, text) => {
        if (!ok) {
          sendTitle(message.context, text || 'Seitenwechsel fehlgeschlagen');
          showAlert(message.context);
          return;
        }
        showOk(message.context);
        setTimeout(() => showPageOnDial(message.context, settings), 700);
      });
      break;
    }
    case 'willAppear': {
      const settings = message.payload && message.payload.settings ? message.payload.settings : {};
      const entry = ensureEntry(message.context, settings);
      const s = normalizeSettings(settings);
      entry.tile = { color: DEFAULT_TILE_COLOR, label: s.label, badge: '' };
      entry.lastImageKey = '';
      sendTitle(message.context, s.label);
      if (!applyIcon(message.context, settings)) paintTile(message.context);
      startFeedback();
      break;
    }
    case 'willDisappear':
      contexts.delete(message.context);
      break;
    case 'didReceiveSettings': {
      const settings = message.payload && message.payload.settings ? message.payload.settings : {};
      const entry = ensureEntry(message.context, settings);
      const s = normalizeSettings(settings);
      if (!entry.tile) entry.tile = { color: DEFAULT_TILE_COLOR, label: s.label, badge: '' };
      entry.tile.label = s.label;
      entry.lastImageKey = '';
      sendTitle(message.context, s.label);
      if (!applyIcon(message.context, settings)) paintTile(message.context);
      startFeedback();
      break;
    }
    case 'sendToPlugin': {
      const payload = (message.payload && typeof message.payload === 'object') ? message.payload : {};
      if (payload.command !== 'config') break;
      const host = String(payload.host || '127.0.0.1');
      const portNumber = Math.max(1, Math.min(65535, Number(payload.port) || 7374));
      const pin = String(payload.pin || '');
      getJson(host, portNumber, `/api/config?pin=${encodeURIComponent(pin)}`, (status, config) => {
        const pages = status === 200 && config && Array.isArray(config.pages)
          ? config.pages.map((page, pageIndex) => ({
            name: String(page.name || `Seite ${pageIndex + 1}`),
            buttons: (page.buttons || []).map((button, buttonIndex) => ({
              id: String(button.id || ''),
              label: String(button.label || `Taste ${buttonIndex + 1}`),
              sub: String(button.sub || ''),
              icon: String(button.icon || ''),
              op: String(button.op || '')
            })).filter((button) => button.id)
          }))
          : [];
        socket.send({
          event: 'sendToPropertyInspector',
          action: message.action,
          context: message.context,
          payload: { config: true, ok: status === 200, error: status === 200 ? '' : `HTTP ${status}`, pages }
        });
      });
      break;
    }
    case 'getSettings':
      socket.send({
        event: 'sendToPropertyInspector',
        action: message.action,
        context: message.context,
        payload: message.payload && message.payload.settings ? message.payload.settings : {}
      });
      break;
    default:
      break;
  }
}

socket.connect();
