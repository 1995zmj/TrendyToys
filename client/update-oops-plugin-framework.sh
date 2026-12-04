#!/usr/bin/env sh
# 从 GitHub 拉取 / 更新 Oops Framework 插件
set -e
mkdir -p extensions
cd extensions
if [ -d oops-plugin-framework ]; then
    cd oops-plugin-framework
    git pull
else
    git clone -b master https://github.com/dgflash/oops-plugin-framework.git oops-plugin-framework
    cd oops-plugin-framework
fi
npm install
