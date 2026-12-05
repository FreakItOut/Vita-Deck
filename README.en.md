<p align="center"><img src="assets/icon.png" width="148" alt="Vita Deck Logo"></p>

[Deutsch](README.md) · **English**

# Vita Deck

**The Stream Deck of the Destiny 2 Tool – on the PlayStation Vita.**

Vita Deck combines the Stream Deck function of FreakItOut's Destiny 2 Tool with a native PlayStation Vita app. The PC app sets everything up, translates securely between Vita and tool and provides a configurable keypad with live data. Actions such as emptying the Postmaster, Weekly Digest, loadouts or tool views can be triggered directly on the Vita OLED.

Detailed step-by-step guide: [ANLEITUNG.md](ANLEITUNG.md) · Verification report: [VERIFICATION.md](VERIFICATION.md) · Testing on a real Vita: [docs/HARDWARE-VITA.md](docs/HARDWARE-VITA.md) · Destiny 2 API: [docs/DESTINY2-API.md](docs/DESTINY2-API.md) · Signing & updates: [docs/SIGNING-UPDATES.md](docs/SIGNING-UPDATES.md) · Network & HTTPS: [docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md) · Audit chain & checkpoint: [docs/AUDIT.md](docs/AUDIT.md) · Publishing: [docs/PUBLISHING.md](docs/PUBLISHING.md)

![Overview](screenshots/dashboard.png)

![Deck Editor](screenshots/deck.png)

![Doctor](screenshots/doctor.png)

## What is included?

| Component | Description |
|---|---|
| **Vita app** | Native C app for the PlayStation Vita (VPK, 960 × 544, touch + buttons) |
| **PC app** | Electron app for Windows with Deck Editor, live preview, connection test and log |
| **Bridge** | Local HTTP proxy with PIN protection, UDP server discovery and live badges |
| **VPK** | Prebuilt at [`dist/VitaDeck.vpk`](dist/VitaDeck.vpk) and [`assets/vita/VitaDeck.vpk`](assets/vita/VitaDeck.vpk) |
| **PC installer** | `release/Vita Deck Setup 3.41.1.exe` (NSIS) and `release/Vita Deck 3.41.1.exe` (portable) |
| **Checksums** | `release/SHA256SUMS.txt` (VPK, portable, setup, bundled VPK) |
| **Changelog** | [CHANGELOG.md](CHANGELOG.md) |

## New in 3.41.1

3.41.1 **replaces 3.41.0**. The gallery fix there waited inline in the
render path; the frames became so long that fast remote inputs were
lost (hardware: "gallery multi-select failed").

- **Texture lifetime (fix A2):** Textures are no longer released inline or explicitly
  when the gallery is closed/deleted. A deferred-free list is processed
  **once per frame** in `ui_present()` after `swap_buffers` with a wait;
  the cache stays size-limited and is cleared on exit.
- **Lossless remote inputs:** ring buffer (8) in the shared state instead of a
  single slot. The worker writes every new `remote_id`, the UI takes up to
  8 per frame **under lock into a local array**, releases the lock and
  only then applies `handle_pad`/`handle_touch`. `remote_min_at` discards
  inputs from an earlier session (`remote stale pre-boot`).
- **Robustness:** worker watchdog (dedicated thread, 12 s, closes the socket
  hard, `worker-status-watchdog`), UI heartbeat `ui-phase.txt` (~1/s with
  frame counter), request phases `worker-status-send/-recv/-done/-timeout`,
  icon timeout from 12 s to **4 s**.
- **Test tools:** `tools/vita-soak.ps1` and `tools/vita-outage-test.ps1`;
  `/test/reset` in the Vita3K test server now also clears the remote queues.
- **Tests:** gallery stress **10× open/close with 24 captures** and **5×
  mark/delete with refill** (`deleted=2`); **3× `-AllPages` 58/58**;
  10-minute soak **107 rounds, 107 page changes, 26× gallery, 26× palette,
  26/26 screenshots, 0 errors, 0 device losses**; outage test (server off for
  30 s) OK, `queue-overflow: 0`, `remote-stale: 0`. Syntax **67/67**, bridge
  **94/94**, plugin network **16/16**, plugin sandbox **10/10**, consent
  **11/11**, Playwright **8/8**.
- **Honest limit:** The cause of the earlier freeze is not proven down to the
  fault PC (no exception handler in the SDK). The demonstrable triggers are
  fixed; the watchdog prevents future endless blocks.
  `ui-phase.txt`/`phase.txt` remain in the build for diagnostics.

Hardware: **58/58 on the final 3.41.1 VPK** (`98877D09…`): real Vita,
`install true`, version 3.41.1 in the boot log, `-AllPages`
(`build/hardware/v411-final.txt`, exit 0). 5-minute soak on the same VPK:
**53 rounds, 53 page changes OK, 13× gallery, 13× palette, 13/13
screenshots, 0 errors, 0 device losses**
(`build/soak/soak-20261128-132515.txt`). 3.41.0 remains as history
(gallery regression, replaced by 3.41.1).

**Remaining limits:** sporadic `screenshot upload code=-2` (retry kicks in,
no crash), hardware matrix, code signing/HTTPS hosting and the limits of
plugin isolation (`runtime: 'node'` remains the trust boundary). Delta VPKs
remain not worthwhile.

## Feature set

- **Multi-Vita:** separate remote queue per device, device groups and
  targets **Device**, **Group** or **All** for actions and page changes;
  global inputs act as a fallback, the status is shown per device.
- **Webhook queue:** queue with three attempts, backoff
  (1/5/15 s), dead-letter list, HMAC signature plus timestamp and
  SSRF protection. Secrets are encrypted and redacted; retry is
  reserved for `manageDevices`.
- **Plugin security:** QuickJS WASM sandbox for untrusted plugins
  (no V8/Node objects, only JSON-RPC to the host; 16 MB heap, 5 s interrupt).
  `runtime: 'node'` only signed+trusted, otherwise visibly blocked.
  Permissions (`network`, `network-private`, `files`, `bridge`) are checked
  centrally in the runner and confirmed individually by the user (consent,
  partial approval possible). Ed25519 signature with `moduleHash`, trust store
  and by default only signed+trusted plugins (`pluginsAllowUnsigned` as opt-in).
  Catalog updates are atomic with rollback.
- **Deck merge:** three-way merge with `previewHash`, conflict list
  and page selection (`onlyPages`); key health and heatmap show
  runtime errors in the editor.
- **Windows & OBS:** JumpList, taskbar progress and click on
  notifications; obs-websocket v5 with scene mapping per activity;
  shared content lands in the dashboard via PWA share.
- **Operations:** audit hash chain, log rotation, crash watchdog, SBOM/licenses,
  `npm run verify:repro` and `npm run health:score`.
- **Automation 2.0:** time windows, activity filters, up to four actions per
  rule (page, toast, webhook, profile), snooze, dry run and rule history.
- **Audit & API docs:** audit export as JSON/CSV, OpenAPI at
  `/openapi.json`, readable overview at `/docs`; the PWA offers
  quick actions and local hints.
- **Editor helpers:** lint autofix, real canvas thumbnails in deck history and
  a key heatmap of usage.
- **Vita polish:** gesture switches (swipe/hold), page backgrounds,
  gallery sorting by name/size/date and slideshow, colorblind palette,
  UI font 100/115/130 %, RAM/VRAM telemetry, toast history (`△`),
  gallery favorites (`START` + file) and OLED pixel shift every 30 minutes.
- **Plugin manager:** enable/disable, reload, logs and
  permissions per plugin; disabled plugins load no code.
- **Secure backups:** AES-256-GCM snapshots with retention
  (`backupCount`/`backupDays`) and preview; `.vddeck` bundles with SHA-256 and
  optional Ed25519 signature. Formats, fallback and limits:
  [docs/BACKUP.md](docs/BACKUP.md).
- **Robust updates:** portable update with rollback copy and repeated
  SHA-512 check.
- **Stream Deck:** multi-actions with up to eight steps, page changes via
  the dial and activity pages.
- **Security:** guest redaction for webhooks, CSV injection protection,
  allowlist for custom operations and portable hash check. Plugin `ctx.fetch`
  validates target addresses and pins the connection; local targets need
  `network-private` ([docs/NETWORK-SECURITY.md](docs/NETWORK-SECURITY.md)).
- **Full Stream Deck parity**: all read endpoints of the Destiny 2 Tool (`/summary`, `/status`, `/inventory`, `/weekly`, `/xur`, `/priorities`, `/loadouts`, `/loadout`, `/actions`, `/checklist`, `/materials`, `/postmaster`, `/reset`, `/version`, `/commands`) and all actions (`view`, `loadout`, `loadout-missing`, `loadout-detail`, `checklist`, `checklist-toggle`, `checklist-add`, `checklist-reset`, `overlay` with `show/hide/enter/leave`, `click-through`, `inventory`, `postmaster`, `dashboard`, `settings`, `notes`, `mini`, `xur`, `refresh-inventory`, `refresh-wishlist`, `refresh`, `digest`, `collect-postmaster`, `game/launch`).
- **Destiny 2 Tool look**: red/black, same typography, card and chip look on PC app and Vita.
- **Loadout details**: items, mods and artifact perks of a loadout as their own Vita detail view. Short press of the loadout key = apply, long press or **□** = details.
- **Safe Mode & diagnostics**: **L1** on startup ignores the deck cache. **△** opens diagnostics with version, memory, views, last action and buttons for cache reset and reload.
- **Crash log**: `boot.log` is rotated per session; after a crash the last state is available as `crash-info.txt`.
- **Macros**: up to 8 API steps per key, separated by semicolons, optionally with `POST `.
- **Comfort in the PC editor**: key search, template preview, automatic deck backup and "Undo".
- **Offline loadouts**: the last loaded loadout state is saved and can fill the template even without a running tool.
- **Token protection**: the Destiny token is stored encrypted via DPAPI on Windows.
- **Offline cache**: the last loaded deck also starts without a PC; the Vita reconnects automatically.
- **Up to 12 keys per page, up to 8 pages** – with icon, color, subtitle, badge and optional confirmation.
- **Destiny 2 Tool 1.5.4**: HMAC signature, **tool search** and new views for **notes**, **reminders**, **queue & API** and **digest preview**.
- **Custom key icons**: upload PNG in the editor (max. 512 KB); the image is stored as `item:<id>` and transferred to the Vita.
- **Gallery thumbnails**: 160×90 previews in the list; **△△** clears the gallery including thumbnails.
- **Server fingerprint**: `XXXX-XXXX-XXXX` in the dashboard, in help and in Vita diagnostics; compare when pairing.
- **Brand themes**: Crimson, Graphite and Silver; Stream Deck dial shows page name and position.
- **Logo & brand**: eagle/FREAKITOUT logo as app, LiveArea, installer and Stream Deck icon; accent color logo red `#e11b22` with black, graphite and silver.
- **Deck grid**: per page **4×2** (8), **4×3** (12) or **5×2** (10 keys); flat tiles scale icon and text automatically.
- **Moving keys**: **Move** in the context menu, then tap the target tile; the order is saved directly.
- **Continuous operation**: auto-suspend and OLED shutdown are reset every 5 seconds while the deck runs.
- **Command palette**: **L1+R1** or the **Command palette** action opens a searchable list of all pages, keys, views and quick actions; search uses the Vita system keyboard (IME).
- **Item details**: **Item details** action or **As detail** in the tool browser; the Vita shows perks, stats, power, source and wishlist status (`GODROLL`/`FAST`/`WISHLIST`) with scrolling.
- **Loadout tiles with four item icons**: loadout keys show a 2×2 grid of the first four items; real item icons are loaded afterwards, type icons serve as fallback.
- **One-time pairing & device rights**: six-digit pairing code (5 minutes, invalid after use), QR/manual; per Vita controllable whether it may perform actions, screenshots, logs, deck changes or device management.
- **OLED/battery mode**: dims after 30/60/120 s and wakes on input; dynamic frame rate (60/30/15 fps) saves battery. Plus a **letter keyboard** as IME fallback, palette history, missing-item dots and a robust screenshot upload retry.
- **Screenshot gallery on the Vita**: **long press SELECT** shows the latest captures including **preview**; **X** uploads again, **□** deletes. **Page management** in the overlay: **□** new, **△** delete, **SELECT** duplicate, **START** rename, **L1/R1** move.
- **Deck Editor**: **Ctrl+A** selects all keys, **Del** clears the selection, drag & drop and arrow keys follow the page grid. The **Stream Deck Property Inspector** loads pages and keys via the bridge.
- **Fine-grained rights**: per device actions, write actions, screenshots, logs, deck changes, device management, expiry and a **key allowlist**.
- **Delta updates**: signed update feed with blockmap; the installer downloads only changed blocks.
- **Live badges**: Postmaster, vault, godrolls, checklist, Xûr, quests, loadouts, light level, weekly reset, materials, API commands and API version.
- **Detail views with scrolling** via D-pad or touch arrows, including Xûr offers, priorities and loadout list.
- **Page navigation** via L/R, footer arrows or touch.
- **Tap feedback** on the keys and clear connection status with "last updated".
- **Screenshot function** (SELECT + START) as PNG for quick bug reports; the PC app can request screenshots.
- **Deck profiles**: multiple decks (e.g. PvE/PvP) with create, duplicate and rename.
- **Multi-Vita**: Each paired device can be assigned its own deck profile.
- **Pairing approval + console ID**: new Vitas are confirmed on the PC; the token is bound to the console.
- **One-click setup**: upload VPK via FTP, `promote`, `settings.txt` and start – directly from the PC app.
- **Remote control**: screenshot view with D-pad, face buttons, L1/R1, SELECT/START and touch; long poll delivers immediately.
- **Vita panel on the dashboard**: image, version, IP, last contact and actions at a glance.
- **Screenshot management**: automatic rotation (default 30), "Clear images" on PC and Vita.
- **PC timezone**: clock and screenshot timestamps match PC time exactly.
- **Loadout details with action**: mods/perks with names and "Apply X loadout" directly in the detail.
- **Drag&Drop & custom templates**: swap keys, select multiple keys, save decks as a template.
- **D2 resilience**: token only in the header, request coalescing and 429 backoff.
- **Destiny 2 API 1.5:** vendor, week, collection, picker, batch, workflow, job cancel, loadout/view switch and free GET/POST/PATCH/DELETE requests.
- **New live data:** activities, Nightfall, season, crafting, vendor wish rolls and godroll items as views and badges.
- **2×1, 2×2 and full-width tiles:** free grid with editor preview.
- **Vita comfort:** status cache, OLED dimming, rear touch gestures and wake-on-LAN.
- **Activity-aware decks:** automatic page for raid, Nightfall, dungeon or PvP.
- **Heatmap & Smart Page:** evaluate usage and show the most frequent actions as a page.
- **Deck gallery and web dashboard:** manage decks locally, view status in the browser and trigger actions.
- **PC tool browser:** view and apply vendor wish rolls, godrolls and loadouts directly.
- **Vita notifications:** bell with counter and overlay for mailbox, Xûr, reset, battery and errors.
- **Activity profiles:** page, theme and loadout suggestion per raid, Nightfall, PvP and dungeon; optional automatic loadout.
- **Multi-server profiles:** store up to three PC servers on the Vita and switch in the settings overlay.
- **Context menu and action queue:** long press opens actions; several actions run one after another.
- **Pairing code:** PC generates `vitadeck://pair?host=…&port=…&pin=…` for QR and manual entry.
- **Plugin system:** local JavaScript plugins under `%APPDATA%\Vita Deck\plugins` with actions in the Deck Editor.
- **Stream Deck plugin:** `VitaDeck.streamDeckPlugin` sends keys to the Vita Deck bridge.
- **PNG atlas and custom icons:** deck icons and item type icons from `atlas.png`; custom PNGs under `assets/vita/icons`.
- **Optional TTF:** embed a custom font as `assets/vita/font.ttf`; otherwise system font.
- **Local quick edit:** change the title and subtitle of a key directly on the Vita; changes are stored in `overrides.txt`.
- **Vita language:** switch German/English directly in the Vita settings.
- **QR pairing:** PC shows a QR code; the Vita scans it with the front camera and takes over address, port and PIN.
- **Real item icons:** tool browser automatically loads Bungie manifest icons into the PC cache; **As icon** sets them on the deck key.
- **Vita UX:** tidy settings, camera preview during QR scan, better on-screen keyboard, action overlay, offline banner and idle clock.
- **Quick edit 2.0:** icon, color, hide, reset and undo per key; notifications with open/mute.
- **Display & input:** 150 % font, high contrast, four color palettes and configurable rear touch.
- **Profiles & devices:** profile export/import on PC, automatic profile fallback, device and plugin list on the Vita.
- **Page selection, notification groups and quiet hours:** page overlay, grouped hints, latency/watchdog in diagnostics.
- **Live tiles, Stream Deck feedback and PWA:** live values on the deck, key feedback/dial on Stream Deck, installable phone dashboard.
- **LAN gallery:** share decks in the browser and download as `.vddeck`.
- **Battery-saving mode:** 30 fps and 20-second refresh for longer sessions.
- **Workflow and batch builder:** steps, parameters, conditions and templates without manual JSON.
- **API explorer:** GET/POST/PATCH/DELETE with JSON body directly in the PC app.
- **D2 integration wizard:** detects tool offline, API disabled, token invalid and read mode.
- **One-click D2 integration:** enable API, generate token and save config.
- **Stream Deck profile import:** import `.streamDeckProfile`/ZIP with pages and D2 URLs.
- **Workflow debugger:** dry run, step responses and variables.
- **Schedules:** edit, conditions and run history.
- **Live image up to 4 fps** and **screenshot comparison**.
- **CI:** Node tests and UI smoke on Windows.
- **Offline cache and SSE:** last good state stays visible, events invalidate the cache.
- **Signed updates:** Ed25519 signature for `latest.yml` and `SHA256SUMS.txt`.
- **Log hygiene**: old logs are redacted; Vita logs end up in the support package.
- **Auto-update**: optional generic feed with `latest.yml`, Ed25519 signature, download and installation.
- **German/English, large font, high contrast** and keyboard control in the editor.
- **Doctor:** self-test for bridge, API, time, VPK, firewall, storage and backups.
- **Backup browser:** view and restore deck and configuration snapshots.
- **Device management:** rename Vitas, reset tokens, disconnect all devices.
- **Deck sharing:** export/import `.vddeck`, also via drag&drop.
- **Live image:** 1–2 images/s from the Vita screen, without archive copy, with remote touch.
- **Action metrics:** duration, success, D2 latency, "Repeat" and circuit breaker.
- **Update channels:** Stable/Beta, last check and rollback via an earlier setup.
- **Structured logs:** JSONL, filters, search and export.
- **Vita update:** update banner starts the one-click installation directly.
- **Tray & notifications:** background operation, starts minimized and Windows toasts.
- **Schedules:** digest, refresh, inventory, wishlist or Postmaster automatically.
- **Secure export:** AES-256-GCM/scrypt, optionally without secrets; pairing audit and IP allowlist.
- **Telemetry:** battery, RAM, uptime and Wi-Fi of the Vita in the dashboard/Doctor.
- **Command palette (Ctrl+K)**, backup diff, loadout browser and screenshot gallery.
- **HTTPS/reverse proxy:** documented allowlist and mTLS variant.
- **Full history**: undo/redo (Ctrl+Z/Y) and key clipboard (Ctrl+C/V).
- **Missing loadout parts**: items not owned are marked; rarities shown in color.
- **Read-only mode**: the tool blocks write actions; the Vita shows the mode and prevents the confirmation dialog.
- **Asynchronous actions**: progress ("step x/y") and cancel for macros.
- **Keep awake & resume**: idle timer reset, automatic reconnect with backoff.
- **Key diagnostics**: raw and pressed bits in diagnostics; L1/R1 as page-change fallback.
- **Themes**: Destiny, Solar, Void, Arc, Stasis and Strand as accent palettes.
- **Firewall & tool start**: check/create firewall rule, start Destiny 2 Tool from the app.
- **Portable & support**: real portable data storage, support package with redacted logs.
- **Security dialog** before write actions such as "Empty Postmaster".
- **PC deck editor** with 1:1 preview, live test, templates and automatic saving.
- **Auto discovery**: the Vita finds the PC via UDP broadcast; alternatively enter IP and PIN manually.
- **Security**: HMAC device pairing, signed requests with replay protection, mandatory header, origin protection, rate limits. The Destiny token stays on the PC.
- **Live sync**: deck changes are automatically transferred to the Vita on the next status request (config hash).
- **No LAN mode needed in the Destiny 2 Tool** – the bridge accesses `127.0.0.1` locally.

## Quick start

1. **Prepare the Destiny 2 Tool**
   - Start the tool and sign in to Bungie.
   - Settings → Security → **Enable Stream Deck API**.
   - Note port `7331` and the displayed **token**.
   - Optional: disable read mode, otherwise write actions are blocked.

2. **Install and start the PC app**
   - Install `release/Vita Deck Setup 3.41.1.exe` or start `release/Vita Deck 3.41.1.exe` portably.
   - Under **Connection** enter the API address `http://127.0.0.1:7331` and the token.
   - **Test connection** – the player name should appear.
   - The bridge starts automatically. Note the **server address** (e.g. `http://192.168.1.10:7374`) and **PIN**.

3. **Install the Vita app**
   - **One-click:** Under **Connection → Set up Vita** enter the Vita IP (or "Find Vita") and choose **Set up Vita automatically**. Prerequisite: VitaShell FTP (1337) and Vitacompanion (1338) are running.
   - **Manual:** copy `dist/VitaDeck.vpk` via USB or FTP to `ux0:/VitaDeck.vpk` and install it in **VitaShell** with **X**.
   - Start "Vita Deck" in the LiveArea.

4. **Connect**
   - On first start choose **Find server** or enter the PC's IP.
   - Enter port (`7374`) and the **PIN** from the PC app.
   - **Save & connect** – after a few seconds live data and keys appear.

5. **Customize the deck**
   - In the PC app under **Keypad** select keys, assign actions and test them.
   - The Vita applies changes automatically within the configured refresh interval (default: 12 s) or immediately with **SELECT**.

> **Important:** The Vita app requires a homebrew-capable Vita (e.g. HENkaku/h-encore²). A VPK cannot be installed on an unmodified Vita.

### Vita views (layout preview)

![Vita settings](screenshots/vita-settings.png)

![PIN entry on the Vita](screenshots/vita-keypad.png)

### Real hardware (firmware 3.60)

![Vita Deck on real hardware](screenshots/vita-hardware.png)

![Loadout detail on the Vita](screenshots/vita-loadout-detail.png)

![Diagnostics on the Vita](screenshots/vita-diagnostics.png)

## Detailed installation

### PC requirements

- Windows 10 or 11 (64-bit)
- Destiny 2 Tool by FreakItOut, started and signed in
- PC and Vita on the **same Wi-Fi/LAN**
- Windows firewall release for **TCP 7374** and **UDP 7375** (private networks)

### PC app

- **Installer:** `release/Vita Deck Setup 3.41.1.exe`
- **Portable:** `release/Vita Deck 3.41.1.exe` (no installation required)

The app is not signed. Windows SmartScreen may ask on first start – "More info" → "Run anyway".

Settings and deck are located under:

```
%APPDATA%\Vita Deck\config.json
%APPDATA%\Vita Deck\logs\vita-deck.log
```

### Vita app

- Vita with homebrew environment (HENkaku, h-encore² or comparable)
- `dist/VitaDeck.vpk` (1.152.104 bytes, SHA-256 `98877D096F308E1A1FBCA749032A20B195128796E1D293D59A49D67B8672FDB5`)
- VitaShell for installation

After installation **Vita Deck** appears in the LiveArea. The app stores its server data under `ux0:data/vitadeck/settings.txt`. If needed, this file can also be edited via VitaShell:

```
ip=192.168.1.10
port=7374
pin=424242
```

## Controls on the Vita

| Input | Function |
|---|---|
| **Touch** | Tap a key directly |
| **✕** | Trigger the selected key |
| **○** | Close detail view / dialog |
| **D-pad** | Move the selection |
| **L / R** | Change page |
| **SELECT** | Refresh data immediately |
| **START** | Open/close settings |
| **SELECT + START** | PNG screenshot to `ux0:data/vitadeck/screenshot.png` (plus archive under `shots/`) |

In the settings, server IP, port and PIN can be entered via the touch keypad. **Find server** starts the UDP search; found servers are shown with name and IP and can be adopted directly.

## Actions at a glance

| Action | Target in the Destiny 2 Tool | Note |
|---|---|---|
| Display | `/summary`, `/status`, `/inventory`, `/weekly`, `/xur`, `/priorities`, `/loadouts`, `/actions`, `/checklist`, `/materials`, `/postmaster`, `/reset`, `/version`, `/commands` | Opens a detail view on the Vita |
| Loadout details | `/loadout?id=…` | Items, mods and artifact perks of a loadout |
| Open view | `/action/view?view=…` | Overview, builds, week, collection, vendors |
| Apply loadout | `/action/loadout?id=…\|name=…` | Loadout list is loaded in the PC app |
| Complete loadout | `/action/loadout/missing?id=…\|name=…` | Creates only missing parts |
| Checklist | `/action/checklist`, `/action/checklist/toggle`, `/action/checklist/add`, `/action/checklist/reset` | Check off an item by text/ID, add, reset the week |
| Overlay | `/action/overlay`, `/action/overlay/show\|hide\|enter\|leave` | Show/hide or change overlay mode |
| Open window | `/action/inventory`, `/action/postmaster`, `/action/dashboard`, `/action/notes`, `/action/xur`, `/action/settings?tab=…` | Opens the matching tool page |
| System | `/action/mini`, `/action/click-through` | Mini mode or mouse passthrough |
| Reload data | `/action/refresh-inventory`, `/action/refresh-wishlist`, `/action/refresh` | Update inventory, wishlist or caches |
| Weekly Digest | `POST /action/digest` | Optional with confirmation |
| Empty Postmaster | `POST /action/collect-postmaster` | Optional with confirmation; read mode blocks |
| Launch game | `/action/game/launch` | Optional with confirmation; read mode blocks |
| Macro | up to 8 GET/POST paths | Several actions in sequence, e.g. `/action/refresh-inventory; /action/inventory` |
| Custom request | free path, GET or POST | For extensions within the tool API |
| Page / Empty | — | Local navigation or placeholder |

## Security

- On the first connection the Vita pairs via an **HMAC challenge**; the PIN is not transmitted in the process.
- Afterwards the Vita signs every request with a device-specific token (HMAC-SHA256, nonce, time window). Replays are rejected.
- New clients must send the header `X-Vita-Deck: 1`; requests with `Origin` (browser/DNS rebinding) are rejected.
- **Webhooks:** The target name is resolved exactly once per hop, all records are checked and the connection is pinned to the checked address (`electron/net-policy.js`). Redirects are resolved again and pinned again. `Host` header, TLS SNI and certificate verification remain hostname-based. An attacker who points DNS to a real public IP is not performing SSRF; the OS resolver cache/hosts file influence the single resolution, but the connection stays bound to it; there is no certificate pinning; a local, transparent proxy lies outside the bridge.
- After **8 failed login attempts per minute** the IP is blocked temporarily.
- Read requests are limited to **240/minute**, actions to **30/minute**.
- The bridge binds to all interfaces by default; under **Connection → Network interface** the LAN IP can be selected.
- The Destiny token is only used by the PC bridge and is **never sent to the Vita**.
- Support packages contain a redacted configuration and redacted logs.
- The bridge deliberately listens on the LAN so the Vita can reach the PC. The port should not be forwarded to the internet.

## Development

### Requirements

- Node.js 20+ (only for building yourself)
- Python 3 with Pillow (only for rebuilding the Vita graphics: `python -m pip install pillow`)
- VitaSDK with `libvita2d` (only for the VPK build)

### Start the PC app

```powershell
npm install
npm start
```

### Demo without Destiny 2 Tool

```powershell
npm run mock
```

The mock runs at `http://127.0.0.1:7331` with the token `0123456789abcdef0123456789abcdef`. Enter it in the PC app and test. `tools/seed-demo-config.js` creates a matching demo configuration (development only).

### Test with Vita3K

```powershell
npm run test:vita3k
```

Starts a mock of the Destiny 2 Tool and the bridge on port `7376` with PIN `424242` and a loadout deck. In Vita3K, enter the **LAN IP of the PC** as the Vita IP (not `127.0.0.1`), port `7376`, PIN `424242`. The VPK is installed in Vita3K via **File → Install Archive (.vpk)** or as a command-line argument. Fonts require the Vita3K firmware font package.

### Build the VPK

```powershell
npm run assets
npm run build:vita
```

The script looks for `VITASDK` or `%LOCALAPPDATA%\Temp\opencode\vitasdk-current` and `C:\vitasdk`. Result: `dist/VitaDeck.vpk` and a copy under `assets/vita/VitaDeck.vpk` for the PC app. All ZIP timestamps are normalized to a fixed value so that the same source state produces the same VPK hash.

### Package the PC app

```powershell
npm run dist
```

`dist` first creates the assets and the VPK from the current sources, then the portable/NSIS builds, checksums and `release/latest.yml`. Finally `tools/check-release.js` checks the version, hashes and the bundled VPK. Signing and the update feed are described in [docs/SIGNING-UPDATES.md](docs/SIGNING-UPDATES.md).

Results are located under `release/`.

### Tests

```powershell
npm run test          # bridge, parser, signature, migration, Stream Deck import, contract and fuzz
npm run test:bridge   # bridge + mock, 94 tests
npm run test:deck-backup # deck backup, 24 checks
npm run test:plugin-sandbox # QuickJS sandbox, 10 tests
npm run test:redact   # PIN/token redaction, 9 patterns
npm run test:deck     # .vddeck export/import
npm run test:secure   # AES-GCM config export, min. 8 characters
npm run test:signature # Ed25519 update signature
npm run test:migration # config migration v3/v4
npm run test:streamdeck # .streamDeckProfile import
npm run test:d2-integration # API activation + token + backup
npm run test:contract  # Destiny 2 paths against the tool source file
npm run test:parser   # C parser, 61 checks
npm run test:e2e      # Playwright: UI, pairing, backup E2E, visual, axe (8 tests)
npm run test:i18n     # EN translations (332 texts, 564 translations)
npm run test:perf     # status size, latency, startup, memory
npm run test:protocol # legacy status and footer
npm run test:coverage # c8 coverage of the bridge
npm run test:fuzz     # 600 random configurations
npm run test:soak     # long-run harness against the running bridge
npm run verify:vpk    # 8-bit palette, TITLE_ID, LiveArea sizes
npm run smoke:ui      # PC interface + language/contrast test
npm run test:hardware -- -AllPages
npm run test:hardware:all
```

The parser test uses the same C code as the Vita app and checks, among other things, umlauts, badges, detail views and config hashes.

## Project structure

```
electron/          PC app: main process, bridge, configuration, preload,
                   IP utils, network rules (net-policy.js) and
                   Ed25519 update signature
renderer/          PC interface (HTML/CSS/JS)
vita/src/          Native Vita app (C)
vita/assets/       Optional font/license (no longer in the VPK; system PVF is used)
vita/sce_sys/      LiveArea, icon, background
tools/             Build, test, contract, signature and asset scripts
docs/protocol.md   Documentation of the bridge API
docs/DESTINY2-API.md  Supported tool endpoints
docs/SIGNING-UPDATES.md  Code signing and signed update feed
docs/ROADMAP.md    Open points, next stage and external blockers
docs/AUDIT.md      Audit chain, checkpoint format v2 and its limits
docs/BACKUP.md     Deck backups, `.vddeck`, format, retention and limits
dist/              Finished VPK
release/           Finished PC installers/portable
screenshots/       UI screenshots
```

## Technical architecture

```
PlayStation Vita                 PC (Windows)                      Destiny 2 Tool
┌──────────────────┐   HTTP     ┌──────────────────────┐   HTTP     ┌─────────────────┐
│ Vita Deck (C)    │ ─────────► │ Vita Deck bridge     │ ─────────► │ Local API       │
│ vita2d · SceNet  │  PIN       │ Node http + UDP      │  Token     │ 127.0.0.1:7331  │
│ Touch + buttons  │ ◄───────── │ Badges, Views, Proxy │ ◄───────── │ /summary …      │
└──────────────────┘  JSON      └──────────────────────┘  JSON      └─────────────────┘
                                       ▲
                                       │ IPC
                                 ┌─────┴──────────┐
                                 │ PC app (Electron)│
                                 │ Deck Editor      │
                                 └──────────────────┘
```

## Known limitations

- The Vita app is a homebrew app and requires an unlocked Vita.
- The PC app is not signed; SmartScreen may warn.
- Plugins run in QuickJS; only signed and trusted plugins may leave the sandbox with
  `runtime: 'node'`. This Node runtime is a trust
  boundary, not a confidentiality boundary.
- The connection is designed for the local network (HTTP, no TLS encryption).
- Detail views show 9 lines at a time and can be scrolled via D-pad or touch arrows.
- The Vita app has no on-screen keyboard for free text; IP, port and PIN are entered via a numeric keypad.

## License and notice

MIT license, see [LICENSE](LICENSE).  
Destiny 2 and related content are trademarks of Bungie, Inc. This project is not affiliated with Bungie. No game content or Bungie assets are bundled. Third-party licenses are in [THIRD-PARTY.md](THIRD-PARTY.md).

Have fun streaming – and may the loot RNG be merciful.
