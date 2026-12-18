@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 22.12 或更新版本，或使用已打包的桌面版。
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4173"
node tools\preview.mjs
if errorlevel 1 pause
