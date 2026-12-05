# Roadmap und offene Punkte

Stand: 3.41.1 (28.11.2026)

## In 3.41.1 erledigt

| Bereich | Funktion |
|---|---|
| Regression 3.41.0 | Der Inline-Wait im Zeichenpfad (`vita2d_wait_rendering_done` in `preview_free()`) verlängerte Frames so stark, dass schnelle Remote-Eingaben verloren gingen („Galerie-Mehrfachauswahl fehlgeschlagen“); 3.41.1 ersetzt 3.41.0 |
| Fix A2 (Texturen) | `preview_free()` merkt Texturen nur noch vor; Deferred-Free-Liste (max. 32) wird **einmal pro Frame** in `ui_present()` nach `swap_buffers` mit einem Wait abgearbeitet. Kein Inline-Wait, keine explizite Freigabe beim Galerie-Schließen/Löschen; Cache bleibt größenbegrenzt, Freigabe beim Beenden |
| Remote-Eingaben | Ringpuffer (8) im Shared-State statt Einzel-Slot; Worker schreibt jede neue `remote_id`; UI entnimmt bis zu 8 pro Frame **unter Lock in ein lokales Array**, gibt das Lock frei und wendet erst dann `handle_pad`/`handle_touch` an (kein Deadlock); `remote_min_at` verwirft Eingaben aus einer früheren Sitzung (`remote stale pre-boot`) |
| Robustheit | Worker-Watchdog (eigener Thread, 12 s, schließt den Socket hart, `worker-status-watchdog`); UI-Heartbeat `ui-phase.txt` (~1/s mit Frame-Zähler); Request-Phasen `worker-status-send/-recv/-done/-timeout`; Icon-Timeout 12 s → **4 s** |
| Testwerkzeuge | `tools/vita-soak.ps1`, `tools/vita-outage-test.ps1`; `tools/vita3k-test-server.js` `/test/reset` leert `remoteQueue`/`remoteQueues`/`remoteRequests`; Testdeck-Retention 100 gegen den `deleted=1`-Flake |
| Verifikation | Galerie-Stress **10× Öffnen/Schließen bei 24 Aufnahmen** + **5× Markieren/Löschen mit Nachlegen** (`deleted=2`); **3× `-AllPages` 58/58**; 10-Minuten-Soak **107 Runden, 107 Seitenwechsel, 26× Galerie, 26× Palette, 26/26 Screenshots, 0 Fehler, 0 Geräteverluste**; Ausfall-Test (Server 30 s aus) OK, `queue-overflow: 0`, `remote-stale: 0` |
| Tests | Syntax **67/67**, Brücke **94/94**, Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**, Playwright **8/8** |
| Hardware | **58/58 auf dem finalen 3.41.1-VPK** (`98877D09…`, echte Vita, `install true`, `-AllPages`, `build/hardware/v411-final.txt`, Exit 0); 5-Minuten-Soak: 53 Runden, 53 Seitenwechsel OK, 0 Fehler, 0 Geräteverluste. 3.41.0 bleibt als Historie (Regression, ersetzt) |
| Grenzen | Ursache des früheren Freezes nicht bis zum Fault-PC bewiesen (kein Exception-Handler im SDK); behoben sind die nachweisbaren Auslöser, der Watchdog verhindert künftige Endlos-Blocks; `ui-phase.txt`/`phase.txt` bleiben als Diagnose im Build |
| Offen | sporadischer `screenshot upload code=-2` (Retry greift, kein Crash), Hardware-Matrix, Code-Signatur/HTTPS-Hosting, `runtime: 'node'` als Vertrauensgrenze, Delta-VPK |

## In 3.41.0 erledigt (ersetzt durch 3.41.1)

| Bereich | Funktion |
|---|---|
| Galerie-Hänger | `preview_free()` wartet mit `vita2d_wait_rendering_done()`, bevor eine Cache-Textur freigegeben wird (auch Item-Icons); `ui_clear_previews()` gibt beim Galerie-Schließen (Circle, Touch außerhalb) sowie nach Löschen/Leeren alle Screenshot-Texturen frei; `ui_fini` wartet ebenfalls. Ursache: Texturfreigabe, während die GPU sie im vorherigen Frame noch las – bis zum System-Lockup. Kein Heap-Leck (frei konstant 226.492.416 Byte), kein Config-Pfad |
| Absturzdiagnose | `phase.txt` (überschreibend, max. alle 200 ms, mit `heap`, `page`, `mode`), `phase-prev` als erste Zeile in `boot.log`/`crash-info.txt`, Heap-Zeile alle ~10 s, Log-Rotation nach `boot-part1.log` |
| Soak-Werkzeug | `tools/vita-soak.ps1`: Seitenwechsel, Galerie, Palette, Screenshot; erkennt Geräteverlust, wartet auf Rückkehr, sichert Logs per FTP, schreibt Report nach `build/soak/` |
| Verifikation | Soak 12 min: **725 s, 108 Runden, 108 Seitenwechsel OK, 27× Galerie, 27× Palette, 27/27 Screenshots, 0 Fehler, 0 Geräteverluste** (`build/soak/soak-20261128-081444.txt`); hängende Sequenz 10× mit 24 Aufnahmen durchgelaufen |
| Tests | Vita-Build Exit 0, Syntax **67/67**, Brücke **94/94**, Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**, Playwright **8/8** |
| Hardware | **58/58 zuletzt auf 3.40.0**; 3.41.0 enthält den Galerie-Fix, Verifikation auf dem Release-VPK läuft – **keine** 58/58-Behauptung für 3.41.0 |
| Grenzen | `maxblock` bleibt 0, weil diese VitaSDK-Version die Funktion nicht deklariert; `phase.txt` nennt nur den freien User-Speicher |
| Offen | sporadischer `screenshot upload code=-2` (Retry greift, kein Crash), Hardware-Matrix, Code-Signatur/HTTPS-Hosting, `runtime: 'node'` als Vertrauensgrenze, Delta-VPK |

## In 3.40.0 erledigt

| Bereich | Funktion |
|---|---|
| Plugin-Permission | neue, separat zu bestätigende `network-private` für Loopback/private Netze und lokale Namen; setzt `network` voraus; Link-Local, Multicast und reservierte Netze bleiben immer gesperrt |
| Plugin-`ctx.fetch` | nutzt `electron/net-policy.js` (`resolveTarget` + `pinnedRequest`): ein DNS-Lookup, Prüfung **aller** Records, IP-Pinning, `Host`/SNI hostnamenbasiert, `agent: false`; `Host`-Header aus Plugin-Optionen verworfen; URLs mit Zugangsdaten abgelehnt; Redirects weiterhin manuell (3xx an das Plugin) |
| Antwortgrenze | 1 MB mit explizitem Fehler „Antwort ist zu groß (max. 1 MB)“ statt stillem Kürzen; Webhook-Pfad bleibt bei 64 KiB (Body wird verworfen, `pinnedRequest` liefert additiv `truncated`) |
| Consent/Capabilities | `config-store.js` führt `network-private` in der Konsens-Rechte-Liste (sonst würde die Zustimmung beim Speichern verworfen); `plugin-host.js` kennt die Capability; neues Recht löst erneute Zustimmung aus |
| Verhaltensänderung | Plugins mit nur `network`, die lokale Dienste ansprachen (Brücke, OBS, Router, Vitacompanion), erhalten einen Fehler mit Hinweis auf `network-private`; reine Internet-Ziele unverändert |
| Tests | Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**, Brücke **94/94**, net-policy **10 Gruppen**, Playwright **8/8**, I18N **334/599** (0 offen), Syntax **67/67** |
| Hardware | **58/58 auf 3.40.0** (echte Vita, `install true`, Version 3.40.0 im Boot-Log, `-AllPages`, `build/hardware/v400-retry2.txt`, Exit 0), inkl. Galerie und Screenshot-Upload; Vita war zwischenzeitlich offline (Absturz), Lauf nach Rückkehr vollständig beendet; keine Vita-Änderungen, 3.39.0 bleibt als Historie |
| Grenzen | Policy gilt für die QuickJS-Sandbox; `runtime: 'node'` (signiert+vertraut) hat vollen Node-Zugriff und umgeht `ctx.fetch`-Pinning; kein Zertifikats-Pinning; lokaler Proxy/manipulierte Hosts-Datei außerhalb der Anwendung; Delta-VPK bleibt nicht sinnvoll |

## In 3.39.0 erledigt

| Bereich | Funktion |
|---|---|
| Deck-Backup-Modul | `electron/deck-backup.js` kapselt Kodieren/Dekodieren (AES-256-GCM und Klartext-Fallback), Dateinamen und Retention; `main.js` nutzt es, Verhalten und Dateiformat unverändert |
| Backup-E2E | `tests/e2e/deck-backup.spec.js` (3 Tests, echter Electron + Preload-IPC): verschlüsselt anlegen, Datei ohne `"pages"` prüfen, lesen, Deck ändern, wiederherstellen, Config zurückschreiben; Manipulation/Müll/Traversal ohne Absturz; Klartext-Modus und Retention |
| Backup-Grenzen | falscher/fehlender Schlüssel, gekipptes Byte im Ciphertext (GCM-Auth-Tag), Passwort-Snapshots (`vitadeck-config-secure`), kaputtes/leeres/fremdes JSON und Pfad-Traversal werden abgelehnt – dokumentiert in `docs/BACKUP.md` |
| Tests | Deck-Backup **24/24**, Brücke **94/94**, Secure-Config **OK**, Playwright **8/8** (3 neue), Syntax **66/66** |
| Hardware | **58/58 auf 3.39.0** (echte Vita, `install true`, `-AllPages`, `build/hardware/v390.txt`, Exit 0), inkl. Galerie und Screenshot-Upload; 3.39.0-VPK `C7C121BD…`; keine Vita-Änderungen, 3.38.0 bleibt als Historie |

## In 3.38.0 erledigt

| Bereich | Funktion |
|---|---|
| Audit-Format | `audit-chain.json` Format **v2** (`{ version, entries, checkpoint }`), weiterhin atomar geschrieben (temp + rename); v1-Arrays bleiben lesbar und werden beim nächsten Append migriert |
| Checkpoint | `count`, kumuliertes `dropped`, `firstHash`, `firstPrevHash`, `at`, `anchor` (SHA-256 über canonical JSON) und `mac` (HMAC-SHA256 mit eigenem, über `safeStorage` geschütztem `audit-key.bin`; ohne `safeStorage` bleibt `mac` leer) |
| Erkennung | Kürzung des Anfangs, Austausch des Anfangs – auch mit selbstkonsistent neu berechneten Hashes –, nachträglich abgeschnittenes Ende (`count`-Abgleich) und manipulierter Anker/MAC (`reason: checkpoint` / `checkpoint-mac`); `trimmed`/`dropped` überleben Neustarts |
| Status/Export | `auditStatus()` zusätzlich mit `anchored` (`hmac`/`hash`/`none`), `dropped`, `checkpointAt`, `macVerified`; `audit:export` enthält `audit: { status, checkpoint, entries }` (nur Hashes/Metadaten) |
| Grenzen | ohne Schlüssel ist Kette + Checkpoint konsistent neu berechenbar; mit `safeStorage`-Schlüssel gilt die Grenze des Benutzerkontos; auf fremden Rechnern `anchored: "hash"`, `macVerified: false`, Kette weiter prüfbar; v1-Vergangenheit nicht beweisbar (Migration verankert ab jetzt, `dropped: 0`) – dokumentiert in `docs/AUDIT.md` |
| Tests | Audit-Checkpoint **12/12**, Brücke **94/94**, Ops **37 OK**, Syntax **64/64**; adversarial **9/9** (Trim-Persistenz, Anfang löschen/fälschen, MAC kippen, ohne Schlüssel, Ende abschneiden, v2 ohne Checkpoint → `corrupt`) |
| Hardware | **58/58 auf 3.38.0** (echte Vita, `-AllPages`, `build/hardware/v380.txt`, Exit 0), inkl. Galerie und Screenshot-Upload; 3.38.0-VPK `BA5B9100…` mit `install true` installiert; keine Vita-Änderungen gegenüber 3.37.0, 3.37.0 bleibt als Historie |

## In 3.37.0 erledigt

| Bereich | Funktion |
|---|---|
| Geräterechte | `POST /api/remote` nutzt dieselbe Autorisierung wie `/api/devices/remote`: Zielprüfung (ohne `manageDevices` nur das eigene Gerät), danach die Allowlist des Aufrufers **und jedes** Zielgeräts; `body.deviceId` wird geprüft |
| Roh-Masken | Bei gesetzter Button-Allowlist nur noch **L1/R1** (Seitenwechsel); **Touch gesperrt**, weil Koordinaten nicht auf erlaubte Button-IDs abbildbar sind; Verstoß lehnt die gesamte Anfrage ab (kein Teilversand bei `all`/Gruppen) und nennt das Gerät |
| Verhaltensänderung | Gekoppeltes Gerät ohne `deviceId` steuert **sich selbst** statt in die globale Queue; PIN-Aufrufer (Dashboard, Stream-Deck-Plugin, Hardware-Test) bleiben unverändert bei der globalen Queue |
| PIN-Admin | Ein ausdrücklich angesprochenes Zielgerät mit eigener Allowlist wird abgelehnt, unabhängig vom Aufrufer; der Admin kann die Rechte ändern |
| Tests | Brücke **94/94** (neu: 8 Fälle zu Remote-Masken, Fremdziel, Touch, Ziel-Allowlist, PIN-Regression), net-policy **10 Gruppen**, Consent **11/11**, Sandbox **10/10**; `X` mit Allowlist blockiert, `L1`/`R1` erlaubt, Touch blockiert, ohne Allowlist unverändert erlaubt |
| Hardware | **58/58 auf 3.37.0** (echte Vita, `-AllPages`, `build/hardware/v370.txt`, Exit 0), inkl. Galerie und Screenshot-Upload; PIN-Remote-Pfade bestätigt; Vita-Quellen unverändert gegenüber 3.36.0, 3.37.0-VPK `E8574BD2…` mit `install true` installiert |

## In 3.36.0 erledigt

| Bereich | Funktion |
|---|---|
| Webhook-SSRF | `electron/net-policy.js`: DNS pro Hop genau **einmal** auflösen, **alle** Records prüfen, Verbindung an die geprüfte Adresse **pinnen** (Lookup nur für gepinnten Hostnamen und gepinnte Adresse); `Host`-Header, TLS-SNI und Zertifikatsprüfung bleiben hostnamebasiert, `agent: false` |
| Redirects | jeder Hop (301/302/303/307/308) wird erneut aufgelöst und erneut gepinnt, maximal drei Weiterleitungen |
| Lokale Namen | `localhost`, `*.localhost`, `*.local`, `*.internal`, `*.home.arpa` ohne Opt-in blockiert; `ui.webhookAllowPrivate` lockert nur Loopback/private, nie Link-Local/Multicast |
| Adresslogik | IPv4/IPv6, IPv4-mapped, NAT64, 6to4, Multicast und reservierte Netze unverändert, jetzt in `net-policy.js`, aus `bridge.js` re-exportiert |
| Tests | `net-policy` 10 Gruppen, Brücke 93/93, Plugin-Sandbox 10/10, Consent 11/11, Playwright 5/5, I18N 334/597 (0 offen), Syntax 63/63; adversarial: Rebinding-Simulation mit genau einem Lookup, blockierter Redirect auf `169.254.169.254` |
| Hardware | 3.36.0 auf echter Vita: **58/58** (`-AllPages`, `build/hardware/v360.txt`, Exit 0), inkl. Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload; Vita-Quellen unverändert gegenüber 3.35.0, VPK mit Versionskennung 3.36.0 |

## In 3.35.0 erledigt

| Bereich | Funktion |
|---|---|
| Plugin-Consent | Berechtigungs-Zustimmung für `network`/`files`/`bridge`: ohne Zustimmung `blocked` mit `pendingPermissions`; Dialog mit Checkbox je Recht, Teil-Zustimmung `granted = erlaubt ∩ deklariert`, abgelehnte Rechte „abgelehnt" und im Runner gesperrt |
| Erneute Frage | neues deklariertes Recht oder – nur unsigniert – geänderter `moduleHash`; signiert+vertraut ohne erneute Frage; Stale fail-closed mit `consentPreviousPermissions` für die Vorbelegung |
| Record/IPC | `ui.pluginConsent` (`permissions`, `declared`, `at`, `moduleHash`, `publisher`), Host-Validierung gegen deklarierte Rechte, Uninstall löscht den Record; `plugins:setConsent(id, permissions)`; `list()`/`logs()` mit `grantedPermissions`, `pendingPermissions`, `consentDenied`, `consentPreviousPermissions`, `consentRequired`, `consentStale`, `consentAt` |
| UI | Rechte-Badges (erlaubt/offen/abgelehnt), Block „Berechtigungen offen", Dialog mit `role="dialog"`, Fokus-Falle, Escape, Fokus-Rückgabe, Vorbelegung, „Erlauben"/„Ablehnen"; Katalog öffnet den Dialog nach der Installation |
| Sicherheit | Consent entscheidet über Capabilities; Isolation bleibt QuickJS/Prozess-Trennung, Sicherheitsmodell unverändert |
| Tests | Consent 11/11, Plugin-Sandbox 10/10, Brücke 93/93, Playwright 5/5 (neu `tests/e2e/consent.spec.js`), I18N 334/597 (0 offen), Syntax 61/61, UI-Smoke OK, Config-Migration/Secure-Config OK |
| Hardware | 3.35.0 auf echter Vita: **58/58** (`-AllPages`, `build/hardware/v350.txt`, Exit 0); Vita-Quellen unverändert, VPK mit Versionskennung 3.35.0 (Historie) |

## In 3.34.0 erledigt

| Bereich | Funktion |
|---|---|
| Plugin-Isolation | QuickJS-WASM-Sandbox für unsignierte/untrusted Plugins: keine V8-/Node-Objekte, Host nur per JSON-RPC, 16 MB Heap, 512 KB Stack, 5 s Interrupt, Watchdog; Runtime `quickjs` oder `node` |
| Runtime-Politik | `node` nur signiert+vertraut; unsigniert/untrusted immer QuickJS, kein stiller Node-Fallback; `runtime` nur im kanonischen Manifest, wenn gesetzt |
| Permissions | `network`/`files`/`bridge` zentral im Runner; `ctx.fetch` HTTP(S) 1 MB/5 s, `ctx.files` realpath-geschützt 1 MB, `ctx.bridge.get` GET+Allowlist, `ctx.action` max. 4 Ebenen |
| Plugin-API | v2 `async (ctx, payload)`; `list()`/`logs()` mit `runtime`, `sandbox`, `memoryLimit`, `lastError` |
| Tests | Brücke 93/93, Plugin-Sandbox 10/10, Stream-Deck-Plugin OK, UI-Smoke OK, Syntax 60/60; I18N/Parser/Ops unverändert |
| Hardware | 3.34.0 auf echter Vita: **58/58** (`-AllPages`, `build/hardware/v340.txt`, Exit 0); Vita-Quellen unverändert gegenüber 3.33.1 |

## In 3.33.1 erledigt

| Bereich | Funktion |
|---|---|
| Vita-Galerie | Keyhandler-Reihenfolge: SELECT/□/✕/○ vor L1/R1/L2; Diashow stoppt nur über L2/○ |
| Screenshot-Upload | `MAX_SCREENSHOT_BYTES` (2 MiB), sauberes HTTP 413, letzter Screenshot bleibt erhalten; Brückentest |
| Vita-HTTP | Globaler Mutex entfernt; Uploads blockieren keine Remote-Eingaben/Statusabrufe mehr; Zeitlimits folgen dem Aufruf |
| Hardware | 3.33.1 auf echter Vita: **58/58** Prüfungen bestanden (inkl. Galerie und Screenshot-Upload) |

## In 3.33.0 erledigt

| Bereich | Funktion |
|---|---|
| Multi-Vita | Remote-Queue je Gerät, Gerätegruppen, Ziele Gerät/Gruppe/Alle, globaler Fallback, Status je Gerät |
| Webhooks | Queue (100) mit 3 Versuchen/Backoff, Dead-Letter (100), HMAC+Timestamp, verschlüsseltes/redigiertes Secret, SSRF-Schutz, optionale Persistenz |
| Plugins | Prozess-Isolation, Permissions `network`/`files`/`bridge`, Ed25519+`moduleHash`, Trust-Store, signed+trusted by default, Katalog atomar mit Rollback |
| Deck-Merge | Drei-Wege-Merge, `previewHash`, Konfliktliste, `onlyPages` |
| Editor | Tasten-Gesundheit und Laufzeit-Heatmap |
| Stream Deck | Dynamische Bilder/Badges/Cooldown, Multi-Actions (8 Schritte, 30 s), Dial, Aktivitätsseiten |
| Windows | JumpList, Taskbar-Fortschritt, Benachrichtigungs-Klick |
| OBS | obs-websocket v5 mit Szenen-Mapping je Aktivität |
| PWA | Share-Ziel für geteilte Texte/Links |
| Vita | Gesten-Schalter, Seiten-Hintergründe, Galerie-Sortierung/Diashow, Farbenblind, Schrift 100/115/130 %, RAM/VRAM, Screenshot-Rahmen-Fix |
| Betrieb | Audit-Hashkette, Log-Rotation, Crash-Watchdog, eindeutiges Smoke-Profil, SBOM/Lizenzen/Audit, `verify:repro`, `health:score` |
| Security | P1-VM-/Plugin-Vertrauen, Bridge- und Webhook-SSRF, Geräte-Rechte, Katalog, CSV, Portable-Hash |

**Grenze der Plugin-Isolation:** Für unsignierte und nicht vertraute Plugins
liefert die QuickJS-WASM-Isolate die Vertraulichkeitsgrenze gegen bösartigen
Plugin-Code: keine V8-/Node-Objekte, nur JSON-RPC zum Host. `runtime: 'node'`
verlässt diese Grenze bewusst und ist ausschließlich für signierte **und**
vertraute Plugins erlaubt; dort bleiben Signatur, `moduleHash` und der
Trust-Store die eigentliche Vertrauensprüfung. Die Prozess-Isolation bleibt
für Verfügbarkeit und hartes Beenden zuständig. **Consent** (3.35.0) entscheidet
zusätzlich, welche deklarierten Capabilities ein Plugin überhaupt erhält; er
ersetzt weder Isolate noch Signatur/Trust.

## Restrisiken (bewusst offen)

| Risiko | Stand | Einordnung |
|---|---|---|
| Plugin-`ctx.fetch` ohne Adressprüfung | erledigt | In 3.40.0: `ctx.fetch` nutzt `electron/net-policy.js` (ein Lookup, alle Records geprüft, IP-Pinning, `Host`/SNI hostnamenbasiert, `agent: false`); `network` nur öffentlich, `network-private` als eigenes Opt-in, Link-Local/Multicast/reserviert immer gesperrt; 1-MB-Fehler statt Kürzung; Grenzen in `docs/NETWORK-SECURITY.md` |
| Audit-Trim-Checkpoint | erledigt | In 3.38.0: Format v2 mit persistentem Checkpoint (`count`, `dropped`, `firstHash`, `firstPrevHash`, `at`, `anchor`, `mac`); erkennt Kürzung/Austausch des Anfangs, abgeschnittenes Ende, manipulierten Anker/MAC; `trimmed`/`dropped` überleben Neustarts; Grenzen in `docs/AUDIT.md` |
| Deck-Backup-E2E | erledigt | In 3.39.0: `electron/deck-backup.js` kapselt Kodieren/Dekodieren, Dateinamen und Retention; `tests/e2e/deck-backup.spec.js` prüft mit echtem Electron + Preload-IPC Anlegen, Lesen, Wiederherstellen, Manipulation, Traversal, Klartext-Modus und Retention; Grenzen in `docs/BACKUP.md` |
| Hardware-Matrix | offen | PSTV, 3.65, PCH-1000/2000 und physische L/R-Tasten sind skriptseitig vorbereitet, auf 3.60 aber nicht physisch geprüft |
| Code-Signatur/HTTPS-Hosting | offen | Code-Signatur vorbereitet, ohne Zertifikat nicht signiert; Feed und Signaturen werden erzeugt, HTTPS-Hosting erfolgt durch den Betreiber |
| Plugin-Isolation-Grenzen | bewusst | QuickJS liefert die Vertraulichkeitsgrenze gegen bösartigen Code; `runtime: 'node'` bleibt die Vertrauensgrenze (Signatur/Trust, keine Vertraulichkeit) |

**Plugin-`ctx.fetch` ohne Adressprüfung ist mit 3.40.0 geschlossen**
(gleiche Policy wie Webhooks: ein DNS-Lookup, Prüfung aller Records,
IP-Pinning, `Host`/SNI hostnamenbasiert; `network-private` als eigenes Opt-in,
Link-Local/Multicast/reserviert immer gesperrt; 1-MB-Fehler statt Kürzung).
Ehrliche Grenzen bleiben: Die Policy gilt für die QuickJS-Sandbox, ein
signiertes und vertrautes Node-Plugin (`runtime: 'node'`) hat vollen
Node-Zugriff; es gibt kein Zertifikats-Pinning; ein lokaler transparenter Proxy
oder eine manipulierte Hosts-Datei liegt außerhalb der Anwendung; Delta-VPK
bleibt nicht sinnvoll.

**Remote-Raw-Masken vs. Button-Allowlist ist mit 3.37.0 geschlossen**
(`/api/remote` prüft Ziel und Allowlist wie `/api/devices/remote`, Roh-Masken
nur noch L1/R1, Touch gesperrt, kein Teilversand).

**Audit-Trim-Checkpoint ist mit 3.38.0 geschlossen** (persistenter Checkpoint
im Format v2, Anker-Hash plus HMAC, `trimmed`/`dropped` überleben Neustarts).
Ehrliche Grenzen bleiben: ohne Schlüssel ist die Kette samt Checkpoint
konsistent neu berechenbar; mit `safeStorage`-Schlüssel gilt die Grenze des
Benutzerkontos; auf fremden Rechnern ist der MAC nicht prüfbar, die Kette
bleibt hash-verankert prüfbar; die v1-Vergangenheit ist nicht beweisbar.

**Deck-Backup-E2E ist mit 3.39.0 geschlossen**: automatische Sicherungen
werden als Modul (`electron/deck-backup.js`) getestet und über die echte
Preload-IPC angelegt, gelesen und wiederhergestellt. Ehrliche Grenzen bleiben:
Die automatische Sicherung ist maschinengebunden, der Klartext-Fallback ohne
`safeStorage`-Schlüssel ist bewusst, es gibt keinen Schutz gegen Malware im
selben Benutzerkonto, und `.vddeck` schützt Integrität/Herkunft, nicht
Vertraulichkeit. Details: `docs/BACKUP.md`.

**DNS-Rebinding bei Webhooks ist mit 3.36.0 geschlossen** (Einmal-Auflösung
pro Hop, Prüfung aller Records, IP-Pinning inklusive Redirects). Ehrliche
Restgrenzen bleiben: Ein Angreifer, der DNS kontrolliert und auf eine echte
öffentliche IP zeigt, betreibt kein SSRF; OS-Resolver-Cache und Hosts-Datei
beeinflussen die eine Auflösung, die Verbindung bleibt aber daran gebunden;
es gibt kein Zertifikats-Pinning; ein lokaler, transparenter Proxy liegt
außerhalb der Bridge.

## In 3.32.0 erledigt

| Bereich | Funktion |
|---|---|
| Automation | 2.0 mit Zeitfenster, Aktivitätsfilter, Mehrfach-Aktionen, Snooze, Trockenlauf und Historie |
| Betrieb | Audit-Export JSON/CSV, OpenAPI `/openapi.json`, Doku `/docs`, PWA-Schnellaktionen |
| Editor | Lint-Autofix, Canvas-Miniaturen im Deck-Verlauf, Tasten-Heatmap |
| Vita | Farbenblind-Palette, Schrift 100/115/130 %, RAM/VRAM-Telemetrie, Toast-Verlauf, Galerie-Favoriten, Pixelshift |
| Plugins | Manager mit enable/disable/reload/logs/permissions; deaktivierte Plugins laden keinen Code |
| Backups | AES-256-GCM-Snapshots, Retention, Vorschau, `.vddeck` mit SHA-256/Ed25519 |
| Updates | Portable-Update mit Rollback und erneuter SHA-512-Prüfung |
| Stream Deck | Multi-Actions (8 Schritte), Dial-Seitenwechsel, Aktivitätsseiten |
| Sicherheit | Gast-Redaktion, CSV-Injection-Schutz, Custom-Op-Allowlist, Portable-Hash |
| Stabilität | Screenshot-Erzeugung/-Upload aus dem UI-Thread verlagert; Inputs bleiben erhalten |

## Betriebsprüfung (Ops, QA)

| Bereich | Funktion |
|---|---|
| Abhängigkeiten | `npm run audit:deps` (Produktion, High), `npm run licenses` → `build/licenses.json`/`.md`, `npm run sbom` → `build/sbom.cdx.json` |
| Health-Score | `npm run health:score -- --url http://127.0.0.1:7374 --pin <PIN>` bewertet Tool, Vita, Fehlerrate, Queue und Speicher (0–100, JSON/Markdown); `--skip-network` nutzt eine Fixture |
| Reproduzierbarkeit | `npm run verify:repro` baut das VPK zweimal mit `-SkipAssets` und vergleicht SHA-256; nur lokal oder per `workflow_dispatch` |
| CI | Quality-Job mit Syntaxprüfung, Lizenzen, SBOM und Audit-Artefakt; Node-20/22-Matrix bleibt |
| Tests | `npm run test:ops` prüft Skripte, Berichte und Workflow-Dateien |

Stand 3.37.0: `npm audit --omit=dev --audit-level=high` meldet **0 Schwachstellen** (Abhängigkeiten gegenüber 3.36.0 unverändert); der CI-Schritt bleibt nicht blockierend und legt `build/audit.json` als Artefakt ab.

## In 3.31.0 erledigt

| Bereich | Funktion |
|---|---|
| Vita | Toast-Verlauf (`△`), Galerie-Favoriten (`START`), OLED-Pixelshift alle 30 min |
| Tests | Hardware 58/58 auf 3.31.0, Playwright 4/4, UI-Smoke |

## In 3.24.0 erledigt

| Bereich | Funktion |
|---|---|
| Charaktere | Umschaltung im Dashboard, Filter für Loadouts/Status |
| Vita | Deck-Aktion `character`, Detail-Suche per L1 + Systemtastatur |
| API | `activeCharacter`, Charakterliste, `POST /api/character`-Grundlage |
| Tests | Brücke 57/57, UI-Smoke mit Charakterauswahl |

## In 3.23.0 erledigt

| Bereich | Funktion |
|---|---|
| Editor | Deck-Linter, interaktive Vorschau, Tasten-Snippets, Seiten-Drag |
| Spiel | Charaktere, Loadout-Preflight, Xûr-Countdown, Offline-Cache |
| Sicherheit | PWA-Sitzung, Gastlink, Origin-Schutz, Geräte-Abmeldung |
| API | ETag/304, Diagnose-Endpunkt, Auto-Retry, Protokolltest |
| Vita | Aktionsverlauf, Detail-Sortierung, Akku-Automatik |
| PC | Farbenblind-Palette, FAQ-Suche, Was-ist-neu |
| CI | Coverage, Node-20/22-Matrix |

## In 3.22.0 erledigt

| Bereich | Funktion |
|---|---|
| Benachrichtigungen | Regel-Editor (Metrik, Schwelle, Cooldown) für Windows + Vita |
| Vita | Detailstack (O zurück), Aktionsfilter (□), WYSIWYG-Vorschau |
| Editor | Auswahl füllen/leeren, Seite/Taste aus Sicherung |
| Robustheit | Config-Selbstheilung, Fehlerhilfe, Korrelations-ID |
| PWA | Offline-Warteschlange für Aktionen |
| API | `/api/metrics`, Feature-Liste, `?compact=1` (74 %) |
| Stream Deck | Dynamische Titel aus Poststelle/Checkliste/Xûr |
| Qualität | axe-Test, Leistungsbudgets, Reconnect-Soak, Winget/Scoop |

## In 3.21.0 erledigt

| Bereich | Funktion |
|---|---|
| Vita | Offline-Aktionswarteschlange (8 Plätze, 3 Versuche, Diagnose-Zähler) |
| PWA | D-Pad und Tasten im Dashboard, `POST /api/remote` |
| API | OpenAPI-Abgleich, Doctor-Meldung, `test:openapi` mit Mock |
| Editor | Mehrfach-Drag (verschieben/duplizieren), Seitenvorlagen, Einzel-Export |
| PC | Tageslicht-Theme, Endpunkt-Latenzen im Doctor, Fokus/A11y |
| Stream Deck | Aktion „Vita-Seite wechseln“ (Ziel 1–8) |
| Tests | CI mit Playwright, nächtlicher Soak, visuelle Regression |

## In 3.20.0 erledigt

| Bereich | Funktion |
|---|---|
| Vita | Galerie-Wischen, Mehrfachauswahl (`SELECT`), Löschen markierter (`□`) |
| Vita | Seiten-Overlay mit Miniaturraster je Seite |
| PC | Strg+Ziehen dupliziert Tasten, Workflow-Parameter als Formular |
| EN | 498 Übersetzungen für Labels, Toasts, Dialoge und dynamische Meldungen |
| Tests | Playwright-Pairing/Rechte (2/2), I18N-Test, Hardware 57/57 |
| Geräte | Gekoppelte Vita erscheint sofort in der Liste (Event + Polling) |

## In 3.19.0 erledigt

| Bereich | Funktion |
|---|---|
| Vita | Zeilenaktionen im Detail (Checkliste/Erinnerungen), Detail-Cursor, IME-Anlegen |
| Vita | Cooldown je Taste, Befehls-Palette mit R1-Filter, Seiten-Fade |
| PC | Icon-Bibliothek (Liste/Löschen), Vorlagen-Galerie, Geräte-Audit, Live-Seite je Gerät |
| Updates | Release-Notes in `latest.yml`, Fortschritt mit MB/KB/s |
| PWA | Service Worker cached Dashboard/Hülle für Offline-Neuladen |
| Tests | Playwright-E2E (`npm run test:e2e`), Status-Budget, Hardware 55/55 |

## In 3.18.0 erledigt

| Bereich | Funktion |
|---|---|
| D2-API | HMAC-Signatur, Tool-Suche, Notizen, Erinnerungen, Queue, Digest |
| Sicherheit | Optionales Signieren bei `requireLanHmac`, Verbindungstest signiert |
| Test | Contract 78 Pfade, HMAC-Mock, Suchansicht |

## In 3.17.0 erledigt

| Bereich | Funktion |
|---|---|
| Vita | Galerie-Miniaturen, Galerie leeren (△△), Logo-Splash |
| PC | Eigene Tasten-Icons per PNG, About-Karte, Queue-Chip, Marken-Themes |
| Sicherheit | Server-Fingerprint in Dashboard/Vita-Diagnose |
| Stream Deck | Drehregler zeigt Seitenname und Position |
| PWA | CSP und Installationshinweis; NSIS startet die App |
| CI | Manueller Vita-Build-Workflow |

## In 3.16.0 erledigt

| Bereich | Funktion |
|---|---|
| Marke | Logo als App-, LiveArea-, Installer-, Stream-Deck- und In-App-Logo |
| Farben | Logo-Rot `#e11b22`, Schwarz/Graphit/Silber, neue Standard-Deckpalette |
| Stabilität | Veraltete Remote-Eingaben (Cache/8 s) werden ignoriert |
| Tests | Seiten-/Galerie-Wiederholung, Reset der Remote-Sequenz |

## In 3.15.0 erledigt

| Bereich | Funktion |
|---|---|
| Rechte | **Tasten-Allowlist** pro Gerät (HTTP 403 für andere Tasten) |
| Vita | **Seiten umbenennen** (START/IME) und **verschieben** (L1/R1) |
| Vita | **Galerie-Vorschau** der ausgewählten Aufnahme |
| Updates | **Delta-Updates** über die NSIS-Blockmap im signierten Feed |
| Tests | Vita3K-Smoke automatisiert Profil, Galerie und Seiten (10 Prüfungen) |

## Früher erledigt (3.13–3.14)

| Bereich | Funktion |
|---|---|
| Vita | Screenshot-Galerie (SELECT lange), löschen/erneut senden |
| Vita | Seiten anlegen, löschen, duplizieren (max. 8) |
| Vita | OLED-/Akku-Modus, 60/30/15 fps, Buchstaben-Tastatur, Palette-Verlauf |
| PC | Deck-Editor: Strg+A, Entf, Drag & Drop, Raster-Navigation |
| PC | Stream-Deck-Property-Inspector mit Seiten-/Tastenlisten |
| PC | Schreibrechte getrennt, Geräte-Ablauf 7/30/90 Tage |
| PC | Screenshot-Upload mit zwei Wiederholungen, Icon-Cache-Pruning |
| Build | RW-Segment bei `0x81120000` gegen `vita-elf-create`-Überlappung |

## Offen – als Nächstes machbar

| Punkt | Aufwand | Ansatz |
|---|---|---|
| Plugin-`ctx.fetch` ohne Adressprüfung | erledigt | In 3.40.0: `ctx.fetch` nutzt `electron/net-policy.js` (ein Lookup, alle Records, IP-Pinning, `Host`/SNI hostnamenbasiert, `agent: false`); `network` nur öffentlich, `network-private` als eigenes Opt-in, Link-Local/Multicast/reserviert immer gesperrt; 1 MB Antwortgrenze mit klarem Fehler |
| Permissions sind deklarativ / Consent fehlt | erledigt | In 3.35.0 umgesetzt: deklarierte Rechte (`network`/`files`/`bridge`) werden vom Nutzer einzeln bestätigt, Teil-Zustimmung gültig, Stale fail-closed; `ui.pluginConsent`, `plugins:setConsent`, Dialog und E2E-Test |
| DNS-Rebinding bei Webhooks | erledigt | In 3.36.0: `electron/net-policy.js` löst pro Hop genau einmal auf, prüft alle Records und pinnt die Verbindung; Redirects werden erneut gepinnt; `localhost`/`*.local`/`*.internal`/`*.home.arpa` ohne Opt-in blockiert |
| Remote-Raw-Masken vs. Button-Allowlist | erledigt | In 3.37.0: `/api/remote` prüft Ziel und Button-Allowlist wie `/api/devices/remote`, auch für jedes Zielgerät; bei Allowlist nur L1/R1, Touch gesperrt; Verstoß lehnt die gesamte Anfrage ab |
| Audit-Trim-Checkpoint | erledigt | In 3.38.0: `audit-chain.json` Format v2 mit persistentem Checkpoint (Anker-Hash + HMAC), erkennt Kürzung/Austausch des Anfangs, abgeschnittenes Ende und manipulierten Anker/MAC; Grenzen in `docs/AUDIT.md` |
| Hardware-Verifikation | erledigt | 3.40.0 auf echter Vita mit `-AllPages`: **58/58** (`build/hardware/v400-retry2.txt`, Exit 0), inkl. Galerie und Screenshot-Upload; VPK `52121C03…` zuvor mit `install true` installiert (Version im Boot-Log bestätigt); keine Vita-Änderungen. 3.39.0/3.38.0/3.37.0/3.36.0/3.35.0/3.34.0/3.33.1/3.33.0 bleiben als Historie |
| Delta-VPK | nicht sinnvoll | Vita installiert nur vollständige VPKs; ein Delta bräuchte einen eigenen Patcher auf der Konsole |
| Galerie: Wischen/Mehrfachauswahl | erledigt | in 3.20.0 umgesetzt |
| Seiten-Vorschau im Overlay | erledigt | Miniaturraster in 3.20.0 |
| Editor: Tasten duplizieren per Drag | erledigt | Strg+Ziehen in 3.20.0 |
| EN-Lokalisierung vervollständigen | erledigt | 498 Einträge + Regeln, I18N-Test |
| Workflow-Editor vertiefen | erledigt | Parameterformular in 3.20.0 |
| Playwright: Pairing/Rechte | erledigt | `tests/e2e/pairing.spec.js` |

Alle geplanten, lokal machbaren Punkte sind umgesetzt. Neu in 3.21.0: Git-Repo
mit Historie, CI (Node-Tests, Playwright, UI-Smoke) und nächtlicher Soak.
Neue Ideen werden hier gesammelt, sobald sie auftauchen.

## Extern blockiert

| Punkt | Blockiert durch |
|---|---|
| TLS/PSK im LAN | Vita-TLS-Stack und Zertifikatsverteilung; HMAC bleibt der Schutz |
| HTTPS-Update-Hosting | Netlify/Server und Domain stehen nicht bereit; Blockmap liegt bereit |
| Code-Signatur der EXE | echtes Zertifikat (`CSC_LINK`/`CSC_NAME`) fehlt |
| D2-Subclass-Erkennung | Destiny-2-Tool-API liefert keine Subclass-Daten |
| Hardware-Matrix (PSTV, 3.65, PCH-1000/2000) | Geräte physisch nicht vorhanden |
| 24-h-Soak | Umgebung/Zeit; bisher 10-Minuten-Läufe und Fault-Test |
| Vita3K-CI mit Screenshot-Diff | gehostete Runner ohne GPU/Vulkan; lokal läuft der Smoke |

Wishlist-Sync ist bereits über das Tool vorhanden (`/vendors?wishlist=1`,
`refresh-wishlist`, Detailseite mit `GODROLL`/`FAST`/`WUNSCH`).

## Testbefehle

```powershell
npm test                       # Brücke, Parser, Verträge, Fuzz
npm run test:ops               # Ops-Skripte, Lizenzen, SBOM, Workflows
npm run test:ui                # PC-Oberfläche
npm run test:vita3k:smoke      # Emulator-Smoke (10 Prüfungen)
npm run test:hardware:all      # echte Vita, alle Seiten
npm run verify:release         # Hashes, Blockmap und Signaturen
npm run verify:repro           # VPK zweimal bauen und SHA-256 vergleichen
npm run health:score -- --skip-network
```
