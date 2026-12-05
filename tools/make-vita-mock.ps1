#requires -Version 5.1
# Erzeugt Layout-Vorschauen der Vita-Ansichten (Einstellungen/Keypad).
# Reine Designhilfe; die echte Darstellung kommt aus vita/src/ui.c.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'screenshots'
New-Item -ItemType Directory -Force -Path $out | Out-Null

$W = 960; $H = 544
$gold = [System.Drawing.Color]::FromArgb(255, 70, 85)
$violet = [System.Drawing.Color]::FromArgb(109, 9, 19)
$bgTop = [System.Drawing.Color]::FromArgb(26, 17, 22)
$bgBottom = [System.Drawing.Color]::FromArgb(5, 6, 8)
$panel = [System.Drawing.Color]::FromArgb(16, 19, 26)
$text = [System.Drawing.Color]::FromArgb(233, 238, 249)
$muted = [System.Drawing.Color]::FromArgb(141, 154, 178)
$muted2 = [System.Drawing.Color]::FromArgb(107, 119, 140)
$fontFamilies = @([System.Drawing.FontFamily]::Families | ForEach-Object { $_.Name })
function Font([string]$name, [float]$size, $style) {
    $pick = if ($fontFamilies -contains $name) { $name } else { 'Segoe UI' }
    return New-Object System.Drawing.Font($pick, $size, $style, [System.Drawing.GraphicsUnit]::Pixel)
}
function RoundPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}
function FillRound($g, $x, $y, $w, $h, $r, $color) {
    $path = RoundPath $x $y $w $h $r
    $brush = New-Object System.Drawing.SolidBrush $color
    $g.FillPath($brush, $path); $brush.Dispose(); $path.Dispose()
}
function DrawScreen($g, $title, $page) {
    $rect = New-Object System.Drawing.RectangleF 0, 0, $W, $H
    $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $bgTop, $bgBottom, 135.0)
    $g.FillRectangle($br, $rect); $br.Dispose()
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(24, 255, 70, 85))), -80, -100, 500, 500)
    $gridPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(12, 255, 255, 255)), 1
    for ($x = 0; $x -le 960; $x += 64) { $g.DrawLine($gridPen, $x, 54, $x, 544) }
    for ($y = 58; $y -le 544; $y += 64) { $g.DrawLine($gridPen, 0, $y, 960, $y) }
    $gridPen.Dispose()
    $fontTitle = Font 'Bahnschrift' 20 Bold
    $fontPage = Font 'Segoe UI' 15 Regular
    $fontSmall = Font 'Segoe UI' 10 Regular
    $g.DrawString($title, $fontTitle, (New-Object System.Drawing.SolidBrush($gold)), 20, 12)
    $g.DrawString($page, $fontPage, (New-Object System.Drawing.SolidBrush($muted)), 142, 15)
    $g.DrawString('PC', $fontSmall, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(103,224,163))), 820, 19)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(103,224,163))), 804, 22, 9, 9)
    $fontTitle.Dispose(); $fontPage.Dispose(); $fontSmall.Dispose()
}
function DrawPanel($g, $x, $y, $w, $h) {
    FillRound $g $x $y $w $h 20 (New-Object System.Drawing.Color) 2>$null
}
function Save-Preview($name, $draw) {
    $bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    & $draw $g
    $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

$fontField = Font 'Segoe UI' 13 Regular
$fontValue = Font 'Segoe UI' 16 Regular
$fontButton = Font 'Segoe UI' 14 Bold
$fontHint = Font 'Segoe UI' 10 Regular

Save-Preview 'vita-settings.png' {
    param($g)
    DrawScreen $g 'VITA DECK' 'Einstellungen'
    $px = 90; $py = 66; $pw = 780; $ph = 430
    $path = RoundPath $px $py $pw $ph 20
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(248, 16, 19, 26))
    $g.FillPath($brush, $path); $brush.Dispose()
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(110, 255, 70, 85)), 1
    $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()
    $g.DrawString('Einstellungen', (Font 'Bahnschrift' 24 Bold), (New-Object System.Drawing.SolidBrush($gold)), 120, 84)
    $g.DrawString('Server-IP, Port und PIN der Vita-Deck-Brücke.', $fontField, (New-Object System.Drawing.SolidBrush($muted)), 120, 116)
    $labels = @('Server-IP', 'Port', 'PIN')
    $values = @('192.168.1.10', '7374', '••••••')
    for ($i = 0; $i -lt 3; $i++) {
        $fy = 150 + $i * 64
        FillRound $g 120 $fy 720 50 11 ([System.Drawing.Color]::FromArgb(230, 7, 8, 11))
        $border = New-Object System.Drawing.Pen ($(if ($i -eq 0) { [System.Drawing.Color]::FromArgb(200, 255, 70, 85) } else { [System.Drawing.Color]::FromArgb(50, 141, 154, 178) })), $(if ($i -eq 0) { 2 } else { 1 })
        $p2 = RoundPath 120 $fy 720 50 11
        $g.DrawPath($border, $p2); $p2.Dispose(); $border.Dispose()
        $g.DrawString($labels[$i], $fontField, (New-Object System.Drawing.SolidBrush($muted)), 138, $fy + 15)
        $g.DrawString($values[$i], $fontValue, (New-Object System.Drawing.SolidBrush($text)), 330, $fy + 13)
        $g.DrawString('ÄNDERN', $fontHint, (New-Object System.Drawing.SolidBrush($gold)), 755, $fy + 18)
    }
    FillRound $g 120 344 220 44 11 ([System.Drawing.Color]::FromArgb(235, 7, 8, 11))
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70, 141, 154, 178)), 1
    $p2 = RoundPath 120 344 220 44 11; $g.DrawPath($pen, $p2); $p2.Dispose(); $pen.Dispose()
    $g.DrawString('SERVER SUCHEN', $fontButton, (New-Object System.Drawing.SolidBrush($text)), 160, 356)
    FillRound $g 352 344 300 44 11 $gold
    $g.DrawString('SPEICHERN & VERBINDEN', $fontButton, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255,255,255))), 390, 356)
    FillRound $g 664 344 176 44 11 ([System.Drawing.Color]::FromArgb(235, 7, 8, 11))
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70, 141, 154, 178)), 1
    $p2 = RoundPath 664 344 176 44 11; $g.DrawPath($pen, $p2); $p2.Dispose(); $pen.Dispose()
    $g.DrawString('ZURÜCK', $fontButton, (New-Object System.Drawing.SolidBrush($text)), 714, 356)
    $g.DrawString('GEFUNDENE SERVER', $fontHint, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(180, 141, 154, 178))), 120, 394)
    $servers = @(@('DESKTOP-EXAMPLE', '192.168.1.10:7374'), @('NOTEBOOK-EXAMPLE', '192.168.1.11:7374'))
    for ($i = 0; $i -lt 2; $i++) {
        $ry = 414 + $i * 27
        FillRound $g 120 $ry 720 24 7 ([System.Drawing.Color]::FromArgb(210, 7, 8, 11))
        $g.DrawString($servers[$i][0], $fontField, (New-Object System.Drawing.SolidBrush($text)), 132, $ry + 4)
        $g.DrawString($servers[$i][1], $fontHint, (New-Object System.Drawing.SolidBrush($gold)), 720, $ry + 6)
    }
    $g.DrawString('WLAN: 192.168.1.50  ·  PC verbunden', $fontHint, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(170, 141, 154, 178))), 20, 518)
    $g.DrawString('O = ZURÜCK   ·   START = SPEICHERN', $fontHint, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(120, 141, 154, 178))), 700, 518)
}

Save-Preview 'vita-keypad.png' {
    param($g)
    DrawScreen $g 'VITA DECK' 'Einstellungen'
    # dunkler Schleier
    $g.FillRectangle((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(170, 0, 0, 0))), 0, 0, 960, 544)
    $px = 300; $py = 62; $pw = 360; $ph = 452
    $path = RoundPath $px $py $pw $ph 18
    $g.FillPath((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(252, 16, 19, 26))), $path)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(110, 255, 70, 85)), 1
    $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()
    $g.DrawString('Server-IP eingeben', (Font 'Bahnschrift' 18 Bold), (New-Object System.Drawing.SolidBrush($gold)), 375, 86)
    FillRound $g 320 116 320 46 9 ([System.Drawing.Color]::FromArgb(235, 7, 8, 11))
    $g.DrawString('192.168.1.10', (Font 'Segoe UI' 21 Regular), (New-Object System.Drawing.SolidBrush($text)), 390, 124)
    $keys = @('1','2','3','4','5','6','7','8','9','.','0','DEL')
    for ($i = 0; $i -lt 12; $i++) {
        $col = $i % 3; $row = [Math]::Floor($i / 3)
        $kx = 320 + $col * 108; $ky = 174 + $row * 62
        FillRound $g $kx $ky 100 54 9 ([System.Drawing.Color]::FromArgb(235, 7, 8, 11))
        $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(60, 141, 154, 178)), 1
        $p2 = RoundPath $kx $ky 100 54 9; $g.DrawPath($pen, $p2); $p2.Dispose(); $pen.Dispose()
        $textSize = $g.MeasureString($keys[$i], (Font 'Segoe UI' 20 Regular))
        $g.DrawString($keys[$i], (Font 'Segoe UI' 20 Regular), (New-Object System.Drawing.SolidBrush($text)), $kx + (100 - $textSize.Width) / 2, $ky + 12)
    }
    FillRound $g 320 424 320 46 9 $gold
    $g.DrawString('ÜBERNEHMEN', $fontButton, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255,255,255))), 424, 436)
    $g.DrawString('Touch zum Eingeben  ·  O = Abbrechen', $fontHint, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(150, 141, 154, 178))), 373, 492)
}

$fontField.Dispose(); $fontValue.Dispose(); $fontButton.Dispose(); $fontHint.Dispose()
Write-Host 'Vita-Vorschauen erstellt.'
