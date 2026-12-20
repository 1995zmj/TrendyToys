@echo off
setlocal
pushd "%~dp0..\client" || exit /b 1
call npm.cmd run init
if errorlevel 1 goto failed
call npm.cmd run table:sync
if errorlevel 1 goto failed
echo Tables exported. Import the item seed SQL before deploying new resource IDs.
popd
pause
exit /b 0

:failed
echo Table export failed. Check the messages above.
popd
pause
exit /b 1
