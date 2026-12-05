# Plugins

Vita Deck lädt lokale JavaScript-Plugins aus:

```
%APPDATA%\Vita Deck\plugins\*.js
```

Im Portable-Betrieb liegt der Ordner unter
`VitaDeckData\plugins\*.js` neben der EXE.

## Sicherheitsmodell

Plugin-Code läuft **niemals** im Electron-Hauptprozess und niemals im
Renderer. Jedes Plugin bekommt einen eigenen Runner-Prozess
(`utilityProcess`, im Testbetrieb `child_process.fork`). Innerhalb dieses
Prozesses gibt es zwei Laufzeitumgebungen:

| Runtime | Ausführung | Isolationsgrenze |
|---|---|---|
| `quickjs` (Standard für unsignierte/untrusted Plugins) | QuickJS-WASM-Isolate | keine V8-/Node-Objekte, nur JSON-Hostfunktionen |
| `node` (nur signiert **und** vertraut) | Node-`vm` im Runner-Prozess | Prozess-Isolation, keine echte Vertraulichkeitsgrenze |

Die QuickJS-Isolate hat bewusst **kein** `require`, `process`, `Buffer`,
`fs`, `net`, `fetch`, `WebAssembly` oder eine Möglichkeit, an Host-Objekte
zu gelangen. `Function`, `eval`, `globalThis` und Promises bleiben innerhalb
der Isolate erlaubt; sie führen nicht aus ihr heraus. `import()` wird vom
Modul-Loader abgelehnt. Der Austausch mit dem Host erfolgt ausschließlich
über explizite Hostfunktionen, die JSON-Strings und primitive Werte
kopieren. Es werden keine Objekt-Referenzen an den Plugin-Code
weitergereicht.

Zusätzlich gelten pro Aktion:

- **16 MB** QuickJS-Heap (Memory-Limit),
- **512 KB** Stack-Limit,
- **5 s** Laufzeit, danach unterbricht der Interrupt-Handler die Isolate;
  der Runner-Prozess wird bei Bedarf hart beendet,
- maximal 1 MB Plugin-Quelldatei, 1 MB Datei-I/O und 1 MB Fetch-Antwort
  (darüber ein klarer Fehler).

Die Prozess-Isolation dient weiterhin der Verfügbarkeit (Absturz,
Endlosschleife, harter Kill). Die Vertraulichkeit gegen böswilligen
Plugin-Code leistet die QuickJS-Isolate.

## Runtime wählen

Die Runtime steht im Manifest (`manifest.json` neben der Plugin-Datei oder
im Plugin-Quelltext vor `actions`):

```js
module.exports = {
  id: 'mein-plugin',
  name: 'Mein Plugin',
  version: '1.0.0',
  runtime: 'quickjs',          // 'quickjs' | 'node'
  permissions: ['bridge'],     // network, network-private, files, bridge
  actions: { /* ... */ }
};
```

Regeln:

- **Unsigniert oder nicht vertraut:** immer `quickjs`. Ein ausdrücklich
  angefordertes `runtime: 'node'` wird mit klarer Fehlermeldung blockiert –
  es gibt **keinen stillen Node-Fallback**.
- **Signiert + vertraut:** `runtime: 'quickjs'` wird respektiert;
  `runtime: 'node'` erlaubt den bisherigen Node-Runner.
- **Signiert + vertraut ohne `runtime`:** bleibt aus Kompatibilitätsgründen
  auf `node` (bestehende Legacy-Plugins laufen unverändert).
- Ein `runtime`-Feld ist, wenn vorhanden, Teil des signierten kanonischen
  Manifests. Nachträgliches Ändern bricht die Signatur.

Die Vertrauensgrenze ist damit explizit: Nur wer eine gültige Signatur
eines vertrauten Publishers besitzt, kann Node-Code ausführen. Alles andere
läuft in QuickJS.

## Plugin-API v2

```js
'use strict';

module.exports = {
  id: 'mein-plugin',            // a-z, 0-9, -, _; 2–32 Zeichen
  name: 'Mein Plugin',
  version: '1.0.0',
  description: 'Kurze Beschreibung',
  runtime: 'quickjs',
  permissions: ['bridge'],
  actions: {
    'hallo': async (ctx, payload) => {
      const summary = await ctx.bridge.get('/summary');
      const player = summary && summary.player ? summary.player : 'Hüter';
      ctx.toast('Mein Plugin', `Hallo ${player}!`);
      return { ok: true, message: 'Hallo gesendet.' };
    }
  }
};
```

`actions` ist ein Objekt aus `key → async (ctx, payload)`. `payload` ist die
Deck-Taste bzw. das vom Host übergebene Payload-Objekt. Die alte Form
`actions: { key: { title, run: async (ctx) => ... } }` wird weiterhin
unterstützt (auch in QuickJS); `title` steuert die Anzeige im Deck-Editor.
Die Aktion erscheint als `mein-plugin/hallo`.

### ctx

| Feld | Bedeutung |
|---|---|
| `ctx.id`, `ctx.name`, `ctx.permissions`, `ctx.runtime` | Metadaten |
| `ctx.sourceIp` | Auslösendes Gerät |
| `ctx.button` | Kopie der Deck-Taste |
| `ctx.toast(title, body?)` | Benachrichtigung an die Vita (ein Argument = Text) |
| `ctx.view(value)` | Ansichts-/Statusobjekt an den Host (max. 8 KB JSON) |
| `ctx.log/warn/error(message)` | Eintrag im Vita-Deck-Log |
| `ctx.action(name, payload)` | Andere Aktion **desselben** Plugins ausführen (max. 4 Ebenen) |
| `ctx.bridge.get(path, options?)` | Brücken-GET, nur mit `bridge` |
| `ctx.request(path, options?)` | Alias für `ctx.bridge.get` (API v1) |
| `ctx.fetch(url, options?)` | HTTP(S), nur mit `network`; Loopback/private Ziele zusätzlich nur mit `network-private` |
| `ctx.files.readText(path)` | Datei im Plugin-Ordner lesen, nur mit `files` |
| `ctx.files.writeText(path, data)` | Datei im Plugin-Ordner schreiben, nur mit `files` |
| `ctx.files.list(path)` | Ordner auflisten, nur mit `files` |
| `ctx.files.readFile/writeFile` | Alias für `readText/writeText` (API v1) |

`ctx.files` arbeitet synchron (wie in API v1); `await` ist trotzdem erlaubt.
`ctx.fetch` und `ctx.bridge.get` liefern Promises.

#### `ctx.fetch` und SSRF-Schutz

`ctx.fetch` nutzt dieselbe Netzwerk-Policy wie ausgehende Webhooks
(`electron/net-policy.js`):

- **Ein DNS-Lookup pro Anfrage.** Alle Datensätze der Antwort werden geprüft;
  gemischte Antworten aus öffentlichen und privaten Adressen werden komplett
  abgelehnt.
- **IP-Pinning.** Die Verbindung geht an genau die geprüfte Adresse; ein
  zweites Lookup beim Verbindungsaufbau findet nicht statt (DNS-Rebinding
  ist wirkungslos). `Host`-Header und TLS-SNI bleiben der Hostname, ein
  `Host`-Header aus den Plugin-Optionen wird verworfen.
- **`network` allein bedeutet öffentliches Internet.** Loopback
  (`127.0.0.0/8`, `::1`), private Netze (`10/8`, `172.16/12`, `192.168/16`,
  `100.64/10`, `fc00::/7`) und lokale Namen (`localhost`, `*.local`,
  `*.internal`, `*.home.arpa`) sind ohne `network-private` gesperrt. Die
  Fehlermeldung nennt die fehlende Permission.
- **`network-private` ist ein eigenes Opt-in** und setzt `network` voraus.
  Ohne `network` bleibt `ctx.fetch` komplett gesperrt (kein `ctx.fetch` im
  Plugin-Kontext, RPC meldet `Netzwerk gesperrt`).
- **Immer gesperrt**, auch mit `network-private`: Link-Local
  (`169.254.0.0/16`, `fe80::/10`) – dazu gehören Cloud-Metadaten-Endpunkte
  wie `169.254.169.254` –, Multicast, `0.0.0.0`, `::` und reservierte
  Bereiche.
- **Redirects werden nicht verfolgt.** `ctx.fetch` gibt 3xx inklusive
  `Location`-Header als Antwort an das Plugin zurück. Das Plugin entscheidet
  selbst, ob es einem Ziel folgt – und der nächste Aufruf wird wieder neu
  geprüft und gepinnt.
- **Grenzen:** nur `http:`/`https:`, Timeout 100–5000 ms (Standard 5000 ms),
  maximal 32 Antwort-Header und **1 MB Antwort-Body**. Größere Antworten
  werden mit `Antwort ist zu groß (max. 1 MB).` abgelehnt – der Body wird
  **nicht** still gekürzt, damit ein Plugin kein abgeschnittenes JSON als
  gültige Antwort weiterverarbeitet.

Bestehende Plugins, die mit `network` lokale Dienste (Brücke, OBS, Router,
Vitacompanion) angesprochen haben, brauchen künftig `network-private` – also
eine geänderte Rechte-Deklaration und damit eine erneute Zustimmung. Reine
Internet-Ziele funktionieren unverändert.

### Berechtigungen und Zustimmung

Plugins deklarieren ihre Rechte im Manifest (`permissions`). Unbekannte
Einträge werden ignoriert. Deklariert ein Plugin keine Permissions oder ein
leeres Array, gibt es nichts zu bestätigen; das bisherige Verhalten bleibt
erhalten.

| Permission | Erlaubt |
|---|---|
| `network` | `ctx.fetch` ins öffentliche Internet (nur `http:`/`https:`, max. 5 s, max. 1 MB Antwort, max. 32 Header); Zieladresse wird geprüft und per DNS-Pinning gebunden |
| `network-private` | zusätzlich Loopback- und private Netze (eigenes Opt-in, setzt `network` voraus); Link-Local/Multicast bleiben immer gesperrt |
| `files` | `ctx.files.*` ausschließlich im Plugin-Ordner; Pfad-Traversal und Symlinks/Junctions nach außen werden blockiert |
| `bridge` | `ctx.bridge.get`/`ctx.request`; nur freigegebene GET-Pfade der Tool-Brücke, festes Timeout |

Deklarierte Rechte werden **nicht automatisch gewährt**. Beim ersten Laden
mit deklarierten Rechten blockiert der Host das Plugin
(`blocked: true`, `loaded: false`,
`lastError: 'Berechtigungen wurden noch nicht bestätigt.'`,
`consentRequired: true`, `grantedPermissions: []`,
`pendingPermissions: <alle deklarierten>`). Die Oberfläche fragt den Nutzer
und ruft danach

```js
window.vita.plugins.setConsent(id, permissions); // IPC plugins:setConsent
```

auf. `permissions` ist ein Array aus deklarierten Rechten; alles, was fehlt,
ist ausdrücklich abgelehnt. `null` (oder `[]`) lehnt alle ab. Die Angabe wird
als Teilmenge gespeichert: Ein Plugin mit `files` und `network` darf `files`
erlaubt bekommen, während `network` gesperrt bleibt. `setConsent` schreibt
`declared` immer aus dem Manifest, nie aus dem Client-Argument, und weist
Rechte ab, die das Plugin nicht deklariert.

Effektiv gewährt werden immer nur die Rechte, die deklariert **und**
erlaubt sind (`deklariert ∩ erlaubt`). Diese Rechte steuern die
Capabilities im Runner (`ctx.fetch`, `ctx.files`, `ctx.bridge`). Sie ersetzen
**nicht** die Sandbox: QuickJS-Isolation, Prozessgrenze, Zeit- und
Speicherlimits gelten unabhängig von der Zustimmung.

`network-private` ist eine **eigene** Permission und wird separat bestätigt.
Wer einem Plugin `network` erlaubt, erlaubt damit noch keinen Zugriff auf
Loopback- oder private Adressen; umgekehrt nützt ein erlaubtes
`network-private` nichts, solange `network` fehlt. Ein Plugin, das
`network-private` neu deklariert, löst wegen der geänderten Rechte-Menge
eine erneute Zustimmung aus.

Erneut gefragt wird, wenn

- kein Consent-Record für die Plugin-ID existiert,
- sich die Menge der deklarierten Rechte ändert (`record.declared` weicht von
  der aktuellen Deklaration ab; bei Alt-Records ohne `declared` gilt
  `permissions` als damalige Menge),
- das Plugin unsigniert ist und sich sein Code ändert (`moduleHash`, SHA-256
  der Plugin-Datei).

Bei signierten **und** vertrauten Plugins deckt Signatur + Trust den Code ab;
dort löst eine reine Code-Änderung keine erneute Frage aus, nur eine
geänderte Rechte-Menge. Beim erneuten Fragen wird nichts stillschweigend
weitergewährt (`grantedPermissions: []`); `pendingPermissions` enthält nur
die noch nicht erlaubten Rechte (bei einer neuen Deklaration also nicht die
bereits erlaubten), `consentDenied` die früher ausdrücklich abgelehnten und
`consentPreviousPermissions` die bisher erlaubten – damit hakt der Dialog
nichts fälschlich aus.

**Ablehnen** (`null`/`[]`) ist eine gültige Entscheidung: `consentRequired`
ist danach `false`, `grantedPermissions` ist leer, `pendingPermissions` und
`consentDenied` nennen die deklarierten Rechte, und das Plugin lädt mit null
Capabilities. `ctx.files`/`ctx.fetch`/`ctx.bridge` fehlen dann; ein
Dateizugriff schlägt mit „Dateien gesperrt“ fehl.

Der Record liegt im Config-Store unter `ui.pluginConsent`:

```json
{
  "ui": {
    "pluginConsent": {
      "mein-plugin": {
        "permissions": ["files"],
        "declared": ["files", "network"],
        "at": "2026-11-27T09:30:00.000Z",
        "moduleHash": "…64 Hex-Zeichen…",
        "publisher": "acme"
      }
    }
  }
}
```

`permissions` ist die erlaubte Teilmenge, `declared` die bei der Zustimmung
deklarierte Menge. Beim Laden der Konfiguration werden beide nach denselben
Regeln bereinigt (nur bekannte Permissions, max. 16 Einträge) und höchstens
100 Records, IDs bis 64 Zeichen und eine plausible ISO-Zeit akzeptiert;
unvollständige Einträge werden verworfen (dann wird erneut gefragt). Fehlt
`declared` in einem Alt-Record, wird es beim Laden auf `permissions`
zurückgeführt (Migration ohne Datenverlust). Bei `plugins:uninstall` löscht
der Host den Record der Plugin-ID, damit eine später gleichnamige Datei kein
Alt-Consent erbt.

Der Host validiert `setConsent` nur (Teilmenge der deklarierten Rechte) und
schreibt nicht selbst in den Store: `main.js` übergibt einen
`onConsent(id, record)`-Callback, der den Record speichert (`record === null`
löscht ihn), danach lädt der Host das Plugin neu. Antwort:
`{ ok, id, granted, pending, error?, plugins }` – dieselbe Form wie
`plugins:setEnabled`.

Für `quickjs` gilt strikt: **ohne bestätigte Permission ist der jeweilige
Zugriff gesperrt** (`ctx.files`/`ctx.fetch`/`ctx.bridge` fehlen dann).
Für den Legacy-Node-Runner bleibt das bisherige Verhalten: Fehlt ein
`permissions`-Array ganz, gilt die Brücke als erlaubt. Das betrifft nur
signierte+vertraute Plugins.

### Ergebnis

Die Aktion gibt einen String oder ein JSON-serialisierbares Objekt zurück:

```js
return { ok: true, message: 'Kurztext' };   // max. 160 Zeichen
return { ok: false, error: 'Fehlertext' };  // max. 200 Zeichen
```

Ein geworfener Fehler wird als fehlgeschlagene Aktion gemeldet. Stacktraces
werden auf eine kurze Meldung begrenzt. Rückgabewerte werden in der Isolate
serialisiert; nicht serialisierbare oder zu große Ergebnisse werden
abgelehnt.

### QuickJS-Grenzen

- Kein `require`, kein `process`, kein `Buffer`, kein `fs`, kein `net`.
- `setTimeout`/`clearTimeout`/`queueMicrotask` sind verfügbar (max. 32 Timer,
  max. 5 s Verzögerung, Timer enden mit der Aktion).
- `setInterval` ist nicht verfügbar.
- Es gibt keinen Node-Modul-Loader; `import()` wird abgelehnt.
- `TextEncoder`, `TextDecoder`, `URL`, `atob`/`btoa` stellt QuickJS nicht
  bereit. Solche Legacy-Plugins müssen auf die Host-RPCs umgestellt oder als
  signiertes+vertrautes Node-Plugin betrieben werden.
- `ctx.files`/`ctx.toast`/`ctx.view`/`ctx.log` sind synchron; `fetch`,
  `bridge` und `action` sind asynchron.

## Status und Diagnose

`list()` liefert pro Plugin unter anderem:

```js
{
  id, name, version, enabled, loaded, signed, trusted, blocked,
  runtime: 'quickjs' | 'node',
  sandbox: 'quickjs' | 'node',
  memoryLimit: 16777216,   // 0 bei Node
  lastError, permissions, grantedPermissions, pendingPermissions,
  consentDenied, consentPreviousPermissions,
  consentRequired, consentAt, consentStale, actions
}
```

`permissions` ist die Deklaration, `grantedPermissions` die **effektive**
erlaubte Teilmenge, `pendingPermissions` die noch nicht erlaubten
deklarierten Rechte und `consentDenied` die ausdrücklich abgelehnten.
`consentPreviousPermissions` sind die im Consent-Record gespeicherten und
weiterhin deklarierten Rechte – auch im Stale-Fall, in dem
`grantedPermissions` fail-closed leer ist; so kann der Dialog bereits
erlaubte Rechte vorhaken. Ohne Record ist die Liste leer.
`consentRequired` ist nur bei fehlendem oder veraltetem Record `true`; eine
Teil-Zustimmung ist eine Entscheidung. `consentAt` ist der Zeitpunkt der
letzten Entscheidung, `consentStale` zeigt einen vorhandenen, aber nicht mehr
passenden Record (geänderte Rechte oder geänderter Code). `logs(id)` enthält
dieselben Consent-Felder und die letzten Log-Einträge.

## Neu laden

**Verbindung → Plugins → Neu laden** liest den Ordner ohne App-Neustart neu
ein. Fehlerhafte Dateien werden im Plugin-Bereich und im Log angezeigt.
Ein blockiertes `runtime: 'node'` erscheint als gesperrtes Plugin mit
klarer Fehlermeldung.

## Stream-Deck-Plugin

`VitaDeck.streamDeckPlugin` liegt im Paket und lässt sich unter
**Verbindung → Plugins → Stream-Deck-Plugin** speichern. Nach dem
Doppelklick installiert die Elgato-Software das Plugin. In den Einstellungen
der Aktion werden PC-Adresse, Port, PIN und wahlweise eine Tasten-ID oder
eine eigene Operation eingetragen.

Das Stream-Deck-Plugin nutzt die klassische PIN-Authentifizierung der
Brücke. Es benötigt keine zusätzliche npm-Abhängigkeit, ist aber ohne
Stream-Deck-Hardware nur statisch geprüft.
