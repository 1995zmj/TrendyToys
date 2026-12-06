#!/usr/bin/env node
/*
 * 只发布已构建好的 bundle，不构建。
 *
 * 支持两种构建产物：
 *   build/hotupdate-bundle/assets/game/...   (Bundle-only)
 *   build/web-mobile/remote/game/...         (完整构建，已把 game 配成远程包)
 *
 * 用法：
 *   node tools/publish-bundle.js --build build/hotupdate-bundle --out ../cdn/hotupdate
 *   node tools/publish-bundle.js --build build/web-mobile --out ../cdn/hotupdate
 *
 * 输出：
 *   cdn/hotupdate/game/...
 *   cdn/hotupdate/version.json
 *   cdn/hotupdate/trendytoys/version.json
 *
 * 旧 hash 文件会保留，回滚只需要把 version.json 切回旧版本。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CLIENT_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(CLIENT_ROOT, '..');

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

function findBundleDir(buildDir, bundle) {
    for (const rel of [path.join('assets', bundle), path.join('remote', bundle), bundle]) {
        const dir = path.join(buildDir, rel);
        if (fs.existsSync(dir)) {
            return dir;
        }
    }
    return null;
}

function findBundleVersion(bundleDir) {
    const files = fs.readdirSync(bundleDir);
    const hashed = files.find((f) => /^config\.[0-9A-Za-z._-]+\.json$/.test(f));
    if (hashed) {
        return hashed.match(/^config\.([0-9A-Za-z._-]+)\.json$/)[1];
    }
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

function main() {
    const args = parseArgs(process.argv.slice(2));
    const bundle = String(args.bundle || 'game');
    const buildArg = String(args.build || 'build/hotupdate-bundle');
    const buildDir = resolveFromClient(buildArg);
    const outDir = args.out
        ? resolveFromClient(String(args.out))
        : path.join(REPO_ROOT, 'cdn', 'hotupdate');

    const origin = String(
        args.origin || readBuildServer(buildDir) || 'http://127.0.0.1:8080'
    )
        .replace(/\/+$/, '')
        .replace(/\/remote$/, '');
    const baseUrl = String(args['base-url'] || `${origin}/remote/game/`);

    const bundleDir = findBundleDir(buildDir, bundle);
    if (!bundleDir) {
        throw new Error(
            `构建产物里没有 ${bundle} 包：${buildDir}\n` +
                '先构建：client\\build-hotupdate.bat，或完整 Cocos 构建。'
        );
    }
    const version = findBundleVersion(bundleDir);

    fs.mkdirSync(path.join(outDir, 'game'), { recursive: true });
    // 不删除旧 hash 文件，回滚只需要把 version.json 切回旧版本
    fs.cpSync(bundleDir, path.join(outDir, 'game'), { recursive: true, force: true });

    const versionPath = path.join(outDir, 'version.json');
    let previous = {};
    try {
        previous = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    } catch {
        // 首次发布
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(CLIENT_ROOT, 'package.json'), 'utf8'));
    const appVersion = String(
        args['app-version'] || previous.appVersion || pkg.version || '0.0.1'
    );
    const minClient = String(args['min-client'] || previous.minClientVersion || appVersion);
    const { bytes, files } = dirStats(bundleDir);

    const data = {
        protocol: 1,
        enabled: true,
        appVersion,
        minClientVersion: minClient,
        message: typeof previous.message === 'string' ? previous.message : '',
        game: {
            version,
            baseUrl,
            minClientVersion: minClient,
            size: bytes,
        },
    };
    const text = `${JSON.stringify(data, null, 2)}\n`;
    fs.writeFileSync(versionPath, text);
    fs.mkdirSync(path.join(outDir, 'trendytoys'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'trendytoys', 'version.json'), text);

    console.log('');
    console.log(`[publish] bundle: ${bundle} @ ${version} (${(bytes / 1024).toFixed(1)} KB, ${files} 个文件)`);
    console.log(`[publish] 输出:   ${outDir}`);
    console.log(`[publish] baseUrl: ${baseUrl}`);
    console.log('[publish] 完成。启动 CDN：cdn\\start.bat');
}

try {
    main();
} catch (err) {
    console.error(`[publish] 失败: ${err.message}`);
    process.exit(1);
}
