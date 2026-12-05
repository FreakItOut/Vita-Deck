#requires -Version 5.1
<#
  Baut das VPK zweimal ueber tools/build-vita.ps1 -SkipAssets und vergleicht
  die SHA-256-Pruefsummen. Bei Abweichung endet das Skript mit Exitcode 1.

  Nur lokal oder per workflow_dispatch gedacht (benoetigt VitaSDK und Python).

  Aufruf:
    powershell -ExecutionPolicy Bypass -File tools\verify-repro.ps1
    powershell -ExecutionPolicy Bypass -File tools\verify-repro.ps1 -Sdk C:\vitasdk

  Ergebnis:
    build/repro-report.json
    build/repro-report.md
#>
param(
    [string]$Sdk = $env:VITASDK,
    [string]$OutDir = 'build'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$buildScript = Join-Path $root 'tools\build-vita.ps1'
$vpk = Join-Path $root 'dist\VitaDeck.vpk'
$reportDir = Join-Path $root $OutDir

if (-not (Test-Path $buildScript)) { throw "Build-Skript fehlt: $buildScript" }
New-Item -ItemType Directory -Force -Path $reportDir | Out-Null

function Invoke-VpkBuild([int]$Run) {
    Write-Host ''
    Write-Host "=== Reproduzierbarer Build $Run/2 ===" -ForegroundColor Cyan
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $buildScript, '-SkipAssets')
    if ($Sdk) { $arguments += @('-Sdk', $Sdk) }

    & powershell @arguments | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw "Build $Run fehlgeschlagen (Exitcode $LASTEXITCODE)."
    }
    if (-not (Test-Path $vpk)) {
        throw "VPK fehlt nach Build $Run`: $vpk"
    }

    $item = Get-Item $vpk
    [pscustomobject]@{
        run = $Run
        sha256 = (Get-FileHash -Algorithm SHA256 -Path $vpk).Hash.ToUpperInvariant()
        sizeBytes = $item.Length
        builtAt = (Get-Date).ToUniversalTime().ToString('o')
    }
}

$started = (Get-Date).ToUniversalTime()
$first = Invoke-VpkBuild 1
$second = Invoke-VpkBuild 2
$finished = (Get-Date).ToUniversalTime()

$match = ($first.sha256 -eq $second.sha256) -and ($first.sizeBytes -eq $second.sizeBytes)
$report = [ordered]@{
    tool = 'vita-deck-verify-repro'
    schemaVersion = 1
    generatedAt = $finished.ToString('o')
    startedAt = $started.ToString('o')
    durationSeconds = [Math]::Round(($finished - $started).TotalSeconds, 1)
    vpk = 'dist/VitaDeck.vpk'
    sdk = if ($Sdk) { $Sdk } else { 'auto' }
    identical = $match
    runs = @($first, $second)
}

$jsonPath = Join-Path $reportDir 'repro-report.json'
$markdownPath = Join-Path $reportDir 'repro-report.md'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($jsonPath, ($report | ConvertTo-Json -Depth 5), $utf8NoBom)

$lines = @(
    '# Reproduzierbarer VPK-Build',
    '',
    "Erzeugt: $($report.generatedAt)",
    "Dauer: $($report.durationSeconds) s",
    '',
    '| Lauf | SHA-256 | Groesse |',
    '|---|---|---:|',
    "| 1 | ``$($first.sha256)`` | $($first.sizeBytes) B |",
    "| 2 | ``$($second.sha256)`` | $($second.sizeBytes) B |",
    '',
    "Ergebnis: **$(if ($match) { 'identisch' } else { 'ABWEICHUNG' })**",
    ''
)
[System.IO.File]::WriteAllText($markdownPath, ($lines -join [Environment]::NewLine), $utf8NoBom)

Write-Host ''
Write-Host "Lauf 1: $($first.sha256) ($($first.sizeBytes) B)"
Write-Host "Lauf 2: $($second.sha256) ($($second.sizeBytes) B)"
Write-Host "Bericht: $jsonPath"
Write-Host "Bericht: $markdownPath"

if (-not $match) {
    Write-Error 'Reproduzierbarkeit verletzt: Die beiden VPK-Builds unterscheiden sich.'
    exit 1
}

Write-Host 'Reproduzierbar: beide VPK-Builds sind byte-identisch.' -ForegroundColor Green
exit 0
