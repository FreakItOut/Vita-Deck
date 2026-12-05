# Code-Signatur und Auto-Update

Vita Deck 3.18.0 ist fuer beides vorbereitet. Ohne Zertifikat und eigenen
Update-Server bleibt beides optional; die App funktioniert vollstaendig lokal.

## Windows-Code-Signatur

Electron Builder signiert automatisch, wenn die ueblichen Umgebungsvariablen
gesetzt sind:

```powershell
$env:CSC_LINK = 'C:\certificates\vitadeck.pfx'
$env:CSC_KEY_PASSWORD = '...'
npm run dist
```

Alternativ ein Zertifikat aus dem Windows-Zertifikatsspeicher verwenden:

```powershell
$env:CSC_NAME = 'Vita Deck Signing'
npm run dist
```

Pruefen:

```powershell
Get-AuthenticodeSignature 'release\Vita Deck Setup 3.18.0.exe' | Format-List
```

Ohne Signatur zeigt Windows SmartScreen weiterhin einen Hinweis. Das ist kein
Fehler der App. Ein EV-/OV-Zertifikat reduziert die Warnung, kostet aber Geld
und muss jaehrlich erneuert werden. Der private Schluessel gehoert niemals ins
Repository.

## Auto-Update

Die App nutzt `electron-updater` mit einem generischen HTTPS-Feed. Der Feed
besteht pro Kanal aus:

- `latest.yml` (wird von `npm run dist` erzeugt)
- `latest.yml.sig` (Ed25519-Signatur)
- `Vita Deck Setup 3.18.0.exe`
- `Vita Deck Setup 3.18.0.exe.blockmap` (Delta-Updates)
- optional `SHA256SUMS.txt` und `SHA256SUMS.txt.sig`

`npm run dist` legt `release/latest.yml`, `release/latest.yml.sig` sowie
`release/feed/stable/` und `release/feed/beta/` an. Beide Kanalordner enthalten
dieselbe `latest.yml`, die Signatur und die Blockmap; fuer einen echten
Beta-Kanal die Beta-Datei vor dem Hochladen ersetzen.

**Wichtig:** `release/feed/<channel>/` enthält nur `latest.yml`,
`latest.yml.sig` und die Blockmap – **nicht** das Setup. Das Setup und die
Prüfsummen kommen über `npm run publish:bundle` in
`release/publish/<channel>/` hinzu; nur diesen Ordner veröffentlichen. Details
und alle drei Veröffentlichungswege stehen in `docs/PUBLISHING.md`.

**Delta-Updates:** `electron-updater` fordert neben dem Setup automatisch
`<setup>.blockmap` an. Liegt die Blockmap im Kanalordner, lädt der Installer
nur geänderte Blöcke; ohne sie wird das Setup vollständig geladen. Die
Blockmap steht zusätzlich in `SHA256SUMS.txt` und wird von
`npm run verify:release` geprüft.

In der App unter **Verbindung -> Allgemein**:

1. **Update-URL** als Basis eintragen, z. B. `https://updates.example.com/vita-deck/`.
2. **Update-Kanal** `stable` oder `beta` waehlen.
3. **Automatisch nach Updates suchen** aktivieren.
4. Optional **Jetzt pruefen** ausfuehren.

Die App ruft dann `https://updates.example.com/vita-deck/stable/latest.yml`
bzw. `.../beta/latest.yml` ab.

Ablauf: Pruefung -> `update-available` -> **Herunterladen** ->
`update-downloaded` -> **Installieren**. Die App beendet sich, der NSIS-
Installer aktualisiert und startet neu. Portable-EXEs unterstuetzen kein
Auto-Update; dort die neue Portable-Datei herunterladen.

### Rollback

**Vorherige Version ...** unter Allgemein oeffnet einen Dateidialog. Das Setup
einer frueheren Version auswaehlen; es wird als eigenstaendiger Installer
gestartet. Fuer einen sauberen Rollback die vorherige Setup-Datei und deren
`latest.yml` aufbewahren.


### Ed25519-Update-Signatur

Vita Deck signiert `latest.yml` und optional `SHA256SUMS.txt` mit Ed25519.
Der öffentliche Schlüssel liegt in `electron/update-public-key.js` und wird mit
der App ausgeliefert. Der private Schlüssel liegt **nicht** im Paket:

```text
build/update-private-key.pem
```

Der Ordner `build/` ist von Git und vom Installer ausgeschlossen. Den privaten
Schlüssel sicher backupen; ohne ihn können keine neuen signierten Feeds
erzeugt werden.

Ablauf:

1. `node tools/make-update-feed.js` signiert `release/latest.yml` und legt
   `latest.yml.sig` in `release/` und beiden Kanalordnern ab.
2. `node tools/check-release.js` prüft die Signatur.
3. Die App lädt vor jeder Update-Prüfung `latest.yml` und `latest.yml.sig` und
   verifiziert die Signatur. Bei ungültiger oder fehlender Signatur wird der
   Download blockiert.
4. In den Einstellungen kann **Update-Signatur erzwingen** deaktiviert werden,
   z. B. für einen bewusst unsignierten Testfeed. Für den Produktivbetrieb
   bleibt die Option aktiv.

Der Test `npm run test:signature` prüft Signatur, Tamper-Schutz und die
`latest.yml.sig`, sofern ein privater Schlüssel vorhanden ist.

### Feed testen

```powershell
# Lokaler Testserver
python -m http.server 8080 --directory release

# In der App als Update-URL eintragen:
# http://127.0.0.1:8080/
```

Electron Updater akzeptiert HTTP nur mit `--allow-insecure` bzw. in der
Entwicklung. Fuer den produktiven Einsatz HTTPS verwenden.

### Signatur und Update zusammen

Signiere immer das Setup, das in `latest.yml` eingetragen ist. Die SHA-512-
Pruefsumme in `latest.yml` schuetzt vor Downloadfehlern, ersetzt aber keine
Signatur. Fuer eine hohe Sicherheitsstufe:

- Setup und Portable mit demselben Zertifikat signieren,
- `latest.yml` **und** `latest.yml.sig` ueber HTTPS ausliefern,
- die SHA-256-Summen aus `SHA256SUMS.txt` samt `.sig` zusaetzlich veroeffentlichen,
- den privaten Ed25519-Schlüssel nur auf dem Release-Rechner aufbewahren.

## Versionierung

`package.json`, `CHANGELOG.md`, README, ANLEITUNG und VERIFICATION muessen
dieselbe Version nennen. `npm run verify:release` prueft das nach dem Build.
