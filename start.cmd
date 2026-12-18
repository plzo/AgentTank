@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.12+ is required to run the source project.
  echo End users can run the packaged Portable ZIP or Setup without Node.js.
  pause
  exit /b 1
)
node tools\run.mjs
if errorlevel 1 (
  echo.
  echo Ricochet could not start. See the message above.
  pause
  exit /b 1
)
