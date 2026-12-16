# Builds the downloadable single-file Windows build.
#
#   .\tools\publish.ps1            # single-file dist\AIUsageDashboard.exe
#   .\tools\publish.ps1 -Folder    # unpacked folder build (dist\win-unpacked) for debugging
#
# Single-file output: dist\AIUsageDashboard.exe
#
# The exe is a portable Electron build: it unpacks itself to %TEMP%\ai-usage-dashboard
# and runs the app, so nothing has to sit next to it. API keys are read from
# %APPDATA%\codex-usage-desktop-dashboard\.env (or a .env beside the exe).

[CmdletBinding()]
param(
    [switch]$Folder
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Write-Host 'installing dependencies ...'
    npm install
}

if ($Folder) {
    npm run pack
    Write-Host 'folder build: dist\win-unpacked'
    return
}

npm run dist

$exe = Join-Path $root 'dist\AIUsageDashboard.exe'
if (-not (Test-Path $exe)) { throw 'no dist\AIUsageDashboard.exe produced' }
Write-Host ("exe      {0}  ({1:N1} MB)" -f $exe, ((Get-Item $exe).Length / 1MB))
