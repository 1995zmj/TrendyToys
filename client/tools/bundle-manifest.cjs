'use strict';

// Creator 的脚本加载器会先包装模块。这里仅保留构建钩子和发布命令共用的逻辑。
const fs = require('node:fs');
const path = require('node:path');

function findBundleDir(buildDir, bundle) {
    for (const rel of [path.join('remote', bundle), path.join('assets', bundle), bundle]) {
        const dir = path.join(buildDir, rel);
        if (fs.existsSync(dir)) {
            return dir;
        }
    }
    return null;
}

function findBundleVersion(bundleDir) {
    const files = fs.readdirSync(bundleDir);
    const hashed = files.filter(f => /^config\.[0-9A-Za-z._-]{1,64}\.json$/.test(f));
    if (hashed.length > 1) throw new Error(`构建目录包含多个资源版本，请核对产物：${bundleDir}`);
    if (hashed.length) return hashed[0].slice('config.'.length, -'.json'.length);
    if (files.includes('config.json')) {
        throw new Error('找到 config.json，但没有内容 hash。请确认构建配置里开了 md5Cache。');
    }
    throw new Error(`没有找到 config.<hash>.json，目录：${bundleDir}`);
}

/** 完整构建的 settings 里有 assets.server，优先用它；bundle-only 构建没有。 */
function readBuildServer(buildDir) {
    const srcDir = path.join(buildDir, 'src');
    if (!fs.existsSync(srcDir)) {
        return '';
    }
    for (const name of fs.readdirSync(srcDir)) {
        if (!/^settings(\..+)?\.json$/.test(name)) {
            continue;
        }
        try {
            const data = JSON.parse(fs.readFileSync(path.join(srcDir, name), 'utf8'));
            const server = data.assets && data.assets.server;
            if (server) {
                return String(server);
            }
        } catch {
            // ignore broken settings candidate
        }
    }
    return '';
}

function dirStats(dir) {
    let bytes = 0;
    let files = 0;
    const stack = [dir];
    while (stack.length) {
        const current = stack.pop();
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(full);
            } else if (entry.isFile()) {
                bytes += fs.statSync(full).size;
                files++;
            }
        }
    }
    return { bytes, files };
}

// 构建插件和发布命令共用版本协议。生成清单本身不修改发布目录。
function manifestPath(buildDir) {
    return path.join(path.resolve(buildDir) + '.hotupdate', 'version.json');
}

function createManifest(buildDir, { bundle = 'game', origin, baseUrl, appVersion, minClientVersion, message }) {
    const server = String(origin || readBuildServer(buildDir) || 'http://127.0.0.1:8080')
        .replace(/\/+$/, '').replace(/\/remote$/, '');
    const bundleDir = findBundleDir(buildDir, bundle);
    if (!bundleDir) {
        throw new Error(
            `构建产物里没有 ${bundle} 包：${buildDir}\n` +
                '先构建：client\\build-hotupdate.bat，或完整 Cocos 构建。'
        );
    }
    const version = findBundleVersion(bundleDir);
    const { bytes, files } = dirStats(bundleDir);
    const data = {
        protocol: 1,
        enabled: true,
        appVersion,
        minClientVersion,
        message: typeof message === 'string' ? message : '',
        game: {
            version,
            baseUrl: baseUrl || `${server}/remote/game/`,
            minClientVersion,
            size: bytes,
        },
    };
    return { bundleDir, files, data };
}

module.exports = { createManifest, manifestPath, findBundleDir, findBundleVersion };
