# Start what the website needs for local development: PostgreSQL (127.0.0.1:5433) and the
# FastAPI backend (127.0.0.1:8000). Starts only what is not already running, so it is safe to
# repeat; `npm run dev` in frontend\ runs it first. Stop with scripts\dev\stop-backend.ps1.
#
# The processes are created through WMI so they do not belong to the calling terminal, editor
# or tool: closing that window must not take sign-in and complaints down with it.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Backend = Join-Path $Root "backend"
$Python = Join-Path $Backend ".venv\Scripts\python.exe"
$ApiLog = Join-Path $Root ".local\api.log"
$ApiPid = Join-Path $Root ".local\api.pid"
$HealthUrl = "http://127.0.0.1:8000/api/health"

function Test-Port([int]$Port) {
    $c = New-Object Net.Sockets.TcpClient
    try { return $c.ConnectAsync("127.0.0.1", $Port).Wait(1000) -and $c.Connected } catch { return $false } finally { $c.Dispose() }
}

function Test-Api {
    try { return (Invoke-RestMethod $HealthUrl -TimeoutSec 5).database -eq "ok" } catch { return $false }
}

function Start-Detached([string]$CommandLine, [string]$Directory) {
    $startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $CommandLine; CurrentDirectory = $Directory; ProcessStartupInformation = $startup
    }
    if ($r.ReturnValue -ne 0) { throw "Could not start: $CommandLine (code $($r.ReturnValue))" }
    return $r.ProcessId
}

function Wait-Until([scriptblock]$Check, [int]$Seconds) {
    $end = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $end) {
        if (& $Check) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

# 1. Database
if (Test-Port 5433) {
    Write-Host "PostgreSQL: already running (127.0.0.1:5433)."
} else {
    $script = Join-Path $Root "scripts\db\start-local-postgres.ps1"
    [void](Start-Detached "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`"" $Root)
    if (-not (Wait-Until { Test-Port 5433 } 90)) { throw "PostgreSQL did not start. See $Root\.local\pgdata.log" }
    Write-Host "PostgreSQL: started (127.0.0.1:5433)."
}

# 2. API
if (Test-Api) {
    Write-Host "API: already running (127.0.0.1:8000)."
} elseif (Test-Port 8000) {
    # Never start a second server or stop someone else's; it may still be connecting to the database.
    if (-not (Wait-Until { Test-Api } 20)) { throw "Port 8000 is in use, but the Kolhapur Setu API is not healthy there ($HealthUrl)." }
    Write-Host "API: already running (127.0.0.1:8000)."
} else {
    if (-not (Test-Path $Python)) { throw "Python environment missing: $Python. See backend\README.md, step 2." }
    # /s /c with outer quotes: cmd keeps the quoted paths and handles the log redirection.
    $cmd = "cmd.exe /s /c `"`"$Python`" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 > `"$ApiLog`" 2>&1`""
    $procId = Start-Detached $cmd $Backend
    [IO.File]::WriteAllText($ApiPid, "$procId")
    if (-not (Wait-Until { Test-Api } 60)) { throw "The API did not become ready. See $ApiLog" }
    Write-Host "API: started (127.0.0.1:8000). Log: $ApiLog"
}
