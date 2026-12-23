const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const requireClient = require('./require-client.cjs');
const { NetworkManager } = requireClient('network/NetworkManager');

// 走真实的网络入口、清单校验和启动流程，只替换 Oops 与平台宿主。
const sources = ['GameEnvironment', 'config/TableWishRole', 'config/TableWishSkin', 'config/TableWishScene',
    'config/TableWishPool', 'config/TableWishReward', 'config/TablePointsExchange', 'game/PointsExchange', 'game/GameTables',
    'game/ui/UIAssets', 'hotupdate/HotUpdateTypes', 'hotupdate/RemoteVersion',
    'hotupdate/RemoteBundleUpdater', 'hotupdate/HotUpdateManager'];
const source = sources.map(file => readFileSync(join(__dirname, '../assets/script', file + '.ts'), 'utf8')
    .replace(/^import [^;]+;\r?\n/gm, '').replace(/^export /gm, '')).join('\n');
const script = new vm.Script(stripTypeScriptTypes(source, { mode: 'transform' })
    + '\nglobalThis.manager = new HotUpdateManager(new NetworkManager(null, "", 8000, { resources: oops.res }));');

const latest = { game: { version: 'B' } };
const tables = ['WishRole', 'WishSkin', 'WishScene', 'WishPool', 'WishReward'];
function setup({ manifests = [latest], cached = 'A', bundled = 'original', preview = false, config = {}, bundleConfig = () => ({}),
    confirm, update, failBundle,
    login = async () => {}, missing = {}, failDir = {}, failStorage = '', loadTable = version => ({ version }) } = {}) {
    const events = [], bundleCalls = [], dirCalls = [], versions = [], progress = [];
    const tableCalls = [], retries = [], requests = [], delays = [];
    const cache = new Map([['Language', {}], ['WishRole', { version: 'stale' }]]);
    let request = 0, current;
    const view = {
        reset() {}, setText() {}, setProgress(ratio) { progress.push(ratio); },
        async confirmUpdate({ version }) { events.push('confirm ' + version); return confirm?.(version); },
        setRetry(message, reason = 'resource') { events.push('retry ' + reason); },
        async waitRetry() {
            retries.push({ bundle: context.oops.res.defaultBundleName, cached: [...cache.keys()] });
            if (request >= manifests.length) throw new Error('unexpected retry: ' + events.join(', '));
        },
    };
    const context = vm.createContext({
        PREVIEW: preview, DEBUG: true, URL, Prefab: class {}, AudioClip: class {}, sys: { isNative: false },
        Pages: { open: async () => view, close: () => events.push('close') },
        assetManager: { downloader: { bundleVers: { game: bundled } } },
        JsonUtil: {
            get(name) { return cache.get(name); },
            release(name) { cache.delete(name); },
            async load(name) {
                if (cache.has(name)) return cache.get(name);
                tableCalls.push([context.oops.res.defaultBundleName, current, name]);
                const data = await loadTable(current, name);
                if (data != null) cache.set(name, data);
                return data;
            },
        },
        platform: { update: update ?? { listen() {}, applyIfReady: () => false, supported: false } },
        TimeUtil: { async sleep(ms) { delays.push(ms); } },
        NetworkManager,
        oops: {
            log: { logConfig(version) { versions.push(version); } },
            config: { game: { version: '1.0', data: {
                hotUpdate: { enabled: true, versionUrl: 'https://cdn.test/version.json', retry: 0, ...config },
            } } },
            storage: {
                get() {
                    events.push('read');
                    if (failStorage === 'read') throw new Error('storage unavailable');
                    return cached;
                },
                set(key, version) {
                    events.push('write ' + version);
                    if (failStorage === 'write') throw new Error('storage full');
                    cached = version;
                },
            },
            res: {
                defaultBundleName: 'resources',
                async loadRemote(url, options) {
                    requests.push([url, options]);
                    if (!url.includes('version.json')) {
                        events.push('check ' + url);
                        return { json: bundleConfig(url) };
                    }
                    events.push('manifest');
                    const json = manifests[request++];
                    if (json === null) throw null; // Oops ResLoader 加载失败时 reject(null)
                    return { json };
                },
                removeBundle(name) { bundleCalls.push('remove ' + name); },
                getBundle() { return { getInfoWithPath(path) { return missing[current] !== path; } }; },
                async loadBundle(name, options) {
                    bundleCalls.push('load ' + name);
                    current = options?.version ?? 'local';
                    events.push('load ' + current);
                    if (current === failBundle) return null;
                    return this.getBundle(name);
                },
                loadDir(name, path, type, onProgress, done) {
                    dirCalls.push([current, path]);
                    if (failDir[current] === path) return done(new Error('missing resource in ' + path));
                    onProgress(1, 1);
                    done(null);
                },
            },
        },
    });
    script.runInContext(context);
    const run = () => context.manager.run(async () => {
        events.push('login ' + current);
        await login(current, cache);
    });
    return { events, bundleCalls, dirCalls, versions, progress, tableCalls, cache, retries, requests, delays, run,
        pointsExchange: context.pointsExchange, version: () => cached };
}

test('清单和配置都走 Oops 远程 JSON，禁用额外缓存、引擎重试和鉴权', async () => {
    const app = setup({
        config: { versionUrl: 'https://cdn.test/version.json?env=test', timeout: 2300, retry: 2 },
        manifests: [null, null, { game: { version: 'B', baseUrl: 'https://assets.test/game/' } }],
    });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.delays, [400, 800]);
    assert.equal(app.requests.length, 4);
    const options = xhrTimeout => ({
        ext: '.json', xhrTimeout, maxRetryCount: 0,
        reloadAsset: true, reload: true, cacheAsset: false, cacheEnabled: false,
    });
    for (const [url, opts] of app.requests.slice(0, 3)) {
        assert.match(url, /^https:\/\/cdn\.test\/version\.json\?env=test&t=\d+$/);
        assert.deepEqual(opts, options(2300));
    }
    assert.deepEqual(app.requests[3], ['https://assets.test/game/config.B.json', options(5000)]);
});

test('Web 同源清单使用实际站点和端口预检 game 版本，不回落旧地址', async () => {
    for (const origin of ['http://127.0.0.1:18183', 'https://test.example.com']) {
        const app = setup({
            config: { versionUrl: origin + '/trendytoys/version.json' },
            manifests: [{ game: { version: 'B', baseUrl: '/trendytoys/remote/game/' } }],
        });
        assert.equal(await app.run(), true);
        assert.equal(app.requests[1][0], origin + '/trendytoys/remote/game/config.B.json');
    }
});

test('Oops 未返回有效的配置时跳过目标包，并校验上次可用版本后回退', async () => {
    const app = setup({
        manifests: [{ game: { version: 'B', baseUrl: 'https://cdn.test/game' } }],
        bundleConfig: url => url.endsWith('config.B.json') ? [] : {},
    });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.versions, ['A']);
    assert.equal(app.version(), 'A');
    assert.equal(app.requests.length, 3);
});

test('Oops 宿主无回调时超时，不从游戏接口重发或打印 CDN 地址', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const logs = [];
    let attempts = 0;
    const net = new NetworkManager(null, '', 8000, {
        resources: { loadRemote() { attempts++; return new Promise(() => {}); } },
        log: line => logs.push(line),
    });
    const pending = net.loadRemoteJson('https://assets.test/version.json?signature=secret', 5000);
    t.mock.timers.tick(5000);
    await assert.rejects(pending, { kind: 'transport', code: 'TIMEOUT' });
    await assert.rejects(net.loadRemoteJson('file:///local.json'), { kind: 'config', code: 'INVALID_URL' });
    assert.equal(attempts, 1);
    assert.doesNotMatch(logs.join(' '), /assets\.test|secret|local\.json/);
});

test('已安装的 Oops ResLoader 远程下载、旧包释放和分包失败行为与启动流程兼容', async t => {
    const file = join(__dirname, '../extensions/oops-plugin-framework/assets/core/common/loader/ResLoader.ts');
    if (!existsSync(file)) return t.skip('未安装 Oops 插件');
    const loader = readFileSync(file, 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
    const calls = [];
    const old = { name: 'game', releaseAll() { calls.push('release'); } };
    const resources = vm.runInNewContext(stripTypeScriptTypes(loader, { mode: 'transform' }) + '\nresLoader', {
        assetManager: {
            bundles: new Map([['game', old]]),
            removeBundle(bundle) { calls.push('remove ' + bundle.name); },
            loadRemote(url, options, done) {
                calls.push([url, options.ext]);
                if (calls.length === 1) done(null, { json: latest });
                else done(new Error('download failed'));
            },
            loadBundle(name, options, done) { done(new Error('bundle failed')); },
        },
    });
    const net = new NetworkManager(null, '', 8000, { resources });
    const url = 'https://cdn.test/version.json?t=1';
    assert.deepEqual(await net.loadRemoteJson(url), latest);
    await assert.rejects(net.loadRemoteJson(url), { kind: 'transport', code: 'NETWORK_ERROR' });
    assert.deepEqual(calls, [[url, '.json'], [url, '.json']]);
    resources.removeBundle('game');
    assert.deepEqual(calls.slice(2), ['release', 'remove game']);
    assert.equal(await resources.loadBundle('game', { version: 'B' }), null);
});

test('Oops 返回空分包时直接回退，避免 loadDir 隐式加载随包版本', async () => {
    const app = setup({ failBundle: 'B' });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.bundleCalls, ['remove game', 'load game', 'remove game', 'load game']);
    assert.deepEqual(app.dirCalls, [['A', 'ui'], ['A', 'audio']]);
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'load A', 'login A', 'close']);
    assert.equal(app.version(), 'A');
});

test('默认包与远端包切为 game 后加载祈愿和积分兑换表，允许空场景和空清单', async () => {
    for (const preview of [false, true]) {
        const app = setup({ preview,
            loadTable: (version, name) => ['WishScene', 'PointsExchange'].includes(name) ? {} : { version },
            login(version, cache) {
                assert.deepEqual(cache.get('WishRole'), { version });
                assert.deepEqual(cache.get('WishSkin'), { version });
                assert.deepEqual(cache.get('WishScene'), {});
                assert.deepEqual(cache.get('WishPool'), { version });
                assert.deepEqual(cache.get('WishReward'), { version });
                assert.deepEqual(cache.get('PointsExchange'), {});
            },
        });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.tableCalls, [...tables, 'PointsExchange'].map(name => ['game', preview ? 'local' : 'B', name]));
        assert.equal(app.pointsExchange().length, 0);
        assert.ok(app.cache.has('Language'));
    }
});

test('旧包缺少独立兑换页时仍可登录，不触发整包回退', async () => {
    const app = setup({ missing: { B: 'ui/exchange/exchange' } });
    assert.equal(await app.run(), true);
    assert.equal(app.version(), 'B');
    assert.deepEqual(app.bundleCalls, ['remove game', 'load game']);
});

test('读取当前包的积分兑换清单，回退到缺表的旧包后不再展示新包商品', async () => {
    const row = { itemId: 'gem', name: '星钻礼盒', quantity: 10, points: 60, enabled: 1 };
    let displayed;
    const app = setup({
        missing: { A: 'config/game/PointsExchange' },
        loadTable: (version, name) => name === 'PointsExchange' ? { 10: row, 20: { ...row, enabled: 0 } } : { version },
        login(version) {
            if (version === 'B') {
                displayed = app.pointsExchange();
                throw Error('模拟新包登录失败');
            }
        },
    });
    assert.equal(await app.run(), true);
    assert.equal(displayed.length, 1);
    assert.equal(displayed[0].name, row.name);
    assert.deepEqual(app.tableCalls.filter(call => call[2] === 'PointsExchange'), [['game', 'B', 'PointsExchange']]);
    assert.equal(app.cache.has('PointsExchange'), false);
    assert.equal(app.pointsExchange().length, 0);
});

test('缺表、空角色或空皮肤、下载异常时不提交目标包，重新读取回退包全部表', async () => {
    for (const [failed, value] of [['WishRole', {}], ['WishSkin', {}], ['WishPool', {}], ['WishReward', {}],
        ['WishScene', null], ['WishScene', []], ['WishSkin', new Error()]]) {
        const app = setup({ loadTable(version, name) {
            if (version !== 'B' || name !== failed) return { version };
            if (value instanceof Error) throw value;
            return value;
        } });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'load A', 'login A', 'close']);
        assert.deepEqual(tables.map(name => app.cache.get(name).version), tables.map(() => 'A'));
        assert.equal(app.version(), 'A');
    }
});

test('远端仍为缺表的旧版本，且没有不同的历史版本时尝试随包版本', async () => {
    for (const cached of ['', 'B']) {
        const app = setup({ cached, loadTable: version => version === 'B' ? null : { version } });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events.slice(-4), ['load B', 'load local', 'login local', 'close']);
        assert.equal(app.version(), cached);
    }
});

test('目标包和历史包配表都失败，等待重试期间还原默认包且无残留表', async () => {
    let fail = true;
    const app = setup({ manifests: [latest, latest], loadTable(version, name) {
        if (fail && name === 'WishScene') {
            if (version === 'A') fail = false;
            return null;
        }
        return { version };
    } });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.retries, [{ bundle: 'resources', cached: ['Language'] }]);
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'load A',
        'retry resource', 'manifest', 'read', 'load B', 'login B', 'write B', 'close']);
    assert.deepEqual(tables.map(name => app.cache.get(name).version), tables.map(() => 'B'));
});

test('已被整包版本或资源版本拦截后，超时不能放行，兼容清单可恢复', async () => {
    for (const blocked of [{ minClientVersion: '2.0' }, { game: { version: 'C', minClientVersion: '2.0' } }]) {
        const app = setup({ manifests: [blocked, null, latest] });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events, ['manifest', 'retry package', 'manifest', 'retry package',
            'manifest', 'read', 'confirm B', 'load B', 'login B', 'write B', 'close']);
    }
});

test('本地关闭热更或地址为空时跳过版本读写和预载，仍监听平台整包更新', async () => {
    for (const config of [{ enabled: false }, { versionUrl: '  ' }]) {
        const update = { listen() { app.events.push('listen'); } };
        const app = setup({ config, update });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events, ['listen', 'load local', 'login local', 'close']);
        assert.deepEqual(app.dirCalls, []);
    }
});

test('最低版本拦截时尝试平台整包更新，远端明确关闭后才恢复默认包', async () => {
    const update = {
        supported: true,
        listen() { app.events.push('listen'); },
        applyIfReady() { app.events.push('apply'); return false; },
    };
    const app = setup({ update, manifests: [{ minClientVersion: '1.1' }, { enabled: false, ...latest }] });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.events, ['listen', 'manifest', 'apply', 'retry package',
        'manifest', 'read', 'load local', 'login local', 'close']);
});

test('首次离线、清单无效或远端关闭时优先使用默认包，不改写历史记录', async () => {
    for (const manifest of [null, [], { enabled: false, ...latest }, { protocol: 999, ...latest },
        { game: { version: '../bad' } }, { game: { version: 'B', baseUrl: 123 } }]) {
        const app = setup({ manifests: [manifest] });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events, ['manifest', 'read', 'load local', 'login local', 'close']);
        assert.equal(app.version(), 'A');
    }
    const preview = setup({ preview: true });
    assert.equal(await preview.run(), true);
    assert.deepEqual(preview.events, ['load local', 'login local', 'close']);
});

test('新版本等待确认后才下载，重试时目标版本变化需再次确认', async () => {
    const pending = Promise.withResolvers();
    const app = setup({
        cached: '', manifests: [latest, { game: { version: 'C' } }], failBundle: 'B',
        confirm: version => version === 'B' ? pending.promise : undefined,
    });
    const run = app.run();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B']);
    assert.deepEqual(app.bundleCalls, []);
    pending.resolve();
    assert.equal(await run, true);
    assert.deepEqual(app.events.slice(3), ['load B', 'retry resource', 'manifest', 'read',
        'confirm C', 'load C', 'login C', 'write C', 'close']);
});

test('目标版本与历史版本或随包版本相同时跳过确认，仍按指定版本加载', async () => {
    for (const options of [{ cached: 'B' }, { bundled: 'B' }]) {
        const app = setup(options);
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events.slice(0, 4), ['manifest', 'read', 'load B', 'login B']);
    }
});

test('登录页绑定完成之前保留可用版本和启动页', async () => {
    const started = Promise.withResolvers();
    const binding = Promise.withResolvers();
    const app = setup({ login() { started.resolve(); return binding.promise; } });
    const run = app.run();
    await started.promise;
    assert.equal(app.version(), 'A');
    assert.equal(app.events.at(-1), 'login B');
    binding.resolve();
    assert.equal(await run, true);
    assert.equal(app.version(), 'B');
    assert.deepEqual(app.events.slice(-2), ['write B', 'close']);
});

test('新包登录页绑定失败，恢复上一版本，不提交问题版本', async () => {
    const app = setup({ login(version) { if (version === 'B') throw new Error('missing HUD'); } });
    assert.equal(await app.run(), true);
    assert.equal(app.version(), 'A');
    assert.deepEqual(app.bundleCalls, ['remove game', 'load game', 'remove game', 'load game']);
    assert.deepEqual(app.versions, ['B', 'A']);
    assert.deepEqual(tables.map(name => app.cache.get(name).version), tables.map(() => 'A'));
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'login B', 'load A', 'login A', 'close']);
});

test('界面预载失败会回退，音效预载失败仍完成进度并进入登录页', async () => {
    const ui = setup({ failDir: { B: 'ui' } });
    assert.equal(await ui.run(), true);
    assert.deepEqual(ui.events, ['manifest', 'read', 'confirm B', 'load B', 'load A', 'login A', 'close']);
    assert.equal(ui.version(), 'A');

    const audio = setup({ failDir: { B: 'audio' } });
    assert.equal(await audio.run(), true);
    assert.deepEqual(audio.events, ['manifest', 'read', 'confirm B', 'load B', 'login B', 'write B', 'close']);
    assert.equal(audio.progress.at(-1), 1);
    assert.equal(audio.version(), 'B');
});

test('缺少弹窗遮罩时拦截问题包，回退也校验资源配置', async () => {
    const app = setup({ manifests: [{ game: { version: 'B', baseUrl: 'https://cdn.test/game' } }],
        missing: { B: 'common/prefab/mask' } });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'check https://cdn.test/game/config.B.json',
        'load B', 'check https://cdn.test/game/config.A.json', 'load A', 'login A', 'close']);
});

test('目标包和回退包都失败时等待手动重试，重试同一版本不再询问', async () => {
    let failures = 2;
    const app = setup({ manifests: [latest, latest], login() { if (failures-- > 0) throw new Error('failed'); } });
    assert.equal(await app.run(), true);
    assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'login B', 'load A', 'login A',
        'retry login', 'manifest', 'read', 'load B', 'login B', 'write B', 'close']);
});

test('默认包离线加载失败时只恢复不同的有效历史版本', async () => {
    for (const cached of ['A', 'original', 'invalid/version']) {
        const app = setup({ manifests: [null, latest], cached, missing: { local: 'common/prefab/mask' } });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events.slice(0, 4), ['manifest', 'read', 'load local',
            cached === 'A' ? 'load A' : 'retry resource']);
    }
});

test('版本缓存读写异常不阻断登录，也不引发错误回退', async () => {
    for (const failStorage of ['read', 'write']) {
        const app = setup({ failStorage });
        assert.equal(await app.run(), true);
        assert.deepEqual(app.events, ['manifest', 'read', 'confirm B', 'load B', 'login B', 'write B', 'close']);
    }
});
