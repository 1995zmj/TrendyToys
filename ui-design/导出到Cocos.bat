@echo off
setlocal
chcp 65001 >nul
if not "%~1"=="" (
    echo 此入口不接受参数。请直接双击导出月潮星愿登录页和大厅。
    exit /b 1
)
title 月潮星愿 - 导出到 Cocos Creator
call npm.cmd --prefix "%~dp0." run export:cocos
set "result=%errorlevel%"
pause
exit /b %result%
