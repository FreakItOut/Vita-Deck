'use strict';

// Beispiel: In %APPDATA%\Vita Deck\plugins\ ablegen und in der App
// unter Verbindung → Plugins → Neu laden einlesen.

module.exports = {
  id: 'beispiel',
  name: 'Beispiel-Plugin',
  version: '1.0.0',
  description: 'Zeigt eine Benachrichtigung und liest den Tool-Status.',
  actions: {
    status: {
      title: 'Status melden',
      run: async (ctx) => {
        const summary = await ctx.request('/summary');
        const player = summary && summary.player ? summary.player : 'Hüter';
        ctx.notify('Beispiel-Plugin', `Status für ${player} geladen.`);
        return { ok: true, message: 'Status geladen.' };
      }
    },
    hallo: {
      title: 'Hallo',
      run: async (ctx) => {
        ctx.notify('Beispiel-Plugin', `Hallo ${ctx.sourceIp || 'PC'}!`);
        return { ok: true, message: 'Hallo gesendet.' };
      }
    }
  }
};
