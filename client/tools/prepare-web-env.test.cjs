'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const tool = path.join(__dirname, 'prepare-web-hot-update.js');
const local = 'http://127.0.0.1:8080/';
const cdn = 'https://cdn.example.com/trendytoys/';

function fixture(t, debug, server = cdn) {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'trendytoys-web-env-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
    const settings = path.join(dir, 'src/settings.526a.json');
    const config = path.join(dir, 'assets/resources/import/57/config.feb01.json');
    const localDir = path.join(dir, 'assets/game');
    const remoteDir = path.join(dir, 'remote/game');
    for (const folder of [path.dirname(settings), path.dirname(config), localDir]) {
        fs.mkdirSync(folder, { recursive: true });
    }
    fs.writeFileSync(path.join(localDir, 'config.321fe.json'), '{}');
    fs.writeFileSync(settings, JSON.stringify({
        engine: { debug }, assets: { server, bundleVers: { game: '321fe' }, remoteBundles: [] },
    }));
    // 对应 Creator 3.8.8 的合并 JsonAsset。内嵌 type 故意保留 dev。
    const data = [1, 0, 0, [['cc.JsonAsset', ['_name', 'json'], 1]], [[0, 0, 1, 3]], [[0, 'config', {
        type: 'dev', config: {
            dev: { hotUpdate: { versionUrl: local + 'trendytoys/version.json', enabled: true } },
            test: { hotUpdate: { versionUrl: '', enabled: true } },
            prod: { hotUpdate: { versionUrl: cdn + 'version.json', enabled: true } },
        },
    }]]];
    const save = () => fs.writeFileSync(config, JSON.stringify(data, null, 2));
    save();
    const read = file => fs.readFileSync(file, 'utf8');
    const run = args => {
        const result = spawnSync(process.execPath, [tool, '--build', dir, ...args], {
            windowsHide: true, encoding: 'utf8', timeout: 15000,
        });
        assert.ifError(result.error);
        return result;
    };
    return {
        groups: data[5][0][2].config, save, config,
        success(args, env, versionUrl, expectedServer) {
            const result = run(args);
            assert.equal(result.status, 0, result.stderr);
            data[5][0][2].config[env].hotUpdate.versionUrl = versionUrl;
            assert.deepEqual(JSON.parse(read(config)), data);
            const { assets } = JSON.parse(read(settings));
            assert.equal(assets.server, expectedServer);
            assert.deepEqual(assets.remoteBundles, ['game']);
            assert.ok(!fs.existsSync(localDir));
            assert.equal(read(path.join(remoteDir, 'config.321fe.json')), '{}');
        },
        failure(args, message) {
            const before = [read(settings), read(config)];
            const result = run(args);
            assert.equal(result.status, 1);
            assert.match(result.stderr, message);
            assert.deepEqual([read(settings), read(config)], before);
            assert.ok(fs.existsSync(localDir));
            assert.ok(!fs.existsSync(remoteDir));
        },
    };
}

test('调试包按构建设置或命令行的本机端口补全 test 版本地址，显式地址优先', t => {
    const build = fixture(t, true, local);
    build.success([], 'test', local + 'trendytoys/version.json', local);
    const other = 'http://localhost:8123/';
    build.success(['--server', other + 'remote/'], 'test', other + 'trendytoys/version.json', other);
    const explicit = 'https://test.example.com/v.json?tag=$1';
    build.success(['--version-url', explicit], 'test', explicit, other);
});

test('正式包只改 prod，保留其他环境和同包数据', t => {
    const build = fixture(t, false, local);
    const url = cdn + 'release.json';
    build.success(['--server', cdn, '--version-url', url], 'prod', url, cdn);
    build.success([], 'prod', url, cdn);
});

test('正式包拒绝缺失、非 HTTPS 或本机地址，失败不搬包也不改配置', t => {
    const build = fixture(t, false, '');
    build.failure([], /--server/);
    for (const url of [local, 'https://localhost/', 'https://[::1]/', 'http://cdn.example.com/']) {
        build.failure(['--server', url], /--server.*HTTPS/);
        build.failure(['--server', cdn, '--version-url', url], /--version-url.*HTTPS/);
    }
    build.groups.prod.hotUpdate.versionUrl = '';
    build.save();
    build.failure(['--server', cdn], /--version-url/);
});

test('缺少 engine.debug 或选中分组时不读取其他环境', t => {
    for (const debug of [undefined, 'false']) fixture(t, debug).failure([], /engine\.debug/);
    const build = fixture(t, true);
    delete build.groups.test.hotUpdate;
    build.save();
    build.failure(['--version-url', cdn + 'version.json'], /config\.test\.hotUpdate/);
});

test('调试包远程 CDN 不自动回落本机地址，多个配置文件不随机覆盖', t => {
    const build = fixture(t, true);
    build.failure([], /--version-url/);
    fs.copyFileSync(build.config, path.join(path.dirname(build.config), 'config.old.json'));
    build.failure(['--version-url', cdn + 'version.json'], /多份 config\.test\.hotUpdate/);
});
