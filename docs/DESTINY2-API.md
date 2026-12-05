# Destiny-2-Tool-API in Vita Deck

Vita Deck spricht die lokale Stream-Deck-API des Destiny 2 Tools direkt. Die
Brücke nutzt den Tool-Token im Header (`X-D2-Token`); Query-Tokens werden
nicht verwendet. Optional signiert sie jede Anfrage per HMAC
(`X-D2-Timestamp`/`X-D2-Signature`), wenn das Tool `requireLanHmac` verlangt.
Unterstützt wird die Tool-API **1.5.0** (App **1.5.4**) sowie ältere
kompatible Stände.

## Unterstützte Aktionen

| Vita-Deck-Aktion | Tool-Endpunkt | Parameter |
|---|---|---|
| Tool-Ansicht | `GET /action/view` | `view=overview\|builds\|week\|collection\|vendor` |
| Nächste/vorherige Ansicht | `GET /action/view/next\|prev` | — |
| Fokus | `GET /action/focus` | — |
| Meldung | `GET /action/toast` | `message` (max. 200) |
| Händler | `GET /action/vendor` | `hash`, optional `item` |
| Sammlung | `GET /action/collection` | `tab=overview\|crafting\|cleanup\|sources` |
| Wochenplan | `GET /action/week` | `filter=all\|must\|rec\|opt\|own` |
| Händler-Filter | `GET /action/vendors` | `wishlist=1\|0` |
| Rüstungs-Picker | `GET /action/picker` | `class=0\|1\|2` |
| Postfach-Zähler | `GET /action/postmaster/counter` | `on=1\|0` |
| Xûr-Erinnerung | `GET /action/xur/remind` | `on=1\|0` |
| Loadout | `GET /action/loadout` | `id` oder `name` |
| Loadout ergänzen | `GET /action/loadout/missing` | `id` oder `name` |
| Nächstes/vorheriges Loadout | `GET /action/loadout/next\|prev` | — |
| Checkliste | `GET /action/checklist` | — |
| Punkt umschalten | `GET /action/checklist/toggle` | `id` oder `text` |
| Punkt anlegen | `GET /action/checklist/add` | `text` |
| Checkliste zurücksetzen | `GET /action/checklist/reset` | — |
| Overlay | `GET /action/overlay[/show\|hide\|enter\|leave]` | — |
| Maus-Durchlassen | `GET /action/click-through` | — |
| Inventar / Postfach / Dashboard | `GET /action/inventory\|postmaster\|dashboard` | — |
| Einstellungen | `GET /action/settings` | `tab` |
| Notizen / Checkliste | `GET /action/notes\|checklist` | — |
| Xûr-Fenster | `GET /action/xur` (Alias `/action/xur/open`) | — |
| Inventar/Wunschliste neu laden | `GET /action/refresh-inventory\|refresh-wishlist` | — |
| Caches leeren | `POST /action/refresh` | — |
| Weekly-Digest | `POST /action/digest` | — |
| Poststelle sammeln | `POST /action/collect-postmaster` | — |
| Destiny 2 starten | `GET /action/game/launch` | — |
| Batch | `GET /action/batch` | `do=aktion[:param=wert],…` |
| Workflow | `POST /action/workflow` | JSON-Body mit `steps` |
| Webhook-Test | `GET /action/webhook/test` | — |
| Job abbrechen | `POST /jobs/{id}/cancel` | — |

`dryRun=1` wird für Loadout, Batch, Workflow, Digest und Poststelle
unterstützt. Die Vita Deck Aktion **Trockenlauf** setzt das automatisch.

## Neue Lesedaten

Die Brücke lädt zusätzlich zu Zusammenfassung, Status, Inventar, Weekly, Xûr,
Prioritäten, Loadouts, Aktionen, Checkliste, Materialien und Postfach:

| Ansicht | Endpunkt |
|---|---|
| Aktivitäten | `GET /activities` |
| Nightfall | `GET /nightfall` |
| Saison | `GET /season` |
| Crafting | `GET /crafting` |
| Händler-Wunschrollen | `GET /vendors?wishlist=1` |
| Godroll-Items | `GET /items?filter=godroll` |
| Händler-Details | `GET /vendor/{hash}` |
| Notizen | `GET /notes` |
| Erinnerungen | `GET /reminders` |
| Queue & API-Kennzahlen | `GET /queue` |
| Digest-Vorschau | `GET /digest/preview` |
| Tool-Suche | `GET /search?q=…` |

Die neuen Ansichten **Notizen**, **Erinnerungen**, **Queue & API** und
**Digest-Vorschau** lassen sich als Tasten mit `op: notes-view`,
`reminders-view`, `queue-view` bzw. `digest-view` anzeigen. Die **Tool-Suche**
nutzt `op: search` mit dem Suchbegriff im Feld **Ziel**; Ergebnisse aus Items,
Loadouts und Checkliste erscheinen als Detailansicht.

### HMAC-Signatur

Für `requireLanHmac` im Tool (oder eine Tool-API außerhalb von Loopback)
schaltet die PC-App unter **Verbindung → HMAC-Signatur** das Signieren ein.
Die Brücke sendet dann pro Anfrage:

```text
X-D2-Timestamp: <Unix-Sekunden>
X-D2-Signatur: HMAC-SHA256(token, METHOD\npfad\nsortierte-query\ntimestamp[\nbody])
```

Query-Parameter `token`, `sig` und `exp` werden nicht signiert; die Signatur
ist 120 Sekunden gültig. Der Testmock prüft den gleichen Algorithmus.

Diese Ansichten können als `stat`-Taste verwendet werden und haben eigene
Badges (`activities`, `nightfall`, `season`, `crafting`, `vendors`, `items`).
Nightfall, Saison, Crafting, Aktivitäten und Händler werden regelmäßig
aktualisiert. Händler-Details erscheinen für Tasten mit `op: vendor`.

## Freie API-Anfragen

Die Aktion **Eigene API-Anfrage** (`custom`) unterstützt:

- `GET`, `POST`, `PATCH`, `DELETE`
- optionalen JSON-Body (max. 8.000 Zeichen)
- jeden Pfad unterhalb der eingestellten Tool-Adresse

Beispiele:

```text
GET  /items?filter=godroll&limit=20
GET  /search?q=Gjallarhorn
GET  /notes
GET  /reminders
GET  /queue
GET  /auth/status
GET  /digest/preview
PATCH /checklist/c1        {"done":true}
POST /reminders            {"text":"Raid","at":"2026-11-25T18:00:00Z"}
DELETE /reminders/r-1
```

Der Body wird nur bei `POST`, `PATCH` und `DELETE` gesendet. Antworten mit
`ok:false` werden als Fehler angezeigt; HTTP 429 wird automatisch mit
`Retry-After` wiederholt.

## Workflow-Beispiel

```json
{
  "stopOnError": true,
  "timeoutMs": 10000,
  "steps": [
    { "action": "toast", "params": { "message": "Weekly-Reset" } },
    { "action": "view", "params": { "view": "week" } },
    { "action": "checklist/reset", "if": "checklist.mustOpen" }
  ]
}
```

Bedingungen: `if` (Pfad in `/state`), `equals`, `contains`, `not`, `gte`,
`lte`, `exists`. Maximal 30 Schritte.

### Workflow-Variablen

Vita Deck ersetzt vor dem Senden einfache Variablen aus dem letzten Status:

| Variable | Wert |
|---|---|
| `{{postmaster}}` | Postfach-Zähler |
| `{{vault}}` | Tresor-Zähler |
| `{{godrolls}}` | Godroll-Zähler |
| `{{checklistOpen}}` | offene Checklisten-Punkte |
| `{{xurActive}}` | `1` oder `0` |
| `{{player}}` | Spielername |
| `{{date}}` / `{{time}}` | PC-Datum/Uhrzeit |

Beispiel: `{"action":"toast","params":{"message":"Postfach: {{postmaster}}"}}`.

### Ein-Klick-Integration

Der Assistent schreibt die Tool-Konfiguration nicht blind: Er legt ein
Zeitstempel-Backup an, aktiviert `integrations.localApi`, setzt Port 7331 und
einen neuen Token und aktualisiert Vita Deck. Das Tool muss danach neu starten.

## Sicherheit und Grenzen

- Der Tool-Token bleibt in der lokalen Vita-Deck-Konfiguration und wird nie an
  die Vita gesendet.
- Schreibende Aktionen sind im Lesemodus des Tools und bei aktivem
  Vita-Deck-Lesemodus gesperrt.
- `custom` bleibt auf die konfigurierte Tool-Origin beschränkt; Redirects und
  fremde Hosts werden abgelehnt.
- Batch und Workflow laufen über die Tool-API; Vita Deck protokolliert nur
  Ergebnis und Dauer.

## API-Explorer

Unter **Verbindung ? API-Explorer** k�nnen Pfade direkt getestet werden:

- `GET`, `POST`, `PATCH`, `DELETE`
- optionaler JSON-Body
- Antwort als formatiertes JSON
- Schreibmethoden sind im Lesemodus blockiert

Damit lassen sich neue Tool-Endpunkte testen, bevor daraus eine Taste wird.

## Caching und Event-Stream

Die Br�cke sendet bei wiederholten GET-Anfragen `If-None-Match`, wenn das Tool
einen `ETag` liefert. `304`-Antworten werden aus dem lokalen Cache bedient.
Zus�tzlich verbindet sie sich mit `/events` (Server-Sent Events), sofern das
Tool den Stream anbietet; eingehende Events invalidieren den Status-Cache und
wecken Long-Poll-Clients sofort. F�llt der Stream aus, l�uft die normale
Polling-Logik weiter.

## Offline-Verhalten

Ist das Tool kurz nicht erreichbar, liefert `/api/status` den letzten guten
Stand mit `stale: true` und `staleAt`. Die Vita zeigt dann eine
`connection`-Ansicht mit �Offline � letzter Stand�. Schreibaktionen bleiben
gesperrt, bis das Tool wieder antwortet.
