param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$pluginDir = Join-Path $Root 'streamdeck-plugin\com.freakitout.vitadeck.sdPlugin'
$icon = Join-Path $Root 'assets\icon.png'
$outDir = Join-Path $Root 'dist\streamdeck'
$assetDir = Join-Path $Root 'assets\streamdeck'
$outFile = Join-Path $outDir 'VitaDeck.streamDeckPlugin'
$assetFile = Join-Path $assetDir 'VitaDeck.streamDeckPlugin'

if (-not (Test-Path $pluginDir)) { throw "Plugin-Ordner fehlt: $pluginDir" }
if (-not (Test-Path $icon)) { throw "Icon fehlt: $icon" }

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
New-Item -ItemType Directory -Force -Path $assetDir | Out-Null
Copy-Item $icon (Join-Path $pluginDir 'icon.png') -Force
Copy-Item $icon (Join-Path $pluginDir 'icon@2x.png') -Force

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  & $node.Source --check (Join-Path $pluginDir 'plugin.js')
  if ($LASTEXITCODE -ne 0) { throw 'plugin.js hat Syntaxfehler.' }
}

if (Test-Path $outFile) { Remove-Item -Force $outFile }
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$zip = [System.IO.Compression.ZipFile]::Open($outFile, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  $baseName = Split-Path -Leaf $pluginDir
  Get-ChildItem $pluginDir -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($pluginDir.Length).TrimStart('\', '/') -replace '\\', '/'
    $entryName = "$baseName/$relative"
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
Copy-Item $outFile $assetFile -Force

$size = (Get-Item $outFile).Length
$hash = (Get-FileHash $outFile -Algorithm SHA256).Hash
Write-Output "Stream-Deck-Plugin: $outFile"
Write-Output "Groesse: $size Bytes"
Write-Output "SHA-256: $hash"
