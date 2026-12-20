#!/usr/bin/env node
/*
 * 把 Web 构建产物整理成“主包 + 远程 game 包”的结构（兜底步骤）。
 *
 * 标准流程应在 Inspector 里给 assets/bundle/game 的 Web 平台勾选 Is Remote；
 * 构建能正常产出 remote/game 时不需要这个脚本。只有构建仍把 game 放进
 * assets/ 时才执行这里，直接改构建产物：
 *   assets/game        -> remote/game
 *   settings.assets.remoteBundles += "game"
 *   settings.assets.server = <远程站点根>
 *
 * 按构建产物的 engine.debug 选择 test 或 prod。调试包的本机 CDN 默认
 * 使用同一地址的 /trendytoys/version.json。正式包必须配置 HTTPS 地址。
 *
 * 用法：
 *   node tools/prepare-web-hot-update.js --build build/web-mobile
 *   node tools/prepare-web-hot-update.js --build build/web-mobile --server http://127.0.0.1:8123/
 *   node tools/prepare-web-hot-update.js --build build/web-mobile \
 *     --server https://cdn.example.com/trendytoys/ \
 *     --version-url https://cdn.example.com/trendytoys/version.json
 *
 * 之后：
 *   node tools/publish-bundle.js --build build/web-mobile
 *   node tools/dev-cdn.js --app build/web-mobile
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CLIENT_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg.startsWith('--')) {
            continue;
        }
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
            out[key] = next;
            i++;
        } else {
            out[key] = true;
        }
    }
    return out;
}

function resolveFromClient(p) {
    return path.isAbsolute(p) ? p : path.resolve(CLIENT_ROOT, p);
}

/** server 是站点根；引擎会自己拼 remote/<bundle>/... */
function normalizeServer(server) {
    const trimmed = String(server || '').trim().replace(/\/+$/, '');
    if (!trimmed) {
        return '';
    }
    return `${trimmed.replace(/\/remote$/, '')}/`;
}

function findSettings(buildDir, bundle) {
    const srcDir = path.join(buildDir, 'src');
    if (!fs.existsSync(srcDir)) {
        throw new Error(`构建目录不存在或缺少 src/: ${srcDir}`);
    }
    const candidates = fs
        .readdirSync(srcDir)
        .filter((f) => /^settings(\..+)?\.json$/.test(f))
        .map((file) => {
            const full = path.join(srcDir, file);
            let data = {};
            try {
                data = JSON.parse(fs.readFileSync(full, 'utf8'));
            } catch {
                // ignore
            }
            const assets = data.assets || {};
            const score =
                (assets.bundleVers && assets.bundleVers[bundle] ? 2 : 0) +
                (Array.isArray(assets.remoteBundles) && assets.remoteBundles.includes(bundle)
                    ? 1
                    : 0);
            return { full, file, data, score, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.score - a.score || b.mtime - a.mtime);

    if (!candidates.length) {
        throw new Error(`在 ${srcDir} 下没有找到 settings*.json`);
    }
    return candidates[0];
}

// Creator 的 JsonAsset 可能嵌套在序列化数组或合并包中。
function findHotUpdate(buildDir, env) {
    const importDir = path.join(buildDir, 'assets', 'resources', 'import');
    let match;
    function visit(value, file, data) {
        if (!value || typeof value !== 'object') return;
        const hotUpdate = value.config?.[env]?.hotUpdate;
        if (hotUpdate && typeof hotUpdate === 'object' && !Array.isArray(hotUpdate)) {
            if (match) throw new Error(`找到多份 config.${env}.hotUpdate，请清理旧构建后重试`);
            match = { file, data, hotUpdate };
            return;
        }
        for (const child of Object.values(value)) visit(child, file, data);
    }
    function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(file);
            if (entry.isFile() && entry.name.endsWith('.json')) {
                const text = fs.readFileSync(file, 'utf8');
                if (!text.includes('"hotUpdate"')) continue;
                const data = JSON.parse(text);
                visit(data, file, data);
            }
        }
    }
    if (fs.existsSync(importDir)) walk(importDir);
    if (!match) throw new Error(`构建产物缺少 config.${env}.hotUpdate，请检查 resources/config.json`);
    return match;
}

function isLocal(url) {
    const host = url.hostname.replace(/\.$/, '');
    return host === 'localhost' || host.endsWith('.localhost') || /^127(?:\.\d+){3}$/.test(host) ||
        ['0.0.0.0', '[::]', '[::1]'].includes(host) || /^\[::ffff:7f[\da-f]{2}:/.test(host);
}

function checkUrl(value, option, env) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${env} 缺少 ${option} 地址`);
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${option} 地址无效`);
    }
    if (env === 'prod' && (url.protocol !== 'https:' || isLocal(url))) {
        throw new Error(`正式包 ${option} 必须使用非本机的 HTTPS 地址`);
    }
    if (!/^https?:\/\//i.test(value.trim()) || url.username || url.password ||
        value.includes('#') || (option === '--server' && value.includes('?'))) {
        throw new Error(`${option} 地址无效`);
    }
    return url;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const bundle = String(args.bundle || 'game');
    const buildArg = String(args.build || 'build/web-mobile');
    const buildDir = resolveFromClient(buildArg);

    if (!fs.existsSync(buildDir)) {
        throw new Error(`构建目录不存在：${buildDir}`);
    }

    const settings = findSettings(buildDir, bundle);
    const debug = settings.data.engine?.debug;
    if (typeof debug !== 'boolean') {
        throw new Error('settings 缺少布尔值 engine.debug，无法确认构建环境');
    }
    const env = debug ? 'test' : 'prod';
    const assets = settings.data.assets || {};
    const cdn = checkUrl(args.server ?? assets.server, '--server', env);
    const server = normalizeServer(cdn.href);
    const hash = assets.bundleVers && assets.bundleVers[bundle];
    if (!hash) {
        throw new Error(
            `settings 中没有 assets.bundleVers.${bundle}，这次构建没有把 ${bundle} 作为 Bundle 打包。`
        );
    }
    if (!/^[0-9A-Za-z._-]{1,64}$/.test(hash)) {
        throw new Error(`bundle 版本号不合法：${hash}`);
    }

    // 先确认选中的配置与两个地址均有效，再移动资源或修改 settings。
    const { file, data, hotUpdate } = findHotUpdate(buildDir, env);
    const defaultVersion = debug && isLocal(cdn)
        ? new URL('/trendytoys/version.json', cdn).href
        : hotUpdate.versionUrl;
    const versionUrl = checkUrl(args['version-url'] ?? defaultVersion, '--version-url', env).href;

    const localDir = path.join(buildDir, 'assets', bundle);
    const remoteDir = path.join(buildDir, 'remote', bundle);
    if (!fs.existsSync(remoteDir)) {
        if (!fs.existsSync(localDir)) {
            throw new Error(
                `找不到 assets/${bundle} 或 remote/${bundle}，构建产物不完整：${buildDir}`
            );
        }
        fs.mkdirSync(path.dirname(remoteDir), { recursive: true });
        fs.cpSync(localDir, remoteDir, { recursive: true });
        fs.rmSync(localDir, { recursive: true, force: true });
        console.log(`[prepare] 已搬运 assets/${bundle} -> remote/${bundle}`);
    } else {
        console.log(`[prepare] remote/${bundle} 已存在，跳过搬运`);
    }

    const remoteBundles = Array.isArray(assets.remoteBundles) ? assets.remoteBundles : [];
    if (!remoteBundles.includes(bundle)) {
        remoteBundles.push(bundle);
    }
    assets.remoteBundles = remoteBundles;
    assets.server = server;
    settings.data.assets = assets;
    if (versionUrl !== hotUpdate.versionUrl) {
        hotUpdate.versionUrl = versionUrl;
        fs.writeFileSync(file, JSON.stringify(data));
    }
    fs.writeFileSync(settings.full, `${JSON.stringify(settings.data, null, 2)}\n`);
    console.log(`[prepare] settings: ${settings.file}`);
    console.log(`[prepare] config.${env}.hotUpdate.versionUrl: ${versionUrl}`);
    console.log(`[prepare] remoteBundles: ${remoteBundles.join(', ')}`);
    console.log(`[prepare] server: ${server}`);
    console.log(`[prepare] bundle: ${bundle} @ ${hash}`);

    console.log('');
    console.log('[prepare] 下一步：');
    console.log(`  node tools/publish-bundle.js --build ${buildArg}`);
    console.log(`  node tools/dev-cdn.js --app ${buildArg}`);
}

try {
    main();
} catch (err) {
    console.error(`[prepare] 失败: ${err.message}`);
    process.exit(1);
}
