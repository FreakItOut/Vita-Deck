# Icons, PNG-Atlas und TTF-Schriften

## PNG-Atlas

Die Vita-App lädt beim Start `app0:atlas.png`. Der Atlas wird aus
`tools/make-atlas.py` erzeugt und enthält:

- die eingebauten Deck-Icons (`postmaster`, `vault`, `star`, `calendar`,
  `xur`, `flag`, `loadout`, `grid`, `overlay`, `refresh`, `pulse`, `build`,
  `back`, `collection`, `vendor`, `week`, `settings`, `check`, `bolt`)
- Item-Typ-Icons (`weapon`, `armor`, `engram`, `material`)
- eigene PNG-Icons aus `assets/vita/icons/*.png`

Der Dateiname wird zum Icon-Namen. `assets/vita/icons/exotic.png` ergibt im
Deck-Editor den Icon-Namen `exotic`. Eigene Icons werden nicht eingefärbt,
die eingebauten Icons übernehmen die Akzentfarbe der Kachel.

Nach neuen Icons:

```powershell
python tools/make-atlas.py
powershell -ExecutionPolicy Bypass -File tools/build-vita.ps1
```

`make-atlas.py` schreibt auch `vita/src/atlas_icons.h` mit der Namensliste.
Der Atlas ist 512 × 256 Pixel (8 Spalten, 4 Zeilen); bei mehr als 32 Icons
wächst die Höhe auf 512 Pixel.

## Echte Item-Icons

Das Destiny-2-Tool liefert zu Inventar-, Händler- und Godroll-Items die
Icon-Pfade aus seinem Bungie-Manifest (z. B.
`/common/destiny2_content/icons/….png`). Vita Deck lädt diese PNGs
automatisch von `www.bungie.net`, validiert die PNG-Signatur und cached sie
unter `%APPDATA%\Vita Deck\icons` (portable:
`VitaDeckData\icons`).

Im Tool-Browser zeigt **Als Icon** das gewählte Item als Icon der aktuellen
Deck-Taste. Die Taste erhält intern `item:<hash>`; beim nächsten Statusabruf
lädt die Vita das PNG über `/api/icon?hash=…` nach
`ux0:data/vitadeck/icons/<hash>.png` und zeichnet es direkt.

Ohne Tool-Verbindung bleiben die eingebauten Icons und eigene PNG-Packs
unter `assets/vita/icons/` verfügbar.

## Lokale Overrides

Die Schnellbearbeitung auf der Vita schreibt:

```
ux0:data/vitadeck/overrides.txt
```

Format: `id<TAB>Titel<TAB>Untertitel` je Zeile, maximal 16 Einträge.
Die Werte überschreiben nur die Anzeige auf dieser Vita; die
Deck-Konfiguration auf dem PC bleibt unverändert.

## TTF-Schriften

Standardmäßig nutzt die Vita die Systemschrift (PVF). Optional kann eine
TTF-Datei als `assets/vita/font.ttf` abgelegt werden. Der Build packt sie
als `app0:font.ttf` ins VPK; die App lädt sie nur, wenn die Datei vorhanden
ist. Ohne Datei bleibt die PVF-Schrift aktiv.

Wegen Lizenzrechten wird keine TTF mitgeliefert. Geeignet sind Schriften,
deren Lizenz die Einbettung erlaubt (z. B. SIL Open Font License).
