'use strict';

const assert = require('node:assert');
const { cleanConfig } = require('../electron/config-store');
const { defaultConfig } = require('../electron/defaults');

const old = defaultConfig();
old.version = 3;
delete old.schedules;
delete old.server.allowlist;
delete old.server.pairAudit;
old.deck.version = 1;
old.deck.lowPower = true;
old.deck.pages[0].buttons[0].op = 'gibt-es-nicht';
old.deck.pages[0].buttons[0].wide = true;
old.deck.pages[0].buttons[0].dryRun = true;
old.deck.pages[0].buttons[1].body = '{"steps":[]}';
old.server.allowlist = ['127.0.0.1', '2001:db8::/32', 'kaputt'];
old.schedules = [{
  id: 's1',
  name: 'Postfach-Digest',
  kind: 'daily',
  action: 'digest',
  time: '18:00',
  weekday: 2,
  enabled: true,
  condition: 'postmaster',
  lastRun: 1763841234567,
  lastStatus: 'error',
  lastMessage: 'Tool offline',
  history: [{ at: 1763841234567, ok: false, message: 'Tool offline' }]
}];

const clean = cleanConfig(old);
assert.equal(clean.version, 4);
assert.equal(clean.deck.version, 2);
assert.equal(clean.deck.lowPower, true);
assert.equal(clean.deck.pages.length, 6);
assert.equal(clean.deck.pages[0].buttons[0].op, 'none');
assert.equal(clean.deck.pages[0].buttons[0].wide, true);
assert.equal(clean.deck.pages[0].buttons[0].dryRun, true);
assert.equal(clean.server.allowlist.length, 2);
assert.equal(Array.isArray(clean.schedules), true);
assert.equal(clean.schedules[0].condition, 'postmaster');
assert.equal(clean.schedules[0].lastStatus, 'error');
assert.equal(clean.schedules[0].history.length, 1);
assert.equal(clean.schedules[0].history[0].ok, false);
assert.equal(Array.isArray(clean.server.pairAudit), true);
assert.equal(clean.ui.requireUpdateSignature, true);
assert.equal(clean.ui.autoRestartOnCrash, false);

const newer = cleanConfig({
  ...old,
  deck: {
    ...old.deck,
    pages: old.deck.pages.map((page) => ({
      ...page,
      buttons: page.buttons.map((button) => ({ ...button }))
    }))
  }
});
newer.deck.pages[0].buttons[1].op = 'workflow';
newer.deck.pages[0].buttons[1].body = '{"steps":[{"action":"toast","params":{"message":"Test"}}]}';
const round = cleanConfig(newer);
assert.equal(round.deck.pages[0].buttons[1].op, 'workflow');
assert.equal(JSON.parse(round.deck.pages[0].buttons[1].body).steps.length, 1);

// Welle 2A: Backup-Retention und Plugin-Status werden migriert.
assert.equal(clean.ui.backupCount, 20);
assert.equal(clean.ui.backupDays, 30);
assert.equal(clean.ui.backupEncrypt, true);
assert.equal(clean.ui.webhookAllowPrivate, false);
assert.equal(clean.ui.webhookQueuePersist, false);
assert.deepEqual(clean.ui.webhookQueue, []);
assert.deepEqual(clean.ui.disabledPlugins, []);
assert.deepEqual(clean.ui.trustedPublishers, {});
assert.equal(clean.ui.pluginCatalogDir, '');
assert.equal(clean.ui.pluginsAllowUnsigned, false);
const trustedPem = '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----';
const trustedClean = cleanConfig({
  ...old,
  ui: {
    ...old.ui,
    trustedPublishers: { ACME: trustedPem, 'bad key': trustedPem, kaputt: 'kein PEM' },
    pluginCatalogDir: '  C:\\VitaPlugins  ',
    pluginsAllowUnsigned: 'ja'
  }
});
assert.deepEqual(Object.keys(trustedClean.ui.trustedPublishers), ['acme']);
assert.equal(trustedClean.ui.trustedPublishers.acme, trustedPem);
assert.equal(trustedClean.ui.pluginCatalogDir, 'C:\\VitaPlugins');
assert.equal(trustedClean.ui.pluginsAllowUnsigned, false);
const unsignedOptIn = cleanConfig({ ...old, ui: { ...old.ui, pluginsAllowUnsigned: true } });
assert.equal(unsignedOptIn.ui.pluginsAllowUnsigned, true);
const clamped = cleanConfig({ ...old, ui: { ...old.ui, backupCount: 999, backupDays: 0, backupEncrypt: false, disabledPlugins: ['Demo_Plugin', 'ungültig!', 'demo', 'demo', 42] } });
assert.equal(clamped.ui.backupCount, 50);
assert.equal(clamped.ui.backupDays, 1);
assert.equal(clamped.ui.backupEncrypt, false);
assert.deepEqual(clamped.ui.disabledPlugins, ['demo_plugin', 'demo']);
const lowered = cleanConfig({ ...old, ui: { ...old.ui, backupCount: 0, backupDays: 999 } });
assert.equal(lowered.ui.backupCount, 1);
assert.equal(lowered.ui.backupDays, 365);

const crashRestart = cleanConfig({ ...old, ui: { ...old.ui, autoRestartOnCrash: true } });
assert.equal(crashRestart.ui.autoRestartOnCrash, true);
const crashDefault = cleanConfig({ ...old, ui: { ...old.ui, autoRestartOnCrash: 'ja' } });
assert.equal(crashDefault.ui.autoRestartOnCrash, false);

const webhooks = cleanConfig({
  ...old,
  ui: {
    ...old.ui,
    webhookAllowPrivate: 'ja',
    webhookQueuePersist: true,
    webhookQueue: [
      { id: 'wh_1', ruleId: 'r1', url: 'https://secret.example', secret: 'nope', payload: { ruleId: 'r1' }, attempts: 99, nextAt: 123 },
      { id: 'bad id!', payload: {} },
      ...Array.from({ length: 120 }, (_, index) => ({ id: `wh_x${index}`, payload: { index } }))
    ]
  }
});
assert.equal(webhooks.ui.webhookAllowPrivate, false);
assert.equal(webhooks.ui.webhookQueuePersist, true);
assert.equal(webhooks.ui.webhookQueue.length, 100);
assert.equal(webhooks.ui.webhookQueue[0].id, 'wh_1');
assert.equal('url' in webhooks.ui.webhookQueue[0], false);
assert.equal('secret' in webhooks.ui.webhookQueue[0], false);
assert.equal(webhooks.ui.webhookQueue[0].attempts, 20);

console.log('Config-Migration: v3/v4, neue Felder, Allowlist, Backups, Webhooks und Plugins OK');
