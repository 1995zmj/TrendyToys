@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [cdn] Node.js not found. Install Node.js and add it to PATH.
  pause
  exit /b 1
)

set PORT=8080
if not "%~1"=="" set PORT=%~1

if not exist "cdn\hotupdate\version.json" (
  echo [cdn] Warning: cdn\hotupdate\version.json not found.
  echo [cdn] Generate resources with the client build/publish tools first.
)

echo [cdn] Serving cdn\hotupdate at http://127.0.0.1:%PORT%/
echo [cdn] Press Ctrl+C to stop.
node cdn\server.js --port %PORT%
echo.
echo [cdn] CDN stopped.
pause
