# Netzwerk, Allowlist und HTTPS

Vita Deck ist fuer das vertrauenswuerdige Heimnetz gebaut. Die Vita-App spricht
HTTP mit der PC-Bruecke; ein TLS-Stack auf der Vita waere ein eigener,
grosser Ausbau. Fuer hoehere Anforderungen gibt es zwei Wege.

## IP-Allowlist

Unter **Verbindung -> Vita-Bruecke -> IP-Allowlist** koennen IPv4-/IPv6-
Adressen und CIDR-Bereiche eingetragen werden, z. B.:

```text
192.168.1.0/24, 10.0.0.5, 2001:db8::/32
```

Leer bedeutet alle IPs. Die Pruefung greift vor Kopplung und allen Daten-
Endpunkten; `/api/ping` bleibt fuer Diagnose erreichbar. Nicht erlaubte
Adressen erhalten HTTP 403 und werden protokolliert.

## Kopplungs-Audit

Jeder Kopplungsversuch landet mit Zeit, IP, Name, Konsolen-ID und Ergebnis
(`success`, `denied`, `invalid`, `expired`) im Bereich **Verbindung ->
Kopplungs-Audit**. Die letzten 100 Eintraege werden in der Konfiguration
gespeichert.

## HTTPS ueber Reverse-Proxy

Wenn die Bruecke nicht direkt im LAN erreichbar sein soll, kann ein lokaler
Reverse-Proxy TLS terminieren. Die Vita muss dann die Proxy-Adresse und den
Proxy-Port als Server eintragen.

Beispiel mit Caddy (`Caddyfile`):

```text
https://vita-deck.example.lan {
    reverse_proxy 127.0.0.1:7374
    tls internal
}
```

Wichtig:

- Das Proxy-Zertifikat muss auf der Vita nicht installiert werden, weil die
  Vita-App HTTP spricht. Der Proxy stellt TLS nur fuer andere Clients bereit.
- Fuer echten mTLS-Zugriff muss der Proxy Client-Zertifikate pruefen und die
  Vita-App ueber einen lokalen HTTP-Listener anbinden.
- Den Port `7374` nicht direkt ins Internet weiterleiten.
- Die Bruecke bleibt auf `127.0.0.1` oder die LAN-IP gebunden; die Allowlist
  sollte die Proxy-/Vita-Adressen enthalten.

## Webhook-SSRF und DNS-Pinning

Ausgehende Webhooks werden vor jedem Verbindungsaufbau gegen SSRF geprueft.
Seit 3.35.0 wird DNS dabei **einmal** pro Hop aufgeloest und das Ergebnis
gepinnt:

1. Die Bridge loest den Zielnamen genau einmal auf (`lookup`, alle Records)
   und prueft **jeden** Datensatz. Gemischte Antworten aus oeffentlichen und
   privaten Adressen werden komplett blockiert.
2. Die Verbindung geht anschliessend an genau die gepruefte Adresse
   (IP-Pinning). Ein zweites, unabhaengiges DNS-Lookup beim Verbindungsaufbau
   findet nicht statt; damit ist DNS-Rebinding (erste Antwort oeffentlich,
   zweite Antwort `127.0.0.1`) wirkungslos.
3. `Host`-Header, TLS-SNI (`servername`) und Zertifikatspruefung verwenden
   weiter den **Hostnamen**, nicht die IP. Ein gueltiges Zertifikat fuer
   `hooks.example.com` bleibt also erforderlich.
4. Redirects (301/302/303/307/308) werden hop-weise erneut aufgeloest und
   erneut gepinnt; maximal drei Weiterleitungen.
5. Lokale Namen (`localhost`, `*.localhost`, `*.local`, `*.internal`,
   `*.home.arpa`) sind ohne Opt-in blockiert. Link-Local
   (`169.254.0.0/16`, `fe80::/10`), Multicast und `0.0.0.0` bleiben auch mit
   Opt-in gesperrt.

`ui.webhookAllowPrivate: true` ist eine bewusste Opt-in-Ausnahme fuer
Loopback- und private Ziele im eigenen Netz (z. B. Homelab-Dienste). Sie
lockert nur Loopback/private Netze, nie Link-Local oder Multicast.

Verbleibende Grenzen:

- Ein Angreifer, der DNS fuer einen Namen kontrolliert und ihn auf eine
  oeffentliche IP zeigt, die er selbst betreibt, betreibt damit keinen SSRF:
  Die Bridge verbindet sich zu genau dieser oeffentlichen Adresse.
- Der OS-Resolver-Cache kann eine bereits aufgeloeste Adresse liefern; das
  ist unkritisch, weil die Verbindung an das Ergebnis dieser einen Aufloesung
  gebunden wird.
- Ein vorgeschalteter transparenter Proxy oder eine lokal manipulierte
  Hosts-Datei kann Ziele umleiten. Beides liegt ausserhalb der Bridge.

## Plugins und `ctx.fetch`

Lokale Plugins nutzen fuer `ctx.fetch` **dieselbe** Policy wie Webhooks
(`electron/net-policy.js`: `resolveTarget` + `pinnedRequest`). Damit gelten
Aufloesung, Pruefung und IP-Pinning an einer Stelle fuer beide Wege:

1. Das Ziel wird pro Anfrage **genau einmal** aufgeloest und **jeder**
   Datensatz geprueft. Ein oeffentlicher Name, der (auch) auf `127.0.0.1`
   zeigt, wird ohne Opt-in abgelehnt.
2. Die Verbindung geht an die gepruefte Adresse (`agent: false`); `Host` und
   TLS-SNI bleiben der Hostname. Ein `Host`-Header aus den Plugin-Optionen
   wird verworfen.
3. **`network` allein bedeutet oeffentliches Internet.** Loopback
   (`127.0.0.0/8`, `::1`), private Netze (`10/8`, `172.16/12`, `192.168/16`,
   `100.64/10`, `fc00::/7`) und lokale Namen (`localhost`, `*.localhost`,
   `*.local`, `*.internal`, `*.home.arpa`) bleiben gesperrt.
4. **`network-private`** ist das ausdrueckliche Opt-in fuer diese Ziele und
   setzt `network` voraus. Ohne `network` ist `ctx.fetch` komplett gesperrt.
5. **Link-Local, Multicast und reservierte Adressen bleiben immer gesperrt**,
   auch mit `network-private`. Dazu gehoert `169.254.169.254`
   (Cloud-Metadaten) ebenso wie `fe80::/10`, `224.0.0.0/4`, `0.0.0.0` und
   `::`.
6. **Redirects werden nicht verfolgt.** Ein 3xx geht inklusive
   `Location`-Header als Antwort an das Plugin. Folgt das Plugin ihm, ist der
   naechste Aufruf eine neue Anfrage mit neuer Pruefung und neuem Pin.
7. Grenzen: nur `http:`/`https:`, 100–5000 ms, 32 Antwort-Header, 1 MB
   Antwort-Body. Groessere Antworten werden mit einem klaren Fehler abgelehnt
   – kein stilles Kuerzen. Beim **Webhook-Pfad** bleibt es bei 64 KiB: Dort
   wird nur der Body verworfen, Status und Header bleiben erhalten
   (Zustellung gilt als erfolgreich).

Warum eine **eigene** Zustimmung fuer `network-private`: `network` heisst
"darf ins Internet". Lokale Dienste sind ein anderes Risiko – die Bruecke
selbst (`127.0.0.1:7374`), OBS, Router-Oberflaechen oder
Cloud-Metadaten-Endpunkte. Ein Plugin, das nur Wetterdaten abruft, soll
diesen Weg nicht still mitbekommen. Die Oberflaeche fragt `network-private`
deshalb separat ab; ein Plugin, das es neu deklariert, loest eine erneute
Zustimmung aus.

Grenze: Die Policy gilt fuer die QuickJS-Sandbox. Ein **signiertes und
vertrautes** Node-Plugin (`runtime: 'node'`) hat vollen Node-Zugriff und kann
`http`/`net` direkt nutzen; dort greift `ctx.fetch`-Pinning nicht. Die
Vertrauensgrenze ist in diesem Fall Signatur + Trust, nicht die Sandbox.

## Weitere Haertung

- **Verschluesselter Config-Export:** **Sicher exportieren** nutzt
  AES-256-GCM mit scrypt; ohne Passwort ist die Datei nicht lesbar.
- **Token-Reset:** Einzelne Geräte unter **Gekoppelte Geräte -> Token neu**
  invalidieren.
- **Pairing-Freigabe:** Neue Geraete muessen am PC bestaetigt werden.
- **Logs:** PINs, Tokens und Kopplungsdaten werden vor dem Schreiben redigiert.
