'use strict';

/*
 * Vergleicht die vom Tool veröffentlichte OpenAPI-Beschreibung mit den
 * Pfaden, die die Brücke erwartet. Neue Pfade sind ein Hinweis, fehlende
 * Pfade sind ein Fehler (das Tool hat etwas entfernt oder umbenannt).
 */

const { createMockServer } = require('./mock-d2');
const { D2_ALL_PATHS, normalizePath } = require('../electron/d2-paths');

async function main() {
  const mock = createMockServer({ port: 7396 });
  await mock.start();
  try {
    const response = await fetch('http://127.0.0.1:7396/openapi.yaml', {
      headers: { 'X-D2-Token': mock.token }
    });
    if (!response.ok) throw new Error(`OpenAPI HTTP ${response.status}`);
    const text = await response.text();
    const paths = new Set();
    let inPaths = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^paths:\s*$/.test(line)) { inPaths = true; continue; }
      if (!inPaths) continue;
      if (/^\S/.test(line)) break;
      const match = line.match(/^ {2}(\/[^:]+):\s*$/);
      if (match) paths.add(normalizePath(match[1]));
    }
    const expected = new Set(D2_ALL_PATHS.map(normalizePath));
    const removed = [...expected].filter((entry) => !paths.has(entry));
    const added = [...paths].filter((entry) => !expected.has(entry));
    console.log(`OpenAPI: ${paths.size} Pfade, ${added.length} neu, ${removed.length} fehlend.`);
    if (added.length) console.log(`  Neu: ${added.join(', ')}`);
    if (removed.length) {
      console.error(`  Fehlend: ${removed.join(', ')}`);
      process.exitCode = 1;
    }
  } finally {
    await mock.stop();
  }
}

main().catch((error) => {
  console.error('OpenAPI-Abgleich fehlgeschlagen:', error.message);
  process.exit(1);
});
