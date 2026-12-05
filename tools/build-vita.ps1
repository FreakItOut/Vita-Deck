#requires -Version 5.1
<#
  Baut die native PS-Vita-App und packt sie als VPK.

  Voraussetzungen:
    - VitaSDK mit libvita2d (siehe ANLEITUNG.md)
    - VITASDK gesetzt oder SDK unter %LOCALAPPDATA%\Temp\opencode\vitasdk-current / C:\vitasdk

  Aufruf:
    powershell -ExecutionPolicy Bypass -File tools\build-vita.ps1
#>
param(
    [string]$Sdk = $env:VITASDK,
    [switch]$SkipAssets
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'dist'
$buildDir = Join-Path $root 'build\vita'
$srcDir = Join-Path $root 'vita\src'
$vitaDir = Join-Path $root 'vita'

function Find-Sdk {
    $candidates = @()
    if ($Sdk) { $candidates += $Sdk }
    if ($env:VITASDK) { $candidates += $env:VITASDK }
    $candidates += (Join-Path $env:LOCALAPPDATA 'Temp\opencode\vitasdk-current')
    $candidates += 'C:\vitasdk'
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path (Join-Path $candidate 'bin\arm-vita-eabi-gcc.exe'))) {
            return $candidate
        }
    }
    return $null
}

$sdkPath = Find-Sdk
if (-not $sdkPath) {
    throw 'VitaSDK nicht gefunden. VITASDK setzen oder SDK nach C:\vitasdk installieren.'
}

$env:VITASDK = $sdkPath
$env:PATH = (Join-Path $sdkPath 'bin') + ';' + $env:PATH
New-Item -ItemType Directory -Force -Path $outDir, $buildDir | Out-Null

# Eine Quelle der Wahrheit: Version aus package.json in den C-Code schreiben.
$package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$versionHeader = @"
#ifndef VD_VERSION_H
#define VD_VERSION_H
#define VD_APP_VERSION "$($package.version)"
#endif
"@
Set-Content -Path (Join-Path $srcDir 'version.h') -Value $versionHeader -Encoding ASCII

if (-not $SkipAssets) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'tools\make-assets.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Asset-Erzeugung fehlgeschlagen.' }
}

$sources = @(
    'main.c', 'ui.c', 'util.c', 'json.c', 'parse.c', 'http.c', 'settings.c', 'sha256.c', 'qr.c', 'icons.c',
    'quirc/quirc.c', 'quirc/decode.c', 'quirc/identify.c', 'quirc/version_db.c'
) | ForEach-Object { Join-Path $srcDir $_ }

$gccArgs = @(
    '-std=gnu11', '-Os', '-ffunction-sections', '-fdata-sections', '-Wall', '-Wextra',
    '-mfloat-abi=hard', '-march=armv7-a', '-mfpu=neon', '-mthumb',
    "-I$(Join-Path $sdkPath 'arm-vita-eabi\include')",
    "-I$srcDir"
) + $sources + @(
    "-L$(Join-Path $sdkPath 'arm-vita-eabi\lib')",
    '-lvita2d', '-lfreetype', '-lbz2', '-lpng16', '-lz', '-ljpeg',
    '-lSceAppMgr_stub', '-lSceGxm_stub', '-lSceDisplay_stub',
    '-lSceCtrl_stub', '-lSceTouch_stub', '-lSceNet_stub', '-lSceNetCtl_stub',
    '-lSceCamera_stub', '-lSceSysmodule_stub', '-lSceCommonDialog_stub', '-lSceLibKernel_stub', '-lScePower_stub', '-lScePvf_stub',
    '-lSceIme_stub',
    '-lm', '-Wl,-q,--gc-sections',
    # Der RW-Segment-Start wird eine 64-KB-Seite nach hinten gelegt, damit
    # vita-elf-create seine SCE-Daten (Stubs/Imports) im Loch zwischen
    # RO- und RW-Segment ablegen kann. Ohne den Puffer ueberlappen beide
    # Segmente, sobald .text/.rodata wachsen, und vita-elf-create stuerzt ab.
    '-Wl,--section-start=.init_array=0x81120000',
    '-o', (Join-Path $buildDir 'vitadeck.elf')
)

Write-Host 'Kompiliere Vita-App ...'
& (Join-Path $sdkPath 'bin\arm-vita-eabi-gcc.exe') @gccArgs
if ($LASTEXITCODE -ne 0) { throw 'Kompilierung fehlgeschlagen.' }

$elf = Join-Path $buildDir 'vitadeck.elf'
$velf = Join-Path $buildDir 'vitadeck.velf'
$eboot = Join-Path $buildDir 'eboot.bin'
$sfo = Join-Path $buildDir 'param.sfo'
$vpk = Join-Path $outDir 'VitaDeck.vpk'

Write-Host 'Erzeuge VELF, EBOOT und param.sfo ...'
& (Join-Path $sdkPath 'bin\vita-elf-create.exe') $elf $velf
if ($LASTEXITCODE -ne 0) { throw 'vita-elf-create fehlgeschlagen.' }

& (Join-Path $sdkPath 'bin\vita-make-fself.exe') -c $velf $eboot
if ($LASTEXITCODE -ne 0) { throw 'vita-make-fself fehlgeschlagen.' }

& (Join-Path $sdkPath 'bin\vita-mksfoex.exe') -s TITLE_ID=VDEC00001 -s APP_VER=01.00 -d ATTRIBUTE2=12 'Vita Deck' $sfo
if ($LASTEXITCODE -ne 0) { throw 'vita-mksfoex fehlgeschlagen.' }

Write-Host 'Packe VPK ...'

# Reproduzierbarer Build: feste Zeitstempel fuer alle VPK-Eintraege.
$fixedTime = [DateTime]::SpecifyKind([DateTime]'2026-01-01T00:00:00', [DateTimeKind]::Utc)
foreach ($file in @($eboot, $sfo)) {
    (Get-Item $file).LastWriteTimeUtc = $fixedTime
}
Get-ChildItem -Path (Join-Path $vitaDir 'sce_sys') -Recurse -File | ForEach-Object {
    $_.LastWriteTimeUtc = $fixedTime
}

function Assert-VitaPng([string]$Path, [int]$Width, [int]$Height) {
    if (-not (Test-Path $Path)) { throw "Vita-Grafik fehlt: $Path" }
    $bytes = [System.IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -lt 33) { throw "Ungueltige PNG-Datei: $Path" }
    $signature = ($bytes[0..7] | ForEach-Object { $_.ToString('X2') }) -join ''
    if ($signature -ne '89504E470D0A1A0A') { throw "Keine PNG-Datei: $Path" }
    $w = ([int]$bytes[16] * 16777216) + ([int]$bytes[17] * 65536) + ([int]$bytes[18] * 256) + [int]$bytes[19]
    $h = ([int]$bytes[20] * 16777216) + ([int]$bytes[21] * 65536) + ([int]$bytes[22] * 256) + [int]$bytes[23]
    $depth = [int]$bytes[24]
    $colorType = [int]$bytes[25]
    if ($depth -ne 8 -or $colorType -ne 3) {
        throw "0x8010113D vermeiden: $Path muss 8-Bit-Palette sein (ist depth=$depth, colorType=$colorType)."
    }
    if ($w -ne $Width -or $h -ne $Height) {
        throw "Falsche Groesse fuer ${Path}: ${w}x${h}, erwartet ${Width}x${Height}."
    }
    Write-Host "  OK $([System.IO.Path]::GetFileName($Path)): ${w}x${h}, 8-Bit-Palette"
}

Assert-VitaPng "$vitaDir\sce_sys\icon0.png" 128 128
Assert-VitaPng "$vitaDir\sce_sys\pic0.png" 960 544
Assert-VitaPng "$vitaDir\sce_sys\livearea\contents\bg.png" 840 500
Assert-VitaPng "$vitaDir\sce_sys\livearea\contents\startup.png" 280 158

$packArgs = @(
    '-s', $sfo, '-b', $eboot,
    '-a', "$vitaDir\sce_sys\icon0.png=sce_sys/icon0.png",
    '-a', "$vitaDir\sce_sys\pic0.png=sce_sys/pic0.png",
    '-a', "$vitaDir\sce_sys\livearea\contents\bg.png=sce_sys/livearea/contents/bg.png",
    '-a', "$vitaDir\sce_sys\livearea\contents\startup.png=sce_sys/livearea/contents/startup.png",
    '-a', "$vitaDir\sce_sys\livearea\contents\template.xml=sce_sys/livearea/contents/template.xml"
)
$atlas = Join-Path $root 'assets\vita\atlas.png'
if (Test-Path $atlas) { $packArgs += @('-a', "$atlas=atlas.png") }
$logo = Join-Path $root 'assets\vita\logo.png'
if (Test-Path $logo) { $packArgs += @('-a', "$logo=logo.png") }
$fontFile = Join-Path $root 'assets\vita\font.ttf'
if (Test-Path $fontFile) { $packArgs += @('-a', "$fontFile=font.ttf") }
$packArgs += $vpk
& (Join-Path $sdkPath 'bin\vita-pack-vpk.exe') @packArgs
if ($LASTEXITCODE -ne 0) { throw 'vita-pack-vpk fehlgeschlagen.' }
& python (Join-Path $root 'tools\normalize-vpk.py') $vpk
if ($LASTEXITCODE -ne 0) { throw 'VPK-Normalisierung fehlgeschlagen.' }

# VPK fuer die PC-App mitliefern
$assetVpk = Join-Path $root 'assets\vita\VitaDeck.vpk'
New-Item -ItemType Directory -Force -Path (Split-Path $assetVpk) | Out-Null
Copy-Item -Force $vpk $assetVpk

$size = [Math]::Round((Get-Item $vpk).Length / 1MB, 2)
Write-Host ''
Write-Host "FERTIG: $vpk ($size MB)"
Write-Host "Kopie fuer die PC-App: $assetVpk"
