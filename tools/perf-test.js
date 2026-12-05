'use strict';

/* Leistungsbudgets: Statusgröße, Antwortzeit, Startzeit, Speicher. */

const fs = require('node:fs');
const path = require('node:path');
const { createMockServer } = require('./mock-d2');
const { DeckBridge } = require('../electron/bridge');
const { defaultConfig } = require('../electron/defaults');

const MOCK_PORT = 7399;
const BRIDGE_PORT = 7400;
const PIN = '424242';
const budgets = {
  statusBytes: 32 * 1024,
  compactRatio: 0.95,
  avgStatusMs: 400,
  startMs: 3000,
  rssMb: 350
};

async function main() {
  const mock = createMockServer({ port: MOCK_PORT });
  await mock.start();
  const config = defaultConfig();
  config.server.port = BRIDGE_PORT;
  config.server.pin = PIN;
  config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
  config.d2.token = mock.token;
  const bridge = new DeckBridge({ getConfig: () => config, log: () => {} });
  const startedAt = Date.now();
  bridge.start();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const startMs = Date.now() - startedAt;
  const base = `http://127.0.0.1:${BRIDGE_PORT}`;
  const headers = { 'X-Vita-Deck': '1' };
  try {
    const full = await fetch(`${base}/api/status?pin=${PIN}&page=1&started=1`, { headers });
    const fullText = await full.text();
    const compact = await fetch(`${base}/api/status?pin=${PIN}&page=1&started=1&compact=1`, { headers });
    const compactText = await compact.text();
    const times = [];
    for (let index = 0; index < 10; index += 1) {
      const at = Date.now();
      await fetch(`${base}/api/status?pin=${PIN}&page=1&started=1`, { headers });
      times.push(Date.now() - at);
    }
    const avgStatusMs = Math.round(times.reduce((sum, value) => sum + value, 0) / times.length);
    const rssMb = Math.round(process.memoryUsage().rss / 1048576);
    const report = {
      at: new Date().toISOString(),
      statusBytes: Buffer.byteLength(fullText),
      compactBytes: Buffer.byteLength(compactText),
      compactRatio: Number((Buffer.byteLength(compactText) / Buffer.byteLength(fullText)).toFixed(3)),
      avgStatusMs,
      startMs,
      rssMb,
      budgets
    };
    fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
    const historyFile = path.join(__dirname, '..', 'build', 'perf-history.json');
    let history = [];
    try { history = JSON.parse(fs.readFileSync(historyFile, 'utf8')); } catch (error) { history = []; }
    const previous = history.length ? history[history.length - 1] : null;
    report.delta = previous ? {
      statusBytes: report.statusBytes - previous.statusBytes,
      avgStatusMs: report.avgStatusMs - previous.avgStatusMs,
      rssMb: report.rssMb - previous.rssMb
    } : null;
    history.push(report);
    while (history.length > 50) history.shift();
    fs.writeFileSync(historyFile, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(__dirname, '..', 'build', 'perf-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    const failures = [];
    if (report.statusBytes > budgets.statusBytes) failures.push(`statusBytes ${report.statusBytes} > ${budgets.statusBytes}`);
    if (report.compactRatio > budgets.compactRatio) failures.push(`compactRatio ${report.compactRatio} > ${budgets.compactRatio}`);
    if (report.avgStatusMs > budgets.avgStatusMs) failures.push(`avgStatusMs ${report.avgStatusMs} > ${budgets.avgStatusMs}`);
    if (report.startMs > budgets.startMs) failures.push(`startMs ${report.startMs} > ${budgets.startMs}`);
    if (report.rssMb > budgets.rssMb) failures.push(`rssMb ${report.rssMb} > ${budgets.rssMb}`);
    console.log(`Leistung: Status ${report.statusBytes} B, kompakt ${report.compactBytes} B (${Math.round(report.compactRatio * 100)}%), Antwort ${avgStatusMs} ms, Start ${startMs} ms, RSS ${rssMb} MB.`);
    if (failures.length) {
      console.error(`Budget überschritten:\n  - ${failures.join('\n  - ')}`);
      process.exitCode = 1;
    }
  } finally {
    await bridge.stop();
    await mock.stop();
  }
}

main().catch((error) => {
  console.error('Leistungstest fehlgeschlagen:', error.message);
  process.exit(1);
});
