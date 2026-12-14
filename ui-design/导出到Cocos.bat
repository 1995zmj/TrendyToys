@echo off
chcp 65001 >nul
goto :run

OUTPUT_DIR 是公共根目录，相对路径从本文件所在目录算起。路径不用加引号。
OUTPUT_DIR=../client/assets

各界面填相对 OUTPUT_DIR 的多级路径或完整路径。热更新放在首包 resources 内。
HOTUPDATE_FOLDER=resources/ui/hotupdate
LOGIN_FOLDER=bundle/game/ui/login
HOME_FOLDER=bundle/game/ui/home

同一包的同级界面复用相同图片。需要分别拷贝界面时改为 false。
REUSE_IMAGES=true

MERGE 保留手动组件和绑定。REBUILD 完全重建，会丢弃手动修改。
EXPORT_MODE=MERGE
AUTO_BACKUP=true

:run
title 导出到 Cocos Creator
node "%~dp0ui-export\export-to-cocos.js"
if errorlevel 1 (
    pause
    exit /b 1
)
pause
