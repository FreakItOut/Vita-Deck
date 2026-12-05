# Vita Deck – Brückenprotokoll v3

Die PC-App stellt im lokalen Netzwerk eine HTTP-API bereit, die von der
Vita-App genutzt wird. Alle Antworten sind JSON (UTF-8), sofern nicht anders
angegeben.

- **Port:** standardmäßig `7374/TCP`
- **Server-Suche:** `7375/UDP`
- **Protokoll:** 3
- **Transport:** HTTP, kein TLS (privates Heimnetz)
- **Bind-Adresse:** konfigurierbar; Standard `0.0.0.0`

## Authentifizierung

### Gerätekopplung (empfohlen)

Die Vita koppelt sich einmalig mit dem **Einmal-Kopplungscode** (oder der PIN,
wenn die Einmal-Kopplung deaktiviert ist), ohne ihn zu übertragen:

```http
GET /api/pair/challenge HTTP/1.1
```

```json
{
  "ok": true,
  "nonce": "…48 Hex-Zeichen…",
  "expires": 1763841294567,
  "serverTime": 1763841234567,
  "serverName": "DESKTOP-EXAMPLE",
  "version": "3.35.0",
  "protocol": 3,
  "minClientVersion": "1.3.0",
  "pairApproval": true
}
```

Die Vita berechnet `proof = HMAC-SHA256(Einmal-Code oder PIN, nonce)` und sendet:

```http
POST /api/pair HTTP/1.1
Content-Type: application/json

{ "nonce": "…", "proof": "…", "name": "PS Vita", "consoleId": "…32 Hex-Zeichen…" }
```

`consoleId` stammt aus `sceKernelGetOpenPsId()` und wird an das Geräte-Token
gebunden. Ist in der PC-App **Neue Kopplungen am PC bestätigen** aktiv, wartet
die Antwort, bis der Nutzer den Dialog bestätigt oder ablehnt (maximal 45 s).

Antwort (das Token wird nur einmal übertragen):

```json
{
  "ok": true,
  "deviceId": "0123456789ab",
  "deviceToken": "…64 Hex-Zeichen…",
  "consoleBound": true,
  "serverName": "DESKTOP-EXAMPLE",
  "serverTime": 1763841234567,
  "timeZoneOffset": 60,
  "version": "3.35.0",
  "protocol": 3,
  "minClientVersion": "1.3.0"
}
```

Die PC-App speichert das Token verschlüsselt (DPAPI). Die Vita speichert es in
`ux0:data/vitadeck/settings.txt`.

Der Einmal-Code ist sechsstellig, fünf Minuten gültig und wird nach einer
erfolgreichen Kopplung gelöscht. Ein neuer Code wird in der PC-App unter
**Verbindung** erzeugt und steckt auch im QR-Code. Die PIN bleibt für
Dashboard und PIN-basierte PC-Anfragen bestehen.

Jedes Gerät hat Rechte (`actions`, `screenshots`, `logs`, `deckEdit`,
`manageDevices`). Die Brücke prüft sie pro Endpunkt und antwortet bei fehlendem
Recht mit HTTP 403. Standard: Aktionen, Screenshots, Logs und Deck-Änderungen
erlaubt; Geräteverwaltung nur über die PC-App.

### Signierte Anfragen

Jede weitere Anfrage sendet:

```http
X-Vita-Deck: 1
X-VitaDeck-Client: PS Vita
X-VitaDeck-Version: 3.35.0
X-Vita-Device: 0123456789ab
X-Vita-Console: …32 Hex-Zeichen…
X-Vita-Nonce: …32 Hex-Zeichen…
X-Vita-Time: 1763841234567
X-Vita-Signature: …64 Hex-Zeichen…
```

Die Signatur ist:

```text
HMAC-SHA256(deviceToken,
  method + "\n" +
  pathname + query + "\n" +
  nonce + "\n" +
  time + "\n" +
  SHA256(body) als Hex)
```

- `time` ist Unix-Millisekunden; die Brücke akzeptiert ±10 Minuten.
- Jede Nonce wird pro Gerät einmal akzeptiert (Replay-Schutz).
- Bei `401` mit `"pairRequired": true` löscht die Vita ihr Token und koppelt
  sich mit der PIN neu.

### PIN-Fallback und Kompatibilität

Für ältere Clients kann die PIN weiterhin im Header `X-VitaDeck-Pin` gesendet
werden, solange `server.requireDevice` aus ist. Ist
`server.requireHeader` aktiv (Standard), muss zusätzlich `X-Vita-Deck: 1`
gesendet werden. Der Header schützt vor Browser-/CSRF-Zugriffen; die Brücke
lehnt Anfragen mit `Origin` grundsätzlich ab.

Vita-Apps vor 1.3.0 senden diesen Header nicht. Die Brücke antwortet dann mit
**HTTP 426**, `upgradeRequired: true` und `minClientVersion`. Nur wenn in der
PC-App **Kompatibilitätsmodus für Vita 1.2.x** aktiviert ist, akzeptiert sie
wieder den PIN-Fallback. Die PIN muss mindestens **6 Ziffern** haben.

Nach 8 falschen Anmeldeversuchen pro Minute wird die Quell-IP eine Minute mit
HTTP 429 gesperrt.

## Ratenbegrenzung

| Bereich | Limit |
|---|---|
| Lesen | 240 Anfragen/Minute/IP |
| Aktionen | 30 Anfragen/Minute/IP |
| Kopplung | 12 Anfragen/Minute/IP |

## Endpunkte

### `GET /api/ping` (ohne Anmeldung)

```json
{
  "ok": true,
  "app": "Vita Deck",
  "version": "3.35.0",
  "protocol": 3,
  "name": "DESKTOP-EXAMPLE",
  "running": true,
  "serverTime": 1763841234567,
  "timeZoneOffset": 60,
  "pairing": true,
  "minClientVersion": "1.3.0",
  "legacyCompat": false,
  "pairApproval": true,
  "requireDevice": false,
  "requireHeader": true
}
```

### `GET /api/hello` (ohne Anmeldung)

Meldet einen Client an und liefert die PC-Adresse.

### `GET /api/config`

Liefert das aktive Deck. Die Vita lädt diese Antwort beim Start, nach dem
Speichern der Einstellungen und wenn sich `configHash` in `/api/status` ändert.

```json
{
  "ok": true,
  "protocol": 3,
  "appVersion": "3.35.0",
  "serverName": "DESKTOP-EXAMPLE",
  "serverMac": "02:00:00:00:00:01",
  "serverTime": 1763841234567,
  "timeZoneOffset": 60,
  "readOnly": false,
  "title": "Vita Deck",
  "refreshSeconds": 12,
  "screenshotRetention": 30,
  "configHash": "a1b2c3d4e5f60718",
  "theme": {
    "accent": "#ff4655",
    "accent2": "#f3c66a",
    "bg": "#07080b",
    "panel": "#10131a",
    "text": "#e9eef9",
    "muted": "#8d9ab2"
  },
  "pages": [
    {
      "name": "Übersicht",
      "buttons": [
        {
          "id": "b_postmaster",
          "label": "Poststelle",
          "sub": "Einsammeln & prüfen",
          "icon": "postmaster",
          "color": "#f3c66a",
          "op": "stat",
          "target": "summary",
          "confirm": false,
          "badgeMode": "auto",
          "badgeKey": "postmaster",
          "badgeText": ""
        }
      ]
    }
  ],
  "generatedAt": 1763841234567
}
```

`pages` hat maximal 8 Einträge, `buttons` immer 8. Fehlende Tasten werden als
`op: "none"` geliefert. `favorite` markiert Tasten für die Favoriten-Seite.

Das lokale Konfigurationsschema der PC-App ist **v4**. Ältere v3-Dateien werden
beim Laden automatisch migriert; unbekannte Felder werden verworfen.

**Button-Felder**

| Feld | Werte |
|---|---|
| `op` | `stat`, `view`, `view-next`, `view-prev`, `loadout`, `loadout-missing`, `loadout-detail`, `loadout-next`, `loadout-prev`, `focus`, `toast`, `vendor`, `collection`, `week`, `vendors`, `picker`, `postmaster-counter`, `xur-remind`, `batch`, `workflow`, `webhook-test`, `job-cancel`, `checklist`, `checklist-toggle`, `checklist-add`, `checklist-reset`, `collect-postmaster`, `digest`, `overlay`, `click-through`, `inventory`, `postmaster`, `dashboard`, `settings`, `notes`, `mini`, `xur-window`, `refresh`, `refresh-inventory`, `refresh-wishlist`, `game-launch`, `macro`, `custom`, `page`, `none` |
| `target` | je nach Aktion: Ansicht, Stat-Schlüssel, Loadout-ID/Name, Händler-/Item-Hash, Tab, Filter, Klasse, Job-ID, Batch-Aktionen, Seitenindex, API-Pfad |
| `body` | optionaler JSON-Body für `workflow` und `custom` (max. 8.000 Zeichen) |
| `method` | `GET`, `POST`, `PATCH`, `DELETE` (nur `custom`/`workflow`) |
| `dryRun` | `true` für Loadout, Batch, Workflow, Digest und Poststelle |
| `span` | Spaltenbreite `1`–`4` (Default `1`, `wide` kompatibel als `2`) |
| `rows` | Zeilenhöhe `1`–`2` |
| `wide` | Kompatibilitätsfeld; `true` entspricht `span: 2` |
| `badgeMode` | `auto`, `none`, `text` |
| `badgeKey` | `auto`, `postmaster`, `vault`, `godrolls`, `checklist`, `xur`, `tasks`, `loadouts`, `light`, `reset`, `materials`, `commands`, `version`, `activities`, `nightfall`, `season`, `crafting`, `vendors`, `items` |
| `icon` | `postmaster`, `vault`, `star`, `calendar`, `xur`, `flag`, `loadout`, `grid`, `digest`, `overlay`, `refresh`, `pulse`, `build`, `back`, `collection`, `vendor`, `bolt`, `settings`, `check`, `week` |

Auf Deck-Ebene steuert `lowPower: true` den Akkuschonmodus (30 fps,
20-Sekunden-Refresh).

### `GET /api/status`

Aggregierte Live-Daten für Badges, Footer und Detailansichten. Die Brücke ruft
parallel die Lesendpunkte des Destiny 2 Tools ab und cached das Ergebnis kurz
(3,5 s). Die Felder `action`, `readOnly`, `serverTime`, `timeZoneOffset`,
`screenshotRequest`, `screenshotClear`, `logRequest` und `remote` werden auch
aus dem Cache frisch ergänzt. Bei einem Tool-Ausfall liefert die Brücke den
letzten guten Stand mit `stale: true` und `staleAt`; die erste Ansicht ist
dann `connection` mit dem Offline-Hinweis. `sse` meldet den Status des
optionalen Event-Streams.

Mit `?wait=2` (Sekunden, maximal 20) antwortet die Brücke erst bei einer
Änderung (Remote-Eingabe, Screenshot-Anfrage, Aktionsfortschritt) oder nach
Ablauf. Die Vita nutzt dieses Long-Poll für nahezu sofortige Fernsteuerung.

```json
{
  "ok": true,
  "online": true,
  "readOnly": false,
  "protocol": 3,
  "player": "FreakItOut#4812",
  "error": "",
  "serverTime": 1763841234567,
  "timeZoneOffset": 60,
  "generatedAt": 1763841234567,
  "configHash": "a1b2c3d4e5f60718",
  "screenshotRequest": 0,
  "screenshotClear": 0,
  "logRequest": 0,
  "stream": false,
  "streamFps": 1,
  "remote": {
    "id": 7,
    "buttons": 16384,
    "touch": null,
    "at": 1763841234567
  },
  "action": {
    "id": "b_loadout_1",
    "label": "Solar Titan · Raid",
    "op": "loadout",
    "running": true,
    "ok": null,
    "current": 1,
    "total": 1,
    "startedAt": 1763841234000,
    "finishedAt": 0,
    "message": "Loadout wird angewendet …"
  },
  "vita": {
    "ip": "192.168.1.50",
    "name": "PS Vita",
    "version": "3.35.0",
    "deviceId": "0123456789ab",
    "lastSeen": 1763841234000
  },
  "badges": {
    "b_postmaster": "7",
    "b_vault": "1042",
    "b_godrolls": "12"
  },
  "footer": [
    { "label": "Poststelle", "value": "7", "tone": "warn" },
    { "label": "Tresor", "value": "1042", "tone": "normal" },
    { "label": "Xûr", "value": "AKTIV", "tone": "accent" },
    { "label": "Reset", "value": "1 T 18 h", "tone": "normal" }
  ],
  "views": [
    {
      "key": "summary",
      "title": "Zusammenfassung",
      "sub": "Das Wichtigste auf einen Blick",
      "rows": [
        { "label": "Spieler", "value": "FreakItOut#4812", "tone": "normal" },
        { "label": "Poststelle", "value": "7", "tone": "warn" }
      ]
    }
  ],
  "loadouts": [
    { "id": "lo_solar_titan", "name": "Solar Titan · Raid", "classType": 0, "items": 10 }
  ],
  "cards": {
    "postmaster": 7,
    "vault": 1042,
    "godrolls": 12,
    "checklistOpen": 3,
    "xurActive": true,
    "xurItems": 5,
    "tasks": 3,
    "loadouts": 4,
    "characters": 3,
    "maxLight": 2019,
    "readOnly": false,
    "resetAt": 1763895600000,
    "weeklyResetAt": 1764072000000,
    "fetchedAt": 1763841230000
  }
}
```

**Farbtöne (`tone`)**: `normal`, `good`, `warn`, `bad`, `accent`, `muted`,
`missing`, `exotic`, `legendary`, `rare`, `uncommon`, `common`.

**Views**: `summary`, `status`, `inventory`, `weekly`, `xur`, `priorities`,
`loadouts`, `actions`, `checklist`, `materials`, `postmaster`, `reset`,
`version`, `commands` – jeweils mit bis zu 20 Zeilen. Die Vita zeigt maximal
9 Zeilen und scrollt den Rest.

Für jede Taste mit `op: "loadout"` oder `op: "loadout-detail"` liefert die
Brücke eine View `loadout:<Loadout-ID>` mit bis zu 20 Zeilen: Klasse, Ordner,
Tags, fehlende Teile, Waffen/Rüstung, Mods und Artifact-Perks. Items mit
`owned: false` oder `missing: true` werden als `FEHLT` markiert und mit dem
Tone `missing` eingefärbt; `rarity`/`tierType` liefern die Seltenheitsfarbe.

Bei nicht erreichbarem Destiny 2 Tool bleibt `ok: true`, aber `online` ist
`false`, `error` enthält die Ursache und `views` beginnt mit `connection`.
Schreibende Aktionen werden mit HTTP 403 abgelehnt, wenn `readOnly` aktiv ist.

### `POST /api/action`

Führt die Aktion einer Taste aus. Standardmäßig wartet die Antwort, bis die
Aktion abgeschlossen ist. Mit `?async=1` (oder `"async": true` im Body) startet
sie im Hintergrund und antwortet sofort.

```http
POST /api/action?async=1 HTTP/1.1
Content-Type: application/json

{ "id": "b_digest" }
```

Sofort-Antwort:

```json
{
  "ok": true,
  "accepted": true,
  "action": {
    "id": "b_digest",
    "label": "Weekly-Digest",
    "op": "digest",
    "running": true,
    "current": 0,
    "total": 1,
    "startedAt": 1763841234567
  }
}
```

Den Fortschritt liefert `/api/status` im Feld `action`. Ist die Aktion beendet,
steht `running: false`, `ok: true|false` und `message` bereit.

#### Neue Destiny-2-Aktionen (API 1.5)

Die Brücke mappt die neuen Tool-Endpunkte direkt auf Tastenaktionen:

| `op` | Destiny-2-Tool |
|---|---|
| `focus` | `GET /action/focus` |
| `toast` | `GET /action/toast?message=…` |
| `vendor` | `GET /action/vendor?hash=…[&item=…]` |
| `collection` | `GET /action/collection?tab=overview\|crafting\|cleanup\|sources` |
| `week` | `GET /action/week?filter=all\|must\|rec\|opt\|own` |
| `vendors` | `GET /action/vendors?wishlist=1\|0` |
| `picker` | `GET /action/picker?class=0\|1\|2` |
| `postmaster-counter` | `GET /action/postmaster/counter?on=1\|0` |
| `xur-remind` | `GET /action/xur/remind?on=1\|0` |
| `loadout-next` / `loadout-prev` | `GET /action/loadout/next\|prev` |
| `view-next` / `view-prev` | `GET /action/view/next\|prev` |
| `batch` | `GET /action/batch?do=…` |
| `workflow` | `POST /action/workflow` mit JSON-Body |
| `webhook-test` | `GET /action/webhook/test` |
| `job-cancel` | `POST /jobs/{id}/cancel` |

`custom` unterstützt zusätzlich `GET`, `POST`, `PATCH` und `DELETE` mit
optionalem JSON-Body. Damit sind auch `/items`, `/search`, `/notes`,
`/reminders`, `/queue`, `/auth/status` und die Checklisten-REST-Endpunkte
erreichbar. `workflow` und `custom` speichern den Body im lokalen Feld `body`.

### `POST /api/action/cancel`

Bricht eine laufende Aktion zwischen zwei Makro-Schritten ab.

```json
{ "ok": true }
```

### `POST /api/deck/move`

Tauscht zwei Tasten einer Seite. Benötigt das Geräterecht `deckEdit`;
sonst HTTP 403. Body: `{"page":0,"from":0,"to":1}`.

### `POST /api/deck/page`

Legt eine Seite an, dupliziert, löscht, benennt um oder verschiebt sie
(`deckEdit`, maximal 8 Seiten, die letzte Seite bleibt). Body:

```json
{ "op": "add", "index": 0 }
```

`op` ist `add`, `duplicate`, `delete`, `rename` (mit `name`) oder `move`
(mit `to`). Antwort: `{"ok":true,"op":"add","index":0,"pages":9}`.

### `POST /api/vita/screenshot/request`

Fordert einen Screenshot von der Vita an. Die Vita sieht die Anfrage beim
nächsten Statusabruf (`screenshotRequest`), erstellt ein PNG und lädt es hoch.

### `POST /api/vita/screenshot/clear`

Fordert das Löschen aller Screenshots auf der Vita an (`screenshotClear`).
Die Brücke verwirft außerdem ihr eigenes letztes Bild.

### `POST /api/vita/screenshot`

Roh-Upload eines PNG. Die Signatur deckt die Rohbytes ab. Die Vita begrenzt
die Datei auf 1,5 MB; die Brücke akzeptiert bis `MAX_SCREENSHOT_BYTES`
(2 MiB) und antwortet darüber mit **HTTP 413** (`ok: false`), ohne den letzten
gültigen Screenshot zu ersetzen. Ein Upload belegt keine globale Sperre:
Statusabrufe und Remote-Eingaben laufen währenddessen weiter.

### `POST /api/vita/log?name=boot.log`

Roh-Upload einer Vita-Logdatei (max. 512 KB). Die PC-App speichert sie redigiert
unter `logs/vita-*.log` und nimmt sie in das Support-Paket auf.

### `GET /api/vita/screenshot`

Liefert den letzten Screenshot als `image/png` (max. 10 Minuten alt).

### Fernsteuerung und Multi-Vita

Seit 3.33.0 hat jedes gekoppelte Gerät eine eigene Remote-Warteschlange (bis zu
8 Eingaben, kurze TTL). Die PC-App nutzt intern `bridge.remoteControl()`; für
eigene Clients gibt es diese authentifizierten Endpunkte:

| Endpunkt | Recht | Zweck |
|---|---|---|
| `POST /api/remote` | PIN oder Gerät | Eingabe an das eigene Gerät, mit `deviceId` an ein Ziel; PIN ohne `deviceId`: globale Queue |
| `POST /api/devices/remote` | PIN oder Gerät | Eingabe an `target: "all"`, eine Gruppe oder ein Gerät |
| `POST /api/devices/page` | PIN oder Gerät | Seitenwechsel (0–7) an ein Ziel, intern als L1/R1-Schritte |
| `GET /api/groups` | PIN oder Gerät | Gerätegruppen auflisten |
| `POST /api/groups/save` | `manageDevices` | Gruppe mit Name und Geräte-IDs speichern (max. 20) |
| `POST /api/groups/delete` | `manageDevices` | Gruppe löschen |
| `POST /api/webhooks/retry` | `manageDevices` | Dead-Letter-Eintrag erneut versuchen |
| `POST /api/webhooks/clear` | `manageDevices` | Dead-Letter-Liste leeren |

```http
POST /api/devices/page HTTP/1.1
Content-Type: application/json

{ "target": "group", "group": "grp_beispiel", "page": 3 }
```

`target` ist `device` (mit `deviceId`), `group` (mit `group`) oder `all`.
Ohne `manageDevices` darf ein Gerät nur sich selbst ansprechen (sonst **403**
`Dieses Gerät darf nur sich selbst fernsteuern.`). Die Tasten-Allowlist
(`rights.buttons`) gilt für den Aufrufer **und** für jedes Zielgerät; ist sie
gesetzt, sind per Roh-Maske nur Seitenwechsel (`0x400`/`0x800`) erlaubt und Touch
ist gesperrt (siehe unten). Antwort:

```json
{ "ok": true, "target": "group", "group": "grp_beispiel", "queued": 2, "deviceIds": ["0123456789ab", "a1b2c3d4e5f6"] }
```

Globale Eingaben werden als Fallback an Geräte ausgeliefert, damit PWA- und
PC-Befehle nicht verloren gehen. `/api/status` liefert `devices`,
`deviceGroups`, `webhookQueue`, `webhookDead`, `webhookQueueItems` und
`webhookDeadItems` für die Anzeige je Gerät.

`POST /api/remote` wertet `deviceId` wie ein Einzelziel aus: ohne `deviceId`
steuert ein gekoppeltes Gerät sich selbst, ein PIN-Aufrufer ohne Geräte-Auth
schreibt in die globale Queue. Für ein Gerät ohne `manageDevices` gilt dabei
dieselbe Regel wie oben — es darf nur sich selbst ansprechen (**403**
`Dieses Gerät darf nur sich selbst fernsteuern.`).

Geräte mit Button-Allowlist (`rights.buttons`) dürfen über eine Roh-Maske nur
Seitenwechsel senden (`0x400` links, `0x800` rechts); jede andere Taste wird mit
**403** `Die Tastenfreigabe erlaubt diese Remote-Eingabe nicht.` abgelehnt.
Touch ist bei gesetzter Allowlist immer gesperrt, weil sich Koordinaten nicht
auf erlaubte Button-IDs abbilden lassen. Zusätzlich prüft die Brücke die
Allowlist des **Zielgeräts**: Ist sie eingeschränkt und die Eingabe nicht
erlaubt, wird die gesamte Anfrage mit **403** abgelehnt und das Gerät in der
Meldung genannt — es findet kein Teilversand statt. `POST /api/devices/page`
bleibt davon unberührt, da es ausschließlich reine L1/R1-Schritte sendet.

### Webhook-Zustellung

Automationsregeln können Webhooks auslösen. Die Brücke stellt sie über eine
Queue zu (max. 100 Einträge):

- drei Versuche, Backoff 1/5/15 s, Timeout 5 s pro Versuch;
- danach Dead-Letter (max. 100), sichtbar und manuell erneut versuchbar
  (`manageDevices`);
- mit Secret: `X-Vita-Signature: sha256=<HMAC-SHA256>` über den exakten Body
  und `X-Vita-Timestamp` (Unix-Sekunden); der Zeitstempel steckt zusätzlich im
  JSON-Body;
- Ziele und Redirects werden gegen private, Loopback-, Link-Local- und
  Metadaten-Adressen geprüft (SSRF); private Ziele nur nach ausdrücklicher
  Freigabe;
- DNS wird pro Hop genau einmal aufgelöst; die Verbindung ist an die geprüfte
  Adresse gebunden (IP-Pinning), während `Host`-Header, SNI und
  Zertifikatsprüfung den Hostnamen verwenden;
- `ui.webhookQueuePersist` speichert die Queue ohne URL und Secret; Support-
  und Exportdateien enthalten keine wartenden Nutzdaten.

### Livebild (nur PC-intern)

`bridge.startStream(seconds, fps)` setzt `stream: true` für höchstens
300 Sekunden. Die PC-App fordert dann regelmäßig Screenshots an. Die Vita
überspringt im Livebild die Archivkopie und Rotation, damit die Speicherkarte
geschont wird. `bridge.stopStream()` beendet den Modus.

### Aktionsmetriken

`/api/status` und `/api/ping` liefern unter `metrics.d2` Anfragen, Fehler,
letzte Latenz, 429-Status und den Schutzschalter (`circuitOpenUntil`).
`bridge.actionHistory` enthält die letzten Aktionen mit Dauer und Ergebnis.

### `GET /openapi.json` (ohne Anmeldung)

Liefert die OpenAPI-3.0-Beschreibung der wichtigsten Brückenrouten. Praktisch
für eigene Clients und zum Abgleich mit dem Destiny 2 Tool.

### `GET /docs` (ohne Anmeldung)

Lesbare HTML-Übersicht der Endpunkte, Auth-Arten und Beispiele. Die Seite
verlinkt `/openapi.json` und `/api/ping` und enthält keine Secrets.

### `GET /api/metrics` (PIN, Gerät oder Session)

Metriken, Regel-Historie und Nutzungs-Heatmap. Gast-Sessions erhalten keine
Webhook-URLs oder Profilziele aus Automationsregeln; schreibende Aufrufe sind
für Gäste gesperrt.

### `POST /api/guest`

Erzeugt einen lesenden Gastlink (60 Minuten) für das PWA-Dashboard. Der Link
enthält ein Session-Token statt der PIN:

```json
{ "ok": true, "expires": 1763844834567, "url": "http://192.168.1.10:7374/dashboard?guest=…" }
```

### `GET /api/loadouts` (Anmeldung erforderlich)

Vereinfachte Loadout-Liste für die PC-App.

### `GET /api/health`

Alias für `/api/ping` (ohne Anmeldung).

## Server-Suche (UDP)

Die Vita sendet an `255.255.255.255:7375` und an die eigene
Subnetz-Broadcast-Adresse:

```text
VITADECK_DISCOVER_V1
```

Die PC-App antwortet unicast:

```text
VITADECK_SERVER_V1|<port>|<pc-name>|<protocol>
```

Beispiel: `VITADECK_SERVER_V1|7374|DESKTOP-EXAMPLE|3`

Antworten werden 1,8 Sekunden lang gesammelt und nach IP und Port dedupliziert.

## Client-Tracking

Die Vita sendet bei jeder Anfrage:

```http
X-Vita-Deck: 1
X-VitaDeck-Client: PS Vita
X-VitaDeck-Version: 3.35.0
X-Vita-Device: 0123456789ab
```

Die PC-App zeigt Clients und gekoppelte Geräte unter **Verbindung** mit
Version, letzter Aktivität und Anzahl der Aktionen.

## Sicherheit

- PIN nur zur Kopplung; danach HMAC-signierte Geräte-Tokens.
- Neue Kopplungen werden standardmäßig am PC bestätigt. Das Geräte-Token wird
  an die Konsolen-ID (`sceKernelGetOpenPsId`) gebunden; ein kopiertes Token von
  einer anderen Konsole wird abgelehnt.
- Die PIN hat mindestens 6 Ziffern.
- Eine optionale IPv4-Allowlist blockiert nicht erlaubte Adressen vor der
  Kopplung und vor allen Daten-Endpunkten (HTTP 403).
- Jeder Kopplungsversuch wird mit Ergebnis, IP, Name und Konsolen-ID auditiert.
- `X-Vita-Deck`-Header ist Pflicht für neue Clients; Browser-Anfragen mit
  `Origin` werden abgelehnt. Veraltete Clients erhalten HTTP 426, außer der
  Kompatibilitätsmodus ist bewusst aktiviert.
- Die Vita sendet Telemetrie-Header (`X-Vita-Battery`, `X-Vita-Charging`,
  `X-Vita-FreeRam`, `X-Vita-Uptime`, `X-Vita-Wifi`), die nur im PC angezeigt
  und nicht an das Destiny 2 Tool weitergegeben werden.
- Zeitpläne und verschlüsselte Config-Exporte bleiben lokal auf dem PC.
- Die Brücke bindet standardmäßig an alle Interfaces. Für mehr Isolation im
  PC unter **Verbindung → Netzwerk-Interface** die LAN-IP wählen.
- Keine Portweiterleitung von 7374/7375 ins Internet.
- Der Destiny-Token bleibt ausschließlich in der PC-Konfiguration (DPAPI) und
  wird nie an die Vita gesendet.
- Support-Pakete enthalten eine redigierte Konfiguration und redigierte Logs.
- Ausgehende Webhook- und Bridge-Ziele werden gegen SSRF geprüft; bei
  Webhooks wird jeder Hop erneut validiert und mit eigenem DNS-Pin verbunden.
- Webhook-Secrets sind verschlüsselt gespeichert und werden in Antworten,
  Logs und Exporten redigiert.
- Plugins laufen isoliert und benötigen signierte Manifeste mit
  `moduleHash`; die Prozess-Isolation dient der Verfügbarkeit und ist keine
  Sicherheitsgrenze gegen bösartigen nativen Code. Seit 3.35.0 gilt zusätzlich
  die Berechtigungs-Zustimmung: deklarierte `permissions` (`network`, `files`,
  `bridge`) werden ohne Zustimmung nicht gewährt (fail-closed), Teil-Zustimmung
  ist gültig und `plugins:setConsent(id, permissions)` speichert sie in
  `ui.pluginConsent`.

## Kompatibilität

- Protokollversion: **3**
- Vita Deck 3.35.0 nutzt Long-Poll, Konsolen-ID, Pairing-Freigabe,
  Multi-Vita-Remote (Gerät/Gruppe/Alle), Zoom/Zeitzone, Log-Upload und
  Screenshot-Aufräumen.
- Vita Deck 1.3.0 bleibt kompatibel (neue Felder werden ignoriert).
- Vita Deck 1.2.x benötigt den Kompatibilitätsmodus und erhält sonst HTTP 426.
- Getestet mit Destiny 2 Tool API `1.1.0` (Stream-Deck-API, Port 7331).
- Getestet auf PS Vita 3.60 (Ensō 11) mit Vitacompanion 1.10 und auf Vita3K
  3.74.
- Änderungen an der Tool-API können die Detailansichten beeinflussen;
  unbekannte Felder werden ignoriert.
