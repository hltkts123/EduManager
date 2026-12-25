# ===================================================
# EduManager v2.0 - Tao Shortcut Desktop
# ===================================================

$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path "$ScriptDir\..\..").Path
Set-Location $RepoRoot

$DesktopPath = [System.Environment]::GetFolderPath('Desktop')
if (-not (Test-Path $DesktopPath)) {
    $DesktopPath = Join-Path $env:USERPROFILE "Desktop"
}

$WshShell = New-Object -ComObject WScript.Shell

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "       TẠO PHÍM TẮT DESKTOP CHO EDUMANAGER        " -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "Thư mục Desktop: $DesktopPath" -ForegroundColor Gray

# 1. Shortcut: EduManager (Khởi động)
$StartShortcutPath = Join-Path $DesktopPath "EduManager.lnk"
$StartShortcut = $WshShell.CreateShortcut($StartShortcutPath)
$StartShortcut.TargetPath = (Join-Path $RepoRoot "tools\windows\Start-EduManager.bat")
$StartShortcut.WorkingDirectory = $RepoRoot
$StartShortcut.Description = "Khoi dong he thong EduManager v2.0"

# Tìm file .ico nếu có, nếu không dùng icon chuẩn của Windows
$CustomIco = Join-Path $RepoRoot "frontend\public\favicon.ico"
if (-not (Test-Path $CustomIco)) {
    $CustomIco = Join-Path $RepoRoot "icon.ico"
}
if (Test-Path $CustomIco) {
    $StartShortcut.IconLocation = $CustomIco
} else {
    $StartShortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,14" # Icon quyển sách / màn hình
}
$StartShortcut.Save()
Write-Host "[OK] Đã tạo shortcut: EduManager.lnk" -ForegroundColor Green

# 2. Shortcut: Tắt EduManager (Dừng hệ thống)
# Lưu ý: WScript.Shell không hỗ trợ ký tự Unicode trong tên file nên tạo file tạm rồi đổi tên bằng PowerShell
$TempStopPath = Join-Path $DesktopPath "Stop_EduManager_Temp.lnk"
$FinalStopPath = Join-Path $DesktopPath "Tắt EduManager.lnk"

$StopShortcut = $WshShell.CreateShortcut($TempStopPath)
$StopShortcut.TargetPath = (Join-Path $RepoRoot "tools\windows\Stop-EduManager.bat")
$StopShortcut.WorkingDirectory = $RepoRoot
$StopShortcut.Description = "Tat he thong EduManager v2.0"
$StopShortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,27" # Icon tắt / dừng
$StopShortcut.Save()

Move-Item -Path $TempStopPath -Destination $FinalStopPath -Force
Write-Host "[OK] Đã tạo shortcut: Tắt EduManager.lnk" -ForegroundColor Green

Write-Host ""
Write-Host "===================================================" -ForegroundColor Green
Write-Host " Hoàn tất! Bạn có thể khởi động EduManager bằng cách" -ForegroundColor White
Write-Host " nhấp đúp vào biểu tượng 'EduManager' trên Desktop." -ForegroundColor White
Write-Host "===================================================" -ForegroundColor Green
