# Sync apps to Sprites via tar (Windows-safe; absolute sprite file paths break on Win).
# Usage: .\scripts\sync-sprites.ps1 [-Target demo|agent|both]
param(
  [ValidateSet("demo", "agent", "both")]
  [string]$Target = "both"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$env:Path = "C:\Users\CORE i5\AppData\Local\Programs\Sprite;$env:Path"
$Tmp = Join-Path $Root "tmp"
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null

function Sync-App([string]$LocalRel, [string]$SpriteName, [string]$RemoteDir, [string]$ArchiveName) {
  $local = Join-Path $Root $LocalRel
  $tgz = Join-Path $Tmp $ArchiveName
  if (Test-Path $tgz) { Remove-Item $tgz -Force }
  tar -C $local -czf $tgz --exclude=node_modules --exclude=dist --exclude=data .
  sprite file push -s $SpriteName -p $tgz $ArchiveName
  sprite -s $SpriteName exec --no-stdin -- bash -lc "mkdir -p $RemoteDir && find $RemoteDir -mindepth 1 -maxdepth 1 ! -name data ! -name node_modules -exec rm -rf {} + && tar -xzf /home/sprite/$ArchiveName -C $RemoteDir && cd $RemoteDir && npm install && npm install-scripts approve esbuild >/dev/null 2>&1; npm rebuild esbuild >/dev/null 2>&1; echo SYNC_OK_$SpriteName"
}

if ($Target -eq "demo" -or $Target -eq "both") {
  Sync-App "apps/demo-app" "demo-app" "/home/sprite/ripple" "demo-app.tgz"
}
if ($Target -eq "agent" -or $Target -eq "both") {
  Sync-App "apps/cofounder" "cofounder" "/home/sprite/cofounder" "cofounder.tgz"
}
