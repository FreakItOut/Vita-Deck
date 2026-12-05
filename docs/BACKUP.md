# Deck-Sicherungen und Wiederherstellung

Vita Deck kennt zwei bewusst getrennte Formen von Sicherungen:

1. **Automatische Snapshots** im Benutzerprofil (`deck-backups/`,
   `config-backups/`). Sie schützen vor versehentlichen Änderungen und werden
   von der App selbst verwaltet.
2. **Tragbare Dateien** (`.vddeck` bzw. JSON) für Export, Import und
   Weitergabe. Sie verlassen den Rechner und haben ein anderes Bedrohungsmodell.

Beide Formen sind nicht dasselbe: Ein automatischer Snapshot ist
maschinengebunden, eine `.vddeck`-Datei ist übertragbar. Keine der beiden
Formen ersetzt eine externe Datensicherung.

## Automatische Snapshots

### Ort und Dateinamen

Die App legt die Sicherungen unterhalb ihres Benutzerprofilordners ab:

| Ordner | Inhalt |
| --- | --- |
| `deck-backups/` | automatische Deck-Sicherungen |
| `config-backups/` | Konfigurations-Snapshots (inkl. Deck, Geräte, UI) |

Der Profilordner ist im Normalfall `%APPDATA%\Vita Deck`. Eine portable
Installation nutzt stattdessen `VitaDeckData` neben der EXE. Der genaue Pfad
steht in der App unter **Doctor** bzw. in den Statusdaten (`dataDir`).

Deck-Sicherungen heißen `deck-<ISO-Zeitstempel>.json`, zum Beispiel:

```text
deck-2026-11-27T12-34-56-789Z.json
```

Der Zeitstempel ist die UTC-Zeit beim Anlegen; Doppelpunkte und Punkte werden
durch Bindestriche ersetzt. Es gibt bewusst keine Unterordner. Beim Lesen und
Wiederherstellen akzeptiert die App nur einen einzelnen `.json`-Dateinamen
innerhalb von `deck-backups/`. Namen mit `..`, Pfadtrennern, Laufwerksbuchstaben
oder Unterordnern werden abgelehnt (Pfad-Traversal-Schutz).

### Verschlüsselung

Automatische Deck-Sicherungen werden standardmäßig mit **AES-256-GCM**
verschlüsselt. Das Format ist:

```json
{
  "format": "vitadeck-config-aes",
  "version": 1,
  "kdf": "safeStorage",
  "iv": "...",
  "tag": "...",
  "data": "..."
}
```

- `iv`, `tag` und `data` sind Base64.
- Der Schlüssel ist 32 Byte lang und wird einmalig zufällig erzeugt.
- Gespeichert wird er als `backup-key.bin` im Benutzerprofil, selbst
  verschlüsselt über Electrons `safeStorage` (unter Windows DPAPI, an das
  Windows-Benutzerkonto gebunden).
- Der Schlüssel steht nie im Klartext in der Konfiguration und wird nicht mit
  exportiert.

Der GCM-Tag authentifiziert den Inhalt. Eine manipulierte Datei, ein falscher
Schlüssel oder ein fehlender Schlüssel führen zu einer klaren Fehlermeldung;
die App gibt dabei keinen entschlüsselten Inhalt und keine Krypto-Details aus.

### Bewusster Klartext-Fallback

Fehlt ein brauchbarer Backup-Schlüssel, schreibt Vita Deck die Deck-Sicherung
**im Klartext**. Das ist eine bewusste Entscheidung, kein stiller Fehler:

- `safeStorage` ist nicht verfügbar (z. B. auf einem System ohne
  Schlüsselbund/DPAPI, in einem ungewöhnlichen Test- oder Containerprofil).
- `ui.backupEncrypt` wurde in den Einstellungen auf `false` gesetzt.

Im Klartextfall enthält die Datei direkt das Deck (`pages`, `title`, …), also
auch alle Deck-Inhalte, aber keine separaten Secrets wie D2-Token oder
Pairing-Geräte. Wer den Profilordner lesen kann, kann diese Sicherung lesen.
Das ist der Preis dafür, dass Sicherungen auch dann funktionieren, wenn der
sichere Speicher des Betriebssystems fehlt. Wer das nicht will, muss
`safeStorage` bereitstellen und `backupEncrypt` aktiv lassen.

Ein **Passwort-Snapshot** (`vitadeck-config-secure`, scrypt + AES-256-GCM) ist
eine dritte, explizit passwortgeschützte Exportform für Konfigurationen. Sie
wird beim automatischen Laden einer Deck-Sicherung mit eigener Meldung
abgelehnt, weil das Passwort nicht im Snapshot steht und die App es nicht
erraten kann.

### Retention

Nach jeder neuen Sicherung räumt die App alte Dateien auf:

| Einstellung | Bedeutung | Standard | Wertebereich |
| --- | --- | --- | --- |
| `ui.backupCount` | maximale Anzahl Dateien | 20 | 1–50 |
| `ui.backupDays` | maximales Alter in Tagen | 30 | 1–365 |

Zuerst werden Dateien entfernt, die älter als `backupDays` sind. Danach wird
die Liste auf `backupCount` gekürzt; dabei fallen die ältesten Dateien zuerst
weg. Beide Grenzen gelten gleichzeitig. Die Prüfung nutzt die
Änderungszeit der Datei (`mtime`), nicht den Zeitstempel im Dateinamen.

### Lesen und Wiederherstellen

- `backup:read` liest eine Sicherung, entschlüsselt sie bei Bedarf und liefert
  das Deck sowie `encrypted: true|false` zurück.
- `backup:restoreDeck` prüft und entschlüsselt eine Sicherung und liefert das
  bereinigte Deck zurück. Die Oberfläche legt vorher eine Sicherung des
  aktuellen Decks an und schreibt das wiederhergestellte Deck anschließend
  zurück.
- `backup:list` listet vorhandene Deck- und Konfigurations-Sicherungen mit
  Größe, Zeitpunkt und Verschlüsselungsstatus.

Kann eine Datei nicht gelesen werden (kein JSON, leer, fremdes JSON, falscher
Schlüssel, manipulierte Daten), bleibt die App lauffähig; der Aufruf liefert
`{ ok: false, error }` und die Backup-Liste bleibt nutzbar.

## Tragbare Dateien (`.vddeck`)

### Einfacher Deck-Export

**Deck exportieren** schreibt ein JSON-Dokument:

```json
{
  "format": "vitadeck-deck",
  "version": 1,
  "exportedAt": "2026-11-27T12:34:56.789Z",
  "appVersion": "…",
  "name": "Mein Deck",
  "deck": { "pages": [] }
}
```

Diese Form ist für den alltäglichen Austausch gedacht. Sie enthält nur das
Deck, keine Zugangsdaten, Geräte oder Einstellungen. Sie ist **nicht
verschlüsselt**.

### Signiertes Bundle

**Deck-Bundle exportieren** erzeugt zusätzlich:

- `kind: "vitadeck-deck-bundle"`
- `integrity.algorithm: "sha256"` und `integrity.hash` über den kanonischen
  Deck-Inhalt
- optional `signature.algorithm: "ed25519"` mit `signature.value`

Der SHA-256-Hash erkennt Veränderungen. Die Ed25519-Signatur belegt zusätzlich,
wer das Bundle exportiert hat, sofern beim Export ein passender privater
Schlüssel verfügbar war (`VITADECK_BUNDLE_PRIVATE_KEY`,
`VITADECK_UPDATE_PRIVATE_KEY` oder `build/update-private-key.pem`). Ohne
Schlüssel wird das Bundle unsigniert exportiert (`signed: false`,
`unsigned: true`).

Beim Import gilt:

- stimmt der SHA-256-Hash nicht, wird das Bundle als manipuliert abgelehnt;
- ist eine Signatur vorhanden, aber ungültig, wird der Import abgelehnt;
- ein unsigniertes Bundle kann importiert werden, gilt aber nicht als
  authentisch.

**Wichtig:** SHA-256 und Ed25519 sichern die **Integrität und Herkunft**, nicht
die **Vertraulichkeit**. Jeder, der eine `.vddeck`-Datei hat, kann ihren Inhalt
lesen. Für vertrauliche Inhalte ist die automatische verschlüsselte Sicherung
im Benutzerprofil die richtige Form – oder ein separater verschlüsselter
Transport.

## Grenzen

- **Maschinengebunden:** Der Backup-Schlüssel liegt in `backup-key.bin` und ist
  über `safeStorage` an das Betriebssystem-Benutzerkonto gebunden. Eine
  verschlüsselte `deck-*.json` lässt sich auf einem anderen Rechner oder unter
  einem anderen Benutzerkonto nicht entschlüsseln. Für einen Umzug entweder
  `backupEncrypt` vorübergehend deaktivieren, ein `.vddeck` exportieren oder
  eine Klartext-Sicherung bewusst anlegen und sicher transportieren.
- **Kein Schutz gegen Malware im selben Benutzerkonto:** Schadcode, der als
  derselbe Windows-Benutzer läuft, kann `safeStorage` ebenfalls aufrufen und
  den Schlüssel entschlüsseln. Backups schützen vor Fehlern und versehentlichen
  Änderungen, nicht vor einem kompromittierten Konto.
- **Kein Cloud-Sync, keine externen Kopien:** Die App legt Sicherungen nur im
  lokalen Profilordner an. Gegen Defekt, Diebstahl oder Ransomware hilft nur
  eine Kopie außerhalb des Rechners.
- **Deck-Snapshots enthalten nur das Deck.** Konfiguration, Geräte-Tokens,
  Plugins und eigene Icons werden separat gesichert bzw. sind nicht Teil einer
  Deck-Sicherung.
- **Passwort-Snapshots sind kein automatischer Restore-Pfad.** Sie müssen
  bewusst mit dem Passwort importiert werden.
- **Retention ist best effort.** Schlägt das Löschen einer Datei fehl (z. B.
  wegen einer Sperre), bleibt sie liegen; der nächste Lauf versucht es erneut.

## Tests

Die Kette ist automatisiert abgesichert:

```powershell
node tools/deck-backup-test.js
npx.cmd playwright test tests/e2e/deck-backup.spec.js
```

Der Unit-Test deckt Verschlüsselungs-Roundtrip, falschen und fehlenden
Schlüssel, manipulierte GCM-Daten, Klartext-Fallback, Passwort-Snapshots,
kaputtes JSON, Pfad-Traversal und Retention ab. Der E2E-Test nutzt ein echtes,
isoliertes Electron-Profil und prüft Anlegen, Lesen, Wiederherstellen,
Manipulationserkennung, Traversal-Schutz, Klartext-Sicherung und
`backupCount` über die Preload-IPC.
