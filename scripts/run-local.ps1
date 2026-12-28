<#
.SYNOPSIS
  Start LandForge CRM locally on Windows (PowerShell 5.1+ / 7+).

.EXAMPLE
  .\scripts\run-local.ps1
  .\scripts\run-local.ps1 -KillPorts -Reload
  .\scripts\run-local.ps1 -DatabaseOnly
  .\scripts\run-local.ps1 -WebOnly
#>
[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$NoSeed,
  [switch]$Reload,
  [switch]$WebOnly,
  [switch]$DatabaseOnly,
  [switch]$KillPorts
)

$ErrorActionPreference = "Stop"

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RootDir

function Require-Command {
  param([string]$Name)
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Missing prerequisite: $Name. See scripts/SETUP.md for installation instructions."
  }
}

function Get-PythonExecutable {
  foreach ($cand in @("python", "python3", "py")) {
    if (Get-Command $cand -ErrorAction SilentlyContinue) {
      return $cand
    }
  }
  throw "Missing prerequisite: Python 3.11+ (python or py)."
}

function Test-PortInUse {
  param([int]$Port)
  $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($conns) {
    $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
    if ($KillPorts) {
      Write-Host "Stopping existing process(es) on port ${Port}: $($pids -join ', ')"
      foreach ($p in $pids) {
        Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
      }
      Start-Sleep -Seconds 1
    } else {
      throw "Port $Port is already in use (PID: $($pids -join ', ')). Re-run with -KillPorts to replace it."
    }
  }
}

function Wait-HttpOk {
  param([string]$Url)
  try {
    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
  } catch {
    return $false
  }
}

if (-not $DatabaseOnly) {
  Require-Command "node"
  Require-Command "pnpm"

  $nodeMajor = [int]((node -e "console.log(process.versions.node.split('.')[0])").Trim())
  if ($nodeMajor -lt 20) {
    throw "Node.js 20 or newer is required (found v$nodeMajor)."
  }

  if (-not $SkipInstall) {
    Write-Host "Installing JavaScript dependencies..."
    pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw "pnpm install failed." }
  }
}

$LogDir = Join-Path $RootDir ".local-logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$procs = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

function Stop-StartedProcesses {
  foreach ($p in $procs) {
    if ($p -and -not $p.HasExited) {
      try {
        # Kill entire process tree on Windows so pnpm/uvicorn children do not linger
        & taskkill /PID $p.Id /T /F 2>$null | Out-Null
      } catch {}
    }
  }
}

try {
  $env:VITE_API_BASE_URL = "http://localhost:8000"

  if ($WebOnly) {
    Test-PortInUse -Port 5173
    Write-Host "Starting web app only (http://localhost:5173)..."
    $webLog = Join-Path $LogDir "web.log"
    $webProc = Start-Process -FilePath "cmd.exe" `
      -ArgumentList "/c", "pnpm --filter @landcrm/web dev --host 0.0.0.0 > `"$webLog`" 2>&1" `
      -WorkingDirectory $RootDir -NoNewWindow -PassThru
    $procs.Add($webProc)

    $ready = $false
    for ($i = 1; $i -le 30; $i++) {
      if (Wait-HttpOk "http://localhost:5173/") { $ready = $true; break }
      if ($webProc.HasExited) {
        Write-Host "Web app exited during startup. Last lines of .local-logs\web.log:" -ForegroundColor Red
        Get-Content $webLog -Tail 20 -ErrorAction SilentlyContinue
        exit 1
      }
      Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw "Web app did not become ready within 60 seconds. Check .local-logs\web.log." }

    Write-Host "Web app is running at http://localhost:5173 (Ctrl+C to stop)." -ForegroundColor Green
    $webProc.WaitForExit()
    exit 0
  }

  Require-Command "docker"
  $pyCmd = Get-PythonExecutable
  if ($pyCmd -eq "py") {
    & py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)"
  } else {
    & $pyCmd -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)"
  }
  if ($LASTEXITCODE -ne 0) { throw "Python 3.11 or newer is required." }

  & docker info *> $null
  if ($LASTEXITCODE -ne 0) {
    throw "Docker is installed but not running. Start Docker Desktop, then retry."
  }

  if (-not $DatabaseOnly) {
    Test-PortInUse -Port 8000
    Test-PortInUse -Port 5173
  }

  Write-Host "Starting PostgreSQL/PostGIS and Redis..."
  $hasPg = (& docker inspect landcrm-postgres 2>$null) -and ($LASTEXITCODE -eq 0)
  $hasRedis = (& docker inspect landcrm-redis 2>$null) -and ($LASTEXITCODE -eq 0)
  if ($DatabaseOnly) {
    if ($hasPg -and $hasRedis) {
      & docker start landcrm-postgres landcrm-redis *> $null
    } else {
      & docker compose up -d postgres redis
      if ($LASTEXITCODE -ne 0) { throw "docker compose up -d postgres redis failed." }
    }
  } elseif ($hasPg -and $hasRedis) {
    Write-Host "Reusing existing landcrm containers..."
    foreach ($ctr in @("landcrm-postgres", "landcrm-redis", "landcrm-keycloak")) {
      & docker inspect $ctr *> $null
      if ($LASTEXITCODE -eq 0) {
        & docker start $ctr *> $null
      }
    }
  } else {
    & docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw "docker compose up -d failed." }
  }

  Write-Host "Waiting for PostgreSQL..."
  $pgReady = $false
  for ($i = 1; $i -le 60; $i++) {
    & docker exec landcrm-postgres pg_isready -U landcrm -d landcrm *> $null
    if ($LASTEXITCODE -eq 0) { $pgReady = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $pgReady) { throw "PostgreSQL did not become ready within 120 seconds. Check: docker compose logs postgres" }

  Write-Host "Waiting for Redis..."
  $redisReady = $false
  for ($i = 1; $i -le 60; $i++) {
    $pong = & docker exec landcrm-redis redis-cli ping 2>$null
    if ($pong -match "PONG") { $redisReady = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $redisReady) { throw "Redis did not become ready within 120 seconds. Check: docker compose logs redis" }

  $VenvDir = Join-Path $RootDir "apps\api\.venv"
  $VenvPython = Join-Path $VenvDir "Scripts\python.exe"
  $VenvUvicorn = Join-Path $VenvDir "Scripts\uvicorn.exe"
  $VenvAlembic = Join-Path $VenvDir "Scripts\alembic.exe"

  $env:PYTHONPATH = "$RootDir\apps\api;$RootDir\apps\worker"
  $needsVenv = -not (Test-Path $VenvPython)
  if (-not $needsVenv) {
    & $VenvPython -c "import alembic, app, landcrm_worker, fpdf" *> $null
    if ($LASTEXITCODE -ne 0) { $needsVenv = $true }
  }
  if ($needsVenv) {
    Write-Host "Creating Python environment..."
    if (-not (Test-Path $VenvPython)) {
      if ($pyCmd -eq "py") { & py -3 -m venv $VenvDir } else { & $pyCmd -m venv $VenvDir }
    }
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -e "apps/api[postgres]" -e "apps/worker"
    if ($LASTEXITCODE -ne 0) { throw "pip install failed." }
  }

  $env:APP_ENV = "development"
  $env:AUTH_MODE = "dev"
  $env:DATABASE_URL = "postgresql+psycopg://landcrm:landcrm_dev_password@localhost:5432/landcrm"
  $env:QUEUE_BACKEND = "redis"
  $env:REDIS_URL = "redis://localhost:6379/0"
  $env:PUBLIC_API_URL = "http://localhost:8000"
  $env:WEB_APP_URL = "http://localhost:5173"
  $env:CORS_ORIGINS = '["http://localhost:5173"]'
  $env:STORAGE_BACKEND = "local"
  $env:STORAGE_LOCAL_ROOT = Join-Path $RootDir ".storage"

  Write-Host "Applying database migrations..."
  & $VenvAlembic -c "migrations\alembic.ini" upgrade head
  if ($LASTEXITCODE -ne 0) { throw "alembic upgrade head failed." }

  if (-not $NoSeed) {
    Write-Host "Seeding system defaults, demo company, and sample records..."
    & $VenvPython "scripts\bootstrap_demo.py"
    if ($LASTEXITCODE -ne 0) { throw "bootstrap_demo.py failed." }
  }

  if ($DatabaseOnly) {
    Write-Host "PostgreSQL/PostGIS and Redis are ready, migrations applied, and demo data seeded." -ForegroundColor Green
    exit 0
  }

  $reloadFlag = if ($Reload) { "--reload" } else { "" }
  $apiLog = Join-Path $LogDir "api.log"
  $workerLog = Join-Path $LogDir "worker.log"
  $webLog = Join-Path $LogDir "web.log"

  Write-Host "Starting API, worker, and web app..."
  $env:PYTHONPATH = "$RootDir\apps\api"
  $apiProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "`"$VenvUvicorn`" app.main:app --host 0.0.0.0 --port 8000 $reloadFlag > `"$apiLog`" 2>&1" `
    -WorkingDirectory $RootDir -NoNewWindow -PassThru
  $procs.Add($apiProc)

  $env:PYTHONPATH = "$RootDir\apps\api;$RootDir\apps\worker"
  $workerProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "`"$VenvPython`" -m landcrm_worker.main > `"$workerLog`" 2>&1" `
    -WorkingDirectory $RootDir -NoNewWindow -PassThru
  $procs.Add($workerProc)

  $webProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "pnpm --filter @landcrm/web dev --host 0.0.0.0 > `"$webLog`" 2>&1" `
    -WorkingDirectory $RootDir -NoNewWindow -PassThru
  $procs.Add($webProc)

  Write-Host "Waiting for API and web app..."
  $allReady = $false
  for ($i = 1; $i -le 30; $i++) {
    if ((Wait-HttpOk "http://localhost:8000/health") -and (Wait-HttpOk "http://localhost:5173/")) {
      $allReady = $true
      break
    }
    if ($apiProc.HasExited) {
      Write-Host "API exited during startup. Last lines of .local-logs\api.log:" -ForegroundColor Red
      Get-Content $apiLog -Tail 20 -ErrorAction SilentlyContinue
      exit 1
    }
    if ($webProc.HasExited) {
      Write-Host "Web app exited during startup. Last lines of .local-logs\web.log:" -ForegroundColor Red
      Get-Content $webLog -Tail 20 -ErrorAction SilentlyContinue
      exit 1
    }
    Start-Sleep -Seconds 2
  }
  if (-not $allReady) {
    throw "The API or web app did not become ready within 60 seconds. Check .local-logs\*.log."
  }

  Write-Host ""
  Write-Host "LandForge CRM is running:" -ForegroundColor Green
  Write-Host "  Web:      http://localhost:5173"
  Write-Host "  API:      http://localhost:8000"
  Write-Host "  API docs: http://localhost:8000/api/v1/docs"
  Write-Host "  Keycloak: http://localhost:8080"
  Write-Host ""
  Write-Host "Development login: developer@example.com"
  Write-Host "Demo tenant:       Demo Land Company (demo-land)"
  Write-Host "Demo role logins:  tenant-admin@example.com, broker@example.com, sales@example.com, accounts@example.com, builder@example.com, partners@example.com"
  Write-Host ""
  Write-Host "Logs: .local-logs\api.log, .local-logs\worker.log, .local-logs\web.log"
  Write-Host "Press Ctrl+C to stop API, worker, and web. Docker services remain running."

  while (-not $apiProc.HasExited -and -not $webProc.HasExited) {
    Start-Sleep -Seconds 1
  }
} finally {
  Stop-StartedProcesses
}
