'use strict';

// Netzwerkregeln für ausgehende Webhooks: Adressprüfung, DNS-Auflösung mit
// anschließender Bindung an die geprüfte Adresse (IP-Pinning) und ein
// minimaler HTTP-Client, der genau diese Adresse verwendet.
//
// Keine Electron-Abhängigkeit: Das Modul läuft auch in Tests mit node.

const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const { ipv4ToInt, ipv6ToBigInt } = require('./ip-utils');

const MAX_RESPONSE_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 5000;

// Lokale Namensräume, die nie öffentlich auflösen dürfen. Sie werden nur mit
// ui.webhookAllowPrivate zugelassen (bewusste Opt-in-Ausnahme).
const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

function stripIpv6Brackets(host) {
  const text = String(host || '').trim();
  return text.startsWith('[') && text.endsWith(']') ? text.slice(1, -1) : text;
}

function ipv4Blocked(address, allowPrivate) {
  const value = ipv4ToInt(address);
  if (value < 0) return true;
  const a = (value >>> 24) & 0xff;
  const b = (value >>> 16) & 0xff;
  const c = (value >>> 8) & 0xff;
  if (a === 0 || a === 255) return true;
  if (a === 10 || a === 127) return !allowPrivate;
  if (a === 100 && b >= 64 && b <= 127) return !allowPrivate;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return !allowPrivate;
  if (a === 192 && b === 168) return !allowPrivate;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function ipv6Blocked(address, allowPrivate) {
  const text = stripIpv6Brackets(address).split('%')[0].toLowerCase();
  const value = ipv6ToBigInt(text);
  if (value == null) return true;
  // IPv4-mapped (::ffff:127.0.0.1) wie IPv4 behandeln.
  if ((value >> 32n) === 0xffffn) return ipv4Blocked(
    `${Number((value >> 24n) & 0xffn)}.${Number((value >> 16n) & 0xffn)}.${Number((value >> 8n) & 0xffn)}.${Number(value & 0xffn)}`,
    allowPrivate
  );
  if (value === 0n) return true;
  if (value === 1n) return !allowPrivate;
  if ((value & 0xfe000000000000000000000000000000n) === 0xfc000000000000000000000000000000n) return !allowPrivate;
  if ((value & 0xffc00000000000000000000000000000n) === 0xfe800000000000000000000000000000n) return true;
  if ((value & 0xff000000000000000000000000000000n) === 0xff000000000000000000000000000000n) return true;
  if ((value & 0xffffffff000000000000000000000000n) === 0x20010db8000000000000000000000000n) return true;
  // NAT64 (64:ff9b::/96) und 6to4 (2002::/16) auf eingebettetes IPv4 prüfen.
  if ((value & 0xffffffffffffffffffffffff00000000n) === 0x0064ff9b000000000000000000000000n) {
    const v4 = Number(value & 0xffffffffn);
    return ipv4Blocked(`${(v4 >>> 24) & 0xff}.${(v4 >>> 16) & 0xff}.${(v4 >>> 8) & 0xff}.${v4 & 0xff}`, allowPrivate);
  }
  if ((value & 0xffff0000000000000000000000000000n) === 0x20020000000000000000000000000000n) {
    const v4 = Number((value >> 80n) & 0xffffffffn);
    return ipv4Blocked(`${(v4 >>> 24) & 0xff}.${(v4 >>> 16) & 0xff}.${(v4 >>> 8) & 0xff}.${v4 & 0xff}`, allowPrivate);
  }
  return false;
}

function addressBlocked(address, allowPrivate = false) {
  const host = stripIpv6Brackets(address);
  const family = net.isIP(host);
  if (family === 4) return ipv4Blocked(host, allowPrivate);
  if (family === 6) return ipv6Blocked(host, allowPrivate);
  return true;
}

// Lokale Namen (localhost, .local, .internal, .home.arpa) sind ohne Opt-in
// gesperrt, auch wenn der OS-Resolver sie gerade nicht auflösen kann.
function hostnameBlocked(host) {
  const text = String(host || '').trim().toLowerCase().replace(/\.$/, '');
  if (!text) return true;
  if (text === 'localhost') return true;
  return PRIVATE_HOST_SUFFIXES.some((suffix) => text.endsWith(suffix));
}

function defaultPort(protocol) {
  return protocol === 'https:' ? 443 : 80;
}

// Löst ein Ziel genau einmal auf, prüft alle Datensätze und gibt die erste
// erlaubte Adresse als Pin zurück. Der Aufrufer muss die Verbindung an genau
// diese Adresse binden; ein zweites DNS-Lookup darf nicht stattfinden.
async function resolveTarget(target, options = {}) {
  const allowPrivate = options.allowPrivate === true;
  const lookup = typeof options.lookup === 'function' ? options.lookup : dns.promises.lookup;
  let parsed = null;
  try {
    parsed = new URL(String(target || ''));
  } catch (error) {
    return { ok: false, error: 'Webhook-URL ist ungültig.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Nur http:// oder https:// ist erlaubt.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook-URL darf keine Zugangsdaten enthalten.' };
  }
  const host = stripIpv6Brackets(parsed.hostname);
  if (!host) return { ok: false, error: 'Webhook-URL ohne Host.' };
  const port = parsed.port ? Number(parsed.port) : defaultPort(parsed.protocol);
  const protocol = parsed.protocol;

  if (net.isIP(host)) {
    if (addressBlocked(host, allowPrivate)) {
      return { ok: false, error: 'Webhook-Ziel ist eine gesperrte Adresse (Loopback/privat/link-local).' };
    }
    return { ok: true, host, port, address: host, family: net.isIP(host), protocol };
  }

  if (!/^[a-z0-9.-]+$/i.test(host) || host.startsWith('.') || host.endsWith('.')) {
    return { ok: false, error: 'Webhook-Host ist ungültig.' };
  }
  if (!allowPrivate && hostnameBlocked(host)) {
    return { ok: false, error: 'Webhook-Ziel ist ein lokaler Hostname (Loopback/privat).' };
  }

  let records = null;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch (error) {
    return { ok: false, error: 'DNS-Auflösung fehlgeschlagen.' };
  }
  if (!Array.isArray(records)) records = records ? [records] : [];
  if (!records.length) return { ok: false, error: 'DNS-Auflösung ohne Ergebnis.' };
  for (const record of records) {
    if (addressBlocked(record && record.address, allowPrivate)) {
      return { ok: false, error: 'Webhook-Ziel löst auf eine gesperrte Adresse auf.' };
    }
  }
  const pin = records[0];
  const address = String((pin && pin.address) || '');
  const family = Number(pin && pin.family) || net.isIP(address);
  return { ok: true, host, port, address, family, protocol };
}

// lookup-Funktion für net.connect: liefert ausschließlich die gepinnte Adresse
// und nur für den gepinnten Hostnamen. Node ruft je nach Version und
// autoSelectFamily entweder lookup(host, family, cb) oder
// lookup(host, { all: true, ... }, cb) mit Array-Antwort auf.
function pinnedLookup(pinned) {
  const pinnedHost = String(pinned.host || '').toLowerCase();
  const address = String(pinned.address || '');
  const family = Number(pinned.family) || net.isIP(address) || 4;
  return function lookup(hostname, lookupOptions, callback) {
    let options = lookupOptions;
    let done = callback;
    if (typeof lookupOptions === 'function') {
      done = lookupOptions;
      options = {};
    }
    if (typeof done !== 'function') return;
    if (String(hostname || '').toLowerCase() !== pinnedHost) {
      done(new Error('DNS-Pin verletzt'));
      return;
    }
    if (options && options.all === true) {
      done(null, [{ address, family }]);
      return;
    }
    done(null, address, family);
  };
}

// HTTP(S)-Anfrage an die gepinnte Adresse. `host` bleibt der Hostname, damit
// Host-Header, TLS-SNI und Zertifikatsprüfung den Namen verwenden. Redirects
// werden hier nicht verfolgt; das macht der Aufrufer hop-weise mit neuem Pin.
//
// `maxBytes` begrenzt den gelesenen Body (Default MAX_RESPONSE_BYTES = 64 KiB
// für Webhooks). `truncated` ist true, sobald die Antwort die Grenze
// überschreitet – der Body ist dann gekappt, und der Aufrufer entscheidet, ob
// er ihn verwirft (Webhook) oder die Anfrage als zu groß ablehnt (Plugin).
function pinnedRequest(request) {
  const input = request && typeof request === 'object' ? request : {};
  const pinned = input.pinned;
  if (!pinned || !pinned.host || !pinned.address) {
    return Promise.reject(new Error('DNS-Pin fehlt.'));
  }
  let parsed = null;
  try {
    parsed = new URL(String(input.target || ''));
  } catch (error) {
    return Promise.reject(new Error('Webhook-URL ist ungültig.'));
  }
  const isHttps = pinned.protocol === 'https:' || parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const port = Number(pinned.port) || (isHttps ? 443 : 80);
  const headers = {};
  for (const [key, value] of Object.entries(input.headers || {})) {
    if (String(key).toLowerCase() !== 'host') headers[key] = value;
  }
  const timeoutMs = Number.isFinite(Number(input.timeoutMs)) ? Number(input.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const requestedMax = Math.floor(Number(input.maxBytes));
  const maxBytes = Number.isFinite(requestedMax) && requestedMax > 0 ? requestedMax : MAX_RESPONSE_BYTES;

  return new Promise((resolve, reject) => {
    let settled = false;
    let deadline = null;
    let req = null;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (deadline) {
        clearTimeout(deadline);
        deadline = null;
      }
      if (error) reject(error);
      else resolve(value);
    };
    const options = {
      protocol: isHttps ? 'https:' : 'http:',
      host: pinned.host,
      hostname: pinned.host,
      port,
      path: `${parsed.pathname || '/'}${parsed.search || ''}`,
      method: String(input.method || 'POST').toUpperCase(),
      headers,
      agent: false,
      lookup: pinnedLookup(pinned)
    };
    if (isHttps) options.servername = pinned.host;
    try {
      req = transport.request(options, (res) => {
        const chunks = [];
        let size = 0;
        let truncated = false;
        res.on('data', (chunk) => {
          if (size >= maxBytes) {
            truncated = true;
            return;
          }
          const remain = maxBytes - size;
          if (chunk.length <= remain) {
            chunks.push(chunk);
            size += chunk.length;
          } else {
            chunks.push(chunk.subarray(0, remain));
            size = maxBytes;
            truncated = true;
          }
        });
        res.on('end', () => {
          finish(null, {
            status: Number(res.statusCode) || 0,
            headers: res.headers || {},
            body: Buffer.concat(chunks).toString('utf8'),
            truncated
          });
        });
        res.on('error', (error) => finish(error));
      });
    } catch (error) {
      finish(error);
      return;
    }
    req.on('error', (error) => finish(error));
    if (timeoutMs > 0) {
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error('Zeitüberschreitung'));
      });
      // Zusätzlich zur Inaktivitätszeit ein absolutes Limit wie beim früheren
      // fetch-Abbruch: langsam tröpfelnde Antworten laufen nicht ewig.
      deadline = setTimeout(() => {
        if (req) req.destroy(new Error('Zeitüberschreitung'));
      }, timeoutMs);
    }
    const body = input.body;
    if (body != null) {
      try {
        req.write(body);
      } catch (error) {
        finish(error);
        req.destroy(error);
        return;
      }
    }
    req.end();
  });
}

module.exports = {
  MAX_RESPONSE_BYTES,
  stripIpv6Brackets,
  ipv4Blocked,
  ipv6Blocked,
  addressBlocked,
  hostnameBlocked,
  resolveTarget,
  pinnedLookup,
  pinnedRequest
};
