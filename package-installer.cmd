@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.12+ is required for packaging. End users do not need Node.js.
  pause
  exit /b 1
)
node tools\build.mjs installer
if errorlevel 1 (
  echo.
  echo Installer packaging failed. See the message above.
  pause
  exit /b 1
)
echo.
echo Windows Setup is ready in local-only\release\installer
pause
