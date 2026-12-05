# Vita Deck veröffentlichen

Stand: 3.41.1. Dieses Dokument beschreibt, wie aus einem Build ein
vollständiges Release-Paket wird und wie es auf drei Wegen verteilt werden
kann. Es wird **nichts** automatisch hochgeladen oder veröffentlicht; alle
Befehle sind Beispiele und müssen bewusst ausgeführt werden.

## Was veröffentlicht wird

`npm run dist` erzeugt den Feed und die Prüfsummen. `npm run publish:bundle`
baut daraus ein selbsttragendes Paket unter `release/publish/`:

| Datei | Zweck | Ziel |
| --- | --- | --- |
| `stable/latest.yml` | Update-Metadaten (Version, Dateiname, Größe, SHA-512) | Feed-Ordner `stable/` |
| `stable/latest.yml.sig` | Ed25519-Signatur der `latest.yml` | Feed-Ordner `stable/` |
| `stable/Vita Deck Setup <version>.exe` | NSIS-Installer für Auto-Update und Neuinstallation | Feed-Ordner `stable/` |
| `stable/Vita Deck Setup <version>.exe.blockmap` | Delta-Updates | Feed-Ordner `stable/` |
| `stable/SHA256SUMS.txt` + `.sig` | Prüfsummen und deren Signatur | Feed-Ordner `stable/` |
| `beta/…` | derselbe Satz für den Beta-Kanal | Feed-Ordner `beta/` |
| `shared/dist/VitaDeck.vpk` | Vita-App | Release-Download |
| `shared/dist/streamdeck/VitaDeck.streamDeckPlugin` | Stream-Deck-Plugin | Release-Download |
| `shared/README.md`, `README.en.md` | Kurzanleitung | Release-Download |
| `shared/CHANGELOG.md` | Änderungen | Release-Download |
| `shared/VERIFICATION.md` | Prüfbericht | Release-Download |
| `shared/LICENSE` | Lizenz | Release-Download |
| `MANIFEST.txt` | Datei, Bytes und SHA-256 des Bundles | Release-Download (lokale Kontrolle, kein Vertrauensanker) |

**Wichtig:** `release/feed/<channel>/` enthält nach `npm run dist` nur
`latest.yml`, `latest.yml.sig` und die Blockmap – **nicht** das Setup. Die
`latest.yml` verweist aber auf `Vita Deck Setup <version>.exe`. Wer den
Feed-Ordner unverändert hochlädt, bekommt beim ersten Auto-Update HTTP 404.
Deshalb immer `release/publish/<channel>/` veröffentlichen, nicht
`release/feed/<channel>/`.

`release/publish/` wird bei jedem Lauf neu aufgebaut (die gewählten
Kanalordner und `shared/`) und ist über `release/` von Git ausgeschlossen.

## Bundle bauen

```powershell
npm run dist
npm run publish:bundle
```

Optionen des Bundle-Werkzeugs:

```powershell
node tools/make-publish-bundle.js --dry-run                 # nur prüfen
node tools/make-publish-bundle.js --channel stable          # nur stable
node tools/make-publish-bundle.js --channel beta            # nur beta
node tools/make-publish-bundle.js --verify-only             # vorhandenes Bundle prüfen
```

Das Werkzeug bricht mit Exit-Code 1 ab, wenn eine in `latest.yml` genannte
Datei fehlt, eine Größe nicht stimmt, die SHA-512-Prüfsumme abweicht, eine
Signatur fehlt oder ungültig ist oder die SHA-256-Werte in `SHA256SUMS.txt`
nicht zum Setup bzw. zur VPK passen. Es kopiert echte Dateien, keine Symlinks,
und schreibt am Ende `release/publish/MANIFEST.txt`.

## Drei Veröffentlichungswege

### A) GitHub Releases (Download-Seite und Release-Notes)

GitHub Releases sind gut für Sichtbarkeit, Release-Notes und manuelle
Downloads. Für Auto-Update gibt es eine harte Grenze (A.2); dieser Weg ist
deshalb **nicht** der empfohlene Update-Feed. Die Befehle unten werden
bewusst von Hand ausgeführt; dieses Dokument führt nichts aus und lädt nichts
hoch.

#### A.1 Einmalige Einrichtung

Voraussetzung: `git` und `gh` sind installiert, `gh auth status` zeigt einen
angemeldeten Account mit `repo`-Scope.

```powershell
gh auth status
git remote -v          # solange leer, existiert noch kein Remote

# Repository aus dem aktuellen Stand anlegen und master pushen
gh repo create <name> --private --source . --push
```

- `<name>` ist der Repository-Name, z. B. `vita-deck`. Ohne `--source .`
  legt `gh` ein leeres Repository ohne Inhalt an.
- `gh repo create` setzt `origin` auf das neue Repository und pusht den
  aktuellen Branch (`master`). Kontrolle: `git remote -v`, `git branch -vv`.
- **Privates Repository:** Release-Assets sind dann nur nach Anmeldung
  herunterladbar. Öffentliche Downloads und Auto-Update ohne Token setzen ein
  öffentliches Repository voraus – oder die Dateien liegen auf einem eigenen
  Server (Weg B).
- Ein Remote ist keine Voraussetzung für `tools/check-gh-release.js`, aber
  für `git push` in A.3. Fehlt er, meldet der Prüfer nur einen Hinweis.

#### A.2 Wichtig: Auto-Update-Grenze von GitHub Releases

`https://github.com/<user>/<repo>/releases/latest/download/` ist **eine**
URL und zeigt immer auf das neueste Release. Daraus folgen zwei Dinge:

1. **Es gibt keinen zweiten Pfad für `beta`.** Wird ein Beta-Release als
   normales Release veröffentlicht, ersetzt es den Stable-Feed: Stable-Clients
   sehen plötzlich die Beta-Version, Beta-Clients verlieren ihren Kanal.
2. **`releases/latest` überspringt Pre-Releases und Entwürfe.** Markiert man
   ein Beta-Release als Pre-Release, bleibt `latest` auf Stable – aber dann
   sind die Beta-Dateien nicht mehr über `latest/download` erreichbar. Sie
   liegen nur unter der festen Adresse `releases/download/<tag>/…`, und die
   ändert sich mit jedem Beta-Release.

Für zwei Kanäle gibt es deshalb nur zwei saubere Lösungen:

- **GitHub Pages** (öffentliches Repository, Pages aktiviert) mit den
  Unterordnern `stable/` und `beta/`. Die Update-URL zeigt auf
  `https://<user>.github.io/<repo>/`; die App ruft daraus
  `.../stable/latest.yml` bzw. `.../beta/latest.yml` ab.
- **Eigener HTTPS-Server** mit derselben Ordnerstruktur (Weg B).

GitHub Releases bleiben der richtige Ort für manuelle Downloads und
Release-Notes. Auto-Update über GitHub geht nur mit **einem** Kanal (stable)
und einer bewussten Entscheidung, wie Beta verteilt wird.

#### A.3 Ablauf pro Release

Voraussetzung ist ein sauberer Arbeitsbaum (`git status` leer) und ein
vollständiger Build. Die Reihenfolge ist bindend: **Bundle und Tag müssen aus
demselben Build stammen.** Ein späterer Rebuild erzeugt neue Zeitstempel,
neue SHA-512-Werte und eine neue Signatur; ein bereits gesetztes Release
würde dann nicht mehr zu den Dateien passen. Ändert sich nach dem Tag noch
etwas, Tag verwerfen und neu bauen – nicht nur einzelne Dateien austauschen.

1. Build erzeugen (VPK, Portable, Setup, `latest.yml` + Signatur):

   ```powershell
   npm run dist
   ```

2. Selbsttragendes Bundle bauen (stable, beta, shared, MANIFEST):

   ```powershell
   npm run publish:bundle
   ```

3. Bundle lokal prüfen – ohne Netzwerk, ohne `gh`:

   ```powershell
   node tools/check-gh-release.js
   # oder: npm run check:gh-release
   ```

   Der Prüfer kontrolliert alle 20 Dateien, beide `latest.yml`-Kanäle, die
   Ed25519-Signaturen, SHA-512 des Setups, `SHA256SUMS.txt`, `MANIFEST.txt`,
   die Versionskonsistenz und den Git-Zustand. Exit-Code 1 bedeutet: nicht
   hochladen, erst die Blocker beheben. `--json` liefert dieselben Daten
   maschinenlesbar, `--publish-dir <pfad>` prüft eine Kopie des Bundles.

4. Tag setzen und pushen:

   ```powershell
   git tag -a v3.41.1 -m "Vita Deck 3.41.1"
   git push origin master --tags
   ```

5. Release anlegen. Die Release-Notes vorher aus dem Abschnitt
   `## [3.41.1]` in `CHANGELOG.md` in eine Datei **außerhalb** des Repos
   kopieren, damit `git status` sauber bleibt:

   ```powershell
   notepad "$env:TEMP\vita-deck-3.41.1.md"

   gh release create v3.41.1 `
     --title "Vita Deck 3.41.1" `
     --notes-file "$env:TEMP\vita-deck-3.41.1.md" `
     "release/publish/stable/latest.yml" `
     "release/publish/stable/latest.yml.sig" `
     "release/publish/stable/SHA256SUMS.txt" `
     "release/publish/stable/SHA256SUMS.txt.sig" `
     "release/publish/stable/Vita Deck Setup 3.41.1.exe" `
     "release/publish/stable/Vita Deck Setup 3.41.1.exe.blockmap" `
     "release/publish/shared/dist/VitaDeck.vpk" `
     "release/publish/shared/dist/streamdeck/VitaDeck.streamDeckPlugin" `
     "release/publish/shared/README.md" `
     "release/publish/shared/README.en.md" `
     "release/publish/shared/CHANGELOG.md" `
     "release/publish/shared/VERIFICATION.md" `
     "release/publish/shared/LICENSE" `
     "release/publish/MANIFEST.txt"
   ```

   Das sind die 14 Dateien mit eindeutigen Namen (stable + shared +
   MANIFEST). **Die sechs Beta-Dateien dürfen nicht in dasselbe Release:**
   GitHub speichert Assets ohne Ordner, und `stable/` und `beta/` enthalten
   sechs identische Dateinamen (`latest.yml`, `latest.yml.sig`,
   `SHA256SUMS.txt`, `SHA256SUMS.txt.sig`, Setup, Blockmap). Ein einzelnes
   Release kann jeden Namen nur einmal vergeben; `gh release create` bricht
   sonst mit einem Namenskonflikt ab. Wer den Beta-Kanal wirklich
   veröffentlicht, nutzt ein eigenes, als Pre-Release markiertes Release:

   ```powershell
   gh release create v3.41.1-beta.1 `
     --prerelease `
     --title "Vita Deck 3.41.1 (Beta)" `
     --notes-file "$env:TEMP\vita-deck-3.41.1.md" `
     "release/publish/beta/latest.yml" `
     "release/publish/beta/latest.yml.sig" `
     "release/publish/beta/SHA256SUMS.txt" `
     "release/publish/beta/SHA256SUMS.txt.sig" `
     "release/publish/beta/Vita Deck Setup 3.41.1.exe" `
     "release/publish/beta/Vita Deck Setup 3.41.1.exe.blockmap"
   ```

   Ein Beta-Release als Pre-Release ändert `releases/latest` nicht. Für den
   Beta-Auto-Update-Feed reicht das trotzdem nicht (A.2) – dafür braucht es
   GitHub Pages oder einen eigenen Server.

Dateinamen mit Leerzeichen akzeptiert GitHub, sie werden in URLs aber als
`%20` kodiert. Das ist zulässig; wer es vermeiden will, nutzt Weg B.

#### A.4 Welche Dateien ins Release

Alle 20 Dateien aus `release/publish/` (19 Inhalte + `MANIFEST.txt`) und ihr
Zweck:

| Datei | Zweck | Release |
| --- | --- | --- |
| `stable/latest.yml` | Update-Metadaten: Version, Setup-Name, Größe, SHA-512, Release-Notes | Stable (`v3.41.1`) |
| `stable/latest.yml.sig` | Ed25519-Signatur über den Inhalt von `stable/latest.yml` | Stable |
| `stable/Vita Deck Setup 3.41.1.exe` | NSIS-Installer für Neuinstallation und Auto-Update | Stable |
| `stable/Vita Deck Setup 3.41.1.exe.blockmap` | Delta-Updates (nur zusammen mit dem Setup sinnvoll) | Stable |
| `stable/SHA256SUMS.txt` | SHA-256 von Setup und VPK zur manuellen Kontrolle | Stable |
| `stable/SHA256SUMS.txt.sig` | Ed25519-Signatur über `stable/SHA256SUMS.txt` | Stable |
| `beta/latest.yml` | derselbe Feed-Stand für den Beta-Kanal | Beta (`v3.41.1-beta.1`, Pre-Release) |
| `beta/latest.yml.sig` | Signatur der Beta-`latest.yml` | Beta |
| `beta/Vita Deck Setup 3.41.1.exe` | Installer des Beta-Kanals | Beta |
| `beta/Vita Deck Setup 3.41.1.exe.blockmap` | Delta-Updates des Beta-Kanals | Beta |
| `beta/SHA256SUMS.txt` | Prüfsummen des Beta-Kanals | Beta |
| `beta/SHA256SUMS.txt.sig` | Signatur der Beta-Prüfsummen | Beta |
| `shared/dist/VitaDeck.vpk` | PS-Vita-App (im Release als `VitaDeck.vpk`) | Stable |
| `shared/dist/streamdeck/VitaDeck.streamDeckPlugin` | Stream-Deck-Plugin (im Release als `VitaDeck.streamDeckPlugin`) | Stable |
| `shared/README.md` | deutsche Kurzanleitung | Stable |
| `shared/README.en.md` | englische Kurzanleitung | Stable |
| `shared/CHANGELOG.md` | Änderungen aller Versionen | Stable |
| `shared/VERIFICATION.md` | Prüfbericht des Builds | Stable |
| `shared/LICENSE` | MIT-Lizenz | Stable |
| `MANIFEST.txt` | Datei-, Größen- und SHA-256-Liste des Bundles; lokale Kontrolle, **kein** Vertrauensanker | Stable (Archiv) |

`MANIFEST.txt` ist bewusst mit im Release: Es macht nachvollziehbar, welche
Dateien aus welchem Build stammen. Vertrauen schafft es nicht – dafür sind
die Ed25519-Signaturen und die SHA-512 in `latest.yml` zuständig.

#### A.5 Nach dem Upload prüfen

Zuerst die Asset-Liste und den Tag prüfen:

```powershell
gh release view v3.41.1 --json tagName,isPrerelease,assets `
  --jq '{tag: .tagName, pre: .isPrerelease, assets: [.assets[].name]}'

git rev-parse v3.41.1     # muss denselben Commit wie HEAD zeigen
```

Dann die Dateien über die spätere Update-URL abrufen. GitHub-Assets liegen
flach, deshalb heißt `shared/dist/VitaDeck.vpk` im Release nur
`VitaDeck.vpk`:

```powershell
# 1. latest.yml erreichbar und inhaltlich passend?
#    GitHub leitet auf objects.githubusercontent.com um, deshalb -L.
curl.exe -sSL "https://github.com/<user>/<repo>/releases/latest/download/latest.yml" |
  Select-String "^version:|^path:|^  - url:|^    size:"

# 2. Signatur erreichbar und nicht leer? (auch hier -L)
curl.exe -sSIL "https://github.com/<user>/<repo>/releases/latest/download/latest.yml.sig"

# 3. Setup: GitHub leitet auf objects.githubusercontent.com um, -L folgen
curl.exe -sSIL "https://github.com/<user>/<repo>/releases/latest/download/Vita%20Deck%20Setup%203.41.1.exe" |
  Select-String "HTTP/|content-length"

# 4. VPK erreichbar und plausible Größe
curl.exe -sSIL "https://github.com/<user>/<repo>/releases/latest/download/VitaDeck.vpk" |
  Select-String "HTTP/|content-length"
```

Prüfliste:

- `latest.yml` liefert HTTP 200, `version` ist `3.41.1`, `path` und
  `files[].url` nennen das Setup, `size` ist `78627844`.
- `latest.yml.sig` liefert HTTP 200 und ist nicht leer.
- `content-length` des Setups entspricht exakt `size` aus `latest.yml`.
- Die VPK ist abrufbar und hat eine plausible Größe (bei 3.41.1:
  `1.152.104` Bytes).
- Die Signatur ist mit dem **ausgelieferten** Public Key prüfbar. Dazu
  `latest.yml` und `.sig` herunterladen und lokal verifizieren:

  ```powershell
  curl.exe -sSLo "$env:TEMP\latest.yml" "https://github.com/<user>/<repo>/releases/latest/download/latest.yml"
  curl.exe -sSLo "$env:TEMP\latest.yml.sig" "https://github.com/<user>/<repo>/releases/latest/download/latest.yml.sig"
  node -e 'const fs=require("fs");const {verifyUpdateSignature}=require("./electron/update-signature");const ok=verifyUpdateSignature(fs.readFileSync(process.env.TEMP+"/latest.yml","utf8"),fs.readFileSync(process.env.TEMP+"/latest.yml.sig","utf8"));console.log(ok?"Signatur OK":"Signatur FEHLER");process.exit(ok?0:1)'
  ```

- Das Release ist **kein** Pre-Release (`"pre": false`), sonst zeigt
  `releases/latest` weiter auf die vorherige Version.
- `SHA256SUMS.txt` herunterladen, Setup herunterladen und den SHA-256
  vergleichen (`Get-FileHash … -Algorithm SHA256`); erst danach öffentlich
  bewerben.

Zum Schluss in der App die Update-URL eintragen, **Jetzt prüfen** ausführen
und einen Test-Download durchführen.

#### A.6 Rollback

Ein Release lässt sich zurücknehmen, ohne Assets zu löschen:

```powershell
# Stable-Release aus "latest" nehmen: vorherige Version wird wieder ausgeliefert
gh release edit v3.41.1 --prerelease

# Rückgängig machen
gh release edit v3.41.1 --prerelease=false
```

Das ist der schonendste Weg: `releases/latest` fällt auf das vorherige
Release zurück, Stable-Clients sehen wieder den alten Feed, und das
fehlerhafte Release bleibt als Pre-Release dokumentiert. Ein eigenes
Beta-Release bleibt davon unberührt.

Löschen ist die letzte Wahl:

```powershell
# Assets und Release löschen, Tag behalten
gh release delete v3.41.1 --yes

# zusätzlich den Tag löschen
gh release delete v3.41.1 --yes --cleanup-tag
```

**Achtung:** Ein gelöschtes Release liefert für `releases/latest/download/…`
HTTP 404. Clients, die gerade prüfen, erhalten fehlgeschlagene
Update-Prüfungen (Fehlermeldung in der App). Ein Release nur zu löschen, weil
eine Datei falsch ist, ist deshalb schlechter als `--prerelease`. Einzelne
Assets lassen sich mit `gh release upload v3.41.1 <datei> --clobber`
austauschen – aber niemals `latest.yml` und Setup aus verschiedenen Builds
mischen: Die SHA-512 in `latest.yml` und die Signatur würden nicht mehr
passen.

Ist der Fehler inhaltlich relevant, ist eine neue Patch-Version sauberer als
ein Downgrade. electron-updater bietet nur neuere Versionen an; Nutzer auf
3.41.1 werden nicht automatisch auf 3.41.0 zurückgestuft (siehe Abschnitt
„Rollback“ unten für den Server-Feed).

### B) Eigener HTTPS-Webspace (empfohlen für Auto-Update)

Zielstruktur:

```text
https://updates.example.com/vita-deck/
  stable/latest.yml
  stable/latest.yml.sig
  stable/Vita Deck Setup 3.41.1.exe
  stable/Vita Deck Setup 3.41.1.exe.blockmap
  stable/SHA256SUMS.txt
  stable/SHA256SUMS.txt.sig
  beta/…
  shared/…            (optional, für manuelle Downloads)
```

Hochladen (Beispiel, Passwortabfrage erfolgt interaktiv):

```powershell
scp -r "release/publish/stable/*" user@updates.example.com:/var/www/vita-deck/stable/
scp -r "release/publish/beta/*"   user@updates.example.com:/var/www/vita-deck/beta/
scp -r "release/publish/shared/*" user@updates.example.com:/var/www/vita-deck/shared/
```

Alternativ mit `rsync`, damit gelöschte Altdateien verschwinden:

```powershell
rsync -av --delete "release/publish/stable/" user@updates.example.com:/var/www/vita-deck/stable/
```

In der App unter **Verbindung → Allgemein** als Update-URL eintragen:

```text
https://updates.example.com/vita-deck/
```

Die App ruft dann `.../vita-deck/stable/latest.yml` bzw.
`.../vita-deck/beta/latest.yml` ab. Der Webserver muss `.yml`, `.sig`,
`.exe`, `.blockmap` und `.txt` unverändert ausliefern. `latest.yml` und
`latest.yml.sig` kurz cachen (z. B. `Cache-Control: no-cache`), große Dateien
dürfen lange gecacht werden. Ein gültiges TLS-Zertifikat ist Pflicht; die App
blockiert unsignierte Feeds im Produktivbetrieb.

### C) Nur manuell

Kein Auto-Update, keine Feed-Dateien nötig. Weitergeben:

- `release/Vita Deck Setup <version>.exe` (Installer)
- `release/Vita Deck <version>.exe` (Portable)
- `release/publish/shared/dist/VitaDeck.vpk`
- `release/publish/shared/dist/streamdeck/VitaDeck.streamDeckPlugin`
- optional `README.md`, `CHANGELOG.md`, `VERIFICATION.md`, `LICENSE`

Nutzer installieren jede neue Version selbst. Das ist der einfachste Weg,
wenn kein eigener Server betrieben werden soll.

## Vor jedem Upload

```powershell
npm run dist
npm run publish:bundle
node tools/check-release.js
node tools/check-gh-release.js
python tools/verify-vpk.py dist/VitaDeck.vpk
```

`tools/check-gh-release.js` prüft das Bundle für GitHub Releases vollständig
lokal (alle 20 Dateien, Signaturen, SHA-512/SHA-256, MANIFEST,
Versionskonsistenz, Git-Zustand) und braucht weder Netzwerk noch `gh`. Bei
Exit-Code 1 nicht hochladen.

Danach die Tabelle aus `npm run publish:bundle` und
`release/publish/MANIFEST.txt` sichten:

- je Kanal genau `latest.yml`, `latest.yml.sig`, Setup, Blockmap,
  `SHA256SUMS.txt`, `SHA256SUMS.txt.sig`
- Setup-Größe entspricht `size` in `latest.yml`
- `latest.yml.sig` und `SHA256SUMS.txt.sig` sind nicht leer
- VPK und Plugin liegen unter `shared/` und haben plausible Größen

Zusätzlich empfohlen: `node tools/check-syntax.js` und die Tests aus
`package.json`. Der Build muss zur Version in `package.json`, `CHANGELOG.md`,
`README.md`, `ANLEITUNG.md` und `VERIFICATION.md` passen; `check-release.js`
prüft das.

## Nach dem Upload

Prüfliste (Beispiele mit `curl.exe`, das in Windows 10/11 enthalten ist):

```powershell
# latest.yml erreichbar und richtige Version?
curl.exe -sS "https://updates.example.com/vita-deck/stable/latest.yml" |
  Select-String "^version:|^  - url:|^    size:"

# Signatur erreichbar und nicht leer?
curl.exe -sSI "https://updates.example.com/vita-deck/stable/latest.yml.sig"

# Setup: HTTP-Status und exakte Größe (Content-Length)
curl.exe -sSI "https://updates.example.com/vita-deck/stable/Vita%20Deck%20Setup%203.41.1.exe" |
  Select-String "HTTP/|content-length"

# Blockmap und Prüfsummen
curl.exe -sSI "https://updates.example.com/vita-deck/stable/Vita%20Deck%20Setup%203.41.1.exe.blockmap"
curl.exe -sSI "https://updates.example.com/vita-deck/stable/SHA256SUMS.txt"
```

`content-length` muss exakt dem `size`-Wert aus `latest.yml` entsprechen
(bei 3.41.1: `78627844`). Zusätzlich:

- `https://…/stable/latest.yml` und `.sig` liefern HTTP 200, kein Redirect
  auf `http://`.
- Setup-Datei vollständig herunterladen und SHA-256 mit `SHA256SUMS.txt`
  vergleichen:

  ```powershell
  curl.exe -sSLo "$env:TEMP\vita-deck-setup.exe" "https://updates.example.com/vita-deck/stable/Vita%20Deck%20Setup%203.41.1.exe"
  (Get-Item "$env:TEMP\vita-deck-setup.exe").Length
  (Get-FileHash "$env:TEMP\vita-deck-setup.exe" -Algorithm SHA256).Hash
  ```

- VPK-Link und Plugin-Link testen (HTTP 200, plausible Größe).
- In der App die Update-URL eintragen, **Jetzt prüfen** ausführen und einen
  Test-Download durchführen. Erst danach öffentlich bewerben.

## Rollback

Vor jedem Upload die bisherige Version archivieren, z. B.:

```text
release/archive/3.41.0/
  Vita Deck Setup 3.41.0.exe
  Vita Deck Setup 3.41.0.exe.blockmap
  latest.yml
  latest.yml.sig
  SHA256SUMS.txt
  SHA256SUMS.txt.sig
```

Zum Zurückrollen die alten Dateien wieder in den Kanalordner legen
(`latest.yml` zuerst oder gemeinsam mit dem Setup, nie auf eine halb
aktualisierte Feed-Version verweisen). Beachten:

- electron-updater bietet nur neuere Versionen an. Nutzer, die bereits
  3.41.1 installiert haben, werden nicht automatisch auf 3.41.0
  zurückgestuft; dafür **Vorherige Version …** in den Einstellungen oder den
  Installer manuell verwenden.
- Ein Rollback im Feed schützt vor allem Neuinstallationen und Nutzer, die
  noch auf der alten Version sind.
- Wenn ein Fehler aktiv behoben werden muss, ist eine neue Patch-Version
  meist sauberer als ein Downgrade.

## Sicherheit

- Der private Ed25519-Schlüssel liegt ausschließlich auf dem Release-Rechner:
  `build/update-private-key.pem`. Er gehört **nie** ins Repository und **nie**
  auf den Webserver. Ohne ihn erzeugt `make-update-feed.js` nur einen
  unsignierten Feed; die App blockiert das im Produktivbetrieb.
- Backup-Pflicht: Schlüssel offline und getrennt vom Rechner aufbewahren.
  Geht er verloren, können bestehende Installationen keine neuen signierten
  Feeds mehr verifizieren.
- Das Setup vor dem Build mit `CSC_LINK`/`CSC_KEY_PASSWORD` signieren (siehe
  `docs/SIGNING-UPDATES.md`). Danach mit
  `Get-AuthenticodeSignature` prüfen.
- Ausschließlich HTTPS ausliefern. Kein HTTP, keine selbstsignierten
  Zertifikate für Produktiv-Feeds.
- Serverzugang mit starker Authentifizierung schützen; Uploads nur vom
  Release-Rechner. `release/publish/MANIFEST.txt` dient als lokale Kontrolle,
  nicht als Vertrauensanker.
- `latest.yml` und `SHA256SUMS.txt` samt `.sig` immer gemeinsam mit den
  referenzierten Dateien veröffentlichen. Die SHA-512-Prüfsumme in
  `latest.yml` erkennt Downloadfehler, die Ed25519-Signatur schützt gegen
  Manipulation.

## Ehrliche Grenzen

- **SmartScreen:** Ohne EV-Zertifikat zeigt Windows auch bei korrekt
  signiertem Setup eine Warnung. Reputation baut sich erst mit Downloads auf.
  Das ist kein Fehler der App.
- **Portable:** `Vita Deck <version>.exe` unterstützt kein Auto-Update. Nutzer
  müssen die neue Portable-Datei selbst herunterladen.
- **Beta-Kanal:** `make-update-feed.js` schreibt derzeit dieselbe `latest.yml`
  in `stable/` und `beta/`. Ein echter Beta-Kanal braucht einen separaten
  Build bzw. eine angepasste Feed-Erzeugung.
- **GitHub Releases:** `releases/latest/download` ist eine einzige URL für
  alle Kanäle; Assets haben keine Ordner, sodass `stable/` und `beta/` mit
  ihren gleichnamigen Dateien nicht in dasselbe Release passen. Für
  Auto-Update mit zwei Kanälen besser eigener Server oder GitHub Pages
  (Details in A.2).
- **Netzwerkfunktionen:** `webhookAllowPrivate` und LAN-/Private-Netz-Themen
  sind bewusst opt-in und kein Release-Blocker. Sie ändern nichts an der
  Veröffentlichungsfähigkeit des Pakets.
