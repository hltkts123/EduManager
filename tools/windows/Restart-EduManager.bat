@echo off
chcp 65001 >nul
echo Dang khoi dong lai EduManager...
call "%~dp0Stop-EduManager.bat"
ping 127.0.0.1 -n 2 >nul
call "%~dp0Start-EduManager.bat"
