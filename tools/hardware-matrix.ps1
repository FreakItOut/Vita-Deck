#requires -Version 5.1
<#
  Hardware-Matrix fuer Vita Deck.

  Fuehrt den Hardware-Smoke-Test nacheinander auf mehreren Vitas aus.
  Ein gemeinsamer Testserver wird gestartet und fuer alle Geraete genutzt.

  Beispiel:
    powershell -ExecutionPolicy Bypass -File tools\hardware-matrix.ps1 `
      -VitaIps 192.168.1.50,192.168.1.51 -AllPages

  Getestete Matrix (manuell zu fuellen):
    - PS Vita 3.60 / Enso 11 / PCH-2000
    - PS Vita 3.65 / Enso / PCH-1000
    - PS TV (sofern Vita Deck dort startet)
    - physische L/R-Schultertasten
    - WLAN-Reconnect und 2-Stunden-Soak
#>
param(
    [string[]]$VitaIps = @('192.168.1.50'),
    [string]$PcIp = '192.168.1.10',
    [int]$TestServerPort = 7374,
    [string]$Pin = '123456',
    [switch]$AllPages,
    [switch]$UpdateGolden,
    [int]$SoakMinutes = 0
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$test = Join-Path $root 'tools\vita-hardware-test.ps1'
$package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$server = $null
$results = New-Object System.Collections.Generic.List[object]

try {
    $portOpen = Test-NetConnection -ComputerName '127.0.0.1' -Port $TestServerPort -InformationLevel Quiet -WarningAction SilentlyContinue
    if (-not $portOpen) {
        $server = Start-Process -FilePath 'node' `
            -ArgumentList 'tools/vita3k-test-server.js', '--port', $TestServerPort, '--pin', $Pin `
            -WorkingDirectory $root -WindowStyle Hidden -PassThru
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            if (Test-NetConnection -ComputerName '127.0.0.1' -Port $TestServerPort -InformationLevel Quiet -WarningAction SilentlyContinue) { break }
        }
    }

    foreach ($ip in $VitaIps) {
        Write-Host ''
        Write-Host "=== Matrix: $ip ===" -ForegroundColor Cyan
        $arguments = @(
            '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $test,
            '-Vita', $ip, '-PcIp', $PcIp, '-TestServerPort', $TestServerPort,
            '-Pin', $Pin, '-ExpectVersion', $package.version, '-KeepServer'
        )
        if ($AllPages) { $arguments += '-AllPages' }
        if ($UpdateGolden -and $ip -eq $VitaIps[0]) { $arguments += '-UpdateGolden' }
        & powershell @arguments
        $results.Add([pscustomobject]@{ Vita = $ip; ExitCode = $LASTEXITCODE })
    }

    if ($SoakMinutes -gt 0) {
        Write-Host ''
        Write-Host "Soak-Test: $SoakMinutes Minuten Statusabrufe ..." -ForegroundColor Cyan
        $deadline = (Get-Date).AddMinutes($SoakMinutes)
        $errors = 0
        while ((Get-Date) -lt $deadline) {
            try {
                $status = Invoke-RestMethod -Uri "http://$PcIp`:$TestServerPort/api/status?pin=$Pin" -Headers @{ 'X-Vita-Deck' = '1' } -TimeoutSec 20
                if (-not $status.ok) { $errors++ }
            } catch {
                $errors++
            }
            Start-Sleep -Seconds 30
        }
        if ($errors -eq 0) { Write-Host '  OK  Soak-Test ohne Fehler' -ForegroundColor Green }
        else { Write-Host "  !!  Soak-Test: $errors Fehler" -ForegroundColor Red }
    }
} finally {
    if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
}

Write-Host ''
Write-Host 'Matrix-Ergebnis:' -ForegroundColor Cyan
foreach ($entry in $results) {
    $state = if ($entry.ExitCode -eq 0) { 'OK' } else { "FEHLER ($($entry.ExitCode))" }
    $color = if ($entry.ExitCode -eq 0) { 'Green' } else { 'Red' }
    Write-Host "  $($entry.Vita): $state" -ForegroundColor $color
}
if ($results | Where-Object { $_.ExitCode -ne 0 }) { exit 1 }
