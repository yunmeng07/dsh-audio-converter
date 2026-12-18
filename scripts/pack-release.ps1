param(
    [string]$Version = 'dev'
)

# Build a release archive that can be extracted and installed through
# DSH: Plugins > Add plugin > local directory. Only runtime files are staged.

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$dist = Join-Path $root 'dist'
$stage = Join-Path $dist 'dsh-audio-converter'

if (Test-Path -LiteralPath $dist) {
    Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$items = @(
    'index.js',
    'client.js',
    'lib',
    'bin',
    'scripts',
    'locale',
    'icon.svg',
    'cordis.patch.yml',
    'package.json',
    'README.md',
    'README.zh-CN.md',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'LICENSE',
    'THIRD_PARTY_NOTICES.md'
)

foreach ($item in $items) {
    $source = Join-Path $root $item
    if (-not (Test-Path -LiteralPath $source)) {
        throw "Missing release file: $item"
    }
    Copy-Item -LiteralPath $source -Destination (Join-Path $stage $item) -Recurse -Force
}

$ffmpeg = Join-Path $stage 'bin\ffmpeg.exe'
if (-not (Test-Path -LiteralPath $ffmpeg)) {
    throw 'FFmpeg is missing from bin. Run scripts/fetch-ffmpeg.ps1 first.'
}

$zip = Join-Path $dist "dsh-audio-converter-$Version.zip"
Compress-Archive -Path $stage -DestinationPath $zip -CompressionLevel Optimal -Force
$sizeMb = [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1)
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
Write-Host "Created $zip ($sizeMb MB)."
Write-Host "SHA256: $hash"
