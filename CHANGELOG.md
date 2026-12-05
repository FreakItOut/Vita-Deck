# Changelog

Alle wichtigen Änderungen an Vita Deck. Format nach
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach
[Semantic Versioning](https://semver.org/lang/de/).

## [3.41.1] – 2026-11-28

3.41.1 **ersetzt 3.41.0**: Der dortige Galerie-Fix (`vita2d_wait_rendering_done`
inline im Zeichenpfad) verlängerte Frames so stark, dass schnelle
Remote-Eingaben verloren gingen (Hardware: „Galerie-Mehrfachauswahl
fehlgeschlagen“).

### Behoben

- **Textur-Lebensdauer ohne Warten im Zeichenpfad (Fix A2):** Texturen werden
  weder inline noch explizit beim Schließen/Löschen der Galerie freigegeben.
  `preview_free()` merkt sie nur noch vor; eine Deferred-Free-Liste (max. 32)
  wird **einmal pro Frame** in `ui_present()` nach `swap_buffers` mit genau
  einem `vita2d_wait_rendering_done()` abgearbeitet. Der Preview-Cache bleibt
  größenbegrenzt; beim Beenden wird die Liste zusammen mit dem Cache geleert.
- **Keine verlorenen Remote-Eingaben:** Statt eines Einzel-Slots gibt es einen
  Ringpuffer (8) im Shared-State. Der Worker schreibt jede neue `remote_id`
  hinein; die UI entnimmt bis zu 8 pro Frame **unter Lock in ein lokales
  Array**, gibt das Lock frei und wendet erst dann `handle_pad`/`handle_touch`
  an (kein Deadlock). Der Pre-Boot-Schutz `remote_min_at` verwirft Eingaben
  aus einer früheren Sitzung (`remote stale pre-boot`).
- **Netz-Robustheit:** Ein Worker-Watchdog in einem eigenen Thread schließt
  nach 12 s den Socket hart und loggt `worker-status-watchdog`; der
  Icon-Timeout sinkt von 12 s auf **4 s**.

### Hinzugefügt

- **Diagnose:** UI-Heartbeat `ui-phase.txt` (~1/s mit Frame-Zähler) zeigt nach
  einem Hänger, ob der UI-Thread noch Frames macht. Request-Phasen
  `worker-status-send/-recv/-done/-timeout` grenzen den steckengebliebenen
  Schritt ein. `ui-phase.txt` und `phase.txt` bleiben im Build.
- **Testwerkzeuge:** `tools/vita-outage-test.ps1` (Server 30 s aus, Rückkehr)
  und `tools/vita-soak.ps1`. `tools/vita3k-test-server.js` leert bei
  `/test/reset` jetzt auch `remoteQueue`, `remoteQueues` und `remoteRequests`;
  die Testdeck-Retention von 100 wirkt dem `deleted=1`-Flake entgegen.

### Tests

- **Galerie-Stress:** 10× Öffnen/Schließen bei 24 Aufnahmen und 5×
  Markieren/Löschen mit Nachlegen (`deleted=2`) ohne Hänger.
- **Hardware-Matrix:** 3× `-AllPages` hintereinander 58/58; zusätzlich
  **58/58 auf dem finalen 3.41.1-VPK** (echte Vita, `install true`,
  `build/hardware/v411-final.txt`, Exit 0).
- **5-Minuten-Soak (finales VPK):** **53 Runden, 53 Seitenwechsel OK, 13×
  Galerie, 13× Palette, 13/13 Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-132515.txt`).
- **10-Minuten-Soak:** **107 Runden, 107 Seitenwechsel, 26× Galerie, 26×
  Palette, 26/26 Screenshots, 0 Fehler, 0 Geräteverluste**.
- **Ausfall-Test (Server 30 s aus):** OK – die App lief weiter, Seitenwechsel
  nach Rückkehr OK, `queue-overflow: 0`, `remote-stale: 0`.
- **Übrige Suiten:** Syntax **67/67**, Brücke **94/94**, Plugin-Netzwerk
  **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**, Playwright **8/8**.

### Hardware

- **Hardware:** **58/58 auf dem finalen 3.41.1-VPK** (`98877D09…`): echte
  Vita, `install true`, Version 3.41.1 im Boot-Log, `-AllPages`
  (`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf demselben
  VPK: **53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette, 13/13
  Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-132515.txt`). 3.41.0 bleibt als Historie
  (Regression, ersetzt durch 3.41.1).

### Grenzen

- **Ursache nicht bis zum Fault-PC bewiesen:** Das SDK hat keinen
  Exception-Handler; der frühere Freeze ist damit nicht auf eine konkrete
  Instruktion zurückgeführt. Behoben sind die nachweisbaren Auslöser
  (Inline-Wait, Einzel-Slot-Race, fehlende Netz-Timeouts); der Watchdog
  verhindert künftige Endlos-Blocks. `ui-phase.txt`/`phase.txt` bleiben als
  Diagnose im Build.
- **Verbleibend:** sporadischer `screenshot upload code=-2` (Retry greift,
  kein Crash), Hardware-Matrix, Code-Signatur/HTTPS-Hosting,
  `runtime: 'node'` als Vertrauensgrenze und Delta-VPK.

## [3.41.0] – 2026-11-28 (ersetzt durch 3.41.1)

### Behoben

- **Galerie-Hänger beim Schließen (PS Vita):** Beim Schließen der Galerie
  wurde der Deck-Hintergrund nachgeladen, während der 12er-Preview-Cache eine
  Textur freigab, die die GPU im vorherigen Frame noch las. Der GPU-/Display-
  Pfad konnte dadurch hängen; das reichte bis zum System-Lockup (Netzwerk weg,
  ~5–10 min nicht erreichbar, in einem Fall komplett mit Power-Cycle). Es war
  **kein Heap-Leck** (frei konstant 226.492.416 Byte) und kein Config-Pfad.
  Reproduktion: Galerie mit 24 Aufnahmen, wiederholtes Öffnen/Schließen;
  Absturz beim 4.–26. Schließen, letzte Log-Zeile jeweils Circle (Schließen),
  danach keine Zeile mehr.
- **Fix in `vita/src/ui.c`:** `preview_free()` wartet mit
  `vita2d_wait_rendering_done()`, bevor eine Cache-Textur freigegeben wird –
  auch für Item-Icons. `ui_clear_previews("ux0:data/vitadeck/shots/")` gibt
  beim Galerie-Schließen (Circle, Touch außerhalb) sowie nach Löschen/Leeren
  alle Screenshot-Texturen frei. `ui_fini` wartet ebenfalls vor dem Aufräumen.

### Hinzugefügt

- **Absturzdiagnose auf der Vita (bleibt drin):** `phase.txt` wird
  überschreibend höchstens alle 200 ms mit `heap`, `page` und `mode`
  geschrieben; `phase-prev` steht als erste Zeile in `boot.log` und
  `crash-info.txt`; alle ~10 s folgt eine Heap-Zeile. Die Log-Rotation sichert
  den Sitzungsanfang nach `boot-part1.log`, damit ein Absturz den Anfang nicht
  verliert.
- **Neues Werkzeug `tools/vita-soak.ps1`:** Dauerbetrieb mit Seitenwechseln,
  Galerie, Palette und Screenshot. Erkennt Geräteverlust, wartet auf die
  Rückkehr, sichert `boot.log`, `crash-info.txt` und `phase.txt` per FTP und
  schreibt einen Report nach `build/soak/`.

### Tests

- **Soak mit Fix:** 12 min, **725 s, 108 Runden, 108 Seitenwechsel OK, 27×
  Galerie, 27× Palette, 27/27 Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-081444.txt`). Die zuvor hängende Sequenz lief 10×
  mit 24 Aufnahmen durch.
- Vita-Build Exit 0, Syntax **67/67**; übrige Suiten unverändert: Brücke
  **94/94**, Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent
  **11/11**, Playwright **8/8**.

### Hardware

- **Hardware-Wortlaut:** 58/58 zuletzt auf **3.40.0**; 3.41.0 enthält den
  Galerie-Fix, die Verifikation auf dem Release-VPK läuft. Für 3.41.0 wird
  **keine** 58/58-Behauptung getroffen.

### Grenzen

- **`maxblock` ist immer 0:** Diese VitaSDK-Version deklariert die Funktion für
  den größten zusammenhängenden Block nicht. `phase.txt` nennt deshalb nur den
  freien User-Speicher; `maxblock=0` ist kein Messwert, sondern ein Fallback.
- **Verbleibende Punkte:** sporadischer `screenshot upload code=-2` (Retry
  greift, kein Crash), Hardware-Matrix, Code-Signatur/HTTPS-Hosting,
  `runtime: 'node'` als Vertrauensgrenze und Delta-VPK.

## [3.40.0] – 2026-11-27

### Hinzugefügt

- **Neue Plugin-Permission `network-private`:** `network` erlaubt nur noch
  öffentliche Ziele. Loopback (`127.0.0.0/8`, `::1`), private Netze
  (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`) und lokale
  Namen (`localhost`, `*.localhost`, `*.local`, `*.internal`, `*.home.arpa`)
  brauchen die eigene Zustimmung `network-private`, die `network` voraussetzt.
- **`ctx.fetch` nutzt die Webhook-Policy:** `electron/net-policy.js`
  (`resolveTarget` + `pinnedRequest`) löst pro Anfrage genau einmal auf,
  prüft **alle** DNS-Records und pinnt die Verbindung an die geprüfte
  Adresse (`agent: false`); `Host` und TLS-SNI bleiben hostnamenbasiert. Ein
  `Host`-Header aus den Plugin-Optionen wird verworfen, URLs mit
  Zugangsdaten werden abgelehnt, Redirects werden weiterhin **nicht**
  automatisch verfolgt (3xx geht an das Plugin).
- **Capabilities und Consent:** `plugin-host.js` kennt die Capability
  `network-private`; `config-store.js` nimmt sie in die Konsens-Rechte-Liste
  auf, damit die Zustimmung beim Speichern nicht verworfen wird.

### Geändert

- **Antwortgrenze mit klarem Fehler:** `ctx.fetch` lehnt Antworten über
  **1 MB** mit „Antwort ist zu groß (max. 1 MB)“ ab. Bewusst kein stilles
  Kürzen, damit kein abgeschnittenes JSON als gültige Antwort gilt. Der
  Webhook-Pfad bleibt bei 64 KiB (der Body wird dort ohnehin verworfen;
  `pinnedRequest` liefert additiv `truncated`).
- **Bewusste Verhaltensänderung:** Plugins mit nur `network`, die lokale
  Dienste ansprachen (Brücke, OBS, Router, Vitacompanion), erhalten einen
  Fehler mit Hinweis auf `network-private`. Bei deklariertem neuen Recht
  fragt der Consent-Dialog erneut. Reine Internet-Ziele funktionieren
  unverändert.
- **Link-Local, Multicast und reservierte Netze bleiben immer gesperrt**,
  auch mit `network-private`; das schließt Cloud-Metadaten wie
  `169.254.169.254` ein.
- **Dokumentation:** [docs/PLUGINS.md](docs/PLUGINS.md) und
  [docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md) beschreiben Policy,
  Permission und Grenzen.

### Tests

- **Plugin-Netzwerk 16/16**, Plugin-Sandbox **10/10**, Consent **11/11**,
  Brücke **94/94**, net-policy **10 Gruppen**, Playwright **8/8**, I18N
  **334 Texte / 599 Übersetzungen, 0 offen**, Syntax **67/67**.

### Hardware

- **Hardware 58/58 auf 3.40.0:** Das VPK `52121C03…` wurde auf einer echten PS
  Vita installiert (`install true`, Version 3.40.0 im Boot-Log bestätigt) und
  mit `-AllPages` vollständig geprüft (`build/hardware/v400-retry2.txt`,
  Exit 0), inklusive Galerie und Screenshot-Upload. Die Vita war
  zwischenzeitlich offline (Absturz); der Lauf wurde nach der Rückkehr
  vollständig beendet. 3.40.0 enthält keine Vita-Änderungen; das VPK trägt nur
  die neue Versionskennung. 3.39.0 bleibt als Historie dokumentiert.

### Grenzen

- **Sandbox-Grenze:** Die Policy gilt für die QuickJS-Sandbox. Ein signiertes
  und vertrautes Node-Plugin (`runtime: 'node'`) hat vollen Node-Zugriff und
  kann `http`/`net` direkt nutzen; dort bleiben Signatur und Trust die
  Vertrauensgrenze.
- **Redirects prüfen ist Plugin-Sache:** `ctx.fetch` folgt keinem 3xx; folgt
  das Plugin einem Ziel, ist der nächste Aufruf eine neue Anfrage mit neuer
  Prüfung und neuem Pin.
- **Kein Zertifikats-Pinning**, kein Schutz gegen einen lokalen transparenten
  Proxy oder eine manipulierte Hosts-Datei; beides liegt außerhalb der
  Anwendung.
- **Delta-VPK** bleibt nicht sinnvoll, weil die Vita nur vollständige VPKs
  installiert.

## [3.39.0] – 2026-11-27

### Hinzugefügt

- **Deck-Backup end-to-end abgesichert:** Neue testbare Kapselung
  `electron/deck-backup.js` für Kodieren/Dekodieren, Dateinamen und Retention;
  `main.js` nutzt sie. Verhalten und Dateiformat bleiben unverändert.
- **Neue E2E-Suite `tests/e2e/deck-backup.spec.js`** (3 Tests, echter Electron +
  Preload-IPC): verschlüsselt anlegen → Datei prüfen (kein `"pages"`) → lesen →
  Deck ändern → wiederherstellen → Config zurückschreiben; Manipulation, Müll
  und Pfad-Traversal ohne Absturz; Klartext-Modus und Retention.
- **Erstmals geprüft:** AES-256-GCM-Roundtrip der automatischen Sicherungen,
  kein Klartext-Leak in der Datei, falscher und fehlender Schlüssel, ein
  gekipptes Byte im Ciphertext (GCM-Auth-Tag), Klartext-Fallback bei
  `ui.backupEncrypt:false`, Ablehnung von Passwort-Snapshots
  (`vitadeck-config-secure`), kaputtes/leeres/fremdes JSON, Pfad-Traversal bei
  Backup-Namen und Retention (`backupCount`/`backupDays`).
- **Dokumentation:** [docs/BACKUP.md](docs/BACKUP.md) beschreibt Snapshots,
  `.vddeck`, Format, Retention und die ehrlichen Grenzen.

### Geändert

- **Klare Meldung bei falschem Schlüssel/GCM-Fehler:** Eine manipulierte oder
  fremde Sicherung liefert `{ ok: false, error }` statt eines Absturzes und
  ohne Krypto-Details.
- **Klartext-JSON ohne `pages` wird abgelehnt:** Eine Datei, die zwar JSON ist,
  aber kein Deck enthält, gilt nicht mehr als gültige Sicherung.
- **Backup-Namen mit Pfadanteilen werden abgelehnt:** Lesen und
  Wiederherstellen akzeptieren nur einen einzelnen `.json`-Dateinamen innerhalb
  von `deck-backups/` (`..`, Pfadtrenner, Laufwerksbuchstaben, Unterordner).

### Tests

- **Deck-Backup 24/24**, Brücke **94/94**, Secure-Config **OK**, Playwright
  **8/8** (3 neue Backup-Tests), Syntax **66/66**.

### Hardware

- **Hardware 58/58 auf 3.39.0:** Das VPK `C7C121BD…` wurde auf einer echten
  PS Vita installiert (`install true`) und mit `-AllPages` vollständig geprüft:
  **58/58** (`build/hardware/v390.txt`, Exit 0), inklusive
  Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload. 3.39.0 enthält
  **keine Vita-Änderungen**; das VPK trägt die neue Versionskennung. 3.38.0
  bleibt als Historie dokumentiert.

### Grenzen

- **Maschinengebunden:** Der Backup-Schlüssel liegt über `safeStorage` an das
  Betriebssystem-Benutzerkonto gebunden; ein anderer Rechner kann eine
  verschlüsselte `deck-*.json` nicht entschlüsseln.
- **Klartext-Fallback ist bewusst:** Ohne brauchbaren `safeStorage`-Schlüssel
  oder mit `ui.backupEncrypt:false` schreibt die App Klartext; das ist
  dokumentiert, kein stiller Fehler.
- **Kein Schutz gegen Malware im selben Benutzerkonto:** Schadcode kann
  `safeStorage` ebenfalls aufrufen.
- **`.vddeck` schützt Integrität/Herkunft, nicht Vertraulichkeit:** SHA-256 und
  Ed25519 erkennen Änderungen und belegen den Exporteur, jeder Leser kann den
  Inhalt aber lesen.
- **Delta-VPK** bleibt nicht sinnvoll, weil die Vita nur vollständige VPKs
  installiert.

## [3.38.0] – 2026-11-27

### Hinzugefügt

- **Persistenter Audit-Trim-Checkpoint:** `audit-chain.json` schreibt jetzt
  Format **v2** (`{ version, entries, checkpoint }`) und bleibt eine atomar
  geschriebene Datei (temp + rename). Ein nacktes v1-Array wird weiterhin
  gelesen und beim nächsten Append migriert.
- **Checkpoint am Kettenanfang:** Er hält `count`, das kumulierte `dropped`,
  `firstHash`, `firstPrevHash`, `at`, den `anchor` (SHA-256 über canonical
  JSON) und ein `mac` (HMAC-SHA256 mit eigenem, über `safeStorage` geschütztem
  `audit-key.bin`; ohne `safeStorage` bleibt `mac` leer).
- **Sichtbare Manipulationen:** Das Löschen des Anfangs, der Austausch des
  Anfangs – auch mit selbstkonsistent neu berechneten Hashes –, ein
  nachträglich abgeschnittenes Ende (`count`-Abgleich) sowie ein manipulierter
  Anker oder MAC werden erkannt (`reason: checkpoint` bzw. `checkpoint-mac`).
  Das frühere Trim-Flag ging beim Neustart verloren; `trimmed`/`dropped` sind
  jetzt persistiert.

### Geändert

- **`auditStatus()`** liefert zusätzlich `anchored` (`hmac`, `hash` oder
  `none`), `dropped`, `checkpointAt` und `macVerified`; `reason` kann jetzt
  `checkpoint` oder `checkpoint-mac` sein.
- **`audit:export`** enthält zusätzlich `audit: { status, checkpoint, entries }`
  (nur Hashes/Metadaten, keine Nutzdaten).
- **Dokumentation:** [docs/AUDIT.md](docs/AUDIT.md) beschreibt Format,
  Prüfregeln, Statusfelder und die ehrlichen Grenzen.

### Tests

- **Audit-Checkpoint 12/12**, Brücke **94/94**, Ops **37 OK**, Syntax
  **64/64**. Zusätzlich adversarial geprüft (9/9): Trim persistiert nach
  Neustart, Anfang löschen → `checkpoint`, Anfang selbstkonsistent fälschen →
  `checkpoint`, MAC kippen → `checkpoint-mac`, ohne Schlüssel →
  `anchored: "hash"` und `ok`, Ende abschneiden → `checkpoint`, v2 ohne
  Checkpoint → `corrupt`.

### Hardware

- **Hardware 58/58 auf 3.38.0:** Das VPK `BA5B9100…` wurde auf einer echten
  PS Vita installiert (`install true`) und mit `-AllPages` vollständig geprüft:
  **58/58** (`build/hardware/v380.txt`, Exit 0), inklusive
  Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload. 3.38.0 enthält
  **keine Vita-Änderungen**; das VPK trägt die neue Versionskennung.

### Grenzen

- **Ohne Schlüssel** kann jeder mit Schreibzugriff Kette *und* Checkpoint
  konsistent neu berechnen; der Anker ist dann eine Prüfsumme gegen
  versehentliche Änderungen, kein Schutz gegen einen Angreifer mit
  Dateizugriff.
- **Mit `safeStorage`-Schlüssel** gilt der Schutz nur bis zur Grenze des
  Benutzerkontos bzw. des Betriebssystem-Schlüsselbunds.
- **Auf einem fremden Rechner** ist der MAC nicht prüfbar; die Kette bleibt
  hash-verankert (`anchored: "hash"`, `macVerified: false`), `ok` bleibt
  `true`. Das ist eine dokumentierte Grenze, kein Fehler.
- **Die v1-Vergangenheit ist nicht beweisbar:** Die Migration verankert ab
  jetzt und setzt `dropped: 0`, weil die frühere Anzahl unbekannt ist.
- **Delta-VPK** bleibt nicht sinnvoll, weil die Vita nur vollständige VPKs
  installiert.

## [3.37.0] – 2026-11-27

### Geändert

- **Geräterechte gelten jetzt auch für Roh-Remote-Eingaben:** `POST /api/remote`
  prüfte bisher nur `actions`, nicht die **Button-Allowlist**; `body.deviceId`
  war ungeprüft; **Touch** umging die Allowlist; und **Zielgeräte mit eigener
  Allowlist** wurden nicht geprüft. Jetzt nutzt `/api/remote` dieselbe
  Autorisierung wie `/api/devices/remote`: Zielprüfung (ohne `manageDevices`
  nur das eigene Gerät), anschließend die Allowlist des Aufrufers **und**
  **jedes** Zielgeräts.
- **Roh-Masken bei gesetzter Allowlist:** Erlaubt sind nur noch
  **L1/R1-Seitenwechsel**. **Touch ist gesperrt**, weil Koordinaten nicht auf
  erlaubte Button-IDs abbildbar sind. Ein Verstoß lehnt die **gesamte**
  Anfrage ab – kein Teilversand bei `all` oder Gruppen – und nennt das Gerät.
- **Bewusste Verhaltensänderung:** Ein gekoppeltes Gerät **ohne** `deviceId`
  steuert jetzt **sich selbst**, statt in die globale Queue zu schreiben.
  PIN-Aufrufer (Dashboard, Stream-Deck-Plugin, Hardware-Test) bleiben
  unverändert, weil sie ohne `deviceId` weiterhin die globale Queue nutzen.
- **PIN-Admin und Ziel-Allowlist:** Auch ein PIN-Admin, der ausdrücklich ein
  Gerät mit eigener Allowlist anspricht, wird abgelehnt. Die Einschränkung des
  Zielgeräts gilt unabhängig vom Aufrufer; der Admin kann die Rechte ändern,
  wenn er das nicht will.

### Tests

- **Brücke 94/94** (neu: 8 Fälle zu Remote-Masken, Fremdziel, Touch,
  Ziel-Allowlist und PIN-Regression), net-policy **10 Gruppen**, Consent
  **11/11**, Sandbox **10/10**. Zusätzlich geprüft: `X` mit Allowlist
  blockiert, `L1`/`R1` erlaubt, Touch blockiert, ohne Allowlist unverändert
  erlaubt.

### Hardware

- **Hardware 58/58 auf 3.37.0:** Das VPK `E8574BD2…` wurde auf einer echten
  PS Vita installiert (`install true`) und mit `-AllPages` vollständig geprüft:
  **58/58** (`build/hardware/v370.txt`, Exit 0), inklusive
  Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload. Der Lauf bestätigt
  zugleich, dass die PIN-Remote-Pfade (Dashboard, Hardware-Test) durch die
  Rechte-Härtung nicht gebrochen sind. Die Vita-Quellen sind gegenüber 3.36.0
  unverändert, das VPK trägt nur die neue Versionskennung.

### Grenzen

- **Delta-VPK** bleibt nicht sinnvoll, weil die Vita nur vollständige VPKs
  installiert; ein Delta bräuchte einen eigenen Patcher auf der Konsole.
- **Roh-Masken** bleiben ohne gesetzte Allowlist unverändert nutzbar; die
  Einschränkung greift bewusst nur, wenn eine Button-Allowlist konfiguriert ist.

## [3.36.0] – 2026-11-27

### Hinzugefügt

- **SSRF-Härtung gegen DNS-Rebinding bei Webhooks:** Das neue Modul
  `electron/net-policy.js` löst den Zielnamen pro Hop genau **einmal** auf,
  prüft **alle** gelieferten Records und **pinnt** die Verbindung an die
  geprüfte Adresse. Der Verbindungsaufbau nutzt einen `lookup`, der nur den
  gepinnten Hostnamen und nur die gepinnte Adresse zulässt; ein zweites,
  unabhängiges DNS-Lookup findet nicht statt. `Host`-Header, TLS-SNI und
  Zertifikatsprüfung bleiben hostnamebasiert, `agent: false` verhindert die
  Wiederverwendung eines Sockets.
- **Redirects hop-weise gepinnt:** Jeder Redirect (301/302/303/307/308) wird
  erneut aufgelöst und erneut gepinnt; das Limit von drei Weiterleitungen
  bleibt.
- **Lokale Namen blockiert:** `localhost`, `*.localhost`, `*.local`,
  `*.internal` und `*.home.arpa` werden ohne Opt-in abgelehnt.
  `ui.webhookAllowPrivate` lockert weiterhin nur Loopback/private Ziele, nie
  Link-Local, Multicast oder reservierte Netze.

### Geändert

- **Adresslogik verschoben:** Die IPv4-/IPv6-Prüfung (IPv4-mapped, NAT64,
  6to4, Multicast, reservierte Netze) ist unverändert, liegt aber jetzt in
  `electron/net-policy.js`; `electron/bridge.js` re-exportiert sie.
- **Verhalten sonst unverändert:** Queue, drei Versuche, Backoff 1/5/15 s,
  5-s-Timeout, HMAC plus Zeitstempel, Dead-Letter und Redirect-Limit bleiben
  wie in 3.35.0.
- **Dokumentation:** `docs/NETWORK-SECURITY.md` beschreibt Auflösung,
  IP-Pinning, Redirects und die verbleibenden Grenzen.

### Tests

- `net-policy` **10 Gruppen** (Adressmatrix, genau ein Lookup, beide
  Node-`lookup`-Formen inklusive `{all:true}`, IP-Pinning, `Host`-Header,
  64-KiB-Kappung, Timeout, AllowPrivate-Zustellung an einen lokalen Server,
  Rebinding-Simulation, Redirects); Brücke **93/93**, Plugin-Sandbox
  **10/10**, Consent **11/11**, Playwright **5/5**, I18N **334/597, 0 offen**,
  Syntax **63/63**.
- **Adversarial geprüft:** Der Resolver liefert erst Loopback, dann
  `10.255.255.1` → genau **ein** Lookup, Zustellung an die gepinnte Adresse;
  ohne Opt-in kein Treffer am lokalen Server; ein Redirect auf
  `169.254.169.254` (Cloud-Metadaten) wird blockiert.
- **Hardware 58/58 auf 3.36.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft (**58/58**, `build/hardware/v360.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
  Das VPK trägt die Versionskennung 3.36.0, die Vita-Quellen sind gegenüber
  3.35.0 unverändert.

### Grenzen

- **Kein SSRF durch öffentliche Ziele:** Ein Angreifer, der DNS für einen
  Namen kontrolliert und ihn auf eine echte öffentliche IP zeigt, betreibt
  kein SSRF; die Bridge verbindet sich zu genau dieser öffentlichen Adresse.
- **Auflösung bleibt eine Momentaufnahme:** OS-Resolver-Cache und
  Hosts-Datei beeinflussen die eine Auflösung, die Verbindung bleibt aber an
  deren Ergebnis gebunden.
- **Kein Zertifikats-Pinning:** Geprüft wird das Zertifikat des Hostnamens
  gegen den System-Trust-Store.
- **Transparenter Proxy:** Ein lokaler, transparenter Proxy liegt außerhalb
  der Bridge und ist nicht abgesichert.
- **Delta-VPK** bleibt technisch nicht sinnvoll: Die Vita installiert nur
  vollständige VPK-Pakete.

## [3.35.0] – 2026-11-27

### Hinzugefügt

- **Berechtigungs-Zustimmung (Consent) für Plugins:** Plugins deklarieren ihre
  Rechte (`network`, `files`, `bridge`). Ohne Zustimmung werden sie nicht
  geladen; `list()`/`logs()` melden sie als `blocked` mit
  `pendingPermissions`, `consentRequired: true` und `consentStale`. Der Nutzer
  bestätigt im Dialog jede Berechtigung einzeln per Checkbox; eine
  Teil-Zustimmung ist gültig (`granted = erlaubt ∩ deklariert`). Abgelehnte
  Rechte erscheinen als „abgelehnt" und bleiben im Runner gesperrt.
- **Erneute Zustimmung nur bei echter Änderung:** Neu gefragt wird bei einem
  neu deklarierten Recht oder – nur bei unsignierten Plugins – bei geändertem
  `moduleHash` (Code-Änderung). Signierte **und** vertraute Plugins werden bei
  reiner Code-Änderung nicht erneut gefragt, weil Signatur und Trust das
  abdecken.
- **Fail-closed bei veralteter Zustimmung:** Im Stale-Fall wird ohne neue
  Zustimmung nichts gewährt. `consentPreviousPermissions` liefert die früher
  erlaubten Rechte, damit der Dialog sie vorhakt und sie nicht stillschweigend
  entzieht.
- **Consent-Record:** `ui.pluginConsent` speichert je Plugin `permissions`,
  `declared`, `at`, `moduleHash` und `publisher` (bereinigt und begrenzt). Der
  Host validiert jede Zustimmung gegen die deklarierten Rechte, `declared`
  kommt aus dem Manifest. Ein Uninstall löscht den Record.
- **Neuer IPC `plugins:setConsent(id, permissions)`:** `list()`/`logs()`
  liefern zusätzlich `grantedPermissions`, `pendingPermissions`,
  `consentDenied`, `consentPreviousPermissions`, `consentRequired`,
  `consentStale` und `consentAt`.
- **UI:** Rechte-Badges (erlaubt/offen/abgelehnt), Block „Berechtigungen
  offen" mit Button, Dialog mit `role="dialog"`, Fokus-Falle, Escape,
  Fokus-Rückgabe und Vorbelegung (offene Rechte an, bei Stale nur die bisher
  erlaubten), Schaltflächen „Erlauben"/„Ablehnen". Der Katalog zeigt die
  Rechte und öffnet den Dialog nach der Installation.

### Geändert

- **Sicherheitsmodell unverändert:** Consent entscheidet über die
  Capabilities; die Isolation liefert weiterhin QuickJS bzw. die
  Prozess-Trennung. Speicher- und Zeitgrenzen gelten unabhängig von der
  Zustimmung.
- **Dokumentation:** `docs/PLUGINS.md` beschreibt Consent, Record, IPC und
  Diagnosefelder; `docs/protocol.md` nennt die Zustimmung im
  Plugin-Sicherheitsabschnitt.

### Tests

- Consent **11/11**, Plugin-Sandbox **10/10**, Brücke **93/93**, Playwright
  **5/5** (neu: `tests/e2e/consent.spec.js`), I18N **334 Texte /
  597 Übersetzungen, 0 offen**, Syntax **61/61**. Config-Migration und
  Secure-Config OK. IPC und UI wurden zusätzlich im echten Electron-Prozess
  durchgespielt (22 Prüfungen, jetzt als E2E-Test abgedeckt).
- **Hardware 58/58 auf 3.35.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft (58/58, `build/hardware/v350.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
  Die Vita-Quellen sind unverändert; das VPK trägt die Versionskennung 3.35.0.

### Grenzen (unverändert)

- **Consent ist keine Sandbox:** Die Zustimmung entscheidet, welche
  Capabilities ein Plugin erhält. Gegen bösartigen Plugin-Code schützt
  weiterhin die QuickJS-Isolate; `runtime: 'node'` bleibt der bewusste
  Vertrauenspfad für signierte und vertraute Plugins.
- **Delta-VPK** bleibt technisch nicht sinnvoll: Die Vita installiert nur
  vollständige VPK-Pakete, ausgeliefert wird weiterhin die vollständige VPK.
- **Rest-Risiken** bleiben offen: DNS-Rebinding, Remote-Raw-Masken,
  Audit-Trim-Checkpoint und Deck-Backup-E2E.

## [3.34.0] – 2026-11-27

### Hinzugefügt

- **QuickJS-Plugin-Sandbox:** Plugin-Code läuft in einer QuickJS-WASM-Isolate
  (`electron/plugin-quickjs.js`) statt in V8. Die Isolate hat keine
  V8-/Node-Objekte, kein `require`, `process`, `Buffer`, `fs`, `net`,
  `import()` oder `WebAssembly`; `Function`/`eval` bleiben in der Isolate
  gekapselt. Der Host ist nur über JSON-RPC (`__vitaCall`, `__vitaToast`,
  `__vitaView`, `__vitaLog`, `__vitaFiles`, Timer) erreichbar. Es werden
  keine Host-Referenzen in den Gastcode gereicht.
- **Runtime-Wahl `quickjs` | `node`:** Unsignierte oder nicht vertraute
  Plugins laufen immer in QuickJS; ein angefordertes `runtime: 'node'` wird
  sichtbar blockiert, es gibt **keinen stillen Node-Fallback**.
  `runtime: 'node'` ist ausschließlich für **signierte und vertraute**
  Plugins erlaubt. Das Feld `runtime` ist nur dann Teil des kanonischen
  Manifests, wenn es gesetzt ist; alte Signaturen bleiben gültig, eine
  nachträgliche Änderung bricht die Signatur.
- **Harte Grenzen pro Aktion:** 16 MB QuickJS-Heap, 512 KB Stack und 5 s
  Interrupt; ein Watchdog beendet auch nie auflösende Promises. Die
  Quelldatei ist auf 1 MB begrenzt.
- **Permissions zentral im Runner:** `network`, `files` und `bridge` werden
  nicht im Gast, sondern in `electron/plugin-runner.js` geprüft. `ctx.fetch`
  erlaubt nur `http:`/`https:` (1 MB Antwort, 5 s); `ctx.files` bleibt per
  `realpath` im Plugin-Ordner (Schutz gegen Traversal und Symlinks, 1 MB);
  `ctx.bridge.get` ist auf GET und die Brücken-Allowlist beschränkt;
  `ctx.action` ist auf vier Ebenen begrenzt.
- **Plugin-API v2:** Aktionen sind `async (ctx, payload)`; die alte Form
  `{ title, run }` bleibt gültig. `list()` und `logs()` liefern zusätzlich
  `runtime`, `sandbox`, `memoryLimit` und `lastError`.

### Geändert

- **Vertraulichkeitsgrenze:** Gegen bösartigen Plugin-Code schützt jetzt die
  QuickJS-Isolate; die Prozess-Isolation bleibt für Verfügbarkeit und hartes
  Beenden zuständig. `runtime: 'node'` bleibt die dokumentierte
  Vertrauensgrenze (Signatur + `moduleHash`, keine Vertraulichkeit).
- **Dokumentation:** `docs/PLUGINS.md` beschreibt Sicherheitsmodell,
  Runtime-Wahl, API v2, Permissions und Diagnosefelder.

### Tests

- Brücke **93/93**, Plugin-Sandbox **10/10**, Stream-Deck-Plugin **OK**,
  UI-Smoke **OK**, Syntax **60/60**. I18N, Parser und Ops sind unverändert.
- **Hardware 58/58 auf 3.34.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft (58/58, `build/hardware/v340.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.

### Grenzen (unverändert)

- **Plugin-Isolation:** Die QuickJS-Isolate ist die Grenze gegen bösartigen
  Plugin-Code. Wer `runtime: 'node'` nutzt, verlässt sie bewusst; dort
  bleiben Signatur, `moduleHash` und Trust-Store die Vertrauensprüfung.
- **Delta-VPK** bleibt technisch nicht sinnvoll: Die Vita installiert nur
  vollständige VPK-Pakete, ausgeliefert wird weiterhin die vollständige VPK.

## [3.33.1] – 2026-11-27

### Behoben

- **Galerie-Eingaben (Vita):** Die Reihenfolge im Galerie-Keyhandler ist
  korrigiert. **SELECT** (markieren), **□** (löschen), **✕** (erneut senden)
  und **○** (schließen) werden vor **L1/R1** (Sortierung) und **L2** (Diashow)
  ausgewertet. Während einer laufenden Diashow schluckte die alte Regel
  „jede Eingabe stoppt“ diese Tasten; jetzt stoppt die Diashow nur noch
  gezielt über **L2** oder **○**.
- **Screenshot-Upload:** `MAX_SCREENSHOT_BYTES` (2 MiB) ist in der Brücke
  definiert. Ein zu großer Upload wird vollständig gelesen, verworfen und
  sauber mit **HTTP 413** (`ok: false`) beantwortet, statt die Verbindung vor
  der Antwort zu zerstören; der letzte gültige Screenshot bleibt erhalten.
- **Vita-HTTP:** Der globale HTTP-Mutex ist entfernt. Statusabrufe und
  Remote-Eingaben warten nicht mehr auf einen laufenden Screenshot-Upload;
  Keep-Alive wird nur noch für GET genutzt, Uploads öffnen eine eigene
  Verbindung. Socket-Timeouts folgen dem Aufruf-Timeout (mindestens 5 s).
- **Diagnose:** Fehlgeschlagene Uploads protokollieren `open failed` bzw.
  `size invalid` mit Fehlercode im Vita-Log.

### Tests

- Brücke **93/93**, Playwright **4/4**, UI-Smoke OK, I18N **332/564**,
  C-Parser **61/61**, Syntax **58/58**, `npm audit` **0 High**.
- Neuer Brückentest **Vita-Screenshot-Upload**: 200 mit PNG, 413 über
  `MAX_SCREENSHOT_BYTES`, letzter Screenshot bleibt unverändert.

### Hardware-Verifikation (Stand 27.11.2026)

- **3.33.1 wurde auf einer echten Vita vollständig geprüft: 58/58 bestanden**,
  inklusive Galerie (Sortierung, Diashow, Mehrfachauswahl, Löschen) und
  Screenshot-Upload. Damit ist der Hardware-Caveat von 3.33.0 aufgehoben.

### Grenzen (unverändert)

- **Plugin-Isolation** bleibt eine Verfügbarkeits- und Berechtigungsgrenze, keine
  Sicherheitsgrenze gegen bösartigen nativen Code im selben Benutzerkonto;
  Signatur, `moduleHash` und Trust-Store bleiben die Vertrauensprüfung.
- **Delta-VPK** bleibt technisch nicht sinnvoll: Die Vita installiert nur
  vollständige VPK-Pakete, ausgeliefert wird weiterhin die vollständige VPK.

## [3.33.0] – 2026-11-27

### Hinzugefügt

- **Multi-Vita:** eigene Remote-Warteschlange pro Gerät (bis zu 8 Eingaben,
  kurze TTL), Gerätegruppen (bis zu 20) und Ziele **Gerät**, **Gruppe** oder
  **Alle** für Seitenwechsel und Aktionen. Globale/PWA-Eingaben erreichen als
  Fallback weiterhin alle Geräte; `/api/status` liefert Status und letzte
  Aktivität je Gerät.
- **Webhook-Queue:** Warteschlange (bis 100), drei Versuche mit
  Backoff (1/5/15 s), 5-s-Timeout, Dead-Letter-Liste (bis 100) und erneutes
  Ausliefern über die Oberfläche. Optional wird die Queue über
  `ui.webhookQueuePersist` gespeichert.
- **Plugin-Sicherheit:** Plugins laufen isoliert in `utilityProcess` (Fallback
  `child_process.fork`), deklarieren **Permissions** (`network`, `files`,
  `bridge`) und werden nur noch signiert **und** vertraut geladen. Die
  Ed25519-Signatur bindet den SHA-256-`moduleHash` der Plugin-Datei; der
  Trust-Store verwaltet Publisher. `pluginsAllowUnsigned` ist ein bewusstes
  Opt-in. Katalog-Installationen laufen über ein Staging-Verzeichnis mit
  atomarem Wechsel und Rollback.
- **Deck-Merge:** Drei-Wege-Zusammenführung mit Basisstand, Strategien
  `incoming`/`current`/`manual`, Konfliktliste, `previewHash` und
  Seitenauswahl (`onlyPages`) vor dem Anwenden.
- **Editor-Gesundheit:** Laufzeit-Heatmap und Tasten-Gesundheit (Erfolge,
  Fehler, Dauer der letzten 200 Ausführungen) im Deck-Editor.
- **Stream Deck:** dynamische Kachelbilder mit Badges und Cooldown-Anzeige,
  Multi-Actions mit bis zu acht Schritten und 30-s-Gesamtdeadline, Dial sowie
  Aktivitätsseiten.
- **Windows:** JumpList für Deck, Doctor und Poststelle, Taskbar-Fortschritt
  für laufende Aktionen und ein Klick auf Benachrichtigungen öffnet die
  passende Ansicht.
- **OBS:** eigener obs-websocket-v5-Client mit Authentifizierung, Reconnect und
  Szenen-Mapping je Aktivität (`nightfall`, `pvp`, `raid`, `other`); das
  Passwort wird wie andere Secrets verschlüsselt und nie angezeigt.
- **PWA-Share:** geteilte Texte/Links aus Windows landen direkt im
  PWA-Dashboard.
- **Vita:** Gesten-Schalter (Wischen/Halten), Seiten-Hintergründe
  (`ux0:data/vitadeck/backgrounds/page<N>.png`), Galerie-Sortierung nach Name,
  Größe oder Datum, Diashow (3 s), Farbenblind-Palette, Schrift
  100/115/130 %, RAM-/VRAM-Telemetrie und korrigierter Screenshot-Rahmen.
- **Betrieb:** Audit-Hashkette (`audit-chain.json`) mit Kettenprüfung,
  Log-Rotation, Crash-Watchdog mit `crash-info.txt`, eindeutiges
  Smoke-/E2E-Profil, SBOM (`build/sbom.cdx.json`), Lizenzbericht
  (`build/licenses.json`/`.md`), `npm run verify:repro` und
  `npm run health:score` (0–100).

### Sicherheit

- **P1 – VM-/Plugin-Vertrauen gehärtet:** Signatur, `moduleHash`, Trust-Store
  und standardmäßig nur signierte+vertraute Plugins. **Grenze dokumentiert:**
  Die Prozess-Isolation dient der Verfügbarkeit und der Trennung von
  Berechtigungen; sie ist keine Sicherheitsgrenze gegen bösartigen nativen
  Code im selben Benutzerkonto.
- **SSRF:** Webhook-Ziele und Redirects werden gegen private, Loopback-,
  Link-Local- und Metadaten-Adressen geprüft (DNS-Auflösung inklusive); private
  Ziele nur nach ausdrücklicher Freigabe. Die Bridge prüft eigene
  ausgehende Ziele ebenfalls.
- **Geräte-Rechte:** Remote-Ziele, Seitenwechsel, Webhook-Retry und
  Dead-Letter-Aktionen verlangen `manageDevices`; Nicht-Verwalter erreichen
  nur das eigene Gerät und bleiben an die Tasten-Allowlist gebunden.
- **Katalog:** Pfadgrenzen, Datei-/Tiefenlimits und Kollisionsprüfung vor dem
  atomaren Einspielen; Fehler stellen den vorherigen Stand wieder her.
- **CSV und Portable:** Formelzellen werden weiterhin neutralisiert; die
  Portable-EXE wird vor der Selbstersetzung erneut gegen SHA-512 geprüft.
- **Audit:** Einträge werden über `prevHash`/`hash` verkettet; manipulierte
  oder fehlende Glieder werden erkannt und gemeldet.

### Behoben

- **Screenshot-Rahmen:** Die Vita zeichnet den Screenshot-Rahmen nicht mehr
  versetzt und aktualisiert die Vorschau erst nach abgeschlossenem Upload.
- **Webhook-Zustand:** Fehlgeschlagene Zustellungen bleiben in der
  Dead-Letter-Liste sichtbar und gehen beim Neustart nicht verloren, wenn die
  Persistenz aktiv ist.

### Hardware-Verifikation (Stand 27.11.2026)

- **3.33.0 wurde nicht vollständig auf der Vita verifiziert.** Das Gerät ging
  während der Tests mehrfach offline; FTP (1337) und Vitacompanion (1338)
  liefen in Timeouts.
- In einem Teillauf bestätigt: **Item-Details**, **Item-Golden**, **Seite 8**
  und **Loadout-Golden**. Die letzten **58/58** Prüfungen stammen von
  **3.31.0**; für 3.33.0 wird kein 58/58 behauptet.

### Delta-VPK

Ein Delta-VPK bleibt technisch nicht sinnvoll: Die Vita installiert
ausschließlich vollständige VPK-Pakete. Ein Delta würde einen eigenen Patcher
auf der Konsole voraussetzen; ausgeliefert wird weiterhin die vollständige VPK.

## [3.32.0] – 2026-11-27

### Hinzugefügt

- **Automation 2.0:** Regeln mit Zeitfenster und Aktivitätsfilter, bis zu vier
  Aktionen pro Regel (Seite, Toast, Webhook, Profil), Snooze, Trockenlauf und
  nachvollziehbarer Regel-Historie.
- **Audit-Export:** Geräte-, Pairing- und Aktions-Audit als JSON oder CSV.
- **OpenAPI im Betrieb:** `/openapi.json` und eine lesbare Übersicht unter
  `/docs`; die PWA bietet Schnellaktionen und lokale Hinweise.
- **Editor:** Lint-Autofix, echte Canvas-Miniaturen im Deck-Verlauf und eine
  Tasten-Heatmap der Nutzung.
- **Vita-Politur:** Farbenblind-Palette, UI-Schrift 100/115/130 %, RAM- und
  VRAM-Telemetrie, Toast-Verlauf (`△`), Galerie-Favoriten (`START` + Datei)
  und OLED-Pixelshift alle 30 Minuten.
- **Plugin-Manager:** Plugins aktivieren/deaktivieren, neu laden, Logs und
  Berechtigungen einsehen. Deaktivierte Plugins laden keinen Code.
- **Backups:** AES-256-GCM-verschlüsselte Snapshots mit Retention
  (`backupCount`/`backupDays`) und Vorschau. Deck-Bundles (`.vddeck`) tragen
  SHA-256 und optional eine Ed25519-Signatur.
- **Portable-Update:** Download mit erneuter SHA-512-Prüfung, Rollback-Kopie
  und Wiederherstellung der vorherigen EXE.
- **Stream Deck:** Multi-Actions mit bis zu acht Schritten, Seitenwechsel über
  den Dial und Aktivitätsseiten.

### Sicherheit

- **Gast-Redaktion:** Gastlinks und `/api/metrics` enthalten keine Webhook-URLs
  oder Profilziele aus Automationsregeln und Regel-Historie.
- **CSV-Injection:** Exportierte Zellen werden vor Formeln gehärtet.
- **Custom-Operationen:** erlaubte `custom`-Pfade werden über eine Allowlist
  geprüft.
- **Portable-Update:** Die geladene EXE wird vor der Selbstersetzung erneut
  gegen die gespeicherte SHA-512-Prüfsumme verifiziert.

### Behoben

- **Vita-Stabilität:** Screenshot-Erzeugung und -Upload laufen nicht mehr im
  UI-Thread; `state_shot_seq` wird erst nach Abschluss gesetzt. Eingaben gehen
  dadurch nicht mehr verloren.

### Hardware-Verifikation (Stand 27.11.2026)

- **3.32.0 wurde nicht vollständig auf der Vita verifiziert.** Das Gerät ging
  während der Tests offline; FTP (1337) und Vitacompanion (1338) waren nicht
  erreichbar.
- Der **Item-Details-Fix** wurde in einem Teillauf bestätigt (**25 OK**,
  Item-/Loadout-Details OK). Die letzten **58/58** Prüfungen stammen von
  **3.31.0** und werden für 3.32.0 nicht behauptet.

### Delta-VPK

Ein Delta-VPK ist technisch nicht sinnvoll: Die Vita installiert ausschließlich
vollständige VPK-Pakete. Ein Delta würde einen eigenen Patcher auf der Konsole
voraussetzen; ausgeliefert wird deshalb weiterhin die vollständige VPK.

## [3.31.0] – 2026-11-26

### Hinzugefügt

- **Toast-Verlauf:** `△` auf dem Deck öffnet die letzten acht Meldungen;
  `O`/`△` schließt das Overlay.
- **Galerie-Favoriten:** `START` markiert Aufnahmen, speichert sie in
  `gallery-favorites.txt`, zeigt „FAV“ und schützt sie vor dem Löschen.
- **OLED-Pixelshift:** Alle 30 Minuten verschiebt sich die Oberfläche um
  einen Pixel (0/+1/−1), um Einbrennen zu reduzieren.

## [3.30.0] – 2026-11-26

### Hinzugefügt

- **Bestätigungs-Countdown:** Der Dialog zeigt „NOCH X s“ und bricht nach
  10 Sekunden automatisch ab.
- **Migrationsvorschau:** Config-Import zeigt Seiten, Profile, Geräte und
  Vorlagen vor dem Übernehmen.

## [3.29.0] – 2026-11-26

### Hinzugefügt

- **QR-Scanner im PWA-Dashboard:** Kamera liest den Kopplungs-QR-Code und öffnet das Dashboard mit PIN.
- **Sprachpakete:** JSON-Datei laden, Übersetzungen zusammenführen und lokal speichern.

## [3.28.0] – 2026-11-26

### Hinzugefügt

- **Theme-Editor:** Eigene Akzent- und Zweitfarbe direkt im Editor, als
  Preset „Eigene Farben“ gespeichert.
- **HTTP-Fuzzing:** `test:fuzz-http` prüft fehlerhafte Bodies, Übergrößen und
  unbekannte Pfade; Brücke bleibt stabil.
- **Overlay-Test:** Brückentest prüft die OBS-Seite.
- **Performance-Trend:** `perf-history.json` mit Delta zum vorherigen Lauf.

### Noch offen aus Stufe 3

QR-Scanner, Vita-Politur (Toast-Verlauf, Bestätigungs-Countdown,
Galerie-Favoriten, Pixelshift), Sprachpakete und Migrationsvorschau.

## [3.27.0] – 2026-11-26

### Hinzugefügt

- **Deck-Verlauf:** Karte im Editor listet Deck-Sicherungen mit Miniaturfarben,
  Unterschiedszähler und Aktionen „Seite übernehmen“ / „Deck laden“.
- **Deck-Vergleich:** Der Unterschieds zähler je Sicherung zeigt geänderte
  Tasten auf gemeinsamen Seiten; einzelne Seiten lassen sich direkt übernehmen.
- **Portables Paket:** Update-Prüfung lädt das signierte Setup aus dem Feed
  in den Downloads-Ordner und zeigt es im Explorer.

## [3.26.0] – 2026-11-26

### Hinzugefügt

- **Aktions-Timeline:** Dashboard-Karte mit Zeit, Dauer, Referenz und
  „Ref“-Kopieren aus der Bridge-Historie.
- **Global-Hotkeys:** `Strg+Alt+P` Poststelle, `Strg+Alt+←/→` Seite,
  `Strg+Alt+D` Deck-Ansicht.
- **Mini-Deck:** Always-on-top-Fenster mit acht Tasten und Seitenwechsel.
- **Tray-Aktionen:** Poststelle, Seite weiter, Mini-Deck direkt aus dem Tray.
- **Asset-Dashboard:** Speicherbelegung im Datenordner prüfen.

### Noch offen aus Stufe 2

Deck-Vergleich/Merge, Deck-Verlauf mit Miniaturen, Portable-Selbstupdate.

## [3.25.0] – 2026-11-26

### Hinzugefügt

- **Bedingte Tasten:** `condition` (Checkliste, Xûr, Lesemodus, Charakter)
  steuert `enabled`/`disabledReason`; die Vita blockt deaktivierte Tasten mit
  Hinweis.
- **Regel-Engine:** Benachrichtigungsregeln können zusätzlich eine **Seite
  wechseln** (`page`) und einen **Webhook** aufrufen; die Vita wertet
  `pageTarget`/`pageAt` aus.
- **Klassen-Profile:** Je Klasse ein Profil zuordnen; beim Charakterwechsel
  wird es automatisch geladen.
- **Zeitpläne:** „Jetzt“-Button führt einen Zeitplan sofort aus.
- **Webhook-Kanal:** POST mit Typ, Titel, Text und Wert bei Regelauslösung.

### Tests

- Brücke 57/57, UI-Smoke OK, I18N 262/524, VPK gebaut.

## [3.24.0] – 2026-11-26

### Hinzugefügt

- **Charakter-Umschaltung:** Auswahl im Dashboard (Alle/Titan/Hunter/Warlock);
  Klasse wird gespeichert, Loadout-Listen und Statusdaten werden gefiltert.
- **Charakter-Aktion:** Neue Deck-Aktion `character` (Ziel `-1/0/1/2`) wechselt
  die Klasse über den Tool-Picker und setzt den Filter auf der Vita.
- **Detail-Suche:** `L1` öffnet die Systemtastatur in Detailansichten; Treffer
  filtern Zeilen, leerer Text löscht die Suche.
- **Status:** `activeCharacter` und Charakterliste mit „AKTIV“-Markierung.

### Tests

- Brücke **57/57** (Charakterfilter), UI-Smoke prüft die vier Optionen,
  Hardware **58/58**, E2E **4/4**, I18N **257/523**.

## [3.23.0] – 2026-11-26

### Hinzugefügt

- **Deck-Linter:** Prüft doppelte IDs, fehlende Ziele, leere Labels, lange Texte
  und Seitenzahl; Klick springt zur Kachel.
- **Interaktive Vorschau:** Klick wählt, Doppelklick testet die Aktion.
- **Tasten-Snippets:** Einzelne Tasten speichern und über Profile/Seiten
  einsetzen.
- **Seiten per Drag:** Seitentabs umsortieren (API `move` bleibt Alternative).
- **Charaktere:** Status liefert bis zu drei Charaktere (Klasse, Licht);
  Dashboard/API können sie anzeigen.
- **Loadout-Preflight:** „Loadout prüfen“ zeigt fehlende Teile vor dem Anwenden.
- **Xûr-Countdown:** Footer zeigt „in 2T 4h“ bzw. „noch 18h“.
- **Offline-Cache:** Dashboard kennzeichnet veraltete Tool-Daten als „CACHE“.
- **PWA-Sitzung:** PIN wird gegen ein `HttpOnly`-Session-Cookie getauscht und
  aus der URL entfernt; Origin-Prüfung ergänzt.
- **Gastzugang:** 60-Minuten-Leselink per Button, ohne Schreibrechte.
- **Geräte-Abmeldung:** Entfernte Geräte erhalten eine Meldung.
- **Delta-Status:** Stabiler `ETag` + `304` für unveränderte Polls.
- **Health/Diagnose:** `GET /api/diagnostics` (Auth) mit Tool-, Client-,
  Queue- und Speicherstatus; Watchdog meldet Vita-Ausfall.
- **Auto-Retry:** GETs werden bei Netzwerkfehlern einmal wiederholt.
- **Vita-Verlauf:** Letzte Aktionen erscheinen in der Diagnose.
- **Detail-Sortierung:** `△` sortiert Detailzeilen nach Wert.
- **Akku-Automatik:** ≤ 20 % schaltet Akkuschonmodus und OLED-Timeout.
- **Farbenblind-Palette:** Option für PC-Statusfarben.
- **Hilfe/FAQ:** Durchsuchbare Problemliste mit Doctor-Verknüpfung.
- **Was ist neu:** Einmaliger Hinweis nach Updates (in Tests deaktiviert).
- **Qualität:** `test:protocol`, Coverage-Skript, CI-Matrix Node 20/22.

### Tests

- Brücke **56/56**, Playwright **4/4**, Hardware **58/58** (Filter),
  I18N **256/523**, Protokoll-Kompatibilität OK.
- Performance: unverändert ~15 KB Status, 74 % kompakt.

## [3.22.0] – 2026-11-26

### Hinzugefügt

- **Benachrichtigungsregeln:** Regel-Editor unter **Verbindung** (Metrik,
  Operator, Schwelle, Cooldown, aktiv/inaktiv); Auslösung bei Schwellen-
  überschreitung als Windows- und Vita-Meldung. Standard: Poststelle ≥ 18,
  Xûr, Checkliste.
- **Aktions-Fehlerhilfe:** Fehler werden erklärt (Token, Lesemodus, 429,
  Timeout, Tool offline) inkl. Wiederholbarkeit.
- **Vita-Detailstack:** `O` führt zur vorherigen Detailansicht zurück;
  `□` filtert auf Zeilen mit Aktionen (Hardware: `detail filter=1/0`).
- **WYSIWYG-Vorschau:** 960×544-Vorschau der Seite im Editor mit Farben,
  Labels und Spans.
- **Layout-Werkzeuge:** Auswahl füllen/leeren per Toolbar.
- **Granulare Sicherung:** Einzelne Seite oder Taste aus einer Deck-Sicherung
  übernehmen.
- **Config-Selbstheilung:** Defekte Konfiguration wird aus der Sicherung
  geladen und im Doctor gemeldet.
- **PWA-Offline-Queue:** Aktionen werden im Dashboard gepuffert und beim
  nächsten Verbinden nachgesendet („n wartend“).
- **Stream-Deck-Titel:** Dynamische Badges (Poststelle, Checkliste, Xûr) auch
  ohne expliziten Badge-Schlüssel.
- **Tastenkürzel:** `F1`/`?` öffnet die Übersicht, `Strg+S` speichert sofort.
- **Metriken/Features:** `GET /api/metrics`, Feature-Liste im Status,
  Korrelations-ID (`ref`) je Aktion.
- **Kompakter Status:** `?compact=1` liefert kurze Schlüssel (im Test 74 % der
  vollen Größe) für langsame Verbindungen.
- **Qualität:** axe-core-Test, Leistungsbudgets (`test:perf`), Reconnect-Soak,
  Winget-/Scoop-Manifeste im Release.

### Tests

- Brücke **53/53** (Regeln, Kompaktstatus, Metriken).
- Playwright **4/4** (Basis, Pairing, visuell, axe).
- Hardware **58/58** (neu: Detail-Filter).
- I18N **246 Texte / 519 Übersetzungen / 0 offen**.
- Leistung: Status 15,2 KB, kompakt 11,3 KB (74 %), 5 ms, Start 312 ms.
- Reconnect-Soak: 2 Neustarts, 0 Fehler.

## [3.21.0] – 2026-11-26

### Hinzugefügt

- **Offline-Aktionswarteschlange (Vita):** Tastendrücke bei PC-Ausfall werden
  lokal gepuffert (max. 8), im Diagnose-Screen angezeigt und nach der
  Rückkehr automatisch nachgesendet (max. 3 Versuche).
- **PWA-Fernsteuerung:** D-Pad, X/O/□/△, SELECT/START/L1/R1 im Dashboard;
  `POST /api/remote` mit PIN, Eingaben laufen über die bestehende
  Remote-Warteschlange.
- **OpenAPI-Abgleich:** `GET /openapi.yaml` wird gegen die erwarteten 78 Pfade
  geprüft; Doctor meldet neue/fehlende Pfade, `npm run test:openapi` nutzt den
  Mock (80 Pfade, 2 neu).
- **Mehrfach-Drag:** Markierte Kacheln gemeinsam verschieben oder mit Strg
  duplizieren (fortlaufende Zielplätze).
- **Seitenvorlagen:** Aktuelle Seite sichern, einfügen und löschen
  (`pageTemplates` in der Konfiguration), inkl. Migration/Cleanup.
- **Einzel-Export:** Seite oder App-Profil als `.vdpage.json` /
  `.vdprofile.json` exportieren und wieder importieren.
- **Tageslicht-Theme:** Helles PC-Theme (`daylight`) zusätzlich zu den neun
  Marken-Paletten; die Vita bleibt OLED-dunkel.
- **Stream Deck: Seitenwechsel:** Property Inspector kann „Vita-Seite wechseln“
  (Zielseite 1–8) statt eine Deck-Taste auszulösen.
- **Endpunkt-Latenzen:** Doctor zeigt Ø/max je Tool-Endpunkt.
- **Barrierefreiheit:** Fokusringe, `aria-current` in der Navigation,
  Fokus-Rückgabe nach Dialogen, Toast-Live-Region.
- **CI/Dauerlauf:** GitHub-CI führt jetzt auch Playwright aus; nächtlicher
  Soak startet Mock und Brücke selbst, schreibt `build/soak-report.json`.
- **Visuelle Regression:** Playwright-Screenshots für Dashboard, Deck und
  Verbindung mit eingefrorener Uhr.

### Tests

- Brücke **50/50** (neu: PWA-Remote, Endpunkt-Latenzen).
- Playwright **3/3** (Basis, Pairing, visuell).
- I18N **236 Texte / 513 Übersetzungen / 0 offen**.
- OpenAPI **80 Pfade, 2 neu, 0 fehlend**, Contract 78 Pfade.
- Soak-Kurztest: 10 OK, 0 Fehler, 55 MB RSS.

## [3.20.0] – 2026-11-26

### Hinzugefügt

- **Galerie-Mehrfachauswahl:** `SELECT` markiert Aufnahmen, `□` löscht alle
  markierten, `△` leert weiterhin alles. Markierte Zeilen haben Rahmen und
  Zähler; Wischen wechselt die Auswahl.
- **Seiten-Vorschau:** Das Seiten-Overlay zeichnet pro Seite ein Miniaturraster
  mit den Tasten farben (4×2, 4×3, 5×2).
- **Strg+Ziehen dupliziert:** Im Deck-Editor erzeugt Strg+Ziehen eine Kopie der
  Taste am Zielplatz (neue ID), Ziehen ohne Strg tauscht weiterhin.
- **Workflow-Parameter als Formular:** Schlüssel/Wert-Zeilen mit `+ Parameter`
  und `×`; Werte werden typgerecht (Zahl, Boolean, Text) gespeichert.
- **Vollständige EN-Lokalisierung:** 498 Übersetzungen; Toasts, Dialoge und
  dynamische Meldungen (Seitenzahlen, Namen, Speicherpfade) werden übersetzt.
- **Playwright-Pairing:** E2E prüft Challenge, Freigabe-Dialog, Geräte-Token,
  Konsolenbindung und das Umschalten der Geräterechte.
- **Geräte-Liste live:** Nach dem Koppeln erscheint die Vita sofort; die Liste
  aktualisiert sich mit dem Brücken-Polling.

### Geändert

- Galerie-Fußzeile und Markierungszähler, Seiten-Overlay-Namen werden auf die
  Vorschaubreite gekürzt.
- `npm test` enthält den neuen I18N-Test (`tools/i18n-test.js`).

### Tests

- Hardware: **57/57** (neu: Mehrfachauswahl markiert, markierte gelöscht).
- Playwright: **2/2** (UI-Basis + Pairing/Rechte).
- Brücke 48/48 · Vita3K 10/10 · UI-Smoke OK · I18N 230 Texte/0 offen.

## [3.19.0] – 2026-11-26

### Hinzugefügt

- **Zeilenaktionen auf der Vita:** Detailzeilen mit `action`/`target` sind
  jetzt antippbar (Checklisten abhaken/löschen, Erinnerungen löschen). Der
  Detail-Cursor folgt `HOCH`/`RUNTER`, `X` löst die Zeile aus
  (`POST /api/action/row`). Neue Einträge per `START` über die
  Buchstaben-Tastatur (Checkliste, Erinnerungen).
- **Tasten-Sperrzeit:** Pro Taste 0–60 s Cooldown gegen Doppeldrücke; die
  Brücke antwortet mit `429` und Restzeit.
- **Aktions-Audit pro Gerät:** Die letzten 30 Aktionen je Vita werden
  gespeichert (Zeit, Taste, OK/Fehler) und im Geräte-Bereich angezeigt.
- **Icon-Bibliothek:** Karte unter **Verbindung** listet eigene PNG-Icons,
  zeigt Vorschau/Größe und löscht sie mit Bestätigung.
- **Vorlagen-Galerie:** Miniatur-Vorschau von Standard-, Paritäts- und
  leerem Deck im Editor; Klick lädt die Vorlage.
- **Live-Zustand je Gerät:** Gekoppelte Vitas zeigen Seite, Modus und Overlay
  im Geräte-Bereich (Mehrgeräte-Übersicht).
- **Update-Release-Notes:** `latest.yml` enthält die Notizen aus dem
  CHANGELOG; der Download zeigt Prozent, MB und Geschwindigkeit.
- **Latenz-Verlauf:** Der Doctor zeichnet die letzten Tool-Antwortzeiten als
  Sparkline.
- **PWA offline:** Der Service Worker cached das Dashboard und die App-Hülle,
  sodass die Seite ohne PC-Netz neu lädt (Status aus dem lokalen Cache).
- **Playwright-E2E:** `npm run test:e2e` startet Electron isoliert
  (`--e2e`) und prüft Deck, Galerie und Icon-Bibliothek.

### Geändert

- **Befehlspalette:** `R1` wechselt den Filter (Alle, Seiten, Tasten,
  Ansichten, Aktionen); die Fußzeile zeigt den aktiven Filter.
- **Seitenwechsel:** kurzer Fade zusätzlich zum Seitenblitz.
- **Remote-Eingaben:** Die Brücke hält eine Warteschlange (bis 8 Eingaben),
  damit schnelle Tastendrücke nicht verloren gehen oder die Reihenfolge
  wechseln.
- **Status-Budget:** Test sichert ≤ 32 KB Status und ≤ 40 Ansichten ab.
- **`VdRow.action`:** 24 statt 16 Byte, damit `checklist-toggle` und
  `checklist-delete` vollständig ankommen.
- **Stream-Deck-Plugin:** Eigenes PNG je Taste im Property Inspector
  (max. 80 KB) mit Vorschau/Entfernen.

### Tests

- Hardware: 55/55 (Checklisten-Ansicht, Zeilenumschaltung, Notizen).
- Brücke: 48/48 inkl. Remote-Reihenfolge und Cooldown.
- Vita3K: 10/10, UI-Smoke, Parser, Contract (78 Pfade), Playwright 1/1.

## [3.18.0] – 2026-11-26

### Destiny-2-Tool 1.5.4 / API 1.5.0 übernommen

- **HMAC-Signatur:** Die Brücke signiert Anfragen mit
  `X-D2-Timestamp`/`X-D2-Signature`, wenn die Tool-API `requireLanHmac`
  verlangt; Schalter unter **Verbindung → HMAC-Signatur**. Der Verbindungstest
  signiert ebenfalls.
- **Tool-Suche:** Neue Aktion **Tool-Suche** (`op: search`) mit Suchbegriff
  im Ziel; Treffer aus Items, Loadouts und Checkliste erscheinen als
  Detailansicht auf der Vita (`GET /search`).
- **Neue Ansichten:** **Notizen** (`/notes`), **Erinnerungen** (`/reminders`),
  **Queue & API** (`/queue`) und **Digest-Vorschau** (`/digest/preview`) als
  Tasten (`notes-view`, `reminders-view`, `queue-view`, `digest-view`).
- **Diagnose:** Der Verbindungstest liest zusätzlich `/auth/status` und
  `/queue`.
- **API-Explorer/Contract:** Die neuen Endpunkte (`/search`, `/notes`,
  `/reminders`, `/queue`, `/digest/preview`, `/characters`, `/metrics`,
  `/metrics.txt`, `/audit`, `/logs`, `/tokens`, `/changelog`,
  `/openapi.yaml`) sind im Contract-Test abgedeckt (**78 Pfade**).
- **Mock:** Liefert die neuen Antworten und prüft optional HMAC.

### Geändert

- Vita-Status fasst bis zu 40 Ansichten (mehr Platz für Details und Suche);
  der Statusspeicher wächst entsprechend.
- Tool-Doku nennt API **1.5.0** und App **1.5.4**.

Hinweis: Die reinen Tool-UI-Neuerungen (Fokusmodus, Einfach/Erweitert,
Loadout-Warteschlange mit Konflikterkennung, 90-Tage-Verlauf) haben keine
eigenen API-Endpunkte; sie bleiben im Destiny-2-Tool. Alle neuen
API-Funktionen sind übernommen.

## [3.17.0] – 2026-11-26

### Hinzugefügt

- **Eigene Tasten-Icons:** Im Editor ein PNG hochladen (max. 512 KB,
  8–1024 px). Es wird als `item:<id>` gespeichert, auf der Vita
  heruntergeladen und im Editor als Bild angezeigt.
- **Galerie-Miniaturen:** Beim Speichern entsteht zusätzlich ein 160×90-PNG
  unter `shots/thumbs/`; die Liste zeigt alle Vorschauen, nicht nur die
  ausgewählte.
- **Galerie leeren:** Im Galerie-Overlay zweimal **△** drücken; löscht
  Aufnahmen und Miniaturen nach Bestätigung.
- **Server-Fingerprint:** Wird beim Koppeln, im Dashboard und in der
  Vita-Diagnose angezeigt (`SHA-256` aus Server-MAC, Format `XXXX-XXXX-XXXX`).
- **Seitenanzeige am Stream-Deck-Drehregler:** Nach dem Drehen zeigt der
  Encoder Seitenname und Position (`2/8`).
- **Warteschlangen-Chip:** Der Editor zeigt die Anzahl offener Tool-Aufträge.
- **Marken-Themes:** Crimson, Graphite und Silver zusätzlich zu den
  Element-Paletten.
- **About-Karte und Splash:** Logo, Version, Fingerprint und Support-Bundle
  in der Hilfe; die Vita blendet beim Start das Logo ein.
- **PWA:** Strenge CSP und Installationshinweis für das Dashboard.
- **NSIS:** Abschlussseite startet die App nach der Installation.
- **CI:** Manueller Workflow `Vita Build` für selbst gehostete Windows-Runner
  mit VitaSDK.

### Behoben

- **△ in Overlays:** Triangle erreicht jetzt Galerie und Seiten-Overlay,
  statt die Diagnose zu öffnen (Galerie leeren, Seite löschen).

## [3.16.0] – 2026-11-26

### Marke

- **Neues Logo:** Das Eagle-/FREAKITOUT-Logo aus `assets/logo-source.jpg` ist
  jetzt App-Icon, Tray-/PWA-Icon, Stream-Deck-Icon, NSIS-Header/-Sidebar und
  Vita-LiveArea (icon0, pic0, bg, startup).
- **In-App-Logo:** Der Einrichtungsbildschirm der Vita zeigt das Logo über
  „VITA DECK“; der PC-Kopf nutzt es statt der alten Kachelmarke.
- **Farben:** Akzent ist das Logo-Rot `#e11b22`, dazu Schwarz, Graphit und
  Silber (`#c9ced8`). Die Standard-Deckpalette nutzt Rot/Silber/Graphit;
  Grün bleibt für Erfolgs-/Online-Zustände.
- **Doku:** README-Logo und aktualisierte PC-/Vita-Screenshots.

### Behoben

- **Veraltete Remote-Eingaben:** Remote-Kommandos aus dem Status-Cache oder
  älter als 8 s werden ignoriert; sie öffnen beim Start keine Overlays mehr.
- **Hardware-Test:** Seitenwechsel und Galerie werden bei verlorener
  Brücken-Eingabe wiederholt; `/test/reset` setzt die Remote-Sequenz zurück.

## [3.15.0] – 2026-11-26

### Hinzugefügt

- **Tasten-Allowlist pro Gerät:** In der Geräteliste lässt sich eine Liste
  freigegebener Tasten wählen (Mehrfachauswahl). Ohne Auswahl gilt weiter
  „alle Tasten“; nicht freigegebene Tasten antworten mit HTTP 403.
- **Seiten umbenennen und sortieren (Vita):** **START** im Seiten-Overlay
  öffnet die Systemtastatur für den Namen, **L1/R1** verschiebt die Seite
  nach vorn/hinten. Die Brücke akzeptiert dafür `rename` und `move`.
- **Galerie-Vorschau:** Die ausgewählte Aufnahme wird als Vorschaubild
  angezeigt (eigener PNG-Cache, max. 3 Bilder).
- **Delta-Updates:** Die NSIS-Blockmap wird in den Update-Feed kopiert, in
  `SHA256SUMS.txt` aufgenommen und von der Release-Prüfung kontrolliert.
  `electron-updater` lädt damit nur geänderte Blöcke, sobald der Feed
  erreichbar ist.
- **Vita3K-Smoke erweitert:** richtet das Emulator-Profil automatisch auf
  den Testserver ein, prüft zusätzlich das Seiten-Overlay und das
  Verschieben einer Seite (10 Prüfungen, `--host`/`--port`/`--pin`).

### Geändert

- `POST /api/deck/page` kennt jetzt `rename` (`name`) und `move` (`to`).
- Der Testserver übernimmt Deck-Änderungen in seine Konfiguration.
- **Statusabfragen laufen während einer Aktion weiter** (alle 4 s), damit
  Screenshot-Anfragen, Remote-Eingaben und Benachrichtigungen nicht auslaufen.

## [3.14.0] – 2026-11-26

### Hinzugefügt

- **Screenshot-Galerie auf der Vita:** **SELECT lange drücken** öffnet die letzten
  Aufnahmen aus `ux0:data/vitadeck/shots`; **X** lädt die gewählte Datei
  erneut hoch (inkl. Retry), **□** löscht sie, **O** schließt. Touch wählt
  Zeilen.
- **Seitenverwaltung auf der Vita:** Im Seiten-Overlay legt **□** eine neue
  Seite an, **△** löscht die gewählte (die letzte bleibt), **SELECT**
  dupliziert sie. Die Brücke prüft `deckEdit` und begrenzt auf 8 Seiten.
- **Deck-Editor:** **Strg+A** wählt alle Tasten der Seite, **Entf** leert die
  Auswahl, Pfeiltasten folgen jetzt dem tatsächlichen Raster (4×3, 5×2).
- **Stream-Deck-Property-Inspector:** lädt Seiten und Tasten über die Brücke
  (`sendToPlugin`) und füllt Auswahllisten; manuelle ID bleibt möglich.
- **Vita3K-Smoke-Test:** `npm run test:vita3k:smoke` startet Testserver und
  Emulator, prüft Palette, Buchstaben-Tastatur und Galerie und schreibt
  `build/hardware/vita3k-smoke.json`.
- **Brücke:** neuer Endpunkt `POST /api/deck/page` (`add`, `duplicate`,
  `delete`) mit Rechte- und Grenzprüfung.

### Geändert

- Galerie- und Seiten-Overlays melden ihren Zustand als `overlay=gallery`
  bzw. `pages`, damit Tests sie erkennen.

## [3.13.0] – 2026-11-25

### Hinzugefügt

- **OLED-/Akku-Modus:** In **Anzeige & Eingabe** einstellbar (immer an,
  30 s, 60 s oder 2 min). Nach der Zeit dimmt die App, eine Eingabe weckt
  sie; die erste Berührung wird nur zum Aufwecken verbraucht.
- **Dynamische Bildrate:** 60 fps bei Eingabe, ~30 fps im Leerlauf und
  ~15 fps im gedimmten Modus.
- **Buchstaben-Tastatur als IME-Fallback:** **START** in der Befehlspalette
  öffnet ein A–Z-Raster mit LEER, DEL, OK und ABBR – unabhängig von der
  Systemtastatur.
- **Palette-Verlauf:** die letzten fünf ausgeführten Befehle stehen bei
  leerer Suche oben.
- **Loadout-Kacheln:** fehlende Items tragen einen roten Punkt.
- **Schreibrechte pro Gerät:** zusätzlich zu „Aktionen“ lässt sich
  **Schreibaktionen** getrennt sperren.
- **Geräte-Ablauf:** Zugang pro Vita auf 7/30/90 Tage oder unbegrenzt
  setzen; danach 401 mit „neu koppeln“.
- **Screenshot-Upload:** bis zu zwei Wiederholungen mit 3 s Abstand.
- **Icon-Cache:** maximal 120 Dateien, älteste werden automatisch entfernt.
- **Diagnose:** zeigt jetzt auch die aktuelle Bildrate.
- **PWA:** Aktionen fragen vor dem Ausführen nach und melden Offline.

### Noch nicht enthalten

- TLS/PSK im LAN, Screenshot-Galerie auf der Vita, Seitenverwaltung auf der
  Vita, Deck-Editor-Mehrfachauswahl, Stream-Deck-Property-Inspector,
  Vita3K-CI und die externe Hardware-Matrix/24-h-Soak.

## [3.12.0] – 2026-11-25

### Hinzugefügt

- **Einmal-Kopplungscode:** Die PC-App erzeugt einen sechsstelligen Code
  (5 Minuten gültig). Er steckt im QR-Code, wird nach erfolgreicher Kopplung
  sofort ungültig und lässt sich mit **Neuer Code** neu erzeugen. Die PIN
  bleibt für Dashboard/API bestehen.
- **Per-Gerät-Rechte:** Jede Vita kann einzeln steuern, ob sie **Aktionen**
  ausführen, **Screenshots** oder **Logs** senden, das **Deck ändern** oder
  **Geräte verwalten** darf. Standard: Aktionen/Screenshots/Logs/Deck an,
  Geräteverwaltung aus.
- **PC-Geräteverwaltung:** Die Geräteliste zeigt Checkboxen für die Rechte;
  Änderungen wirken sofort auf die Brücke.
- **Vita:** Das Einstellungsfeld heißt **PIN/Code** und akzeptiert den
  Einmal-Code.

### Sicherheit

- Die Brücke prüft die Rechte bei jedem Aktions-, Screenshot-, Log-,
  Deck- und Geräte-Endpunkt. Ein eingeschränktes Gerät erhält HTTP 403.
- Der Einmal-Code wird nur im Speicher gehalten und nach Nutzung gelöscht.

## [3.11.0] – 2026-11-25

### Hinzugefügt

- **Loadout-Kacheln mit vier Item-Icons:** Jede Loadout-Taste zeigt auf der
  Vita ein 2×2-Raster der ersten vier Items. Echte Item-PNGs werden über
  `/api/icon` geladen; solange sie fehlen, dienen die Typ-Icons als Fallback.
- **Bridge:** Die Loadout-Ansicht liefert die Icon-Keys mit, und die Vita lädt
  die Item-Icons im Hintergrund nach.
- **Kompakte Raster:** Auf 4×3-Seiten werden die vier Icons verkleinert, damit
  Name und Untertitel nicht überlappen.

### Tests

- Hardware-Smoke: **44/44**, Seite 8 mit vier Icon-Rastern im Golden.
- Brücke: **39/39**, inklusive Prüfung auf vier Loadout-Icons.

## [3.10.0] – 2026-11-25

### Hinzugefügt

- **Item-Detailseite auf der Vita:** Neue Aktion **Item-Details** öffnet
  Perks, Werte, Power, Fundort und Wishlist-Status eines Items. Die Seite
  nutzt die bestehende Detailansicht mit Scrollen.
- **Tool-Browser:** Bei Item-Treffern gibt es neben **Als Icon** jetzt
  **Als Detail**; damit wird die ausgewählte Deck-Taste zur Item-Taste.
- **Wishlist-Anzeige:** `GODROLL`, `FAST` oder `WUNSCH`, Treffer-Notiz
  (`PvE · 4/4 Perks`) und Quelle (`DIM Wishlist`) direkt auf der Vita.
- **Bridge:** lädt `/item/{id}` für Item-Tasten, cached die Antwort und baut
  die Ansicht `item:<hash|instanceId>`.
- **Hardware-Test:** Item-Detail auf der 2×2-Seite inklusive Golden,
  Schließen und neuer Zählung (44 Prüfungen).

### Behoben

- **Ruhige PC-Screenshots:** Von der Brücke angeforderte Screenshots zeigen
  keinen Speicher- oder Upload-Toast mehr. Aufeinanderfolgende Goldens
  bleiben dadurch stabil.
- **Minimodus entfernt:** Das Destiny 2 Tool bietet `/action/mini` nicht mehr
  an; die Aktion ist aus dem Editor verschwunden, damit keine toten Tasten
  mehr angelegt werden.

## [3.9.0] – 2026-11-25

### Hinzugefügt

- **Befehlspalette auf der Vita:** **L1+R1** öffnet eine durchsuchbare Liste
  aller Seiten, Tasten, Tool-Ansichten und Schnellaktionen.
- **Freie Suche:** Über **X** oder Tippen öffnet sich die Systemtastatur (IME);
  die Treffer werden unscharf gefiltert, Groß-/Kleinschreibung zählt nicht.
- **Schnellaktionen:** Deck aktualisieren, Einstellungen, Diagnose,
  Screenshot senden, Benachrichtigungen und Sprung zur Startseite.
- **Eigene Palette-Taste:** Neue Aktion **Befehlspalette** im Deck-Editor;
  ein Startwert im Ziel filtert die Palette direkt (z. B. `Feld`).
- **Palette-Taste im Standarddeck:** Auf der Seite **Aktionen** ersetzt
  **Befehle** die doppelte Checklisten-Verknüpfung.
- **Hardware-Test:** prüft Öffnen, Schließen, Trefferzahl und Suchfilter der
  Palette und erstellt einen Palette-Screenshot.

### Behoben

- **Fernsteuerung nach Neustart:** Die Vita vergleicht jetzt Remote-ID **und**
  Zeitstempel. Vorher ignorierte sie neue Eingaben, wenn der PC-Testserver
  seine ID-Zählung bei 1 begann.
- **Cleaner Palette-Screenshot:** Der Test wartet den Aktualisierungs-Toast ab,
  bevor er die Palette aufnimmt.

## [3.8.0] – 2026-11-25

### Hinzugefügt

- **Deck-Raster 4×3 und 5×2:** Jede Seite hat jetzt `cols` und `rows`,
  unterstützt bis zu 12 Tasten und berechnet die Kachelgrößen dynamisch.
  Der PC-Editor bietet die Rasterauswahl direkt über dem Deck.
- **Tasten verschieben:** Im Kontextmenü **Verschieben** wählen, dann die
  Zielkachel antippen. Die neue Reihenfolge wird über `/api/deck/move`
  gespeichert.
- **Kompakte Kacheln:** Bei flacheren 4×3-Kacheln werden Icon, Text und
  Kurzinfo automatisch verkleinert, damit nichts überlappt.
- **Fernsteuerung aller Tasten:** Quadrat und Dreieck wirken jetzt auch über
  die Brücken-Eingabe (Loadout-Details, Diagnose).
- **Dauerbetrieb:** Die Vita setzt alle 5 Sekunden die Auto-Suspend- und
  OLED-Timer zurück. Das Deck bleibt im Hintergrund erreichbar, statt nach
  kurzer Zeit einzuschlafen.

### Behoben

- **Seitenwechsel im Hardware-Test:** Wird über den gemeldeten Seitenzustand
  bestätigt, nicht mehr über alte Logzeilen. Screenshots werden erst nach
  bestätigter Seite aufgenommen.
- **Sauberer Neustart:** Der Test beendet die App und erkennt eine neue
  Sitzung an der Boot-Epoche; schlägt `quit` fehl, wird die Vita neu gestartet.
- **Eingabe-Fallback:** Kommen physische Tasten nach einem Neustart nicht an,
  nutzt der Test dieselben R1/L1- und Aktionssignale über die Brücke.
- **Alter Testserver:** Der Test verweigert einen Server ohne `/test/reset`,
  damit keine veralteten Zustände oder Overlays übernommen werden.
- **Screenshot-Toast:** PC-angeforderte Screenshots zeigen keinen Hinweis
  mehr im Bild.

## [3.7.0] – 2026-11-25

### Hinzugefügt

- **Live-Kacheln:** Aktion **Live-Kachel** im Deck-Editor mit Postfach,
  Xûr, Reset-Countdown, Nightfall und Tresor; Werte kommen aus `cards`.
- **Stream-Deck-Feedback:** Das Plugin liest Status und Deck-Konfiguration,
  setzt Titel und Farbe und zeigt Badge-Werte.
- **Dial-Unterstützung:** Encoder drehen = vorherige/nächste Tool-Ansicht,
  Drücken = konfigurierte Aktion.
- **PWA-Dashboard:** Dashboard ist installierbar, mit Manifest,
  Apple-Meta-Tags und Service Worker.
- **Live-Zähler im Status:** Postfach, Tresor, Xûr, Reset und Nightfall
  werden auf der Vita geparst.

## [3.6.0] – 2026-11-25

### Hinzugefügt

- **Seitenwahl:** Tippen auf die Seitenanzeige öffnet eine Liste aller Seiten
  mit direkter Auswahl.
- **Benachrichtigungen gruppiert:** gleiche Titel werden als `Titel ×N`
  zusammengefasst.
- **Ruhezeiten:** Aus, 22–6 Uhr, 23–7 Uhr oder immer; stumme Hinweise zählen
  nicht mehr am Glocken-Badge.
- **Latenz in der Diagnose:** letzte Statusantwort in Millisekunden.
- **Watchdog:** bleibt der Status über 30 Sekunden aus, fordert die Vita eine
  neue Verbindung an.

## [3.5.0] – 2026-11-25

### Hinzugefügt

- **Profil-Export/-Import:** PC-App exportiert alle drei Vita-Profile als
  JSON und schreibt sie über FTP zurück.
- **Automatischer Profil-Fallback:** Nach drei fehlgeschlagenen
  Verbindungsversuchen wechselt die Vita auf das nächste vorhandene Profil.
- **Geräteverwaltung auf der Vita:** **Geräte** listet Kopplungen und kann
  fremde Geräte entfernen; das eigene Gerät ist geschützt.
- **Plugin-Liste auf der Vita:** **Plugins** zeigt installierte Erweiterungen,
  Version und Aktionsanzahl.
- **Sicheres Connection-Pooling:** kurze Keep-Alive-Wiederverwendung (max.
  2 Sekunden) mit automatischem Neuaufbau; im Hardware-Test stabil.
- **Neue Brücken-API:** `/api/devices/remove`, Geräte- und Plugin-Metadaten
  im Status.

## [3.4.0] – 2026-11-25

### Hinzugefügt

- **Anzeige & Eingabe:** Neues Overlay **ANZEIGE** in den Einstellungen.
- **Schriftgröße 150 %** zusätzlich zu 100/115/130 %.
- **Hoher Kontrast:** weiße Schrift, hellere Sekundärtexte, schwarzer Hintergrund.
- **Farbpaletten:** Standard, Deuteranopie, Protanopie, Tritanopie, Monochrom.
- **Rear-Touch konfigurierbar:** Scrollen + Seite, nur Seite, nur Scrollen, aus.
- **Benannte Serverprofile:** `name=` in der Profildatei, Anzeige im
  Einstellungs-Untertitel.
- **Loadout-Vorschau:** Tool-Browser zeigt bis zu vier Item-Icons pro Loadout.
- **Fault-Test:** `npm run test:fault` prüft Online, Ausfall mit Cache und
  Wiederanlauf.

## [3.3.0] – 2026-11-25

### Hinzugefügt

- **Schnellbearbeitung 2.0:** Kontextmenü **Mehr …** mit Icon wechseln,
  Farbe wechseln, Aus-/Einblenden, Zurücksetzen und Rückgängig.
- **Erweiterte lokale Overrides:** speichern jetzt auch Icon, Farbe und
  Sichtbarkeit; ausgeblendete Tasten bleiben im Raster, lösen aber nichts aus.
- **Benachrichtigungen:** Zeile öffnet die zugehörige Seite, **AKTIV/STUMM**
  schaltet Kategorien stumm; der Zähler ignoriert stumme Typen.
- **Aktivitäts-Hinweis** enthält die Zielseite und springt direkt dorthin.

## [3.2.0] – 2026-11-25

### Hinzugefügt

- **Aufgeräumte Vita-Einstellungen:** größere Abstände, eigene Fehlerzeile,
  keine Überlappung von Titel und Feldern.
- **QR-Kamera-Vorschau:** Livebild, Scanrahmen, Status und **Kreis =
  abbrechen** statt eines blinden 20-Sekunden-Scans.
- **Bessere Bildschirmtastatur:** Groß/klein, Cursor links/rechts,
  Löschen, Leeren und Zeichenzähler.
- **Aktions-Overlay:** laufende Aktion mit Schritt, Warteschlange und
  Abbruchhinweis.
- **Offline-Banner:** letzter Datenstand und Hinweis auf SELECT.
- **Idle-Uhr:** Uhr/Datum nach einer Minute, dezente Pixelverschiebung.
- **Diagnose-Logs:** **LOGS** sendet die Vita-Logs direkt an den PC.
- **Schriftgröße 100/115/130 %**.
- **Adaptives Polling:** offline längere Abstände, weniger Netzlast.
- **Auto-Loadout-Schutz:** höchstens ein automatischer Wechsel pro 5 Minuten.
- **Tool-Browser:** Suche, Seltenheitsfilter, Power-Anzeige und
  Icon-Cache-Leeren.

## [3.1.0] – 2026-11-25

### Hinzugefügt

- **Automatischer Bungie-Icon-Cache:** Das Destiny-2-Tool liefert
  Manifest-Icon-Pfade zu Items, Händlern und Godrolls. Vita Deck lädt die
  PNGs von `www.bungie.net`, prüft die Signatur und cached sie lokal.
- **Tool-Browser mit echten Icons:** Jede Zeile zeigt das Item-Icon;
  **Als Icon** übernimmt es auf die ausgewählte Deck-Taste (`item:<hash>`).
- **Vita-Item-Icons:** Die Vita lädt `item:`-Icons über
  `/api/icon?hash=…` nach `ux0:data/vitadeck/icons/` und zeichnet sie im
  Deck; fehlt ein Icon, greift das Item-Typ-Icon.

## [3.0.0] – 2026-11-25

### Hinzugefügt

- **QR-Kopplung:** Die PC-App zeigt den Kopplungscode als QR-Bild
  (`vitadeck://pair?...`, Bibliothek `qrcode-generator`).
- **QR-Scan auf der Vita:** **QR-CODE SCANNEN** in den Einstellungen öffnet
  die Frontkamera und dekodiert den Code mit quirc (ISC-Lizenz). Adresse,
  Port und PIN werden übernommen.
- **Mehrserver-Profile** bleiben kombinierbar: Der Scan füllt das aktuelle
  Profil.

## [2.9.0] – 2026-11-25

### Hinzugefügt

- **Vita-Sprache:** Die Einstellungen schalten zwischen Deutsch und Englisch
  um (`language=de/en` in `settings.txt`). Menüs, Dialoge, Kontextmenü und
  Hinweise sind übersetzt; Deck-Inhalte bleiben in der Sprache der PC-App.
- **Sprach-Chip:** **DE/EN** oben rechts im Einstellungs-Overlay.

## [2.8.0] – 2026-11-24

### Hinzugefügt

- **Lokale Schnellbearbeitung:** Über das Kontextmenü **Titel ändern** und
  **Untertitel ändern** mit Bildschirmtastatur.
- **Lokale Overrides:** Änderungen werden in
  `ux0:data/vitadeck/overrides.txt` gespeichert und beim Laden auf die
  Deck-Tasten angewendet.
- **Tastaturzugang:** Quadrat öffnet das Kontextmenü auch ohne Touch.

## [2.7.0] – 2026-11-24

### Hinzugefügt

- **PNG-Atlas:** Die Vita lädt `app0:atlas.png` mit eingebauten Deck- und
  Item-Typ-Icons (`weapon`, `armor`, `engram`, `material`).
- **Eigene Icons:** PNGs in `assets/vita/icons/` werden beim Build in den
  Atlas aufgenommen; der Dateiname ist der Icon-Name.
- **Optionale TTF:** `assets/vita/font.ttf` wird als `app0:font.ttf` gepackt
  und nur bei vorhandener Datei geladen.
- **Atlas-Test:** `npm run test:atlas` prüft Größe, Zähler und Namensliste.

## [2.6.0] – 2026-11-24

### Hinzugefügt

- **Plugin-System:** Lokale JavaScript-Plugins aus
  `%APPDATA%\Vita Deck\plugins`; Aktionen erscheinen als
  **Plugin-Aktion** im Deck-Editor.
- **Stream-Deck-Plugin:** `VitaDeck.streamDeckPlugin` mit eigenem
  WebSocket-Client, Aktionseinstellungen und Export über die PC-App.
- **Plugin-Dokumentation** unter `docs/PLUGINS.md`.

## [2.5.0] – 2026-11-24

### Hinzugefügt

- **Mehrserver-Profile:** Die Vita speichert bis zu drei Server in
  `settings-1.txt` bis `settings-3.txt`; das Profil wird im
  Einstellungs-Overlay gewechselt.
- **Kontextmenü:** Langes Drücken auf eine Taste öffnet Aktionen und
  Loadout-Details; Steuerkreuz und X/O bedienen das Menü.
- **Action-Queue:** Bis zu drei Aktionen werden nacheinander ausgeführt statt
  verworfen.
- **Hold-to-Confirm:** Bestätigungspflichtige Tasten lösen erst nach 1,2 s
  Halten aus.
- **Schriftgröße:** 100 % oder 115 % direkt in den Vita-Einstellungen.
- **Kopplungscode:** Die PC-App zeigt einen `vitadeck://pair`-Code zum Kopieren
  und als QR-Inhalt.

## [2.4.0] – 2026-11-24

### Hinzugefügt

- **Per-Activity-Theme:** Raid, Nightfall, PvP und Dungeon können eine eigene
  Akzentpalette aktivieren; die Vita lädt die Config beim Aktivitätswechsel neu.
- **Automatisches Loadout:** Pro Aktivität kann ein Loadout hinterlegt werden,
  das bei erkanntem Wechsel automatisch angewendet wird (abschaltbar).
- **Aktivitätsprofile** zeigen Seite, Theme und Loadout-Hinweis.

## [2.3.0] – 2026-11-24

### Hinzugefügt

- **Aktivitätsprofile:** pro Raid/Nightfall/PvP/Dungeon eine Seite und ein
  Loadout-Vorschlag; die Vita nutzt die Profilseite, der PC zeigt eine
  Benachrichtigung mit Loadout-Hinweis.
- **LAN-Galerie:** Deck-Galerie im Browser unter `/gallery?pin=…` mit Download
  der `.vddeck`-Dateien.
- **Web-Dashboard** und **PC-Tool-Browser** aus 2.1/2.2 bleiben enthalten.

## [2.2.0] – 2026-11-24

### Hinzugefügt

- **Vita-Benachrichtigungszentrum:** Glocke im Header, ungelesene Zähler und
  Overlay mit den letzten Hinweisen; Tippen oder Kreis schließt die Liste.
- **Benachrichtigungs-Historie in der Brücke:** Postfach, Xûr, Reset, Akku und
  fehlgeschlagene Aktionen werden als `notices` an die Vita geliefert.
- **Web-Dashboard mit Deck-Steuerung** und **PC-Tool-Browser** aus 2.1.0
  bleiben enthalten.

## [2.1.0] – 2026-11-24

### Hinzugefügt

- **PC-Tool-Browser:** Händler-Wunschrollen, Godroll-Items und Loadouts direkt
  unter **Verbindung**; Loadouts lassen sich anwenden.
- **Web-Dashboard mit Steuerung:** Deck-Seiten und Tasten werden im Browser
  geladen; Aktionen werden direkt an die Brücke gesendet.
- **Deck-Galerie** und **Nutzungs-Heatmap/Smart Page** aus 2.0.0 bleiben
  enthalten.

### Geändert

- Dashboard zeigt Aktivität, Deck und Aktionen in einer responsiven Ansicht.
- Tool-Browser nutzt den vorhandenen Tool-Token; keine zusätzliche Kopie.

## [2.0.0] – 2026-11-24

### Hinzugefügt

- **Activity-aware Decks:** Der PC sendet die aktuelle Aktivität; die Vita
  wechselt bei aktivierter Option automatisch auf Seiten mit „Raid“,
  „Nightfall“, „Dungeon“ oder „PvP“ im Namen.
- **Tasten-Heatmap:** Nutzungszähler pro Taste im Dashboard.
- **Smart Page:** erzeugt aus den häufigsten Aktionen eine neue Seite.
- **Deck-Galerie:** Decks lokal speichern, auflisten und mit einem Klick laden.
- **Web-Dashboard:** Browser-Ansicht unter `/dashboard?pin=…` mit Karten,
  Ansichten, Akku und Screenshot.
- **`autoPage`** im Deck und **`serverMac`** im Config-Payload.

### Geändert

- Kachel-Layout unterstützt 1×1, 2×1, 2×2, 3×1 und 4×1.
- Hardware-Smoke prüft weiterhin 29 Punkte inklusive 2×2-Golden.

## [1.9.0] – 2026-11-24

### Hinzugefügt

- **2×2- und Full-Width-Kacheln:** freies Raster mit Spalten-/Zeilenspanne,
  Editor-Vorschau und Golden-Test auf der Vita.
- **Status-Cache auf der Vita:** letzter Status inklusive Views wird unter
  `ux0:data/vitadeck/status.json` gespeichert und beim Start geladen.
- **OLED-Schutz:** automatische Dimmung nach 60 Sekunden Inaktivität.
- **Rear-Touch-Gesten:** Detailansicht scrollen, mit zwei Fingern die Seite
  wechseln.
- **Wake-on-LAN:** PC-MAC wird beim Koppeln übernommen; die Vita sendet ein
  Magic Packet aus dem Offline-Screen.
- **Server-MAC im Config-Payload:** `serverMac` wird an die Vita übertragen und
  in `settings.txt` gespeichert.
- **Parser-Test:** 61 Prüfungen inklusive 2×2-Metadaten.

### Geändert

- Layout-Raster unterstützt jetzt 1×1, 2×1, 2×2, 3×1 und 4×1.
- Kachelgröße wird als `span`/`rows` im Button gespeichert; `wide` bleibt
  kompatibel.
- Hardware-Smoke prüft die 2×2-Seite gegen ein neues Golden.

## [1.8.0] – 2026-11-24

### Hinzugefügt

- **Ein-Klick-D2-Integration:** Tool-Konfiguration sichern, Stream-Deck-API
  aktivieren, Token erzeugen und beide Konfigurationen aktualisieren.
- **Stream-Deck-Profilimport:** `.streamDeckProfile`/ZIP oder Profilordner
  einlesen; Seiten, Navigation und D2-Website-Aktionen übernehmen.
- **Workflow-Debugger:** Trockenlauf direkt im Builder, Ergebnisanzeige und
  Variablen wie `{{postmaster}}`, `{{vault}}`, `{{xurActive}}`, `{{player}}`.
- **Zeitpläne erweitern:** Bearbeiten, Bedingungen (online, Postfach ≥ 18,
  Xûr, offene Checkliste) und Lauf-Historie.
- **Livebild bis 4 fps** und **Screenshot-Vergleich** mit zwei Bildern.
- **CI-Workflow:** Node-Tests und UI-Smoke auf Windows.
- **Neue Tests:** Stream-Deck-Import und D2-API-Aktivierung.

### Geändert

- Workflow-Ergebnisse enthalten Schrittantworten für die Anzeige.
- Schedule-Formular bleibt nach dem Speichern im Bearbeitungsmodus bedienbar.
- UI-Texte in `main.js` bereinigt (Zeichensatz).

## [1.7.0] – 2026-11-24

### Hinzugefügt

- **2×1-Kacheln:** Breite pro Taste, dynamisches Raster auf der Vita und
  Editor-Vorschau. Eine leere achte Taste schafft Platz.
- **Akkuschonmodus:** 30 fps und 20-Sekunden-Refresh, per Deck-Schalter.
- **Workflow-Builder:** Schritte anlegen, verschieben, löschen, Parameter und
  Bedingungen bearbeiten, Vorlagen für Weekly, Xûr, Poststelle und Nightfall.
- **Batch-Builder:** Vorlagen und mehrzeilige Aktionslisten.
- **Trockenlauf:** `dryRun` für Loadout, Batch, Workflow, Digest und Poststelle.
- **API-Explorer:** GET/POST/PATCH/DELETE mit JSON-Body und Antwortansicht.
- **D2-Integrationsassistent:** Diagnose unterscheidet Tool offline,
  API deaktiviert, Token ungültig und Lesemodus; zeigt API-Version und Befehle.
- **Offline-Cache:** letzter guter Stand bleibt mit „Offline“-Hinweis sichtbar.
- **ETag/SSE:** bedingte Tool-Anfragen und optionaler Event-Stream zur
  schnelleren Aktualisierung.
- **Signierte Updates:** Ed25519-Signatur für `latest.yml` und
  `SHA256SUMS.txt`, Prüfung vor Download und Installation.
- **Händler- und Godroll-Ansichten:** `/vendors?wishlist=1` und
  `/items?filter=godroll` inklusive Detailseiten und Badges.
- **Screenshot-Export:** Galerie als ZIP mit Zeitstempeln.
- **IPv6-Allowlist:** exakte Adressen und CIDR-Bereiche.
- **Einrichtungskarte:** vier Schritte mit Live-Status auf dem Dashboard.
- **Weitere Icons:** Wochen-Icon und überarbeitete Aktionssymbole.
- **Neue Tests:** Update-Signatur, Config-Migration, D2-Contract, Soak-Harness
  und 2×1-Hardware-Golden.

### Geändert

- Aktionslimit der Brücke von 30 auf 120 pro Minute erhöht.
- Passwort für den sicheren Export mindestens 8 Zeichen.
- Loadout-Browser zeigt fehlende Teile vor dem Anwenden.
- Command-Palette mit Fuzzy-Suche und Verlauf.
- Update-Dialog zeigt Release-Notes.
- Doctor prüft Auth-Sperren, Tool-API-Version und deaktivierte API.
- Hardware-Smoke umfasst 8 Seiten und **29 Prüfungen**.

## [1.6.1] – 2026-11-24

### Hinzugefügt

- **Destiny-2-API 1.5:** Tastenaktionen für Fokus, Meldung, Händler, Sammlung,
  Wochenplan, Händler-Filter, Rüstungs-Picker, Postfach-Zähler, Xûr-Erinnerung,
  Batch, Workflow, Webhook-Test, Job-Abbruch sowie nächstes/vorheriges Loadout
  und nächste/vorherige Tool-Ansicht.
- **Live-Daten:** Aktivitäten, Nightfall, Saison und Crafting als Ansichten,
  Stat-Tasten und Badges.
- **Freie API-Anfragen:** `custom` unterstützt GET, POST, PATCH und DELETE mit
  optionalem JSON-Body, z. B. für `/items`, `/search`, `/notes`, `/reminders`,
  `/queue` und `/auth/status`.
- **Workflow-Bedingungen:** `if`, `equals`, `contains`, `not`, `gte`, `lte` und
  `exists` direkt aus einer Taste.
- **Dokumentation:** [docs/DESTINY2-API.md](docs/DESTINY2-API.md) mit allen
  unterstützten Tool-Endpunkten.

### Geändert

- Tool-Aufrufe folgen keinen Redirects mehr; der D2-Token bleibt bei der
  konfigurierten Origin.
- `body` und `method` sind neue lokale Button-Felder; bestehende Decks bleiben
  kompatibel.
- UI-Smoke prüft die neuen Aktionen und den Workflow-Editor.

## [1.6.0] – 2026-11-24

### Hinzugefügt

- **Vita-Update aus der App:** Update-Banner öffnet die Ein-Klick-Installation
  direkt für die erkannte Vita.
- **Tray-Modus:** Tray-Icon mit Fenster öffnen, Brücke starten/stoppen, Doctor
  und Beenden; Fenster schließen kann im Tray bleiben.
- **Windows-Benachrichtigungen:** Postfach voll, Xûr, Weekly-Reset und
  fehlgeschlagene Aktionen, abschaltbar.
- **Zeitpläne:** Digest, Refresh, Inventar/Wunschliste oder Poststelle täglich,
  wöchentlich oder beim Weekly-Reset ausführen.
- **Verschlüsselter Config-Export:** AES-256-GCM + scrypt, optional ohne
  Secrets, inklusive sicherem Import.
- **Persistentes Pairing-Audit + IP-Allowlist:** letzte 100 Kopplungsversuche
  und IPv4-/CIDR-Freigaben.
- **Geräte-Telemetrie:** Akku, Ladezustand, freier RAM, Uptime und WLAN-Status
  werden über Header übertragen und im Dashboard/Doctor angezeigt.
- **Command-Palette:** Strg+K für Navigation, Doctor, Screenshots, Livebild,
  Snapshots, Export/Import, Aktion wiederholen und mehr.
- **Backup-Diff:** Vor dem Wiederherstellen werden Seiten-, Tasten- und
  Konfigurationsunterschiede angezeigt.
- **Loadout-Browser:** Suche, Klassenfilter und Anwenden direkt im PC.
- **Screenshot-Galerie:** letzte 20 Screenshots mit Zeitstempel und Auswahl.
- **Livebild 2 Bilder/s** optional.
- **Netzwerk-Doku:** Allowlist, Reverse-Proxy/HTTPS und mTLS-Hinweise.

### Geändert

- Konfiguration speichert zusätzlich Zeitpläne, Allowlist und Pairing-Audit.
- Doctor prüft zusätzlich Vita-Akku/RAM/WLAN und Zeitpläne.
- CI prüft Redaction, Secure-Config, Deck-Dateien und UI-Assertions.

## [1.5.0] – 2026-11-24

### Hinzugefügt

- **Vita Deck Doctor:** Selbsttest für Konfiguration, Brücke, LAN, Destiny-2-API,
  Token, Zeitabgleich, VPK, Speicher, Logs, Firewall und Backups mit
  Reparatur-Buttons.
- **Backup-Browser:** Deck- und Konfigurations-Snapshots werden versioniert
  abgelegt, angezeigt und direkt wiederhergestellt. Konfigurations-Snapshots
  werden höchstens alle fünf Minuten automatisch erzeugt.
- **Geräteverwaltung:** Vitas umbenennen, Token zurücksetzen, alle Geräte
  trennen, letzte IP/Version und Anzahl der Kopplungen anzeigen. Re-Pairing
  führt dieselbe Konsolen-ID zusammen.
- **Deck-Sharing:** Decks als `.vddeck` exportieren/importieren, inklusive
  Drag&Drop, Vorschau und automatischer Sicherung.
- **Editor-Ausbau:** Seite duplizieren, Verlaufsliste mit direkter Auswahl,
  Snapshots, Favoriten-Seite, Mehrfachbearbeitung (Farbe/Badge/Bestätigung)
  und Favoriten-Stern pro Taste.
- **Livebild:** 1 Bild/s für maximal 60 Sekunden, ohne Archivkopie auf der
  Vita. Remote-Touch und D-Pad bleiben aktiv.
- **Aktionsmetriken:** Dauer/Erfolg der letzten Aktionen, „Wiederholen“,
  D2-Latenz und ein Schutzschalter nach drei aufeinanderfolgenden Fehlern.
- **Adaptives Polling:** 2 Sekunden bei Aktivität, 10 Sekunden im Leerlauf;
  Long-Poll weckt die Vita bei Remote-Eingaben sofort.
- **WLAN-Wechsel-Erkennung:** Adresswechsel löst automatisch eine neue
  Verbindung aus.
- **Strukturierte Logs:** JSONL zusätzlich zum Textlog, Filter nach Typ/Suche,
  Export als Text oder CSV und zentrale Redaction.
- **Update-Kanäle:** Stable/Beta, `latest.yml` pro Kanal, letzte Prüfung in der
  UI und Rollback über ein früheres Setup.
- **Barrierefreiheit:** Schriftgröße 100/115/130 %, reduzierte Animationen,
  Fokusfalle in Dialogen, Skip-Link und Screenreader-Labels.
- **Vollständigere Lokalisierung:** deutlich mehr dynamische Meldungen und
  neue Doctor-/Backup-/Editor-Texte auf Englisch.
- **CI-Härtung:** UI-Smoke-Test mit echten Assertions, Redaction-Test und
  Schema-v4-Fuzz-Prüfung.

## [1.4.0] – 2026-11-23

### Hinzugefügt

- **Kopplungs-Freigabe:** Neue Vitas werden erst nach einem Dialog am PC
  akzeptiert. Die Konsolen-ID wird an das Geräte-Token gebunden; ein kopiertes
  Token von einer anderen Konsole wird abgelehnt.
- **Upgrade-Schutz:** Vita-Apps vor 1.3.0 erhalten HTTP 426 mit klarer Meldung.
  Der PIN-Fallback ist nur noch über den bewusst aktivierten
  Kompatibilitätsmodus möglich. PIN-Mindestlänge: 6 Ziffern.
- **Screenshot-Verwaltung:** Die Vita behält die letzten 30 Bilder (einstellbar)
  und räumt ältere automatisch auf. „Bilder leeren“ entfernt alle Aufnahmen.
- **Vita-Panel auf dem Dashboard:** Letzter Screenshot, Version, IP, Kontakt und
  Direktaktionen ohne Wechsel zur Verbindungsseite.
- **PC-Zeitzone:** Die Vita übernimmt UTC-Offset und zeigt exakt die PC-Uhrzeit;
  auch Screenshot-Zeitstempel nutzen die PC-Zeitzone.
- **Ein-Klick-Einrichtung:** Die PC-App erkennt Vitacompanion/FTP, lädt die VPK
  entpackt hoch, setzt `settings.txt` (Kopplung bleibt erhalten), installiert
  per `promote` und startet Vita Deck.
- **Fernsteuerung und Long-Poll:** D-Pad, Face-Buttons, L1/R1, SELECT/START und
  Touch lassen sich vom PC senden. Der Status-Long-Poll liefert Eingaben sofort.
- **Loadout-Details:** Mods und Artifact-Perks mit Namen; „X Loadout anwenden“
  direkt in der Detailansicht.
- **Editor:** Drag&Drop zum Tauschen, Mehrfachauswahl mit Strg/Shift, eigene
  Deck-Vorlagen speichern/laden/löschen.
- **D2-Resilienz:** Token nur noch im `X-D2-Token`-Header, Request-Coalescing,
  429-Retry mit Backoff.
- **Log-Hygiene:** Alte Logs werden beim Start redigiert; die Vita lädt
  `boot.log`, `boot-prev.log` und `crash-info.txt` an den PC. Support-Pakete
  enthalten die Vita-Logs.
- **Auto-Update:** Optionaler generischer Feed (`latest.yml`), Download,
  Installation und Neustart über `electron-updater`.
- **Lokalisierung:** Deutsch/Englisch für die statische Oberfläche.
- **Barrierefreiheit:** Große Schrift, hoher Kontrast, Fokusrahmen und
  Tastatursteuerung im Deck-Editor.
- **Multi-Vita:** Jedem gekoppelten Gerät kann ein eigenes Deck-Profil
  zugewiesen werden.
- **Hardware-Matrix:** `tools/hardware-matrix.ps1` für mehrere Vitas; der
  Smoke-Test prüft zusätzlich Zeitzone, Konsolen-ID, Log-Upload, Remote und
  Screenshot-Aufräumen sowie optional alle Seiten mit Goldens.

### Geändert

- `npm run dist` baut die VPK jetzt aus den aktuellen Quellen, bevor die
  PC-Pakete erzeugt werden.
- CI prüft JavaScript, Brücke, C-Parser, Fuzz, VPK und den UI-Smoke-Test.
- Neue Prüfungen: `npm run verify:release` und `release/latest.yml`.

## [1.3.0] – 2026-11-23

### Hinzugefügt

- **HMAC-Gerätekopplung:** Die Vita koppelt sich einmalig per Challenge-Response
  mit der PIN und erhält ein eigenes Geräte-Token. Weitere Anfragen werden mit
  HMAC-SHA256 signiert; die PIN wird nicht mehr bei jeder Anfrage übertragen.
- **Deck-Profile:** mehrere Decks (z. B. PvE/PvP) mit Anlegen, Umbenennen,
  Duplizieren und Löschen im PC-Editor.
- **Vollständiger Verlauf:** Undo/Redo-Stack (Strg+Z / Strg+Y), Tastenzwischen-
  ablage (Strg+C / Strg+V), Profile und Vorlagen inklusive.
- **PNG-Screenshots:** 960×544 statt 1,5 MB BMP, atomar über `.tmp` + Rename,
  zusätzlich zeitgestempelt unter `ux0:data/vitadeck/shots/`.
- **Vita-Ansicht im PC:** Screenshot auf Anfrage, Anzeige des letzten Bildes,
  Vita-Version, letzter Kontakt und Update-Hinweis.
- **Fehlende Loadout-Teile:** Der Loadout-Detailview markiert nicht besessene
  Items (`owned: false` / `missing: true`) und färbt Seltenheiten
  (Exotisch, Legendär, Selten, Gewöhnlich).
- **Nur-Lesen-Modus:** Das Destiny 2 Tool im Lesemodus wird auf der Vita und im
  PC angezeigt; schreibende Aktionen werden vor dem Bestätigungsdialog blockiert.
- **Asynchrone Aktionen:** Fortschritt („Schritt x/y“) und Abbrechen für Makros
  und lange Aktionen; der Status pollt während einer Aktion schneller.
- **Wachhalten und Resume:** Die Vita setzt den Idle-Timer zurück und verbindet
  sich nach dem Aufwachen sofort neu. Reconnect mit exponentiellem Backoff.
- **L1/R1 als Seitenwechsel:** zusätzlich zu L/R; löst das Problem synthetischer
  Trigger bei Vitacompanion. Fußzeilen-Pfeile sind jetzt echte Touch-Ziele.
- **Tasten-Diagnose:** Die Diagnose zeigt Roh- und gedrückte Tastenbits.
- **Akzent-Themes:** Destiny, Solar, Void, Arc, Stasis und Strand.
- **Skeleton-Ladeanzeige** und sanfter Seitenwechsel.
- **Bridge-Härtung:** Bind-IP, Pflicht-Header `X-Vita-Deck`, Origin-Schutz,
  Auth-Logging, Secret-Redaktion in Logs und Support-Paket.
- **Windows-Firewall:** Prüfen und Regel per UAC anlegen direkt aus der App.
- **Tool-Start:** Pfad zum Destiny 2 Tool wählen und Tool aus der App starten.
- **Portable-Modus:** Konfiguration und Logs neben der portablen EXE.
- **Support-Paket:** ZIP mit redigierter Konfiguration, Logs, Metadaten und
  letztem Vita-Screenshot.
- **Hardware-Smoke-Test:** `tools/vita-hardware-test.ps1` mit Golden-Screenshots
  für Seite 7 und Loadout-Details.
- `SHA256SUMS.txt` und dieses Changelog.

### Geändert

- Protokollversion **3**; die Vita sendet `X-Vita-Deck`, Geräte- und
  Signatur-Header.
- Statusantworten enthalten `readOnly`, `action`, `serverTime` und
  `screenshotRequest`; die Vita nutzt die Serverzeit für Signaturen.
- Detailansichten erlauben bis zu 20 Zeilen (scrollbar).
- Untertitel auf der Vita kontrastreicher.

### Behoben

- PNG-Screenshots waren vertikal gespiegelt und hatten vertauschte Rot-/Blau-
  Kanäle.
- Der Screenshot-Upload meldete trotz erfolgreicher Übertragung einen Fehler.
- Im Nur-Lesen-Modus erschien vor dem Blockieren noch der Bestätigungsdialog.
- Abstürze/Freezes nach Screenshots durch fehlende GPU-Synchronisation und
  parallele FTP-Lesezugriffe.

## [1.2.2] – 2026-11-23

### Behoben

- Screenshot wartet auf `vita2d_wait_rendering_done()`.
- Screenshot wird atomar über `screenshot.tmp` → `screenshot.png` ersetzt.
- **SELECT + START** funktioniert auch in Diagnose, Dialogen und Keypad.

### Dokumentation

- Hardware-Test auf Firmware 3.60 mit Vitacompanion 1.10 dokumentiert.
- `vita-agent-bridge` 1.1 ist auf 3.60 nicht lauffähig (3.63+/3.65-NIDs).

## [1.2.1] – 2026-11-23

### Behoben

- Kalender-Icon zeichnete einen senkrechten Streifen bis zum Bildschirmrand.
- Blitz-Polygon auf leeren Tasten löste auf der Loadout-Seite einen
  GXM-Fehler/Freeze aus; ersetzt durch Plus-/Grid-Icon.
- Große Parser-Strukturen statisch statt auf dem Stack; Boot-Log erweitert.

### Hinzugefügt

- Loadout-Details per Langdruck oder **□**.
- Safe Mode mit **L1** beim Start.
- Diagnose mit RAM, Ansichten, letzter Aktion, Cache-Reset und Neuladen.
