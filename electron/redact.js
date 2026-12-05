'use strict';

/*
 * Zentrale Redaktion fuer Logs, Support-Pakete und UI-Anzeigen.
 * Wird von main.js und den Tests genutzt, damit PINs, Tokens und
 * Kopplungsdaten nie im Klartext in Dateien landen.
 */

const PIN_PATTERNS = [
  /([?&]pin=)\d{4,8}/gi,
  /(\bpin=)\d{4,8}\b/gi,
  /("pin"\s*:\s*")\d{4,8}(")/gi,
  /(X-VitaDeck-Pin:\s*)\d{4,8}/gi,
  /(X-VitaDeck-Pin['"]?\s*[:=]\s*['"]?)\d{4,8}/gi
];

const TOKEN_PATTERNS = [
  /([?&]token=)[0-9a-f]{16,128}/gi,
  /(\bdevice_token=)[0-9a-f]{32,128}/gi,
  /("deviceToken"\s*:\s*")[0-9a-f]{32,128}(")/gi,
  /("token"\s*:\s*")[0-9a-f]{16,128}(")/gi
];

function collectSecrets(config) {
  if (!config || typeof config !== 'object') return [];
  const secrets = [];
  if (config.server && config.server.pin) secrets.push(String(config.server.pin));
  if (config.d2 && config.d2.token) secrets.push(String(config.d2.token));
  if (config.obs && config.obs.password) secrets.push(String(config.obs.password));
  for (const rule of (Array.isArray(config.notifications) ? config.notifications : [])) {
    if (rule && rule.webhookSecret) secrets.push(String(rule.webhookSecret));
  }
  for (const device of (config.server && Array.isArray(config.server.devices) ? config.server.devices : [])) {
    if (device && device.token) secrets.push(String(device.token));
  }
  return secrets.filter((secret) => secret.length >= 4);
}

function redactText(text, config) {
  let value = String(text == null ? '' : text);
  for (const pattern of PIN_PATTERNS) value = value.replace(pattern, (match, first, second) => `${first}***${second || ''}`);
  for (const pattern of TOKEN_PATTERNS) value = value.replace(pattern, (match, first, second) => `${first}***${second || ''}`);
  for (const secret of collectSecrets(config)) {
    value = value.split(secret).join('***');
  }
  return value;
}

function redactConfig(config) {
  if (!config || typeof config !== 'object') return config;
  const result = JSON.parse(JSON.stringify(config));
  if (result.server) {
    if (result.server.pin) result.server.pin = '***';
    result.server.devices = (result.server.devices || []).map((device) => ({
      id: device.id,
      name: device.name,
      createdAt: device.createdAt,
      lastSeen: device.lastSeen,
      lastPairAt: device.lastPairAt,
      pairCount: device.pairCount,
      consoleBound: device.consoleBound === true,
      profile: device.profile || '',
      lastIp: device.lastIp || '',
      lastVersion: device.lastVersion || ''
    }));
  }
  if (result.d2) {
    result.d2.token = '***';
    delete result.d2.tokenEnc;
  }
  if (result.obs) {
    if (result.obs.password) result.obs.password = '***';
    delete result.obs.passwordEnc;
  }
  if (Array.isArray(result.notifications)) {
    result.notifications = result.notifications.map((rule) => {
      if (!rule || typeof rule !== 'object') return rule;
      const copy = { ...rule };
      if (copy.webhookSecret) copy.webhookSecret = '***';
      delete copy.webhookSecretEnc;
      return copy;
    });
  }
  if (result.ui && typeof result.ui === 'object') {
    // Wartende Webhook-Nutzdaten gehören nicht in Support-/Exportdateien.
    delete result.ui.webhookQueue;
  }
  return result;
}

module.exports = {
  collectSecrets,
  redactText,
  redactConfig,
  redactSecrets: redactText
};
