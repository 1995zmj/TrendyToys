'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkBuild, throwError } = require('../extensions/trendy-environment/hooks');
const { config } = require('../assets/resources/config.json');

test('全量测试构建使用调试模式，单独打资源包不检查网关', () => {
    assert.equal(throwError, true);
    for (const name of ['web-mobile', 'bytedance-mini-game']) {
        assert.equal(checkBuild(require('../build-config/' + name + '.json'), config), 'test');
    }
    assert.equal(checkBuild(require('../build-config/hotupdate-bundle.json'), config), undefined);
    assert.throws(() => checkBuild({}, config), /debug/);
    assert.throws(() => checkBuild({ debug: 'false' }, config), /debug/);
});

test('正式包必须有独立的 HTTPS 网关，无需填写本机热更地址', () => {
    const groups = structuredClone(config);
    const release = { debug: false };
    for (const url of ['', 'http://prod.example.com', 'https://localhost/', 'https://127.0.0.1:9000',
        'https://[::1]/', groups.test.httpServer + '/', groups.test.httpServer.toUpperCase()]) {
        groups.prod.httpServer = url;
        assert.throws(() => checkBuild(release, groups), /httpServer|网关/);
    }
    groups.prod.httpServer = 'https://live.example.com/game-api';
    assert.equal(checkBuild(release, groups), 'prod');
    assert.throws(() => checkBuild({ ...release, server: 'http://127.0.0.1:8080/' }, groups), /server/);
    groups.prod.hotUpdate.versionUrl = 'https://test.example.com/version.json';
    groups.test.hotUpdate.versionUrl = groups.prod.hotUpdate.versionUrl;
    assert.throws(() => checkBuild(release, groups), /热更新/);
    groups.prod.hotUpdate.versionUrl = 'https://static.example.com/version.json?v=1';
    assert.equal(checkBuild(release, groups), 'prod');
});
