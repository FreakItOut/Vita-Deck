<p align="center"><img src="assets/icon.png" width="148" alt="Vita Deck Logo"></p>

**Deutsch** · [English](README.en.md)

# Vita Deck

**Das Stream Deck des Destiny 2 Tools – auf der PlayStation Vita.**

Vita Deck verbindet die Stream-Deck-Funktion des Destiny 2 Tools von FreakItOut mit einer nativen PlayStation-Vita-App. Die PC-App richtet alles ein, übersetzt sicher zwischen Vita und Tool und liefert ein konfigurierbares Tastenfeld mit Live-Daten. Aktionen wie Poststelle leeren, Weekly-Digest, Loadouts oder Tool-Ansichten lassen sich direkt auf dem Vita-OLED auslösen.

Ausführliche Schritt-für-Schritt-Anleitung: [ANLEITUNG.md](ANLEITUNG.md) · Prüfbericht: [VERIFICATION.md](VERIFICATION.md) · Echte Vita testen: [docs/HARDWARE-VITA.md](docs/HARDWARE-VITA.md) · Destiny-2-API: [docs/DESTINY2-API.md](docs/DESTINY2-API.md) · Signatur & Updates: [docs/SIGNING-UPDATES.md](docs/SIGNING-UPDATES.md) · Netzwerk & HTTPS: [docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md) · Audit-Kette & Checkpoint: [docs/AUDIT.md](docs/AUDIT.md) · Veröffentlichen: [docs/PUBLISHING.md](docs/PUBLISHING.md)

![Übersicht](screenshots/dashboard.png)

![Deck-Editor](screenshots/deck.png)

![Doctor](screenshots/doctor.png)

## Was ist enthalten?

| Komponente | Beschreibung |
|---|---|
| **Vita-App** | Native C-App für die PlayStation Vita (VPK, 960 × 544, Touch + Tasten) |
| **PC-App** | Electron-App für Windows mit Deck-Editor, Live-Vorschau, Verbindungstest und Protokoll |
| **Brücke** | Lokaler HTTP-Proxy mit PIN-Schutz, UDP-Server-Suche und Live-Badges |
| **VPK** | Fertig gebaut unter [`dist/VitaDeck.vpk`](dist/VitaDeck.vpk) und [`assets/vita/VitaDeck.vpk`](assets/vita/VitaDeck.vpk) |
| **PC-Installer** | `release/Vita Deck Setup 3.41.1.exe` (NSIS) und `release/Vita Deck 3.41.1.exe` (portable) |
| **Prüfsummen** | `release/SHA256SUMS.txt` (VPK, Portable, Setup, gebündelte VPK) |
| **Changelog** | [CHANGELOG.md](CHANGELOG.md) |

## Neu in 3.41.1

3.41.1 **ersetzt 3.41.0**. Der dortige Galerie-Fix wartete inline im
Zeichenpfad; die Frames wurden dadurch so lang, dass schnelle Remote-Eingaben
verloren gingen (Hardware: „Galerie-Mehrfachauswahl fehlgeschlagen“).

- **Textur-Lebensdauer (Fix A2):** Texturen werden weder inline noch explizit
  beim Schließen/Löschen der Galerie freigegeben. Eine Deferred-Free-Liste wird
  **einmal pro Frame** in `ui_present()` nach `swap_buffers` mit einem Wait
  abgearbeitet; der Cache bleibt größenbegrenzt und wird beim Beenden geleert.
- **Remote-Eingaben ohne Verlust:** Ringpuffer (8) im Shared-State statt
  Einzel-Slot. Der Worker schreibt jede neue `remote_id`, die UI entnimmt bis
  zu 8 pro Frame **unter Lock in ein lokales Array**, gibt das Lock frei und
  wendet erst dann `handle_pad`/`handle_touch` an. `remote_min_at` verwirft
  Eingaben aus einer früheren Sitzung (`remote stale pre-boot`).
- **Robustheit:** Worker-Watchdog (eigener Thread, 12 s, schließt den Socket
  hart, `worker-status-watchdog`), UI-Heartbeat `ui-phase.txt` (~1/s mit
  Frame-Zähler), Request-Phasen `worker-status-send/-recv/-done/-timeout`,
  Icon-Timeout von 12 s auf **4 s**.
- **Testwerkzeuge:** `tools/vita-soak.ps1` und `tools/vita-outage-test.ps1`;
  `/test/reset` im Vita3K-Testserver leert jetzt auch die Remote-Queues.
- **Tests:** Galerie-Stress **10× Öffnen/Schließen bei 24 Aufnahmen** und **5×
  Markieren/Löschen mit Nachlegen** (`deleted=2`); **3× `-AllPages` 58/58**;
  10-Minuten-Soak **107 Runden, 107 Seitenwechsel, 26× Galerie, 26× Palette,
  26/26 Screenshots, 0 Fehler, 0 Geräteverluste**; Ausfall-Test (Server 30 s
  aus) OK, `queue-overflow: 0`, `remote-stale: 0`. Syntax **67/67**, Brücke
  **94/94**, Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent
  **11/11**, Playwright **8/8**.
- **Ehrliche Grenze:** Die Ursache des früheren Freezes ist nicht bis zum
  Fault-PC bewiesen (kein Exception-Handler im SDK). Behoben sind die
  nachweisbaren Auslöser; der Watchdog verhindert künftige Endlos-Blocks.
  `ui-phase.txt`/`phase.txt` bleiben als Diagnose im Build.

Hardware: **58/58 auf dem finalen 3.41.1-VPK** (`98877D09…`): echte Vita,
`install true`, Version 3.41.1 im Boot-Log, `-AllPages`
(`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf demselben VPK:
**53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette, 13/13
Screenshots, 0 Fehler, 0 Geräteverluste**
(`build/soak/soak-20261128-132515.txt`). 3.41.0 bleibt als Historie
(Galerie-Regression, ersetzt durch 3.41.1).

**Verbleibende Grenzen:** sporadischer `screenshot upload code=-2` (Retry
greift, kein Crash), Hardware-Matrix, Code-Signatur/HTTPS-Hosting und die
Grenzen der Plugin-Isolation (`runtime: 'node'` bleibt die Vertrauensgrenze).
Delta-VPK bleibt nicht sinnvoll.

## Funktionsumfang

- **Multi-Vita:** eigene Remote-Warteschlange je Gerät, Gerätegruppen und
  Ziele **Gerät**, **Gruppe** oder **Alle** für Aktionen und Seitenwechsel;
  globale Eingaben wirken als Fallback, der Status wird je Gerät angezeigt.
- **Webhook-Queue:** Warteschlange mit drei Versuchen, Backoff
  (1/5/15 s), Dead-Letter-Liste, HMAC-Signatur plus Zeitstempel und
  SSRF-Schutz. Secrets sind verschlüsselt und werden redigiert; Retry ist
  `manageDevices` vorbehalten.
- **Plugin-Sicherheit:** QuickJS-WASM-Sandbox für nicht vertraute Plugins
  (keine V8-/Node-Objekte, nur JSON-RPC zum Host; 16 MB Heap, 5 s Interrupt).
  `runtime: 'node'` nur signiert+vertraut, sonst sichtbar blockiert.
  Permissions (`network`, `network-private`, `files`, `bridge`) werden zentral im Runner
  geprüft und vom Nutzer einzeln bestätigt (Consent, Teil-Zustimmung möglich). Ed25519-Signatur mit `moduleHash`, Trust-Store und standardmäßig
  nur signierte+vertraute Plugins (`pluginsAllowUnsigned` als Opt-in).
  Katalog-Updates sind atomar mit Rollback.
- **Deck-Merge:** Drei-Wege-Zusammenführung mit `previewHash`, Konfliktliste
  und Seitenauswahl (`onlyPages`); Tasten-Gesundheit und Heatmap zeigen
  Laufzeitfehler im Editor.
- **Windows & OBS:** JumpList, Taskbar-Fortschritt und Klick auf
  Benachrichtigungen; obs-websocket v5 mit Szenen-Mapping je Aktivität;
  geteilte Inhalte landen per PWA-Share im Dashboard.
- **Betrieb:** Audit-Hashkette, Log-Rotation, Crash-Watchdog, SBOM/Lizenzen,
  `npm run verify:repro` und `npm run health:score`.
- **Automation 2.0:** Zeitfenster, Aktivitätsfilter, bis zu vier Aktionen pro
  Regel (Seite, Toast, Webhook, Profil), Snooze, Trockenlauf und Regel-Historie.
- **Audit & API-Doku:** Audit-Export als JSON/CSV, OpenAPI unter
  `/openapi.json`, lesbare Übersicht unter `/docs`; die PWA bietet
  Schnellaktionen und lokale Hinweise.
- **Editor-Hilfen:** Lint-Autofix, echte Canvas-Miniaturen im Deck-Verlauf und
  eine Tasten-Heatmap der Nutzung.
- **Vita-Politur:** Gesten-Schalter (Wischen/Halten), Seiten-Hintergründe,
  Galerie-Sortierung nach Name/Größe/Datum und Diashow, Farbenblind-Palette,
  UI-Schrift 100/115/130 %, RAM-/VRAM-Telemetrie, Toast-Verlauf (`△`),
  Galerie-Favoriten (`START` + Datei) und OLED-Pixelshift alle 30 Minuten.
- **Plugin-Manager:** aktivieren/deaktivieren, neu laden, Logs und
  Berechtigungen je Plugin; deaktivierte Plugins laden keinen Code.
- **Sichere Backups:** AES-256-GCM-Snapshots mit Retention
  (`backupCount`/`backupDays`) und Vorschau; `.vddeck`-Bundles mit SHA-256 und
  optionaler Ed25519-Signatur. Formate, Fallback und Grenzen:
  [docs/BACKUP.md](docs/BACKUP.md).
- **Robuste Updates:** Portable-Update mit Rollback-Kopie und erneuter
  SHA-512-Prüfung.
- **Stream Deck:** Multi-Actions mit bis zu acht Schritten, Seitenwechsel über
  den Dial und Aktivitätsseiten.
- **Sicherheit:** Gast-Redaktion für Webhooks, CSV-Injection-Schutz,
  Allowlist für Custom-Operationen und Portable-Hash-Prüfung. Plugin-`ctx.fetch`
  prüft Zieladressen und pinnt die Verbindung; lokale Ziele brauchen
  `network-private` ([docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md)).
- **Volle Stream-Deck-Parität**: alle Lese-Endpunkte des Destiny 2 Tools (`/summary`, `/status`, `/inventory`, `/weekly`, `/xur`, `/priorities`, `/loadouts`, `/loadout`, `/actions`, `/checklist`, `/materials`, `/postmaster`, `/reset`, `/version`, `/commands`) und alle Aktionen (`view`, `loadout`, `loadout-missing`, `loadout-detail`, `checklist`, `checklist-toggle`, `checklist-add`, `checklist-reset`, `overlay` mit `show/hide/enter/leave`, `click-through`, `inventory`, `postmaster`, `dashboard`, `settings`, `notes`, `mini`, `xur`, `refresh-inventory`, `refresh-wishlist`, `refresh`, `digest`, `collect-postmaster`, `game/launch`).
- **Destiny-2-Tool-Look**: Rot/Schwarz, gleiche Typografie, Karten- und Chip-Optik auf PC-App und Vita.
- **Loadout-Details**: Items, Mods und Artifact-Perks eines Loadouts als eigene Vita-Detailansicht. Loadout-Taste kurz drücken = anwenden, lange drücken oder **□** = Details.
- **Safe Mode & Diagnose**: **L1** beim Start ignoriert den Deck-Cache. **△** öffnet die Diagnose mit Version, Speicher, Ansichten, letzter Aktion sowie Buttons für Cache-Reset und Neuladen.
- **Crash-Log**: `boot.log` wird pro Sitzung rotiert; nach einem Absturz liegt der letzte Stand als `crash-info.txt` bereit.
- **Makros**: Bis zu 8 API-Schritte pro Taste, getrennt durch Semikolon, optional mit `POST `.
- **Komfort im PC-Editor**: Tasten-Suche, Vorlagen-Vorschau, automatische Deck-Sicherung und „Rückgängig“.
- **Offline-Loadouts**: Der zuletzt geladene Loadout-Stand wird gespeichert und kann die Vorlage auch ohne laufendes Tool befüllen.
- **Token-Schutz**: Der Destiny-Token wird unter Windows per DPAPI verschlüsselt gespeichert.
- **Offline-Cache**: Das zuletzt geladene Deck startet auch ohne PC; die Vita verbindet sich automatisch neu.
- **Bis zu 12 Tasten pro Seite, bis zu 8 Seiten** – mit Icon, Farbe, Untertitel, Badge und optionaler Bestätigung.
- **Destiny-2-Tool 1.5.4**: HMAC-Signatur, **Tool-Suche** und neue Ansichten für **Notizen**, **Erinnerungen**, **Queue & API** und **Digest-Vorschau**.
- **Eigene Tasten-Icons**: PNG im Editor hochladen (max. 512 KB); das Bild wird als `item:<id>` gespeichert und auf die Vita übertragen.
- **Galerie-Miniaturen**: 160×90-Vorschauen in der Liste; **△△** leert die Galerie samt Miniaturen.
- **Server-Fingerprint**: `XXXX-XXXX-XXXX` im Dashboard, in der Hilfe und in der Vita-Diagnose; beim Koppeln vergleichen.
- **Marken-Themes**: Crimson, Graphite und Silver; Stream-Deck-Drehregler zeigt Seitenname und Position.
- **Logo & Marke**: Eagle-/FREAKITOUT-Logo als App-, LiveArea-, Installer- und Stream-Deck-Icon; Akzentfarbe Logo-Rot `#e11b22` mit Schwarz, Graphit und Silber.
- **Deck-Raster**: pro Seite **4×2** (8), **4×3** (12) oder **5×2** (10 Tasten); flache Kacheln skalieren Icon und Text automatisch.
- **Tasten verschieben**: im Kontextmenü **Verschieben**, dann Zielkachel antippen; die Reihenfolge wird direkt gespeichert.
- **Dauerbetrieb**: Auto-Suspend und OLED-Abschaltung werden alle 5 Sekunden zurückgesetzt, solange das Deck läuft.
- **Befehlspalette**: **L1+R1** oder die Aktion **Befehlspalette** öffnet eine durchsuchbare Liste aller Seiten, Tasten, Ansichten und Schnellaktionen; die Suche nutzt die Vita-Systemtastatur (IME).
- **Item-Details**: Aktion **Item-Details** oder **Als Detail** im Tool-Browser; die Vita zeigt Perks, Werte, Power, Fundort und Wishlist-Status (`GODROLL`/`FAST`/`WUNSCH`) mit Scrollen.
- **Loadout-Kacheln mit vier Item-Icons**: Loadout-Tasten zeigen ein 2×2-Raster der ersten vier Items; echte Item-Icons werden nachgeladen, Typ-Icons dienen als Fallback.
- **Einmal-Kopplung & Geräte-Rechte**: sechsstelliger Kopplungscode (5 Minuten, nach Nutzung ungültig), QR/manuell; pro Vita steuerbar, ob sie Aktionen, Screenshots, Logs, Deck-Änderungen oder Geräteverwaltung darf.
- **OLED-/Akku-Modus**: dimmt nach 30/60/120 s und weckt bei Eingabe; dynamische Bildrate (60/30/15 fps) spart Akku. Dazu eine **Buchstaben-Tastatur** als IME-Fallback, Palette-Verlauf, fehlende-Item-Punkte und ein robustes Screenshot-Upload-Retry.
- **Screenshot-Galerie auf der Vita**: **SELECT lange drücken** zeigt die letzten Aufnahmen inklusive **Vorschaubild**; **X** lädt erneut hoch, **□** löscht. **Seitenverwaltung** im Overlay: **□** neu, **△** löschen, **SELECT** duplizieren, **START** umbenennen, **L1/R1** verschieben.
- **Deck-Editor**: **Strg+A** wählt alle Tasten, **Entf** leert die Auswahl, Drag & Drop und Pfeiltasten folgen dem Seitenraster. Der **Stream-Deck-Property-Inspector** lädt Seiten und Tasten über die Brücke.
- **Rechte fein steuern**: pro Gerät Aktionen, Schreibaktionen, Screenshots, Logs, Deck-Änderungen, Geräteverwaltung, Ablauf und eine **Tasten-Allowlist**.
- **Delta-Updates**: signierter Update-Feed mit Blockmap; der Installer lädt nur geänderte Blöcke.
- **Live-Badges**: Poststelle, Tresor, Godrolls, Checkliste, Xûr, Aufgaben, Loadouts, Lichtstand, Weekly-Reset, Materialien, API-Befehle und API-Version.
- **Detailansichten mit Scrollen** über Steuerkreuz oder Touch-Pfeile, inklusive Xûr-Angeboten, Prioritäten und Loadout-Liste.
- **Seiten-Navigation** über L/R, Fußzeilen-Pfeile oder Touch.
- **Tipp-Feedback** auf den Tasten und klarer Verbindungsstatus mit „zuletzt aktualisiert“.
- **Screenshot-Funktion** (SELECT + START) als PNG für schnelle Fehlerberichte; die PC-App kann Screenshots anfordern.
- **Deck-Profile**: mehrere Decks (z. B. PvE/PvP) mit Anlegen, Duplizieren und Umbenennen.
- **Multi-Vita**: Jedem gekoppelten Gerät kann ein eigenes Deck-Profil zugewiesen werden.
- **Pairing-Freigabe + Konsolen-ID**: Neue Vitas werden am PC bestätigt; das Token ist an die Konsole gebunden.
- **Ein-Klick-Einrichtung**: VPK per FTP hochladen, `promote`, `settings.txt` und Start – direkt aus der PC-App.
- **Fernsteuerung**: Screenshot-Ansicht mit D-Pad, Face-Buttons, L1/R1, SELECT/START und Touch; Long-Poll liefert sofort.
- **Vita-Panel auf dem Dashboard**: Bild, Version, IP, letzter Kontakt und Aktionen auf einen Blick.
- **Screenshot-Verwaltung**: automatische Rotation (Standard 30), „Bilder leeren“ auf PC und Vita.
- **PC-Zeitzone**: Uhr und Screenshot-Zeitstempel entsprechen exakt der PC-Zeit.
- **Loadout-Details mit Aktion**: Mods/Perks mit Namen und „X Loadout anwenden“ direkt im Detail.
- **Drag&Drop & eigene Vorlagen**: Tasten tauschen, mehrere Tasten markieren, Decks als Vorlage speichern.
- **D2-Resilienz**: Token nur im Header, Request-Coalescing und 429-Backoff.
- **Destiny-2-API 1.5:** Vendor, Woche, Sammlung, Picker, Batch, Workflow, Job-Abbruch, Loadout-/View-Wechsel und freie GET/POST/PATCH/DELETE-Anfragen.
- **Neue Live-Daten:** Aktivitäten, Nightfall, Saison, Crafting, Händler-Wunschrollen und Godroll-Items als Ansichten und Badges.
- **2×1-, 2×2- und Full-Width-Kacheln:** freies Raster mit Editor-Vorschau.
- **Vita-Komfort:** Status-Cache, OLED-Dimmung, Rear-Touch-Gesten und Wake-on-LAN.
- **Activity-aware Decks:** automatische Seite für Raid, Nightfall, Dungeon oder PvP.
- **Heatmap & Smart Page:** Nutzung auswerten und häufigste Aktionen als Seite.
- **Deck-Galerie und Web-Dashboard:** Decks lokal verwalten, Status im Browser ansehen und Aktionen auslösen.
- **PC-Tool-Browser:** Händler-Wunschrollen, Godrolls und Loadouts direkt ansehen und anwenden.
- **Vita-Benachrichtigungen:** Glocke mit Zähler und Overlay für Postfach, Xûr, Reset, Akku und Fehler.
- **Aktivitätsprofile:** Seite, Theme und Loadout-Vorschlag pro Raid, Nightfall, PvP und Dungeon; optional automatisches Loadout.
- **Mehrserver-Profile:** Bis zu drei PC-Server auf der Vita speichern und im Einstellungs-Overlay wechseln.
- **Kontextmenü und Action-Queue:** Langes Drücken öffnet Aktionen; mehrere Aktionen laufen nacheinander.
- **Kopplungscode:** PC erzeugt `vitadeck://pair?host=…&port=…&pin=…` für QR und manuelle Übernahme.
- **Plugin-System:** Lokale JavaScript-Plugins unter `%APPDATA%\Vita Deck\plugins` mit Aktionen im Deck-Editor.
- **Stream-Deck-Plugin:** `VitaDeck.streamDeckPlugin` sendet Tasten an die Vita-Deck-Brücke.
- **PNG-Atlas und eigene Icons:** Deck-Icons und Item-Typ-Icons aus `atlas.png`; eigene PNGs unter `assets/vita/icons`.
- **Optionale TTF:** Eigene Schrift als `assets/vita/font.ttf` einbetten; sonst Systemschrift.
- **Lokale Schnellbearbeitung:** Titel und Untertitel einer Taste direkt auf der Vita ändern; Änderungen liegen in `overrides.txt`.
- **Vita-Sprache:** Deutsch/Englisch direkt in den Vita-Einstellungen umschalten.
- **QR-Kopplung:** PC zeigt einen QR-Code; die Vita scannt ihn mit der Frontkamera und übernimmt Adresse, Port und PIN.
- **Echte Item-Icons:** Tool-Browser lädt Bungie-Manifest-Icons automatisch in den PC-Cache; **Als Icon** setzt sie auf die Deck-Taste.
- **Vita-UX:** Aufgeräumte Einstellungen, Kamera-Vorschau beim QR-Scan, bessere Bildschirmtastatur, Aktions-Overlay, Offline-Banner und Idle-Uhr.
- **Schnellbearbeitung 2.0:** Icon, Farbe, Ausblenden, Zurücksetzen und Rückgängig pro Taste; Benachrichtigungen mit Öffnen/Stummschalten.
- **Anzeige & Eingabe:** 150-%-Schrift, hoher Kontrast, vier Farbpaletten und konfigurierbarer Rear-Touch.
- **Profile & Geräte:** Profil-Export/-Import am PC, automatischer Profil-Fallback, Geräte- und Plugin-Liste auf der Vita.
- **Seitenwahl, Benachrichtigungsgruppen und Ruhezeiten:** Seiten-Overlay, gruppierte Hinweise, Latenz/Watchdog in der Diagnose.
- **Live-Kacheln, Stream-Deck-Feedback und PWA:** Live-Werte auf dem Deck, Tastenfeedback/Dial am Stream Deck, installierbares Handy-Dashboard.
- **LAN-Galerie:** Decks im Browser teilen und als `.vddeck` herunterladen.
- **Akkuschonmodus:** 30 fps und 20-Sekunden-Refresh für längere Sessions.
- **Workflow- und Batch-Builder:** Schritte, Parameter, Bedingungen und Vorlagen ohne JSON-Handarbeit.
- **API-Explorer:** GET/POST/PATCH/DELETE mit JSON-Body direkt in der PC-App.
- **D2-Integrationsassistent:** erkennt Tool offline, API deaktiviert, Token ungültig und Lesemodus.
- **Ein-Klick-D2-Integration:** API aktivieren, Token erzeugen und Config sichern.
- **Stream-Deck-Profilimport:** `.streamDeckProfile`/ZIP mit Seiten und D2-URLs übernehmen.
- **Workflow-Debugger:** Trockenlauf, Schrittantworten und Variablen.
- **Zeitpläne:** bearbeiten, Bedingungen und Lauf-Historie.
- **Livebild bis 4 fps** und **Screenshot-Vergleich**.
- **CI:** Node-Tests und UI-Smoke unter Windows.
- **Offline-Cache und SSE:** letzter guter Stand bleibt sichtbar, Events invalidieren den Cache.
- **Signierte Updates:** Ed25519-Signatur für `latest.yml` und `SHA256SUMS.txt`.
- **Log-Hygiene**: Alte Logs werden redigiert; Vita-Logs landen im Support-Paket.
- **Auto-Update**: Optionaler generischer Feed mit `latest.yml`, Ed25519-Signatur, Download und Installation.
- **Deutsch/Englisch, große Schrift, hoher Kontrast** und Tastatursteuerung im Editor.
- **Doctor:** Selbsttest für Brücke, API, Zeit, VPK, Firewall, Speicher und Backups.
- **Backup-Browser:** Deck- und Konfigurations-Snapshots anzeigen und wiederherstellen.
- **Geräteverwaltung:** Vitas umbenennen, Token zurücksetzen, alle Geräte trennen.
- **Deck-Sharing:** `.vddeck` exportieren/importieren, auch per Drag&Drop.
- **Livebild:** 1–2 Bilder/s vom Vita-Schirm, ohne Archivkopie, mit Remote-Touch.
- **Aktionsmetriken:** Dauer, Erfolg, D2-Latenz, „Wiederholen“ und Schutzschalter.
- **Update-Kanäle:** Stable/Beta, letzte Prüfung und Rollback über ein früheres Setup.
- **Strukturierte Logs:** JSONL, Filter, Suche und Export.
- **Vita-Update:** Update-Banner startet die Ein-Klick-Installation direkt.
- **Tray & Benachrichtigungen:** Hintergrundbetrieb, Starts minimiert und Windows-Toasts.
- **Zeitpläne:** Digest, Refresh, Inventar, Wunschliste oder Poststelle automatisch.
- **Sicherer Export:** AES-256-GCM/scrypt, optional ohne Secrets; Pairing-Audit und IP-Allowlist.
- **Telemetrie:** Akku, RAM, Uptime und WLAN der Vita im Dashboard/Doctor.
- **Command-Palette (Strg+K)**, Backup-Diff, Loadout-Browser und Screenshot-Galerie.
- **HTTPS/Reverse-Proxy:** dokumentierte Allowlist- und mTLS-Variante.
- **Vollständiger Verlauf**: Undo/Redo (Strg+Z/Y) und Tastenzwischenablage (Strg+C/V).
- **Fehlende Loadout-Teile**: Items ohne Besitz werden markiert; Seltenheiten farbig dargestellt.
- **Nur-Lesen-Modus**: Das Tool blockiert Schreibaktionen; die Vita zeigt den Modus und verhindert den Bestätigungsdialog.
- **Asynchrone Aktionen**: Fortschritt („Schritt x/y“) und Abbrechen für Makros.
- **Wachhalten & Resume**: Idle-Timer-Reset, automatische Wiederverbindung mit Backoff.
- **Tasten-Diagnose**: Roh- und gedrückte Bits in der Diagnose; L1/R1 als Seitenwechsel-Fallback.
- **Themes**: Destiny, Solar, Void, Arc, Stasis und Strand als Akzentpaletten.
- **Firewall & Tool-Start**: Firewall-Regel prüfen/anlegen, Destiny-2-Tool aus der App starten.
- **Portable & Support**: echte portable Datenhaltung, Support-Paket mit redigierten Logs.
- **Sicherheitsdialog** vor schreibenden Aktionen wie "Poststelle leeren".
- **PC-Deck-Editor** mit 1:1-Vorschau, Live-Test, Vorlagen und automatischem Speichern.
- **Auto-Discovery**: Die Vita findet den PC per UDP-Broadcast; alternativ IP und PIN manuell eintragen.
- **Sicherheit**: HMAC-Gerätekopplung, signierte Anfragen mit Replay-Schutz, Pflicht-Header, Origin-Schutz, Rate-Limits. Der Destiny-Token bleibt auf dem PC.
- **Live-Sync**: Änderungen am Deck werden beim nächsten Statusabruf automatisch auf die Vita übertragen (Config-Hash).
- **Kein LAN-Modus im Destiny 2 Tool nötig** – die Brücke greift lokal auf `127.0.0.1` zu.

## Schnellstart

1. **Destiny 2 Tool vorbereiten**
   - Tool starten und bei Bungie anmelden.
   - Einstellungen → Sicherheit → **Stream-Deck-API aktivieren**.
   - Port `7331` und den angezeigten **Token** notieren.
   - Optional: Lesemodus deaktivieren, sonst werden schreibende Aktionen blockiert.

2. **PC-App installieren und starten**
   - `release/Vita Deck Setup 3.41.1.exe` installieren oder `release/Vita Deck 3.41.1.exe` portabel starten.
   - Unter **Verbindung** die API-Adresse `http://127.0.0.1:7331` und den Token eintragen.
   - **Verbindung testen** – der Spielername sollte erscheinen.
   - Die Brücke startet automatisch. Notiere **Serveradresse** (z. B. `http://192.168.1.10:7374`) und **PIN**.

3. **Vita-App installieren**
   - **Ein-Klick:** Unter **Verbindung → Vita einrichten** die Vita-IP eintragen (oder „Vita suchen“) und **Vita automatisch einrichten** wählen. Voraussetzung: VitaShell-FTP (1337) und Vitacompanion (1338) laufen.
   - **Manuell:** `dist/VitaDeck.vpk` per USB oder FTP nach `ux0:/VitaDeck.vpk` kopieren und in **VitaShell** mit **X** installieren.
   - „Vita Deck“ im LiveArea starten.

4. **Verbinden**
   - Beim ersten Start **Server suchen** wählen oder die IP des PCs eintragen.
   - Port (`7374`) und die **PIN** aus der PC-App eintragen.
   - **Speichern & verbinden** – nach wenigen Sekunden erscheinen Live-Daten und Tasten.

5. **Deck anpassen**
   - In der PC-App unter **Tastenfeld** Tasten auswählen, Aktionen zuweisen und testen.
   - Die Vita übernimmt Änderungen automatisch innerhalb des eingestellten Aktualisierungsintervalls (Standard: 12 s) oder sofort mit **SELECT**.

> **Wichtig:** Die Vita-App benötigt eine Homebrew-fähige Vita (z. B. HENkaku/h-encore²). Eine VPK lässt sich nicht auf einer unveränderten Vita installieren.

### Vita-Ansichten (Layout-Vorschau)

![Vita-Einstellungen](screenshots/vita-settings.png)

![PIN-Eingabe auf der Vita](screenshots/vita-keypad.png)

### Echte Hardware (Firmware 3.60)

![Vita Deck auf echter Hardware](screenshots/vita-hardware.png)

![Loadout-Detail auf der Vita](screenshots/vita-loadout-detail.png)

![Diagnose auf der Vita](screenshots/vita-diagnostics.png)

## Installation im Detail

### PC-Voraussetzungen

- Windows 10 oder 11 (64 Bit)
- Destiny 2 Tool von FreakItOut, gestartet und angemeldet
- PC und Vita im **selben WLAN/LAN**
- Freigabe der Windows-Firewall für **TCP 7374** und **UDP 7375** (private Netzwerke)

### PC-App

- **Installer:** `release/Vita Deck Setup 3.41.1.exe`
- **Portable:** `release/Vita Deck 3.41.1.exe` (keine Installation nötig)

Die App ist nicht signiert. Windows SmartScreen kann beim ersten Start nachfragen – „Weitere Informationen“ → „Trotzdem ausführen“.

Einstellungen und Deck liegen unter:

```
%APPDATA%\Vita Deck\config.json
%APPDATA%\Vita Deck\logs\vita-deck.log
```

### Vita-App

- Vita mit Homebrew-Umgebung (HENkaku, h-encore² oder vergleichbar)
- `dist/VitaDeck.vpk` (1.152.104 Bytes, SHA-256 `98877D096F308E1A1FBCA749032A20B195128796E1D293D59A49D67B8672FDB5`)
- VitaShell zum Installieren

Nach der Installation erscheint **Vita Deck** im LiveArea. Die App speichert ihre Serverdaten unter `ux0:data/vitadeck/settings.txt`. Diese Datei kann zur Not auch per VitaShell bearbeitet werden:

```
ip=192.168.1.10
port=7374
pin=424242
```

## Bedienung auf der Vita

| Eingabe | Funktion |
|---|---|
| **Touch** | Taste direkt antippen |
| **✕** | Ausgewählte Taste auslösen |
| **○** | Detailansicht / Dialog schließen |
| **Steuerkreuz** | Auswahl bewegen |
| **L / R** | Seite wechseln |
| **SELECT** | Daten sofort aktualisieren |
| **START** | Einstellungen öffnen/schließen |
| **SELECT + START** | PNG-Screenshot nach `ux0:data/vitadeck/screenshot.png` (plus Archiv unter `shots/`) |

In den Einstellungen lassen sich Server-IP, Port und PIN per Touch-Tastenfeld eingeben. **Server suchen** startet die UDP-Suche; gefundene Server werden mit Name und IP angezeigt und können direkt übernommen werden.

## Aktionen im Überblick

| Aktion | Ziel im Destiny 2 Tool | Hinweis |
|---|---|---|
| Anzeige | `/summary`, `/status`, `/inventory`, `/weekly`, `/xur`, `/priorities`, `/loadouts`, `/actions`, `/checklist`, `/materials`, `/postmaster`, `/reset`, `/version`, `/commands` | Öffnet eine Detailansicht auf der Vita |
| Loadout-Details | `/loadout?id=…` | Items, Mods und Artifact-Perks eines Loadouts |
| Ansicht öffnen | `/action/view?view=…` | Übersicht, Builds, Woche, Sammlung, Händler |
| Loadout anwenden | `/action/loadout?id=…\|name=…` | Loadout-Liste wird in der PC-App geladen |
| Loadout ergänzen | `/action/loadout/missing?id=…\|name=…` | Legt nur fehlende Teile an |
| Checkliste | `/action/checklist`, `/action/checklist/toggle`, `/action/checklist/add`, `/action/checklist/reset` | Punkt per Text/ID abhaken, hinzufügen, Woche zurücksetzen |
| Overlay | `/action/overlay`, `/action/overlay/show\|hide\|enter\|leave` | Ein-/ausblenden oder Overlay-Modus wechseln |
| Fenster öffnen | `/action/inventory`, `/action/postmaster`, `/action/dashboard`, `/action/notes`, `/action/xur`, `/action/settings?tab=…` | Öffnet die passende Tool-Seite |
| System | `/action/mini`, `/action/click-through` | Minimodus bzw. Maus-Durchlassen |
| Daten neu laden | `/action/refresh-inventory`, `/action/refresh-wishlist`, `/action/refresh` | Inventar, Wunschliste oder Caches aktualisieren |
| Weekly-Digest | `POST /action/digest` | Optional mit Bestätigung |
| Poststelle leeren | `POST /action/collect-postmaster` | Optional mit Bestätigung; Lesemodus blockt |
| Spiel starten | `/action/game/launch` | Optional mit Bestätigung; Lesemodus blockt |
| Makro | bis zu 8 GET/POST-Pfade | Mehrere Aktionen nacheinander, z. B. `/action/refresh-inventory; /action/inventory` |
| Eigene Anfrage | freier Pfad, GET oder POST | Für Erweiterungen innerhalb der Tool-API |
| Seite / Leer | — | Lokale Navigation bzw. Platzhalter |

## Sicherheit

- Beim ersten Verbinden koppelt sich die Vita per **HMAC-Challenge**; die PIN wird dabei nicht übertragen.
- Danach signiert die Vita jede Anfrage mit einem geräteindividuellen Token (HMAC-SHA256, Nonce, Zeitfenster). Replays werden abgelehnt.
- Neue Clients müssen den Header `X-Vita-Deck: 1` senden; Anfragen mit `Origin` (Browser/DNS-Rebinding) werden abgelehnt.
- **Webhooks:** Der Zielname wird pro Hop genau einmal aufgelöst, alle Records werden geprüft und die Verbindung wird an die geprüfte Adresse gepinnt (`electron/net-policy.js`). Redirects werden erneut aufgelöst und erneut gepinnt. `Host`-Header, TLS-SNI und Zertifikatsprüfung bleiben hostnamebasiert. Ein Angreifer, der DNS auf eine echte öffentliche IP zeigt, betreibt kein SSRF; OS-Resolver-Cache/Hosts-Datei beeinflussen die eine Auflösung, die Verbindung bleibt aber daran gebunden; es gibt kein Zertifikats-Pinning; ein lokaler, transparenter Proxy liegt außerhalb der Bridge.
- Nach **8 falschen Anmeldeversuchen pro Minute** wird die IP temporär gesperrt.
- Leseanfragen sind auf **240/Minute**, Aktionen auf **30/Minute** begrenzt.
- Die Brücke bindet standardmäßig an alle Interfaces; unter **Verbindung → Netzwerk-Interface** lässt sich die LAN-IP wählen.
- Der Destiny-Token wird nur von der PC-Brücke verwendet und **nie an die Vita** gesendet.
- Support-Pakete enthalten eine redigierte Konfiguration und redigierte Logs.
- Die Brücke lauscht absichtlich im LAN, damit die Vita den PC erreichen kann. Der Port sollte nicht ins Internet weitergeleitet werden.

## Entwicklung

### Voraussetzungen

- Node.js 20+ (nur zum Selbstbauen)
- Python 3 mit Pillow (nur zum Neubauen der Vita-Grafiken: `python -m pip install pillow`)
- VitaSDK mit `libvita2d` (nur für den VPK-Build)

### PC-App starten

```powershell
npm install
npm start
```

### Demo ohne Destiny 2 Tool

```powershell
npm run mock
```

Der Mock läuft auf `http://127.0.0.1:7331` mit dem Token `0123456789abcdef0123456789abcdef`. In der PC-App eintragen und testen. `tools/seed-demo-config.js` legt eine passende Demo-Konfiguration ab (nur für Entwicklung).

### Test mit Vita3K

```powershell
npm run test:vita3k
```

Startet einen Mock des Destiny 2 Tools und die Brücke auf Port `7376` mit PIN `424242` und einem Loadout-Deck. In Vita3K als Vita-IP die **LAN-IP des PCs** eintragen (nicht `127.0.0.1`), Port `7376`, PIN `424242`. Die VPK wird in Vita3K über **File → Install Archive (.vpk)** oder als Kommandozeilenargument installiert. Für Schrift wird das Vita3K-Firmware-Font-Paket benötigt.

### VPK bauen

```powershell
npm run assets
npm run build:vita
```

Das Skript sucht `VITASDK` bzw. `%LOCALAPPDATA%\Temp\opencode\vitasdk-current` und `C:\vitasdk`. Ergebnis: `dist/VitaDeck.vpk` und eine Kopie unter `assets/vita/VitaDeck.vpk` für die PC-App. Alle ZIP-Zeitstempel werden auf einen festen Wert normalisiert, damit derselbe Quellstand denselben VPK-Hash erzeugt.

### PC-App paketieren

```powershell
npm run dist
```

`dist` erzeugt zuerst Assets und die VPK aus den aktuellen Quellen, danach Portable/NSIS, Prüfsummen und `release/latest.yml`. Abschließend prüft `tools/check-release.js` Version, Hashes und die gebündelte VPK. Signatur und Update-Feed sind in [docs/SIGNING-UPDATES.md](docs/SIGNING-UPDATES.md) beschrieben.

Ergebnisse liegen unter `release/`.

### Tests

```powershell
npm run test          # Brücke, Parser, Signatur, Migration, Stream-Deck-Import, Contract und Fuzz
npm run test:bridge   # Brücke + Mock, 94 Tests
npm run test:deck-backup # Deck-Backup, 24 Prüfungen
npm run test:plugin-sandbox # QuickJS-Sandbox, 10 Tests
npm run test:redact   # PIN-/Token-Redaction, 9 Muster
npm run test:deck     # .vddeck Export/Import
npm run test:secure   # AES-GCM-Config-Export, mind. 8 Zeichen
npm run test:signature # Ed25519-Update-Signatur
npm run test:migration # Config-Migration v3/v4
npm run test:streamdeck # .streamDeckProfile-Import
npm run test:d2-integration # API-Aktivierung + Token + Backup
npm run test:contract  # Destiny-2-Pfade gegen die Tool-Quelldatei
npm run test:parser   # C-Parser, 61 Prüfungen
npm run test:e2e      # Playwright: UI, Pairing, Backup-E2E, visuell, axe (8 Tests)
npm run test:i18n     # EN-Übersetzungen (332 Texte, 564 Übersetzungen)
npm run test:perf     # Statusgröße, Latenz, Start, Speicher
npm run test:protocol # Legacy-Status und Footer
npm run test:coverage # c8-Coverage der Brücke
npm run test:fuzz     # 600 Zufallskonfigurationen
npm run test:soak     # Dauerlauf-Harness gegen die laufende Brücke
npm run verify:vpk    # 8-Bit-Palette, TITLE_ID, LiveArea-Größen
npm run smoke:ui      # PC-Oberfläche + Sprach-/Kontrasttest
npm run test:hardware -- -AllPages
npm run test:hardware:all
```

Der Parser-Test nutzt denselben C-Code wie die Vita-App und prüft unter anderem Umlaute, Badges, Detailansichten und Config-Hashes.

## Projektstruktur

```
electron/          PC-App: Main-Prozess, Brücke, Konfiguration, Preload,
                   IP-Utils, Netzwerkregeln (net-policy.js) und
                   Ed25519-Update-Signatur
renderer/          PC-Oberfläche (HTML/CSS/JS)
vita/src/          Native Vita-App (C)
vita/assets/       Optionale Schrift/Lizenz (nicht mehr im VPK; System-PVF wird genutzt)
vita/sce_sys/      LiveArea, Icon, Background
tools/             Build-, Test-, Contract-, Signature- und Asset-Skripte
docs/protocol.md   Dokumentation der Brücken-API
docs/DESTINY2-API.md  Unterstützte Tool-Endpunkte
docs/SIGNING-UPDATES.md  Code-Signatur und signierter Update-Feed
docs/ROADMAP.md    Offene Punkte, nächste Stufe und externe Blocker
docs/AUDIT.md      Audit-Kette, Checkpoint-Format v2 und seine Grenzen
docs/BACKUP.md     Deck-Sicherungen, `.vddeck`, Format, Retention und Grenzen
dist/              Fertige VPK
release/           Fertige PC-Installer/Portable
screenshots/       UI-Screenshots
```

## Technischer Aufbau

```
PlayStation Vita                 PC (Windows)                      Destiny 2 Tool
┌──────────────────┐   HTTP     ┌──────────────────────┐   HTTP     ┌─────────────────┐
│ Vita Deck (C)    │ ─────────► │ Vita Deck Brücke     │ ─────────► │ Lokale API      │
│ vita2d · SceNet  │  PIN       │ Node http + UDP      │  Token     │ 127.0.0.1:7331  │
│ Touch + Tasten   │ ◄───────── │ Badges, Views, Proxy │ ◄───────── │ /summary …      │
└──────────────────┘  JSON      └──────────────────────┘  JSON      └─────────────────┘
                                       ▲
                                       │ IPC
                                 ┌─────┴──────────┐
                                 │ PC-App (Electron)│
                                 │ Deck-Editor      │
                                 └──────────────────┘
```

## Bekannte Grenzen

- Die Vita-App ist eine Homebrew-App und benötigt eine entsperrte Vita.
- Die PC-App ist nicht signiert; SmartScreen kann warnen.
- Plugins laufen in QuickJS; nur signierte und vertraute Plugins dürfen mit
  `runtime: 'node'` die Sandbox verlassen. Diese Node-Runtime ist eine
  Vertrauens-, keine Vertraulichkeitsgrenze.
- Die Verbindung ist für das lokale Netzwerk ausgelegt (HTTP, keine TLS-Verschlüsselung).
- Detailansichten zeigen 9 Zeilen gleichzeitig und lassen sich per Steuerkreuz oder Touch-Pfeilen scrollen.
- Die Vita-App hat keine Bildschirmtastatur für freie Texte; IP, Port und PIN werden über ein Zifferntastenfeld eingegeben.

## Lizenz und Hinweis

MIT-Lizenz, siehe [LICENSE](LICENSE).  
Destiny 2 und zugehörige Inhalte sind Marken von Bungie, Inc. Dieses Projekt steht in keiner Verbindung zu Bungie. Es werden keine Spielinhalte oder Bungie-Assets mitgeliefert. Drittanbieter-Lizenzen stehen in [THIRD-PARTY.md](THIRD-PARTY.md).

Viel Spaß beim Streamen – und möge der Loot-RNG gnädig sein.
