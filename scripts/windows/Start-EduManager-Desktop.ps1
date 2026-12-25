$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir '..\..')).Path
$FrontendDir = Join-Path $RepoRoot 'frontend'
$DesktopDir = Join-Path $RepoRoot 'desktop'
$FrontendPort = 5173

function Test-HttpReady([string]$Url) {
    try {
        $response = Invoke-WebRequest -Uri $Url -TimeoutSec 2 -UseBasicParsing
        return $response.StatusCode -eq 200 -and $response.Content -match '<title>EduManager'
    } catch {
        return $false
    }
}

function Stop-OwnedFrontendProcess([System.Diagnostics.Process]$Process) {
    if (-not $Process -or $Process.HasExited) { return }
    try {
        # npm.cmd starts Vite as a child process; stop the exact owned tree so
        # the launcher does not leave a stale dev server behind.
        & taskkill.exe /PID $Process.Id /T /F *> $null
    } catch {
        if (-not $Process.HasExited) { Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue }
    }
}

$env:EDUMANAGER_DEV_SERVER = "http://127.0.0.1:$FrontendPort"
$frontendProcess = $null
$ownsFrontendProcess = $false

if (-not (Test-HttpReady "http://127.0.0.1:$FrontendPort")) {
    $frontendProcess = Start-Process -FilePath 'npm.cmd' -ArgumentList 'run', 'dev', '--', '--host', '127.0.0.1' -WorkingDirectory $FrontendDir -PassThru -WindowStyle Hidden
    $ownsFrontendProcess = $true

    $ready = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if (Test-HttpReady "http://127.0.0.1:$FrontendPort") {
            $ready = $true
            break
        }
        Start-Sleep -Seconds 1
    }

    if (-not $ready) {
        Stop-OwnedFrontendProcess $frontendProcess
        throw 'Frontend Vite did not start.'
    }
}
else {
    Write-Host "Reusing the ready frontend at http://127.0.0.1:$FrontendPort"
}

try {
    npm.cmd --prefix $DesktopDir start
} finally {
    if ($ownsFrontendProcess) { Stop-OwnedFrontendProcess $frontendProcess }
}
