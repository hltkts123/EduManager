param([switch]$Quiet)

# ===================================================
# EduManager v2.0 - Windows Stop Script (Safe Ownership)
# ===================================================

$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path "$ScriptDir\..\..").Path
Set-Location $RepoRoot

$RuntimeDir = Join-Path $RepoRoot ".runtime"
$BackendPidFile = Join-Path $RuntimeDir "backend.pid"
$FrontendPidFile = Join-Path $RuntimeDir "frontend.pid"

function Test-IsLauncherProcess {
    param(
        [int]$ProcessId,
        [string]$ExpectedPattern
    )
    try {
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
        if (-not $cim) { return $false }
        
        $cmdLine = $cim.CommandLine
        if ($cmdLine -and ($cmdLine -match $ExpectedPattern)) {
            return $true
        }
        
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $ProcessId" -ErrorAction SilentlyContinue
        foreach ($child in $children) {
            if ($child.CommandLine -and ($child.CommandLine -match $ExpectedPattern)) {
                return $true
            }
        }
        
        return $false
    } catch {
        return $false
    }
}

function Stop-TrackedService {
    param(
        [string]$Name,
        [string]$PidFile,
        [int]$Port,
        [string]$ExpectedPattern
    )

    if (-not (Test-Path $PidFile)) {
        if ($Port -gt 0) {
            $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($conn) {
                $currentPid = $conn.OwningProcess
                if (Test-IsLauncherProcess -ProcessId $currentPid -ExpectedPattern $ExpectedPattern) {
                    Write-Host "Phat hien $Name dang chay tai cong $Port (PID: $currentPid). Dang dung..." -ForegroundColor Yellow
                    & taskkill.exe /PID $currentPid /T /F 2>$null | Out-Null
                    Write-Host "[OK] Da dung $Name (PID: $currentPid)." -ForegroundColor Green
                    return
                } else {
                    Write-Host "Cong $Port van dang duoc su dung boi PID $currentPid, nhung tien trinh nay khong thuoc EduManager nen se khong bi tat." -ForegroundColor Yellow
                    return
                }
            }
        }
        Write-Host "Launcher khong quan ly tien trinh $Name nao." -ForegroundColor Gray
        return
    }

    $rawPid = Get-Content $PidFile -ErrorAction SilentlyContinue
    if ($rawPid -match '^\d+$') {
        $targetPid = [int]$rawPid
        $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue

        if (-not $proc) {
            Write-Host "Tien trinh $Name (PID: $targetPid) khong con ton tai. Da don dep file PID." -ForegroundColor Gray
        } else {
            # Xac thuc tien trinh thuoc ve launcher truoc khi tat
            $isLegit = Test-IsLauncherProcess -ProcessId $targetPid -ExpectedPattern $ExpectedPattern
            if ($isLegit) {
                Write-Host "Dang dung $Name (PID: $targetPid)..." -ForegroundColor Yellow
                & taskkill.exe /PID $targetPid /T /F 2>$null | Out-Null
                Write-Host "[OK] Da dung $Name (PID: $targetPid)." -ForegroundColor Green
            } else {
                Write-Host "Canh bao: PID $targetPid trong file $PidFile khong khop voi tien trinh EduManager mong doi (co the bi tai su dung boi ung dung khac). Khong thuc hien tat." -ForegroundColor Yellow
            }
        }
    }

    # Luon don dep file PID so huu cua launcher
    Remove-Item -Path $PidFile -Force -ErrorAction SilentlyContinue

    # Kiem tra cong sau khi dung: KHONG bao gio tu y tat tien trinh ngoai
    if ($Port -gt 0) {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
            $currentPid = $conn.OwningProcess
            Write-Host "Cong $Port van dang duoc su dung boi PID $currentPid, nhung tien trinh nay khong thuoc launcher EduManager nen se khong bi tat." -ForegroundColor Yellow
        }
    }
}

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "         DANG DUNG HE THONG EDUMANAGER            " -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan

Stop-TrackedService -Name "Backend FastAPI" -PidFile $BackendPidFile -Port 8000 -ExpectedPattern "uvicorn|app\.main"
Stop-TrackedService -Name "Frontend React" -PidFile $FrontendPidFile -Port 5173 -ExpectedPattern "vite|npm.*dev"

Write-Host ""
Write-Host "===================================================" -ForegroundColor Green
Write-Host " Da hoan tat qua trinh dung EduManager." -ForegroundColor Green
Write-Host "===================================================" -ForegroundColor Green

if (-not $Quiet) {
    Start-Sleep -Seconds 2
}
