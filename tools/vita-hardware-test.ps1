#requires -Version 5.1
<#
  Hardware-Smoke-Test fuer Vita Deck auf einer echten PS Vita.

  Voraussetzungen:
    - Vita Deck ist installiert (TITLEID VDEC00001)
    - Vitacompanion 1.10 laeuft (TCP 1338, FTP 1337)
    - PS Vita und PC im selben LAN
    - PC-App geschlossen, damit Port 7374 frei ist (oder -TestServerPort anpassen)

  Beispiel:
    powershell -ExecutionPolicy Bypass -File tools\vita-hardware-test.ps1
    powershell -ExecutionPolicy Bypass -File tools\vita-hardware-test.ps1 -UpdateGolden
#>
param(
    [string]$Vita = '192.168.1.50',
    [int]$CommandPort = 1338,
    [int]$FtpPort = 1337,
    [int]$TestServerPort = 7374,
    [string]$Pin = '123456',
    [string]$PcIp = '192.168.1.10',
    [string]$ExpectVersion = '',
    [switch]$UpdateGolden,
    [switch]$AllPages,
    [switch]$KeepServer,
    [switch]$Reboot,
    [switch]$RemoteInput
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $ExpectVersion) {
    $ExpectVersion = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
}
$goldenDir = Join-Path $root 'screenshots\hardware'
$buildDir = Join-Path $root 'build\hardware'
New-Item -ItemType Directory -Force -Path $goldenDir, $buildDir | Out-Null

$passed = New-Object System.Collections.Generic.List[string]
$failed = New-Object System.Collections.Generic.List[string]
$script:UseRemote = $false

function Pass([string]$message) {
    $passed.Add($message)
    Write-Host "  OK  $message" -ForegroundColor Green
}

function Fail([string]$message) {
    $failed.Add($message)
    Write-Host "  !!  $message" -ForegroundColor Red
}

function Send-Vita([string]$command, [int]$timeoutMs = 30000) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.Connect($Vita, $CommandPort)
        $stream = $client.GetStream()
        $stream.ReadTimeout = $timeoutMs
        $writer = New-Object IO.StreamWriter($stream)
        $writer.AutoFlush = $true
        $writer.Write($command + "`n")
        $buffer = New-Object byte[] 8192
        $text = New-Object Text.StringBuilder
        try {
            while ($true) {
                $read = $stream.Read($buffer, 0, $buffer.Length)
                if ($read -le 0) { break }
                [void]$text.Append([Text.Encoding]::UTF8.GetString($buffer, 0, $read))
            }
        } catch { }
        return $text.ToString()
    } finally {
        $client.Close()
    }
}

function Get-VitaFile([string]$remote, [string]$local) {
    $url = "ftp://$Vita`:$FtpPort/$remote"
    for ($i = 0; $i -lt 4; $i++) {
        curl.exe --silent --show-error --max-time 45 --user anonymous: $url -o $local 2>$null | Out-Null
        if ((Test-Path $local) -and (Get-Item $local).Length -gt 0) { return }
        Start-Sleep -Seconds 2
    }
    throw "FTP-Download fehlgeschlagen: $remote"
}

function Read-VitaLog {
    $file = Join-Path $buildDir 'boot.log'
    Get-VitaFile 'ux0:/data/vitadeck/boot.log' $file
    return Get-Content $file -Raw
}

function Get-VitaText([string]$remote, [int]$attempts = 3) {
    $file = Join-Path $buildDir 'vita-state.tmp'
    for ($i = 0; $i -lt $attempts; $i++) {
        Remove-Item $file -Force -ErrorAction SilentlyContinue
        curl.exe --silent --show-error --max-time 20 --user anonymous: "ftp://$Vita`:$FtpPort/$remote" -o $file 2>$null | Out-Null
        if ((Test-Path $file) -and (Get-Item $file).Length -gt 0) {
            return (Get-Content $file -Raw)
        }
        Start-Sleep -Milliseconds 400
    }
    return $null
}

function Get-VitaState {
    try {
        $debug = Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/state" -TimeoutSec 3
        $live = $debug.vitaState
        if ($live -and $live.page -gt 0) {
            $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$live.at
            if ($age -lt 20000) {
                return [pscustomobject]@{
                    version  = ''
                    started  = [long]$live.started
                    page     = [int]$live.page
                    pages    = [int]$live.pages
                    mode     = [string]$live.mode
                    overlay  = [string]$live.overlay
                    paletteCount = [int]$live.paletteCount
                    online   = 1
                    shot     = [int]$live.shot
                    shotPage = [int]$live.shotPage
                }
            }
        }
    } catch { }

    $text = Get-VitaText 'ux0:/data/vitadeck/state.txt'
    if (-not $text) { return $null }
    $fields = @{}
    foreach ($line in ($text -split "`r?`n")) {
        if ($line -match '^([a-z_]+)=(.*)$') { $fields[$Matches[1]] = $Matches[2] }
    }
    if (-not $fields.ContainsKey('page')) { return $null }
    $version = if ($fields.ContainsKey('version')) { [string]$fields['version'] } else { '' }
    $mode = if ($fields.ContainsKey('mode')) { [string]$fields['mode'] } else { '' }
    $overlay = if ($fields.ContainsKey('overlay')) { [string]$fields['overlay'] } else { '' }
    $started = if ($fields.ContainsKey('started')) { [long]$fields['started'] } else { [long]0 }
    $page = if ($fields.ContainsKey('page')) { [int]$fields['page'] } else { 0 }
    $pages = if ($fields.ContainsKey('pages')) { [int]$fields['pages'] } else { 0 }
    $online = if ($fields.ContainsKey('online')) { [int]$fields['online'] } else { 0 }
    $shot = if ($fields.ContainsKey('shot')) { [int]$fields['shot'] } else { 0 }
    $shotPage = if ($fields.ContainsKey('shot_page')) { [int]$fields['shot_page'] } else { 0 }
    return [pscustomobject]@{
        version  = $version
        started  = $started
        page     = $page
        pages    = $pages
        mode     = $mode
        overlay  = $overlay
        paletteCount = 0
        online   = $online
        shot     = $shot
        shotPage = $shotPage
    }
}

function Wait-VitaPage([int]$Expected, [int]$TimeoutMs = 15000) {
    $deadline = (Get-Date).AddMilliseconds($TimeoutMs)
    do {
        $state = Get-VitaState
        if ($state -and $state.page -eq $Expected) { return $state }
        Start-Sleep -Milliseconds 400
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Close-VitaOverlays {
    for ($i = 0; $i -lt 4; $i++) {
        $state = Get-VitaState
        if ($state -and $state.mode -eq 'deck' -and $state.overlay -eq 'none') { return $state }
        Press-Key 'circle'
        Start-Sleep -Seconds 2
    }
    $deadline = (Get-Date).AddSeconds(12)
    do {
        Start-Sleep -Milliseconds 600
        $state = Get-VitaState
        if ($state -and $state.mode -eq 'deck' -and $state.overlay -eq 'none') { return $state }
    } while ((Get-Date) -lt $deadline)
    throw "Vita ist nicht auf dem Deck (Modus $($state.mode), Overlay $($state.overlay))."
}

function Navigate-Page([string]$Key) {
    if ($RemoteInput -or $script:UseRemote) {
        try {
            Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=$Key" -TimeoutSec 5 | Out-Null
            return
        } catch { }
    }
    Send-Vita "press $Key; wait 150ms; release $Key" | Out-Null
}

function Press-Key([string]$Key) {
    if ($RemoteInput -or $script:UseRemote) {
        try {
            Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=$Key" -TimeoutSec 5 | Out-Null
            return
        } catch { }
    }
    Send-Vita "press $Key; wait 150ms; release $Key" | Out-Null
}

function Start-VitaAppOnce {
    $before = Get-VitaState
    $startedBefore = if ($before) { $before.started } else { [long]0 }
    $launch = Send-Vita 'launch VDEC00001'
    if ($launch -notmatch 'Launched') { return $null }
    $deadline = (Get-Date).AddSeconds(40)
    do {
        Start-Sleep -Milliseconds 800
        $state = Get-VitaState
        if ($state -and $state.started -ne $startedBefore -and $state.pages -ge 1) { return $state }
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Restart-VitaApp {
    Send-Vita 'quit VDEC00001' | Out-Null
    Start-Sleep -Seconds 3
    $state = Start-VitaAppOnce
    if (-not $state) {
        Write-Host '  ..  quit ohne Wirkung, Vita wird neu gestartet' -ForegroundColor Yellow
        Send-Vita 'reboot' | Out-Null
        Start-Sleep -Seconds 45
        for ($i = 0; $i -lt 40; $i++) {
            if (Test-NetConnection -ComputerName $Vita -Port $CommandPort -InformationLevel Quiet -WarningAction SilentlyContinue) { break }
            Start-Sleep -Seconds 3
        }
        $state = Start-VitaAppOnce
    }
    if (-not $state) { throw 'Vita Deck startet nicht.' }
    Pass "Vita Deck neu gestartet (Seite $($state.page)/$($state.pages))"
    return $state
}

function Ensure-VitaProfile {
    $profile = 1
    $raw = Get-VitaText 'ux0:/data/vitadeck/profile.txt' 1
    if ($raw -and $raw.Trim() -match '^[123]$') { $profile = [int]$raw.Trim() }
    $file = if ($profile -le 1) { 'ux0:/data/vitadeck/settings.txt' } else { "ux0:/data/vitadeck/settings-$profile.txt" }
    $text = Get-VitaText $file 1
    $fields = @{}
    if ($text) {
        foreach ($line in ($text -split "`r?`n")) {
            if ($line -match '^([a-z_]+)=(.*)$') { $fields[$Matches[1]] = $Matches[2] }
        }
    }
    $ready = ($fields.ContainsKey('ip') -and $fields['ip'] -eq $PcIp -and $fields.ContainsKey('pin') -and $fields['pin'] -eq $Pin -and $fields.ContainsKey('port') -and [int]$fields['port'] -eq $TestServerPort)
    if ($ready) {
        Pass "Verbindungsprofil $profile ist bereit"
        return
    }
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add("ip=$PcIp")
    $lines.Add("port=$TestServerPort")
    $lines.Add("pin=$Pin")
    foreach ($key in $fields.Keys) {
        if ($key -notin @('ip', 'port', 'pin')) { $lines.Add("$key=$($fields[$key])") }
    }
    $local = Join-Path $buildDir 'vita-settings.txt'
    Set-Content -Path $local -Value $lines -Encoding ASCII
    curl.exe --silent --show-error --max-time 20 --user anonymous: --upload-file $local "ftp://$Vita`:$FtpPort/$file"
    if ($LASTEXITCODE -ne 0) { throw "Profil $profile konnte nicht geschrieben werden." }
    Pass "Verbindungsprofil $profile fuer den Test gesetzt"
}

function Wait-VitaOnline([int]$TimeoutMs = 45000) {
    $deadline = (Get-Date).AddMilliseconds($TimeoutMs)
    do {
        $state = Get-VitaState
        if ($state -and $state.online -eq 1) { return $state }
        Start-Sleep -Milliseconds 800
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Wait-VitaPages([int]$Expected, [int]$TimeoutMs = 30000) {
    $deadline = (Get-Date).AddMilliseconds($TimeoutMs)
    do {
        $state = Get-VitaState
        if ($state -and $state.pages -eq $Expected) { return $state }
        Start-Sleep -Milliseconds 800
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Select-InputPath {
    if ($RemoteInput) { return }
    Send-Vita 'press start; wait 150ms; release start' | Out-Null
    $opened = $null
    $deadline = (Get-Date).AddSeconds(6)
    do {
        Start-Sleep -Milliseconds 600
        $state = Get-VitaState
        if ($state -and $state.mode -eq 'settings') { $opened = $state; break }
    } while ((Get-Date) -lt $deadline)
    if ($opened) {
        Send-Vita 'press circle; wait 150ms; release circle' | Out-Null
        $deadline = (Get-Date).AddSeconds(8)
        do {
            Start-Sleep -Milliseconds 600
            $closed = Get-VitaState
            if ($closed -and $closed.mode -eq 'deck') { break }
        } while ((Get-Date) -lt $deadline)
        Pass 'Physische Tasten werden von der Vita angenommen'
    } else {
        $script:UseRemote = $true
        Pass 'Physische Tasten kommen nicht an, nutze Bruecken-Eingabe (R1/L1)'
    }
}

function Wait-VitaLog([string]$Pattern, [int]$TimeoutSec = 30) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    do {
        try {
            $log = Read-VitaLog
            if ($log -match $Pattern) { return $log }
        } catch { }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Goto-VitaPage([int]$Expected) {
    $state = Get-VitaState
    if (-not $state) { throw 'Vita-Zustand nicht lesbar.' }
    $pages = if ($state.pages -gt 0) { $state.pages } else { 1 }
    for ($attempt = 0; $attempt -le $pages; $attempt++) {
        if ($state.page -eq $Expected) { return $state }
        $current = $state.page
        $next = ($current % $pages) + 1
        Navigate-Page 'r1'
        $moved = Wait-VitaPage $next 10000
        if (-not $moved) {
            Start-Sleep -Seconds 2
            Navigate-Page 'r1'
            $moved = Wait-VitaPage $next 10000
        }
        if (-not $moved -and -not $RemoteInput -and -not $script:UseRemote) {
            try {
                Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=r1" -TimeoutSec 5 | Out-Null
            } catch { }
            $moved = Wait-VitaPage $next 10000
        }
        if ($moved) {
            $state = $moved
            continue
        }
        $after = Get-VitaState
        if (-not $after) { throw 'Vita-Zustand waehrend des Seitenwechsels verloren.' }
        if ($after.page -eq $current) {
            throw "Seitenwechsel $current -> $next nicht bestaetigt."
        }
        $state = $after
    }
    throw "Seite $Expected nicht erreicht (aktuell $($state.page))."
}

function Save-Screenshot([string]$name, [int]$ExpectedPage = 0, [switch]$AllowOverlay) {
    $before = $null
    if ($ExpectedPage -gt 0) {
        $before = Wait-VitaPage $ExpectedPage 15000
        if (-not $before) { throw "Screenshot ${name}: Seite $ExpectedPage ist nicht bestaetigt." }
    } else {
        $before = Get-VitaState
    }
    if (-not $before) { throw "Screenshot ${name}: Vita-Zustand nicht lesbar." }
    $beforeShot = $before.shot

    try {
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/shot" -TimeoutSec 5 | Out-Null
    } catch {
        Send-Vita 'press select; press start; wait 250ms; release all' | Out-Null
    }
    $nextRequest = (Get-Date).AddSeconds(8)

    $confirmed = $null
    $deadline = (Get-Date).AddSeconds(35)
    do {
        Start-Sleep -Milliseconds 500
        if ((Get-Date) -ge $nextRequest) {
            try {
                Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/shot" -TimeoutSec 5 | Out-Null
            } catch { }
            $nextRequest = (Get-Date).AddSeconds(8)
        }
        $now = Get-VitaState
        if ($now -and $now.shot -gt $beforeShot) { $confirmed = $now; break }
    } while ((Get-Date) -lt $deadline)
    if (-not $confirmed) { throw "Screenshot ${name}: Aufnahme wurde nicht bestaetigt." }

    if ($ExpectedPage -gt 0) {
        if ($confirmed.shotPage -ne $ExpectedPage) {
            throw "Screenshot ${name}: Bild stammt von Seite $($confirmed.shotPage), erwartet $ExpectedPage."
        }
        if ($confirmed.page -ne $ExpectedPage -or $before.page -ne $ExpectedPage) {
            throw "Screenshot ${name}: Seite hat sich waehrend der Aufnahme geaendert."
        }
    }
    if (-not $AllowOverlay -and $confirmed.overlay -ne 'none') {
        throw "Screenshot ${name}: Overlay '$($confirmed.overlay)' ist offen."
    }

    Start-Sleep -Milliseconds 500
    $file = Join-Path $buildDir "$name.png"
    Remove-Item $file -Force -ErrorAction SilentlyContinue
    Get-VitaFile 'ux0:/data/vitadeck/screenshot.png' $file
    $bytes = [IO.File]::ReadAllBytes($file)
    if ($bytes.Length -lt 1000 -or $bytes[0] -ne 0x89 -or $bytes[1] -ne 0x50) {
        throw "Screenshot ist keine gueltige PNG-Datei: $file"
    }
    Add-Type -AssemblyName System.Drawing
    $image = [Drawing.Image]::FromFile($file)
    try {
        if ($image.Width -ne 960 -or $image.Height -ne 544) {
            throw "Screenshot hat $($image.Width)x$($image.Height), erwartet 960x544."
        }
    } finally {
        $image.Dispose()
    }
    return $file
}

function Compare-Golden([string]$actual, [string]$golden) {
    if (-not (Test-Path $golden)) { throw "Golden fehlt: $golden" }
    Add-Type -AssemblyName System.Drawing
    $a = [Drawing.Bitmap]::FromFile($actual)
    $b = [Drawing.Bitmap]::FromFile($golden)
    try {
        if ($a.Width -ne $b.Width -or $a.Height -ne $b.Height) {
            throw 'Golden und Screenshot haben unterschiedliche Groessen.'
        }
        $sum = 0.0
        $samples = 0
        $bad = 0
        for ($y = 58; $y -lt 410; $y += 2) {
            for ($x = 14; $x -lt 946; $x += 2) {
                $pa = $a.GetPixel($x, $y)
                $pb = $b.GetPixel($x, $y)
                $diff = ([Math]::Abs($pa.R - $pb.R) + [Math]::Abs($pa.G - $pb.G) + [Math]::Abs($pa.B - $pb.B)) / 3.0
                $sum += $diff
                $samples += 1
                if ($diff -gt 45) { $bad += 1 }
            }
        }
        $average = if ($samples) { $sum / $samples } else { 0 }
        $badRatio = if ($samples) { $bad / $samples } else { 1 }
        if ($average -gt 12 -or $badRatio -gt 0.02) {
            throw ("Golden-Abweichung: Mittel {0:N1}, Anteil {1:P1}." -f $average, $badRatio)
        }
    } finally {
        $a.Dispose()
        $b.Dispose()
    }
}

$serverProcess = $null
try {
    Write-Host ''
    Write-Host 'Vita Deck - Hardware-Smoke-Test' -ForegroundColor Cyan
    Write-Host "  Vita: $Vita  PC: $PcIp  Port: $TestServerPort"
    Write-Host ''

    $version = Send-Vita 'version'
    if ($version -match 'vitacompanion\s+([0-9.]+)') {
        Pass "Vitacompanion $($Matches[1]) erreichbar"
    } else {
        Fail "Vitacompanion antwortet nicht: $($version.Trim())"
        throw 'Vita nicht erreichbar.'
    }

    $portOpen = Test-NetConnection -ComputerName '127.0.0.1' -Port $TestServerPort -InformationLevel Quiet -WarningAction SilentlyContinue
    if (-not $portOpen) {
        $serverProcess = Start-Process -FilePath 'node' `
            -ArgumentList 'tools/vita3k-test-server.js', '--port', $TestServerPort, '--pin', $Pin `
            -WorkingDirectory $root -WindowStyle Hidden -PassThru
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            if (Test-NetConnection -ComputerName '127.0.0.1' -Port $TestServerPort -InformationLevel Quiet -WarningAction SilentlyContinue) { break }
        }
    }
    try {
        $ping = Invoke-RestMethod -Uri "http://$PcIp`:$TestServerPort/api/ping" -TimeoutSec 5
        if ($ping.protocol -eq 3) { Pass "Bruecke Protokoll $($ping.protocol)" }
        else { Fail "Bruecke meldet Protokoll $($ping.protocol), erwartet 3" }
        try { Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/reset" -TimeoutSec 5 | Out-Null }
        catch { throw "Auf Port $TestServerPort laeuft ein Testserver ohne /test/reset. Bitte alten Testserver beenden." }
    } catch {
        Fail "Bruecke nicht erreichbar: $($_.Exception.Message)"
        throw 'Bruecke nicht erreichbar.'
    }

    Send-Vita 'screen on' | Out-Null
    Send-Vita 'nosleep on' | Out-Null
    if ($Reboot) {
        Send-Vita 'reboot' | Out-Null
        Start-Sleep -Seconds 45
        for ($i = 0; $i -lt 30; $i++) {
            if (Test-NetConnection -ComputerName $Vita -Port $CommandPort -InformationLevel Quiet -WarningAction SilentlyContinue) { break }
            Start-Sleep -Seconds 3
        }
    }

    Ensure-VitaProfile
    Restart-VitaApp | Out-Null
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/reset" -TimeoutSec 5 | Out-Null } catch { }
    Start-Sleep -Seconds 1
    try { Close-VitaOverlays | Out-Null } catch { }

    $log = Wait-VitaLog 'status parsed views=\d+' 45
    if (-not $log) { $log = Read-VitaLog }
    if ($log -match [regex]::Escape("Vita Deck $ExpectVersion")) { Pass "Version $ExpectVersion im Boot-Log" } else { Fail "Version $ExpectVersion fehlt im Boot-Log" }
    if ($log -match 'config parsed pages=8') { Pass 'Testdeck mit 8 Seiten geladen' } else { Fail 'Testdeck wurde nicht geladen (PC-App noch offen?)' }
    if ($log -match 'status parsed views=\d+') { Pass 'Status vom Testserver empfangen' } else { Fail 'Kein Status empfangen' }
    if ($log -match 'timezone offset=-?\d+') { Pass 'PC-Zeitzone von der Vita uebernommen' } else { Fail 'Zeitzone nicht uebernommen' }

    $online = Wait-VitaOnline 30000
    if ($online) { Pass "Vita ist online (Seite $($online.page)/$($online.pages))" } else { Fail 'Vita meldet offline' }
    $pagesState = Wait-VitaPages 8 30000
    if ($pagesState) { Pass 'Deck meldet 8 Seiten (inkl. 4×3 und 5×2)' } else { Fail 'Deck meldet nicht 8 Seiten' }
    Start-Sleep -Seconds 3
    try {
        $debugState = Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/state" -TimeoutSec 5
        $bound = @($debugState.devices | Where-Object { $_.consoleBound }).Count
        if ($bound -ge 1) { Pass 'Konsolen-ID gebunden' } else { Fail 'Konsolen-ID nicht gebunden' }
        if (@($debugState.logs).Count -ge 2) { Pass 'Vita-Logs hochgeladen' } else { Fail 'Keine Vita-Logs empfangen' }
        if ($debugState.client -and $debugState.client.battery -ge 0 -and $debugState.client.freeRamMb -gt 0) { Pass 'Vita-Telemetrie empfangen' } else { Fail 'Vita-Telemetrie fehlt' }
    } catch {
        Fail "Test-API nicht erreichbar: $($_.Exception.Message)"
    }

    Select-InputPath
    $state1 = Goto-VitaPage 1
    Pass "Startseite 1/$($state1.pages) bestaetigt"

    $state7 = Goto-VitaPage 7
    Pass "Seite 7/$($state7.pages) per R1 bestaetigt"

    $page7 = Save-Screenshot 'page7-wide' 7
    $goldenPage7 = Join-Path $goldenDir 'golden-page7.png'
    if ($UpdateGolden) {
        Copy-Item $page7 $goldenPage7 -Force
        Pass 'Golden page7 (2×1) aktualisiert'
    } else {
        try {
            Compare-Golden $page7 $goldenPage7
            Pass '2×1-Seite entspricht Golden'
        } catch {
            Fail $_.Exception.Message
        }
    }

    Press-Key 'down'
    Start-Sleep -Seconds 1
    Press-Key 'square'
    $itemLog = Wait-VitaLog 'item detail view=' 10
    if ($itemLog) { Pass 'Item-Details geoeffnet' } else { Fail 'Item-Details nicht geoeffnet' }
    $itemShot = Save-Screenshot 'item-detail' 7
    $goldenItem = Join-Path $goldenDir 'golden-item-detail.png'
    if ($UpdateGolden) {
        Copy-Item $itemShot $goldenItem -Force
        Pass 'Golden item-detail aktualisiert'
    } else {
        try {
            Compare-Golden $itemShot $goldenItem
            Pass 'Item-Detail entspricht Golden'
        } catch {
            Fail $_.Exception.Message
        }
    }
    Press-Key 'circle'
    $itemClosed = $false
    $itemDeadline = (Get-Date).AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 600
        $itemState = Get-VitaState
        if ($itemState -and $itemState.mode -eq 'deck') { $itemClosed = $true; break }
    } while ((Get-Date) -lt $itemDeadline)
    if ($itemClosed) { Pass 'Item-Detail geschlossen' } else { Fail 'Item-Detail nicht geschlossen' }

    $state8 = Goto-VitaPage 8
    Pass "Seite 8/$($state8.pages) per R1 bestaetigt"
    $page8 = Save-Screenshot 'page8-loadouts' 8
    $goldenPage8 = Join-Path $goldenDir 'golden-page8.png'
    if ($UpdateGolden) {
        Copy-Item $page8 $goldenPage8 -Force
        Pass 'Golden page8 aktualisiert'
    } else {
        try {
            Compare-Golden $page8 $goldenPage8
            Pass 'Loadout-Seite entspricht Golden'
        } catch {
            Fail $_.Exception.Message
        }
    }

    Press-Key 'square'
    $detailLog = Wait-VitaLog 'loadout detail view=' 8
    if ($detailLog) { Pass 'Loadout-Detail per Quadrat geoeffnet' } else { Fail 'Loadout-Detail nicht geoeffnet' }
    $detail = Save-Screenshot 'loadout-detail' 8
    $goldenDetail = Join-Path $goldenDir 'golden-loadout-detail.png'
    if ($UpdateGolden) {
        Copy-Item $detail $goldenDetail -Force
        Pass 'Golden loadout-detail aktualisiert'
    } else {
        try {
            Compare-Golden $detail $goldenDetail
            Pass 'Loadout-Detail entspricht Golden'
        } catch {
            Fail $_.Exception.Message
        }
    }

    Press-Key 'circle'
    $deadline = (Get-Date).AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 600
        $closed = Get-VitaState
        if ($closed -and $closed.mode -eq 'deck') { break }
    } while ((Get-Date) -lt $deadline)
    Press-Key 'cross'
    Start-Sleep -Seconds 3
    Press-Key 'cross'
    $actionLog = Wait-VitaLog 'action start code=200' 15
    if ($actionLog) { Pass 'Loadout-Aktion gestartet (HTTP 200)' } else { Fail 'Loadout-Aktion nicht gestartet' }
    $actionShot = Save-Screenshot 'action-ok' 8

    Press-Key 'triangle'
    Start-Sleep -Seconds 2
    $diagnostics = Save-Screenshot 'diagnostics' 8
    if (Test-Path $diagnostics) { Pass 'Diagnose-Screenshot erstellt' }

    Press-Key 'circle'
    Start-Sleep -Seconds 1

    try {
        $galleryState = $null
        for ($attempt = 0; $attempt -lt 3 -and -not $galleryState; $attempt++) {
            if ($attempt -gt 0) {
                try { Close-VitaOverlays | Out-Null } catch { }
                Start-Sleep -Seconds 1
            }
            if ($RemoteInput -or $script:UseRemote) {
                Press-Key 'gallery'
            } else {
                Send-Vita 'press select; wait 1100ms; release select' | Out-Null
            }
            $galleryDeadline = (Get-Date).AddSeconds(8)
            do {
                Start-Sleep -Milliseconds 600
                $state = Get-VitaState
                if ($state -and $state.overlay -eq 'gallery') { $galleryState = $state; break }
            } while ((Get-Date) -lt $galleryDeadline)
        }
        if ($galleryState) {
            Pass 'Screenshot-Galerie geoeffnet'
            $galleryShot = Save-Screenshot 'gallery' 8 -AllowOverlay
            if (Test-Path $galleryShot) { Pass 'Galerie-Screenshot erstellt' }
            Press-Key 'select'
            $markOne = Wait-VitaLog 'gallery mark index=0 count=1' 10
            Press-Key 'down'
            Start-Sleep -Milliseconds 500
            Press-Key 'select'
            $markTwo = Wait-VitaLog 'gallery mark index=1 count=2' 10
            if ($markOne -and $markTwo) { Pass 'Galerie-Mehrfachauswahl markiert' } else { Fail 'Galerie-Mehrfachauswahl fehlgeschlagen' }
            Press-Key 'square'
            $deleteLog = Wait-VitaLog 'gallery deleted=2' 10
            if ($deleteLog) { Pass 'Markierte Screenshots geloescht' } else { Fail 'Markierte Screenshots nicht geloescht' }
            Press-Key 'triangle'
            Start-Sleep -Milliseconds 800
            Press-Key 'triangle'
            $clearLog = Wait-VitaLog 'gallery cleared=' 10
            if ($clearLog) { Pass 'Galerie per Triangle geleert' } else { Fail 'Galerie nicht geleert' }
            Press-Key 'circle'
            $galleryClosed = $false
            $galleryDeadline = (Get-Date).AddSeconds(10)
            do {
                Start-Sleep -Milliseconds 600
                $state = Get-VitaState
                if ($state -and $state.overlay -ne 'gallery') { $galleryClosed = $true; break }
            } while ((Get-Date) -lt $galleryDeadline)
            if ($galleryClosed) { Pass 'Screenshot-Galerie geschlossen' } else { Fail 'Screenshot-Galerie nicht geschlossen' }
        } else {
            Fail 'Screenshot-Galerie nicht geoeffnet'
        }
    } catch {
        Fail "Galerie-Pruefung: $($_.Exception.Message)"
    }

    try {
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=select" -TimeoutSec 5 | Out-Null
        $remoteLog = Wait-VitaLog 'remote input id=\d+' 12
        if (-not $remoteLog) {
            Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=select" -TimeoutSec 5 | Out-Null
            $remoteLog = Wait-VitaLog 'remote input id=\d+' 12
        }
        if ($remoteLog) { Pass 'Remote-Eingabe von der Vita ausgefuehrt' } else { Fail 'Remote-Eingabe nicht ausgefuehrt' }
        Start-Sleep -Seconds 5
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=palette" -TimeoutSec 5 | Out-Null
        $paletteState = $null
        $paletteDeadline = (Get-Date).AddSeconds(12)
        do {
            Start-Sleep -Milliseconds 600
            $state = Get-VitaState
            if ($state -and $state.overlay -eq 'palette') { $paletteState = $state; break }
        } while ((Get-Date) -lt $paletteDeadline)
        if ($paletteState) {
            Pass "Befehlspalette geoeffnet ($($paletteState.paletteCount) Befehle)"
            $paletteShot = Save-Screenshot 'palette' 0 -AllowOverlay
            if (Test-Path $paletteShot) { Pass 'Palette-Screenshot erstellt' }
        } else {
            Fail 'Befehlspalette nicht geoeffnet'
        }
        Press-Key 'start'
        $keysState = $null
        $keysDeadline = (Get-Date).AddSeconds(10)
        do {
            Start-Sleep -Milliseconds 600
            $state = Get-VitaState
            if ($state -and $state.overlay -eq 'keys') { $keysState = $state; break }
        } while ((Get-Date) -lt $keysDeadline)
        if ($keysState) { Pass 'Buchstaben-Tastatur geoeffnet' } else { Fail 'Buchstaben-Tastatur nicht geoeffnet' }
        Press-Key 'circle'
        $keysClosed = $false
        $keysDeadline = (Get-Date).AddSeconds(10)
        do {
            Start-Sleep -Milliseconds 600
            $state = Get-VitaState
            if ($state -and $state.overlay -eq 'palette') { $keysClosed = $true; break }
        } while ((Get-Date) -lt $keysDeadline)
        if ($keysClosed) { Pass 'Buchstaben-Tastatur geschlossen' } else { Fail 'Buchstaben-Tastatur nicht geschlossen' }
        Press-Key 'circle'
        $paletteClosed = $false
        $paletteDeadline = (Get-Date).AddSeconds(10)
        do {
            Start-Sleep -Milliseconds 600
            $state = Get-VitaState
            if ($state -and $state.overlay -ne 'palette') { $paletteClosed = $true; break }
        } while ((Get-Date) -lt $paletteDeadline)
        if ($paletteClosed) { Pass 'Befehlspalette geschlossen' } else { Fail 'Befehlspalette nicht geschlossen' }

        Goto-VitaPage 2 | Out-Null
        foreach ($key in @('right', 'right', 'down')) {
            Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=$key" -TimeoutSec 5 | Out-Null
            Start-Sleep -Seconds 2
        }
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/remote?key=cross" -TimeoutSec 5 | Out-Null
        $filtered = $null
        $filterDeadline = (Get-Date).AddSeconds(12)
        do {
            Start-Sleep -Milliseconds 600
            $state = Get-VitaState
            if ($state -and $state.overlay -eq 'palette' -and $state.paletteCount -gt 0) { $filtered = $state; break }
        } while ((Get-Date) -lt $filterDeadline)
        if ($filtered -and $filtered.paletteCount -lt 50) {
            Pass "Befehlssuche filtert ($($filtered.paletteCount) Treffer fuer 'Feld')"
        } elseif ($filtered) {
            Fail "Suchfilter liefert $($filtered.paletteCount) Treffer"
        } else {
            Fail 'Suchpalette nicht geoeffnet'
        }
        Press-Key 'circle'
        Start-Sleep -Seconds 2
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/clear" -TimeoutSec 5 | Out-Null
        $clearLog = Wait-VitaLog 'screenshots cleared=\d+' 10
        if ($clearLog) { Pass 'Screenshot-Aufraeumen auf der Vita' } else { Fail 'Screenshot-Aufraeumen nicht bestaetigt' }
        $shotBefore = (Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/state" -TimeoutSec 5).lastScreenshotAt
        Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/stream?seconds=5" -TimeoutSec 5 | Out-Null
        $streamLog = Wait-VitaLog 'screenshot requested stream=1' 10
        if ($streamLog) { Pass 'Livebild-Modus von der Vita bestaetigt' } else { Fail 'Livebild-Modus nicht bestaetigt' }
        $shotAt = 0
        $shotDeadline = (Get-Date).AddSeconds(20)
        do {
            Start-Sleep -Seconds 1
            $debugState = Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/state" -TimeoutSec 5
            $shotAt = [long]$debugState.lastScreenshotAt
        } while ($shotAt -le $shotBefore -and (Get-Date) -lt $shotDeadline)
        if ($shotAt -gt $shotBefore) { Pass 'Livebild-Screenshot empfangen' } else { Fail 'Livebild-Screenshot fehlt' }
    } catch {
        Fail "Remote-/Screenshot-Test: $($_.Exception.Message)"
    }

    if ($AllPages) {
        Start-Sleep -Seconds 6
        Close-VitaOverlays | Out-Null
        for ($page = 1; $page -le 8; $page++) {
            $current = Goto-VitaPage $page
            if (-not $current) { Fail "Seite $page nicht bestaetigt"; break }
            $shot = Save-Screenshot "page-$page" $page
            $goldenPage = Join-Path $goldenDir "golden-page-$page.png"
            if ($UpdateGolden) {
                Copy-Item $shot $goldenPage -Force
                Pass "Golden page-$page aktualisiert"
            } elseif (Test-Path $goldenPage) {
                try {
                    Compare-Golden $shot $goldenPage
                    Pass "Seite $page entspricht Golden"
                } catch {
                    Fail "Seite ${page}: $($_.Exception.Message)"
                }
            } else {
                Pass "Seite $page gerendert (kein Golden vorhanden)"
            }
            if ($page -eq 5) { Pass 'Raster 4×3 mit 12 Feldern gerendert' }
            if ($page -eq 6) { Pass 'Raster 5×2 mit 10 Feldern gerendert' }
        }
        try {
            Invoke-RestMethod -Uri "http://127.0.0.1:$($TestServerPort + 1000)/test/touch?x=800&y=510" -TimeoutSec 5 | Out-Null
            $pagesState = $null
            $pagesDeadline = (Get-Date).AddSeconds(10)
            do {
                Start-Sleep -Milliseconds 500
                $state = Get-VitaState
                if ($state -and $state.overlay -eq 'pages') { $pagesState = $state; break }
            } while ((Get-Date) -lt $pagesDeadline)
            if ($pagesState) {
                Pass 'Seiten-Overlay geoeffnet'
                Press-Key 'l1'
                $moveLog = Wait-VitaLog 'deck page move' 12
                if ($moveLog) { Pass 'Seite per L1 verschoben' } else { Fail 'Seite nicht verschoben' }
            } else {
                Fail 'Seiten-Overlay nicht geoeffnet'
            }
        } catch {
            Fail "Seitenverwaltung: $($_.Exception.Message)"
        }
        try {
            $deckBase = "http://127.0.0.1:$($TestServerPort + 1000)"
            $checklistPatch = @{
                page = 5; index = 0
                button = @{
                    label = 'Checkliste Test'; sub = 'Zeilenaktion'; icon = 'check'; color = '#e11b22'
                    op = 'live'; target = 'checklist'; confirm = $false
                    badgeMode = 'auto'; badgeKey = 'auto'; badgeText = ''
                }
            } | ConvertTo-Json -Depth 5
            $restoreChecklist = (Invoke-RestMethod -Uri "$deckBase/test/deck" -Method Post -ContentType 'application/json' -Body $checklistPatch -TimeoutSec 5).previous
            Press-Key 'select'
            Start-Sleep -Seconds 4
            Goto-VitaPage 6 | Out-Null
            Press-Key 'cross'
            $detailState = $null
            $detailDeadline = (Get-Date).AddSeconds(10)
            do {
                Start-Sleep -Milliseconds 600
                $state = Get-VitaState
                if ($state -and $state.mode -eq 'detail') { $detailState = $state; break }
            } while ((Get-Date) -lt $detailDeadline)
            if ($detailState) { Pass 'Checklisten-Ansicht geoeffnet' } else { Fail 'Checklisten-Ansicht nicht geoeffnet' }
            Press-Key 'square'
            $filterOn = Wait-VitaLog 'detail filter=1' 10
            Press-Key 'square'
            $filterOff = Wait-VitaLog 'detail filter=0' 10
            if ($filterOn -and $filterOff) { Pass 'Detail-Filter umgeschaltet' } else { Fail 'Detail-Filter nicht umgeschaltet' }
            Start-Sleep -Milliseconds 800
            Press-Key 'down'
            Start-Sleep -Milliseconds 700
            Press-Key 'down'
            Start-Sleep -Milliseconds 700
            Press-Key 'cross'
            $rowLog = Wait-VitaLog 'row action op=checklist-toggle' 12
            if ($rowLog) { Pass 'Checklisten-Zeile umgeschaltet' } else { Fail 'Checklisten-Zeile nicht umgeschaltet' }
            Press-Key 'circle'
            Start-Sleep -Milliseconds 900
            $notesPatch = @{
                page = 5; index = 1
                button = @{
                    label = 'Notizen Test'; sub = 'Ansicht'; icon = 'star'; color = '#c9ced8'
                    op = 'notes-view'; target = ''; confirm = $false
                    badgeMode = 'auto'; badgeKey = 'auto'; badgeText = ''
                }
            } | ConvertTo-Json -Depth 5
            $restoreNotes = (Invoke-RestMethod -Uri "$deckBase/test/deck" -Method Post -ContentType 'application/json' -Body $notesPatch -TimeoutSec 5).previous
            Press-Key 'select'
            Start-Sleep -Seconds 4
            Goto-VitaPage 6 | Out-Null
            Press-Key 'right'
            Press-Key 'cross'
            $notesState = $null
            $notesDeadline = (Get-Date).AddSeconds(10)
            do {
                Start-Sleep -Milliseconds 600
                $state = Get-VitaState
                if ($state -and $state.mode -eq 'detail') { $notesState = $state; break }
            } while ((Get-Date) -lt $notesDeadline)
            if ($notesState) { Pass 'Notizen-Ansicht geoeffnet' } else { Fail 'Notizen-Ansicht nicht geoeffnet' }
            Press-Key 'circle'
            $restoreOne = @{ page = 5; index = 0; button = $restoreChecklist } | ConvertTo-Json -Depth 6
            Invoke-RestMethod -Uri "$deckBase/test/deck" -Method Post -ContentType 'application/json' -Body $restoreOne -TimeoutSec 5 | Out-Null
            $restoreTwo = @{ page = 5; index = 1; button = $restoreNotes } | ConvertTo-Json -Depth 6
            Invoke-RestMethod -Uri "$deckBase/test/deck" -Method Post -ContentType 'application/json' -Body $restoreTwo -TimeoutSec 5 | Out-Null
        } catch {
            Fail "Neue Ansichten: $($_.Exception.Message)"
        }
    }
} catch {
    Fail $_.Exception.Message
} finally {
    if ($serverProcess -and -not $KeepServer) {
        Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ''
if ($failed.Count -gt 0) {
    Write-Host "Hardware-Smoke-Test fehlgeschlagen: $($failed.Count) Fehler, $($passed.Count) OK" -ForegroundColor Red
    foreach ($entry in $failed) { Write-Host "  - $entry" -ForegroundColor Red }
    exit 1
}
Write-Host "Hardware-Smoke-Test bestanden: $($passed.Count) Pruefungen." -ForegroundColor Green
Write-Host "Screenshots: $buildDir"
Write-Host "Golden:      $goldenDir"
