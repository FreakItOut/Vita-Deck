# Audit-Kette und Checkpoint

Die Audit-Kette (`audit-chain.json` im Benutzerprofil) protokolliert Aktionen
und Kopplungen als SHA-256-Hashkette. Sie ist auf 500 Einträge begrenzt; ältere
Einträge werden verworfen. Seit Format **v2** hält ein Checkpoint am
Kettenanfang fest, dass und wo gekürzt wurde.

## Dateiformat v2

```json
{
  "version": 2,
  "entries": [
    { "at": 1764200000000, "kind": "action", "dataHash": "…", "prevHash": "…", "hash": "…" }
  ],
  "checkpoint": {
    "count": 500,
    "dropped": 1,
    "firstHash": "…",
    "firstPrevHash": "…",
    "at": 1764200000000,
    "anchor": "…64 hex…",
    "mac": "…64 hex… oder \"\""
  }
}
```

- `dropped` zählt alle jemals verworfenen Einträge (nicht nur ein Boolean).
- `firstHash`/`firstPrevHash` sind der aktuelle Kettenanfang.
- `anchor = SHA-256(canonicalJson({ count, dropped, firstHash, firstPrevHash, at }))`.
- `mac = HMAC-SHA256(auditKey, anchor)`, nur wenn ein Schlüssel vorliegt, sonst `""`.

Die Datei wird atomar geschrieben (temp + rename). Nach jedem Append und nach
jedem Trimmen wird der Checkpoint neu gebaut und mitgespeichert.

Ein **nacktes Array** (Format v1) wird weiterhin gelesen: `entries` werden
übernommen, `checkpoint = null`. Beim nächsten Append entsteht v2.

## Was der Checkpoint beweist

- **Kürzung ist sichtbar und bleibt sichtbar.** `dropped > 0` und
  `trimmed = true` überleben Neustarts; vorher ging der Hinweis beim Beenden
  verloren.
- **Der Anfang ist benannt.** `firstHash`/`firstPrevHash` sagen, welcher
  Eintrag der neue Anfang ist. Wird der erste Eintrag gelöscht oder durch
  einen selbstkonsistent neu berechneten ersetzt, meldet die Prüfung
  `brokenAt: 0` mit `reason: "checkpoint"`.
- **Der Checkpoint selbst ist gesiegelt.** Eine nachträgliche Änderung an
  `count`, `dropped`, `firstHash`, `firstPrevHash` oder `at` bricht den
  Anker-Hash. Auch ein fehlender Checkpoint in einer v2-Datei gilt als Fehler.
- **Mit Schlüssel zusätzlich authentifiziert.** `mac` bindet den Anker an den
  Audit-Schlüssel (`audit-key.bin`, per `safeStorage` geschützt). Ein
  gekipptes MAC-Byte ergibt `reason: "checkpoint-mac"`.

## Was er **nicht** beweist

- **Ohne Schlüssel** kann jeder mit Schreibzugriff Kette *und* Checkpoint
  konsistent neu berechnen. Der Anker ist dann nur eine Prüfsumme gegen
  versehentliche Änderungen, kein Schutz gegen einen Angreifer mit
  Dateizugriff.
- **Mit `safeStorage`-Schlüssel** gilt der Schutz nur bis zur Grenze des
  Benutzerkontos bzw. des Betriebssystem-Schlüsselbunds. Wer als derselbe
  Benutzer Code ausführen oder den Schlüssel abgreifen kann, kann auch neu
  signieren.
- **Auf einem anderen Rechner** ist der HMAC nicht prüfbar. Die Kette bleibt
  dann hash-verankert (`anchored: "hash"`, `macVerified: false`, `ok: true`) –
  das ist kein Fehler, sondern eine dokumentierte Grenze. Zum externen Prüfen
  die Datei mit dem Schlüssel des Ursprungsrechners verifizieren.
- Der Checkpoint schützt **nur den Anfang**, nicht das Ende: Er beweist nicht,
  dass keine *neuesten* Einträge fehlen. (Ein `count`-Abgleich erkennt
  gekürzte Dateien, aber nicht eine vollständig neu geschriebene Geschichte.)

## Legacy-Migration (v1)

Beginnt eine v1-Kette nicht bei `GENESIS` (`000…0`), wurde sie bereits
gekürzt. Beim Laden wird dann sofort ein Checkpoint mit `dropped: 0`
(unbekannte Anzahl) angelegt und als v2 gespeichert. Das **beweist nichts über
die Vergangenheit** – die Zahl der damals verworfenen Einträge ist unbekannt.
Es verhindert aber, dass künftiges Kürzen unbemerkt bleibt.

## Status und Prüfung

`auditStatus()` liefert:

| Feld | Bedeutung |
| --- | --- |
| `ok` | nur `true`, wenn `status === "ok"` |
| `count`, `brokenAt` | wie bisher |
| `status` | `ok` oder `corrupt` |
| `reason` | `""`, `missing`, `unreadable`, `chain`, `checkpoint`, `checkpoint-mac` |
| `trimmed` | `dropped > 0` oder Anfang nicht bei `GENESIS` (Legacy-Trim) |
| `dropped` | kumulierte verworfene Einträge |
| `checkpointAt` | Zeitpunkt des Checkpoints (0, wenn keiner existiert) |
| `anchored` | `hmac`, `hash` oder `none` |
| `macVerified` | `true`/`false` bei vorhandenem MAC und Schlüssel, sonst `null` |

`verifyAuditChain()` prüft zusätzlich zur internen Kette: leerer Bestand mit
`checkpoint.count > 0`, abweichender erster Hash/Vorgänger, `dropped > 0` bei
`GENESIS`-Anfang, `count`-Abweichung, Anker-Hash und ggf. den MAC.

## Exportprüfung

`audit:export` (JSON) enthält zusätzlich zum bisherigen Snapshot:

```json
{ "audit": { "status": { … }, "checkpoint": { … }, "entries": [ … ] } }
```

Enthalten sind nur Hashes und Metadaten, keine Nutzdaten. Damit lässt sich ein
Export extern nachrechnen: `anchor` aus den Checkpoint-Feldern bilden, mit
`entries[0]` vergleichen und die Kette ab `firstHash` durchhashen. Ohne
Audit-Schlüssel bleibt die Prüfung auf Hash-Ebene; mit Schlüssel lässt sich
zusätzlich `HMAC(anchor)` bestätigen.

## Tests

```
node tools/audit-checkpoint-test.js   # npm run test:audit-checkpoint
node tools/bridge-test.js
```

Der Checkpoint-Test deckt Trimmen (500er-Grenze), Neustart-Persistenz,
gelöschten/gefälschten Anfang, Manipulation in der Mitte, fehlende/unlesbare
Datei, v1-Migration, HMAC und wiederholtes Trimmen ab.
