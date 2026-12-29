# Stop the project-local development PostgreSQL.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Bin = Join-Path $Root ".local\pgsql\bin"
$Data = Join-Path $Root ".local\pgdata"
& (Join-Path $Bin "pg_ctl.exe") -D $Data status *> $null
if ($LASTEXITCODE -ne 0) { Write-Host "PostgreSQL is not running."; return }
& (Join-Path $Bin "pg_ctl.exe") -D $Data -m fast -w stop
