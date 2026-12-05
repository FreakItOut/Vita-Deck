#requires -Version 5.1
<#
  Erzeugt alle Marken-Assets aus assets\logo-source.jpg:
    - Vita LiveArea (icon0, pic0, bg, startup)
    - Windows-App-Icon und ICO
    - In-App-Logo der Vita, Renderer-Logo
    - Stream-Deck-Plugin-Icons
    - NSIS-Installer-Header und -Sidebar

  Danach werden die Vita-PNGs auf 8-Bit-Palette gebracht und der
  Icon-Atlas erzeugt.
#>

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
    throw 'Python 3 wird fuer die Asset-Erzeugung benoetigt. Bitte Python + Pillow installieren.'
}

& python (Join-Path $root 'tools\make_brand_assets.py')
if ($LASTEXITCODE -ne 0) {
    throw 'Marken-Assets konnten nicht erzeugt werden (Pillow installiert?).'
}

& python (Join-Path $root 'tools\vita_png.py')
if ($LASTEXITCODE -ne 0) {
    throw 'Vita-PNG-Konvertierung fehlgeschlagen (Pillow installiert?).'
}

& python (Join-Path $root 'tools\make-atlas.py')
if ($LASTEXITCODE -ne 0) {
    throw 'PNG-Atlas konnte nicht erzeugt werden.'
}
