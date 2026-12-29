<#
  Kolhapur Setu - portable, project-local PostgreSQL for DEVELOPMENT.

  - Uses the official EDB PostgreSQL 17 Windows binaries ZIP in .local\downloads (no installer, no admin, no service).
  - Data lives in .local\pgdata. Listens on 127.0.0.1:5433 ONLY (never on the network).
  - Generates random passwords; nothing is hard-coded:
      superuser "postgres"  -> .local\postgres-superuser.txt   (local file, git-ignored)
      app role  "ks_app"    -> backend\.env  (DATABASE_URL / TEST_DATABASE_URL, git-ignored)
  - Safe to run again: existing binaries, data, roles, databases and backend\.env are kept.

  Usage (from the project root):  powershell -ExecutionPolicy Bypass -File scripts\db\setup-local-postgres.ps1
#>
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Local = Join-Path $Root ".local"
$Zip = Join-Path $Local "downloads\postgresql-17.12-1-windows-x64-binaries.zip"
$PgHome = Join-Path $Local "pgsql"
$Bin = Join-Path $PgHome "bin"
$Data = Join-Path $Local "pgdata"
$Port = 5433
$SuperPwFile = Join-Path $Local "postgres-superuser.txt"
$EnvFile = Join-Path $Root "backend\.env"

function New-Secret([int]$bytes = 24) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return -join ($b | ForEach-Object { $_.ToString("x2") })
}

# 1. Binaries
if (-not (Test-Path (Join-Path $Bin "postgres.exe"))) {
  if (-not (Test-Path $Zip)) {
    throw "Missing $Zip. Download https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip into .local\downloads first."
  }
  Write-Host "Extracting PostgreSQL binaries to $PgHome ..."
  # The ZIP contains a top-level 'pgsql' folder. Only the server and CLI tools are needed:
  # skip the bundled pgAdmin GUI, StackBuilder, debug symbols and HTML docs.
  tar.exe -xf $Zip -C $Local --exclude "pgsql/pgAdmin 4" --exclude "pgsql/StackBuilder" --exclude "pgsql/symbols" --exclude "pgsql/doc"
  if ($LASTEXITCODE -ne 0) { throw "Extraction failed." }
}
& (Join-Path $Bin "postgres.exe") --version

# 2. Cluster
if (-not (Test-Path (Join-Path $Data "PG_VERSION"))) {
  Write-Host "Initialising data directory $Data ..."
  $superPw = New-Secret
  $tmp = New-TemporaryFile
  try {
    [IO.File]::WriteAllText($tmp.FullName, $superPw)
    & (Join-Path $Bin "initdb.exe") -D $Data -U postgres -E UTF8 --no-locale --auth=scram-sha-256 --pwfile=$($tmp.FullName)
    if ($LASTEXITCODE -ne 0) { throw "initdb failed." }
  } finally { Remove-Item $tmp.FullName -Force }
  [IO.File]::WriteAllText($SuperPwFile, $superPw)
  # Local only: loopback address and a non-default port. Later settings in the file win.
  Add-Content -Path (Join-Path $Data "postgresql.conf") -Encoding ascii -Value @"

# --- Kolhapur Setu (development) ---
listen_addresses = '127.0.0.1'
port = $Port
"@
}

# 3. Start
& (Join-Path $PSScriptRoot "start-local-postgres.ps1")

# 4. Application role + databases
$env:PGPASSWORD = (Get-Content $SuperPwFile -Raw).Trim()
$psql = Join-Path $Bin "psql.exe"
function Invoke-Sql([string]$sql, [string]$db = "postgres") {
  $out = & $psql -h 127.0.0.1 -p $Port -U postgres -d $db -v ON_ERROR_STOP=1 -tAc $sql
  if ($LASTEXITCODE -ne 0) { throw "SQL failed: $sql" }
  return $out
}

$appPw = $null
if (Test-Path $EnvFile) {
  $m = Select-String -Path $EnvFile -Pattern "^KS_DATABASE_URL=postgresql\+psycopg://ks_app:([^@]+)@" | Select-Object -First 1
  if ($m) { $appPw = $m.Matches[0].Groups[1].Value }
}
$roleExists = (Invoke-Sql "SELECT 1 FROM pg_roles WHERE rolname = 'ks_app'") -eq "1"
if (-not $roleExists) {
  if (-not $appPw) { $appPw = New-Secret }
  Invoke-Sql "CREATE ROLE ks_app LOGIN PASSWORD '$appPw'" | Out-Null
  Write-Host "Created role ks_app."
} elseif (-not $appPw) {
  # Role exists but no .env to read its password from: rotate it so .env can be written.
  $appPw = New-Secret
  Invoke-Sql "ALTER ROLE ks_app PASSWORD '$appPw'" | Out-Null
  Write-Host "Reset ks_app password (no backend\.env found)."
}
foreach ($db in @("kolhapur_setu", "kolhapur_setu_test")) {
  if ((Invoke-Sql "SELECT 1 FROM pg_database WHERE datname = '$db'") -ne "1") {
    Invoke-Sql "CREATE DATABASE $db OWNER ks_app ENCODING 'UTF8' TEMPLATE template0" | Out-Null
    Write-Host "Created database $db."
  }
}
Remove-Item Env:\PGPASSWORD

# 5. backend\.env (never overwritten)
if (-not (Test-Path $EnvFile)) {
  $example = Get-Content (Join-Path $Root "backend\.env.example") -Raw
  $example = $example.Replace("CHANGE_ME_APP_PASSWORD", $appPw)
  [IO.File]::WriteAllText($EnvFile, $example)
  Write-Host "Wrote backend\.env (git-ignored)."
}
Write-Host "Local PostgreSQL ready on 127.0.0.1:$Port (databases: kolhapur_setu, kolhapur_setu_test)."
