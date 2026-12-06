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

/** 可选：把构建产物里当前环境（顶层 type）的 versionUrl 指向新地址。 */
function patchBuiltVersionUrl(buildDir, versionUrl) {
    const importDir = path.join(buildDir, 'assets', 'resources', 'import');
    if (!fs.existsSync(importDir)) {
        return false;
    }
    const files = [];
    (function walk(dir) {
        for (const name of fs.readdirSync(dir)) {
            const full = path.join(dir, name);
            if (fs.statSync(full).isDirectory()) {
                walk(full);
            } else {
                files.push(full);
            }
        }
    })(importDir);

    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        if (!text.includes('"hotUpdate"')) {
            continue;
        }
        const envMatch = text.match(/"type":"([^"]+)"/);
        if (!envMatch) {
            continue;
        }
        const env = envMatch[1];
        const pattern = new RegExp(
            `("${env}":\\{[\\s\\S]*?"hotUpdate":\\{"enabled":true,"versionUrl":")[^"]*(")`
        );
        if (!pattern.test(text)) {
            continue;
        }
        fs.writeFileSync(file, text.replace(pattern, `$1${versionUrl}$2`));
        return true;
    }
    return false;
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
    const assets = settings.data.assets || {};
    const server = normalizeServer(
        args.server || assets.server || 'http://127.0.0.1:8080/'
    );
    const hash = assets.bundleVers && assets.bundleVers[bundle];
    if (!hash) {
        throw new Error(
            `settings 中没有 assets.bundleVers.${bundle}，这次构建没有把 ${bundle} 作为 Bundle 打包。`
        );
    }
    if (!/^[0-9A-Za-z._-]{1,64}$/.test(hash)) {
        throw new Error(`bundle 版本号不合法：${hash}`);
    }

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
    fs.writeFileSync(settings.full, `${JSON.stringify(settings.data, null, 2)}\n`);
    console.log(`[prepare] settings: ${settings.file}`);
    console.log(`[prepare] remoteBundles: ${remoteBundles.join(', ')}`);
    console.log(`[prepare] server: ${server}`);
    console.log(`[prepare] bundle: ${bundle} @ ${hash}`);

    if (args['version-url']) {
        const ok = patchBuiltVersionUrl(buildDir, String(args['version-url']));
        console.log(
            ok
                ? `[prepare] versionUrl -> ${args['version-url']}`
                : '[prepare] 警告：没有找到可替换的 versionUrl，请手动检查 resources/config.json'
        );
    }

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
