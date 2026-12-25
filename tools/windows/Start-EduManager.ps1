# ===================================================
# EduManager v2.0 - Windows Start Launcher
# ===================================================

$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path "$ScriptDir\..\..").Path
Set-Location $RepoRoot

# Đảm bảo PATH có Python và Node nếu chưa có. Không phụ thuộc vào tên tài khoản
# Windows hay một phiên bản Python duy nhất trên máy người dùng.
$LocalAppData = [Environment]::GetFolderPath('LocalApplicationData')
$ProgramFiles = [Environment]::GetFolderPath('ProgramFiles')
$ExtraPaths = @(
    (Join-Path $ProgramFiles 'nodejs'),
    (Join-Path $LocalAppData 'Programs\nodejs')
)
$PythonRoot = Join-Path $LocalAppData 'Programs\Python'
if (Test-Path $PythonRoot) {
    $ExtraPaths += Get-ChildItem -Path $PythonRoot -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object { $_.FullName; Join-Path $_.FullName 'Scripts' }
}
foreach ($p in $ExtraPaths) {
    if ((Test-Path $p) -and ($env:PATH -notlike "*$p*")) {
        $env:PATH = "$p;$env:PATH"
    }
}

$PythonCandidates = New-Object System.Collections.Generic.List[string]
foreach ($venvPath in @(
    (Join-Path $RepoRoot 'backend\.venv\Scripts\python.exe'),
    (Join-Path $RepoRoot '.venv\Scripts\python.exe')
)) {
    if ((Test-Path $venvPath) -and -not $PythonCandidates.Contains($venvPath)) {
        $PythonCandidates.Add($venvPath)
    }
}
foreach ($cmd in @(Get-Command python.exe -All -ErrorAction SilentlyContinue)) {
    $src = $cmd.Source
    if ($src -and ($src -notlike '*\Microsoft\WindowsApps\*') -and (Test-Path $src) -and -not $PythonCandidates.Contains($src)) {
        $PythonCandidates.Add($src)
    }
}
if (Test-Path $PythonRoot) {
    Get-ChildItem -Path $PythonRoot -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object {
            $exe = Join-Path $_.FullName 'python.exe'
            if ((Test-Path $exe) -and -not $PythonCandidates.Contains($exe)) {
                $PythonCandidates.Add($exe)
            }
        }
}

$PythonExe = $null
foreach ($candidate in $PythonCandidates) {
    & $candidate -c "import fastapi, uvicorn, sqlalchemy, alembic" 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
        $PythonExe = $candidate
        break
    }
}
if (-not $PythonExe) {
    if ($PythonCandidates.Count -eq 0) {
        Write-Host "[LỖI] Không tìm thấy Python trên máy (hoặc trong .venv). Hãy cài Python 3.11+ rồi chạy lại EduManager." -ForegroundColor Red
    } else {
        Write-Host "[LỖI] Đã tìm thấy Python nhưng thiếu thư viện backend (fastapi/uvicorn/sqlalchemy/alembic)." -ForegroundColor Red
        Write-Host "      Hãy chạy: `"$($PythonCandidates[0])`" -m pip install -r backend\requirements.txt" -ForegroundColor Yellow
    }
    Pause-Console
    exit 1
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    Write-Host "[LỖI] Không tìm thấy Node.js/npm trên máy. Hãy cài Node.js LTS rồi chạy lại EduManager." -ForegroundColor Red
    Start-Sleep -Seconds 2
    exit 1
}

$BackendEnvFile = Join-Path $RepoRoot 'backend\.env'
$BackendEnvExampleFile = Join-Path $RepoRoot 'backend\.env.example'
if (-not (Test-Path $BackendEnvFile)) {
    Write-Host "[CẢNH BÁO] Chưa thấy tệp backend\.env." -ForegroundColor Yellow
    if (Test-Path $BackendEnvExampleFile) {
        Write-Host "           Khuyến nghị sao chép backend\.env.example sang backend\.env và đặt SECRET_KEY riêng." -ForegroundColor DarkYellow
    }
}

$RuntimeDir = Join-Path $RepoRoot ".runtime"
$LogsDir = Join-Path $RuntimeDir "logs"
if (-not (Test-Path $LogsDir)) {
    New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
}

$BackendPidFile = Join-Path $RuntimeDir "backend.pid"
$FrontendPidFile = Join-Path $RuntimeDir "frontend.pid"
$ExpectedApiContractVersion = "2026-10-14.1"
$VersionFile = Join-Path $RepoRoot "backend\app\version.py"
if (Test-Path $VersionFile) {
    $versionContent = Get-Content $VersionFile -Raw
    if ($versionContent -match 'API_CONTRACT_VERSION\s*=\s*os\.getenv\([^,]+,\s*"([^"]+)"\)') {
        $ExpectedApiContractVersion = $Matches[1]
    }
}
$BackendLogFile = Join-Path $LogsDir "backend.log"
$FrontendLogFile = Join-Path $LogsDir "frontend.log"

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "     HỆ THỐNG QUẢN LÝ LỚP GIA SƯ EDUMANAGER v2.0   " -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Hàm kiểm tra Backend EduManager (/health)
function Test-BackendEndpoint {
    param([string]$Url = "http://127.0.0.1:8000/health/ready", [int]$TimeoutSeconds = 2)
    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Timeout = $TimeoutSeconds * 1000
        $req.Method = "GET"
        $resp = $req.GetResponse()
        $stream = $resp.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $body = $reader.ReadToEnd()
        $reader.Close()
        $resp.Close()
        $isOk = $body -match '"status"\s*:\s*"ok"'
        $isEduManager = $body -match '"service"\s*:\s*"edumanager-backend"' -or $body -match ('"api_contract_version"\s*:\s*"' + [regex]::Escape($ExpectedApiContractVersion) + '"')
        return ($isOk -and $isEduManager)
    } catch {
        return $false
    }
}

function Stop-OwnedProcess {
    param([System.Diagnostics.Process]$Process)
    if ($Process -and -not $Process.HasExited) {
        & taskkill.exe /PID $Process.Id /T /F 2>$null | Out-Null
    }
}

function Show-LogTail {
    param([string]$Path)
    if (Test-Path $Path) {
        Write-Host "      Nhật ký gần nhất:" -ForegroundColor DarkYellow
        Get-Content -Path $Path -Tail 12 -ErrorAction SilentlyContinue | ForEach-Object {
            Write-Host "      $_" -ForegroundColor DarkGray
        }
    }
}

# 2. Hàm kiểm tra Frontend EduManager (Vite index.html)
function Test-FrontendEndpoint {
    param([string]$Url = "http://127.0.0.1:5173", [int]$TimeoutSeconds = 2)
    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Timeout = $TimeoutSeconds * 1000
        $req.Method = "GET"
        $resp = $req.GetResponse()
        $stream = $resp.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $body = $reader.ReadToEnd()
        $reader.Close()
        $resp.Close()
        return ($body -match '<title>EduManager' -or $body -match 'id="root"')
    } catch {
        return $false
    }
}

# 3. Hàm lấy PID đang lắng nghe cổng
function Get-ListeningProcessId {
    param([int]$Port)
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) {
        return $conn.OwningProcess
    }
    return $null
}

# 4. Hàm dừng màn hình an toàn
function Pause-Console {
    param([string]$Message = "Nhấn phím bất kỳ để đóng cửa sổ...")
    Write-Host ""
    Write-Host $Message -ForegroundColor Yellow
    try {
        if ([System.Console]::IsInputRedirected) {
            Start-Sleep -Seconds 2
        } else {
            $null = [System.Console]::ReadKey($true)
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

# ---------------------------------------------------
# BƯỚC 1: KIỂM TRA & KHỞI ĐỘNG BACKEND
# ---------------------------------------------------
Write-Host "[1/3] Đang kiểm tra Backend FastAPI (Cổng 8000)..." -ForegroundColor Yellow

$BackendAlreadyRunning = $false
$Port8000Pid = Get-ListeningProcessId -Port 8000

if ($Port8000Pid) {
    if (Test-BackendEndpoint) {
        Write-Host "      [OK] Backend đã đang hoạt động sẵn từ trước (PID: $Port8000Pid). Đang tái sử dụng." -ForegroundColor Green
        $BackendAlreadyRunning = $true
        # KHÔNG ghi file PID vì tiến trình này không do launcher khởi động
    } else {
        Write-Host "      [LỖI] Cổng 8000 đang bị chiếm bởi một ứng dụng khác (PID: $Port8000Pid)!" -ForegroundColor Red
        Write-Host "      Không thể khởi động Backend EduManager. Vui lòng tắt ứng dụng đang dùng cổng 8000." -ForegroundColor Red
        Pause-Console
        exit 1
    }
}

if (-not $BackendAlreadyRunning) {
    Write-Host "      Đang khởi chạy tiến trình Backend ($PythonExe)..." -ForegroundColor Gray
    $BackendDir = Join-Path $RepoRoot "backend"
    $BackendCmd = "cd /d `"$BackendDir`" && set `"EDUMANAGER_ALLOW_PROD_DB=1`" && `"$PythonExe`" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 > `"$BackendLogFile`" 2>&1"
    $backendProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c $BackendCmd" -PassThru -WindowStyle Hidden
    $backendProc.Id | Out-File -FilePath $BackendPidFile -Encoding ascii

    # Chờ Backend sẵn sàng (timeout 45s)
    $BackendReady = $false
    $Timeout = 45
    $Elapsed = 0
    while ($Elapsed -lt $Timeout) {
        if (Test-BackendEndpoint) {
            $BackendReady = $true
            break
        }
        if ($backendProc.HasExited) {
            break
        }
        Start-Sleep -Seconds 1
        $Elapsed++
    }

    if (-not $BackendReady) {
        Write-Host "      [LỖI] Backend chưa sẵn sàng sau $Timeout giây!" -ForegroundColor Red
        Write-Host "      Vui lòng kiểm tra log: $BackendLogFile" -ForegroundColor Red
        Show-LogTail -Path $BackendLogFile
        Stop-OwnedProcess -Process $backendProc
        Remove-Item -Path $BackendPidFile -Force -ErrorAction SilentlyContinue
        Pause-Console
        exit 1
    }
    Write-Host "      [OK] Backend đã sẵn sàng tại http://127.0.0.1:8000/health" -ForegroundColor Green
}

# ---------------------------------------------------
# BƯỚC 2: KIỂM TRA & KHỞI ĐỘNG FRONTEND
# ---------------------------------------------------
Write-Host "[2/3] Đang kiểm tra Frontend React (Cổng 5173)..." -ForegroundColor Yellow

$FrontendAlreadyRunning = $false
$Port5173Pid = Get-ListeningProcessId -Port 5173

if ($Port5173Pid) {
    if (Test-FrontendEndpoint) {
        Write-Host "      [OK] Frontend đã đang hoạt động sẵn từ trước (PID: $Port5173Pid). Đang tái sử dụng." -ForegroundColor Green
        $FrontendAlreadyRunning = $true
        # KHÔNG ghi file PID vì tiến trình này không do launcher khởi động
    } else {
        Write-Host "      [LỖI] Cổng 5173 đang bị chiếm bởi một ứng dụng khác (PID: $Port5173Pid)!" -ForegroundColor Red
        Write-Host "      Không thể khởi động Frontend EduManager. Vui lòng tắt ứng dụng đang dùng cổng 5173." -ForegroundColor Red
        Pause-Console
        exit 1
    }
}

if (-not $FrontendAlreadyRunning) {
    Write-Host "      Đang khởi chạy tiến trình Frontend..." -ForegroundColor Gray
    $FrontendDir = Join-Path $RepoRoot "frontend"
    $FrontendCmd = "cd /d `"$FrontendDir`" && npm run dev -- --host 127.0.0.1 > `"$FrontendLogFile`" 2>&1"
    $frontendProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c $FrontendCmd" -PassThru -WindowStyle Hidden
    $frontendProc.Id | Out-File -FilePath $FrontendPidFile -Encoding ascii

    # Chờ Frontend sẵn sàng (timeout 45s)
    $FrontendReady = $false
    $Timeout = 45
    $Elapsed = 0
    while ($Elapsed -lt $Timeout) {
        if (Test-FrontendEndpoint) {
            $FrontendReady = $true
            break
        }
        if ($frontendProc.HasExited) {
            break
        }
        Start-Sleep -Seconds 1
        $Elapsed++
    }

    if (-not $FrontendReady) {
        Write-Host "      [LỖI] Frontend không phản hồi sau $Timeout giây!" -ForegroundColor Red
        Write-Host "      Vui lòng kiểm tra log: $FrontendLogFile" -ForegroundColor Red
        Show-LogTail -Path $FrontendLogFile
        Stop-OwnedProcess -Process $frontendProc
        Remove-Item -Path $FrontendPidFile -Force -ErrorAction SilentlyContinue
        if (-not $BackendAlreadyRunning) {
            Stop-OwnedProcess -Process $backendProc
            Remove-Item -Path $BackendPidFile -Force -ErrorAction SilentlyContinue
        }
        Pause-Console
        exit 1
    }
    Write-Host "      [OK] Frontend đã sẵn sàng tại http://127.0.0.1:5173" -ForegroundColor Green
}

# ---------------------------------------------------
# BƯỚC 3: MỞ TRÌNH DUYỆT
# ---------------------------------------------------
Write-Host "[3/3] Đang mở EduManager trong trình duyệt..." -ForegroundColor Cyan
Start-Process "http://127.0.0.1:5173"

Write-Host ""
Write-Host "===================================================" -ForegroundColor Green
Write-Host " EduManager đã sẵn sàng phục vụ!" -ForegroundColor Green
Write-Host " Địa chỉ truy cập: http://127.0.0.1:5173" -ForegroundColor White
Write-Host " Đăng nhập bằng tài khoản EduManager của bạn." -ForegroundColor White
Write-Host " Để dừng hệ thống, chạy shortcut Tắt EduManager" -ForegroundColor Yellow
Write-Host "===================================================" -ForegroundColor Green

Start-Sleep -Seconds 3
