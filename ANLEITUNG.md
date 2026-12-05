# Vita Deck – ausführliche Anleitung

Diese Anleitung führt von der leeren Vita bis zum fertigen Stream-Deck. Sie ergänzt die Kurzfassung in der [README](README.md) (englisch: [README.en.md](README.en.md)).

## Inhalt

1. [Überblick](#1-überblick)
2. [Voraussetzungen](#2-voraussetzungen)
3. [Destiny 2 Tool vorbereiten](#3-destiny-2-tool-vorbereiten)
4. [PC-App installieren und einrichten](#4-pc-app-installieren-und-einrichten)
5. [Vita-App installieren](#5-vita-app-installieren)
6. [Zum ersten Mal verbinden](#6-zum-ersten-mal-verbinden)
7. [Das Deck gestalten](#7-das-deck-gestalten)
8. [Bedienung im Alltag](#8-bedienung-im-alltag)
9. [Alle Aktionen und Endpunkte](#9-alle-aktionen-und-endpunkte)
10. [Wenn etwas nicht funktioniert](#10-wenn-etwas-nicht-funktioniert)
11. [Sicherheit und Netzwerk](#11-sicherheit-und-netzwerk)
12. [Selbst bauen](#12-selbst-bauen)
13. [Neu in 3.41.1](#13-neu-in-3411)
14. [Dateien und Pfade](#14-dateien-und-pfade)

---

## 1. Überblick

Vita Deck besteht aus drei Teilen:

1. **Destiny 2 Tool** – stellt seine lokale Stream-Deck-API auf dem PC bereit.
2. **Vita Deck PC-App** – verbindet sich mit dieser API, berechnet Badges und Detailansichten und stellt eine kleine Brücke im LAN bereit.
3. **Vita Deck (VPK)** – die native App auf der PlayStation Vita. Sie lädt das Deck und die Live-Daten von der PC-App und schickt Tastendrücke zurück.

Die Vita spricht **nie direkt** mit dem Destiny 2 Tool und sieht auch **nie den Destiny-Token**. Das übernimmt ausschließlich die PC-App.

```
Vita  ──(PIN, HTTP)──►  PC-Brücke  ──(Token, HTTP)──►  Destiny 2 Tool
```

---

## 2. Voraussetzungen

### PC

- Windows 10 oder 11, 64 Bit
- Destiny 2 Tool von FreakItOut (aktuell, gestartet, bei Bungie angemeldet)
- Netzwerkverbindung zum selben Router wie die Vita
- Freie Ports **7374/TCP** (Brücke) und **7375/UDP** (Server-Suche)
- Optional: Node.js 20+ nur zum Selbstbauen

### PlayStation Vita

- Vita mit Homebrew-Unterstützung (HENkaku, h-encore², Trinity o. Ä.)
- VitaShell (oder ein anderer VPK-Installer)
- WLAN im selben Netzwerk wie der PC
- ca. 2 MB freier Speicher

### Netzwerk

- PC und Vita müssen sich gegenseitig erreichen können.
- **AP-Isolation / Client-Isolation** im Router muss aus sein, sonst finden sich die Geräte nicht.
- Getrennte VLANs oder Gäste-WLANs funktionieren in der Regel nicht ohne Weiteres.

---

## 3. Destiny 2 Tool vorbereiten

1. Destiny 2 Tool starten und anmelden.
2. **Einstellungen → Sicherheit** öffnen.
3. **Stream-Deck-API aktivieren**.
4. Port notieren (Standard **7331**).
5. **Token** kopieren. Der Token ist ein hexadezimaler String, meist 32 Zeichen.
6. Optional: **Lesemodus** deaktivieren, wenn Aktionen wie „Poststelle leeren“, „Weekly-Digest“ oder „Loadout anwenden“ funktionieren sollen. Im Lesemodus antwortet die API mit HTTP 403.
7. Die API nur auf `127.0.0.1` lassen – die Vita-Deck-Brücke läuft auf demselben PC und braucht keinen LAN-Modus des Tools.

Test im Browser (Token ersetzen):

```
http://127.0.0.1:7331/health
http://127.0.0.1:7331/summary?token=DEIN_TOKEN
```

`/health` funktioniert ohne Token. `/summary` muss ohne Fehler antworten.

> Wenn du den Token im Tool neu erzeugst, musst du ihn auch in der PC-App aktualisieren.

---

## 4. PC-App installieren und einrichten

### 4.1 Starten

- **Installer:** `release/Vita Deck Setup 3.41.1.exe`
- **Portable:** `release/Vita Deck 3.41.1.exe`

Die App ist nicht signiert. Falls SmartScreen warnt: „Weitere Informationen“ → „Trotzdem ausführen“.

### 4.2 Destiny 2 Tool verbinden

1. In der PC-App **Verbindung** öffnen.
2. **API-Adresse** eintragen, z. B. `http://127.0.0.1:7331`.
3. **Stream-Deck-Token** einfügen.
4. **Verbindung testen**.
   - Erfolg: „Verbindung steht“ und der Spielername erscheint.
   - Fehler: Abschnitt [10](#10-wenn-etwas-nicht-funktioniert) prüfen.
5. Optional **Tool suchen**: Die App probiert Ports 7300–7400 auf `127.0.0.1` durch und listet gefundene Tools.

### 4.3 Brücke prüfen

Die Brücke startet automatisch. Im Bereich **Vita-Brücke** siehst du:

- **Port** (Standard 7374)
- **PIN** (sechs Ziffern)
- **Dieser PC**: `http://127.0.0.1:7374`
- **LAN · <Adapter>**: die Adresse für die Vita, z. B. `http://192.168.1.10:7374`

Bei mehreren Adaptern (Docker, VPN, virtuelle Switches) die Adresse mit **192.168.x.x** oder **10.x.x.x** verwenden. Der Adaptername hilft bei der Zuordnung.

Die **PIN** kann über **Neu** regeneriert werden. Danach muss sie auf der Vita neu eingetragen werden.

Für die **Kopplung** erzeugt die PC-App zusätzlich einen **Einmal-Code** (sechs Ziffern, fünf Minuten gültig). Er steht unter **Verbindung → Kopplungscode**, steckt im QR-Code und wird nach einer erfolgreichen Kopplung sofort ungültig. Danach lässt sich mit **Neuer Code** ein frischer Code erzeugen. Die PIN bleibt für Dashboard und API-Zugriff bestehen.

### 4.4 Firewall

Windows fragt beim ersten Start nach der Freigabe. **Private Netzwerke** erlauben.

Falls die Abfrage nicht erscheint oder die Vita den PC nicht erreicht:

1. Windows-Sicherheit → Firewall & Netzwerkschutz → **App durch die Firewall lassen**.
2. „Vita Deck“ (bzw. `electron.exe` im Entwicklungsmodus) für **Private** erlauben.
3. Alternativ Regeln für **TCP 7374** und **UDP 7375** anlegen.

---

## 5. Vita-App installieren

### 5.1 VPK übertragen

**Ein-Klick (empfohlen):** Unter **Verbindung → Vita einrichten** die Vita-IP
eintragen oder **Vita suchen** wählen und **Vita automatisch einrichten**
starten. Voraussetzung sind VitaShell-FTP (Port `1337`) und Vitacompanion
(Port `1338`) auf der Vita. Die App lädt die entpackte VPK hoch, übernimmt
`settings.txt` (eine bestehende Kopplung bleibt erhalten), installiert per
`promote` und startet Vita Deck. Wenn Vitacompanion fehlt, werden die Dateien
trotzdem vorbereitet.

**Manuell:**
Die VPK liegt im Projekt unter `dist/VitaDeck.vpk`. Nach der Installation der PC-App ist sie zusätzlich im App-Ordner enthalten und über **Verbindung → VPK anzeigen** erreichbar.

Per USB (VitaShell → USB) oder FTP (z. B. FileZilla, Port 1337) nach `ux0:/VitaDeck.vpk` kopieren.

### 5.2 Installieren

1. VitaShell öffnen.
2. Nach `ux0:` navigieren.
3. `VitaDeck.vpk` markieren.
4. **X** drücken und die Installation bestätigen.

Danach erscheint **Vita Deck** im LiveArea. Der Eintrag kann wie jede App verschoben oder gelöscht werden.

### 5.3 Erster Start

Beim ersten Start öffnet sich direkt die Einrichtung:

- Ohne gespeicherte IP startet automatisch die **Server-Suche**.
- Alternativ IP und Port manuell eintragen.

> Die App benötigt im ersten Moment WLAN. Ohne WLAN erscheint „WLAN ist nicht verbunden“.

---

## 6. Zum ersten Mal verbinden

### 6.1 Server suchen

1. PC-App geöffnet, Brücke läuft.
2. Auf der Vita **Server suchen** antippen.
3. Gefundene Server erscheinen mit Name und `IP:Port`.
4. Eintrag antippen → IP und Port werden übernommen.

Die Suche nutzt UDP-Broadcast auf Port **7375**. Wenn der Router Broadcasts blockiert, IP manuell eintragen.

### 6.2 PIN/Code eintragen

1. Feld **PIN/Code** antippen.
2. **Einmal-Code** aus der PC-App eingeben (oder die PIN, wenn die Einmal-Kopplung in der PC-App deaktiviert ist).
3. **Übernehmen**.
4. **Speichern & verbinden**.

Nach erfolgreicher Verbindung:

- Der Kopf zeigt **PC** (grün).
- Die Footer-Chips zeigen Poststelle, Tresor, Xûr und Reset.
- Die Tasten tragen Live-Badges.
- Bei fehlendem Destiny 2 Tool steht **D2 OFF** (gelb), die Brücke ist aber erreichbar.

### 6.3 Verbindung testen

- **SELECT** lädt die Daten neu.
- **START** öffnet die Einstellungen.
- In der PC-App unter **Verbundene Vitas** erscheint die Vita mit IP und letzter Aktivität.
- Die Vita speichert das zuletzt geladene Deck unter `ux0:data/vitadeck/deck.json`. Beim nächsten Start ist es sofort sichtbar, auch wenn der PC aus ist; die App versucht automatisch alle 12 Sekunden, sich neu zu verbinden.

---

## 7. Das Deck gestalten

### 7.1 Seiten

- Standard: sechs Seiten („Übersicht“, „Aktionen“, „Destiny“, „System“, „Checkliste“, „Ansichten“).
- Bis zu **8 Seiten** mit je **8 Tasten**.
- **+ Seite** legt eine neue Seite an.
- **Seite löschen** entfernt die aktuelle Seite (mindestens eine bleibt).
- **Seitenname** und **Deck-Titel** werden direkt übernommen.
- **Aktualisierung** legt fest, wie oft die Vita Statusdaten abruft (10–120 Sekunden).

### 7.2 Tasten

1. Taste in der Vita-Vorschau anklicken.
2. Rechts im Inspector einstellen:
   - **Bezeichnung** (max. 28 Zeichen)
   - **Untertitel** (max. 44 Zeichen)
   - **Symbol** aus 19 Symbolen
   - **Farbe** aus der Palette oder eigener Farbwähler
   - **Aktion**
   - **Ziel** (je nach Aktion)
   - **Badge**: automatisch, kein Badge oder fester Text
   - **Badge-Quelle** bei automatischen Badges
   - **Bestätigung** vor dem Auslösen
3. **▶ Testen** führt die Aktion direkt auf dem PC aus (mit Bestätigungsdialog).
4. **Duplizieren** kopiert die Taste auf den nächsten freien Platz.
5. **Leeren** setzt die Taste zurück.

**Mehrere Tasten:** Mit **Strg/Cmd+Klick** einzelne Tasten zur Auswahl hinzufügen, mit **Shift+Klick** einen Bereich markieren. Kopieren/Einfügen arbeitet dann mit allen markierten Tasten. **Drag&Drop** tauscht zwei Tasten; Strg+Z macht es rückgängig. Pfeiltasten bewegen die Auswahl, **Enter** testet die Taste.

Änderungen werden automatisch gespeichert. Die Vita übernimmt sie beim nächsten Statusabruf oder sofort mit **SELECT**.

### 7.3 Aktionen

- **Anzeige (Live-Daten)**: öffnet auf der Vita eine Detailansicht. Ziel z. B. Zusammenfassung, Charaktere, Inventar, Weekly, Xûr, Prioritäten, Loadouts, Aktionen, Checkliste, Materialien, Postfach, Reset-Zeiten, API-Status oder API-Befehle.
- **Poststelle leeren**: schreibende Aktion, optional bestätigen.
- **Weekly-Digest senden**: schickt den Digest an den im Tool konfigurierten Discord-Webhook.
- **Overlay steuern**: ein-/ausblenden, anzeigen, verstecken oder Overlay-Modus betreten/verlassen.
- **Checklisten-Punkt umschalten**: per Text oder ID abhaken bzw. öffnen.
- **Checklisten-Punkt hinzufügen** und **Checkliste zurücksetzen**.
- **Daten neu laden**: Inventar, Wunschliste oder Wunschlisten-Caches.
- **Tool-Ansicht öffnen**: Übersicht, Builds, Woche, Sammlung, Händler.
- **Loadout anwenden** und **Loadout ergänzen** (nur fehlende Teile): Liste wird aus dem Tool geladen.
- **Loadout-Details anzeigen**: öffnet auf der Vita eine Detailansicht mit Items, Mods und Artifact-Perks.
- **Fenster öffnen**: Inventar, Postfach, Dashboard, Notizen, Xûr oder Einstellungen mit Tab.
- **System**: Minimodus und Maus-Durchlassen umschalten.
- **Destiny 2 starten**.
- **Makro**: bis zu 8 API-Pfade nacheinander, getrennt durch Semikolon oder Zeilenumbruch. Beispiel: `/action/refresh-inventory; /action/inventory`.
- **Seite wechseln**.
- **Eigene API-Anfrage**: GET oder POST auf einen Pfad innerhalb der Tool-API, z. B. `/summary` oder `/action/view?view=week`.

### 7.4 Vorlagen

Im Editor unter **Vorlage laden**:

- **Standard-Deck** – die mitgelieferte Übersicht mit sechs Seiten.
- **Stream-Deck-Parität** – zusätzliche Seite mit Overlay-Modus, Mini-Steuerung, Spielstart und eigener API-Anfrage.
- **Loadouts vom Tool** – erzeugt eine Loadout-Seite. X wendet an, □ oder langes Tippen öffnet die Details.
- **Leeres Deck** – nur eine Seite mit acht leeren Tasten.
- **Eigene Vorlage** – das aktuelle Deck unter **Als Vorlage** speichern; bis zu 12 Vorlagen, inklusive Löschen.

Vor dem Laden wird gefragt, ob das aktuelle Deck ersetzt werden soll. Die Vorlage zeigt dabei Seiten- und Tastenzahl, legt automatisch eine Sicherung unter `%APPDATA%\Vita Deck\deck-backups` an und kann über **Rückgängig** im Editor zurückgenommen werden.

Bestehende Decks behalten beim Update ihre Tasten und erhalten automatisch die neue Rot/Schwarz-Farbwelt. Die neuen Seiten (Destiny, System, Checkliste, Ansichten) kommen über die Vorlage **Standard-Deck** dazu.

### 7.5 Badges

Automatische Badges zeigen je nach Aktion und Quelle:

| Quelle | Anzeige |
|---|---|
| Poststelle | Anzahl |
| Tresor | Anzahl |
| Godrolls | Anzahl |
| Checkliste | offene Punkte |
| Xûr | `AKTIV` / `WEG` |
| Aufgaben | Anzahl |
| Loadouts | Anzahl |
| Lichtstand | `LL 2019` |
| Weekly-Reset | Countdown |
| Materialien | Anzahl |
| API-Befehle | Anzahl |
| API-Version | `v1` |

Bei „automatisch“ leitet die Brücke die Quelle aus der Aktion ab. Für Tasten wie Godrolls, die auf dieselbe Inventar-Ansicht zeigen, lässt sich die Quelle gezielt setzen.

---

## 8. Bedienung im Alltag

- **Touch**: Tasten antippen. Loadout-Tasten lange drücken öffnet die Details. Schreibende Aktionen mit Bestätigung fragen nach.
- **Wischen**: horizontal = Seite wechseln, vertikal in Detailansichten = scrollen.
- **Tipp-Feedback**: Die getroffene Taste leuchtet kurz auf.
- **Steuerkreuz + ✕**: alternative Bedienung ohne Touch.
- **□**: Loadout-Details der ausgewählten Taste öffnen.
- **△**: Diagnose öffnen (Version, Speicher, Cache leeren, neu laden).
- **L/R**: Seite wechseln; alternativ die Pfeile in der Fußzeile antippen.
- **SELECT**: Live-Daten und Deck neu laden.
- **START**: Einstellungen (Server, Port, PIN, Server-Suche).
- **SELECT + START**: PNG-Screenshot nach `ux0:data/vitadeck/screenshot.png` speichern (Archiv unter `ux0:data/vitadeck/shots/`, automatisch auf die letzten 30 begrenzt).
- **In Loadout-Details**: **✕** wendet das Loadout an, **○** schließt. Mods und Artifact-Perks stehen mit Namen in der Liste.
- **Fernsteuerung**: In der PC-App unter **Verbindung → Vita-Ansicht** D-Pad, Face-Buttons, L1/R1, SELECT/START oder einen Klick auf den Screenshot senden. Long-Poll liefert die Eingabe in der Regel innerhalb von zwei Sekunden.
- **○**: Detailansicht oder Dialog schließen; in Detailansichten scrollt das Steuerkreuz.
- **L1 beim Start halten**: Safe Mode – der Deck-Cache wird ignoriert.

Die Detailansicht zeigt neun Zeilen; weitere Einträge lassen sich scrollen.

Nach einem Absturz findest du den letzten Log-Stand unter `ux0:data/vitadeck/crash-info.txt`.

Bei Verbindungsproblemen:

- Kopfzeile zeigt **OFFLINE** (rot) oder **D2 OFF** (gelb, Brücke erreichbar, Destiny 2 Tool nicht).
- Ein Toast nennt die Ursache.
- **START** öffnet die Einstellungen; **SELECT** versucht es erneut.

---

## 9. Alle Aktionen und Endpunkte

Die PC-App deckt die komplette Stream-Deck-Funktion des Destiny 2 Tools ab.

### Lesen

| Brücke (Vita) | Destiny 2 Tool | Inhalt |
|---|---|---|
| `/api/status` → View `summary` | `/summary` | Poststelle, Tresor, Godrolls, Checkliste, Xûr, Resets |
| View `status` | `/status` | Spieler und Charaktere mit Licht |
| View `inventory` | `/inventory` | Tresor, Rucksack, angelegt, Poststelle, Godrolls |
| View `weekly` | `/weekly` | Weekly-Reset, Xûr-Status, Angebotszahl |
| View `xur` | `/xur` | Xûr-Angebote und Besitzstand |
| View `priorities` | `/priorities` | Aufgabenliste mit Priorität |
| View `loadouts` | `/loadouts` | Gespeicherte Loadouts |
| View `actions` | `/actions` | Zuletzt protokollierte Tool-Aktionen |
| View `checklist` | `/checklist` | Wochen-Checkliste mit offenen Punkten |
| View `materials` | `/materials` | Materialien und Währungen |
| View `postmaster` | `/postmaster` | Postfach-Inhalt je Charakter |
| View `reset` | `/reset` | Daily-/Weekly-Reset-Zeiten |
| View `activities` | `/activities` | Laufende Aktivitäten je Charakter |
| View `nightfall` | `/nightfall` | Nightfall und Modifikatoren |
| View `season` | `/season` | Saison-Ziele und Fortschritt |
| View `crafting` | `/crafting` | Baupläne und Materialkosten |
| View `version` | `/version` | Tool-Version, API-Version und Lesemodus |
| View `commands` | `/commands` | Maschinenlesbare Befehlsliste |

### Aktionen

| Brücke (Vita) | Destiny 2 Tool |
|---|---|
| Button mit `view` | `/action/view?view=…` |
| Button mit `view-next` / `view-prev` | `/action/view/next` / `/action/view/prev` |
| Button mit `loadout` | `/action/loadout?id=…` bzw. `name=…` |
| Button mit `loadout-missing` | `/action/loadout/missing?id=…` |
| Button mit `loadout-detail` | `/loadout?id=…` |
| Button mit `loadout-next` / `loadout-prev` | `/action/loadout/next` / `/action/loadout/prev` |
| Button mit `focus` | `/action/focus` |
| Button mit `toast` | `/action/toast?message=…` |
| Button mit `vendor` | `/action/vendor?hash=…[&item=…]` |
| Button mit `collection` | `/action/collection?tab=…` |
| Button mit `week` | `/action/week?filter=…` |
| Button mit `vendors` | `/action/vendors?wishlist=1\|0` |
| Button mit `picker` | `/action/picker?class=0\|1\|2` |
| Button mit `postmaster-counter` | `/action/postmaster/counter?on=1\|0` |
| Button mit `xur-remind` | `/action/xur/remind?on=1\|0` |
| Button mit `batch` | `/action/batch?do=…` |
| Button mit `workflow` | `POST /action/workflow` |
| Button mit `webhook-test` | `/action/webhook/test` |
| Button mit `job-cancel` | `POST /jobs/{id}/cancel` |
| Button mit `checklist` | `/action/checklist` |
| Button mit `checklist-toggle` | `/action/checklist/toggle?id=…` bzw. `text=…` |
| Button mit `checklist-add` | `/action/checklist/add?text=…` |
| Button mit `checklist-reset` | `/action/checklist/reset` |
| Button mit `overlay` | `/action/overlay`, `/show`, `/hide`, `/enter`, `/leave` |
| Button mit `click-through` | `/action/click-through` |
| Button mit `inventory` | `/action/inventory` |
| Button mit `postmaster` | `/action/postmaster` |
| Button mit `dashboard` | `/action/dashboard` |
| Button mit `settings` | `/action/settings?tab=…` |
| Button mit `notes` | `/action/notes` |
| Button mit `mini` | `/action/mini` bzw. `?on=1`/`?on=0` |
| Button mit `xur-window` | `/action/xur` |
| Button mit `refresh-inventory` | `/action/refresh-inventory` |
| Button mit `refresh-wishlist` | `/action/refresh-wishlist` |
| Button mit `refresh` | `POST /action/refresh` |
| Button mit `digest` | `POST /action/digest` |
| Button mit `collect-postmaster` | `POST /action/collect-postmaster` |
| Button mit `game-launch` | `/action/game/launch` |
| Button mit `macro` | mehrere GET/POST-Pfade nacheinander |
| Button mit `custom` | freier GET/POST/PATCH/DELETE-Pfad, optional mit JSON-Body |

Die vollständige Protokollbeschreibung steht in [docs/protocol.md](docs/protocol.md).
Eine Übersicht aller unterstützten Destiny-2-Endpunkte inklusive Batch,
Workflow und freien Anfragen steht in [docs/DESTINY2-API.md](docs/DESTINY2-API.md).

Beispiele für **Eigene API-Anfrage**:

```text
GET   /items?filter=godroll&limit=20
GET   /search?q=Gjallarhorn
PATCH /checklist/c1        {"done":true}
POST  /reminders           {"text":"Raid","at":"2026-11-25T18:00:00Z"}
DELETE /reminders/r-1
```

---

## 10. Wenn etwas nicht funktioniert

### Die Vita findet den PC nicht

- PC-App und Brücke laufen? (Seitenleiste: „Brücke läuft“)
- Beide Geräte im selben WLAN?
- Router-AP-Isolation deaktiviert?
- Firewall: TCP 7374 und UDP 7375 für private Netzwerke erlauben.
- IP manuell eintragen (PC: `ipconfig`, IPv4-Adresse).
- Bei mehreren Adaptern die 192.168/10-Adresse wählen, nicht `vEthernet`.

### „PIN ungültig“

- PIN in der PC-App und auf der Vita vergleichen.
- Nach **Neu** in der PC-App die PIN auf der Vita aktualisieren.
- Nach acht Fehlversuchen eine Minute warten.

### „PC nicht erreichbar“

- Brücke gestoppt? In der PC-App **Brücke starten**.
- Port geändert? Auf der Vita denselben Port eintragen.
- IP des PCs geändert (DHCP)? Neue IP auf der Vita eintragen oder Server-Suche nutzen.

### „D2 OFF“ / keine Live-Daten

- Destiny 2 Tool läuft und ist angemeldet?
- Stream-Deck-API im Tool aktiviert?
- Token korrekt? In der PC-App **Verbindung testen**.
- Tool neu gestartet? Token kann sich geändert haben.

### Aktionen werden blockiert

- Lesemodus im Destiny 2 Tool deaktiviert?
- Bei „Poststelle leeren“ und „Digest“: Bestätigung auf der Vita mit **✕** bestätigen.
- Fehlermeldung im PC-Protokoll prüfen.

### „C2-12828-1“ direkt beim Start

- Die aktuelle VPK lädt das Vita-Netzwerkmodul (`SCE_SYSMODULE_NET`) vor der Netzwerkinitialisierung. Das war die Ursache der ersten Start-Crashs.
- Falls es weiterhin auftritt: Boot-Log per FTP kopieren und mitsenden:
  ```
  ux0:data/vitadeck/boot.log
  ```
  Die letzte Zeile zeigt, bis zu welchem Startschritt die App gekommen ist.
- Für visuelle Probleme: **SELECT + START** drücken, dann
  `ux0:data/vitadeck/screenshot.png` per FTP kopieren und mitsenden. Alternativ
  in der PC-App unter **Verbindung → Vita-Ansicht** einen Screenshot anfordern.

### VPK lässt sich nicht installieren

- Vita mit Homebrew-Umgebung?
- VPK vollständig kopiert (ca. 1,1 MB)?
- VitaShell aktuell?
- Speicherplatz auf `ux0:` frei?
- **0x8010113D**: Die LiveArea-PNGs sind nicht im Vita-Format. Die mitgelieferte VPK ist korrigiert (8-Bit-Palette). Beim Selbstbauen `python -m pip install pillow` ausführen und `tools/make-assets.ps1` vor dem VPK-Build starten.
- Installation erneut starten; bei Fehlern die Datei neu übertragen.

### Schwarzer Bildschirm / keine Schrift

- VPK neu installieren; die Schrift ist im VPK enthalten (`assets/font.ttf`).
- Prüfen, ob die Installation komplett war.

### PC-App startet nicht

- Port 7374 bereits belegt? In der PC-App den Port ändern.
- Nur eine Instanz gleichzeitig.
- Protokoll: `%APPDATA%\Vita Deck\logs\vita-deck.log`.

---

## 11. Sicherheit und Netzwerk

- Die Brücke bindet auf `0.0.0.0:7374`, damit die Vita sie im LAN erreicht. **Nicht ins Internet weiterleiten.**
- Die Vita koppelt sich einmalig per HMAC-Challenge; danach sind alle Anfragen mit einem Geräte-Token signiert (Nonce + Zeitfenster, Replay-Schutz). Die PIN wird nicht bei jeder Anfrage übertragen.
- Neue Vitas müssen am PC bestätigt werden. Das Token ist an die Konsolen-ID gebunden; ein kopiertes Token von einer anderen Konsole wird abgelehnt. Die PIN hat mindestens sechs Ziffern.
- **Einmal-Kopplung:** Der Kopplungscode ist sechsstellig, fünf Minuten gültig und wird nach erfolgreicher Kopplung ungültig. Ein erneutes Koppeln benötigt einen neuen Code aus der PC-App.
- **Geräte-Rechte:** Pro Vita lässt sich steuern, ob sie Aktionen ausführen, Screenshots/Logs senden, das Deck ändern oder andere Geräte verwalten darf.
- Vita-Apps vor 1.3.0 erhalten HTTP 426. Nur der bewusst aktivierte Kompatibilitätsmodus erlaubt wieder den PIN-Fallback.
- Neue Clients müssen den Header `X-Vita-Deck: 1` senden; Browser-Anfragen mit `Origin` werden abgelehnt. Fehlversuche werden begrenzt.
- **Webhooks:** Der Zielname wird pro Hop genau einmal aufgelöst, alle Records werden geprüft und die Verbindung an die geprüfte Adresse gepinnt (`electron/net-policy.js`); Redirects werden erneut aufgelöst und erneut gepinnt. `localhost` und lokale Namensräume sind ohne Opt-in blockiert, `ui.webhookAllowPrivate` lockert nur Loopback/private Ziele. Hostnamebasiert bleiben `Host`-Header, TLS-SNI und Zertifikatsprüfung; es gibt kein Zertifikats-Pinning, und ein lokaler, transparenter Proxy liegt außerhalb der Bridge.
- Der Destiny-Token wird unter Windows per DPAPI verschlüsselt in `config.json` gespeichert.
- Die API-Antworten werden im LAN unverschlüsselt übertragen. Das ist für ein privates Heimnetz gedacht.
- Konfigurationsexporte enthalten den Destiny-Token im Klartext. Nicht weitergeben. Support-Pakete sind redigiert.
- Die PC-App ist nicht signiert; die VPK stammt aus diesem Projekt.

---

## 12. Selbst bauen

### VitaSDK

Benötigt wird ein aktuelles VitaSDK mit `libvita2d` und FreeType. Der Build-Skript sucht automatisch:

1. `VITASDK`
2. `%LOCALAPPDATA%\Temp\opencode\vitasdk-current`
3. `C:\vitasdk`

Fehlende Pakete lassen sich mit dem aktuellen `vdpm` installieren:

```powershell
vdpm pacman -- --noconfirm -S libvita2d
```

### Assets und VPK

Voraussetzung: Python 3 mit Pillow.

```powershell
python -m pip install pillow
powershell -ExecutionPolicy Bypass -File tools/make-assets.ps1
powershell -ExecutionPolicy Bypass -File tools/build-vita.ps1
```

`make-assets.ps1` erzeugt die Grafiken und konvertiert sie anschließend mit
`tools/vita_png.py` in **8-Bit-Paletten-PNGs**. Die Vita akzeptiert in
`sce_sys` keine 24/32-Bit-PNGs; sonst bricht die Installation mit
**0x8010113D** ab. `build-vita.ps1` prüft Bit-Tiefe, Farbtyp und Größe vor
dem Packen und fügt auch `pic0.png` hinzu.

Ergebnis:

```
dist/VitaDeck.vpk
assets/vita/VitaDeck.vpk   (Kopie für die PC-App)
```

### PC-App

```powershell
npm install
npm start          # Entwicklung
npm run dist       # Installer + Portable in release/
```

### Tests

```powershell
npm run test:bridge
npm run test:parser
npm run verify:vpk
```

`test:bridge` startet einen Mock des Destiny 2 Tools und prüft die Brücke end-to-end. `test:parser` parst echte Brücken-Antworten mit dem C-Code der Vita-App (benötigt MSVC Build Tools; wird sonst übersprungen).

### Echte Vita testen

Für Tests auf einer echten Vita (Firmware 3.60/3.65 mit Ensō) wird
**Vitacompanion 1.10** verwendet: FTP auf Port `1337`, Befehle auf `1338`,
Screenshots über Vita Deck (SELECT + START).

Komplette Anleitung inklusive Installation, Testserver und
Bildschirmsperr-Falle: [docs/HARDWARE-VITA.md](docs/HARDWARE-VITA.md).

Automatischer Smoke-Test auf der echten Vita:

```powershell
powershell -ExecutionPolicy Bypass -File tools\vita-hardware-test.ps1
```

Der Test prüft Start, 7-Seiten-Testdeck, L1/R1-Navigation, Golden-Screenshots,
Loadout-Details, eine Aktion und die Diagnose. Mit `-UpdateGolden` werden die
Referenzbilder erneuert.

---

## 13. Neu in 3.41.1

### Neu in 3.41.1

3.41.1 **ersetzt 3.41.0**. Der dortige Galerie-Fix wartete inline im
Zeichenpfad; die Frames wurden dadurch so lang, dass schnelle Remote-Eingaben
verloren gingen (Hardware: „Galerie-Mehrfachauswahl fehlgeschlagen“).

- **Texturen ohne Warten im Zeichenpfad (Fix A2).** Texturen werden weder
  inline noch explizit beim Schließen/Löschen der Galerie freigegeben.
  `preview_free()` merkt sie nur vor; eine Deferred-Free-Liste (max. 32) wird
  **einmal pro Frame** in `ui_present()` nach `swap_buffers` mit genau einem
  `vita2d_wait_rendering_done()` abgearbeitet. Der Preview-Cache bleibt
  größenbegrenzt, beim Beenden wird alles geleert.
- **Keine verlorenen Remote-Eingaben.** Ringpuffer (8) im Shared-State statt
  Einzel-Slot: Der Worker schreibt jede neue `remote_id`, die UI entnimmt bis
  zu 8 pro Frame **unter Lock in ein lokales Array**, gibt das Lock frei und
  wendet erst dann `handle_pad`/`handle_touch` an (kein Deadlock). Der
  Pre-Boot-Schutz `remote_min_at` verwirft Eingaben aus einer früheren Sitzung
  (`remote stale pre-boot`).
- **Netz-Robustheit.** Ein Worker-Watchdog in einem eigenen Thread schließt
  nach 12 s den Socket hart und loggt `worker-status-watchdog`; der
  Icon-Timeout sinkt von 12 s auf **4 s**. Der UI-Heartbeat `ui-phase.txt`
  (~1/s mit Frame-Zähler) und die Request-Phasen
  `worker-status-send/-recv/-done/-timeout` zeigen nach einem Hänger, wo es
  steckt. `ui-phase.txt` und `phase.txt` bleiben im Build.
- **Testwerkzeuge.** `tools/vita-soak.ps1` und `tools/vita-outage-test.ps1`
  (Server 30 s aus, Rückkehr); `/test/reset` im Vita3K-Testserver leert jetzt
  auch die Remote-Queues; die Testdeck-Retention von 100 wirkt dem
  `deleted=1`-Flake entgegen.
- **Tests:** Galerie-Stress **10× Öffnen/Schließen bei 24 Aufnahmen** und **5×
  Markieren/Löschen mit Nachlegen** (`deleted=2`); **3× `-AllPages` 58/58**;
  10-Minuten-Soak **107 Runden, 107 Seitenwechsel, 26× Galerie, 26× Palette,
  26/26 Screenshots, 0 Fehler, 0 Geräteverluste**; Ausfall-Test OK,
  `queue-overflow: 0`, `remote-stale: 0`. Syntax **67/67**, Brücke **94/94**,
  Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent **11/11**,
  Playwright **8/8**.
- **Ehrliche Grenze.** Die Ursache des früheren Freezes ist nicht bis zum
  Fault-PC bewiesen (kein Exception-Handler im SDK). Behoben sind die
  nachweisbaren Auslöser (Inline-Wait, Einzel-Slot-Race, fehlende
  Netz-Timeouts); der Watchdog verhindert künftige Endlos-Blocks.
- **Hardware:** **58/58 auf dem finalen 3.41.1-VPK** (`98877D09…`): echte
  Vita, `install true`, Version 3.41.1 im Boot-Log, `-AllPages`
  (`build/hardware/v411-final.txt`, Exit 0). 5-Minuten-Soak auf demselben
  VPK: **53 Runden, 53 Seitenwechsel OK, 13× Galerie, 13× Palette, 13/13
  Screenshots, 0 Fehler, 0 Geräteverluste**
  (`build/soak/soak-20261128-132515.txt`). 3.41.0 bleibt als Historie
  (Galerie-Regression, ersetzt durch 3.41.1).

### Früher: 3.40.0

- **Neue Permission `network-private`.** `network` bedeutet ab 3.40.0 nur noch
  **öffentliches Internet**. Loopback (`127.0.0.0/8`, `::1`), private Netze
  (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`) und lokale
  Namen (`localhost`, `*.localhost`, `*.local`, `*.internal`, `*.home.arpa`)
  brauchen die **eigene** Zustimmung `network-private`, die `network`
  voraussetzt.
- **`ctx.fetch` ist SSRF-gehärtet.** Plugins nutzen dieselbe Policy wie
  Webhooks (`electron/net-policy.js`, `resolveTarget` + `pinnedRequest`):
  **ein** DNS-Lookup pro Anfrage, Prüfung **aller** Records, IP-Pinning,
  `Host`/TLS-SNI hostnamenbasiert, `agent: false`. Ein `Host`-Header aus den
  Plugin-Optionen wird verworfen, URLs mit Zugangsdaten werden abgelehnt,
  Redirects werden **nicht** automatisch verfolgt (3xx geht an das Plugin).
- **Immer gesperrt, auch mit `network-private`:** Link-Local
  (`169.254.0.0/16`, `fe80::/10`), Multicast, `0.0.0.0`, `::` und reservierte
  Netze – dazu gehören Cloud-Metadaten wie `169.254.169.254`.
- **Antwortgrenze 1 MB mit klarem Fehler.** `ctx.fetch` lehnt größere
  Antworten mit „Antwort ist zu groß (max. 1 MB)“ ab; der Body wird bewusst
  **nicht** still gekürzt. Der Webhook-Pfad bleibt bei 64 KiB, weil dort nur
  der Body verworfen wird (`pinnedRequest` liefert additiv `truncated`).
- **Bewusste Verhaltensänderung:** Plugins mit nur `network`, die lokale
  Dienste ansprachen (Brücke, OBS, Router, Vitacompanion), erhalten einen
  Fehler mit Hinweis auf `network-private`. Bei deklariertem neuen Recht
  fragt der Consent-Dialog erneut. Reine Internet-Ziele funktionieren
  unverändert.
- **Tests:** Plugin-Netzwerk **16/16**, Plugin-Sandbox **10/10**, Consent
  **11/11**, Brücke **94/94**, net-policy **10 Gruppen**, Playwright **8/8**,
  I18N **334 Texte / 599 Übersetzungen, 0 offen**, Syntax **67/67**.
- **Details:** [docs/PLUGINS.md](docs/PLUGINS.md) und
  [docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md).
- **Hardware:** **58/58 auf 3.40.0.** Das VPK `52121C03…` wurde auf einer
  echten PS Vita installiert (`install true`, Version 3.40.0 im Boot-Log
  bestätigt) und mit `-AllPages` vollständig geprüft
  (`build/hardware/v400-retry2.txt`, Exit 0). Die Vita war zwischenzeitlich
  offline (Absturz); der Lauf wurde nach der Rückkehr vollständig beendet.
  3.40.0 enthält keine Vita-Änderungen; das VPK trägt nur die neue
  Versionskennung. 3.39.0 bleibt als Historie dokumentiert.

### Früher: 3.39.0

- **Deck-Backup ist jetzt end-to-end abgesichert.** Die Logik für automatische
  Deck-Sicherungen liegt in der neuen, testbaren Kapselung
  `electron/deck-backup.js` (Kodieren/Dekodieren, Dateinamen, Retention); die
  PC-App (`main.js`) nutzt sie. Verhalten und Dateiformat bleiben unverändert.
- **Was erstmals geprüft wird:** der AES-256-GCM-Roundtrip der automatischen
  Sicherungen, dass die Datei keinen Klartext (`"pages"`) enthält, falscher und
  fehlender Schlüssel, ein gekipptes Byte im Ciphertext (GCM-Auth-Tag), der
  Klartext-Fallback bei `ui.backupEncrypt:false`, die Ablehnung von
  Passwort-Snapshots (`vitadeck-config-secure`), kaputtes/leeres/fremdes JSON
  sowie Pfad-Traversal bei Backup-Namen und Retention
  (`backupCount`/`backupDays`).
- **Neue E2E-Suite** `tests/e2e/deck-backup.spec.js` (3 Tests, echter Electron
  und Preload-IPC): verschlüsselt anlegen → Datei prüfen → lesen → Deck ändern
  → wiederherstellen → Config zurückschreiben; Manipulation, Müll und Traversal
  ohne Absturz; Klartext-Modus und Retention.
- **Bewusste, dokumentierte Verhaltensänderungen:** klare Meldung bei falschem
  Schlüssel/GCM-Fehler, Klartext-JSON ohne `pages` wird abgelehnt, Backup-Namen
  mit Pfadanteilen werden abgelehnt.
- **Ehrliche Grenzen:** Die automatische Sicherung ist maschinengebunden (ein
  anderer Rechner kann sie nicht entschlüsseln), der Klartext-Fallback ohne
  `safeStorage`-Schlüssel ist bewusst und dokumentiert, und es gibt keinen
  Schutz gegen Malware im selben Benutzerkonto. `.vddeck` schützt Integrität
  und Herkunft, **nicht** Vertraulichkeit. Details:
  [docs/BACKUP.md](docs/BACKUP.md).
- **Tests:** Deck-Backup **24/24**, Brücke **94/94**, Secure-Config **OK**,
  Playwright **8/8** (3 neue Backup-Tests), Syntax **66/66**.
- **Hardware:** **58/58 auf 3.39.0.** Das VPK `C7C121BD…` wurde auf einer
  echten PS Vita installiert (`install true`) und mit `-AllPages` vollständig
  geprüft (`build/hardware/v390.txt`, Exit 0), inklusive Galerie und
  Screenshot-Upload. 3.39.0 enthält keine Vita-Änderungen; das VPK trägt die
  neue Versionskennung. 3.38.0 bleibt als Historie dokumentiert.

### Früher: 3.38.0

- **Persistenter Audit-Trim-Checkpoint:** Die Audit-Kette
  (`audit-chain.json`) hat jetzt Format **v2**
  (`{ version, entries, checkpoint }`) und wird weiterhin atomar geschrieben
  (temp + rename). Alte v1-Arrays bleiben lesbar und werden beim nächsten
  Eintrag migriert.
- **Der Checkpoint sitzt am Kettenanfang:** Er hält `count`, das kumulierte
  `dropped`, `firstHash`, `firstPrevHash`, `at`, `anchor` (SHA-256 über
  canonical JSON) und `mac` (HMAC-SHA256 mit eigenem, über `safeStorage`
  geschütztem `audit-key.bin`; ohne `safeStorage` bleibt `mac` leer).
- **Was jetzt auffällt:** Kürzung des Anfangs, Austausch des Anfangs – auch
  mit selbstkonsistent neu berechneten Hashes –, ein nachträglich
  abgeschnittenes Ende (`count`-Abgleich) und ein manipulierter Anker oder MAC
  (`reason: checkpoint` bzw. `checkpoint-mac`). Das frühere Trim-Flag ging
  beim Neustart verloren; `trimmed`/`dropped` bleiben jetzt erhalten.
- **Status und Export:** `auditStatus()` liefert zusätzlich `anchored`
  (`hmac`/`hash`/`none`), `dropped`, `checkpointAt` und `macVerified`;
  `audit:export` enthält `audit: { status, checkpoint, entries }` – nur Hashes
  und Metadaten, keine Nutzdaten.
- **Ehrliche Grenzen:** Ohne Schlüssel kann jemand mit Schreibzugriff Kette
  und Checkpoint konsistent neu berechnen. Mit `safeStorage`-Schlüssel gilt
  die Grenze des Benutzerkontos. Auf einem fremden Rechner ist der MAC nicht
  prüfbar (`anchored: "hash"`, `macVerified: false`), die Kette bleibt
  prüfbar. Die v1-Vergangenheit ist nicht beweisbar – die Migration verankert
  ab jetzt mit `dropped: 0`. Details: [docs/AUDIT.md](docs/AUDIT.md).
- **Tests:** Audit-Checkpoint **12/12**, Brücke **94/94**, Ops **37 OK**,
  Syntax **64/64**; zusätzlich adversarial **9/9**.
- **Hardware:** **58/58 auf 3.38.0.** Das VPK `BA5B9100…` wurde auf einer
  echten PS Vita installiert (`install true`) und mit `-AllPages` vollständig
  geprüft: **58/58** (`build/hardware/v380.txt`, Exit 0), inklusive Galerie und
  Screenshot-Upload. 3.38.0 enthält keine Vita-Änderungen; das VPK trägt die
  neue Versionskennung.

### Früher: 3.37.0

- **Geräterechte gelten jetzt auch für Roh-Remote-Eingaben:** Bisher prüfte
  `POST /api/remote` nur `actions`, nicht die Button-Allowlist;
  `body.deviceId` war ungeprüft, Touch umging die Allowlist, und Zielgeräte
  mit eigener Allowlist wurden nicht geprüft. Jetzt nutzt `/api/remote`
  dieselbe Autorisierung wie `/api/devices/remote`: Zielprüfung (ohne
  `manageDevices` nur das eigene Gerät), danach die Allowlist des Aufrufers
  **und jedes** Zielgeräts.
- **Roh-Masken mit Allowlist:** Erlaubt sind nur noch **L1/R1** für den
  Seitenwechsel. **Touch ist gesperrt**, weil Koordinaten nicht auf erlaubte
  Button-IDs abbildbar sind. Ein Verstoß lehnt die gesamte Anfrage ab (kein
  Teilversand bei `all`/Gruppen) und nennt das Gerät.
- **Bewusste Verhaltensänderung:** Ein gekoppeltes Gerät ohne `deviceId`
  steuert jetzt **sich selbst**, statt in die globale Queue zu schreiben.
  PIN-Aufrufer (Dashboard, Stream-Deck-Plugin, Hardware-Test) bleiben
  unverändert und nutzen ohne `deviceId` weiterhin die globale Queue.
- **Auch PIN-Admin betroffen:** Wer ausdrücklich ein Gerät mit eigener
  Allowlist anspricht, wird abgelehnt – die Einschränkung des Zielgeräts gilt
  unabhängig vom Aufrufer. Der Admin kann die Rechte ändern, wenn er das nicht
  will.
- **Tests:** Brücke **94/94** (8 neue Fälle), net-policy **10 Gruppen**,
  Consent **11/11**, Sandbox **10/10**.
- **Hardware 58/58 auf 3.37.0:** Das VPK `E8574BD2…` wurde auf einer echten
  PS Vita installiert (`install true`) und mit `-AllPages` vollständig geprüft:
  **58/58** (`build/hardware/v370.txt`, Exit 0), inklusive Galerie und
  Screenshot-Upload. Der Lauf bestätigt zugleich, dass die PIN-Remote-Pfade
  (Dashboard, Hardware-Test) durch die Rechte-Härtung nicht gebrochen sind.
  Die Vita-Quellen sind gegenüber 3.36.0 unverändert.

### Früher: 3.36.0

- **SSRF-Härtung gegen DNS-Rebinding bei Webhooks:** Das Modul
  `electron/net-policy.js` löst den Zielnamen pro Hop genau **einmal** auf,
  prüft **alle** Records und **pinnt** die Verbindung an die geprüfte
  Adresse; Redirects werden erneut gepinnt, lokale Namen sind ohne Opt-in
  blockiert. Queue, drei Versuche, Backoff und Dead-Letter bleiben unverändert.
- **Hardware 58/58 auf 3.36.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft: **58/58** (`build/hardware/v360.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
  Das VPK trägt die Versionskennung 3.36.0, die Vita-Quellen sind gegenüber
  3.35.0 unverändert.

### Früher: 3.35.0

- **Berechtigungs-Zustimmung (Consent):** Plugins deklarieren ihre Rechte
  (`network`, `files`, `bridge`). Ohne Zustimmung werden sie nicht geladen und
  erscheinen als `blocked` mit `pendingPermissions`; der Dialog fragt jedes
  Recht einzeln per Checkbox ab. Eine Teil-Zustimmung ist gültig
  (`granted = erlaubt ∩ deklariert`); abgelehnte Rechte zeigen „abgelehnt" und
  bleiben im Runner gesperrt.
- **Erneut gefragt** wird bei einem neu deklarierten Recht oder – nur bei
  unsignierten Plugins – bei geändertem `moduleHash` (Code-Änderung).
  Signierte und vertraute Plugins werden bei reiner Code-Änderung nicht erneut
  gefragt, weil Signatur und Trust das abdecken. Im Stale-Fall gilt
  fail-closed: nichts wird ohne neue Zustimmung gewährt,
  `consentPreviousPermissions` hakt die früher erlaubten Rechte im Dialog vor.
- **Record und IPC:** `ui.pluginConsent` speichert `permissions`, `declared`,
  `at`, `moduleHash` und `publisher`; der Host validiert die Zustimmung gegen
  die deklarierten Rechte, ein Uninstall löscht den Record.
  `plugins:setConsent(id, permissions)` setzt die Zustimmung; `list()`/`logs()`
  liefern `grantedPermissions`, `pendingPermissions`, `consentDenied`,
  `consentPreviousPermissions`, `consentRequired`, `consentStale` und
  `consentAt`.
- **Oberfläche:** Rechte-Badges (erlaubt/offen/abgelehnt), Block
  „Berechtigungen offen" mit Button, Dialog mit `role="dialog"`,
  Fokus-Falle, Escape und Fokus-Rückgabe. Die Vorbelegung aktiviert offene
  Rechte, bei Stale nur die bisher erlaubten; „Erlauben"/„Ablehnen" schließen
  ab. Der Katalog zeigt die Rechte und öffnet den Dialog nach der Installation.
- **Sicherheitsmodell:** Consent entscheidet über die Capabilities, die
  Isolation liefert weiterhin QuickJS bzw. die Prozess-Trennung. Speicher- und
  Zeitgrenzen gelten unabhängig von der Zustimmung.
- **Hardware 58/58 auf 3.35.0:** Die Version wurde auf einer echten PS Vita
  mit `-AllPages` vollständig geprüft: **58/58** (`build/hardware/v350.txt`,
  Exit 0), inklusive Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.
  Die Vita-Quellen sind unverändert; das VPK trägt die Versionskennung 3.35.0.

### Früher: 3.34.0

- **QuickJS-Plugin-Sandbox:** Plugins laufen in einer QuickJS-WASM-Isolate
  (`electron/plugin-quickjs.js`) statt in V8. Der Gast sieht keine
  V8-/Node-Objekte: kein `require`, `process`, `Buffer`, `fs`, `net`,
  `import()` oder `WebAssembly`. Der Host ist nur über JSON-RPC erreichbar
  (`__vitaCall` etc.); Host-Referenzen werden nicht in den Gastcode gereicht.
- **Runtime wählen:** `quickjs` ist der Standard für unsignierte und nicht
  vertraute Plugins. `runtime: 'node'` ist nur für **signierte und vertraute**
  Plugins erlaubt und wird sonst mit klarer Meldung blockiert – **kein
  stiller Node-Fallback**. Das Feld `runtime` ist nur im kanonischen Manifest,
  wenn es gesetzt ist; alte Signaturen bleiben gültig, eine nachträgliche
  Änderung bricht die Signatur.
- **Grenzen pro Aktion:** 16 MB Heap, 512 KB Stack, 5 s Interrupt und ein
  Watchdog gegen nie auflösende Promises. Die Quelldatei ist auf 1 MB
  begrenzt.
- **Permissions:** `network`, `files` und `bridge` prüft der Runner, nicht der
  Gast. `ctx.fetch` nur `http:`/`https:` (1 MB, 5 s), `ctx.files` mit
  `realpath`-Schutz gegen Traversal/Symlinks (1 MB), `ctx.bridge.get` nur GET
  mit Allowlist, `ctx.action` maximal vier Ebenen.
- **Plugin-API v2:** `async (ctx, payload)`; die alte Form `{ title, run }`
  bleibt gültig. `list()`/`logs()` liefern `runtime`, `sandbox`,
  `memoryLimit` und `lastError`.
- **Hardware:** 3.34.0 wurde auf einer echten PS Vita mit `-AllPages`
  vollständig geprüft: **58/58** (`build/hardware/v340.txt`, Exit 0), inklusive
  Galerie-Mehrfachauswahl/-Löschen und Screenshot-Upload.

Die QuickJS-Isolate ist die Vertraulichkeitsgrenze gegen bösartigen
Plugin-Code. `runtime: 'node'` bleibt die dokumentierte Vertrauensgrenze
(Signatur + `moduleHash`, keine Vertraulichkeit).

### Früher: 3.33.1

- **Galerie-Eingaben:** In der Screenshot-Galerie gilt jetzt eine klare
  Reihenfolge: **SELECT** markiert, **□** löscht (bzw. die markierten),
  **✕** sendet erneut, **○** schließt. **L1/R1** sortieren, **L2** startet und
  stoppt die Diashow. Vorher stoppte jede Eingabe während der Diashow nur die
  Diashow und schluckte die Taste; jetzt stoppt sie gezielt über **L2** oder
  **○**.
- **Screenshot-Upload:** Uploads sind auf **2 MiB** begrenzt
  (`MAX_SCREENSHOT_BYTES`). Zu große Dateien werden sauber mit **HTTP 413**
  abgelehnt; der letzte gültige Screenshot bleibt erhalten.
- **Vita-Netzwerk:** Ein laufender Screenshot-Upload blockiert keine
  Remote-Eingaben und Statusabrufe mehr (globaler HTTP-Mutex entfernt,
  Keep-Alive nur für GET). Dadurch reagiert die Vita auch während eines
  Uploads sofort.
- **Hardware:** 3.33.1 wurde vollständig auf der Vita geprüft – **58/58**
  Prüfungen bestanden, inklusive Galerie und Screenshot-Upload.

### Früher: 3.33.0

- **Multi-Vita:** Jedes gekoppelte Gerät hat eine eigene Remote-Warteschlange.
  Unter **Verbindung** lassen sich **Gerätegruppen** anlegen; Aktionen und
  Seitenwechsel gehen an ein **Gerät**, eine **Gruppe** oder **Alle**.
  Globale bzw. PWA-Eingaben wirken als Fallback, und der Status zeigt jedes
  Gerät einzeln.
- **Webhook-Queue:** Fehlgeschlagene Webhooks werden bis zu dreimal mit
  Backoff (1/5/15 s) versucht und landen danach in der Dead-Letter-Liste.
  Mit Secret sendet Vita Deck `X-Vita-Signature` und `X-Vita-Timestamp`;
  Ziele werden gegen SSRF geprüft. **Erneut versuchen** und **Liste leeren**
  benötigen das Recht `manageDevices`.
- **Plugins:** Plugins laufen isoliert in einem eigenen Prozess und deklarieren
  `network`, `files` und/oder `bridge`. Geladen werden standardmäßig nur
  **signierte und vertraute** Plugins (Ed25519 + `moduleHash`, Trust-Store).
  Unsignierte Plugins nur bewusst über `pluginsAllowUnsigned`; Katalog-Updates
  sind atomar mit Rollback.
- **Deck-Merge:** Beim Import lässt sich das Deck **zusammenführen**:
  Drei-Wege-Abgleich mit Konfliktliste, Vorschau-Hash und optionaler
  Seitenauswahl, bevor übernommen wird.
- **Editor:** Tasten-Gesundheit und Heatmap zeigen Fehler, Dauer und Nutzung
  der letzten Ausführungen.
- **Stream Deck:** Dynamische Kachelbilder mit Badges und Cooldown,
  Multi-Actions mit bis zu acht Schritten (30-s-Gesamtlimit), Dial und
  Aktivitätsseiten.
- **Windows & OBS:** JumpList, Taskbar-Fortschritt und Benachrichtigungs-Klick;
  OBS-WebSocket v5 wechselt die Szene passend zur Aktivität. Geteilte Inhalte
  aus Windows öffnen die PWA direkt im Dashboard.
- **Vita:** Gesten-Schalter (Wischen/Halten), Seiten-Hintergründe, Sortierung
  der Galerie nach Name/Größe/Datum, Diashow (3 s), Farbenblind-Palette,
  Schrift 100/115/130 %, RAM-/VRAM-Anzeige und ein korrigierter
  Screenshot-Rahmen.
- **Betrieb:** Audit-Hashkette, Log-Rotation, Crash-Watchdog, eindeutiges
  Smoke-Profil, SBOM und Lizenzbericht, `npm run verify:repro` sowie
  `npm run health:score`.
- **Sicherheit:** SSRF-Schutz für Bridge und Webhooks, Geräte-Rechte für
  Multi-Vita-Ziele, gehärteter Plugin-Katalog, CSV- und Portable-Hash-Schutz.
  Die Prozess-Isolation von Plugins erhöht die Verfügbarkeit, ist aber keine
  Sicherheitsgrenze gegen bösartigen nativen Code.

### Früher: 3.32.0

- **Automation 2.0:** Regeln mit **Zeitfenster** und **Aktivitätsfilter**;
  pro Regel bis zu vier Aktionen (Seite, Toast, Webhook, Profil). Dazu
  **Snooze**, **Trockenlauf** und eine **Regel-Historie**.
- **Betrieb:** **Audit-Export** als JSON oder CSV, **OpenAPI** unter
  `/openapi.json`, lesbare Doku unter `/docs`; die PWA bietet Schnellaktionen
  und lokale Hinweise.
- **Editor:** **Lint-Autofix**, echte **Canvas-Miniaturen** im Deck-Verlauf und
  eine **Tasten-Heatmap**.
- **Vita:** **Farbenblind-Palette**, UI-Schrift **100/115/130 %**, RAM-/VRAM-
  Telemetrie, **Toast-Verlauf** (`△`), **Galerie-Favoriten** (`START` + Datei)
  und **OLED-Pixelshift** alle 30 Minuten.
- **Plugins:** **Manager** zum Aktivieren/Deaktivieren, Neu laden, Logs und
  Berechtigungen. Deaktivierte Plugins laden keinen Code.
- **Backups:** **AES-256-GCM**-Snapshots mit **Retention**
  (`backupCount`/`backupDays`) und **Vorschau**; `.vddeck`-Bundles mit SHA-256
  und optionaler Ed25519-Signatur.
- **Portable-Update:** Rollback-Kopie und erneute SHA-512-Prüfung vor dem
  Einspielen.
- **Stream Deck:** **Multi-Actions** mit bis zu acht Schritten,
  **Dial-Seitenwechsel** und **Aktivitätsseiten**.
- **Sicherheit:** Gast-Redaktion für Webhooks, CSV-Injection-Schutz,
  Custom-Op-Allowlist und Portable-Hash-Prüfung.
- **Vita-Stabilität:** Screenshot-Erzeugung/-Upload laufen außerhalb des
  UI-Threads; `state_shot_seq` wird erst nach Abschluss gesetzt.

> **Hardware-Hinweis:** 3.32.0 wurde nicht vollständig auf der Vita geprüft,
> weil das Gerät während der Tests offline ging (FTP 1337/Vitacompanion 1338
> nicht erreichbar). Ein Teillauf bestätigte 25 OK inklusive Item-/Loadout-
> Details; 58/58 zuletzt auf 3.31.0.

### Früher: 3.31.0

- **Toast-Verlauf:** `△` zeigt die letzten acht Meldungen.
- **Galerie-Favoriten:** `START` markiert Aufnahmen und schützt sie.
- **OLED-Pixelshift:** Oberfläche verschiebt sich alle 30 Minuten.

### Früher: 3.24.0

- **Charakter:** Auswahl im Dashboard filtert Loadouts und Status; eine
  Deck-Taste mit Aktion **Charakter wechseln** schaltet direkt um.
- **Detail-Suche:** In jeder Detailansicht **L1** drücken und suchen; leerer
  Text hebt den Filter auf.

### Früher: 3.23.0

- **Editor:** Deck-Linter, interaktive Vorschau, Tasten-Snippets, Seiten
  per Drag sortieren.
- **Spiel:** Charaktere, Loadout-Präflight, Xûr-Countdown, Offline-Cache.
- **Sicherheit:** PIN-freie PWA-Sitzung, 60-Minuten-Gastlink, Origin-Schutz.
- **Vita:** Aktionsverlauf in der Diagnose, Sortierung mit △, Akku-Automatik.
- **API:** ETag/304, Diagnose-Endpunkt, automatische GET-Wiederholung.
- **Hilfe:** FAQ-Suche, „Was ist neu“ nach Updates, Farbenblind-Palette.

### Früher: 3.22.0

- **Benachrichtigungen:** Regeln für Poststelle, Tresor, Checkliste und Xûr
  mit Schwelle und Cooldown direkt in der App.
- **Vita:** **O** geht eine Detailansicht zurück, **□** filtert auf Aktionen.
- **Editor:** 960×544-Vorschau, Auswahl füllen/leeren, Seite oder Taste aus
  einer Sicherung übernehmen.
- **PWA:** Aktionen werden offline vorgemerkt und automatisch nachgesendet.
- **Hilfe:** **F1** zeigt alle Tastenkürzel; **Strg+S** speichert sofort.
- **Qualität:** axe-Test, Leistungsbudgets, Reconnect-Soak, Winget/Scoop.

### Früher: 3.21.0

- **Offline:** Bei PC-Ausfall merkt sich die Vita bis zu acht Tastendrücke
  und sendet sie nach der Rückkehr automatisch (Diagnose zeigt die Anzahl).
- **Handy-Fernsteuerung:** Das Web-Dashboard hat ein D-Pad mit X/O/□/△,
  SELECT/START/L1/R1.
- **Editor:** Markierte Kacheln gemeinsam ziehen, Seiten als Vorlage sichern,
  Seite/Profil einzeln exportieren und importieren.
- **Tageslicht-Theme** und Endpunkt-Latenzen im Doctor.
- **Stream Deck:** Aktion „Vita-Seite wechseln“ (Zielseite 1–8).
- **Automatik:** OpenAPI-Abgleich, CI mit Playwright, nächtlicher Soak,
  visuelle Screenshot-Tests.

### Früher: 3.20.0

- **Galerie:** Wischen wechselt die Aufnahme; **SELECT** markiert mehrere,
  **□** löscht alle markierten, **△** leert weiterhin alles.
- **Seiten-Overlay:** Jede Seite zeigt ein Miniaturraster ihrer Tasten.
- **Editor:** **Strg+Ziehen** dupliziert eine Taste (neue ID), Ziehen tauscht.
- **Workflow:** Parameter als Schlüssel/Wert-Formular mit **+ Parameter**.
- **Englisch:** Labels, Toasts, Dialoge und dynamische Meldungen sind übersetzt.
- **Pairing-Test:** Playwright prüft Kopplung, Token und Geräterechte.

### Früher: 3.19.0

- **Vita-Details:** Zeilen antippen (Checkliste abhaken/löschen,
  Erinnerungen löschen), Cursor mit **HOCH/RUNTER**, neue Einträge per
  **START** über die Tastatur.
- **Tasten-Sperrzeit** (0–60 s) gegen Doppeldrücke, **Aktions-Audit** je
  Gerät und **Live-Seite** je gekoppelter Vita.
- **Icon-Bibliothek** unter **Verbindung** (Vorschau/Löschen) und
  **Vorlagen-Galerie** im Editor.
- **Updates:** Release-Notes im Feed, Fortschritt mit MB und KB/s.
- **Befehlspalette:** **R1** filtert (Alle/Seiten/Tasten/Ansichten/Aktionen);
  Seitenwechsel mit kurzem Fade.
- **PWA offline:** Dashboard lädt ohne PC-Netz aus dem Cache.
- **Tests:** Playwright-E2E, Status-Budget, Hardware 55/55.

### Früher: 3.18.0


- **Destiny-2-Tool 1.5.4:** **HMAC-Signatur** unter **Verbindung**,
  **Tool-Suche** mit Suchbegriff, neue Ansichten **Notizen**,
  **Erinnerungen**, **Queue & API** und **Digest-Vorschau**.
- **Tasten:** Aktionen **Notizen anzeigen**, **Erinnerungen anzeigen**,
  **Queue & API anzeigen**, **Digest-Vorschau anzeigen** und **Tool-Suche**.
- **API-Explorer:** Alle neuen Endpunkte inklusive `/metrics`, `/audit` und
  `/changelog` freigegeben.

### Basis 3.18.0

- **Eigene Tasten-Icons:** Im Editor „Eigenes PNG …“ wählen; das Bild wird
  als `item:<id>` gespeichert und auf die Vita übertragen.
- **Galerie:** Miniaturen in der Liste; zweimal **△** leert die Galerie.
- **Server-Fingerprint:** Im Dashboard und in der Vita-Diagnose sichtbar;
  beim Koppeln vergleichen.
- **Stream Deck:** Der Drehregler zeigt nach dem Wechsel Seitenname und
  Position.
- **Themes:** Crimson, Graphite und Silver unter **Akzent**.
- **Hilfe:** About-Karte mit Logo, Version, Fingerprint und Support-Bundle.
- **Vita:** Logo-Splash beim Start.

### Basis 3.18.0

- **Logo & Farben:** Das Eagle-/FREAKITOUT-Logo ist App-Icon, LiveArea,
  Installer-Header/-Sidebar, Stream-Deck-Icon und im Einrichtungsbildschirm
  der Vita. Akzentfarbe ist Logo-Rot `#e11b22`, dazu Schwarz, Graphit und
  Silber.
- **Standard-Deck:** Tasten nutzen Rot, Silber und Graphit; Grün bleibt für
  Erfolgs-/Online-Zustände.

### Basis 3.15.0

- **Seiten umbenennen/sortieren:** Im Seiten-Overlay **START** für den Namen
  (Systemtastatur) und **L1/R1** zum Verschieben.
- **Galerie-Vorschau:** Die gewählte Aufnahme erscheint als Bild rechts neben
  der Liste.
- **Tasten-Allowlist:** Pro Gerät nur bestimmte Tasten freigeben; ohne
  Auswahl bleiben alle erlaubt.
- **Delta-Updates:** Der Feed enthält die Blockmap; Updates laden nur
  geänderte Blöcke.

### Basis 3.14.0

- **Screenshot-Galerie:** **SELECT lange drücken** öffnet die Aufnahmen auf der Vita.
  **X** lädt die Auswahl erneut hoch, **□** löscht sie, **O** schließt.
- **Seiten verwalten:** Im Seiten-Overlay **□** = neue Seite, **△** =
  löschen, **SELECT** = duplizieren. Die PC-App prüft das Recht
  **Deck ändern** und erlaubt höchstens 8 Seiten.
- **Deck-Editor:** **Strg+A** wählt alle Tasten, **Entf** leert sie; die
  Pfeiltasten folgen dem Raster der Seite (auch 4×3 und 5×2).
- **Stream Deck:** Der Property Inspector lädt Seiten und Tasten direkt aus
  der Brücke; **Neu laden** aktualisiert die Listen.

### Basis 3.13.0

- **OLED-/Akku-Modus:** Unter **ANZEIGE** „OLED-Schoner“ auf 30 s, 60 s,
  2 min oder „Immer an“ stellen. Die App dimmt, eine Eingabe weckt sie.
- **Buchstaben-Tastatur:** In der Befehlspalette **START** drücken, wenn die
  Systemtastatur fehlt; A–Z, LEER, DEL, OK und ABBR per Steuerkreuz/Touch.
- **Palette-Verlauf:** die letzten fünf Befehle stehen bei leerer Suche oben.
- **Loadout-Kacheln:** rote Punkte markieren fehlende Items.
- **Geräte:** Schreibaktionen getrennt sperren und Ablauf (7/30/90 Tage)
  setzen; die Brücke antwortet danach mit 403/401.

### Basis 3.12.0

- **Einmal-Kopplungscode:** Unter **Verbindung** einen sechsstelligen Code
  erzeugen (5 Minuten gültig). Er steckt im QR-Code und wird nach der
  Kopplung ungültig; **Neuer Code** erzeugt Ersatz. Die Vita akzeptiert ihn
  im Feld **PIN/Code**.
- **Geräte-Rechte:** In der Geräteliste pro Vita festlegen, ob sie
  **Aktionen**, **Screenshots**, **Logs**, **Deck-Änderungen** oder
  **Geräteverwaltung** darf. Standard: alles außer Geräteverwaltung.
- **Sicherheit:** Die Brücke lehnt unerlaubte Endpunkte mit HTTP 403 ab.

### Basis 3.11.0

- **Loadout-Kacheln mit vier Icons:** Loadout-Tasten zeigen auf der Vita ein
  **2×2-Raster** der ersten vier Items. Echte Item-PNGs werden im Hintergrund
  geladen; bis dahin erscheinen die Typ-Icons als Fallback.
- **Kompatibel mit allen Rastern:** Auf 4×3-Seiten werden die vier Icons
  automatisch verkleinert, damit Name und Untertitel Platz behalten.

### Basis 3.10.0

- **Item-Details:** Aktion **Item-Details** im Deck-Editor oder **Als Detail**
  im Tool-Browser. Die Vita zeigt Perks, Werte, Power, Fundort und den
  Wishlist-Status (`GODROLL`, `FAST`, `WUNSCH`) mit Treffer-Notiz und Quelle.
- **Scrollen:** Die Item-Seite nutzt die bekannte Detailansicht; Steuerkreuz
  oder die Pfeile blättern durch Perks und Werte.

### Basis 3.9.0

- **Befehlspalette:** **L1+R1** oder die Aktion **Befehlspalette** öffnet
  eine durchsuchbare Liste aller Seiten, Tasten, Tool-Ansichten und
  Schnellaktionen.
- **Suchtastatur:** **X** auf dem Suchfeld öffnet die Vita-Systemtastatur;
  Treffer werden unscharf gefiltert. **X** führt den markierten Befehl aus.
- **Startwert pro Taste:** Im Ziel der Palette-Taste kann ein Suchwort stehen
  (z. B. `Feld`), das die Liste direkt vorfiltert.

### Basis 3.8.0

- **Raster:** Jede Seite kann **4×2**, **4×3** (12 Tasten) oder **5×2**
  (10 Tasten) nutzen. Die Auswahl steht oben im Deck-Editor.
- **Verschieben:** Kachel antippen, **Verschieben** wählen und die Zielkachel
  antippen. Die Reihenfolge wird sofort auf dem PC gespeichert.
- **Dauerbetrieb:** Die Vita hält Auto-Suspend und OLED aus, solange das Deck
  läuft; die Verbindung bleibt auch nach längerer Pause erreichbar.

### Basis 3.7.0

- **Live-Kacheln:** Im Deck-Editor **Live-Kachel** wählen; Ziele Postfach,
  Xûr, Reset, Nightfall und Tresor.
- **Stream Deck:** Tasten zeigen Titel/Farbe/Badge, Encoder wechselt die
  Tool-Ansicht.
- **PWA:** Dashboard im Browser installierbar; Manifest und Service Worker
  sind eingebaut.

### Basis 3.6.0

- **Seitenwahl:** Seitenanzeige antippen, Seite aus der Liste wählen.
- **Benachrichtigungen:** gleiche Titel werden gruppiert; **Ruhezeit** unter
  ANZEIGE einstellbar.
- **Diagnose:** Latenz und Watchdog für hängende Verbindungen.

### Basis 3.5.0

- **Profile:** **Profile exportieren/importieren** unter Verbindung; nach drei
  Fehlversuchen wechselt die Vita automatisch auf das nächste Profil.
- **Geräte:** **Geräte** in den Einstellungen listet Kopplungen und entfernt
  fremde Geräte.
- **Plugins:** **Plugins** zeigt Name, Version und Aktionsanzahl.
- **Connection-Pooling:** kurze Keep-Alive-Verbindungen, automatischer
  Neuaufbau bei Fehlern.

### Basis 3.4.0

- **ANZEIGE** in den Einstellungen: Schrift 150 %, hoher Kontrast,
  Farbpaletten und Rear-Touch-Modus.
- **Benannte Profile:** Profilname aus `name=` wird im Untertitel angezeigt.
- **Loadout-Vorschau:** bis zu vier Item-Icons im Tool-Browser.
- **Fault-Test:** `npm run test:fault`.

### Basis 3.3.0

- **Mehr …** im Kontextmenü: Icon, Farbe, Ausblenden, Zurücksetzen und
  Rückgängig für die ausgewählte Taste.
- **Benachrichtigungen:** Zeile öffnet die Zielseite; **AKTIV/STUMM**
  schaltet Kategorien stumm.

### Basis 3.2.0

- **Einstellungen:** Aufgeräumtes Layout ohne Überlappungen, QR-Kamera-Vorschau
  mit Abbrechen, Schriftgröße 100/115/130 %.
- **Bearbeiten:** Bildschirmtastatur mit Groß/klein, Cursor, Löschen, Leeren
  und Zeichenzähler.
- **Status:** Aktions-Overlay mit Warteschlange, Offline-Banner mit letztem
  Stand und Idle-Uhr.
- **Diagnose:** **LOGS** sendet Vita-Logs an den PC.
- **Tool-Browser:** Suche, Seltenheitsfilter, Power und Icon-Cache-Leeren.

### Basis 3.1.0

- **Echte Item-Icons:** Im Tool-Browser unter **Verbindung** lädt jede Zeile
  das Bungie-Icon aus dem Manifest-Pfad des Destiny-2-Tools. **Als Icon**
  übernimmt es auf die ausgewählte Deck-Taste.
- **Automatischer Cache:** Die PNGs werden unter `%APPDATA%\Vita Deck\icons`
  gespeichert; die Vita lädt sie über die Brücke nach
  `ux0:data/vitadeck/icons/`.

### Basis 3.0.0

- **QR-Kopplung:** Unter **Verbindung** zeigt die PC-App den Kopplungscode
  als QR-Bild. Auf der Vita in den Einstellungen **QR-CODE SCANNEN** wählen
  und die Frontkamera auf den Code richten.
- **Kamera-Hinweis:** Der Scan läuft bis zu 20 Sekunden. PSTV ohne Kamera
  weiterhin IP/PIN manuell eintragen.

### Basis 2.9.0

- **Sprache:** Oben rechts **DE/EN** schaltet die Vita-Oberfläche zwischen
  Deutsch und Englisch um. Menüs, Dialoge und Hinweise sind übersetzt;
  Deck-Texte kommen weiterhin aus der PC-Konfiguration.

### Basis 2.8.0

- **Schnellbearbeitung:** Im Kontextmenü **Titel ändern** oder
  **Untertitel ändern** wählen; die Bildschirmtastatur tippt den Text.
  **Speichern** legt die Änderung lokal in `overrides.txt` ab.
- **Tastaturzugang:** **Quadrat** öffnet das Kontextmenü der ausgewählten
  Taste.

### Basis 2.7.0

- **PNG-Atlas:** Deck- und Item-Typ-Icons kommen aus `atlas.png`; die
  Akzentfarbe färbt die eingebauten Icons weiterhin ein.
- **Eigene Icons:** PNGs unter `assets/vita/icons/` ablegen, danach
  `python tools/make-atlas.py` und den VPK-Build starten.
- **Eigene TTF:** `assets/vita/font.ttf` ablegen; ohne Datei bleibt die
  Systemschrift aktiv.
- **Details:** `docs/ICONS-FONTS.md`.

### Basis 2.6.0

- **Plugin-System:** Unter **Verbindung → Plugins** lokale JavaScript-Dateien
  aus dem Plugin-Ordner laden und als **Plugin-Aktion** im Deck verwenden.
- **Stream-Deck-Plugin:** **Stream-Deck-Plugin** speichert
  `VitaDeck.streamDeckPlugin`; nach der Installation in der Elgato-Software
  Adresse, Port, PIN und Aktion eintragen.
- **Plugin-Doku:** `docs/PLUGINS.md` und `docs/examples/hello-plugin.js`.

### Basis 2.5.0

- **Mehrserver-Profile:** In den Einstellungen mit **‹ PROFIL 1/3 ›** zwischen
  bis zu drei Servern wechseln. Jedes Profil hat eigene IP, Port, PIN und
  Kopplung.
- **Kontextmenü:** Taste länger als 0,6 s halten; dann **Ausführen**,
  **Loadout-Details** oder **Abbrechen** wählen.
- **Action-Queue:** Weitere Aktionen werden eingereiht und nach der laufenden
  Aktion automatisch gesendet.
- **Hold-to-Confirm:** Tasten mit Bestätigung lösen erst nach 1,2 s Halten aus.
- **Schriftgröße:** Oben rechts **Aa SCHRIFT** schaltet zwischen 100 % und
  115 % um.
- **Kopplungscode:** Die PC-App zeigt unter **Verbindung** einen
  `vitadeck://pair`-Code zum Kopieren.

### Basis 2.4.0

- **Per-Activity-Theme:** Pro Aktivität eine Akzentpalette wählen; die Vita lädt
  die Config beim Wechsel neu.
- **Automatisches Loadout:** Pro Aktivität ein Loadout hinterlegen und **Auto**
  aktivieren. Es wird beim erkannten Wechsel angewendet.
- **Aktivitätsprofile** zeigen Seite, Theme und Loadout-Hinweis.

### Basis 2.3.0

- **Aktivitätsprofile:** Unter **Aktivitätsprofile** pro Raid, Nightfall, PvP
  und Dungeon eine Seite und ein Loadout hinterlegen. Die Vita nutzt die Seite,
  der PC zeigt einen Loadout-Hinweis.
- **LAN-Galerie:** **Im Browser öffnen** zeigt die Galerie unter
  `/gallery?pin=…` und lädt `.vddeck`-Dateien herunter.

### Basis 2.2.0

- **Benachrichtigungszentrum:** Glocke im Vita-Header mit Zähler; Tippen öffnet
  die letzten Hinweise zu Postfach, Xûr, Reset, Akku und Fehlern.
- **Benachrichtigungs-Historie:** Die Brücke hält die letzten 20 Hinweise und
  liefert sie als `notices` an die Vita.

### Basis 2.1.0

- **PC-Tool-Browser:** Unter **Verbindung → Händler, Godrolls & Loadouts**
  Wunschrollen, Items und Loadouts ansehen; Loadouts direkt anwenden.
- **Web-Dashboard mit Steuerung:** Im Browser Deck-Seiten und Tasten laden und
  Aktionen auslösen.

### Basis 2.0.0

- **Activity-aware Decks:** Im Deck-Editor **Aktivitätsseite** aktivieren und
  Seiten mit „Raid“, „Nightfall“, „Dungeon“ oder „PvP“ im Namen anlegen.
- **Tasten-Heatmap und Smart Page:** Nutzung im Dashboard sehen und daraus eine
  Seite mit den häufigsten Aktionen erzeugen.
- **Deck-Galerie:** Decks lokal speichern, auflisten und laden.
- **Web-Dashboard:** Button **Web-Dashboard** öffnet eine Browser-Ansicht mit
  Status, Ansichten, Akku und Screenshot.

### Basis 1.9.0

- **2×2- und Full-Width-Kacheln:** Unter **Größe** Breite (1–4) und Höhe (1–2)
  wählen. Leere Tasten schaffen Platz im Raster.
- **Status-Cache auf der Vita:** Letzter Status inklusive Views startet sofort,
  auch wenn der PC noch nicht antwortet.
- **OLED-Schutz:** Der Bildschirm dimmt nach 60 Sekunden Inaktivität.
- **Rear-Touch:** Detailansicht scrollen; mit zwei Fingern die Seite wechseln.
- **Wake-on-LAN:** Die Vita merkt sich die PC-MAC und sendet aus dem
  Offline-Screen ein Magic Packet.

### Basis 1.8.0

- **Ein-Klick-D2-Integration:** Unter **Verbindung → Destiny 2 Tool** die
  Stream-Deck-API automatisch aktivieren; Tool-Config wird vorher gesichert.
- **Stream-Deck-Profilimport:** `.streamDeckProfile`, ZIP oder Profilordner
  laden; Seiten und D2-Website-Aktionen werden übernommen.
- **Workflow-Debugger:** Trockenlauf im Builder, Ergebnisanzeige und Variablen
  wie `{{postmaster}}`, `{{vault}}`, `{{xurActive}}`, `{{player}}`.
- **Zeitpläne bearbeiten:** Bedingungen (online, Postfach ≥ 18, Xûr, offene
  Checkliste) und Lauf-Historie.
- **Livebild bis 4 fps** und **Screenshot-Vergleich** mit zwei Bildern.
- **CI-Workflow** für Node-Tests und UI-Smoke unter Windows.

### Basis 1.7.0

- **2×1-Kacheln:** Unter **Breite** eine Taste auf zwei Spalten stellen. Eine
  leere achte Taste schafft Platz im Raster.
- **Akkuschonmodus:** Im Deck-Editor aktivieren; die Vita läuft dann mit 30 fps
  und lädt Statusdaten nur alle 20 Sekunden.
- **Workflow- und Batch-Builder:** Schritte anlegen, verschieben und mit
  Parametern/Bedingungen versehen; Vorlagen für Weekly, Xûr, Poststelle und
  Nightfall.
- **Trockenlauf:** `dryRun` für Loadout, Batch, Workflow, Digest und Poststelle.
- **API-Explorer:** Unter **Verbindung → API-Explorer** beliebige Tool-Pfade mit
  GET/POST/PATCH/DELETE und JSON-Body testen.
- **D2-Integrationsassistent:** Der Doctor unterscheidet Tool offline, API
  deaktiviert, Token ungültig und Lesemodus.
- **Offline-Cache:** Letzte gute Daten bleiben bei einem Tool-Neustart sichtbar.
- **Signierte Updates:** Ed25519-Signatur für Feed und Prüfsummen.
- **Händler-/Godroll-Ansichten**, **Screenshot-Export als ZIP** und
  **IPv6-Allowlist**.
- **Einrichtungskarte** auf dem Dashboard mit vier Live-Schritten.

### Basis 1.6.1

- **Destiny-2-API 1.5:** Neue Tastenaktionen für Händler, Sammlung, Wochenplan,
  Händler-Filter, Rüstungs-Picker, Postfach-Zähler, Xûr-Erinnerung, Batch,
  Workflow, Webhook-Test, Job-Abbruch sowie nächstes/vorheriges Loadout und
  nächste/vorherige Tool-Ansicht.
- **Live-Daten:** Aktivitäten, Nightfall, Saison und Crafting als Ansichten,
  Stat-Tasten und Badges.
- **Freie API-Anfragen:** Eigene Aktion mit `GET`, `POST`, `PATCH`, `DELETE`
  und optionalem JSON-Body, z. B. für `/items`, `/search`, `/notes`,
  `/reminders` und `/queue`.
- **Sicherheit:** Tool-API-Aufrufe folgen keinen Redirects; der Tool-Token
  bleibt ausschließlich im PC.

### Basis 1.6.0

- **Vita-Update:** Im Update-Hinweis **Vita jetzt aktualisieren** drücken.
- **Tray:** Schließen legt das Fenster in den Tray; Start minimiert ist in
  **Allgemein** aktivierbar. Windows-Toasts für Postfach, Xûr, Reset und Fehler.
- **Zeitpläne:** Unter **Verbindung → Zeitpläne** Aktion, Zeit und Rhythmus
  wählen.
- **Sicher exportieren/importieren:** Passwortgeschützte `.vdcfg`-Datei mit
  AES-256-GCM/scrypt.
- **Pairing-Audit und IP-Allowlist:** direkt unter der Vita-Brücke.
- **Telemetrie:** Akku, RAM, Uptime und WLAN im Vita-Panel/Doctor.
- **Strg+K:** Befehlspalette für alle wichtigen Aktionen.
- **Backup-Diff, Loadout-Browser, Screenshot-Galerie** und **2 fps Livebild**.

### Basis 1.5.0

### Doctor

**Doctor** prüft Brücke, LAN, Destiny-2-API, Token, Zeitabgleich, VPK, Speicher,
Logs, Firewall und Backups. Jede Warnung bietet einen Reparatur-Button.
„Verbindung neu prüfen“ startet Doctor und Aktualisierung zusammen.

### Geräte und Backups

- Unter **Verbindung → Gekoppelte Geräte** Vitas umbenennen, Token zurücksetzen
  oder alle Geräte trennen.
- Unter **Doctor → Backup-Browser** Deck- und Konfigurations-Snapshots
  **ansehen (Vorschau)** und wiederherstellen.
- Konfigurations-Snapshots werden automatisch höchstens alle fünf Minuten
  angelegt; Deck-Snapshots zusätzlich manuell.
- **Aufbewahrung:** `backupCount` (1–50) und `backupDays` (1–365) begrenzen die
  Zahl bzw. das Alter der Sicherungen.
- **Verschlüsselung:** Snapshots liegen mit **AES-256-GCM** verschlüsselt vor.
  Ältere Klartext-Snapshots bleiben lesbar.
- **Audit-Export:** Geräte-, Pairing- und Aktions-Audit als JSON oder CSV
  exportieren; CSV-Zellen sind gegen Formel-Injection gehärtet.

### Decks teilen

- **Deck exportieren** erzeugt eine `.vddeck`-Datei mit **SHA-256**; mit
  hinterlegtem Schlüssel zusätzlich eine **Ed25519**-Signatur.
- **Deck importieren** oder Drag&Drop auf die Vita-Vorschau prüft Seiten/Tasten
  und legt vorher eine Sicherung an.
- **Favoriten-Seite** erzeugt aus allen mit ★ markierten Tasten eine Seite.
- **Verlauf** zeigt alle Undo-Stände und springt direkt dorthin; die Karten
  nutzen jetzt echte Canvas-Miniaturen.

### Livebild und Metriken

- **Livebild starten** sendet bis zu 60 Sekunden lang 1 Bild/s. Im Livebild
  werden keine Archivkopien angelegt.
- **Wiederholen** startet die letzte Aktion erneut; D2-Latenz und
  Schutzschalter stehen im Dashboard/Doctor.

### Updates

- Update-URL als Basis eintragen; der Kanal **Stable/Beta** wird angehängt.
- **Vorherige Version …** startet ein früheres Setup für einen Rollback.

---

## 14. Dateien und Pfade

| Datei | Pfad |
|---|---|
| PC-Konfiguration | `%APPDATA%\Vita Deck\config.json` |
| PC-Protokoll | `%APPDATA%\Vita Deck\logs\vita-deck.log` |
| Vita-Einstellungen | `ux0:data/vitadeck/settings.txt` |
| VPK | `dist/VitaDeck.vpk` |
| PC-Installer | `release/Vita Deck Setup 3.41.1.exe` |
| PC-Portable | `release/Vita Deck 3.41.1.exe` |
| Audit-Kette | `%APPDATA%\Vita Deck\audit-chain.json` (Format v2 mit Checkpoint) |
| Audit-Schlüssel | `%APPDATA%\Vita Deck\audit-key.bin` (nur mit `safeStorage`) |
| Deck-Sicherungen | `%APPDATA%\Vita Deck\deck-backups\deck-<Zeitstempel>.json` |
| Backup-Schlüssel | `%APPDATA%\Vita Deck\backup-key.bin` (nur mit `safeStorage`, maschinengebunden) |

Die Vita-Einstellungen können notfalls per VitaShell bearbeitet werden:

```
ip=192.168.1.10
port=7374
pin=424242
```

Nach einer Änderung die App neu starten.
