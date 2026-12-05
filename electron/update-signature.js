'use strict';

const crypto = require('node:crypto');
const PUBLIC_KEY = require('./update-public-key');

function signUpdateText(text, privateKeyPem) {
  if (!privateKeyPem) throw new Error('Privater Update-Schlüssel fehlt.');
  const signature = crypto.sign(null, Buffer.from(String(text), 'utf8'), privateKeyPem);
  return signature.toString('base64');
}

function verifyUpdateSignature(text, signatureBase64) {
  const signature = Buffer.from(String(signatureBase64 || '').trim(), 'base64');
  if (!signature.length) return false;
  try {
    return crypto.verify(null, Buffer.from(String(text), 'utf8'), PUBLIC_KEY, signature);
  } catch (error) {
    return false;
  }
}

module.exports = { signUpdateText, verifyUpdateSignature, PUBLIC_KEY };
