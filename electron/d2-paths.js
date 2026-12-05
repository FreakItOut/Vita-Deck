'use strict';

// Pfade, die die Vita-Deck-Brücke vom Destiny-2-Tool erwartet.
// Wird vom Contract-Test, vom OpenAPI-Abgleich und vom Doctor genutzt.
const D2_ACTIONS = [
  '/action/view', '/action/view/next', '/action/view/prev', '/action/focus', '/action/toast',
  '/action/vendor', '/action/collection', '/action/week', '/action/vendors', '/action/picker',
  '/action/postmaster/counter', '/action/xur/remind', '/action/xur', '/action/xur/open',
  '/action/loadout', '/action/loadout/missing', '/action/loadout/next', '/action/loadout/prev',
  '/action/checklist', '/action/checklist/toggle', '/action/checklist/add', '/action/checklist/reset',
  '/action/overlay', '/action/overlay/show', '/action/overlay/hide', '/action/overlay/enter',
  '/action/overlay/leave', '/action/click-through', '/action/inventory', '/action/postmaster',
  '/action/dashboard', '/action/settings', '/action/notes', '/action/refresh-inventory',
  '/action/refresh-wishlist', '/action/refresh', '/action/digest', '/action/collect-postmaster',
  '/action/game/launch', '/action/batch', '/action/workflow', '/action/webhook/test'
];

const D2_READS = [
  '/summary', '/status', '/inventory', '/weekly', '/xur', '/priorities', '/loadouts', '/actions',
  '/checklist', '/materials', '/postmaster', '/version', '/reset', '/commands', '/activities',
  '/nightfall', '/season', '/crafting', '/vendors', '/items', '/vendor/{hash}', '/loadout',
  '/auth/status', '/queue', '/notes', '/reminders', '/search', '/digest/preview',
  '/characters', '/metrics', '/metrics.txt', '/audit', '/logs', '/tokens', '/changelog',
  '/openapi.yaml'
];

const D2_ALL_PATHS = [...new Set([...D2_ACTIONS, ...D2_READS])];

function normalizePath(path) {
  return String(path || '').replace(/\{[^}]*\}/g, '{}');
}

module.exports = { D2_ACTIONS, D2_READS, D2_ALL_PATHS, normalizePath };
