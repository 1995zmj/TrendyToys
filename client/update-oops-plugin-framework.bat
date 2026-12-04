@echo off
rem 从 GitHub 拉取 / 更新 Oops Framework 插件
if not exist extensions md extensions
cd extensions

if exist oops-plugin-framework (
    cd oops-plugin-framework
    git pull
) else (
    git clone -b master https://github.com/dgflash/oops-plugin-framework.git oops-plugin-framework
    cd oops-plugin-framework
)

call npm install
