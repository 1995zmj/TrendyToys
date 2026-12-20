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

const { createManifest, manifestPath } = require('./bundle-manifest.cjs');

function main() {
    const args = parseArgs(process.argv.slice(2));
    const bundle = String(args.bundle || 'game');
    const buildDir = resolveFromClient(String(args.build || 'build/hotupdate-bundle'));
    const outDir = args.out
        ? resolveFromClient(String(args.out))
        : path.join(REPO_ROOT, 'cdn', 'hotupdate');
    const versionPath = path.join(outDir, 'version.json');
    let previous = {};
    try {
        previous = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    } catch {
        // 首次发布
    }

    // 显式指定才采用插件生成的地址，避免本机调试地址覆盖线上发布参数。
    const draft = args['from-build'] ? JSON.parse(fs.readFileSync(manifestPath(buildDir), 'utf8')) : null;
    const appVersion = String(args['app-version'] || draft?.appVersion || previous.appVersion || require('../package.json').version);
    const { data, bundleDir, files } = createManifest(buildDir, {
        bundle,
        origin: args.origin,
        baseUrl: args['base-url'] || (!args.origin && draft?.game?.baseUrl),
        appVersion,
        minClientVersion: String(args['min-client'] || draft?.minClientVersion || previous.minClientVersion || appVersion),
        message: previous.message,
    });
    const { version, baseUrl, size: bytes } = data.game;
    if (args['from-build'] && (draft?.protocol !== 1 || draft?.game?.version !== version ||
        draft.game.size !== bytes || !draft.game.baseUrl)) {
        throw new Error('插件清单与构建产物不匹配，请重新生成热更配置');
    }
    fs.mkdirSync(path.join(outDir, 'game'), { recursive: true });
    // 不删除旧 hash 文件，回滚只需要把 version.json 切回旧版本
    fs.cpSync(bundleDir, path.join(outDir, 'game'), { recursive: true, force: true });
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

if (require.main === module) {
    try {
        main();
    } catch (err) {
        console.error(`[publish] 失败: ${err.message}`);
        process.exitCode = 1;
    }
}
