'use strict';

// Oops 的构建面板和 onAfterBuild 共用这个入口。原生生成器只在需要时加载。
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { createManifest, manifestPath } = require('./bundle-manifest.cjs');

const plugin = 'oops-plugin-hot-update';
const bundlePlatforms = new Set(['web-mobile', 'web-desktop', 'wechatgame', 'bytedance-mini-game']);
const nativePlatforms = new Set(['android', 'ios']);

function serverRoot(address) {
    const url = new URL(address);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('请填写不带账号、查询参数或片段的 HTTP(S) 资源服务地址');
    }
    return url.href.replace(/\/+$/, '');
}

function afterBuild(options, result, nativeGenerator) {
    const config = options.packages?.[plugin];
    const { platform, buildBundleOnly } = options;
    if (config?.hotUpdateEnable !== true) return;
    if (!bundlePlatforms.has(platform) && !nativePlatforms.has(platform)) return;
    if (nativePlatforms.has(platform) && buildBundleOnly) return;

    const output = result.paths?.output || result.dest;
    if (!output || !path.isAbsolute(output)) throw new Error('缺少 Creator 构建输出目录');
    const origin = serverRoot(config.hotUpdateAddress);
    if (!buildBundleOnly && options.debug === false &&
        (!origin.startsWith('https://') || /^(localhost|127\.|\[::1\])/.test(new URL(origin).hostname))) {
        throw new Error('正式包的热更地址必须为非本机的 HTTPS 地址');
    }
    const version = String(config.hotUpdateVersion ?? '').trim();
    if (!/^\d+(?:\.\d+)*$/.test(version)) throw new Error('热更新版本号格式错误');

    if (nativePlatforms.has(platform)) {
        const build = Number(config.hotUpdateBuildNum);
        if (!Number.isSafeInteger(build) || build < 1) throw new Error('同版本构建次数必须是正整数');
        // Creator 3.8.8 的原生资源根通常是 data。优先采用引擎返回的实际路径。
        const assetsRootPath = result.paths?.dir || path.join(output, 'data');
        if (!path.isAbsolute(assetsRootPath) || !fs.existsSync(path.join(assetsRootPath, 'main.js'))) {
            throw new Error('找不到原生构建入口 main.js，请检查构建结果');
        }
        nativeGenerator().create({
            ...options, assetsRootPath,
            packages: { [plugin]: { ...config, hotUpdateAddress: origin, hotUpdateVersion: version } },
        });
        return;
    }

    // Web 和小游戏使用 game 的内容 hash，不能将 JSB 脚本或 manifest 写进平台包。
    if (!buildBundleOnly && (!options.server || serverRoot(options.server) !== origin)) {
        throw new Error('热更资源服务地址与构建参数 server 不一致');
    }
    if (!buildBundleOnly && !fs.existsSync(path.join(output, 'remote', 'game'))) {
        throw new Error('请先将 game 配置为远程资源包');
    }
    const { data } = createManifest(output, { origin, appVersion: version, minClientVersion: version });
    const file = manifestPath(output);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    console.log(`[${plugin}] game @ ${data.game.version} 已生成 ${file}`);
}

module.exports = { afterBuild, bundlePlatforms };
