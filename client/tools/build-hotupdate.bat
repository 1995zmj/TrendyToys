@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

set EDITOR=%COCOS_CREATOR%
if "%EDITOR%"=="" set EDITOR=D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe
if not exist "%EDITOR%" (
  echo CocosCreator.exe not found: %EDITOR%
  echo Set COCOS_CREATOR to your CocosCreator.exe path and retry.
  pause
  exit /b 1
)

echo [build] Building hot update bundle only. No publish, no CDN changes.
node tools\build-hotupdate.js --run --editor "%EDITOR%" %*
echo.
pause
