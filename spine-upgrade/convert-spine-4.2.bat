@echo off
setlocal
node "%~dp0index.js" %*
set "result=%errorlevel%"
if "%~1"=="" pause
exit /b %result%
