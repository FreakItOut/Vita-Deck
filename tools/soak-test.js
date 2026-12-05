'use strict';

/*
 * Dauerlauf-Harness:
 *   npm run test:soak -- --seconds 3600
 *   npm run test:soak -- --minutes 15
 *   SOAK_MINUTES=30 npm run test:soak
 * Ohne --url startet der Test Mock und Brücke selbst (portabel für CI).
 */

const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const value = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const minutesArg = Number(value('minutes', process.env.SOAK_MINUTES || '0'));
const seconds = Math.max(5, minutesArg > 0 ? minutesArg * 60 : (Number(value('seconds', '60')) || 60));
const interval = Math.max(200, Number(value('interval', '1000')) || 1000);
const reconnectSeconds = Math.max(0, Number(value('reconnect', '0')) || 0);
const explicitUrl = value('url', '');
const MOCK_PORT = 7397;
const BRIDGE_PORT = 7398;
const PIN = '424242';

async function main() {
  let base = String(explicitUrl || `http://127.0.0.1:${BRIDGE_PORT}`).replace(/\/+$/, '');
  let mock = null;
  let bridge = null;
  if (!explicitUrl) {
    const { createMockServer } = require('./mock-d2');
    const { DeckBridge } = require('../electron/bridge');
    const { defaultConfig } = require('../electron/defaults');
    mock = createMockServer({ port: MOCK_PORT });
    await mock.start();
    const config = defaultConfig();
    config.server.port = BRIDGE_PORT;
    config.server.pin = PIN;
    config.d2.baseUrl = `http://127.0.0.1:${MOCK_PORT}`;
    config.d2.token = mock.token;
    bridge = new DeckBridge({ getConfig: () => config, log: () => {} });
    bridge.start();
    await new Promise((resolve) => setTimeout(resolve, 400));
    console.log(`Soak-Test: Mock ${MOCK_PORT}, Brücke ${BRIDGE_PORT}.`);
  }

  const started = Date.now();
  let ok = 0;
  let failed = 0;
  let min = Infinity;
  let max = 0;
  let total = 0;
  let reconnects = 0;
  let lastReconnect = Date.now();
  console.log(`Soak-Test: ${seconds}s gegen ${base}/api/ping (alle ${interval} ms)`);
  try {
    while (Date.now() - started < seconds * 1000) {
      if (reconnectSeconds > 0 && bridge && Date.now() - lastReconnect >= reconnectSeconds * 1000) {
        lastReconnect = Date.now();
        try {
          await bridge.stop();
          await new Promise((resolve) => setTimeout(resolve, 300));
          bridge.start();
          await new Promise((resolve) => setTimeout(resolve, 400));
          reconnects += 1;
          console.log(`  Reconnect ${reconnects}: Brücke neu gestartet.`);
        } catch (error) {
          failed += 1;
          console.error(`  Reconnect fehlgeschlagen: ${error.message}`);
        }
      }
      const at = Date.now();
      try {
        const response = await fetch(`${base}/api/ping`, { headers: { 'X-Vita-Deck': '1' } });
        const json = await response.json().catch(() => ({}));
        if (!response.ok || json.ok !== true) throw new Error(`HTTP ${response.status}`);
        ok += 1;
        const latency = Date.now() - at;
        min = Math.min(min, latency);
        max = Math.max(max, latency);
        total += latency;
      } catch (error) {
        failed += 1;
        console.error(`  Fehler: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
  } finally {
    if (bridge) {
      try { await bridge.stop(); } catch (error) { /* egal */ }
    }
    if (mock) {
      try { await mock.stop(); } catch (error) { /* egal */ }
    }
  }

  const elapsed = Math.round((Date.now() - started) / 1000);
  const memory = process.memoryUsage();
  const report = {
    at: new Date().toISOString(),
    seconds: elapsed,
    interval,
    ok,
    failed,
    reconnects,
    errorRate: ok + failed > 0 ? Number((failed / (ok + failed)).toFixed(4)) : 0,
    latencyMs: {
      min: Number.isFinite(min) ? min : 0,
      max,
      avg: ok > 0 ? Math.round(total / ok) : 0
    },
    memoryMb: {
      rss: Math.round(memory.rss / 1048576),
      heapUsed: Math.round(memory.heapUsed / 1048576)
    }
  };
  const outDir = path.join(__dirname, '..', 'build');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'soak-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Ergebnis: ${ok} OK, ${failed} Fehler, ${elapsed}s, Latenz ${report.latencyMs.avg} ms (max ${max} ms), RSS ${report.memoryMb.rss} MB`);
  if (failed > Math.max(2, Math.ceil(ok * 0.01))) process.exit(1);
}

main().catch((error) => {
  console.error('Soak-Test abgebrochen:', error.message);
  process.exit(1);
});
