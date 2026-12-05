# Makes the app icons from the designer's artwork (Interface\Icon 3.png).
# Run from the "Design Inbox app" folder in Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File phrase-inbox\tools\make-icons.ps1
param(
  [string]$Source = 'Interface\Icon 3.png',
  [string]$OutDir = 'phrase-inbox\icons'
)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path $Source))
# Trim the thin light line along the artwork's edges.
$trim = 4
$crop = $src.Clone((New-Object System.Drawing.Rectangle $trim, $trim, ($src.Width - 2 * $trim), ($src.Height - 2 * $trim)), $src.PixelFormat)
$OutDir = (Resolve-Path $OutDir).Path

function RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Save([int]$size, [bool]$rounded, [string]$name) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  if ($rounded) { $g.SetClip((RoundRect 0 0 $size $size ($size * 0.22))) }
  $g.DrawImage($crop, 0, 0, $size, $size)
  $bmp.Save((Join-Path $OutDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

# The artwork is a full square with the tray well inside the maskable safe zone,
# so the same picture serves as both the normal (rounded) and maskable icon.
Save 512 $true  'icon-512.png'
Save 192 $true  'icon-192.png'
Save 32  $true  'favicon-32.png'
Save 512 $false 'icon-maskable-512.png'
Save 192 $false 'icon-maskable-192.png'
Save 180 $false 'apple-touch-icon.png'
$crop.Dispose(); $src.Dispose()
Get-ChildItem $OutDir | Select-Object Name, Length
