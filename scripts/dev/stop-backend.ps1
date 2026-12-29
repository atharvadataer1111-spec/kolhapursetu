# Stop the API started by start-backend.ps1, then PostgreSQL (clean shutdown; no data is removed).
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$ApiPid = Join-Path $Root ".local\api.pid"

if (Test-Path $ApiPid) {
    $id = [int]([IO.File]::ReadAllText($ApiPid))
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
    # Process ids are reused: stop it only if it really is our API.
    if ($p -and $p.CommandLine -like "*uvicorn app.main:app*") {
        & taskkill.exe /PID $id /T /F | Out-Null
        Write-Host "API stopped."
    }
    Remove-Item $ApiPid
} else {
    Write-Host "No API started by start-backend.ps1."
}
& (Join-Path $Root "scripts\db\stop-local-postgres.ps1")
