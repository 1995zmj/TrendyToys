@echo off
setlocal
pushd "%~dp0..\client" || exit /b 1
if not exist "node_modules\read-excel-file\package.json" (
    echo Installing table tools...
    call npm.cmd install --ignore-scripts --no-audit --no-fund
    if errorlevel 1 goto failed
)
call npm.cmd run table:wish
if errorlevel 1 goto failed
echo Gallery export completed.
popd
pause
exit /b 0

:failed
echo Gallery export failed. Check the messages above.
popd
pause
exit /b 1
