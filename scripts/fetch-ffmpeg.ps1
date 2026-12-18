param(
    [string]$Version = '5.3.0',
    [switch]$Force
)

# Fetch the Windows x64 FFmpeg binary used by the plugin.
# The binary is intentionally not committed to the repository; release
# packages and local checkouts fetch it with this script or use a system FFmpeg.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$bin = Join-Path $root 'bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
$target = Join-Path $bin 'ffmpeg.exe'
$licenseTarget = Join-Path $bin 'FFmpeg-LICENSE.txt'

if ((Test-Path -LiteralPath $target) -and -not $Force) {
    Write-Host "FFmpeg already exists at $target (use -Force to replace it)."
    exit 0
}

$npmCommand = if ($env:OS -eq 'Windows_NT') { 'npm.cmd' } else { 'npm' }
if (-not (Get-Command $npmCommand -ErrorAction SilentlyContinue)) {
    throw "npm is required to fetch ffmpeg-static@$Version."
}

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("dsh-audio-converter-ffmpeg-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $temp | Out-Null

try {
    Push-Location $temp
    & $npmCommand init -y | Out-Null
    & $npmCommand install --no-audit --no-fund --no-save "ffmpeg-static@$Version"
    if ($LASTEXITCODE -ne 0) {
        throw "npm install ffmpeg-static@$Version failed (exit $LASTEXITCODE)."
    }

    $source = Join-Path $temp 'node_modules\ffmpeg-static\ffmpeg.exe'
    if (-not (Test-Path -LiteralPath $source)) {
        throw "ffmpeg-static@$Version did not install ffmpeg.exe. This script expects a Windows host."
    }
    Copy-Item -LiteralPath $source -Destination $target -Force

    $licenseSource = Join-Path $temp 'node_modules\ffmpeg-static\ffmpeg.exe.LICENSE'
    if (Test-Path -LiteralPath $licenseSource) {
        Copy-Item -LiteralPath $licenseSource -Destination $licenseTarget -Force
    }

    $sizeMb = [math]::Round((Get-Item -LiteralPath $target).Length / 1MB, 1)
    $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
    Write-Host "FFmpeg copied to $target ($sizeMb MB)."
    Write-Host "SHA256: $hash"
} finally {
    if ((Get-Location).Path -eq $temp) { Pop-Location }
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
