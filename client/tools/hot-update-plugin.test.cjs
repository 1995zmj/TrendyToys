'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const { afterBuild } = require('./oops-hot-update.cjs');
const { manifestPath } = require('./bundle-manifest.cjs');

const name = 'oops-plugin-hot-update';
const plugin = path.join(__dirname, '../extensions', name);
const installed = { skip: !fs.existsSync(plugin) && '需先运行 npm run init 安装 Oops 热更插件' };
const bundleConfig = require('../build-config/hotupdate-bundle.json');
const config = bundleConfig.packages[name];
const address = 'https://cdn.example.test/game-root/';
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
};

function fixture(t) {
    const root = fs.mkdtempSync(path.join(tmpdir(), 'oops hot update-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
    return root;
}

function options(platform, overrides = {}) {
    return { platform, packages: { [name]: { ...config, hotUpdateAddress: address, ...overrides } } };
}

function hooks() {
    const entry = json(path.join(plugin, 'package.json')).contributions.builder;
    const builder = require(path.join(plugin, entry));
    assert.equal(builder.assetHandlers, undefined);
    const { options, hooks } = builder.configs['*'];
    assert.equal(options.hotUpdateEnable.default, false);
    return require(path.resolve(plugin, path.dirname(entry), hooks));
}

function run(tool, ...args) {
    const result = spawnSync(process.execPath, [path.join(__dirname, tool), ...args], { encoding: 'utf8' });
    assert.ifError(result.error);
    return result;
}

test('单包配置声明 Creator 所需的基础包，只有 game 参与输出', () => {
    assert.equal(bundleConfig.buildMode, 'bundle');
    assert.equal(bundleConfig.buildBundleOnly, true);
    assert.equal(bundleConfig.md5Cache, true);
    assert.equal(config.hotUpdateEnable, true);
    const output = Object.fromEntries(bundleConfig.bundleConfigs.map(item => [item.name, item.output]));
    assert.deepEqual(output, { main: false, resources: false, internal: false, game: true });
});

test('未启用或平台不支持时跳过生成，地址冲突时拒绝生成', () => {
    afterBuild({ platform: 'web-mobile' });
    afterBuild(options('android', { hotUpdateEnable: false }));
    afterBuild({ ...options('android'), buildBundleOnly: true });
    afterBuild(options('unknown'));
    assert.throws(() => afterBuild({ ...options('web-mobile', { hotUpdateAddress: 'http://127.0.0.1' }),
        debug: false }, { dest: __dirname }), /HTTPS/);
    assert.throws(() => afterBuild({ ...options('wechatgame'), server: 'https://other.test' },
        { dest: __dirname }), /不一致/);
    assert.throws(() => afterBuild({ ...options('web-mobile'), server: address },
        { dest: __dirname }), /远程资源包/);
    for (const invalid of [{ hotUpdateVersion: '../x' }, { hotUpdateBuildNum: -2 },
        { hotUpdateAddress: 'file:///bad' }]) {
        assert.throws(() => afterBuild(options('android', invalid), { dest: __dirname }), /版本|地址/);
    }
});

test('Web 和小游戏使用 game 内容版本与大小，清单放在构建包外', async t => {
    const root = fixture(t);
    for (const platform of ['web-mobile', 'web-desktop', 'wechatgame', 'bytedance-mini-game']) {
        const output = path.join(root, platform);
        write(path.join(output, 'remote/game/config.012ab.json'), '{}');
        write(path.join(output, 'remote/game/import/file'), 'hello');
        write(path.join(output, 'main.js'), '// keep');
        const args = { ...options(platform), server: address.slice(0, -1) };
        const result = { paths: { output: output + path.sep } };
        if (installed.skip) afterBuild(args, result);
        else await hooks().onAfterBuild(args, result);
        const data = json(manifestPath(output));
        assert.equal(data.protocol, 1);
        assert.equal(data.appVersion, config.hotUpdateVersion);
        assert.deepEqual(data.game, { version: '012ab', size: 7, baseUrl: address + 'remote/game/',
            minClientVersion: config.hotUpdateVersion });
        assert.equal(fs.readFileSync(path.join(output, 'main.js'), 'utf8'), '// keep');
        assert.deepEqual(fs.readdirSync(output).sort(), ['main.js', 'remote']);
    }
});

test('Oops 原生钩子生成两份 manifest 和资源副本，保留启动脚本和历史版本', installed, async t => {
    const root = fixture(t);
    const previous = global.Editor;
    global.Editor = { Project: { path: root }, App: { version: '3.8.8' } };
    t.after(() => { if (previous) global.Editor = previous; else delete global.Editor; });
    for (const platform of ['android', 'ios']) {
        const output = path.join(root, 'build', platform);
        const dir = path.join(output, platform === 'android' ? 'data' : 'custom-data');
        const remote = path.join(root, 'oops_framework_remote', platform);
        write(path.join(remote, '1.0.0.1/keep'), 'history');
        write(path.join(dir, 'main.js'), '// keep');
        write(path.join(dir, 'src/index.js'), 'demo');
        write(path.join(dir, 'assets/文件.zip'), 'abc');
        write(path.join(dir, 'jsb-adapter/web-adapter.js'), 'adapter');
        const result = platform === 'android' ? { dest: output } : { paths: { dir, output } };
        await hooks().onAfterBuild(options(platform, { hotUpdateVersion: '1.2.3', hotUpdateBuildNum: 4 }), result);
        const project = json(path.join(remote, 'project.manifest'));
        const version = json(path.join(remote, 'version.manifest'));
        assert.equal(version.version, '1.2.3.4');
        assert.equal(version.packageUrl, address + platform + '/1.2.3.4');
        assert.equal(version.remoteManifestUrl, address + platform + '/project.manifest');
        assert.equal(version.remoteVersionUrl, address + platform + '/version.manifest');
        assert.equal(version.assets, undefined);
        assert.deepEqual(project, json(path.join(dir, 'project.manifest')));
        assert.deepEqual(project, json(path.join(remote, version.version, 'project.manifest')));
        assert.equal(project.assets[encodeURI('assets/文件.zip')].compressed, true);
        assert.equal(project.assets['src/index.js'].size, 4);
        assert.equal(fs.readFileSync(path.join(remote, version.version, 'src/index.js'), 'utf8'), 'demo');
        assert.equal(fs.readFileSync(path.join(dir, 'main.js'), 'utf8'), '// keep');
        assert.equal(fs.readFileSync(path.join(remote, '1.0.0.1/keep'), 'utf8'), 'history');
    }
});

test('用插件从现有构建生成配置，显式发布时核对版本，保留两个入口和旧资源', installed, t => {
    const root = fixture(t), build = path.join(root, 'bundle'), out = path.join(root, 'cdn');
    const dir = path.join(build, 'assets/game');
    write(path.join(dir, 'config.abc.json'), '{}');
    const generated = run('build-hotupdate.js', '--manifest', '--build', build, '--origin', address, '--app-version', '1.3.0');
    assert.equal(generated.status, 0, generated.stderr);
    assert.equal(fs.existsSync(out), false);
    const publish = (...extra) => run('publish-bundle.js', '--build', build, '--out', out, ...extra);
    write(path.join(out, 'game/config.old.json'), '{}');
    const published = publish('--from-build');
    assert.equal(published.status, 0, published.stderr);
    const data = json(path.join(out, 'version.json'));
    assert.equal(data.appVersion, '1.3.0');
    assert.equal(data.game.baseUrl, address + 'remote/game/');
    assert.deepEqual(data, json(manifestPath(build)));
    assert.deepEqual(data, json(path.join(out, 'trendytoys/version.json')));
    assert.ok(fs.existsSync(path.join(out, 'game/config.old.json')));
    fs.renameSync(path.join(dir, 'config.abc.json'), path.join(dir, 'config.xyz.json'));
    assert.equal(publish('--from-build').status, 1);
    assert.deepEqual(json(path.join(out, 'version.json')), data);
    assert.equal(fs.existsSync(path.join(out, 'game/config.xyz.json')), false);
    const legacy = publish('--origin', 'https://other.test/', '--min-client', '1.2.0');
    assert.equal(legacy.status, 0, legacy.stderr);
    const next = json(path.join(out, 'version.json'));
    assert.equal(next.game.version, 'xyz');
    assert.equal(next.game.minClientVersion, '1.2.0');
    assert.equal(next.game.baseUrl, 'https://other.test/remote/game/');
    write(path.join(dir, 'config.second.json'), '{}');
    const ambiguous = run('build-hotupdate.js', '--manifest', '--build', build);
    assert.equal(ambiguous.status, 1);
    assert.match(ambiguous.stderr, /多个资源版本/);
});
