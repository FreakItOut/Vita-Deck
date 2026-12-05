'use strict';

/*
  Health-Score 0–100 für die Vita-Deck-Brücke.

  Bewertet (Gewichte in Klammern):
    - Tool online            (25)
    - Vita online            (20)
    - Fehlerrate             (25)
    - Warteschlange/Aktion   (15)
    - Speicher (RSS)         (15)

  Datenquelle: GET /api/diagnostics, optional GET /api/metrics für die
  Fehlerrate (PIN oder Gerät nötig).

  Aufruf:
    node tools/health-score.js --url http://127.0.0.1:7374 --pin 1234
    node tools/health-score.js --skip-network          # Fixture, ohne Netz
    node tools/health-score.js --url ... --fail-under 80

  Ergebnis:
    build/health-score.json
    build/health-score.md
*/

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = {
    url: process.env.VITA_DECK_URL || 'http://127.0.0.1:7374',
    pin: process.env.VITA_DECK_PIN || '',
    timeout: 8000,
    skipNetwork: false,
    outDir: 'build',
    json: '',
    markdown: '',
    failUnder: null,
    quiet: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
    const take = () => { if (!arg.includes('=')) i += 1; return value; };
    if (arg === '--url' || arg.startsWith('--url=')) options.url = take();
    else if (arg === '--pin' || arg.startsWith('--pin=')) options.pin = take();
    else if (arg === '--timeout' || arg.startsWith('--timeout=')) options.timeout = Number(take()) || options.timeout;
    else if (arg === '--out-dir' || arg.startsWith('--out-dir=')) options.outDir = take();
    else if (arg === '--json' || arg.startsWith('--json=')) options.json = take();
    else if (arg === '--markdown' || arg.startsWith('--markdown=')) options.markdown = take();
    else if (arg === '--fail-under' || arg.startsWith('--fail-under=')) options.failUnder = Number(take());
    else if (arg === '--skip-network') options.skipNetwork = true;
    else if (arg === '--quiet') options.quiet = true;
    else if (arg === '--help' || arg === '-h') {
      console.log([
        'node tools/health-score.js [Optionen]',
        '',
        '  --url <basis>         Standard http://127.0.0.1:7374 (oder VITA_DECK_URL)',
        '  --pin <pin>           PIN der Brücke (oder VITA_DECK_PIN)',
        '  --timeout <ms>        Standard 8000',
        '  --skip-network        Fixture statt HTTP (für lokale Prüfung)',
        '  --fail-under <score>  Exit 1, wenn Score darunter liegt',
        '  --out-dir <dir>       Standard build',
        '  --json <pfad>         Abweichender JSON-Pfad',
        '  --markdown <pfad>     Abweichender Markdown-Pfad'
      ].join('\n'));
      process.exit(0);
    }
  }
  if (!options.json) options.json = path.join(options.outDir, 'health-score.json');
  if (!options.markdown) options.markdown = path.join(options.outDir, 'health-score.md');
  options.url = String(options.url || '').replace(/\/+$/, '');
  if (options.url && !/^https?:\/\//i.test(options.url)) options.url = `http://${options.url}`;
  return options;
}

const options = parseArgs(process.argv.slice(2));

const FIXTURE = {
  diagnostics: {
    ok: true,
    at: Date.now(),
    uptimeSeconds: 3600,
    toolOnline: true,
    toolCheckedAt: Date.now() - 5000,
    clients: 2,
    onlineClients: 0,
    remoteQueue: 2,
    actionRunning: false,
    circuitOpenUntil: 0,
    memoryMb: { rss: 420, heapUsed: 180 }
  },
  metrics: {
    ok: true,
    d2: { requests: 250, errors: 7, consecutiveFailures: 0, circuitOpenUntil: 0 }
  }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// 1 bei "gut", 0 bei "schlecht", dazwischen linear.
function ramp(value, good, bad) {
  if (!Number.isFinite(value)) return 1;
  if (good === bad) return value <= good ? 1 : 0;
  return clamp((bad - value) / (bad - good), 0, 1);
}

function actionFailureRate(metrics) {
  const actions = Array.isArray(metrics && metrics.actions) ? metrics.actions : [];
  if (actions.length < 5) return null;
  const failed = actions.filter((entry) => entry && entry.ok === false).length;
  return failed / actions.length;
}

function toolErrorRate(metrics) {
  const d2 = (metrics && metrics.d2) || {};
  const requests = Number(d2.requests) || 0;
  const errors = Number(d2.errors) || 0;
  if (requests < 10) return null;
  return errors / requests;
}

function buildScore({ diagnostics, metrics, latencyMs, mode }) {
  const diag = diagnostics || {};
  const now = Date.now();
  const circuitOpen = Number(diag.circuitOpenUntil) > now;
  const toolOnline = Boolean(diag.toolOnline);

  const errorRate = toolErrorRate(metrics) ?? actionFailureRate(metrics);
  const errorSource = toolErrorRate(metrics) !== null ? 'd2-requests' : (actionFailureRate(metrics) !== null ? 'aktionen' : 'keine-daten');

  const queue = (Number(diag.remoteQueue) || 0) + (diag.actionRunning ? 1 : 0);
  const rss = Number(diag.memoryMb && diag.memoryMb.rss) || 0;
  const heap = Number(diag.memoryMb && diag.memoryMb.heapUsed) || 0;
  const onlineClients = Number(diag.onlineClients) || 0;
  const clients = Number(diag.clients) || 0;

  const components = [
    {
      id: 'tool',
      label: 'Tool online',
      weight: 25,
      score: toolOnline && !circuitOpen ? 25 : (circuitOpen ? 8 : 0),
      value: circuitOpen ? 'Circuit offen' : (toolOnline ? 'online' : 'offline'),
      detail: circuitOpen
        ? `Schutzschalter bis ${new Date(Number(diag.circuitOpenUntil)).toISOString()}`
        : (toolOnline ? 'Destiny-2-Tool erreichbar' : 'Tool nicht erreichbar')
    },
    {
      id: 'vita',
      label: 'Vita online',
      weight: 20,
      score: onlineClients > 0 ? 20 : (clients > 0 ? 8 : 0),
      value: `${onlineClients}/${clients}`,
      detail: onlineClients > 0 ? 'Gerät sendet Status' : (clients > 0 ? 'Gerät bekannt, aber nicht frisch' : 'Kein Gerät verbunden')
    },
    {
      id: 'errors',
      label: 'Fehlerrate',
      weight: 25,
      score: errorRate === null ? 25 : Math.round(25 * ramp(errorRate, 0.02, 0.25)),
      value: errorRate === null ? 'keine Daten' : `${(errorRate * 100).toFixed(1)} %`,
      detail: errorRate === null
        ? 'Zu wenige Anfragen – neutral bewertet'
        : `Quelle: ${errorSource}`
    },
    {
      id: 'queue',
      label: 'Warteschlange',
      weight: 15,
      score: Math.round(15 * ramp(queue, 0, 20)),
      value: String(queue),
      detail: `${Number(diag.remoteQueue) || 0} entfernt, Aktion ${diag.actionRunning ? 'läuft' : 'inaktiv'}`
    },
    {
      id: 'memory',
      label: 'Speicher (RSS)',
      weight: 15,
      score: Math.round(15 * ramp(rss, 350, 900)),
      value: rss ? `${rss} MB` : 'unbekannt',
      detail: heap ? `Heap ${heap} MB` : 'Kein Speicherwert'
    }
  ];

  const score = clamp(components.reduce((total, item) => total + item.score, 0), 0, 100);
  const status = score >= 90 ? 'gut' : score >= 70 ? 'beobachten' : score >= 50 ? 'angeschlagen' : 'kritisch';

  const notes = [];
  if (mode === 'fixture') notes.push('Fixture-Modus (--skip-network): keine echten Messwerte.');
  if (errorRate === null) notes.push('Fehlerrate ohne ausreichende Daten – voll gewertet.');
  if (circuitOpen) notes.push('Tool-Schutzschalter ist offen; Tool-Punkte reduziert.');
  if (latencyMs !== null) notes.push(`Diagnose-Antwortzeit ${latencyMs} ms.`);

  return {
    tool: 'vita-deck-health-score',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode,
    reachable: mode === 'network' ? true : null,
    score,
    status,
    components,
    notes,
    raw: {
      uptimeSeconds: Number(diag.uptimeSeconds) || 0,
      clients,
      onlineClients,
      remoteQueue: Number(diag.remoteQueue) || 0,
      actionRunning: Boolean(diag.actionRunning),
      circuitOpenUntil: Number(diag.circuitOpenUntil) || 0,
      memoryMb: { rss, heapUsed: heap },
      errorRate: errorRate === null ? null : Number(errorRate.toFixed(4)),
      errorRateSource: errorSource,
      latencyMs
    }
  };
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    const latencyMs = Date.now() - started;
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { response, body, text, latencyMs };
  } finally {
    clearTimeout(timer);
  }
}

function markdown(report, options) {
  const lines = [];
  lines.push('# Vita Deck – Health-Score');
  lines.push('');
  lines.push(`Erzeugt: ${report.generatedAt}`);
  lines.push(`Modus: \`${report.mode}\`${report.mode === 'network' ? ` · ${options.url}` : ''}`);
  lines.push('');
  lines.push(`## ${report.score} / 100 – ${report.status}`);
  lines.push('');
  lines.push('| Prüfung | Gewicht | Punkte | Wert | Hinweis |');
  lines.push('|---|---:|---:|---|---|');
  for (const item of report.components) {
    lines.push(`| ${item.label} | ${item.weight} | ${item.score} | ${item.value} | ${item.detail} |`);
  }
  lines.push('');
  const raw = report.raw;
  lines.push('## Messwerte');
  lines.push('');
  lines.push(`- Uptime: ${raw.uptimeSeconds} s`);
  lines.push(`- Clients: ${raw.clients} (${raw.onlineClients} online)`);
  lines.push(`- Queue: ${raw.remoteQueue}${raw.actionRunning ? ', Aktion läuft' : ''}`);
  lines.push(`- Speicher: RSS ${raw.memoryMb.rss} MB, Heap ${raw.memoryMb.heapUsed} MB`);
  lines.push(`- Fehlerrate: ${raw.errorRate === null ? 'keine Daten' : `${(raw.errorRate * 100).toFixed(2)} % (${raw.errorRateSource})`}`);
  if (raw.latencyMs !== null) lines.push(`- Antwortzeit: ${raw.latencyMs} ms`);
  lines.push('');
  if (report.notes.length) {
    lines.push('## Hinweise');
    lines.push('');
    for (const note of report.notes) lines.push(`- ${note}`);
    lines.push('');
  }
  lines.push('_Erzeugt von `tools/health-score.js`._');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  let report;
  if (options.skipNetwork) {
    report = buildScore({ diagnostics: FIXTURE.diagnostics, metrics: FIXTURE.metrics, latencyMs: null, mode: 'fixture' });
  } else {
    let diagnostics;
    let metrics = null;
    let latencyMs = null;
    try {
      const pinQuery = options.pin ? `?pin=${encodeURIComponent(options.pin)}` : '';
      const diag = await fetchJson(`${options.url}/api/diagnostics${pinQuery}`, options.timeout);
      latencyMs = diag.latencyMs;
      if (!diag.response.ok) {
        const reason = diag.response.status === 401 ? 'PIN fehlt oder ist ungültig' : `HTTP ${diag.response.status}`;
        throw new Error(`Diagnose nicht lesbar: ${reason}`);
      }
      diagnostics = diag.body;
      if (!diagnostics || typeof diagnostics !== 'object') throw new Error('Diagnose lieferte kein JSON.');
      try {
        const met = await fetchJson(`${options.url}/api/metrics${pinQuery}`, options.timeout);
        if (met.response.ok && met.body && typeof met.body === 'object') metrics = met.body;
      } catch {
        metrics = null;
      }
    } catch (error) {
      console.error(`Health-Score nicht möglich: ${error.message}`);
      process.exit(2);
    }
    report = buildScore({ diagnostics, metrics, latencyMs, mode: 'network' });
    report.url = options.url;
  }

  const jsonPath = path.resolve(root, options.json);
  const markdownPath = path.resolve(root, options.markdown);
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.mkdirSync(path.dirname(markdownPath), { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(markdownPath, markdown(report, options));

  if (!options.quiet) {
    console.log(`Health-Score: ${report.score}/100 (${report.status}) · Modus ${report.mode}`);
    for (const item of report.components) {
      console.log(`  ${String(item.score).padStart(2)}/${String(item.weight).padEnd(2)} ${item.label}: ${item.value} – ${item.detail}`);
    }
    console.log(`JSON:     ${path.relative(root, jsonPath).replace(/\\/g, '/')}`);
    console.log(`Markdown: ${path.relative(root, markdownPath).replace(/\\/g, '/')}`);
  }

  if (options.failUnder !== null && Number.isFinite(options.failUnder) && report.score < options.failUnder) {
    console.error(`Score ${report.score} liegt unter --fail-under ${options.failUnder}.`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`Health-Score fehlgeschlagen: ${error.message}`);
  process.exit(2);
});
