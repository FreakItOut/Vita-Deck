'use strict';

/*
  Minimaler obs-websocket-v5-Client ohne externe Abhängigkeit.

  Enthalten:
  - RFC-6455-WebSocket (Handshake, Textframes, Ping/Pong, Close, Fragmente)
  - obs-websocket Hello/Identify inkl. SHA-256-Authentifizierung
  - SetCurrentProgramScene auf Aktivitätswechsel (dedupliziert)
  - Reconnect mit Backoff, Status und Logs ohne Passwort

  Der Client ist bewusst klein: er spricht nur das, was Vita Deck braucht,
  aber er spricht es korrekt (kein Fake-Protokoll).
*/

const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');
const { EventEmitter } = require('node:events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OBS_RPC_VERSION = 1;
const DEFAULT_OBS_URL = 'ws://127.0.0.1:4455';
const DEFAULT_CONNECT_TIMEOUT_MS = 6000;
const DEFAULT_REQUEST_TIMEOUT_MS = 5000;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const LOG_LIMIT = 50;
const ACTIVITY_KEYS = new Set(['nightfall', 'pvp', 'raid', 'other']);

function cleanLine(value, maxLength) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function obsAuthString(password, salt, challenge) {
  const secret = crypto.createHash('sha256')
    .update(String(password == null ? '' : password) + String(salt == null ? '' : salt))
    .digest('base64');
  return crypto.createHash('sha256')
    .update(secret + String(challenge == null ? '' : challenge))
    .digest('base64');
}

function normalizeSceneMap(input) {
  const source = input && typeof input === 'object' ? input : {};
  const result = {};
  for (const key of ACTIVITY_KEYS) result[key] = cleanLine(source[key], 120);
  return result;
}

function normalizeActivityKey(value) {
  const key = String(value == null ? '' : value).trim().toLowerCase();
  if (!key) return '';
  if (key === 'nightfall' || key === 'pvp' || key === 'raid' || key === 'other') return key;
  // Unbekannte, aber vorhandene Aktivitäten (z. B. Dungeon) laufen als "other".
  return 'other';
}

function normalizeObsUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return '';
    if (!url.hostname) return '';
    url.username = '';
    url.password = '';
    return url.toString().replace(/\/+$/, '');
  } catch (error) {
    return '';
  }
}

function encodeFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const length = data.length;
  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  header[0] = 0x80 | (opcode & 0x0f);
  const mask = crypto.randomBytes(4);
  const masked = Buffer.alloc(length);
  for (let index = 0; index < length; index += 1) {
    masked[index] = data[index] ^ mask[index % 4];
  }
  return Buffer.concat([header, mask, masked]);
}

class MiniWebSocket extends EventEmitter {
  constructor(url) {
    super();
    this.url = String(url || '');
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.handshakeDone = false;
    this.ready = false;
    this.closed = false;
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = 0;
  }

  connect() {
    if (this.socket) return;
    let target;
    try {
      target = new URL(this.url);
    } catch (error) {
      this.emit('error', new Error('OBS-URL ist ungültig.'));
      return;
    }
    const secure = target.protocol === 'wss:';
    const port = Number(target.port) || (secure ? 443 : 80);
    const host = target.hostname;
    const pathName = `${target.pathname || '/'}${target.search || ''}`;
    const key = crypto.randomBytes(16).toString('base64');
    this.expectedAccept = crypto.createHash('sha1')
      .update(`${key}${WS_GUID}`)
      .digest('base64');

    const socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    this.socket = socket;
    socket.setNoDelay(true);

    const timer = setTimeout(() => {
      this.fail(new Error('OBS-Verbindung: Zeitüberschreitung beim Handshake.'));
    }, DEFAULT_CONNECT_TIMEOUT_MS);
    this.connectTimer = timer;

    const start = () => {
      socket.write(
        `GET ${pathName} HTTP/1.1\r\n` +
        `Host: ${host}:${port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${key}\r\n` +
        'Sec-WebSocket-Version: 13\r\n' +
        '\r\n'
      );
    };

    if (secure) socket.once('secureConnect', start);
    else socket.once('connect', start);

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', (error) => this.fail(error));
    socket.on('close', () => {
      if (this.closed) return;
      this.closed = true;
      this.ready = false;
      clearTimeout(this.connectTimer);
      this.emit('close');
    });
  }

  onData(chunk) {
    if (this.closed) return;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    if (!this.handshakeDone) {
      const end = this.buffer.indexOf('\r\n\r\n');
      if (end < 0) {
        if (this.buffer.length > 16384) this.fail(new Error('OBS-Handshake zu groß.'));
        return;
      }
      const head = this.buffer.slice(0, end).toString('latin1');
      this.buffer = this.buffer.slice(end + 4);
      const lines = head.split('\r\n');
      if (!/^HTTP\/1\.1 101/i.test(lines[0] || '')) {
        this.fail(new Error(`OBS-Handshake abgelehnt: ${lines[0] || 'unbekannt'}`));
        return;
      }
      let accept = '';
      for (const line of lines.slice(1)) {
        const match = line.match(/^Sec-WebSocket-Accept:\s*(.+)$/i);
        if (match) accept = match[1].trim();
      }
      if (accept !== this.expectedAccept) {
        this.fail(new Error('OBS-Handshake: ungültige WebSocket-Antwort.'));
        return;
      }
      clearTimeout(this.connectTimer);
      this.handshakeDone = true;
      this.ready = true;
      this.emit('open');
    }
    this.drain();
  }

  drain() {
    while (!this.closed) {
      if (this.buffer.length < 2) return;
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < offset + 2) return;
        length = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (length === 127) {
        if (this.buffer.length < offset + 8) return;
        const big = this.buffer.readBigUInt64BE(offset);
        if (big > BigInt(MAX_FRAME_BYTES)) {
          this.fail(new Error('OBS-Frame ist zu groß.'));
          return;
        }
        length = Number(big);
        offset += 8;
      }
      if (length > MAX_FRAME_BYTES) {
        this.fail(new Error('OBS-Frame ist zu groß.'));
        return;
      }
      let mask = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        mask = this.buffer.slice(offset, offset + 4);
        offset += 4;
      }
      if (this.buffer.length < offset + length) return;
      let payload = this.buffer.slice(offset, offset + length);
      this.buffer = this.buffer.slice(offset + length);
      if (mask) {
        const unmasked = Buffer.alloc(length);
        for (let index = 0; index < length; index += 1) {
          unmasked[index] = payload[index] ^ mask[index % 4];
        }
        payload = unmasked;
      }
      this.handleFrame(fin, opcode, payload);
    }
  }

  handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      this.sendControl(0x8, payload.slice(0, 2));
      this.close();
      return;
    }
    if (opcode === 0x9) {
      this.sendControl(0xA, payload);
      return;
    }
    if (opcode === 0xA) return;
    if (opcode === 0x0) {
      if (!this.fragmentOpcode) {
        this.fail(new Error('OBS-Frame: Fortsetzung ohne Anfang.'));
        return;
      }
      this.fragments.push(payload);
      this.fragmentBytes += payload.length;
    } else if (opcode === 0x1 || opcode === 0x2) {
      if (this.fragmentOpcode) {
        this.fail(new Error('OBS-Frame: neue Nachricht vor Fragmentende.'));
        return;
      }
      this.fragmentOpcode = opcode;
      this.fragments = [payload];
      this.fragmentBytes = payload.length;
    } else {
      return;
    }
    if (this.fragmentBytes > MAX_FRAME_BYTES) {
      this.fail(new Error('OBS-Nachricht ist zu groß.'));
      return;
    }
    if (!fin) return;
    const data = Buffer.concat(this.fragments);
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = 0;
    this.emit('message', data);
  }

  sendControl(opcode, payload) {
    if (!this.socket || this.closed) return;
    try {
      this.socket.write(encodeFrame(payload, opcode));
    } catch (error) {
      // Ein fehlgeschlagener Ping/Pong beendet die Verbindung nicht sofort.
    }
  }

  sendText(text) {
    if (!this.socket || this.closed || !this.ready) {
      throw new Error('OBS-Verbindung ist nicht offen.');
    }
    this.socket.write(encodeFrame(text, 0x1));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    clearTimeout(this.connectTimer);
    if (this.socket) {
      try { this.socket.destroy(); } catch (error) { /* egal */ }
    }
    this.emit('close');
  }

  fail(error) {
    this.lastError = error;
    this.close();
    this.emit('error', error);
  }
}

class ObsClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.enabled = options.enabled === true;
    this.url = normalizeObsUrl(options.url) || DEFAULT_OBS_URL;
    this.password = cleanLine(options.password, 256);
    this.sceneMap = normalizeSceneMap(options.sceneMap);
    this.autoReconnect = options.autoReconnect !== false;
    this.connectTimeoutMs = Number(options.connectTimeoutMs) || DEFAULT_CONNECT_TIMEOUT_MS;
    this.requestTimeoutMs = Number(options.requestTimeoutMs) || DEFAULT_REQUEST_TIMEOUT_MS;
    this.logFn = typeof options.log === 'function' ? options.log : null;
    this.onStatus = typeof options.onStatus === 'function' ? options.onStatus : null;
    this.socket = null;
    this.identified = false;
    this.connected = false;
    this.connecting = false;
    this.connectingSince = 0;
    this.connectedAt = 0;
    this.lastError = '';
    this.lastEventAt = 0;
    this.currentScene = '';
    this.lastSceneSent = '';
    this.lastActivity = '';
    this.knownActivity = '';
    this.applyingActivity = '';
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.reconnectDueAt = 0;
    this.manualClose = false;
    this.pending = new Map();
    this.requestSeq = 0;
    this.logs = [];
    this.helloAt = 0;
    this.helloSeen = false;
    this.stopping = false;
    this.connectedSceneRequested = false;
  }

  log(level, message) {
    const entry = {
      at: Date.now(),
      level: ['info', 'warn', 'error', 'success'].includes(level) ? level : 'info',
      message: cleanLine(message, 240)
    };
    this.logs.push(entry);
    while (this.logs.length > LOG_LIMIT) this.logs.shift();
    if (this.logFn) {
      try { this.logFn(entry.level, `OBS: ${entry.message}`); } catch (error) { /* Logging ist optional. */ }
    }
  }

  status() {
    return {
      enabled: this.enabled,
      configured: Boolean(this.url),
      url: this.url,
      connected: this.connected === true,
      identified: this.identified === true,
      connecting: this.connecting === true,
      connectedAt: this.connectedAt || 0,
      lastError: this.lastError,
      lastEventAt: this.lastEventAt,
      reconnectAttempts: this.reconnectAttempts,
      reconnectDueAt: this.reconnectDueAt || 0,
      currentScene: this.currentScene,
      lastSceneSent: this.lastSceneSent,
      lastActivity: this.lastActivity,
      knownActivity: this.knownActivity,
      sceneMap: { ...this.sceneMap },
      passwordSet: Boolean(this.password),
      logs: this.logs.slice(-20).map((entry) => ({ ...entry }))
    };
  }

  setConfig(config) {
    const source = config && typeof config === 'object' ? config : {};
    const nextEnabled = source.enabled === true;
    const nextUrl = normalizeObsUrl(source.url) || DEFAULT_OBS_URL;
    const nextPassword = cleanLine(source.password, 256);
    const nextMap = normalizeSceneMap(source.sceneMap);
    const changed = nextEnabled !== this.enabled || nextUrl !== this.url || nextPassword !== this.password;
    this.enabled = nextEnabled;
    this.url = nextUrl;
    this.password = nextPassword;
    this.sceneMap = nextMap;
    if (!changed) return this.status();
    if (!nextEnabled) {
      this.disconnect();
    } else {
      this.disconnect();
      this.connect();
    }
    return this.status();
  }

  connect() {
    if (this.connected || this.connecting || this.socket) return this.status();
    this.manualClose = false;
    this.stopping = false;
    this.clearReconnect();
    this.connecting = true;
    this.connectingSince = Date.now();
    this.helloSeen = false;
    this.helloAt = 0;
    this.lastError = '';
    this.emitStatus();
    this.log('info', `Verbinde mit ${this.url} …`);

    const socket = new MiniWebSocket(this.url);
    this.socket = socket;
    const timeout = setTimeout(() => {
      if (this.identified) return;
      this.fail('OBS hat nicht rechtzeitig geantwortet.');
    }, this.connectTimeoutMs);
    this.connectTimer = timeout;

    socket.once('open', () => {
      this.log('info', 'WebSocket verbunden, warte auf Hello.');
    });
    socket.on('message', (data) => {
      this.handleMessage(data.toString('utf8'));
    });
    socket.on('error', (error) => {
      this.lastError = cleanLine(error && error.message ? error.message : error, 200);
    });
    socket.on('close', () => {
      clearTimeout(timeout);
      this.handleClose();
    });
    socket.connect();
    return this.status();
  }

  disconnect(options = {}) {
    this.manualClose = options.manual !== false;
    this.clearReconnect();
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
    const socket = this.socket;
    this.socket = null;
    this.identified = false;
    this.connected = false;
    this.connecting = false;
    this.connectedAt = 0;
    this.rejectPending(new Error('OBS-Verbindung getrennt.'));
    if (socket) {
      try { socket.close(); } catch (error) { /* egal */ }
    }
    this.emitStatus();
    return this.status();
  }

  stop() {
    this.stopping = true;
    this.disconnect({ manual: true });
  }

  fail(message) {
    this.lastError = cleanLine(message, 200);
    this.log('error', this.lastError);
    // Handshake-/Identify-Timeout ist kein manuelles Schließen: nach dem
    // Aufräumen den regulären Reconnect planen (statt dauerhaft getrennt zu bleiben).
    this.disconnect({ manual: true });
    if (!this.stopping && this.enabled && this.autoReconnect) this.scheduleReconnect();
  }

  handleClose() {
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
    const wasConnected = this.connected || this.identified;
    this.socket = null;
    this.identified = false;
    this.connected = false;
    this.connecting = false;
    this.connectedAt = 0;
    this.connectedSceneRequested = false;
    this.rejectPending(new Error('OBS-Verbindung wurde geschlossen.'));
    this.emitStatus();
    if (wasConnected) this.log('warn', 'OBS-Verbindung geschlossen.');
    if (this.manualClose || this.stopping) return;
    if (!this.enabled || !this.autoReconnect) return;
    this.scheduleReconnect();
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    const attempt = this.reconnectAttempts;
    const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * (2 ** Math.min(attempt, 6)));
    const jitter = Math.floor(Math.random() * Math.min(750, base));
    const delay = base + jitter;
    this.reconnectAttempts = attempt + 1;
    this.reconnectDueAt = Date.now() + delay;
    this.log('info', `OBS-Reconnect in ${Math.round(delay / 1000)}s (Versuch ${this.reconnectAttempts}).`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectDueAt = 0;
      if (this.stopping || !this.enabled) return;
      this.connect();
    }, delay);
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
    this.emitStatus();
  }

  clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectDueAt = 0;
  }

  emitStatus() {
    if (!this.onStatus) return;
    try { this.onStatus(this.status()); } catch (error) { /* Statusanzeige ist optional. */ }
  }

  handleMessage(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch (error) {
      this.log('warn', 'Ungültiges JSON von OBS empfangen.');
      return;
    }
    if (!message || typeof message !== 'object') return;
    const op = Number(message.op);
    if (op === 0) {
      this.handleHello(message.d || {});
      return;
    }
    if (op === 2) {
      this.handleIdentified(message.d || {});
      return;
    }
    if (op === 5) {
      this.handleEvent(message.d || {});
      return;
    }
    if (op === 7) {
      this.handleResponse(message.d || {});
      return;
    }
    if (op === 9) {
      const results = Array.isArray(message.d && message.d.results) ? message.d.results : [];
      this.log('warn', `OBS-Batch-Antwort mit ${results.length} Ergebnissen ignoriert.`);
    }
  }

  handleHello(data) {
    this.helloSeen = true;
    this.helloAt = Date.now();
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
    const rpcVersion = Number(data.rpcVersion);
    if (Number.isFinite(rpcVersion) && rpcVersion !== OBS_RPC_VERSION) {
      this.fail(`OBS spricht RPC ${rpcVersion}, benötigt wird ${OBS_RPC_VERSION}.`);
      return;
    }
    const auth = data.authentication && typeof data.authentication === 'object'
      ? data.authentication
      : null;
    const identify = { rpcVersion: OBS_RPC_VERSION, eventSubscriptions: 0x7ff };
    if (auth) {
      if (!this.password) {
        this.fail('OBS verlangt ein Passwort, in den Einstellungen ist keines hinterlegt.');
        return;
      }
      identify.authentication = obsAuthString(this.password, auth.salt, auth.challenge);
    }
    try {
      this.socket.sendText(JSON.stringify({ op: 1, d: identify }));
      this.log('info', auth ? 'Identify mit Passwort gesendet.' : 'Identify gesendet (ohne Passwort).');
    } catch (error) {
      this.fail(error.message);
      return;
    }
    this.connectTimer = setTimeout(() => {
      if (this.identified) return;
      this.fail('OBS hat das Identify nicht bestätigt.');
    }, this.connectTimeoutMs);
  }

  handleIdentified(data) {
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
    this.identified = true;
    this.connected = true;
    this.connecting = false;
    this.connectedAt = Date.now();
    this.reconnectAttempts = 0;
    this.lastError = '';
    this.log('success', `Mit OBS verbunden (RPC ${Number(data.negotiatedRpcVersion) || OBS_RPC_VERSION}).`);
    this.emitStatus();
    this.connectedSceneRequested = true;
    this.request('GetCurrentProgramScene')
      .then((result) => {
        const scene = String((result.responseData && result.responseData.currentProgramSceneName) || '');
        if (scene) this.currentScene = scene;
        this.emitStatus();
      })
      .catch(() => { /* Aktuelle Szene ist nur Anzeige. */ });
    // Nach einem Reconnect die zuletzt gemeldete Aktivität erneut anwenden.
    if (this.knownActivity) {
      const key = this.knownActivity;
      this.lastActivity = '';
      this.applyActivity(key).catch(() => {});
    }
  }

  handleEvent(data) {
    this.lastEventAt = Date.now();
    const type = String(data.eventType || '');
    const eventData = data.eventData && typeof data.eventData === 'object' ? data.eventData : {};
    if (type === 'CurrentProgramSceneChanged') {
      this.currentScene = String(eventData.sceneName || '');
      this.emitStatus();
    }
  }

  handleResponse(data) {
    const requestId = String(data.requestId || '');
    const entry = this.pending.get(requestId);
    if (!entry) return;
    this.pending.delete(requestId);
    clearTimeout(entry.timer);
    const requestStatus = data.requestStatus && typeof data.requestStatus === 'object' ? data.requestStatus : {};
    if (requestStatus.result === true) {
      entry.resolve({
        requestType: data.requestType || entry.requestType,
        responseData: data.responseData && typeof data.responseData === 'object' ? data.responseData : {}
      });
      return;
    }
    const code = Number(requestStatus.code) || 0;
    const comment = cleanLine(requestStatus.comment, 200) || `OBS-Code ${code}`;
    const error = new Error(comment);
    error.code = code;
    entry.reject(error);
  }

  rejectPending(error) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  request(requestType, requestData) {
    if (!this.identified || !this.socket) {
      return Promise.reject(new Error('OBS ist nicht verbunden.'));
    }
    const requestId = `vd_${Date.now().toString(36)}_${(this.requestSeq = (this.requestSeq || 0) + 1)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`OBS-Anfrage ${requestType} ohne Antwort.`));
      }, this.requestTimeoutMs);
      this.pending.set(requestId, { resolve, reject, timer, requestType });
      try {
        this.socket.sendText(JSON.stringify({
          op: 6,
          d: {
            requestType,
            requestId,
            requestData: requestData && typeof requestData === 'object' ? requestData : {}
          }
        }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  async applyActivity(activityKey) {
    const key = normalizeActivityKey(activityKey);
    if (!key) return { ok: true, skipped: true, reason: 'Keine Aktivität.' };
    this.knownActivity = key;
    const scene = this.sceneMap[key] || '';
    if (!scene) {
      this.lastActivity = key;
      return { ok: true, skipped: true, reason: `Keine Szene für „${key}“ gemappt.` };
    }
    if (this.lastActivity === key) {
      return { ok: true, skipped: true, reason: 'Aktivität unverändert.' };
    }
    if (this.applyingActivity === key) {
      return { ok: true, skipped: true, reason: 'Szenenwechsel läuft bereits.' };
    }
    if (!this.identified) {
      return { ok: true, queued: true, reason: 'OBS nicht verbunden; Szene wird nach Verbindung gesetzt.' };
    }
    if (scene === this.currentScene) {
      this.lastActivity = key;
      return { ok: true, skipped: true, scene, reason: 'Szene ist bereits aktiv.' };
    }
    this.applyingActivity = key;
    try {
      await this.request('SetCurrentProgramScene', { sceneName: scene });
      this.currentScene = scene;
      this.lastSceneSent = scene;
      this.lastActivity = key;
      this.log('success', `Szene „${scene}“ für Aktivität „${key}“ gesetzt.`);
      this.emitStatus();
      return { ok: true, scene, activity: key };
    } catch (error) {
      this.lastError = cleanLine(error && error.message ? error.message : error, 200);
      this.log('error', `Szene „${scene}“ konnte nicht gesetzt werden: ${this.lastError}`);
      this.emitStatus();
      return { ok: false, scene, activity: key, error: this.lastError };
    } finally {
      if (this.applyingActivity === key) this.applyingActivity = '';
    }
  }

  async testScene(input) {
    const options = typeof input === 'string' ? { scene: input } : (input && typeof input === 'object' ? input : {});
    const scene = cleanLine(options.scene, 120);
    const apply = options.apply === true;
    if (!this.identified) return { ok: false, error: 'OBS ist nicht verbunden.' };
    let scenes = [];
    try {
      const list = await this.request('GetSceneList');
      scenes = (Array.isArray(list.responseData.scenes) ? list.responseData.scenes : [])
        .map((entry) => String(entry && entry.sceneName || ''))
        .filter(Boolean);
    } catch (error) {
      this.lastError = cleanLine(error.message, 200);
      return { ok: false, error: this.lastError };
    }
    if (!scene) {
      return { ok: true, scenes, currentScene: this.currentScene, applied: false };
    }
    if (!scenes.includes(scene)) {
      return { ok: false, error: `Szene „${scene}“ ist in OBS nicht vorhanden.`, scenes };
    }
    if (!apply) {
      return { ok: true, scene, scenes, currentScene: this.currentScene, applied: false };
    }
    try {
      await this.request('SetCurrentProgramScene', { sceneName: scene });
      this.currentScene = scene;
      this.lastSceneSent = scene;
      this.lastActivity = '';
      this.log('info', `Testszene „${scene}“ gesetzt.`);
      this.emitStatus();
      return { ok: true, scene, scenes, applied: true };
    } catch (error) {
      this.lastError = cleanLine(error.message, 200);
      return { ok: false, error: this.lastError, scenes };
    }
  }
}

module.exports = {
  ObsClient,
  MiniWebSocket,
  obsAuthString,
  normalizeSceneMap,
  normalizeActivityKey,
  normalizeObsUrl,
  encodeFrame,
  DEFAULT_OBS_URL,
  ACTIVITY_KEYS: [...ACTIVITY_KEYS]
};
