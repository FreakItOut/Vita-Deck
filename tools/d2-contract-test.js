'use strict';

const fs = require('node:fs');
const path = require('node:path');

const toolRoot = process.env.D2_TOOL_PATH || 'C:\\Users\\FreakItOut\\Documents\\Destiny 2 Tool';
const commandsFile = path.join(toolRoot, 'electron', 'api-commands.js');
if (!fs.existsSync(commandsFile)) {
  console.log(`D2-Contract: übersprungen (${commandsFile} fehlt).`);
  process.exit(0);
}

const { LOCAL_API_COMMANDS } = require(commandsFile);
const { D2_ACTIONS: expectedActions, D2_READS: expectedReads } = require('../electron/d2-paths');
const available = new Set(LOCAL_API_COMMANDS.map((entry) => `${entry.method} ${entry.path}`));

const missing = [];
for (const action of expectedActions) {
  if (!available.has(`GET ${action}`) && !available.has(`POST ${action}`)) missing.push(`GET/POST ${action}`);
}
for (const read of expectedReads) {
  if (!available.has(`GET ${read}`)) missing.push(`GET ${read}`);
}

if (missing.length) {
  console.error(`D2-Contract: ${missing.length} Pfad(e) fehlen in ${commandsFile}:`);
  for (const entry of missing) console.error(`  - ${entry}`);
  process.exit(1);
}
console.log(`D2-Contract: ${expectedActions.length + expectedReads.length} Pfade vorhanden.`);
