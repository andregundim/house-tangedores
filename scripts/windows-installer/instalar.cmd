@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" -PayloadDirectory "%~dp0"
exit /b %errorlevel%

