#requires -Version 5.1
<#
  Dauerlauf (Soak) fuer Vita Deck auf echter Hardware.

  Der Lauf treibt die Vita ueber den lokalen Testserver (tools/vita3k-test-server.js)
  und misst dabei, ob die App stabil bleibt. Bei Geraeteverlust (Ping oder
  Vitacompanion-Port weg, oder kein frischer Status) wartet das Skript bis zu
  5 Minuten auf Rueckkehr und sichert boot.log, crash-info.txt und phase.txt
  per FTP. Das Skript bricht nicht ab, wenn die Vita offline geht - das ist
  das Messergebnis.

  Voraussetzungen:
    - Vita Deck ist installiert (TITLEID VDEC00001) und gestartet
    - Vitacompanion 1.10 laeuft (TCP 1338, FTP 1337)
    - PS Vita und PC im selben LAN
    - node + tools/vita3k-test-server.js vorhanden (startet automatisch)

  Beispiele:
    powershell -ExecutionPolicy Bypass -File tools\vita-soak.ps1
    powershell -ExecutionPolicy Bypass -File tools\vita-soak.ps1 -Minutes 15 -IntervalSeconds 4
    powershell -ExecutionPolicy Bypass -File tools\vita-soak.ps1 -Minutes 12 -Host 192.168.1.50
#>
param(
    [int]$Minutes = 15,
    [int]$IntervalSeconds = 4,
    [Alias('Host')]
    [string]$Vita = '192.168.1.50',
    [int]$Port = 7374,
    [string]$Pin = '123456',
    [string]$OutDir = 'build/soak',
    [string]$PcIp = '192.168.1.10',
    [int]$CommandPort = 1338,
    [int]$FtpPort = 1337,
    [int]$OverlayEveryRounds = 4,
    [int]$LossWaitSeconds = 300,
    [switch]$KeepServer
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
if (-not [IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $root $OutDir }
$logDir = Join-Path $OutDir 'logs'
New-Item -ItemType Directory -Force -Path $OutDir, $logDir | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$reportFile = Join-Path $OutDir "soak-$stamp.txt"
$debugBase = "http://127.0.0.1:$($Port + 1000)"
$startedAt = Get-Date
$deadline = $startedAt.AddMinutes([Math]::Max(1, $Minutes))

$rounds = 0
$pagesOk = 0
$pagesFailed = 0
$errors = 0
$galleryOpened = 0
$paletteOpened = 0
$shotsRequested = 0
$shotsReceived = 0
$crashes = 0
$outageSeconds = 0
$deviceDown = $false
$direction = 1
$lastState = $null
$savedLogs = New-Object System.Collections.Generic.List[string]
$crashNotes = New-Object System.Collections.Generic.List[string]
$notes = New-Object System.Collections.Generic.List[string]
$serverProcess = $null
$serverStartedByUs = $false

function Write-Info([string]$text) {
    Write-Host $text
}

function Write-Note([string]$text) {
    $notes.Add($text) | Out-Null
    Write-Host "  ..  $text" -ForegroundColor Yellow
}

function Test-VitaPing([int]$timeoutMs = 2000) {
    try {
        $ping = New-Object System.Net.NetworkInformation.Ping
        $reply = $ping.Send($Vita, $timeoutMs)
        return $reply.Status -eq [System.Net.NetworkInformation.IPStatus]::Success
    } catch {
        return $false
    }
}

function Test-VitaTcp([int]$port, [int]$timeoutMs = 2000) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync($Vita, $port)
        if (-not $task.Wait($timeoutMs)) { return $false }
        return $client.Connected
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Send-Vita([string]$command, [int]$timeoutMs = 20000) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.Connect($Vita, $CommandPort)
        $stream = $client.GetStream()
        $stream.ReadTimeout = $timeoutMs
        $writer = New-Object IO.StreamWriter($stream)
        $writer.AutoFlush = $true
        $writer.Write($command + "`n")
        $buffer = New-Object byte[] 4096
        $text = New-Object Text.StringBuilder
        try {
            while ($true) {
                $read = $stream.Read($buffer, 0, $buffer.Length)
                if ($read -le 0) { break }
                [void]$text.Append([Text.Encoding]::UTF8.GetString($buffer, 0, $read))
            }
        } catch { }
        return $text.ToString()
    } catch {
        return ''
    } finally {
        $client.Close()
    }
}

function Get-SoakState {
    try {
        return Invoke-RestMethod -Uri "$debugBase/test/state" -TimeoutSec 4
    } catch {
        return $null
    }
}

function Get-FreshState([object]$state) {
    if (-not $state -or -not $state.vitaState) { return $null }
    try {
        $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$state.vitaState.at
    } catch {
        return $null
    }
    if ($age -lt 0 -or $age -gt 45000) { return $null }
    return $state.vitaState
}

function Send-Key([string]$key) {
    try {
        Invoke-RestMethod -Uri "$debugBase/test/remote?key=$key" -TimeoutSec 5 | Out-Null
        return $true
    } catch {
        return $false
    }
}

function Wait-StatePage([int]$expected, [int]$timeoutMs = 15000) {
    $end = (Get-Date).AddMilliseconds($timeoutMs)
    do {
        $state = Get-SoakState
        $fresh = Get-FreshState $state
        if ($fresh -and [int]$fresh.page -eq $expected) { return $fresh }
        Start-Sleep -Milliseconds 400
    } while ((Get-Date) -lt $end)
    return $null
}

function Wait-StateOverlay([string]$overlay, [int]$timeoutMs = 15000) {
    $end = (Get-Date).AddMilliseconds($timeoutMs)
    do {
        $state = Get-SoakState
        $fresh = Get-FreshState $state
        if ($fresh -and [string]$fresh.overlay -eq $overlay) { return $fresh }
        Start-Sleep -Milliseconds 400
    } while ((Get-Date) -lt $end)
    return $null
}

function Get-VitaFile([string]$remote, [string]$local, [int]$attempts = 2) {
    for ($i = 0; $i -lt $attempts; $i++) {
        Remove-Item $local -Force -ErrorAction SilentlyContinue
        curl.exe --silent --show-error --connect-timeout 5 --max-time 30 --user anonymous: "ftp://$Vita`:$FtpPort/$remote" -o $local 2>$null | Out-Null
        if ((Test-Path $local) -and (Get-Item $local).Length -gt 0) { return $true }
        Remove-Item $local -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    return $false
}

function Get-VitaText([string]$remote, [int]$attempts = 2) {
    $file = Join-Path $logDir 'vita-temp.txt'
    if (Get-VitaFile $remote $file $attempts) {
        try { return (Get-Content $file -Raw) } catch { return $null }
    }
    return $null
}

function Save-VitaLogs([string]$tag) {
    $result = @{}
    $names = @('boot.log', 'crash-info.txt', 'phase.txt', 'ui-phase.txt', 'boot-part1.log')
    foreach ($name in $names) {
        $remote = "ux0:/data/vitadeck/$name"
        $local = Join-Path $logDir "$stamp-$tag-$name"
        if (Get-VitaFile $remote $local) {
            $result[$name] = $local
            $savedLogs.Add($local) | Out-Null
        }
    }
    $boot = $result['boot.log']
    if ($boot -and (Test-Path $boot)) {
        Write-Host ''
        Write-Host "  Letzte 20 Zeilen $tag boot.log:" -ForegroundColor Cyan
        try {
            Get-Content $boot -Tail 20 | ForEach-Object { Write-Host "    $_" }
        } catch { }
    }
    return $result
}

function Wait-VitaReturn([int]$timeoutSeconds) {
    $end = (Get-Date).AddSeconds($timeoutSeconds)
    do {
        if ((Test-VitaTcp $CommandPort 1500) -or (Test-VitaPing 1500)) { return $true }
        Start-Sleep -Seconds 5
    } while ((Get-Date) -lt $end)
    return $false
}

function Wait-AppState([int]$timeoutSeconds) {
    $end = (Get-Date).AddSeconds($timeoutSeconds)
    do {
        $fresh = Get-FreshState (Get-SoakState)
        if ($fresh) { return $fresh }
        Start-Sleep -Milliseconds 800
    } while ((Get-Date) -lt $end)
    return $null
}

function Start-TestServer {
    $portOpen = Test-NetConnection -ComputerName '127.0.0.1' -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue
    if ($portOpen) { return }
    Write-Info "Starte Testserver auf Port $Port ..."
    $script:serverProcess = Start-Process -FilePath 'node' `
        -ArgumentList 'tools/vita3k-test-server.js', '--port', $Port, '--pin', $Pin `
        -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $script:serverStartedByUs = $true
    for ($i = 0; $i -lt 24; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-NetConnection -ComputerName '127.0.0.1' -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue) { break }
    }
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
    $ready = ($fields.ContainsKey('ip') -and $fields['ip'] -eq $PcIp -and
              $fields.ContainsKey('pin') -and $fields['pin'] -eq $Pin -and
              $fields.ContainsKey('port') -and [int]$fields['port'] -eq $Port)
    if ($ready) { return $false }
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add("ip=$PcIp")
    $lines.Add("port=$Port")
    $lines.Add("pin=$Pin")
    foreach ($key in $fields.Keys) {
        if ($key -notin @('ip', 'port', 'pin')) { $lines.Add("$key=$($fields[$key])") }
    }
    $local = Join-Path $logDir 'vita-settings.txt'
    Set-Content -Path $local -Value $lines -Encoding ASCII
    curl.exe --silent --show-error --max-time 30 --user anonymous: --upload-file $local "ftp://$Vita`:$FtpPort/$file" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Note "Verbindungsprofil $profile konnte nicht geschrieben werden."
        return $false
    }
    Write-Info "Verbindungsprofil $profile auf $PcIp`:$Port gesetzt."
    return $true
}

function Restart-VitaApp {
    Send-Vita 'quit VDEC00001' | Out-Null
    Start-Sleep -Seconds 3
    $launch = Send-Vita 'launch VDEC00001'
    if ($launch -notmatch 'Launched') {
        $launch = Send-Vita 'launch VDEC00001'
    }
    return (Wait-AppState 45)
}

function Get-ReportField([string]$file, [string]$pattern) {
    if (-not $file -or -not (Test-Path $file)) { return '' }
    $value = ''
    try {
        foreach ($line in (Get-Content $file)) {
            if ($line -match $pattern) { $value = $line }
        }
    } catch { }
    return $value
}

# Zwischenstand nach jeder 10. Runde und nach jedem Geraeteverlust.
# So ueberlebt das Messergebnis auch einen harten Abbruch des Skripts.
function Save-Checkpoint {
    try {
        $checkpoint = New-Object System.Collections.Generic.List[string]
        $checkpoint.Add('Vita Deck - Soak-Zwischenstand')
        $checkpoint.Add("Stand:        $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))")
        $checkpoint.Add("Start:        $($startedAt.ToString('yyyy-MM-dd HH:mm:ss'))")
        $checkpoint.Add("Runden:       $rounds")
        $checkpoint.Add("Seitenwechsel: $pagesOk OK, $pagesFailed Fehler")
        $checkpoint.Add("Galerie:      $galleryOpened, Palette: $paletteOpened")
        $checkpoint.Add("Screenshots:  $shotsRequested angefordert, $shotsReceived empfangen")
        $checkpoint.Add("Fehler:       $errors")
        $checkpoint.Add("Geraeteverluste: $crashes (${outageSeconds}s Ausfall)")
        if ($crashNotes.Count -gt 0) {
            $checkpoint.Add('')
            $checkpoint.Add('Abstuerze/Geraeteverluste:')
            foreach ($entry in $crashNotes) { $checkpoint.Add("  $entry") }
        }
        $checkpoint | Set-Content -Path (Join-Path $OutDir "soak-$stamp-partial.txt") -Encoding UTF8
    } catch { }
}

# ---------------------------------------------------------------- Start
$abort = $false
try {
    Write-Host ''
    Write-Host 'Vita Deck - Soak-Lauf' -ForegroundColor Cyan
    Write-Host "  Vita: $Vita  PC: $PcIp  Port: $Port  Dauer: $Minutes min  Intervall: ${IntervalSeconds}s"
    Write-Host "  Ausgabe: $OutDir"
    Write-Host ''

    do {
        # Testserver sicherstellen
        try {
            Start-TestServer
            $ping = Invoke-RestMethod -Uri "http://$PcIp`:$Port/api/ping" -TimeoutSec 5
            if ($ping.protocol -ne 3) { Write-Note "Bruecke meldet Protokoll $($ping.protocol), erwartet 3." }
            Invoke-RestMethod -Uri "$debugBase/test/reset" -TimeoutSec 5 | Out-Null
        } catch {
            Write-Note "Testserver nicht erreichbar: $($_.Exception.Message)"
        }
        if ($null -eq (Get-SoakState)) {
            throw "Test-API $debugBase nicht erreichbar. Laeuft die PC-App auf Port $Port?"
        }

        # Vita-Basis: erreichbar, Profil, App laeuft
        if (-not (Test-VitaPing 2500) -and -not (Test-VitaTcp $CommandPort 2500)) {
            Write-Info 'Vita nicht erreichbar - warte bis zu 5 Minuten ...'
            if (-not (Wait-VitaReturn $LossWaitSeconds)) {
                throw "Vita $Vita ist nicht erreichbar (Ping/Port $CommandPort)."
            }
        }
        Send-Vita 'version' | Out-Null
        Send-Vita 'screen on' | Out-Null
        Send-Vita 'nosleep on' | Out-Null

        $fresh = Get-FreshState (Get-SoakState)
        $profileChanged = $false
        try { $profileChanged = Ensure-VitaProfile } catch { Write-Note "Profilpruefung fehlgeschlagen: $($_.Exception.Message)" }
        if ($profileChanged -or -not $fresh) {
            $restarted = Restart-VitaApp
            if ($restarted) {
                Write-Info "Vita Deck laeuft (Seite $($restarted.page)/$($restarted.pages))."
            } else {
                Write-Note 'Vita Deck meldet nach dem Neustart keinen Status.'
            }
        } else {
            Write-Info "Vita Deck laeuft (Seite $($fresh.page)/$($fresh.pages))."
        }

        $fresh = Wait-AppState 45
        if (-not $fresh) { throw 'Vita Deck liefert keinen Status. Laeuft die App und stimmt das Profil?' }

        Save-VitaLogs 'start' | Out-Null
        Write-Host ''

        $lastState = $fresh
        $rounds = 0
        while ((Get-Date) -lt $deadline) {
            $rounds++
            $state = Get-SoakState
            if ($null -eq $state) {
                $errors++
                Write-Note "Runde ${rounds}: Testserver antwortet nicht - Neustart."
                Start-TestServer
                Start-Sleep -Seconds $IntervalSeconds
                continue
            }
            $reachable = (Test-VitaTcp $CommandPort 1500) -or (Test-VitaPing 1500)
            $fresh = Get-FreshState $state

            if (-not $reachable -or -not $fresh) {
                if (-not $deviceDown) {
                    $deviceDown = $true
                    $crashes++
                    $reason = if (-not $reachable) { 'Ping/Vitacompanion-Port weg' } else { 'kein frischer Status (App antwortet nicht)' }
                    Write-Host ''
                    Write-Host "  !!  Geraeteverlust in Runde ${rounds}: $reason" -ForegroundColor Red
                    $lostAt = Get-Date
                    $returned = Wait-VitaReturn $LossWaitSeconds
                    $outageSeconds += [int]((Get-Date) - $lostAt).TotalSeconds
                    Start-Sleep -Seconds 2
                    $crashLogs = Save-VitaLogs "crash$crashes"
                    $crashPhase = ''
                    if ($crashLogs['phase.txt'] -and (Test-Path $crashLogs['phase.txt'])) {
                        try { $crashPhase = (Get-Content $crashLogs['phase.txt'] -Raw).Trim() } catch { }
                    }
                    $crashNotes.Add("Runde ${rounds} ($reason): $crashPhase") | Out-Null
                    Save-Checkpoint
                    if ($returned) {
                        Write-Host '  OK  Vita ist zurueck.' -ForegroundColor Green
                        $fresh = Wait-AppState 20
                        if (-not $fresh) {
                            Write-Note 'Vita Deck laeuft nach der Rueckkehr nicht - Neustart.'
                            $fresh = Restart-VitaApp
                            if ($fresh) { Save-VitaLogs "crash$crashes-after" | Out-Null }
                        }
                    } else {
                        Write-Note "Vita kam innerhalb von $LossWaitSeconds s nicht zurueck."
                    }
                }
                if (-not $fresh) {
                    $fresh = Wait-AppState 3
                }
                if (-not $fresh) {
                    Start-Sleep -Seconds $IntervalSeconds
                    continue
                }
            }
            $deviceDown = $false
            $lastState = $fresh

            # Seite abwechselnd vor/zurueck
            $pages = if ([int]$fresh.pages -gt 0) { [int]$fresh.pages } else { 1 }
            $current = [int]$fresh.page
            $expected = $current + $direction
            if ($expected -gt $pages) { $expected = 1 }
            if ($expected -lt 1) { $expected = $pages }
            $key = if ($direction -gt 0) { 'r1' } else { 'l1' }
            if (-not (Send-Key $key)) {
                $errors++
                Write-Note "Runde ${rounds}: Seitenwechsel konnte nicht gesendet werden."
            } else {
                $moved = Wait-StatePage $expected 15000
                if ($moved) {
                    $pagesOk++
                } else {
                    $pagesFailed++
                    $errors++
                    Write-Note "Runde ${rounds}: Seitenwechsel $current -> $expected nicht bestaetigt."
                }
            }
            $direction = -$direction

            # Ueberlagerungen und Screenshot in festem Takt
            if ($OverlayEveryRounds -gt 0 -and ($rounds % $OverlayEveryRounds) -eq 0) {
                if (Send-Key 'gallery') {
                    if (Wait-StateOverlay 'gallery' 15000) {
                        $galleryOpened++
                        Send-Key 'circle' | Out-Null
                        if (-not (Wait-StateOverlay 'none' 15000)) {
                            $errors++
                            Write-Note "Runde ${rounds}: Galerie liess sich nicht schliessen."
                        }
                    } else {
                        $errors++
                        Write-Note "Runde ${rounds}: Galerie wurde nicht geoeffnet."
                        Send-Key 'circle' | Out-Null
                    }
                } else {
                    $errors++
                }

                if (Send-Key 'palette') {
                    if (Wait-StateOverlay 'palette' 15000) {
                        $paletteOpened++
                        Send-Key 'circle' | Out-Null
                        if (-not (Wait-StateOverlay 'none' 15000)) {
                            $errors++
                            Write-Note "Runde ${rounds}: Befehlspalette liess sich nicht schliessen."
                        }
                    } else {
                        $errors++
                        Write-Note "Runde ${rounds}: Befehlspalette wurde nicht geoeffnet."
                        Send-Key 'circle' | Out-Null
                    }
                } else {
                    $errors++
                }

                $shotBefore = 0
                $stateBeforeShot = Get-SoakState
                try { $shotBefore = [long]$stateBeforeShot.lastScreenshotAt } catch { $shotBefore = 0 }
                try {
                    Invoke-RestMethod -Uri "$debugBase/test/shot" -TimeoutSec 5 | Out-Null
                    $shotsRequested++
                    $shotDeadline = (Get-Date).AddSeconds(30)
                    $received = $false
                    do {
                        Start-Sleep -Milliseconds 800
                        $shotState = Get-SoakState
                        try {
                            if ($shotState -and [long]$shotState.lastScreenshotAt -gt $shotBefore) { $received = $true; break }
                        } catch { }
                    } while ((Get-Date) -lt $shotDeadline)
                    if ($received) {
                        $shotsReceived++
                    } else {
                        $errors++
                        Write-Note "Runde ${rounds}: Screenshot nicht empfangen."
                    }
                } catch {
                    $errors++
                    Write-Note "Runde ${rounds}: Screenshot-Anforderung fehlgeschlagen."
                }
            }

            if (($rounds % 10) -eq 0) { Save-Checkpoint }
            Start-Sleep -Seconds $IntervalSeconds
        }
    } while ($false)
} catch {
    Write-Note "Soak abgebrochen: $($_.Exception.Message)"
    $abort = $true
} finally {
    Save-Checkpoint
    $endedAt = Get-Date
    # Abschluss-Snapshot (nur wenn die Vita noch antwortet)
    $finalLogs = @{}
    if ((Test-VitaTcp $FtpPort 1500)) {
        $finalLogs = Save-VitaLogs 'final'
    }
    if ($finalLogs.Count -eq 0) { Write-Note 'Abschluss-Logs konnten nicht per FTP geholt werden.' }

    $duration = [int]($endedAt - $startedAt).TotalSeconds
    $phaseFile = $finalLogs['phase.txt']
    $bootFile = $finalLogs['boot.log']
    $lastPhase = Get-ReportField $phaseFile '^\[' 
    $heapFirst = ''
    $heapLast = ''
    if ($bootFile -and (Test-Path $bootFile)) {
        try {
            $heapLines = @(Get-Content $bootFile | Where-Object { $_ -match 'heap free=\d+ maxblock=\d+' })
            if ($heapLines.Count -gt 0) {
                $heapFirst = ($heapLines[0] -replace '^\[[0-9]+ ms\] ', '')
                $heapLast = ($heapLines[-1] -replace '^\[[0-9]+ ms\] ', '')
            }
        } catch { }
    }
    if (-not $lastPhase -and $finalLogs['phase.txt']) { $lastPhase = Get-Content $finalLogs['phase.txt'] -Raw -ErrorAction SilentlyContinue }

    $failed = ($errors + $crashes)
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add('Vita Deck - Soak-Report')
    $lines.Add('========================')
    $lines.Add("Start:        $($startedAt.ToString('yyyy-MM-dd HH:mm:ss'))")
    $lines.Add("Ende:         $($endedAt.ToString('yyyy-MM-dd HH:mm:ss'))")
    $lines.Add("Laufzeit:     $duration s (geplant $Minutes min)")
    $lines.Add("Ziel:         Vita $Vita, Bruecke ${PcIp}:$Port, PIN $Pin")
    $lines.Add('')
    $lines.Add("Runden:       $rounds (Intervall ${IntervalSeconds}s)")
    $lines.Add("Seitenwechsel: $pagesOk OK, $pagesFailed Fehler")
    $lines.Add("Galerie:      $galleryOpened mal geoeffnet")
    $lines.Add("Palette:      $paletteOpened mal geoeffnet")
    $lines.Add("Screenshots:  $shotsRequested angefordert, $shotsReceived empfangen")
    $lines.Add("Fehler:       $errors")
    $lines.Add("Abstuerze:    $crashes Geraeteverlust-Ereignisse, ${outageSeconds}s Ausfall")
    $lines.Add("Gesamt:       $failed Fehler/Ereignisse")
    $lines.Add('')
    $lines.Add("Letzte Phase: $lastPhase")
    $lines.Add("Heap Anfang:  $heapFirst")
    $lines.Add("Heap Ende:    $heapLast")
    if ($crashNotes.Count -gt 0) {
        $lines.Add('')
        $lines.Add('Abstuerze/Geraeteverluste:')
        foreach ($entry in $crashNotes) { $lines.Add("  $entry") }
    }
    $lines.Add('')
    if ($savedLogs.Count -gt 0) {
        $lines.Add('Gesicherte Logs:')
        foreach ($entry in $savedLogs) { $lines.Add("  $entry") }
    } else {
        $lines.Add('Gesicherte Logs: keine')
    }
    if ($notes.Count -gt 0) {
        $lines.Add('')
        $lines.Add('Hinweise:')
        foreach ($entry in $notes) { $lines.Add("  - $entry") }
    }
    $lines | Set-Content -Path $reportFile -Encoding UTF8

    Write-Host ''
    Write-Host "Soak beendet: $rounds Runden, $pagesOk Seitenwechsel OK, $errors Fehler, $crashes Geraeteverluste." -ForegroundColor Cyan
    Write-Host "Bericht: $reportFile"
    if ($lastPhase) { Write-Host "Letzte Phase: $lastPhase" }

    if ($script:serverStartedByUs -and -not $KeepServer -and $script:serverProcess) {
        Stop-Process -Id $script:serverProcess.Id -Force -ErrorAction SilentlyContinue
    }
    if ($abort) { exit 1 }
}
