'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseStreamDeckProfile } = require('../electron/streamdeck-import');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vitadeck-sdprofile-'));
try {
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({
    Name: 'Testprofil',
    Pages: { Pages: ['PAGE-1'] }
  }));
  fs.mkdirSync(path.join(root, 'Profiles', 'PAGE-1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Profiles', 'PAGE-1', 'manifest.json'), JSON.stringify({
    Name: 'D2 Seite',
    Controllers: [{
      Type: 'Keypad',
      Actions: {
        '0,0': { UUID: 'com.elgato.streamdeck.page.next', Name: 'Nächste Seite', States: [{ Title: 'Weiter' }] },
        '1,0': {
          UUID: 'com.elgato.streamdeck.system.website',
          Name: 'Website',
          Settings: { URL: 'http://127.0.0.1:7331/action/view?view=week' },
          States: [{ Title: 'Woche' }]
        },
        '2,0': { UUID: 'com.elgato.streamdeck.profile.openchild', Name: 'Ordner', States: [{ Title: 'Ordner' }] }
      }
    }]
  }));
  const deck = parseStreamDeckProfile(root);
  assert.equal(deck.title, 'Testprofil');
  assert.equal(deck.pages.length, 1);
  assert.equal(deck.pages[0].name, 'D2 Seite');
  assert.equal(deck.pages[0].buttons[0].op, 'page');
  assert.equal(deck.pages[0].buttons[1].op, 'custom');
  assert.equal(deck.pages[0].buttons[1].target, '/action/view?view=week');
  assert.equal(deck.pages[0].buttons[2].op, 'none');
  console.log('Stream-Deck-Import: Seiten, Navigation und D2-URLs OK');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
