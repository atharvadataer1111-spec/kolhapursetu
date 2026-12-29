# Builds the Android launcher icon sources from the original KMC emblem.
# The emblem is only scaled (one factor for both axes) and centred - never stretched,
# cropped, recoloured or redrawn. The source file is read, never written.
#
# Usage (from mobile/):  powershell -File scripts\make-kmc-icons.ps1 [-Source <path to logo.png>]
param(
  [string]$Source = "$PSScriptRoot\..\..\..\KolhapurSetu_Backup\src\assets\logo.png"
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$assets = Resolve-Path "$PSScriptRoot\..\assets"
$emblem = [System.Drawing.Image]::FromFile((Resolve-Path $Source))

function New-Icon([string]$file, [int]$canvas, [double]$fraction, [bool]$whiteBackground) {
  $bmp = New-Object System.Drawing.Bitmap $canvas, $canvas, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear($(if ($whiteBackground) { [System.Drawing.Color]::White } else { [System.Drawing.Color]::Transparent }))
  # Uniform scale: the longer side of the emblem fills `fraction` of the canvas.
  $scale = ($canvas * $fraction) / [Math]::Max($emblem.Width, $emblem.Height)
  $w = $emblem.Width * $scale; $h = $emblem.Height * $scale
  $attrs = New-Object System.Drawing.Imaging.ImageAttributes
  $attrs.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY) # no grey fringe at the edges
  $dest = New-Object System.Drawing.Rectangle ([int][Math]::Round(($canvas - $w) / 2)), ([int][Math]::Round(($canvas - $h) / 2)), ([int][Math]::Round($w)), ([int][Math]::Round($h))
  $g.DrawImage($emblem, $dest, 0, 0, $emblem.Width, $emblem.Height, [System.Drawing.GraphicsUnit]::Pixel, $attrs)
  $g.Dispose()
  $out = Join-Path $assets $file
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  "{0}: {1}x{1}, emblem {2}x{3} px ({4:P0} of canvas), scale {5:N3}" -f $file, $canvas, $dest.Width, $dest.Height, $fraction, $scale
}

# Legacy / round launcher icon: emblem disc on white, small margin.
New-Icon "kmc-icon.png" 1024 0.92 $true
# Adaptive icon foreground: whole disc inside the 66/108 safe zone (61%), so no launcher mask crops it.
New-Icon "kmc-adaptive-foreground.png" 1024 (66 / 108) $false
$emblem.Dispose()
