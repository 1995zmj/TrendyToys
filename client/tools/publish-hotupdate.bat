@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js and add it to PATH.
  pause
  exit /b 1
)

echo [publish] Publishing built bundle to cdn\hotupdate. No build.
node tools\publish-bundle.js --build build/hotupdate-bundle --out ..\cdn\hotupdate %*
echo.
pause
