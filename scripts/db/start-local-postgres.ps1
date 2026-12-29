# Start the project-local development PostgreSQL (127.0.0.1:5433). Safe to run when already running.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Bin = Join-Path $Root ".local\pgsql\bin"
$Data = Join-Path $Root ".local\pgdata"
$Log = Join-Path $Root ".local\pgdata.log"
& (Join-Path $Bin "pg_ctl.exe") -D $Data status *> $null
if ($LASTEXITCODE -eq 0) { Write-Host "PostgreSQL is already running."; return }
# Start-Process: the server must not inherit this console's output handles (callers piping
# this script's output would otherwise wait until the server stops).
$p = Start-Process -FilePath (Join-Path $Bin "pg_ctl.exe") -ArgumentList @("-D", "`"$Data`"", "-l", "`"$Log`"", "-w", "-t", "60", "start") -WindowStyle Hidden -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "PostgreSQL failed to start; see $Log" }
Write-Host "PostgreSQL started on 127.0.0.1:5433."
