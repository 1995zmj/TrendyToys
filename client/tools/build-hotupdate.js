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
const { findBundleDir, findBundleVersion } = require('./bundle-manifest.cjs');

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

// CLI 也调用已安装的 Oops 构建钩子。部分 Creator 版本单独构建 Bundle 时会跳过该钩子。
async function generateManifest(options, buildDir, args) {
    const file = path.join(CLIENT_ROOT, 'extensions/oops-plugin-hot-update/dist/hooks.js');
    if (!fs.existsSync(file)) throw new Error('请先运行 npm run init 安装 Oops 热更插件');
    const plugin = options.packages?.['oops-plugin-hot-update'];
    if (options.buildBundleOnly !== true || plugin?.hotUpdateEnable !== true ||
        !require('./oops-hot-update.cjs').bundlePlatforms.has(options.platform)) {
        throw new Error('请在单独构建 game 包的配置中启用 Oops 热更插件');
    }
    if (args.origin) plugin.hotUpdateAddress = args.origin;
    if (args['app-version']) plugin.hotUpdateVersion = args['app-version'];
    await require(file).onAfterBuild(options, { dest: buildDir });
}

function runEditor(editor, configPath) {
    if (!editor) {
        throw new Error(
            '使用 --run 时必须提供 --editor（CocosCreator.exe 路径），或设置环境变量 COCOS_CREATOR。'
        );
    }
    if (!fs.existsSync(editor)) {
        throw new Error(`CocosCreator.exe 不存在：${editor}`);
    }
    console.log(`[build] 构建 Bundle: ${configPath}`);
    const result = spawnSync(
        editor,
        ['--project', CLIENT_ROOT, '--build', `configPath=${configPath}`],
        { stdio: 'inherit', windowsHide: true }
    );

    if (result.error) throw result.error;
    // Creator 3.8.8 成功返回 36。失败时即使已经生成局部资源，也不生成发布清单。
    if (result.status !== 0 && result.status !== 36) {
        throw new Error(`Cocos Creator 构建失败，exit code ${result.status}`);
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const bundle = String(args.bundle || 'game');
    const configPath = args.config
        ? resolveFromClient(String(args.config))
        : path.join(CLIENT_ROOT, 'build-config', 'hotupdate-bundle.json');
    const options = args.run || args.manifest ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : null;
    const buildArg = String(args.build || (options?.outputName &&
        path.join((options.buildPath || 'project://build').replace(/^project:\/\//, ''), options.outputName))
        || 'build/hotupdate-bundle');
    const buildDir = resolveFromClient(buildArg);
    if (args.run) {
        runEditor(
            String(args.editor || process.env.COCOS_CREATOR || ''),
            configPath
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
    const generate = args.manifest || (args.run && bundle === 'game' &&
        options.packages?.['oops-plugin-hot-update']?.hotUpdateEnable === true);
    if (generate) {
        if (bundle !== 'game') throw new Error('热更清单仅支持 game 资源包');
        await generateManifest(options, buildDir, args);
    }

    console.log('');
    console.log(`[build] bundle: ${bundle} @ ${version}`);
    console.log(`[build] 目录:   ${bundleDir}`);
    console.log('[build] 已核对构建产物，未发布、未修改 CDN。');
    console.log('[build] 本地发布命令');
    console.log(
        `  node tools/publish-bundle.js --build "${buildArg}" --out ../cdn/hotupdate${generate ? ' --from-build' : ''}`
    );
}

main().catch(err => {
    console.error(`[build] 失败: ${err.message}`);
    process.exitCode = 1;
});
