@echo off
setlocal
chcp 65001 >nul
title 潮玩造物屋 - 界面工坊
pushd "%~dp0" || exit /b 1
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
    echo 请先安装 Node.js 18 或更高版本，然后重新双击此文件。
    echo https://nodejs.org/
    pause
    popd
    exit /b 1
)
node editor\server.js --open
if errorlevel 1 (
    pause
    popd
    exit /b 1
)
popd
