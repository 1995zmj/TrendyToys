const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');

// 共享同一份资源清单与注册逻辑，仅替换引擎、页面组件和 Oops。
function readScript(name) {
    const source = readFileSync(join(__dirname, '../assets/script/game/ui/', name + '.ts'), 'utf8')
        .replace(/\r\n/g, '\n')
        .replace(/^(?:import .*|export \{.*\} from .*);$/gm, '')
        .replace(/^export /gm, '');
    return stripTypeScriptTypes(source, { mode: 'transform' });
}
const code = readScript('Pages');
const configCode = readScript('UIAssets') + '\n' + readScript('UIConfig');
function setup({ cached = [], loaded = true, opened = true, initialize = () => true } = {}) {
    const calls = [], active = new Set();
    class View { onAdded(data) { calls.push(['init', data]); return initialize(data); } }
    const definitions = vm.createContext({ Component: class {},
        LayerType: { UI: 'LayerUI', PopUp: 'LayerPopUp' },
        LoginView: class extends View {}, HotUpdateView: class extends View {},
        HomeView: class extends View {}, CommonDialog: class extends View {}, PointsView: class extends View {},
        ExchangeView: class extends View {},
    });
    vm.runInContext(configCode + '\nglobalThis.configs = UIConfigData;', definitions);
    const configs = definitions.configs;
    const node = { getComponent: () => null, addComponent: View => new View() };
    const context = vm.createContext({
        Prefab: class {},
        oops: {
            res: {
                getBundle: () => ({ get: path => cached.includes(path) ? {} : null }),
                load: async (bundle, path) => {
                    calls.push(['load', bundle, path]);
                    return typeof loaded === 'function' ? loaded(path) : loaded;
                },
            },
            gui: {
                init: data => calls.push(['initGui', data]),
                has: id => active.has(id),
                open: async (id, params) => { calls.push(['open', id, params.data]); if (opened) active.add(id); return opened ? node : null; },
                remove: id => { calls.push(['remove', id]); active.delete(id); },
            },
        },
    });
    vm.runInContext(code + '\nglobalThis.Pages = Pages;', context);
    context.Pages.init(configs);
    return { Pages: context.Pages, calls, configs, node, requiredGamePrefabs: definitions.requiredGamePrefabs };
}

test('从同一条配置加载资源、挂载正确 View 并传入数据', async () => {
    const { Pages, calls, configs } = setup();
    assert.equal(calls[0][0], 'initGui');
    assert.equal(calls[0][1], configs);
    for (const id of [1, 2, 3, 4, 5, 6]) {
        const data = { id };
        const page = await Pages.open(id, data);
        assert.ok(page instanceof configs[id].view);
        assert.equal(calls.at(-1)[1], data);
        await assert.rejects(Pages.open(id, data), /已打开/);
        Pages.close(id);
    }
    assert.ok(calls.some(call => call.join('/') === 'load/resources/ui/hotupdate/hotupdate'));
    assert.ok(calls.some(call => call.join('/') === 'load/game/ui/points/points'));
    assert.ok(calls.some(call => call.join('/') === 'load/game/ui/exchange/exchange'));
    assert.equal(configs[6].view.name, 'ExchangeView');
    const mask = calls.findIndex(call => call[2] === 'common/prefab/mask');
    const popup = calls.findIndex(call => call[0] === 'open' && call[1] === 4);
    assert.ok(mask >= 0 && mask < popup);
});

test('直接使用 Oops 已预载的界面资源，只补齐未缓存的遮罩', async () => {
    const { Pages, calls } = setup({ cached: ['ui/shared/dialog/CommonDialog'] });
    await Pages.open(4);
    assert.deepEqual(calls.filter(([action]) => action === 'load'), [['load', 'game', 'common/prefab/mask']]);
});

test('热更验收清单覆盖 game 必需页面、弹窗遮罩和大厅子页，不包含首包启动页和旧包缺少的兑换页', () => {
    const { configs, requiredGamePrefabs } = setup();
    const paths = requiredGamePrefabs();
    const expected = new Set(['common/prefab/mask', 'ui/shared/wish/WishStage', 'portraits/PortraitScene']);
    for (const config of Object.values(configs)) {
        if (config.bundle === 'game' && config.prefab !== 'ui/exchange/exchange') {
            expected.add(config.prefab);
            for (const path of config.preload ?? []) expected.add(path);
        }
    }
    assert.deepEqual(new Set(paths), expected);
    assert.equal(paths.length, expected.size);
});

test('预加载时关闭页面，加载返回后不再打开，并允许重新请求', async () => {
    const { Pages, calls } = setup();
    const pending = Pages.open(1);
    Pages.close(1);
    await assert.rejects(pending, /已取消/);
    assert.ok(!calls.some(([action]) => action === 'open' || action === 'remove'));
    await Pages.open(1);
    Pages.close(1);
    assert.deepEqual(calls.at(-1), ['remove', 1]);
});

test('初始化期间关闭，初始化完成后只清理一次', async () => {
    let finish, started;
    const initializing = new Promise(resolve => { started = resolve; });
    const { Pages, calls } = setup({ initialize: () => new Promise(resolve => {
        finish = resolve;
        started();
    }) });
    const pending = Pages.open(3);
    await initializing;
    Pages.close(3);
    finish(true);
    await assert.rejects(pending, /已取消/);
    assert.deepEqual(calls.filter(([action]) => action === 'remove'), [['remove', 3]]);
});

test('缺少资源时不打开，失败后可以再次尝试', async () => {
    const { Pages, calls } = setup({ loaded: false });
    await assert.rejects(Pages.open(1), /无法加载页面资源/);
    await assert.rejects(Pages.open(1), /无法加载页面资源/);
    assert.equal(calls.filter(call => call[0] === 'open').length, 0);
});

test('公共弹窗缺少遮罩时不进入 Oops 打开流程', async () => {
    const { Pages, calls } = setup({ loaded: path => path !== 'common/prefab/mask' });
    await assert.rejects(Pages.open(4), /common\/prefab\/mask/);
    assert.ok(!calls.some(([action]) => action === 'open'));
});

test('未取得根节点时报告打开失败', async () => {
    const { Pages } = setup({ opened: false });
    await assert.rejects(Pages.open(1), /无法打开页面/);
});

test('同步或异步初始化异常只移除目标页面并保留原异常', async () => {
    for (const asyncFailure of [false, true]) {
        const error = new Error('绑定失败');
        const { Pages, calls } = setup({ initialize: () => {
            if (asyncFailure) return Promise.reject(error);
            throw error;
        } });
        await assert.rejects(Pages.open(3), actual => actual === error);
        assert.deepEqual(calls.filter(call => call[0] === 'remove'), [['remove', 3]]);
    }
});

test('onAdded 返回 false 时清理页面并报告失败', async () => {
    const { Pages, calls } = setup({ initialize: () => false });
    await assert.rejects(Pages.open(1), /页面初始化失败/);
    assert.deepEqual(calls.at(-1), ['remove', 1]);
});

test('等待异步初始化，阻止并发重复打开', async () => {
    let finish;
    const ready = new Promise(resolve => { finish = resolve; });
    let initialized = false;
    const { Pages, calls } = setup({ initialize: async () => { await ready; initialized = true; return true; } });
    const pending = Pages.open(1);
    await assert.rejects(Pages.open(1), /已打开或正在打开/);
    assert.equal(initialized, false);
    finish();
    await pending;
    assert.equal(initialized, true);
    Pages.close(1);
    assert.deepEqual(calls.at(-1), ['remove', 1]);
});

test('预制体自带和缓存的组件已经过 Oops 生命周期，不再次初始化', async () => {
    const { Pages, calls, node } = setup();
    const existing = { onAdded: () => assert.fail('重复初始化') };
    node.getComponent = () => existing;
    assert.equal(await Pages.open(1), existing);
    assert.equal(await Pages.open(4, { title: '提示', content: '内容' }), existing);
    assert.equal(calls.filter(call => call[0] === 'init').length, 0);
});

test('公共弹窗预挂 View，热更新、登录、大厅、积分和兑换的根节点只预挂各自的绑定组件', () => {
    const { configs } = setup();
    const { compressUuid } = require('./prefab-builder');
    const script = name => {
        const file = join(__dirname, '../assets/script/game', name + '.ts.meta');
        return compressUuid(JSON.parse(readFileSync(file, 'utf8')).uuid);
    };
    const expected = {
        CommonDialog: [script('ui/CommonDialog')],
        LoginView: [script('bindings/LoginBinding')],
        HomeView: [script('bindings/HomeBinding')],
        PointsView: [script('bindings/PointsBinding')],
        ExchangeView: [script('bindings/ExchangeBinding')],
        HotUpdateView: [script('bindings/HotUpdateBinding')],
    };
    for (const config of Object.values(configs)) {
        const base = config.bundle === 'resources' ? 'resources' : 'bundle/' + config.bundle;
        const data = JSON.parse(readFileSync(join(__dirname, '../assets', base, config.prefab + '.prefab'), 'utf8'));
        const root = data[data[0].data.__id__];
        const components = root._components.map(ref => data[ref.__id__]);
        const scripts = components.map(c => c.__type__).filter(type => !type.startsWith('cc.'));
        assert.deepEqual(scripts, expected[config.view.name], config.prefab);
    }
});
