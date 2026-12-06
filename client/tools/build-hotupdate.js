#!/usr/bin/env node
/*
 * 只构建热更资源（game bundle），不发布、不改 CDN。
 *
 * 用法：
 *   node tools/build-hotupdate.js --run \
 *     --editor "D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe"
 *
 *   node tools/build-hotupdate.js --build build/hotupdate-bundle   # 只检查已有产物
 *
 * 输出：build/hotupdate-bundle/assets/game/config.<hash>.json
 * 发布：node tools/publish-bundle.js --build build/hotupdate-bundle --out ../cdn/hotupdate
 *
 * 只适合 prefab / 音频 / 贴图等资源；改脚本仍要完整构建主包。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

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

function runEditor(editor, configPath, buildDir, bundle) {
    if (!editor) {
        throw new Error(
            '使用 --run 时必须提供 --editor（CocosCreator.exe 路径），或设置环境变量 COCOS_CREATOR。'
        );
    }
    if (!fs.existsSync(editor)) {
        throw new Error(`CocosCreator.exe 不存在：${editor}`);
    }
    if (!fs.existsSync(configPath)) {
        throw new Error(`Bundle 构建配置不存在：${configPath}`);
    }

    console.log(`[build] 构建 Bundle: ${configPath}`);
    const startedAt = Date.now();
    const result = spawnSync(
        editor,
        ['--project', CLIENT_ROOT, '--build', `configPath=${configPath}`],
        { stdio: 'inherit' }
    );

    if (result.status === 0) {
        return;
    }

    // Cocos 3.8.8 的 bundle-only 构建有时会因 sendBuildMetric 报错返回 34，
    // 但构建任务本身已经完成。这里以产物是否刷新为准。
    const bundleDir = findBundleDir(buildDir, bundle);
    const fresh =
        bundleDir &&
        fs.readdirSync(bundleDir).some((f) => {
            if (!/^config\.[0-9A-Za-z._-]+\.json$/.test(f)) {
                return false;
            }
            return fs.statSync(path.join(bundleDir, f)).mtimeMs >= startedAt - 2000;
        });
    if (!fresh) {
        throw new Error(`Cocos Creator 构建失败，exit code ${result.status}`);
    }
    console.warn(`[build] Cocos 返回 ${result.status}，但 bundle 产物已刷新，继续。`);
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const bundle = String(args.bundle || 'game');
    const buildArg = String(args.build || 'build/hotupdate-bundle');
    const buildDir = resolveFromClient(buildArg);

    if (args.run) {
        const configPath = args.config
            ? resolveFromClient(String(args.config))
            : path.join(CLIENT_ROOT, 'build-config', 'hotupdate-bundle.json');
        runEditor(
            String(args.editor || process.env.COCOS_CREATOR || ''),
            configPath,
            buildDir,
            bundle
        );
    }

    const bundleDir = findBundleDir(buildDir, bundle);
    if (!bundleDir) {
        throw new Error(
            `构建产物里没有 ${bundle} 包：${buildDir}\n` +
                '先运行 Bundle 构建，或加 --run 自动构建。'
        );
    }
    const version = findBundleVersion(bundleDir);

    console.log('');
    console.log(`[build] bundle: ${bundle} @ ${version}`);
    console.log(`[build] 目录:   ${bundleDir}`);
    console.log('[build] 构建完成，未发布、未修改 CDN。');
    console.log('[build] 下一步发布：');
    console.log(
        `  node tools/publish-bundle.js --build ${buildArg} --out ../cdn/hotupdate`
    );
}

try {
    main();
} catch (err) {
    console.error(`[build] 失败: ${err.message}`);
    process.exit(1);
}
