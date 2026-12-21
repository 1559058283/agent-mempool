@echo off
setlocal
cd /d "%~dp0"
node.exe -e "process.exit(Number(process.versions.node.split('.')[0])<20?1:0)" 2>nul || (echo Please install Node.js 20+ first. & pause & exit /b 1)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -File "%~dp0Capsule.ps1"
if errorlevel 1 pause
