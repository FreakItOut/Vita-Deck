#requires -Version 5.1
# Baut und startet den Host-Parser-Test (benoetigt MSVC Build Tools, optional).

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    node tools\make-fixtures.js
    if ($LASTEXITCODE -ne 0) { throw 'Fixtures konnten nicht erzeugt werden.' }

    $vcvarsCandidates = @(
        @(
            'C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat',
            'C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat',
            'C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat',
            'C:\Program Files (x86)\Microsoft Visual Studio\2019\Community\VC\Auxiliary\Build\vcvars64.bat'
        ) | Where-Object { Test-Path $_ }
    )

    if (-not $vcvarsCandidates -or $vcvarsCandidates.Count -eq 0) {
        Write-Host 'MSVC Build Tools nicht gefunden - Host-Parser-Test wird uebersprungen.'
        exit 0
    }

    $vcvars = @($vcvarsCandidates)[0]
    $bat = Join-Path $root 'build\compile-host-test.bat'
    $lines = @(
        '@echo off',
        "call `"$vcvars`" >nul 2>&1",
        'cl /nologo /utf-8 /D_CRT_SECURE_NO_WARNINGS /DVD_HOST_TEST /I vita\src vita\src\json.c vita\src\parse.c vita\src\util.c tools\host-json-test.c /Fe:build\host-json-test.exe /Fo:build\',
        'if errorlevel 1 exit /b 1',
        'if not exist build\sha mkdir build\sha',
        'cl /nologo /utf-8 /D_CRT_SECURE_NO_WARNINGS /I vita\src vita\src\sha256.c tools\host-sha-test.c /Fe:build\host-sha-test.exe /Fo:build\sha\',
        'exit /b %ERRORLEVEL%'
    )
    Set-Content -Path $bat -Value $lines -Encoding ASCII
    & cmd.exe /c $bat *> build\compile-host-test.log
    Get-Content build\compile-host-test.log -Tail 5
    if ($LASTEXITCODE -ne 0) { throw 'Host-Parser-Test konnte nicht kompiliert werden.' }

    & .\build\host-json-test.exe build\fixtures\config.json build\fixtures\status.json
    if ($LASTEXITCODE -ne 0) { throw 'Host-Parser-Test fehlgeschlagen.' }
    & .\build\host-sha-test.exe
    if ($LASTEXITCODE -ne 0) { throw 'SHA256/HMAC-Test fehlgeschlagen.' }
}
finally {
    Pop-Location
}
