# Verifikation – Vita Deck 3.41.1

Stand: 28. November 2026

> **Hardware-Stand 3.41.1:** **58/58 auf dem finalen 3.41.1-VPK**
> (`98877D09…`): echte PS Vita, `install true`, Version 3.41.1 im Boot-Log,
> `-AllPages` (`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf
> demselben VPK: **53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette,
> 13/13 Screenshots, 0 Fehler, 0 Geräteverluste**
> (`build/soak/soak-20261128-132515.txt`). 3.41.0 bleibt als Historie
> dokumentiert (Galerie-Regression, ersetzt durch 3.41.1).
>
> **Software-Stand 3.41.1:** Fix A2 gibt Texturen über eine Deferred-Free-Liste
> einmal pro Frame in `ui_present()` nach `swap_buffers` frei (kein Wait im
> Zeichenpfad, kein explizites Freigeben beim Galerie-Schließen/Löschen). Ein
> Remote-Ringpuffer (8) ersetzt den Einzel-Slot; die UI entnimmt bis zu 8
> Eingaben pro Frame unter Lock und wendet sie erst nach dem Freigeben an.
> Worker-Watchdog (12 s, eigener Thread) und `ui-phase.txt` (~1/s) sichern
> gegen Endlos-Blocks ab. Galerie-Stress **10× Öffnen/Schließen bei 24
> Aufnahmen** und **5× Markieren/Löschen mit Nachlegen** (`deleted=2`) ohne
> Hänger; 10-Minuten-Soak **107 Runden, 107 Seitenwechsel, 26× Galerie, 26×
> Palette, 26/26 Screenshots, 0 Fehler, 0 Geräteverluste**. Ausfall-Test
> (Server 30 s aus): App lief weiter, Seitenwechsel nach Rückkehr OK,
> `queue-overflow: 0`, `remote-stale: 0`.
>
> **Grenze:** Die Ursache des früheren Freezes ist nicht bis zum Fault-PC
> bewiesen (kein Exception-Handler im SDK). Behoben sind die nachweisbaren
> Auslöser (Inline-Wait, Einzel-Slot-Race, fehlende Netz-Timeouts); der
> Watchdog verhindert künftige Endlos-Blocks. `ui-phase.txt`/`phase.txt`
> bleiben als Diagnose im Build.
>
> **Historie:** 3.40.0 wurde auf einer echten PS Vita installiert
> (`install true`) und mit `-AllPages` vollständig geprüft (**58/58**,
> `build/hardware/v400-retry2.txt`, Exit 0; Version 3.40.0 im Boot-Log).
> 3.39.0 wurde auf einer echten PS Vita installiert
> (`install true`) und mit `-AllPages` vollständig geprüft (**58/58**,
> `build/hardware/v390.txt`, Exit 0, inklusive
> Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload). 3.38.0 wurde auf
> einer echten PS Vita installiert
> (`install true`) und mit `-AllPages` vollständig geprüft (**58/58**,
> `build/hardware/v380.txt`, Exit 0, inklusive
> Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload).
> 3.37.0 wurde auf einer echten PS Vita installiert
> (`install true`) und mit `-AllPages` vollständig geprüft (**58/58**,
> `build/hardware/v370.txt`, Exit 0).
> 3.36.0 wurde auf einer echten PS Vita mit `-AllPages`
> vollständig geprüft (**58/58**, `build/hardware/v360.txt`, Exit 0,
> inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload).
> 3.35.0 wurde ebenfalls vollständig geprüft (**58/58**,
> `build/hardware/v350.txt`, Exit 0). 3.34.0 wurde auf einer echten PS Vita mit
> `-AllPages` vollständig geprüft (**58/58**, inklusive
> Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload). 3.33.1 wurde
> ebenfalls vollständig geprüft (**58/58**, inklusive Galerie und
> Screenshot-Upload). 3.33.0 wurde nicht vollständig geprüft, weil das
> Testgerät mehrfach offline ging (FTP 1337/Vitacompanion 1338 Timeouts); der
> Teillauf bestätigte damals Item-Details, Item-Golden, Seite 8 und
> Loadout-Golden. Die letzten 58/58-Prüfungen vor 3.33.1 stammten von **3.31.0**.

## Automatisiert geprüft

| Prüfung | Ergebnis |
|---|---|
| JavaScript-Syntax (`node --check`, alle Quellen) | **67/67 Quellen OK** |
| Deck-Backup (`npm run test:deck-backup`) | **24/24**: AES-256-GCM-Roundtrip, kein Klartext-Leak in der Datei, falscher/fehlender Schlüssel, gekipptes Byte im Ciphertext (GCM-Auth-Tag), Klartext-Fallback bei `ui.backupEncrypt:false`, Ablehnung von Passwort-Snapshots (`vitadeck-config-secure`), kaputtes/leeres/fremdes JSON, Pfad-Traversal bei Backup-Namen und Retention (`backupCount`/`backupDays`) |
| Audit-Checkpoint (`npm run test:audit-checkpoint`) | **12/12**: 500er-Grenze mit kumuliertem `dropped`, Neustart-Persistenz, gelöschter/fälschungssicher neu berechneter Anfang (`checkpoint`), Manipulation in der Mitte (`chain`), fehlende/unlesbare Datei, v1-Migration (mit und ohne `GENESIS`), HMAC (gekipptes MAC = `checkpoint-mac`, ohne Schlüssel `hash`), `dropped > 0` mit `GENESIS`-Anfang, Export ohne Nutzdaten |
| Brücke + Mock (`npm run test:bridge`) | **94/94 Tests** (HMAC, Konsolen-ID, Einmal-Kopplungscode, Geräte-Rechte, Pairing-Freigabe, Long-Poll, Remote-Queue je Gerät, Gerätegruppen, Multi-Vita-Ziele, Cooldown, Zeilenaktion, 429, Geräte-Merge, Allowlist, **Remote-Roh-Masken mit Button-Allowlist** (Fremdziel, Touch, Ziel-Allowlist, PIN-Regression), Schema v4, D2-Aktionen, Automation 2.0, Plugin-Signatur/`moduleHash`/Katalog, Webhook-SSRF mit DNS-Pinning/Queue/Retry/Dead-Letter, OBS-WebSocket v5, AES-Backups, `.vddeck`-Signatur, CSV-Härtung, Portable-Hash, Audit-Export, OpenAPI, Vita-Screenshot-Upload 200/413) |
| Webhook-Netzwerkregeln (`npm run test:net-policy`) | **10 Gruppen**: Adressmatrix, genau ein Lookup, beide Node-`lookup`-Formen inkl. `{all:true}`, IP-Pinning, `Host`-Header, 64-KiB-Kappung, Timeout, AllowPrivate-Zustellung an lokalen Server, Rebinding-Simulation, Redirects |
| Redaction (`npm run test:redact`) | **9 Muster + Konfiguration OK** |
| Deck-Datei (`npm run test:deck`) | Export/Import/Favoriten OK |
| Secure Config (`npm run test:secure`) | **AES-256-GCM/scrypt, mind. 8 Zeichen, Redaction OK** |
| Update-Signatur (`npm run test:signature`) | **Ed25519, Tamper-Schutz, `latest.yml.sig` OK** |
| Config-Migration (`npm run test:migration`) | **v3/v4, Bedingungen, Historie, IPv6-Allowlist OK** |
| Stream-Deck-Import (`npm run test:streamdeck`) | **Seiten, Navigation und D2-URLs OK** |
| Plugin-Sandbox (`npm run test:plugin-sandbox`) | **10/10**: QuickJS-Isolate, JSON-RPC-Brücke, Permissions, Heap-/Stack-/Timeout-Grenzen, Watchdog, API v2 |
| Plugin-Netzwerk (`npm run test:plugin-net-policy`) | **16/16**: `network` nur öffentlich, Loopback/private/lokale Namen mit `network-private`, Link-Local/Multicast/reserviert immer gesperrt, ein Lookup und IP-Pinning, verworfener `Host`-Header, URLs mit Zugangsdaten, keine automatischen Redirects, 1-MB-Fehler statt Kürzung |
| Plugin-Consent (`npm run test:plugin-consent`) | **11/11**: Erstzustimmung, Teil-Zustimmung, Ablehnung, neues Recht, `moduleHash`-Wechsel (nur unsigniert), signiert+vertraut ohne erneute Frage, Stale fail-closed und `consentPreviousPermissions`, Record-Validierung/-Bereinigung, Uninstall, `setConsent`-IPC |
| Stream-Deck-Plugin (`npm run test:streamdeck-plugin`) | **OK** |
| D2-Integration (`npm run test:d2-integration`) | **API-Aktivierung, Token, Backup und Config-Patch OK** |
| D2-Contract (`npm run test:contract`) | **78 Pfade in der Tool-Befehlsliste vorhanden** |
| D2 1.5.4 | HMAC-Signatur (Mock-Test), Tool-Suche, Notizen, Erinnerungen, Queue, Digest-Vorschau |
| D2-Explorer | `/search`, `/notes`, `/reminders`, `/queue`, `/digest/preview`, `/characters`, `/metrics`, `/audit`, `/logs`, `/tokens`, `/changelog` freigegeben |
| C-Parser (`npm run test:parser`) | **61/61 Prüfungen**, inkl. 2×1/2×2, Akkuschonmodus, Händler, Godrolls und Live-Views |
| Fuzz (`npm run test:fuzz`) | **600 Konfigurationen ohne Fehler** |
| Vita-Kompilierung (`-Wall -Wextra`) | erfolgreich; Warnungen in bestehendem Code (ungenutzte Funktion, Format-Truncation, quirc) |
| Vita-PNGs | 8-Bit-Palette, color type 3, keine Alpha-Daten |
| VPK-Struktur | `eboot.bin` (SELF, 857.358 Bytes), `param.sfo` (TITLE_ID `VDEC00001`), LiveArea, `atlas.png`, `logo.png` |
| PC-UI-Smoke (`npm run smoke:ui`) | **SMOKE_UI_OK** (3.35.0): fünf Ansichten, Undo, DE/EN, Schrift 115 %, Kontrast, Verlauf, 14 Doctor-Prüfungen, Zeitplan, Pairing-Audit, Command-Palette, **54 Aktionsoptionen, Workflow-Schritt, 2×1/2×2-Felder, API-Explorer, Signatur-Schalter, Akkuschonmodus, Einrichtungskarte, Icon-Upload, Queue-Chip, 11 Theme-Presets, About 3.35.0** |
| I18N (`npm run test:i18n`) | **334 Texte, 599 Übersetzungen, 0 offen** (Toasts, Dialoge, Regeln) |
| Playwright-E2E (`npm run test:e2e`) | **8/8**: Electron startet isoliert (`--e2e`), Deck-Ansicht, Vorlagen-Galerie (3 Kacheln), Icon-Bibliothek, Rückkehr zum Dashboard; **Deck-Backup** (`tests/e2e/deck-backup.spec.js`, 3 Tests): verschlüsselt anlegen → Datei ohne `"pages"` prüfen → lesen → Deck ändern → wiederherstellen → Config zurückschreiben, Manipulation/Müll/Traversal ohne Absturz, Klartext-Modus und Retention; Pairing mit Challenge, Freigabe, Geräte-Token, Konsolenbindung und Rechte-Umschaltung; **Consent** (`tests/e2e/consent.spec.js`): Dialog, Checkboxen, Erlauben/Ablehnen, gesperrtes Plugin; visuelle Screenshots (Dashboard, Deck, Verbindung); axe-core (0 serious/critical) |
| Einmal-Code & Rechte (CDP) | Code im UI/QR sichtbar, **Neuer Code** rotiert ihn, **5 Rechte-Schalter** pro Gerät, `actions`-Recht wird gespeichert und wiederhergestellt |
| Echte Vita 3.41.1 | **58/58 Prüfungen bestanden** – finales VPK `98877D09…`, echte PS Vita, `install true`, Version 3.41.1 im Boot-Log, `-AllPages` (`build/hardware/v411-final.txt`, Exit 0); 5-Minuten-Soak auf demselben VPK: 53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette, 13/13 Screenshots, 0 Fehler, 0 Geräteverluste (`build/soak/soak-20261128-132515.txt`); Galerie-Stress 10× Öffnen/Schließen + 5× Markieren/Löschen, Ausfall-Test OK |
| Echte Vita 3.41.0 (Historie) | Kandidat 3× `-AllPages` 58/58, aber **Regression**: der Inline-Wait im Zeichenpfad verlor schnelle Remote-Eingaben („Galerie-Mehrfachauswahl fehlgeschlagen“); ersetzt durch 3.41.1 – keine 58/58-Behauptung für 3.41.0 |
| Echte Vita 3.40.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` (`build/hardware/v400-retry2.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; VPK `52121C03…` zuvor mit `install true` installiert, Version 3.40.0 im Boot-Log bestätigt; Vita-Quellen unverändert |
| Echte Vita 3.39.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` (`build/hardware/v390.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; VPK `C7C121BD…` mit `install true` installiert; Vita-Quellen unverändert |
| Echte Vita 3.38.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` (`build/hardware/v380.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; VPK `BA5B9100…` mit `install true` installiert; Vita-Quellen unverändert |
| Echte Vita 3.37.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` (`build/hardware/v370.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; VPK `E8574BD2…` mit `install true` installiert; PIN-Remote-Pfade bestätigt |
| Echte Vita 3.36.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` (`build/hardware/v360.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; VPK `1972164986…` mit `install true` installiert |
| Echte Vita 3.35.0 (Historie) | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload (`build/hardware/v350.txt`, Exit 0); VPK `5E6C8921…` mit `install true` installiert |
| Echte Vita 3.34.0 | **58/58 Prüfungen bestanden** – echte PS Vita, `-AllPages` inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload (`build/hardware/v340.txt`, Exit 0) |
| Echte Vita 3.33.1 | **58/58 Prüfungen bestanden** – Start, Kopplung, Verbindung, 8 Seiten, Live-Daten, Aktionen, Galerie (Sortierung, Diashow, Mehrfachauswahl, Löschen), Screenshot-Upload, Diagnose, Telemetrie |
| Echte Vita 3.33.0 (Historie) | **nicht vollständig geprüft** – Gerät mehrfach offline (FTP 1337/Vitacompanion 1338 Timeouts); Teillauf: Item-Details, Item-Golden, Seite 8 und Loadout-Golden OK; kein 58/58 |
| Echte Vita 3.31.0 (Historie) | **3.60 / Ensō 11**, 8-Seiten-Testdeck, HMAC + Konsolen-ID, PNG, Remote, Livebild, Telemetrie; **58/58** Prüfungen |
| Marke | Logo aus `assets/logo-source.jpg` als App-/LiveArea-/Installer-/Stream-Deck-Icon; Akzent `#e11b22`; Vita-Goldens neu erzeugt |
| Hardware-Smoke (`-AllPages`) | **57/57 Prüfungen** auf 3.20.0: 8 Seiten inkl. **4×3 (12 Felder)**, **5×2 (10 Felder)**, 2×2-Seite, **Item-Details**, **Loadout-Kacheln mit vier Icons**, **Befehlspalette**, **Buchstaben-Tastatur**, **Screenshot-Galerie mit Vorschau**, **Seiten-Overlay und Verschieben**, **Checklisten-Ansicht mit Zeilenumschaltung**, **Notizen-Ansicht**, bestätigter Neustart/Seitenwechsel, Zeitzone, Log-Upload, Remote, Screenshot-Aufräumen, Livebild, Telemetrie |
| Vita3K-Smoke (`npm run test:vita3k:smoke`) | **10/10**: Start, Palette, Buchstaben-Tastatur (auf/zu), Palette zu, **Screenshot-Galerie (auf/zu)**, **Seiten-Overlay und Verschieben**; Report `build/hardware/vita3k-smoke.json` |
| Seitenverwaltung | `POST /api/deck/page` mit `add`, `duplicate`, `delete`, `rename`, `move`; Rechteprüfung `deckEdit`, max. 8 Seiten, letzte Seite geschützt |
| Tasten-Allowlist | Pro Gerät freigegebene IDs; andere Tasten HTTP 403, leere Liste = alle |
| Tasten-Cooldown | 0–60 s je Taste; zweiter Aufruf HTTP 429 mit `waitMs`, Test in der Brücke |
| Remote-Warteschlange | Bis zu 8 Eingaben, Auslieferung in Reihenfolge, Long-Poll weckt sofort; Brückentest |
| Zeilenaktionen | Detail-Cursor + `POST /api/action/row` (Checkliste/Erinnerungen); Vita-Log `row action … code=200`, Hardware-Test |
| Geräte-Audit | Letzte 30 Aktionen je Gerät in der Config, Anzeige der letzten drei im Geräte-Bereich |
| Icon-Bibliothek | `icon:list`/`icon:delete`, Vorschau und Löschen mit Bestätigung; E2E prüft die Karte |
| Vorlagen-Galerie | Standard/Parität/Leer mit Miniatur-Raster; E2E prüft drei Kacheln |
| Update-Feed | `releaseNotes` aus dem CHANGELOG, Fortschritt mit Prozent/MB/KB pro Sekunde |
| Latenz-Verlauf | 30 Messpunkte, Sparkline in der Doctor-Zusammenfassung |
| PWA offline | Service Worker v2 cached Navigation und Icon, API bleibt netzgebunden |
| Delta-Updates | Setup-Blockmap im `feed/`, Hash in `SHA256SUMS.txt`, Release-Prüfung kontrolliert sie |
| Screenshot-Galerie | Vita listet `shots/*.png`, sendet per **X** erneut (Retry), löscht per **□**; **SELECT** markiert mehrere, **□** löscht markierte, Wischen wechselt (Hardware: `gallery mark count=2`, `gallery deleted=2`) |
| Seiten-Vorschau | Overlay zeichnet je Seite ein Miniaturraster (4×2/4×3/5×2) mit Tastenfarben |
| Strg+Ziehen | Dupliziert eine Taste mit neuer ID statt zu tauschen |
| Workflow-Parameter | Formular mit Schlüssel/Wert-Zeilen, Typen bleiben erhalten (UI-Smoke: `workflowParams=1`) |
| Geräte-Liste | `devices:changed` + Polling zeigt neu gekoppelte Vita sofort |
| Galerie-Miniaturen | 160×90-PNGs unter `shots/thumbs/`, Listen-Vorschau, **△△** leert alles (Hardware: `gallery cleared=16`) |
| Eigene Tasten-Icons | PNG-Upload 8-1024 px/512 KB, `item:<id>`, `/api/icon`-Auslieferung, Brückentest (Gesamt 94/94) |
| Server-Fingerprint | Beispiel-Fingerprint `0000-0000-0000` in Dashboard, About und Vita-Diagnose (Hardware) |
| Offline-Aktionen | Bis zu 8 Tastendrücke werden bei PC-Ausfall gepuffert, im Diagnose-Screen gezählt und nach Rückkehr bis zu 3× versucht |
| PWA-Fernsteuerung | D-Pad + Tasten senden `POST /api/remote`; Brückentest prüft Weiterleitung und Dashboard-Markup |
| OpenAPI | `npm run test:openapi`: 80 Pfade, 2 neu, 0 fehlend gegen den Mock; Doctor meldet Abweichungen |
| Dauerlauf | `npm run test:soak` startet Mock und Brücke selbst, schreibt `build/soak-report.json` (5-s-Probe: 10 OK, 0 Fehler, 55 MB RSS) |
| Visuelle Regression | Playwright-Screenshots mit eingefrorener Uhr (`tests/e2e/visual.spec.js-snapshots`) |
| Editor-Einzeldateien | Seite/Profil als `.vdpage.json`/`.vdprofile.json` exportieren und importieren |
| Seitenvorlagen | `pageTemplates` in der Config, einfügen als letzte Seite, löschen mit Bestätigung |
| Tageslicht | Zehntes Theme `daylight` (hell) ohne die Vita-Palette zu ändern |
| Stream Deck | PI-Modus „Vita-Seite wechseln“ (Ziel 1–8) über `/api/action/custom` |
| Barrierefreiheit | Fokusringe, `aria-current`, Fokus-Rückgabe im Dialog, Toast-Live-Region |
| Endpunkt-Latenzen | Doctor zeigt Ø/max/Aufrufe je Tool-Pfad (`d2Metrics().endpoints`) |
| Git/CI | Repo mit Historie, CI (Node, Playwright, UI-Smoke), nächtlicher Soak |
| Benachrichtigungsregeln | Editor + Engine; Brückentest prüft Schwelle und Auslösung |
| Detailstack/Filter | O führt zurück, □ filtert Aktionen; Hardware: `detail filter=1/0` |
| WYSIWYG/Vorschau | 960×544-Vorschau, UI-Smoke: 8 Kacheln |
| Layout-Tools | Auswahl füllen/leeren, sichern aus Backup (Seite/Taste) |
| Config-Selbstheilung | Doctor meldet Wiederherstellung aus `config-backup.json` |
| PWA-Offline | Dashboard puffert Aktionen in `localStorage`, Chip „n wartend“ |
| Metriken/Features | `GET /api/metrics`, `features[]`, Aktions-`ref` |
| Kompaktstatus | `?compact=1`: 11.462 B statt 15.618 B (73 %), Brückentest |
| Stream Deck | Dynamische Titel aus Karten, ohne Badge-Schlüssel |
| Tastenkürzel | F1/?-Overlay, Strg+S speichert sofort |
| axe/Perf | axe 0 serious/critical; Budgets: 15,3 KB, 5 ms, 319 ms Start, 74 MB RSS |
| Reconnect-Soak | 2 Brücken-Neustarts im 6-s-Lauf, 0 Fehler |
| Verteilung | Winget-/Scoop-Manifeste unter `release/winget` und `release/scoop` |
| Editor-Qualität | Linter, interaktive Vorschau, Snippets, Seiten-Drag; UI-Smoke prüft Vorschau |
| Präflight/Charaktere | `/api/diagnostics`, `preflightLoadout`, Charakterliste im Status |
| PWA-Sicherheit | Session-Cookie statt PIN in URL, Origin-Prüfung, Gastlink 60 min, Brückentest |
| Status-ETag | Zweiter Poll mit `If-None-Match` liefert 304 |
| Auto-Retry | GET wiederholt einmal bei Netzwerkfehler |
| Vita | Verlauf in Diagnose, △-Sortierung, Akku-Automatik ≤ 20 % |
| Hilfe | FAQ-Suche, Was-ist-neu (in E2E/Smoke deaktiviert), Farbenblind-Palette |
| Protokoll/Coverage | `test:protocol` OK; `test:coverage` (c8); CI Node 20/22 |
| Charaktere | Dashboard-Auswahl (4 Optionen), Bridge-Filter, `character`-Aktion; Brückentest |
| Detail-Suche | L1 öffnet IME, filtert Zeilen, leerer Text löscht; Log `detail search=` |
| Status-Cache | `ux0:data/vitadeck/status.json` mit Views, Badges und Footer vorhanden |
| Server-MAC | `serverMac` in der Vita-Config, `mac=` in `settings.txt` |
| Activity-aware Decks | `activity.key` im Status, `autoPage` im Deck, Seiten-Matching auf der Vita |
| Nutzungs-Heatmap | `bridge.status().usage` mit Zählern pro Taste |
| Vita-Benachrichtigungen | `notices`-Array, Glocke mit Zähler und Overlay auf der Vita |
| Aktivitätsprofile | Profilseite, Theme und Loadout-Hinweis; optional Auto-Loadout |
| Mehrserver-Profile | Drei Settings-Dateien, Profilwechsel im Vita-Overlay |
| Kontextmenü / Queue | Langes Drücken, X/O-Steuerung, bis zu drei Folgeaktionen |
| Kopplungscode | PC zeigt `vitadeck://pair?host=…&port=…&pin=…` |
| Vita-Schriftgröße | 100 % oder 115 %, gespeichert in `settings.txt` |
| Plugin-System | Lokale `*.js`-Plugins, Aktionen als `plugin`-Op, Brückentests (Gesamt **94/94**) inkl. Seitenverwaltung, Tasten-Allowlist, Schreibsperre, Signatur und Ablauf |
| Stream-Deck-Plugin | `VitaDeck.streamDeckPlugin`, WebSocket-Client, PIN-Auth |
| PNG-Atlas | `app0:atlas.png` 512×256, 23 Icons, eigener Icon-Ordner |
| TTF optional | `app0:font.ttf` nur bei vorhandener Datei geladen |
| Lokale Schnellbearbeitung | Kontextmenü, Bildschirmtastatur, `overrides.txt` |
| Hardware-Matrix | 3.60/Ensō/PCH-2000, alle Seiten, 10-Minuten-Soak ohne Fehler |
| Vita-Sprache | DE/EN-Chip, Übersetzungstabelle für Menüs und Dialoge |
| QR-Kopplung | PC-QR-Code, Vita-Frontkamera, quirc-Decoder, 20-s-Timeout |
| QR-Hardware | Kamera öffnet auf 3.60; optischer Scan mit realem Bildschirm-QR noch zu prüfen |
| Bungie-Icon-Cache | Manifest-Pfade aus Tool-Daten, Download mit PNG-Prüfung, PC-Cache + `item:<hash>` |
| Vita-Item-Icons | `<hash>.png` unter `ux0:data/vitadeck/icons`, End-to-End mit Testicon geprüft |
| Vita-UX 3.2 | Einstellungen, QR-Vorschau, OSK, Aktions-/Offline-/Idle-Overlay, Logs |
| Tool-Browser | Item-Suche, Seltenheitsfilter, Power, Icon-Cache leeren |
| Schnellbearbeitung 2.0 | Icon, Farbe, Ausblenden, Zurücksetzen, Undo in `overrides.txt` |
| Benachrichtigungen | Zielseite öffnen, Kategorien stumm schalten, Zähler filtert |
| Anzeige & Eingabe | 150 %, Kontrast, vier Paletten, Rear-Modus |
| Fault-Test | Online, Ausfall mit Cache, Wiederanlauf |
| Profile/Geräte/Plugins | Export/Import, Vita-Geräteliste, Plugin-Metadaten |
| Connection-Pooling | Keep-Alive max. 2 s, Hardware-Smoke 52/52 |
| Seitenwahl / Ruhezeit | Seiten-Overlay, Gruppen, Quiet-Modus, Latenz, Watchdog |
| Live-Kacheln | `live`-Op, Werte aus `cards`, Ziele Postfach/Xûr/Reset/Nightfall/Tresor |
| Stream Deck / PWA | Feedback/Dial im Plugin, installierbares Dashboard mit SW |
| LAN-Galerie | `/gallery?pin=…` listet und lädt `.vddeck`-Dateien |
| Web-Dashboard | `/dashboard?pin=…` mit Status, Karten, Ansichten, Deck-Tasten und Aktionen |
| PC-Tool-Browser | Händler-Wunschrollen, Godrolls und Loadouts über die Tool-API |
| Deck-Galerie | lokale `.vddeck`-Dateien auflisten, speichern und laden |
| Ein-Klick-Einrichtung | VPK per FTP, `promote`, `settings.txt` mit erhaltener Kopplung, Start OK |
| Reproduzierbarer VPK-Build | normalisierte ZIP-Zeitstempel |
| Brücke im Paket | VPK in `release/win-unpacked` byte-identisch zu `dist` |
| VPK-Hash | `7B47E79C9CA7956F9D01E1D042EE951D159DBAC2AB7C299D6B9AE44BA1CC0231` (1.150.255 Bytes) |
| PC-Pakete | Portable `89D84D2A62FFECB3835B09F676A661AAA55D936D8AC4F58777873A8E28E64000` (78.227.241 Bytes) · Setup `05793D3B87241637E1E148D0454B98CB151F86F29291C2AB603C1BC1118187E2` (78.627.196 Bytes) |
| Stream-Deck-Plugin | `VitaDeck.streamDeckPlugin` `95257CD546781C034181DD969613738353CFE92669443087095766DD23E4D3E8` (456.596 Bytes) |
| Live-D2-Tool | API automatisch aktiviert, `/summary` online, **22 Views**, Toast-Aktion über `/action/toast` erfolgreich |
| Update-Feed | `latest.yml` und `SHA256SUMS.txt` mit gültiger Ed25519-Signatur |
| Automation 2.0 | Zeitfenster, Aktivitätsfilter, bis zu vier Aktionen (Seite/Toast/Webhook/Profil), Snooze, Trockenlauf und Historie; Brückentest prüft die Auslösung |
| Audit-Export | JSON und CSV aus Geräte-, Pairing- und Aktions-Audit; Formelzellen werden neutralisiert (`npm run test:bridge`) |
| OpenAPI & Doku | `GET /openapi.json` und `GET /docs` ohne PIN; PWA-Schnellaktionen und lokale Hinweise im Dashboard |
| Plugin-Manager | Aktivieren/Deaktivieren, Neu laden, Logs und Berechtigungen; deaktivierte Plugins werden nicht per `require` geladen |
| Verschlüsselte Backups | AES-256-GCM-Snapshots, Retention über `backupCount`/`backupDays`, Vorschau und Wiederherstellung; Klartext-Kompatibilität; **ab 3.39.0 end-to-end geprüft** (Unit 24/24, Playwright 3 Tests) |
| Deck-Bundles | `.vddeck` mit SHA-256 und optionaler Ed25519-Signatur; Tamper-Schutz im Brückentest |
| Portable-Update | Download nur mit SHA-512, Rollback-Kopie vor Selbstersetzung, erneute Hash-Prüfung vor dem Einspielen |
| Stream Deck | Multi-Actions mit bis zu acht Schritten, Dial-Seitenwechsel und Aktivitätsseiten |
| Vita-Stabilität | Screenshot-Erzeugung/-Upload außerhalb des UI-Threads; `state_shot_seq` erst nach Abschluss; keine verlorenen Eingaben |
| Multi-Vita | Remote-Queue je Gerät (8), Gerätegruppen (20), Ziele Gerät/Gruppe/Alle, globaler Fallback, Status je Gerät; Brückentest deckt Rechte und Queue ab |
| Webhook-Queue | 100 Einträge, 3 Versuche, Backoff 1/5/15 s, 5-s-Timeout, Dead-Letter (100), HMAC `X-Vita-Signature` + `X-Vita-Timestamp`, SSRF inkl. Redirects, optionale Persistenz, Retry nur `manageDevices` |
| Plugin-Sicherheit | QuickJS-WASM-Isolate für unsignierte/untrusted Plugins (keine V8-/Node-Objekte, JSON-RPC-Host, 16 MB Heap, 512 KB Stack, 5 s Interrupt, Watchdog); `runtime: 'node'` nur signiert+vertraut; Permissions `network`/`files`/`bridge` zentral im Runner; Ed25519 mit `moduleHash`, Trust-Store, Katalog atomar mit Rollback |
| Deck-Merge | Drei-Wege-Merge mit `previewHash`, Konfliktliste und `onlyPages`; Brückentest prüft Vorschau und Anwendung |
| Stream Deck 3.33 | Dynamische SVG-Kacheln mit Badges und Cooldown, Multi-Actions (8 Schritte, 30 s), Dial, Aktivitätsseiten |
| Windows | JumpList, Taskbar-Fortschritt und Benachrichtigungs-Klick (statisch/CI geprüft) |
| OBS | obs-websocket v5: Hello, SHA-256-Auth, Identify, Szenenwechsel, Reconnect; Brückentest |
| PWA-Share | Manifest-Share-Target, geteilte Texte/Links im Dashboard |
| Betrieb | Audit-Hashkette mit Kettenprüfung, Log-Rotation, Crash-Watchdog, eindeutiges Smoke-/E2E-Profil, SBOM/Lizenzen, `verify:repro`, `health:score` |
| Sicherheit 3.33 | P1-VM-/Plugin-Vertrauen (Grenze dokumentiert), Bridge-/Webhook-SSRF, Geräte-Rechte, Katalog, CSV, Portable-Hash |

## Änderungen 3.41.1

- **Regression aus 3.41.0 behoben:** Der dortige Galerie-Fix
  (`vita2d_wait_rendering_done` inline im Zeichenpfad) verlängerte die Frames
  so stark, dass schnelle Remote-Eingaben verloren gingen (Hardware:
  „Galerie-Mehrfachauswahl fehlgeschlagen“).
- **Fix A2 (Textur-Lebensdauer):** Texturen werden weder inline noch explizit
  beim Schließen/Löschen der Galerie freigegeben. `preview_free()` merkt sie
  nur vor; eine Deferred-Free-Liste (max. 32) wird **einmal pro Frame** in
  `ui_present()` nach `swap_buffers` mit einem Wait abgearbeitet. Der
  Preview-Cache bleibt größenbegrenzt, beim Beenden wird alles geleert.
- **Remote-Eingaben:** Ringpuffer (8) im Shared-State statt Einzel-Slot. Der
  Worker schreibt jede neue `remote_id`; die UI entnimmt bis zu 8 pro Frame
  **unter Lock in ein lokales Array**, gibt das Lock frei und wendet erst dann
  `handle_pad`/`handle_touch` an. Der Pre-Boot-Schutz `remote_min_at` verwirft
  Eingaben aus einer früheren Sitzung (`remote stale pre-boot`).
- **Robustheit:** Worker-Watchdog (eigener Thread, 12 s, schließt den Socket
  hart, `worker-status-watchdog`), UI-Heartbeat `ui-phase.txt` (~1/s mit
  Frame-Zähler), Request-Phasen `worker-status-send/-recv/-done/-timeout`,
  Icon-Timeout von 12 s auf **4 s**.
- **Testwerkzeuge:** `tools/vita-soak.ps1`, `tools/vita-outage-test.ps1`;
  `/test/reset` im Vita3K-Testserver leert jetzt `remoteQueue`,
  `remoteQueues` und `remoteRequests`; Testdeck-Retention 100 gegen den
  `deleted=1`-Flake.
- **Tests:** Galerie-Stress **10× Öffnen/Schließen bei 24 Aufnahmen** und **5×
  Markieren/Löschen mit Nachlegen** (`deleted=2`); **3× `-AllPages` 58/58**;
  10-Minuten-Soak **107 Runden, 107 Seitenwechsel, 26× Galerie, 26× Palette,
  26/26 Screenshots, 0 Fehler, 0 Geräteverluste**; Ausfall-Test (Server 30 s
  aus) OK, `queue-overflow: 0`, `remote-stale: 0`. Syntax **67/67**, Brücke
  **94/94**, Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent
  **11/11**, Playwright **8/8**.
- **Hardware:** **58/58 auf dem finalen 3.41.1-VPK** (`98877D09…`): echte
  Vita, `install true`, Version 3.41.1 im Boot-Log, `-AllPages`
  (`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf demselben
  VPK: **53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette, 13/13
  Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-132515.txt`).
- **Grenze:** Die Ursache des früheren Freezes ist nicht bis zum Fault-PC
  bewiesen (kein Exception-Handler im SDK); behoben sind die nachweisbaren
  Auslöser, der Watchdog verhindert künftige Endlos-Blocks.
  `ui-phase.txt`/`phase.txt` bleiben als Diagnose im Build.

## Änderungen 3.41.0

- **Galerie-Hänger behoben:** `preview_free()` in `vita/src/ui.c` wartet mit
  `vita2d_wait_rendering_done()`, bevor eine Cache-Textur freigegeben wird
  (auch Item-Icons). `ui_clear_previews("ux0:data/vitadeck/shots/")` gibt beim
  Galerie-Schließen (Circle, Touch außerhalb) sowie nach Löschen/Leeren alle
  Screenshot-Texturen frei; `ui_fini` wartet ebenfalls vor dem Aufräumen.
  Ursache war eine Texturfreigabe, während die GPU sie im vorherigen Frame noch
  las – bis hin zum System-Lockup. Kein Heap-Leck (frei konstant 226.492.416
  Byte), kein Config-Pfad.
- **Diagnose:** `phase.txt` (überschreibend, max. alle 200 ms, mit `heap`,
  `page`, `mode`), `phase-prev` als erste Zeile in `boot.log`/`crash-info.txt`,
  Heap-Zeile alle ~10 s, Log-Rotation nach `boot-part1.log`.
- **Soak-Werkzeug:** `tools/vita-soak.ps1` mit Seitenwechseln, Galerie,
  Palette und Screenshot; Geräteverlust-Erkennung, Warten auf Rückkehr,
  FTP-Logsicherung, Report.
- **Tests:** Vita-Build Exit 0, Syntax **67/67**, Brücke **94/94**,
  Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**,
  Playwright **8/8**.
- **Soak:** **725 s, 108 Runden, 108 Seitenwechsel OK, 27× Galerie, 27×
  Palette, 27/27 Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-081444.txt`).
- **Grenze:** `maxblock` ist 0, weil diese VitaSDK-Version die Funktion nicht
  deklariert; `phase.txt` nennt nur den freien User-Speicher.
- **Hardware:** 58/58 zuletzt auf 3.40.0; 3.41.0 enthält den Galerie-Fix, die
  Verifikation auf dem Release-VPK läuft. **Keine** 58/58-Behauptung für
  3.41.0.

## Änderungen 3.40.0

- **Neue Plugin-Permission `network-private`:** `network` erlaubt nur noch
  öffentliche Ziele. Loopback (`127.0.0.0/8`, `::1`), private Netze
  (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`) und lokale
  Namen (`localhost`, `*.localhost`, `*.local`, `*.internal`, `*.home.arpa`)
  brauchen die eigene Zustimmung `network-private`, die `network` voraussetzt.
- **`ctx.fetch` nutzt die Webhook-Policy:** `electron/net-policy.js`
  (`resolveTarget` + `pinnedRequest`) löst pro Anfrage genau einmal auf,
  prüft **alle** Records und pinnt die Verbindung an die geprüfte Adresse
  (`agent: false`); `Host` und TLS-SNI bleiben hostnamenbasiert. Ein
  `Host`-Header aus den Plugin-Optionen wird verworfen, URLs mit
  Zugangsdaten werden abgelehnt, Redirects werden weiterhin **nicht**
  automatisch verfolgt (3xx geht an das Plugin).
- **Immer gesperrt, auch mit `network-private`:** Link-Local
  (`169.254.0.0/16`, `fe80::/10`), Multicast, `0.0.0.0`, `::` und reservierte
  Netze – einschließlich Cloud-Metadaten wie `169.254.169.254`.
- **Antwortgrenze 1 MB mit klarem Fehler:** `ctx.fetch` lehnt größere
  Antworten mit „Antwort ist zu groß (max. 1 MB)“ ab und kürzt bewusst
  **nicht** still. Der Webhook-Pfad bleibt bei 64 KiB (Body wird dort
  verworfen; `pinnedRequest` liefert additiv `truncated`).
- **Bewusste Verhaltensänderung:** Plugins mit nur `network`, die lokale
  Dienste ansprachen (Brücke, OBS, Router, Vitacompanion), erhalten einen
  Fehler mit Hinweis auf `network-private`. Bei deklariertem neuen Recht
  fragt der Consent-Dialog erneut. Reine Internet-Ziele funktionieren
  unverändert.
- **Capabilities und Consent:** `plugin-host.js` kennt die Capability
  `network-private`; `config-store.js` nimmt sie in die Konsens-Rechte-Liste
  auf, damit die Zustimmung beim Speichern nicht verworfen wird.
- **Dokumentation:** [docs/PLUGINS.md](docs/PLUGINS.md) und
  [docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md) beschreiben Policy,
  Permission und Grenzen.
- **Tests:** Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent
  **11/11**, Brücke **94/94**, net-policy **10 Gruppen**, Playwright **8/8**,
  I18N **334 Texte / 599 Übersetzungen, 0 offen**, Syntax **67/67**.
- **Restrisiko geschlossen:** „Plugin-`ctx.fetch` ohne Adressprüfung“ ist
  damit erledigt. Offen bleiben Hardware-Matrix, Code-Signatur/HTTPS-Hosting
  und die Grenzen der Plugin-Isolation (`runtime: 'node'` bleibt die
  Vertrauensgrenze).
- **Hardware:** **58/58 auf 3.40.0.** Das VPK `52121C03…` wurde auf einer
  echten PS Vita installiert (`install true`, Version 3.40.0 im Boot-Log
  bestätigt) und mit `-AllPages` vollständig geprüft (`build/hardware/v400-retry2.txt`,
  Exit 0), inklusive Galerie und Screenshot-Upload. 3.40.0 enthält keine
  Vita-Änderungen; das VPK trägt nur die neue Versionskennung. 3.39.0 bleibt
  als Historie dokumentiert.

## Änderungen 3.39.0

- **Deck-Backup end-to-end abgesichert:** Neue testbare Kapselung
  `electron/deck-backup.js` für Kodieren/Dekodieren, Dateinamen und Retention;
  `main.js` nutzt sie. Verhalten und Dateiformat bleiben unverändert.
- **Neue E2E-Suite `tests/e2e/deck-backup.spec.js`** (3 Tests, echter Electron +
  Preload-IPC): verschlüsselt anlegen → Datei prüfen (kein `"pages"`) → lesen →
  Deck ändern → wiederherstellen → Config zurückschreiben; Manipulation, Müll
  und Pfad-Traversal ohne Absturz; Klartext-Modus und Retention.
- **Erstmals geprüft:** AES-256-GCM-Roundtrip, kein Klartext-Leak in der Datei,
  falscher und fehlender Schlüssel, ein gekipptes Byte im Ciphertext
  (GCM-Auth-Tag), Klartext-Fallback bei `ui.backupEncrypt:false`, Ablehnung von
  Passwort-Snapshots (`vitadeck-config-secure`), kaputtes/leeres/fremdes JSON,
  Pfad-Traversal bei Backup-Namen und Retention
  (`backupCount`/`backupDays`).
- **Bewusste, dokumentierte Verhaltensänderungen:** klare Meldung bei falschem
  Schlüssel/GCM-Fehler, Klartext-JSON ohne `pages` wird abgelehnt, Backup-Namen
  mit Pfadanteilen werden abgelehnt.
- **Dokumentation:** [docs/BACKUP.md](docs/BACKUP.md) beschreibt Snapshots,
  `.vddeck`, Format, Retention und die ehrlichen Grenzen (maschinengebunden,
  bewusster Klartext-Fallback, kein Schutz gegen Malware im Benutzerkonto,
  `.vddeck` schützt Integrität/Herkunft, **nicht** Vertraulichkeit).
- **Tests:** Deck-Backup **24/24**, Brücke **94/94**, Secure-Config **OK**,
  Playwright **8/8** (3 neue Backup-Tests), Syntax **66/66**.
- **Restrisiko geschlossen:** „Deck-Backup-E2E“ ist damit erledigt und wird
  nicht mehr als offener Punkt geführt. Offen bleiben Hardware-Matrix,
  Code-Signatur/HTTPS-Hosting und die Grenzen der Plugin-Isolation
  (`runtime: 'node'` bleibt die Vertrauensgrenze).
- **Hardware:** **58/58 auf 3.39.0.** Das VPK `C7C121BD…` wurde auf einer
  echten PS Vita installiert (`install true`) und mit `-AllPages` vollständig
  geprüft (`build/hardware/v390.txt`, Exit 0), inklusive Galerie und
  Screenshot-Upload. 3.39.0 enthält keine Vita-Änderungen; das VPK trägt die
  neue Versionskennung.

## Änderungen 3.38.0

- **Persistenter Audit-Trim-Checkpoint:** `audit-chain.json` ist jetzt Format
  **v2** (`{ version, entries, checkpoint }`) und bleibt eine atomar
  geschriebene Datei (temp + rename). v1-Arrays bleiben lesbar und werden beim
  nächsten Append migriert.
- **Checkpoint-Inhalt:** `count`, kumuliertes `dropped`, `firstHash`,
  `firstPrevHash`, `at`, `anchor` (SHA-256 über canonical JSON) und `mac`
  (HMAC-SHA256 mit eigenem, über `safeStorage` geschütztem `audit-key.bin`;
  ohne `safeStorage` bleibt `mac` leer).
- **Erkennbare Manipulationen:** Kürzung des Anfangs, Austausch des Anfangs –
  auch mit selbstkonsistent neu berechneten Hashes –, nachträglich
  abgeschnittenes Ende (`count`-Abgleich) sowie manipulierter Anker oder MAC
  (`reason: checkpoint` / `checkpoint-mac`). `trimmed`/`dropped` sind jetzt
  über Neustarts hinweg persistiert.
- **Status/Export:** `auditStatus()` liefert zusätzlich `anchored`
  (`hmac`/`hash`/`none`), `dropped`, `checkpointAt` und `macVerified`;
  `audit:export` enthält `audit: { status, checkpoint, entries }` (nur Hashes
  und Metadaten).
- **Dokumentierte Grenzen:** ohne Schlüssel ist Kette plus Checkpoint
  konsistent neu berechenbar; mit `safeStorage`-Schlüssel gilt die Grenze des
  Benutzerkontos; auf fremden Rechnern ist der MAC nicht prüfbar
  (`anchored: "hash"`, `macVerified: false`, Kette weiter prüfbar); die
  v1-Vergangenheit ist nicht beweisbar (Migration verankert ab jetzt,
  `dropped: 0`). Details: [docs/AUDIT.md](docs/AUDIT.md).
- **Tests:** Audit-Checkpoint **12/12**, Brücke **94/94**, Ops **37 OK**,
  Syntax **64/64**; zusätzlich adversarial **9/9** (Trim-Persistenz nach
  Neustart, Anfang löschen/fälschen, MAC kippen, ohne Schlüssel, Ende
  abschneiden, v2 ohne Checkpoint → `corrupt`).
- **Restrisiko geschlossen:** „Audit-Trim-Checkpoint“ ist damit erledigt und
  wird nicht mehr als offener Punkt geführt. Damals offen blieben
  Deck-Backup-E2E (mit 3.39.0 geschlossen), Hardware-Matrix,
  Code-Signatur/HTTPS-Hosting und die Grenzen der Plugin-Isolation.
- **Hardware:** **58/58 auf 3.38.0.** Das VPK `BA5B9100…` wurde auf einer
  echten PS Vita mit `-AllPages` vollständig geprüft
  (`build/hardware/v380.txt`, Exit 0), inklusive Galerie und Screenshot-Upload.
  3.38.0 enthält keine Vita-Änderungen, das VPK trägt die neue
  Versionskennung.

## Änderungen 3.37.0

- **Geräterechte für Roh-Remote-Eingaben:** `POST /api/remote` prüfte bisher
  nur `actions`, nicht die Button-Allowlist; `body.deviceId` war ungeprüft,
  Touch umging die Allowlist, Zielgeräte mit eigener Allowlist wurden nicht
  geprüft. Jetzt nutzt der Endpunkt dieselbe Autorisierung wie
  `/api/devices/remote`: Zielprüfung (ohne `manageDevices` nur das eigene
  Gerät), danach die Allowlist des Aufrufers **und jedes** Zielgeräts.
- **Roh-Masken mit Allowlist:** Nur **L1/R1** (Seitenwechsel) bleiben erlaubt;
  **Touch ist gesperrt**, weil Koordinaten nicht auf erlaubte Button-IDs
  abbildbar sind. Ein Verstoß lehnt die gesamte Anfrage ab – kein Teilversand
  bei `all`/Gruppen – und nennt das Gerät.
- **Bewusste Verhaltensänderung:** Ein gekoppeltes Gerät ohne `deviceId`
  steuert jetzt **sich selbst** statt in die globale Queue. PIN-Aufrufer
  (Dashboard, Stream-Deck-Plugin, Hardware-Test) bleiben unverändert und
  nutzen ohne `deviceId` weiterhin die globale Queue.
- **Auch PIN-Admin betroffen:** Ein ausdrücklich angesprochenes Zielgerät mit
  eigener Allowlist wird abgelehnt, unabhängig vom Aufrufer. Der Admin kann
  die Rechte ändern, wenn er das nicht will.
- **Tests:** Brücke **94/94** (neu: 8 Fälle zu Remote-Masken, Fremdziel,
  Touch, Ziel-Allowlist, PIN-Regression), net-policy **10 Gruppen**,
  Consent **11/11**, Sandbox **10/10**. Zusätzlich geprüft: `X` mit Allowlist
  blockiert, `L1`/`R1` erlaubt, Touch blockiert, ohne Allowlist unverändert
  erlaubt.
- **Restrisiko geschlossen:** „Remote-Raw-Masken vs. Button-Allowlist“ ist
  damit erledigt und wird nicht mehr als offener Punkt geführt.
- **Hardware:** **58/58 auf 3.37.0.** Das VPK `E8574BD2…` wurde auf einer
  echten PS Vita mit `-AllPages` vollständig geprüft
  (`build/hardware/v370.txt`, Exit 0), inklusive Galerie und
  Screenshot-Upload. Der Lauf bestätigt zugleich, dass die PIN-Remote-Pfade
  (Dashboard, Hardware-Test) durch die Rechte-Härtung nicht gebrochen sind.
  Die Vita-Quellen sind gegenüber 3.36.0 unverändert, das VPK trägt nur die
  neue Versionskennung.

## Änderungen 3.36.0

- **SSRF-Härtung gegen DNS-Rebinding:** Das neue Modul
  `electron/net-policy.js` löst den Zielnamen pro Hop genau **einmal** auf,
  prüft **alle** Records und **pinnt** die Verbindung an die geprüfte Adresse.
  Beim Verbindungsaufbau lässt ein `lookup` nur den gepinnten Hostnamen und
  nur die gepinnte Adresse zu; ein zweites, unabhängiges DNS-Lookup findet
  nicht statt. `Host`-Header, TLS-SNI und Zertifikatsprüfung bleiben
  hostnamebasiert, `agent: false` verhindert Socket-Wiederverwendung. Jeder
  Redirect (301/302/303/307/308) wird erneut aufgelöst und erneut gepinnt;
  maximal drei Weiterleitungen.
- **Lokale Namen:** `localhost`, `*.localhost`, `*.local`, `*.internal` und
  `*.home.arpa` sind ohne Opt-in blockiert. `ui.webhookAllowPrivate` lockert
  nur Loopback/private Ziele, nie Link-Local, Multicast oder reservierte
  Netze.
- **Adresslogik:** IPv4/IPv6, IPv4-mapped, NAT64, 6to4, Multicast und
  reservierte Netze sind unverändert; die Prüfung liegt jetzt in
  `electron/net-policy.js`, `electron/bridge.js` re-exportiert sie.
- **Unverändertes Verhalten:** Queue, drei Versuche, Backoff 1/5/15 s,
  5-s-Timeout, HMAC plus Zeitstempel, Dead-Letter und Redirect-Limit.
- **Tests:** `net-policy` **10 Gruppen** (Adressmatrix, genau ein Lookup,
  beide Node-`lookup`-Formen inkl. `{all:true}`, IP-Pinning, `Host`-Header,
  64-KiB-Kappung, Timeout, AllowPrivate-Zustellung an lokalen Server,
  Rebinding-Simulation, Redirects), Brücke **93/93**, Plugin-Sandbox
  **10/10**, Consent **11/11**, Playwright **5/5**, I18N **334/597, 0 offen**,
  Syntax **63/63**.
- **Adversarial geprüft:** Resolver liefert erst Loopback, dann
  `10.255.255.1` → genau **ein** Lookup, Zustellung an die gepinnte Adresse;
  ohne Opt-in kein Treffer am lokalen Server; Redirect auf `169.254.169.254`
  (Cloud-Metadaten) wird blockiert.
- **Webhook-DNS-Rebinding: erledigt.** Vorher als Restrisiko geführt, jetzt
  durch Einmal-Auflösung, Prüfung aller Records und IP-Pinning geschlossen.
- **Ehrliche Restgrenzen:** Ein Angreifer, der DNS kontrolliert und auf eine
  echte öffentliche IP zeigt, betreibt kein SSRF. OS-Resolver-Cache und
  Hosts-Datei beeinflussen die eine Auflösung, die Verbindung bleibt aber
  daran gebunden. Es gibt kein Zertifikats-Pinning. Ein lokaler,
  transparenter Proxy liegt außerhalb der Bridge.
- **Hardware:** 3.36.0 wurde auf einer echten PS Vita mit `-AllPages`
  vollständig geprüft: **58/58** (`build/hardware/v360.txt`, Exit 0),
  inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload. Das VPK
  trägt die Versionskennung 3.36.0, die Vita-Quellen sind gegenüber 3.35.0
  unverändert.

## Änderungen 3.35.0

- **Berechtigungs-Zustimmung (Consent):** Plugins deklarieren `network`,
  `files` und `bridge`. Ohne Zustimmung werden sie nicht geladen (`blocked`,
  `pendingPermissions`); der Dialog bestätigt jedes Recht einzeln per
  Checkbox. Teil-Zustimmung ist gültig (`granted = erlaubt ∩ deklariert`);
  abgelehnte Rechte erscheinen als „abgelehnt" und bleiben im Runner gesperrt.
- **Erneute Frage:** bei neuem deklarierten Recht oder – nur bei unsignierten
  Plugins – bei geändertem `moduleHash` (Code-Änderung). Signierte+vertraute
  Plugins werden bei reiner Code-Änderung nicht erneut gefragt. Im Stale-Fall
  fail-closed: keine Gewährung ohne neue Zustimmung;
  `consentPreviousPermissions` liefert die früher erlaubten Rechte für die
  Vorbelegung.
- **Record:** `ui.pluginConsent` speichert `permissions`, `declared`, `at`,
  `moduleHash` und `publisher`, bereinigt und begrenzt. Der Host validiert
  gegen die deklarierten Rechte, `declared` kommt aus dem Manifest; Uninstall
  löscht den Record.
- **IPC/Diagnose:** neuer Kanal `plugins:setConsent(id, permissions)`;
  `list()`/`logs()` liefern `grantedPermissions`, `pendingPermissions`,
  `consentDenied`, `consentPreviousPermissions`, `consentRequired`,
  `consentStale` und `consentAt`.
- **UI:** Rechte-Badges (erlaubt/offen/abgelehnt), Block „Berechtigungen
  offen" mit Button, Dialog mit `role="dialog"`, Fokus-Falle, Escape,
  Fokus-Rückgabe, Vorbelegung (offene Rechte an, bei Stale nur bisher
  erlaubte), „Erlauben"/„Ablehnen"; der Katalog zeigt Rechte und öffnet den
  Dialog nach der Installation.
- **Tests:** Consent **11/11**, Plugin-Sandbox **10/10**, Brücke **93/93**,
  Playwright **5/5** (`tests/e2e/consent.spec.js`), I18N **334/597, 0 offen**,
  Syntax **61/61**, UI-Smoke **SMOKE_UI_OK** (About 3.35.0); Config-Migration
  und Secure-Config OK. IPC/UI wurden zusätzlich im echten Electron-Prozess
  durchgespielt (22 Prüfungen, jetzt als E2E-Test abgedeckt).
- **Hardware 58/58 auf 3.35.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft (**58/58**, `build/hardware/v350.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
  Die Vita-Quellen sind unverändert; das VPK trägt die Versionskennung 3.35.0.
- **Grenze:** Consent entscheidet über die Capabilities; die Isolation liefert
  weiterhin QuickJS bzw. die Prozess-Trennung. Das Sicherheitsmodell ist
  unverändert.

## Änderungen 3.34.0

- **QuickJS-Plugin-Sandbox:** Plugin-Code läuft in einer QuickJS-WASM-Isolate
  (`electron/plugin-quickjs.js`) mit 16 MB Heap, 512 KB Stack und 5 s
  Interrupt pro Aktion. Der Gast hat keine V8-/Node-Objekte (kein `require`,
  `process`, `Buffer`, `fs`, `net`, `import()`, `WebAssembly`); der Host ist
  nur über JSON-RPC erreichbar. Ein Watchdog beendet nie auflösende Promises.
- **Runtime-Politik:** Unsignierte/untrusted Plugins laufen immer in QuickJS;
  `runtime: 'node'` ist nur signiert+vertraut erlaubt und wird sonst sichtbar
  blockiert (kein stiller Node-Fallback). `runtime` ist nur im kanonischen
  Manifest, wenn gesetzt; alte Signaturen bleiben gültig, nachträgliche
  Änderung bricht die Signatur.
- **Permissions und Grenzen:** `network`/`files`/`bridge` prüft der Runner.
  `ctx.fetch` nur `http:`/`https:` (1 MB, 5 s); `ctx.files` mit
  `realpath`-Schutz gegen Traversal/Symlinks (1 MB); `ctx.bridge.get` nur GET
  mit Allowlist; `ctx.action` maximal vier Ebenen.
- **API v2:** `async (ctx, payload)`; `list()`/`logs()` liefern `runtime`,
  `sandbox`, `memoryLimit` und `lastError`.
- **Tests:** Brücke **93/93**, Plugin-Sandbox **10/10**, Stream-Deck-Plugin
  **OK**, UI-Smoke **OK**, Syntax **60/60**. I18N, Parser und Ops unverändert.
- **Hardware:** 3.34.0 wurde auf einer echten PS Vita mit `-AllPages`
  vollständig geprüft: **58/58 Prüfungen bestanden**
  (`build/hardware/v340.txt`, Exit 0), inklusive
  Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
- **Grenze:** Die QuickJS-Isolate liefert die Vertraulichkeitsgrenze gegen
  bösartigen Plugin-Code; `runtime: 'node'` bleibt die dokumentierte
  Vertrauensgrenze (Signatur + `moduleHash`, keine Vertraulichkeit).

## Änderungen 3.33.1

- **Galerie-Eingaben:** Der Keyhandler wertet **SELECT** (markieren), **□**
  (löschen), **✕** (erneut senden) und **○** (schließen) vor **L1/R1**
  (Sortierung) und **L2** (Diashow) aus. Die alte Regel „jede Eingabe stoppt
  die Diashow“ schluckte diese Tasten; gestoppt wird jetzt gezielt über
  **L2** oder **○**.
- **Screenshot-Upload:** `MAX_SCREENSHOT_BYTES` (2 MiB) ist definiert; zu große
  Uploads werden verworfen und mit **HTTP 413** beantwortet, ohne die
  Verbindung abzubrechen. Der letzte gültige Screenshot bleibt erhalten.
  Neuer Brückentest prüft 200/413 und den unveränderten letzten Screenshot.
- **Vita-HTTP:** Der globale Mutex entfällt; Remote-Eingaben und Statusabrufe
  werden nicht mehr durch einen laufenden Screenshot-Upload blockiert.
  Keep-Alive gilt nur für GET, Uploads nutzen eine eigene Verbindung, und die
  Socket-Timeouts folgen dem Aufruf-Timeout (mindestens 5 s).
- **Diagnose:** Upload-Fehler (`open failed`, `size invalid`) stehen mit
  Fehlercode im Vita-Log.
- **Hardware:** 3.33.1 wurde vollständig auf der Vita geprüft (**58/58**).

## Änderungen 3.33.0

- **Multi-Vita:** Jedes Gerät hat eine eigene Remote-Warteschlange; Gruppen
  bündeln Vitas für Seitenwechsel und Aktionen. Ziele sind `device`, `group`
  oder `all`; ohne `manageDevices` ist nur das eigene Gerät erreichbar.
  Globale/PWA-Eingaben bleiben als Fallback erhalten.
- **Webhooks:** Queue mit Retry/Backoff, Dead-Letter-Liste, HMAC-Signatur und
  Zeitstempel, verschlüsseltem und redigiertem Secret, SSRF-Prüfung für Ziel
  und Redirects sowie optionaler Persistenz ohne URL/Secret.
- **Plugins:** Prozess-Isolation und Permissions; Ed25519-Signatur über
  `moduleHash`, Trust-Store und standardmäßig nur signierte+vertraute Plugins.
  `pluginsAllowUnsigned` ist ein bewusstes Opt-in. Katalog-Installationen
  nutzen Staging, atomaren Wechsel und Rollback.
- **Deck-Merge:** Drei-Wege-Abgleich mit Basisstand, `previewHash`,
  Konfliktliste und Seitenauswahl (`onlyPages`) vor dem Anwenden.
- **Editor & Stream Deck:** Tasten-Gesundheit/Heatmap; dynamische Bilder,
  Badges und Cooldown; Multi-Actions mit acht Schritten und 30-s-Deadline.
- **Windows, OBS, PWA:** JumpList, Taskbar-Fortschritt, Notification-Klick;
  obs-websocket v5 mit Szenen-Mapping; PWA-Share.
- **Vita:** Gesten-Schalter, Seiten-Hintergründe, Galerie-Sortierung/Diashow,
  Farbenblind-Palette, Schrift 100/115/130 %, RAM/VRAM und korrigierter
  Screenshot-Rahmen.
- **Betrieb:** Audit-Hashkette, Log-Rotation, Crash-Watchdog, eindeutiges
  Smoke-Profil, SBOM/Lizenzen/Audit, `verify:repro` und `health:score`.
- **Security-Fixes:** P1-VM-/Plugin-Vertrauen (Prozess-Isolation = Verfügbarkeit,
  keine Sicherheitsgrenze gegen bösartigen nativen Code), Bridge- und
  Webhook-SSRF, Geräte-Rechte, Katalog, CSV und Portable-Hash.

## Änderungen 3.32.0

- **Automation 2.0:** Regeln können zeitlich und nach Aktivität gefiltert
  werden; pro Regel sind Seite, Toast, Webhook und Profil als Aktionen
  kombinierbar. Snooze, Trockenlauf und eine Historie machen Läufe prüfbar.
- **Betrieb & Diagnose:** Audit-Export als JSON/CSV, OpenAPI (`/openapi.json`)
  und eine lesbare Doku (`/docs`); die PWA bietet Schnellaktionen und lokale
  Hinweise.
- **Editor:** Lint-Autofix, echte Canvas-Miniaturen im Deck-Verlauf und eine
  Tasten-Heatmap.
- **Vita:** Farbenblind-Palette, UI-Schrift 100/115/130 %, RAM-/VRAM-
  Telemetrie, Toast-Verlauf (`△`), Galerie-Favoriten (`START` + Datei) und
  OLED-Pixelshift alle 30 Minuten.
- **Plugins:** Manager mit Aktivieren/Deaktivieren, Neu laden, Logs und
  Berechtigungen; deaktivierte Plugins laden keinen Code.
- **Backups:** AES-256-GCM-Snapshots mit Retention und Vorschau;
  `.vddeck`-Bundles mit SHA-256 und optionaler Ed25519-Signatur; Portable-
  Update mit Rollback und erneuter Hash-Prüfung.
- **Stream Deck:** Multi-Actions mit acht Schritten, Dial-Seitenwechsel und
  Aktivitätsseiten.
- **Sicherheit:** Gast-Redaktion für Webhooks/Profilziele, CSV-Injection-
  Schutz, Allowlist für Custom-Operationen und Portable-Hash-Prüfung.
- **Vita-Stabilität:** Screenshot-Erzeugung und -Upload wurden aus dem
  UI-Thread verlagert; `state_shot_seq` wird erst nach Abschluss gesetzt,
  Eingaben gehen nicht mehr verloren.

## Destiny-2-Tool-API 1.5

Der Quellstand des Destiny 2 Tools (`electron/api-commands.js`, `electron/main.js`
und `docs/api-changelog.md`) wurde geprüft. Die neuen Aktionen und
Lesendpunkte sind in Vita Deck integriert:

- Händler, Sammlung, Wochenplan, Händler-Filter, Rüstungs-Picker
- Postfach-Zähler, Xûr-Erinnerung, Fokus und Tool-Meldung
- Batch, Workflow mit Bedingungen und Variablen, Webhook-Test und Job-Abbruch
- nächstes/vorheriges Loadout und nächste/vorherige Tool-Ansicht
- Aktivitäten, Nightfall, Saison, Crafting, Händler-Wunschrollen, Godrolls
- freie `custom`-Anfragen mit GET, POST, PATCH, DELETE und JSON-Body

Die **Ein-Klick-Integration** wurde am echten Tool ausgeführt: Konfiguration
gesichert, lokale API aktiviert, Token erzeugt und in Vita Deck übernommen.
Danach lieferte `/summary` live Daten und die Toast-Aktion wurde ausgeführt.
Das Tool läuft mit **Bungie anonym/ohne API-Key**; viele Online-Daten sind
deshalb noch leer. Nach Bungie-Login/API-Key stehen sie vollständig bereit.
Details: [docs/DESTINY2-API.md](docs/DESTINY2-API.md).

## Echte PS Vita – Stand 3.40.0

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v400-retry2.txt`, Exit 0. Das VPK
`52121C03…` wurde mit der Versionskennung 3.40.0 gebaut und zuvor auf der echten
Vita installiert (`install true`, Version 3.40.0 im Boot-Log bestätigt); die
Vita ging zwischenzeitlich offline (Absturz) und wurde nach der Rückkehr
vollständig geprüft. 3.40.0 enthält keine Vita-Änderungen; das VPK trägt die
neue Versionskennung.

## Echte PS Vita – Stand 3.39.0 (Historie)

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v390.txt`, Exit 0. Das VPK
`C7C121BD…` wurde mit der Versionskennung 3.39.0 gebaut und auf der echten
Vita installiert (`install true`). 3.39.0 enthält keine Vita-Änderungen
gegenüber 3.38.0; das VPK trägt die neue Versionskennung.

## Echte PS Vita – Stand 3.38.0 (Historie)

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v380.txt`, Exit 0. Das VPK
`BA5B9100…` wurde mit der Versionskennung 3.38.0 gebaut und auf der echten
Vita installiert (`install true`). 3.38.0 enthält keine Vita-Änderungen
gegenüber 3.37.0; das VPK trägt die neue Versionskennung.

## Echte PS Vita – Stand 3.37.0

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v370.txt`, Exit 0. Das VPK
`E8574BD2…` wurde mit der Versionskennung 3.37.0 gebaut und auf der echten
Vita installiert (`install true`). Die PIN-Remote-Pfade (Dashboard,
Hardware-Test) blieben funktionsfähig. Die Vita-Quellen sind gegenüber 3.36.0
unverändert.

## Echte PS Vita – Stand 3.36.0

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v360.txt`, Exit 0. Das VPK
`1972164986…` wurde mit der Versionskennung 3.36.0 gebaut und auf der echten
Vita installiert (`install true`). Die Vita-Quellen sind gegenüber 3.35.0
unverändert.

## Echte PS Vita – Stand 3.35.0 (Historie)

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v350.txt`, Exit 0. Das VPK
`5E6C8921…` wurde mit der Versionskennung 3.35.0 gebaut und auf der echten Vita
installiert (`install true`). Die Vita-Quellen sind gegenüber 3.34.0 unverändert.

## Echte PS Vita – Stand 3.34.0

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer echten
PS Vita (Firmware 3.60, HENkaku Ensō 11) mit `-AllPages` deckt Start, Kopplung,
Verbindung, alle 8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung,
Diashow, Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Report: `build/hardware/v340.txt`, Exit 0. Der Vita-Quellcode
ist gegenüber 3.33.1 unverändert; das VPK wurde mit der Versionskennung
3.34.0 gebaut und auf der echten Vita installiert (`install true`).

## Echte PS Vita – Stand 3.33.1

**58/58 Prüfungen bestanden.** Der vollständige Hardware-Lauf auf einer PS Vita
(Firmware 3.60, HENkaku Ensō 11) deckt Start, Kopplung, Verbindung, alle
8 Seiten, Live-Daten, Aktionen, die Galerie (Sortierung, Diashow,
Mehrfachauswahl, Löschen), den Screenshot-Upload, die Diagnose und die
Telemetrie ab. Der Galerie- und Screenshot-Fix aus 3.33.1 ist damit auf echter
Hardware bestätigt; der Caveat von 3.33.0 ist Geschichte.

**Historie 3.33.0:** kein vollständiger Lauf – das Testgerät ging während der
Tests **mehrfach offline**, **FTP (Port 1337) und Vitacompanion (Port 1338)**
liefen in Timeouts. Im Teillauf wurden **Item-Details**, **Item-Golden**,
**Seite 8** und **Loadout-Golden** bestätigt; 58/58 zuletzt auf **3.31.0**.

**Delta-VPK:** Ein Delta-VPK ist technisch nicht sinnvoll. Die Vita installiert
nur vollständige VPK-Pakete; ein Delta würde einen eigenen Patcher auf der
Konsole erfordern. Ausgeliefert wird weiterhin die vollständige VPK.

**Plugin-Isolation (Grenze):** Die Prozess-Isolation trennt Fehler und
Berechtigungen und dient der Verfügbarkeit; sie ist keine Sicherheitsgrenze
gegen bösartigen nativen Code im selben Benutzerkonto. Signatur, `moduleHash`
und Trust-Store bleiben die eigentliche Vertrauensprüfung.

## Echte PS Vita (Firmware 3.60, 3.18.0)

Getestet am 24.11.2026 auf einer PS Vita mit **Firmware 3.60, HENkaku Ensō 11
und taiHEN**. Als Testbrücke lief der lokale `vita3k-test-server` mit
**Vitacompanion 1.10**.

| Test | Ergebnis |
|---|---|
| VPK-Installation per `promote` | OK, `eboot.bin` SELF |
| Start / Boot-Log | `Vita Deck 3.18.0`, erstes Frame nach ~1,4 s |
| Kopplung | HMAC, Geräte-Token, Konsolen-ID, Re-Pair mit Merge, Audit |
| Verbindung | Testdeck 8 Seiten, 22 Views; echtes Deck 8 Seiten |
| 2×2-Seite | große Kachel über zwei Spalten und zwei Zeilen, drei normale Tasten, Golden OK |
| Offline-Aktionen | Bis zu 8 Tastendrücke werden bei PC-Ausfall gepuffert, im Diagnose-Screen gezählt und nach Rückkehr bis zu 3× versucht |
| PWA-Fernsteuerung | D-Pad + Tasten senden `POST /api/remote`; Brückentest prüft Weiterleitung und Dashboard-Markup |
| OpenAPI | `npm run test:openapi`: 80 Pfade, 2 neu, 0 fehlend gegen den Mock; Doctor meldet Abweichungen |
| Dauerlauf | `npm run test:soak` startet Mock und Brücke selbst, schreibt `build/soak-report.json` (5-s-Probe: 10 OK, 0 Fehler, 55 MB RSS) |
| Visuelle Regression | Playwright-Screenshots mit eingefrorener Uhr (`tests/e2e/visual.spec.js-snapshots`) |
| Editor-Einzeldateien | Seite/Profil als `.vdpage.json`/`.vdprofile.json` exportieren und importieren |
| Seitenvorlagen | `pageTemplates` in der Config, einfügen als letzte Seite, löschen mit Bestätigung |
| Tageslicht | Zehntes Theme `daylight` (hell) ohne die Vita-Palette zu ändern |
| Stream Deck | PI-Modus „Vita-Seite wechseln“ (Ziel 1–8) über `/api/action/custom` |
| Barrierefreiheit | Fokusringe, `aria-current`, Fokus-Rückgabe im Dialog, Toast-Live-Region |
| Endpunkt-Latenzen | Doctor zeigt Ø/max/Aufrufe je Tool-Pfad (`d2Metrics().endpoints`) |
| Git/CI | Repo mit Historie, CI (Node, Playwright, UI-Smoke), nächtlicher Soak |
| Benachrichtigungsregeln | Editor + Engine; Brückentest prüft Schwelle und Auslösung |
| Detailstack/Filter | O führt zurück, □ filtert Aktionen; Hardware: `detail filter=1/0` |
| WYSIWYG/Vorschau | 960×544-Vorschau, UI-Smoke: 8 Kacheln |
| Layout-Tools | Auswahl füllen/leeren, sichern aus Backup (Seite/Taste) |
| Config-Selbstheilung | Doctor meldet Wiederherstellung aus `config-backup.json` |
| PWA-Offline | Dashboard puffert Aktionen in `localStorage`, Chip „n wartend“ |
| Metriken/Features | `GET /api/metrics`, `features[]`, Aktions-`ref` |
| Kompaktstatus | `?compact=1`: 11.462 B statt 15.618 B (73 %), Brückentest |
| Stream Deck | Dynamische Titel aus Karten, ohne Badge-Schlüssel |
| Tastenkürzel | F1/?-Overlay, Strg+S speichert sofort |
| axe/Perf | axe 0 serious/critical; Budgets: 15,3 KB, 5 ms, 319 ms Start, 74 MB RSS |
| Reconnect-Soak | 2 Brücken-Neustarts im 6-s-Lauf, 0 Fehler |
| Verteilung | Winget-/Scoop-Manifeste unter `release/winget` und `release/scoop` |
| Editor-Qualität | Linter, interaktive Vorschau, Snippets, Seiten-Drag; UI-Smoke prüft Vorschau |
| Präflight/Charaktere | `/api/diagnostics`, `preflightLoadout`, Charakterliste im Status |
| PWA-Sicherheit | Session-Cookie statt PIN in URL, Origin-Prüfung, Gastlink 60 min, Brückentest |
| Status-ETag | Zweiter Poll mit `If-None-Match` liefert 304 |
| Auto-Retry | GET wiederholt einmal bei Netzwerkfehler |
| Vita | Verlauf in Diagnose, △-Sortierung, Akku-Automatik ≤ 20 % |
| Hilfe | FAQ-Suche, Was-ist-neu (in E2E/Smoke deaktiviert), Farbenblind-Palette |
| Protokoll/Coverage | `test:protocol` OK; `test:coverage` (c8); CI Node 20/22 |
| Charaktere | Dashboard-Auswahl (4 Optionen), Bridge-Filter, `character`-Aktion; Brückentest |
| Detail-Suche | L1 öffnet IME, filtert Zeilen, leerer Text löscht; Log `detail search=` |
| Status-Cache | letzter Status mit 22 Views nach Neustart geladen |
| Server-MAC | `02:00:00:00:00:01` in `settings.txt` übernommen |
| Seitenwechsel | Wischen, L1/R1, Touch-Pfeile, Goldens aller Seiten |
| Loadout anwenden | `action start code=200`, Fortschritt, Statuszeile |
| Loadout-Details | **□**, Mods/Perks mit Namen, „X Loadout anwenden“ |
| Screenshot | PNG 960×544, PC-Anforderung, Galerie, ZIP-Export, Vergleich |
| Remote | D-Pad/Face-Buttons per Long-Poll |
| Livebild | `screenshot requested stream=1`, 1–4 fps ohne Archivkopie |
| Telemetrie | Akku, RAM, Uptime und WLAN im PC/Doctor |
| Akkuschonmodus | 30 fps und 20-Sekunden-Refresh per Deck-Schalter |
| OLED-Schutz | Dimmung nach 60 s Inaktivität |
| Rear-Touch | Detail-Scroll und Zwei-Finger-Seitenwechsel |
| FPS | 60 im Deck, 51–53 in Dialogen; 30 im Akkuschonmodus |
| C2-12828-1 | nicht aufgetreten |

## Änderungen 3.18.0

- **D2-Tool 1.5.4/API 1.5.0:** HMAC-Signatur, Tool-Suche, neue Ansichten
  (Notizen, Erinnerungen, Queue & API, Digest-Vorschau), Verbindungstest
  liest `/auth/status` und `/queue`.
- **Contract:** **78 Pfade**, inklusive `/search`, `/notes`, `/reminders`,
  `/queue`, `/digest/preview`, `/characters`, `/metrics`, `/audit`, `/logs`,
  `/tokens`, `/changelog`, `/openapi.yaml`.
- **Tests:** Brücke **46/46** inkl. Suchansicht und HMAC-Mock.
- **Vita:** bis zu 40 Ansichten; Statusspeicher angepasst.

### Basis 3.18.0

- **Eigene Icons:** PNG-Upload (max. 512 KB), Speicherung als `item:<id>`,
  Auslieferung über `/api/icon`, Vita-Cache.
- **Galerie:** 160×90-Miniaturen unter `shots/thumbs/`, Listen-Vorschau,
  zweimal **△** im Overlay leert Galerie und Miniaturen.
- **Fingerprint:** `serverFingerprint` in `/api/hello`, `/api/status` und
  `bridge.status()`; Anzeige im Dashboard, About und der Vita-Diagnose.
- **Stream Deck:** Drehregler zeigt Seitenname und Position.
- **Themes:** Crimson, Graphite, Silver; Queue-Chip im Editor.
- **PWA:** CSP und Installationshinweis; NSIS startet die App nach der
  Installation.
- **Vita:** Logo-Splash; Triangle erreicht Galerie/Seiten-Overlay.
- **CI:** manueller `Vita Build`-Workflow für selbst gehostete Runner.

### Basis 3.16.0

- **Logo:** `assets/logo-source.jpg` ist Quelle für App-Icon/ICO, Vita
  LiveArea (icon0, pic0, bg, startup), Stream Deck, NSIS-Header/-Sidebar,
  Renderer-Kopf und den Vita-Einrichtungsbildschirm.
- **Farben:** Logo-Rot `#e11b22`, Schwarz, Graphit und Silber; die
  Standard-Deckpalette nutzt Rot/Silber/Graphit, Grün bleibt semantisch.
- **Remote:** Eingaben aus dem Status-Cache und ältere als 8 s werden
  ignoriert; der Start öffnet dadurch keine Overlays.
- **Hardware-Test:** Seitenwechsel/Galerie mit Wiederholung; `/test/reset`
  setzt die Remote-Sequenz zurück.

### Basis 3.15.0

- **Tasten-Allowlist:** pro Gerät freigegebene Tasten-IDs; HTTP 403 für
  andere Tasten, leere Liste = alle.
- **Seiten umbenennen/sortieren (Vita):** **START** (IME) und **L1/R1**;
  Brücke `rename`/`move`.
- **Galerie-Vorschau:** ausgewähltes PNG als Bild, eigener Cache (3).
- **Delta-Updates:** Blockmap im Feed, in `SHA256SUMS.txt` und der
  Release-Prüfung.
- **Vita3K-Smoke:** 10 Prüfungen, Profil wird automatisch eingerichtet.
- **Status-Polling:** Während einer Aktion fragt die Vita alle 4 s den Status
  ab; Screenshot-Anfragen (30 s TTL) laufen dadurch nicht mehr ab.

### Basis 3.14.0

- **Screenshot-Galerie (Vita):** **SELECT lange drücken**, Liste aus `shots/*.png`,
  **X** sendet erneut, **□** löscht, **O** schließt.
- **Seitenverwaltung (Vita):** **□** neu, **△** löschen, **SELECT**
  duplizieren; Brücke prüft `deckEdit`, max. 8 Seiten.
- **Deck-Editor:** **Strg+A**, **Entf**, Raster-Navigation für 4×2/4×3/5×2.
- **Stream-Deck-Property-Inspector:** lädt Seiten/Tasten über `sendToPlugin`.
- **VPK-Layout:** RW-Segment beginnt bei `0x81120000`, damit die SCE-Daten
  von `vita-elf-create` nicht mit `.rodata`/`.data` überlappen (Absturz bei
  wachsendem Code verhindert).
- **OLED-/Akku-Modus:** 30/60/120 s dimmen, Eingabe weckt und wird beim
  Aufwecken verbraucht; dynamische Bildrate 60/30/15 fps.
- **Buchstaben-Tastatur:** IME-Fallback in der Befehlspalette (START), A–Z,
  LEER, DEL, OK, ABBR.
- **Palette-Verlauf:** letzte fünf Befehle bei leerer Suche oben.
- **Loadout-Kacheln:** rote Punkte für fehlende Items.
- **Rechte:** Schreibaktionen getrennt sperrbar; Geräte-Ablauf 7/30/90 Tage.
- **Screenshot-Upload:** zwei Wiederholungen; **Icon-Cache** max. 120 Dateien.
- **Diagnose:** FPS-Anzeige; **PWA:** Bestätigung und Offline-Hinweis.
- **Loadout-Kacheln mit vier Item-Icons:** 2×2-Raster auf der Vita, echte
  Item-PNGs mit Typ-Icon-Fallback, verkleinert auf 4×3-Seiten.
- **Bridge:** Loadout-Ansicht liefert `icons`, die Vita lädt `item:`-Icons
  im Hintergrund nach.
- **Item-Detailseite** auf der Vita: Perks, Werte, Power, Fundort und
  Wishlist-Status (`GODROLL`/`FAST`/`WUNSCH`) inklusive Treffer-Notiz und
  Quelle; neue Aktion **Item-Details**, Tool-Browser **Als Detail**.
- **Bridge-Ansicht `item:<id>`** über `/item/{id}` mit Cache.
- **Minimodus** aus dem Editor entfernt, weil das Destiny 2 Tool ihn nicht
  mehr anbietet.
- **Befehlspalette** auf der Vita: **L1+R1** oder Aktion **Befehlspalette**,
  freie Suche über die Systemtastatur (IME), unscharfer Filter, Ausführung
  von Seiten, Tasten, Ansichten und Schnellaktionen.
- **Startwert pro Palette-Taste** im Ziel, z. B. `Feld`.
- **Deck-Raster 4×2 / 4×3 / 5×2** mit bis zu 12 Tasten und dynamischen,
  kompakten Kacheln.
- **Tasten verschieben** über Kontextmenü und `/api/deck/move`.
- **Dauerbetrieb:** Auto-Suspend- und OLED-Timer werden alle 5 Sekunden
  zurückgesetzt.
- **Hardware-Test:** bestätigter Neustart, bestätigter Seitenwechsel,
  Screenshot erst nach Seitenprüfung, Brücken-Fallback für R1/L1 und Aktionen.
- **Fernsteuerung:** Quadrat (Loadout-Details, Kontext) und Dreieck (Diagnose)
  wirken auch über die Brücke.
- **Screenshot ohne Hinweis-Overlay**, wenn der PC ihn anfordert.
- **Live-Kacheln** für Postfach, Xûr, Reset, Nightfall, Tresor.
- **Stream-Deck-Feedback** mit Titel/Farbe/Badge und Dial-Unterstützung.
- **PWA-Dashboard** mit Manifest und Service Worker.
- **Seitenwahl**, Benachrichtigungsgruppen, Ruhezeiten, Latenz/Watchdog.
- **Sicheres Connection-Pooling** mit kurzer Keep-Alive-Wiederverwendung.
- **Anzeige & Eingabe:** 150 %, Kontrast, vier Paletten, Rear-Touch-Modus.
- **Benannte Profile**, **Loadout-Vorschau**, **Fault-Test**.
- **Schnellbearbeitung 2.0** mit Icon, Farbe, Ausblenden, Reset und Undo.
- **Benachrichtigungen** mit Zielseite und Stummschaltung pro Kategorie.
- **Vita-UX:** Einstellungen, QR-Kameravorschau, OSK, Aktions-Overlay,
  Offline-Banner, Idle-Uhr, Diagnose-Logs.
- **Adaptives Polling** und **Auto-Loadout-Cooldown**.
- **Tool-Browser** mit Suche, Seltenheit, Power und Icon-Cache.
- **QR-Kopplung** mit PC-QR-Bild und Vita-Kamera-Scan (quirc).
- **Vita-Sprache DE/EN** mit Übersetzungstabelle für Menüs und Dialoge.
- **Lokale Schnellbearbeitung** für Titel und Untertitel mit Overrides.
- **Quadrat** öffnet das Kontextmenü der ausgewählten Taste.
- **PNG-Atlas** mit 23 Deck- und Item-Typ-Icons.
- **Eigene Icon-Packs** aus `assets/vita/icons/`.
- **Optionale TTF** über `assets/vita/font.ttf`.
- **Plugin-System** mit lokalen JavaScript-Dateien und `plugin`-Aktion.
- **Stream-Deck-Plugin** mit eigenem WebSocket-Client und Export.
- **Mehrserver-Profile** mit drei Settings-Dateien und Wechsel im Overlay.
- **Kontextmenü, Hold-to-Confirm und Action-Queue** auf der Vita.
- **Schriftgröße 100/115 %** auf der Vita.
- **Kopplungscode** `vitadeck://pair` in der PC-App.
- **Vita-Benachrichtigungszentrum** mit Glocke, Zähler und Overlay.
- **Aktivitätsprofile** mit Profilseite, Theme und optionalem Auto-Loadout.
- **LAN-Galerie** zum Teilen und Herunterladen von `.vddeck`-Dateien.
- **PC-Tool-Browser** für Händler, Godrolls und Loadouts.
- **Web-Dashboard mit Steuerung:** Deck-Tasten lösen Aktionen aus.
- **Activity-aware Decks** mit `autoPage` und Seiten-Matching.
- **Nutzungs-Heatmap** und **Smart Page**.
- **Deck-Galerie** mit lokalen `.vddeck`-Dateien.
- **`serverMac`** im Config-Payload.

## Bewusst offen

- **Hardware-Verifikation:** **58/58 auf dem finalen 3.41.1-VPK**
  (`98877D09…`): echte Vita, `install true`, Version 3.41.1 im Boot-Log,
  `-AllPages` (`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf
  demselben VPK: **53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette,
  13/13 Screenshots, 0 Fehler, 0 Geräteverluste**. 3.41.0 bleibt als Historie
  (Regression, ersetzt durch 3.41.1).
- **Delta-VPK:** technisch nicht sinnvoll, weil die Vita nur vollständige VPKs
  installiert; ein Delta bräuchte einen eigenen Patcher auf der Konsole.
- **Code-Signatur:** vorbereitet, ohne Zertifikat nicht signiert.
- **Produktiver Update-Server:** Feed und Signaturen werden erzeugt, HTTPS-
  Hosting erfolgt durch den Betreiber.
- **QR-Kamera-Scan:** implementiert; der optische End-to-End-Test mit einem
  realen Bildschirm-QR steht noch aus. Manuelle Eingabe bleibt Fallback.
- **Sprache:** Die Vita-Oberfläche ist DE/EN; Deck-Inhalte und dynamische
  Tool-Texte bleiben in der Sprache der PC-Konfiguration.
- **Plugin-System und Stream-Deck-Plugin:** umgesetzt; Stream-Deck-Plugin ist
  ohne Elgato-Hardware nur statisch geprüft.
- **Hardware-Matrix:** PSTV, 3.65, PCH-1000/2000 und physische L/R-Tasten sind
  skriptseitig vorbereitet, auf 3.60 aber nicht physisch geprüft.
- **24-Stunden-Soak:** Der 10-Minuten-Soak lief fehlerfrei; ein voller
  24-Stunden-Lauf ist extern.
- **24-h-Soak:** Harness vorhanden (`npm run test:soak`), aber nicht über 24 h
  ausgeführt.
- **Bungie-Login/API-Key:** Im Tool nicht konfiguriert; Live-Daten sind deshalb
  teilweise leer.

## Reproduzierbare Befehle

```powershell
npm run test
npm run test:ops
npm run build:vita:release
npm run verify:vpk
npm run verify:repro
npm run health:score -- --skip-network
npm run smoke:ui
npm run test:e2e
npm run test:hardware -- -AllPages
npm run test:hardware:all
npm run dist
npm run verify:release
```
