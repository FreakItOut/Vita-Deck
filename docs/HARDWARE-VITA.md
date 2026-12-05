# Vita Deck auf echter Hardware testen

Getestet mit **PS Vita 3.60 / HENkaku Ensō 11**, **Vitacompanion 1.10** und
**Vita Deck 3.18.0**.

## Warum Vitacompanion?

`vita-agent-bridge` 1.1 ist gegen die Modul-Manager-NIDs von 3.63+/3.65 gebaut
(`SceModulemgrForKernel_363_stub`). Auf 3.60 lädt `vakern.skprx` nicht; es
entstehen keine Logs und Port 1348 bleibt geschlossen.

Vitacompanion ist auf 3.60 getestet und deckt den Testbedarf ab:

- FTP auf **1337**
- Befehle auf **1338** (Tasten, Sticks, Touch, App-Start)
- `nosleep`, `screen on/off`
- läuft in SceShell und übersteht den App-Start
- Screenshots erzeugt Vita Deck selbst (PNG, SELECT + START)

## Vitacompanion installieren

Release: <https://github.com/devnoname120/vitacompanion/releases/tag/1.10>

| Datei | SHA-256 |
|---|---|
| `vitacompanion.suprx` | `D4ECD5CF31B349056FFE34E8E86B0AD50E16049F398508077A2D2E853ACE3C29` |
| `vitacompanion_kernel.skprx` | `105EA012E2AEFA2611CE612888EB6F4576DA0CA9DF34F08BDB785747D2CAAD57` |

Nach `ur0:tai/` kopieren und in `ur0:tai/config.txt` eintragen:

```text
*KERNEL
ur0:tai/vitacompanion_kernel.skprx

*main
ur0:tai/vitacompanion.suprx
```

Vita **komplett neu starten**.

```powershell
echo version | nc 192.168.1.50 1338
# vitacompanion 1.10
```

## Vita Deck installieren/aktualisieren

Die VPK ist ein ZIP. Entpackt nach `ux0:data/vitadeck-install/` legen und per
Vitacompanion installieren:

```powershell
echo "quit VDEC00001" | nc 192.168.1.50 1338
echo "promote ux0:data/vitadeck-install" | nc 192.168.1.50 1338
echo "launch VDEC00001" | nc 192.168.1.50 1338
```

Alternativ die VPK mit VitaShell installieren.

## Ein-Klick-Einrichtung

Die PC-App kann die VPK direkt auf eine Vita mit VitaShell-FTP (1337) und
Vitacompanion (1338) installieren:

1. Unter **Verbindung → Vita einrichten** die Vita-IP eintragen oder suchen.
2. **Vita automatisch einrichten** drücken.
3. Die App entpackt die VPK, lädt alle Dateien nach
   `ux0:data/vitadeck-install`, schreibt `settings.txt` (bestehende Kopplung
   bleibt erhalten), führt `promote` aus und startet `VDEC00001`.

Der Vorgang ist im Modul `electron/vita-setup.js` implementiert und nutzt nur
die dokumentierten Vitacompanion-/FTP-Befehle.

## Testserver

```powershell
node tools/vita3k-test-server.js --port 7374 --pin 123456
```

`--readonly` startet den Mock im Nur-Lesen-Modus.

### Vita3K-Smoke (ohne Hardware)

```powershell
npm run test:vita3k:smoke
```

Startet den Testserver auf `7374` (PIN `123456` – Beispiel, passend zu den gespeicherten
Vita3K-Einstellungen), öffnet `dist/VitaDeck.vpk` in Vita3K und prüft Start,
Befehlspalette, Buchstaben-Tastatur sowie die Screenshot-Galerie. Ergebnis:
`build/hardware/vita3k-smoke.json`. Ein Pixelvergleich entfällt, weil
Vulkan-Captures je nach Treiber schwarz ankommen; für Goldens gilt die echte
Vita. In CI ist der Lauf nicht sinnvoll (kein GPU-Kontext auf gehosteten
Runnern), deshalb bleibt er lokal bzw. auf einem Runner mit GPU.

In Vita Deck als Server-IP die **LAN-IP des PCs** eintragen, Port `7374`, PIN
`123456` (Beispiel). Die Vita koppelt sich beim ersten Verbinden automatisch; die PIN wird
nur für den HMAC-Proof verwendet und nicht mehr bei jeder Anfrage übertragen.

## Hardware-Smoke-Test

```powershell
powershell -ExecutionPolicy Bypass -File tools\vita-hardware-test.ps1
```

Der Test:

1. prüft Vitacompanion und die Brücke (Protokoll 3) und setzt den Testserver
   über `/test/reset` zurück,
2. beendet Vita Deck, startet die App neu und erkennt die neue Sitzung an der
   Boot-Epoche; schlägt `quit` fehl, wird die Vita neu gestartet,
3. wartet auf Verbindung, prüft Version, Testdeck, Zeitzone, Konsolen-ID,
   Log-Upload und Telemetrie,
4. bestätigt die Startseite 1/8 über den gemeldeten Seitenzustand,
5. wechselt per **R1/L1** auf die 2×2-Seite (7) und die Loadout-Seite (8),
6. vergleicht die 2×2-Seite mit Golden,
7. öffnet die **Item-Details** (Ammit AR2) per **□**, prüft Perks/Werte/
   Wishlist im Screenshot-Golden und schließt sie,
8. vergleicht die Loadout-Seite (vier Icon-Raster pro Kachel) und die
   Loadout-Details mit Goldens,
9. wendet ein Loadout an (`action start code=200`),
10. erstellt einen Diagnose-Screenshot,
11. öffnet die **Screenshot-Galerie** per langem **SELECT**, prüft Miniaturen
    und Screenshot, leert sie mit **△△** und schließt sie,
12. sendet eine Remote-Eingabe und prüft die Ausführung,
13. öffnet die **Befehlspalette** per **L1+R1**, prüft Trefferzahl und
    Screenshot, öffnet die **Buchstaben-Tastatur** per **START**, prüft und
    schließt sie und prüft den Suchfilter **„Feld“** über die Palette-Taste
    auf Seite 2,
14. leert die Screenshots und prüft das Livebild (`screenshot requested stream=1`),
15. rendert mit `-AllPages` alle acht Seiten, inklusive **4×3** (12 Felder,
    Seite 5) und **5×2** (10 Felder, Seite 6), und vergleicht sie mit Goldens,
16. öffnet danach das **Seiten-Overlay** per Touch und verschiebt die Seite
    mit **L1**; der Test prüft den Log-Eintrag `deck page move`.

Screenshots werden erst nach bestätigter Seite und bestätigter Aufnahme
erstellt. Kommen physische Tasten nach einem Neustart nicht an, nutzt der Test
dieselben R1/L1- und Aktionssignale über die Brücke.

Mit `-UpdateGolden` werden die Referenzbilder neu erzeugt. Der Test startet
den Testserver selbst, wenn Port 7374 frei ist; ein vorhandener Server ohne
`/test/reset` wird abgelehnt, damit keine veralteten Zustände übernommen
werden. Sonst vorher die PC-App schließen.
**Stand 3.18.0: 52/52 bestanden** (inkl. Buchstaben-Tastatur, Item-Details,
Befehlspalette, Suchfilter, IME-Pfad, Palette-Screenshot, Galerie-Vorschau und
Seiten-Verschieben).

Die Vita-App setzt alle 5 Sekunden die Auto-Suspend- und OLED-Timer zurück.
Das Deck bleibt dadurch auch nach längerer Pause erreichbar; ohne diese Ticks
schläft die Konsole nach etwa 15 Sekunden ein.

### Hardware-Matrix

```powershell
powershell -ExecutionPolicy Bypass -File tools\hardware-matrix.ps1 `
  -VitaIps 192.168.1.50,192.168.1.51 -AllPages
```

Der Matrix-Lauf nutzt einen gemeinsamen Testserver und kann zusätzlich mit
`-SoakMinutes 120` einen Zwei-Stunden-Soak ausführen. Noch manuell zu prüfen:
PSTV, Firmware 3.65, PCH-1000/2000 und die physischen L/R-Tasten.

## Wichtige Befehle

```powershell
echo "nosleep on" | nc 192.168.1.50 1338
echo "screen on" | nc 192.168.1.50 1338
echo "press cross; wait 150ms; release cross" | nc 192.168.1.50 1338
echo "press square; wait 150ms; release square" | nc 192.168.1.50 1338
echo "press r1; wait 150ms; release r1" | nc 192.168.1.50 1338
echo "press front-touch 0 1800 1020; wait 120ms; release front-touch 0" | nc 192.168.1.50 1338
echo "launch VDEC00001" | nc 192.168.1.50 1338
echo "quit VDEC00001" | nc 192.168.1.50 1338
```

Seitenwechsel: **L/R**, **L1/R1**, horizontal wischen oder die Pfeile in der
Fußzeile antippen. Die Fußzeilen-Pfeile sind echte Touch-Ziele.

## Absturzdiagnose: phase.txt und Soak

Die Vita-App schreibt laufend eine kurze Zustandszeile, damit ein Hänger noch
diagnostizierbar ist, wenn das Log abbricht:

- `ux0:data/vitadeck/phase.txt` – überschreibend, höchstens alle 200 ms:
  `[<ms> ms] <phase> heap=<frei> maxblock=0 page=<n> mode=<modus>`.
  `maxblock` ist immer 0, weil diese VitaSDK-Version die Funktion für den
  größten zusammenhängenden Block nicht deklariert; der freie User-Speicher
  (`heap`) ist trotzdem aussagekräftig.
- `phase-prev` – die letzte Phase vor dem Start, als **erste Zeile** in
  `boot.log` und `crash-info.txt`. Damit sieht man nach einem Absturz, wo die
  vorige Sitzung stehen blieb.
- Alle ~10 s folgt eine Heap-Zeile; die Log-Rotation sichert den
  Sitzungsanfang nach `boot-part1.log`, damit er nicht überschrieben wird.
- `ux0:data/vitadeck/ui-phase.txt` – eigener UI-Heartbeat, ca. 1×/s mit
  Frame-Zähler, `page` und `mode`. Bleibt er stehen, während `phase.txt`
  weiterläuft, hängt der UI-Thread; laufen beide nicht, steckt der
  Worker/Netz-Pfad.
- **Worker-Watchdog:** Ein eigener Thread schließt nach 12 s ohne Fortschritt
  den Socket des laufenden Requests hart und loggt `worker-status-watchdog`.
  Die Phasen `worker-status-send`, `-recv`, `-done` und `-timeout` (analog
  `worker-config-*`) zeigen, wo der Request stand. Der Icon-Timeout liegt bei
  **4 s**; ein hängender Icon-Download blockiert die UI damit nicht mehr lange.

Dauerbetrieb mit Geräteverlust-Erkennung:

```powershell
powershell -ExecutionPolicy Bypass -File tools\vita-soak.ps1 `
  -Minutes 12 -IntervalSeconds 4 -Host 192.168.1.50 -Pin 123456
```

Das Skript wechselt Seiten, öffnet Galerie und Palette und fordert
Screenshots an. Bleibt die Vita weg (kein Ping, kein Vitacompanion-Port oder
kein frischer Status), wartet es bis zu 5 Minuten auf die Rückkehr, sichert
`boot.log`, `crash-info.txt` und `phase.txt` per FTP und schreibt den Report
nach `build/soak/soak-<Zeitstempel>.txt`; die gesicherten Logs liegen unter
`build/soak/logs/`. Ein Abbruch ist kein Skriptfehler – der Geräteverlust ist
das Messergebnis.

### Ausfall-Test (Server weg, App bleibt)

```powershell
powershell -ExecutionPolicy Bypass -File tools\vita-outage-test.ps1 `
  -Vita 192.168.1.50 -Pin 123456 -OutageSeconds 30
```

Der Test stoppt den Testserver für 30 s, prüft, dass die Vita-App weiterläuft
und bedienbar bleibt, und wechselt nach der Rückkehr die Seite. Erwartet
werden `queue-overflow: 0` und `remote-stale: 0`; der Remote-Ringpuffer (8)
verliert dabei keine neuen Eingaben.

## Screenshots

**SELECT + START** in Vita Deck. Die App schreibt atomar
`ux0:data/vitadeck/screenshot.png` (960×544, PNG, ca. 140 KB) und zusätzlich
eine zeitgestempelte Kopie unter `ux0:data/vitadeck/shots/`.

```powershell
curl.exe --user anonymous: `
  ftp://192.168.1.50:1337/ux0:/data/vitadeck/screenshot.png `
  -o .\vita-screenshot.png
```

Nach dem Tastenkürzel mindestens 8 Sekunden warten. Für Support/Remote-Tests
kann die PC-App einen Screenshot anfordern (**Verbindung → Vita-Ansicht**).

## Bildschirmsperre und Wachhalten

Vita Deck setzt alle 5 Sekunden den Idle-Timer zurück. Zusätzlich:

- **Einstellungen → Energiesparen → Bildschirm aus** auf 10 Minuten/„Aus“
  stellen.
- `nosleep on` senden.

Wenn die App trotzdem im Standby war: Power-Taste, entsperren, kurz warten.
Die App verbindet sich mit exponentiellem Backoff neu.

## Sicherheit

- Die Kopplung nutzt HMAC-SHA256; das Geräte-Token wird nur einmal übertragen.
- Neue Kopplungen werden am PC bestätigt und an die Konsolen-ID gebunden.
- Ports **1337** (Vitacompanion-FTP) und **1338** (Befehle) sind unverschlüsselt
  und ohne Passwort. Nur im vertrauenswürdigen LAN verwenden, niemals ins
  Internet weiterleiten.
- Die Vita-Deck-Brücke nutzt HMAC-signierte Geräte-Tokens, den
  `X-Vita-Deck`-Header und Origin-Schutz. Die PIN bleibt nur für die Kopplung
  nötig.
- Die alten `vita-agent-bridge`-Dateien können auf der Karte bleiben; die
  Einträge in `config.txt` wurden entfernt. Auf 3.60 ist der Dienst nicht
  lauffähig.

## CI-Build

Der Workflow `Vita Build` (`.github/workflows/vita.yml`) baut das VPK auf einem selbst gehosteten Windows-Runner mit VitaSDK und Python/Pillow und laedt es als Artefakt hoch. Er ist manuell, weil GitHub-gehostete Runner kein VitaSDK mitbringen.

