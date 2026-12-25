$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir '..\..')).Path
$BackendDir = Join-Path $RepoRoot 'backend'
$BackendDistDir = Join-Path $BackendDir 'dist'
$BackendBuildDir = Join-Path $BackendDir 'build'

Set-Location $RepoRoot

$PyInstallerVersion = '6.12.0'
$SpecPath = Join-Path $BackendDir 'EduManagerBackend.spec'

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw 'Python was not found. Install Python 3.11+ and retry.'
}

if (-not (Test-Path $SpecPath)) {
    throw "PyInstaller spec file not found: $SpecPath"
}

Write-Host "Ensuring PyInstaller $PyInstallerVersion is installed..." -ForegroundColor Yellow
$CurrentPyInstaller = python -c "import importlib.metadata as m; print(m.version('pyinstaller'))" 2>$null
if ($LASTEXITCODE -ne 0 -or $CurrentPyInstaller.Trim() -ne $PyInstallerVersion) {
    python -m pip install "pyinstaller==$PyInstallerVersion"
    if ($LASTEXITCODE -ne 0) { throw "Could not install PyInstaller $PyInstallerVersion." }
}

Write-Host 'Building the Windows backend from tracked spec...' -ForegroundColor Cyan
python -m PyInstaller `
    --noconfirm `
    --clean `
    --distpath $BackendDistDir `
    --workpath $BackendBuildDir `
    $SpecPath

if ($LASTEXITCODE -ne 0) {
    throw 'Windows backend build failed.'
}

$BackendExe = Join-Path $BackendDistDir 'EduManagerBackend\EduManagerBackend.exe'
if (-not (Test-Path $BackendExe)) {
    throw "Built backend executable not found: $BackendExe"
}

Write-Host 'Running isolated smoke test for EduManagerBackend.exe...' -ForegroundColor Cyan
$SmokeDir = Join-Path $env:TEMP ("edumanager-backend-smoke-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $SmokeDir -Force | Out-Null
$SmokeBackupsDir = Join-Path $SmokeDir 'backups'
New-Item -ItemType Directory -Path $SmokeBackupsDir -Force | Out-Null

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$SmokePort = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
$listener.Stop()

$SmokeInstanceId = "smoke-" + [guid]::NewGuid().ToString('N')
$SmokeDbPath = (Join-Path $SmokeDir 'smoke.db') -replace '\\', '/'
$SmokeOrigin = "http://127.0.0.1:$SmokePort"
$StdoutLog = Join-Path $SmokeDir 'stdout.log'
$StderrLog = Join-Path $SmokeDir 'stderr.log'

$SmokeEnv = @{
    DATABASE_URL = "sqlite:///$SmokeDbPath"
    EDUMANAGER_ALLOW_PROD_DB = '1'
    SECRET_KEY = ('s' * 96)
    ENCRYPTION_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
    BOOTSTRAP_TOKEN = ('b' * 64)
    ENVIRONMENT = 'production'
    AUTH_COOKIE_SECURE = 'false'
    EDUMANAGER_BACKEND_HOST = '127.0.0.1'
    EDUMANAGER_BACKEND_PORT = [string]$SmokePort
    EDUMANAGER_INSTANCE_ID = $SmokeInstanceId
    EDUMANAGER_AUTO_BACKUP_DIR = $SmokeBackupsDir
    CORS_ORIGINS = $SmokeOrigin
    FRONTEND_URL = $SmokeOrigin
    LOG_FORMAT = 'text'
}

$SavedEnv = @{}
$SmokeProc = $null
try {
    foreach ($key in $SmokeEnv.Keys) {
        $SavedEnv[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $SmokeEnv[$key], 'Process')
    }

    $SmokeProc = Start-Process -FilePath $BackendExe `
        -WorkingDirectory (Split-Path -Parent $BackendExe) `
        -RedirectStandardOutput $StdoutLog `
        -RedirectStandardError $StderrLog `
        -PassThru `
        -WindowStyle Hidden

    $Ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ($SmokeProc.HasExited) {
            $OutText = if (Test-Path $StdoutLog) { Get-Content $StdoutLog -Raw -ErrorAction SilentlyContinue } else { '' }
            $ErrText = if (Test-Path $StderrLog) { Get-Content $StderrLog -Raw -ErrorAction SilentlyContinue } else { '' }
            throw "EduManagerBackend.exe exited early during smoke test (code=$($SmokeProc.ExitCode)).`nSTDOUT:`n$OutText`nSTDERR:`n$ErrText"
        }
        try {
            $resp = Invoke-WebRequest -Uri "$SmokeOrigin/health/ready" -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $payload = $resp.Content | ConvertFrom-Json
                if ($payload.instance_id -ne $SmokeInstanceId) {
                    throw "Health endpoint returned mismatched instance_id '$($payload.instance_id)' (expected '$SmokeInstanceId')."
                }
                $Ready = $true
                break
            }
        } catch {
            # Continue polling until ready or timeout
        }
        Start-Sleep -Milliseconds 500
    }

    if (-not $Ready) {
        $OutText = if (Test-Path $StdoutLog) { Get-Content $StdoutLog -Raw -ErrorAction SilentlyContinue } else { '' }
        $ErrText = if (Test-Path $StderrLog) { Get-Content $StderrLog -Raw -ErrorAction SilentlyContinue } else { '' }
        throw "EduManagerBackend.exe did not become ready within 20s on $SmokeOrigin/health/ready.`nSTDOUT:`n$OutText`nSTDERR:`n$ErrText"
    }

    Write-Host "Smoke test passed: $SmokeOrigin/health/ready returned 200 (instance_id=$SmokeInstanceId)." -ForegroundColor Green
} finally {
    if ($SmokeProc -and -not $SmokeProc.HasExited) {
        try {
            & taskkill.exe /PID $SmokeProc.Id /T /F *> $null
        } catch {
            Stop-Process -Id $SmokeProc.Id -Force -ErrorAction SilentlyContinue
        }
        $SmokeProc.WaitForExit(3000) | Out-Null
    }
    foreach ($key in $SavedEnv.Keys) {
        [Environment]::SetEnvironmentVariable($key, $SavedEnv[$key], 'Process')
    }
    Remove-Item $SmokeDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "Backend created at $RepoRoot\backend\dist\EduManagerBackend" -ForegroundColor Green
