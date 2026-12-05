#requires -Version 5.1
<#
  Ausfall-Test fuer Vita Deck.

  Startet den Testserver, wartet auf die Vita, stoppt den Server fuer
  -OutageSeconds, startet ihn neu und prueft, ob die App weiterlaeuft:
    - während des Ausfalls: status-/worker-status-error (kein Einfrieren)
    - nach Rückkehr: neue status-parsed-Zeilen, Phase schreitet fort
    - Remote-Seitenwechsel (R1) funktioniert wieder
  Sichert boot.log/phase.txt vor und nach dem Ausfall.

  Aufruf:
    powershell -ExecutionPolicy Bypass -File tools\vita-outage-test.ps1
#>
param(
    [string]$Vita = '192.168.1.50',
    [int]$Port = 7374,
    [string]$Pin = '123456',
    [int]$CommandPort = 1338,
    [int]$FtpPort = 1337,
    [int]$OutageSeconds = 30,
    [int]$OnlineTimeoutSeconds = 60,
    [int]$RecoverTimeoutSeconds = 150,
    [string]$OutDir = 'build/outage',
    [switch]$KeepServer
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
if (-not [IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $root $OutDir }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$report = Join-Path $OutDir "outage-$stamp.txt"
$debugBase = "http://127.0.0.1:$($Port + 1000)"
$server = $null

function Test-Tcp([string]$ip, [int]$port, [int]$timeoutMs) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync($ip, $port)
        if (-not $task.Wait($timeoutMs)) { return $false }
        return $client.Connected
    } catch { return $false } finally { $client.Close() }
}

function Get-SoakState {
    try { return Invoke-RestMethod "$debugBase/test/state" -TimeoutSec 4 } catch { return $null }
}

function Get-FreshState([object]$state) {
    if (-not $state -or -not $state.vitaState) { return $null }
    try { $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$state.vitaState.at } catch { return $null }
    if ($age -lt 0 -or $age -gt 30000) { return $null }
    return $state.vitaState
}

function Get-VitaFile([string]$remote, [string]$local) {
    for ($i = 0; $i -lt 3; $i++) {
        Remove-Item $local -Force -ErrorAction SilentlyContinue
        curl.exe --silent --connect-timeout 5 --max-time 30 --user anonymous: "ftp://$Vita`:$FtpPort/$remote" -o $local 2>$null | Out-Null
        if ((Test-Path $local) -and (Get-Item $local).Length -gt 0) { return $true }
        Remove-Item $local -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    return $false
}

function Kill-TestServers {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -match 'vita3k-test-server' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Start-TestServer {
    Kill-TestServers
    Start-Sleep -Seconds 2
    $script:server = Start-Process -FilePath 'node' `
        -ArgumentList 'tools/vita3k-test-server.js', '--port', $Port, '--pin', $Pin `
        -WorkingDirectory $root -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $ping = Invoke-RestMethod "http://127.0.0.1:$Port/api/ping" -TimeoutSec 2
            if ($ping.protocol -eq 3) { return $true }
        } catch { }
    }
    return $false
}

function Stop-TestServer {
    if ($script:server) {
        Stop-Process -Id $script:server.Id -Force -ErrorAction SilentlyContinue
        $script:server = $null
    }
    Kill-TestServers
    Start-Sleep -Seconds 1
}

function Wait-Online([int]$timeoutSeconds) {
    $end = (Get-Date).AddSeconds($timeoutSeconds)
    do {
        $fresh = Get-FreshState (Get-SoakState)
        if ($fresh) { return $fresh }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $end)
    return $null
}

$lines = New-Object System.Collections.Generic.List[string]
function Log([string]$text) { Write-Host $text; $lines.Add($text) | Out-Null }

Log 'Vita Deck - Ausfall-Test'
Log "Vita $Vita, Bruecke ${Port}, PIN $Pin, Ausfall ${OutageSeconds}s"

$failed = $false
try {
    if (-not (Test-Tcp $Vita $CommandPort 2500) -and -not (Test-Tcp $Vita $FtpPort 2500)) {
        throw "Vita $Vita nicht erreichbar (1338/1337)."
    }
    if (-not (Start-TestServer)) { throw "Testserver auf Port $Port startet nicht." }

    $fresh = Wait-Online $OnlineTimeoutSeconds
    if (-not $fresh) { throw 'Kein frischer Vita-Status vor dem Ausfall.' }
    $prePage = [int]$fresh.page
    Log "Vor Ausfall: Seite $prePage/$($fresh.pages), Modus $($fresh.mode)"

    $beforeFile = Join-Path $OutDir "$stamp-before-boot.log"
    if (-not (Get-VitaFile 'ux0:/data/vitadeck/boot.log' $beforeFile)) { throw 'Boot-Log vor dem Ausfall nicht lesbar.' }
    $beforeLines = @(Get-Content $beforeFile -ErrorAction Stop).Count
    Log "Boot-Log vor Ausfall: $beforeLines Zeilen"

    Stop-TestServer
    Log "Server gestoppt ($(Get-Date -Format HH:mm:ss)) - ${OutageSeconds}s Ausfall ..."
    Start-Sleep -Seconds $OutageSeconds

    $duringFile = Join-Path $OutDir "$stamp-during-boot.log"
    $null = Get-VitaFile 'ux0:/data/vitadeck/boot.log' $duringFile
    if (Test-Path $duringFile) {
        $duringTail = @(Get-Content $duringFile | Select-Object -Last 30)
        $errorHits = @($duringTail | Where-Object { $_ -match 'status response code=-1|status response code=-2|worker-status-error|icons-sync-error|config response code=-1' })
        Log "Waehrend Ausfall: $($errorHits.Count) Fehlerzeilen in den letzten 30 (erwartet, kein Freeze)."
    }

    if (-not (Start-TestServer)) { throw 'Testserver-Neustart fehlgeschlagen.' }
    Log "Server neu gestartet ($(Get-Date -Format HH:mm:ss)), warte auf Status ..."
    $afterFresh = Wait-Online $RecoverTimeoutSeconds
    if (-not $afterFresh) { throw 'Vita meldet nach Server-Rueckkehr keinen frischen Status.' }
    Log "Nach Rueckkehr: Seite $($afterFresh.page)/$($afterFresh.pages), Modus $($afterFresh.mode)"

    $postPage = [int]$afterFresh.page
    $expected = $postPage + 1
    if ($expected -gt [Math]::Max(1, [int]$afterFresh.pages)) { $expected = 1 }
    try {
        Invoke-RestMethod "$debugBase/test/remote?key=r1" -TimeoutSec 5 | Out-Null
    } catch { }
    $pageChanged = $false
    $pageDeadline = (Get-Date).AddSeconds(20)
    do {
        Start-Sleep -Milliseconds 700
        $now = Get-FreshState (Get-SoakState)
        if ($now -and [int]$now.page -ne $postPage) { $pageChanged = $true; $postPage = [int]$now.page; break }
    } while ((Get-Date) -lt $pageDeadline)
    Log "Seitenwechsel nach Rueckkehr: $(if ($pageChanged) { "OK (Seite $postPage)" } else { 'FEHLGESCHLAGEN' })"

    $afterFile = Join-Path $OutDir "$stamp-after-boot.log"
    if (-not (Get-VitaFile 'ux0:/data/vitadeck/boot.log' $afterFile)) { throw 'Boot-Log nach dem Ausfall nicht lesbar.' }
    $phaseFile = Join-Path $OutDir "$stamp-after-phase.txt"
    $null = Get-VitaFile 'ux0:/data/vitadeck/phase.txt' $phaseFile
    $uiPhaseFile = Join-Path $OutDir "$stamp-after-ui-phase.txt"
    $null = Get-VitaFile 'ux0:/data/vitadeck/ui-phase.txt' $uiPhaseFile

    $afterLines = @(Get-Content $afterFile -ErrorAction Stop)
    $newLines = @($afterLines | Select-Object -Skip $beforeLines)
    $statusResumed = @($newLines | Where-Object { $_ -match 'status parsed views=|worker-status-ok' }).Count -gt 0
    $overflow = @($newLines | Where-Object { $_ -match 'remote queue overflow' }).Count
    $stale = @($newLines | Where-Object { $_ -match 'remote stale pre-boot' }).Count
    $errorHitsAfter = @($newLines | Where-Object { $_ -match 'status response code=-1|worker-status-error|icons-sync-error' }).Count
    $lastPhase = ''
    if (Test-Path $phaseFile) { $lastPhase = (Get-Content $phaseFile -Raw).Trim() }
    $lastUiPhase = ''
    if (Test-Path $uiPhaseFile) { $lastUiPhase = (Get-Content $uiPhaseFile -Raw).Trim() }

    Log "Neue Log-Zeilen nach Rueckkehr: $($newLines.Count)"
    Log "Status laeuft weiter: $(if ($statusResumed) { 'OK' } else { 'FEHLER' })"
    Log "Fehlerzeilen waehrend/nach Ausfall: $errorHitsAfter"
    Log "Queue-Overflow: $overflow, remote stale pre-boot: $stale"
    Log "Letzte Phase: $lastPhase"
    Log "Letzte UI-Phase: $lastUiPhase"

    if (-not $statusResumed -or -not $pageChanged -or $overflow -gt 0) { $failed = $true }
} catch {
    Log "FEHLER: $($_.Exception.Message)"
    $failed = $true
} finally {
    if (-not $KeepServer) { Stop-TestServer }
    Log ''
    Log $(if ($failed) { 'ERGEBNIS: FAIL' } else { 'ERGEBNIS: OK' })
    $lines | Set-Content -Path $report -Encoding UTF8
    Write-Host "Bericht: $report"
}

if ($failed) { exit 1 }
