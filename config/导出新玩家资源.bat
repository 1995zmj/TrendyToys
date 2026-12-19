@echo off
setlocal
pushd "%~dp0..\client" || exit /b 1
if not exist "node_modules\read-excel-file\package.json" (
    call npm.cmd install --ignore-scripts --no-audit --no-fund
    if errorlevel 1 goto failed
)
call npm.cmd run table:player-init
if errorlevel 1 goto failed
echo PlayerInit export completed.
popd
pause
exit /b 0

:failed
echo PlayerInit export failed. Check the messages above.
popd
pause
exit /b 1
