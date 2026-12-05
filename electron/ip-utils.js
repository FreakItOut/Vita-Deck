'use strict';

// IPv4-/IPv6-Allowlist. Leere Liste bedeutet: alle Adressen erlaubt.

function ipv4ToInt(value) {
  const parts = String(value || '').split('.');
  if (parts.length !== 4) return -1;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return -1;
    const number = Number(part);
    if (number < 0 || number > 255) return -1;
    result = ((result << 8) | number) >>> 0;
  }
  return result;
}

function ipv6ToBigInt(value) {
  let text = String(value || '').trim().toLowerCase().split('%')[0];
  if (!text.includes(':')) return null;
  if (text === '::') return 0n;
  // Eingebettete IPv4-Adresse (::ffff:192.0.2.1) in zwei Hex-Gruppen umwandeln.
  const v4 = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const number = ipv4ToInt(v4[1]);
    if (number < 0) return null;
    text = text.slice(0, -v4[1].length) + `${((number >>> 16) & 0xffff).toString(16)}:${(number & 0xffff).toString(16)}`;
  }
  const parts = text.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups = [...head, ...Array(missing).fill('0'), ...tail];
  if (groups.length !== 8) return null;
  let result = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    result = (result << 16n) | BigInt(parseInt(group, 16));
  }
  return result;
}

function normalizeEntry(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const slash = text.lastIndexOf('/');
  const address = slash >= 0 ? text.slice(0, slash) : text;
  const prefixText = slash >= 0 ? text.slice(slash + 1) : '';
  const family = address.includes(':') ? 6 : 4;
  if (family === 4) {
    const number = ipv4ToInt(address);
    if (number < 0) return '';
    const bits = prefixText === '' ? 32 : Number(prefixText);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return '';
    return `${address}${prefixText === '' ? '' : `/${bits}`}`;
  }
  const number = ipv6ToBigInt(address);
  if (number == null) return '';
  const bits = prefixText === '' ? 128 : Number(prefixText);
  if (!Number.isInteger(bits) || bits < 0 || bits > 128) return '';
  return `${address}${prefixText === '' ? '' : `/${bits}`}`;
}

function cleanAllowlist(input, max = 32) {
  const source = Array.isArray(input) ? input : String(input || '').split(/[,\s]+/);
  const result = [];
  for (const entry of source) {
    if (result.length >= max) break;
    const normalized = normalizeEntry(entry);
    if (normalized && !result.includes(normalized)) result.push(normalized);
  }
  return result;
}

function ipAllowed(ip, allowlist) {
  const list = Array.isArray(allowlist) ? allowlist : [];
  if (!list.length) return true;
  let address = String(ip || '').replace(/^::ffff:/i, '');
  const family = address.includes(':') ? 6 : 4;
  if (family === 4) {
    const value = ipv4ToInt(address);
    if (value < 0) return false;
    for (const entry of list) {
      const [base, bitsText] = String(entry).split('/');
      const bits = bitsText == null ? 32 : Number(bitsText);
      const network = ipv4ToInt(base);
      if (network < 0 || bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
      if ((value & mask) === (network & mask)) return true;
    }
    return false;
  }
  const value = ipv6ToBigInt(address);
  if (value == null) return false;
  for (const entry of list) {
    const [base, bitsText] = String(entry).split('/');
    const bits = bitsText == null ? 128 : Number(bitsText);
    const network = ipv6ToBigInt(base);
    if (network == null || bits < 0 || bits > 128) continue;
    const mask = bits === 0 ? 0n : (((1n << 128n) - 1n) ^ ((1n << BigInt(128 - bits)) - 1n));
    if ((value & mask) === (network & mask)) return true;
  }
  return false;
}

module.exports = { ipAllowed, cleanAllowlist, normalizeEntry, ipv4ToInt, ipv6ToBigInt };
