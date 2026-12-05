'use strict';

// Tests für die Netzwerk-Policy von Plugin-`ctx.fetch`:
// - private/loopback Ziele nur mit `network-private`,
// - `network-private` ohne `network` bleibt komplett gesperrt,
// - Link-Local/Multicast bleiben immer gesperrt (auch mit Opt-in),
// - ein DNS-Lookup pro Anfrage, IP-Pinning, Host-Header mit Namen,
// - Redirects werden nicht verfolgt,
// - 64-KiB-Deckel und Timeout.
//
// Kein Internet nötig: öffentliche Ziele werden über einen injizierten
// `lookup` auf den lokalen Server gemappt.

const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { PluginHost } = require('../electron/plugin-host');
const { PERMISSIONS, quickjsFetch, MAX_FETCH_BYTES } = require('../electron/plugin-runner');
const { MAX_RESPONSE_BYTES, pinnedRequest, resolveTarget } = require('../electron/net-policy');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-plugin-net-'));
const pluginDir = path.join(root, 'plugins');
fs.mkdirSync(pluginDir, { recursive: true });

// Antworten für die Größenfälle: über 1 MB (muss abgelehnt werden) und
// ~200 KiB (muss vollständig und parsebar ankommen).
const MEDIUM_PADDING = 200 * 1024;
const MEDIUM_BODY = JSON.stringify({ pad: 'b'.repeat(MEDIUM_PADDING) });
const HUGE_BODY = 'a'.repeat(MAX_FETCH_BYTES + 4096);

let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

function listen(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => resolve());
  });
}

// Sammelt jede Anfrage (auch die eines Redirects, falls er verfolgt würde).
function recordingServer() {
  const requests = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      requests.push({
        url: request.url,
        method: request.method,
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8')
      });
      if (request.url === '/redirect') {
        response.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        response.end();
        return;
      }
      if (request.url === '/huge') {
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end(HUGE_BODY);
        return;
      }
      if (request.url === '/medium') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(MEDIUM_BODY);
        return;
      }
      if (request.url === '/data') {
        response.writeHead(200, { 'Content-Type': 'application/json', 'X-Test': 'yes' });
        response.end('{"hello":"world"}');
        return;
      }
      response.writeHead(404);
      response.end('nope');
    });
  });
  return { server, requests };
}

function pluginSource(id, permissions) {
  return `'use strict';
module.exports = {
  id: '${id}',
  name: '${id}',
  version: '1.0.0',
  runtime: 'quickjs',
  permissions: ${JSON.stringify(permissions)},
  actions: {
    probe: async function (ctx, payload) {
      try {
        var response = await ctx.fetch(payload.url, payload.options || {});
        return {
          ok: true,
          message: 'status=' + response.status +
            ';location=' + (response.headers.location || '') +
            ';body=' + response.body
        };
      } catch (error) {
        return { ok: true, message: 'error=' + (error && error.message ? error.message : error) };
      }
    },
    fetchType: async function (ctx) {
      return { ok: true, message: typeof ctx.fetch };
    },
    measure: async function (ctx, payload) {
      try {
        var response = await ctx.fetch(payload.url);
        var parsed = null;
        try { parsed = JSON.parse(response.body); } catch (error) { parsed = null; }
        return {
          ok: true,
          message: 'status=' + response.status +
            ';len=' + response.body.length +
            ';json=' + (parsed && typeof parsed.pad === 'string' ? parsed.pad.length : -1)
        };
      } catch (error) {
        return { ok: true, message: 'error=' + (error && error.message ? error.message : error) };
      }
    },
    rawCall: async function (ctx, payload) {
      try {
        var raw = await __vitaCall('fetch', JSON.stringify({ url: payload.url }));
        var env = JSON.parse(raw);
        return { ok: true, message: 'raw-ok=' + (env.ok === true) + ':' + (env.error || '') };
      } catch (error) {
        return { ok: true, message: 'error=' + (error && error.message ? error.message : error) };
      }
    }
  }
};
`;
}

async function main() {
  assert.equal(PERMISSIONS.includes('network-private'), true, 'network-private muss eine bekannte Permission sein');
  assert.equal(MAX_FETCH_BYTES, 1024 * 1024, 'Plugin-Fetch-Antworten sind auf 1 MB begrenzt');

  const { server, requests } = recordingServer();
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;

  fs.writeFileSync(path.join(pluginDir, 'netfull.js'), pluginSource('netfull', ['network', 'network-private']), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'netonly.js'), pluginSource('netonly', ['network']), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'privonly.js'), pluginSource('privonly', ['network-private']), 'utf8');

  const host = new PluginHost({ dir: pluginDir, allowUnsigned: true, actionTimeout: 4000 });
  try {
    await host.load();

    const full = host.plugins.find((entry) => entry.id === 'netfull');
    assert.equal(Boolean(full), true, 'Plugin netfull fehlt');
    assert.deepEqual(full.caps, {
      network: true,
      files: false,
      bridge: false,
      'network-private': true
    }, 'network-private muss bis in die Runner-Capabilities kommen');

    // --- 1. network + network-private: Loopback erlaubt -------------------
    let before = requests.length;
    const allowed = await host.run('netfull/probe', { payload: { url: `${base}/data` } });
    assert.equal(allowed.message, 'status=200;location=;body={"hello":"world"}');
    assert.equal(requests.length, before + 1, 'genau ein Request');
    assert.equal(requests[requests.length - 1].headers.host, `127.0.0.1:${port}`,
      'Host-Header muss Host/IP mit Port tragen');
    ok('network + network-private: 200, Body korrekt, Host-Header = IP:Port');

    before = requests.length;
    const posted = await host.run('netfull/probe', {
      payload: {
        url: `${base}/data`,
        options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' }
      }
    });
    assert.match(posted.message, /^status=200;/);
    assert.equal(requests.length, before + 1);
    assert.equal(requests[before].method, 'POST');
    assert.equal(requests[before].body, '{"a":1}');
    assert.equal(requests[before].headers['content-type'], 'application/json');
    ok('POST mit Body und Header über ctx.fetch funktioniert');

    // --- 2. Nur network: privates Ziel gesperrt, kein Request -------------
    before = requests.length;
    const denied = await host.run('netonly/probe', { payload: { url: `${base}/data` } });
    assert.match(denied.message, /^error=/);
    assert.match(denied.message, /network-private/, `Hinweis auf network-private fehlt: ${denied.message}`);
    assert.equal(requests.length, before, 'ohne network-private darf kein Request am Server ankommen');
    ok('network allein: Loopback gesperrt mit Hinweis, kein Request am Server');

    // --- 3. Nur network-private (ohne network): komplett gesperrt ---------
    const fetchType = await host.run('privonly/fetchType', {});
    assert.equal(fetchType.message, 'undefined', 'ctx.fetch darf ohne network nicht existieren');
    const direct = await host.run('privonly/rawCall', { payload: { url: `${base}/data` } });
    assert.match(direct.message, /raw-ok=false:Netzwerk gesperrt/);
    assert.match(direct.message, /"network" fehlt/);
    assert.equal(requests.length, before, 'auch der direkte RPC darf keinen Request auslösen');
    ok('network-private ohne network: ctx.fetch fehlt, RPC meldet "network" fehlt');

    // --- 4. IPv6-Loopback erlaubt, Link-Local immer gesperrt --------------
    const v6Server = recordingServer();
    let v6Port = 0;
    try {
      v6Port = await listen(v6Server.server, '::1');
    } catch (error) {
      v6Port = 0;
    }
    if (v6Port) {
      try {
        const v6 = await host.run('netfull/probe', { payload: { url: `http://[::1]:${v6Port}/data` } });
        assert.equal(v6.message, 'status=200;location=;body={"hello":"world"}');
        assert.equal(v6Server.requests[0].headers.host, `[::1]:${v6Port}`);
      } finally {
        await close(v6Server.server);
      }
      ok('[::1] mit network-private erlaubt, Host-Header [::1]:Port');
    } else {
      await close(v6Server.server);
      console.log('  - IPv6-Test übersprungen (kein ::1-Listener verfügbar)');
    }

    const linkLocal = await host.run('netfull/probe', { payload: { url: 'http://[fe80::1]/' } });
    assert.match(linkLocal.message, /^error=/);
    assert.match(linkLocal.message, /Link-Local/);
    assert.match(linkLocal.message, /immer gesperrt/);
    ok('[fe80::1] bleibt auch mit network-private gesperrt');

    // --- 5. Redirect wird nicht verfolgt ---------------------------------
    before = requests.length;
    const redirect = await host.run('netfull/probe', { payload: { url: `${base}/redirect` } });
    assert.match(redirect.message, /^status=302;location=http:\/\/169\.254\.169\.254\/latest\/meta-data\/;body=/);
    assert.equal(requests.length, before + 1, 'nur der erste Request; kein Folgerequest');
    ok('302 an 169.254.169.254 wird als Antwort zurückgegeben, nicht verfolgt');

    // --- 6. DNS-Antwort in Loopback: jeder Record wird geprüft -----------
    let lookups = 0;
    const publicLookup = async (name, options) => {
      lookups += 1;
      assert.equal(name, 'public.test');
      assert.deepEqual(options, { all: true, verbatim: true });
      return [{ address: '127.0.0.1', family: 4 }];
    };
    before = requests.length;
    await assert.rejects(
      () => quickjsFetch(
        { url: `http://public.test:${port}/data` },
        { capabilities: { network: true }, lookup: publicLookup }
      ),
      /network-private/
    );
    assert.equal(lookups, 1, 'genau ein DNS-Lookup pro Anfrage');
    assert.equal(requests.length, before, 'auf Loopback aufgelöster Name darf ohne Opt-in nicht verbinden');
    ok('öffentlicher Name mit Loopback-DNS-Antwort: jeder Record geprüft, kein Request');

    // Gleicher Name mit Opt-in: Verbindung geht an die gepinnte Adresse,
    // Host-Header bleibt der Name.
    lookups = 0;
    before = requests.length;
    const publicResponse = await quickjsFetch(
      { url: `http://public.test:${port}/data` },
      { capabilities: { network: true, 'network-private': true }, lookup: publicLookup }
    );
    assert.equal(publicResponse.status, 200);
    assert.equal(publicResponse.body, '{"hello":"world"}');
    assert.deepEqual(publicResponse.headers['x-test'], 'yes');
    assert.equal(lookups, 1, 'genau ein DNS-Lookup pro Anfrage');
    assert.equal(requests.length, before + 1);
    assert.equal(requests[requests.length - 1].headers.host, `public.test:${port}`,
      'Host-Header muss den Namen tragen, nicht die gepinnte IP');
    ok('mit network-private: Name gepinnt, Host = Name statt IP');

    // Öffentliche IP-Literale brauchen kein Opt-in (Policy, ohne Verbindung).
    const publicLiteral = await resolveTarget('http://93.184.216.34/', {});
    assert.equal(publicLiteral.ok, true, 'öffentliche Adresse muss mit network allein erlaubt sein');
    assert.equal(publicLiteral.address, '93.184.216.34');
    ok('öffentliche IP ist ohne network-private erlaubt');


    // --- 7. Host-Header kann nicht überschrieben werden -------------------
    before = requests.length;
    const spoof = await quickjsFetch(
      { url: `${base}/data`, options: { headers: { Host: 'evil.test' } } },
      { capabilities: { network: true, 'network-private': true } }
    );
    assert.equal(spoof.status, 200);
    assert.equal(requests.length, before + 1);
    assert.equal(requests[requests.length - 1].headers.host, `127.0.0.1:${port}`);
    ok('Host-Header aus Plugin-Optionen wird verworfen');

    // --- 8. Zugangsdaten in der URL werden abgelehnt ----------------------
    before = requests.length;
    await assert.rejects(
      () => quickjsFetch(
        { url: `http://user:pass@127.0.0.1:${port}/data` },
        { capabilities: { network: true, 'network-private': true } }
      ),
      /Zugangsdaten/
    );
    assert.equal(requests.length, before, 'abgelehnte URL darf keinen Request auslösen');
    ok('URL mit Zugangsdaten wird vor dem Verbindungsaufbau abgelehnt');

    // --- 9. Größen: 1 MB-Grenze mit klarem Fehler, 200 KiB vollständig ---
    const huge = await host.run('netfull/probe', { payload: { url: `${base}/huge` } });
    assert.equal(huge.message, 'error=Antwort ist zu groß (max. 1 MB).',
      `über 1 MB muss ein klarer Fehler sein, kein gekappter Body: ${huge.message}`);
    ok('Antwort über 1 MB: Fehler "Antwort ist zu groß", kein stilles Kürzen');

    const medium = await host.run('netfull/measure', { payload: { url: `${base}/medium` } });
    assert.equal(medium.message, `status=200;len=${MEDIUM_BODY.length};json=${MEDIUM_PADDING}`,
      'Antwort unter 1 MB muss vollständig und JSON-parsebar ankommen');
    ok('Antwort ~200 KiB über ctx.fetch ist vollständig und JSON-parsebar');

    const pinned = { host: '127.0.0.1', port, address: '127.0.0.1', family: 4, protocol: 'http:' };
    const defaultCap = await pinnedRequest({
      target: `${base}/huge`,
      pinned,
      method: 'GET',
      headers: {},
      timeoutMs: 2000
    });
    assert.equal(defaultCap.status, 200);
    assert.equal(defaultCap.truncated, true, 'Default muss das Überschreiten melden');
    assert.equal(defaultCap.body.length, MAX_RESPONSE_BYTES, 'Default bleibt bei 64 KiB gekappt');
    const exactCap = await pinnedRequest({
      target: `${base}/data`,
      pinned,
      method: 'GET',
      headers: {},
      timeoutMs: 2000
    });
    assert.equal(exactCap.truncated, false, 'kleine Antworten sind nicht gekappt');
    ok('pinnedRequest-Default: 64 KiB + truncated=true (Webhook-Verhalten)');

    // --- 10. Timeout ------------------------------------------------------
    const silent = http.createServer(() => { /* antwortet nie */ });
    const silentPort = await listen(silent);
    try {
      await assert.rejects(
        () => quickjsFetch(
          { url: `http://127.0.0.1:${silentPort}/`, options: { timeout: 150 } },
          { capabilities: { network: true, 'network-private': true } }
        ),
        /Zeitüberschreitung nach 150 ms\./
      );
    } finally {
      await close(silent);
    }
    ok('Timeout meldet "Zeitüberschreitung nach 150 ms."');
  } finally {
    host.killAll();
    await close(server);
    fs.rmSync(root, { recursive: true, force: true });
  }

  console.log(`\n${passed} Plugin-Netzwerk-Tests bestanden.`);
}

main().catch((error) => {
  console.error('✗ Test fehlgeschlagen:', error && error.message ? error.message : error);
  console.error(error && error.stack ? error.stack : '');
  process.exit(1);
});
