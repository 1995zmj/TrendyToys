const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');

// 执行真实入口，只替换 Cocos 和 Oops 边界。
const source = readFileSync(join(__dirname, '../assets/script/game/ui/Pages.ts'), 'utf8')
    .replace(/^import .*;\n/gm, '').replace('export class Pages', 'class Pages');
const code = stripTypeScriptTypes(source, { mode: 'transform' });
const configSource = readFileSync(join(__dirname, '../assets/script/game/ui/UIConfig.ts'), 'utf8')
    .replace(/^import .*;\n/gm, '').replace(/export /g, '');
const configCode = stripTypeScriptTypes(configSource, { mode: 'transform' });
function setup({ loaded = true, opened = true, initialize = () => true } = {}) {
    const calls = [], active = new Set();
    class View { onAdded(data) { calls.push(['init', data]); return initialize(data); } }
    const definitions = vm.createContext({ Component: class {},
        LayerType: { UI: 'LayerUI', PopUp: 'LayerPopUp' },
        LoginView: class extends View {}, HotUpdateView: class extends View {},
        HomeView: class extends View {}, CommonDialog: class extends View {},
    });
    vm.runInContext(configCode + '\nglobalThis.configs = UIConfigData; globalThis.ids = UIID;', definitions);
    const configs = definitions.configs, UIID = definitions.ids;
    const node = { getComponent: () => null, addComponent: View => new View() };
    const context = vm.createContext({
        UIID, Prefab: class {}, UIConfigData: configs,
        oops: {
            res: { load: async (bundle, path) => { calls.push(['load', bundle, path]); return loaded; } },
            gui: {
                has: id => active.has(id),
                open: async (id, params) => { calls.push(['open', id, params.data]); if (opened) active.add(id); return opened ? node : null; },
                remove: id => { calls.push(['remove', id]); active.delete(id); },
            },
        },
    });
    vm.runInContext(code + '\nglobalThis.Pages = Pages;', context);
    return { Pages: context.Pages, calls, configs, node };
}

test('从同一条配置加载资源、挂载正确 View 并传入数据', async () => {
    const { Pages, calls, configs } = setup();
    for (const id of [1, 2, 3, 4]) {
        const data = { id };
        const page = await Pages.open(id, data);
        assert.ok(page instanceof configs[id].view);
        assert.equal(calls.at(-1)[1], data);
        await assert.rejects(Pages.open(id, data), /已打开/);
        Pages.close(id);
    }
    assert.ok(calls.some(call => call.join('/') === 'load/resources/ui/hotupdate/hotupdate'));
    const mask = calls.findIndex(call => call[2] === 'common/prefab/mask');
    const popup = calls.findIndex(call => call[0] === 'open' && call[1] === 4);
    assert.ok(mask >= 0 && mask < popup);
});

test('缺少资源时不打开，失败后可以再次尝试', async () => {
    const { Pages, calls } = setup({ loaded: false });
    await assert.rejects(Pages.open(1), /无法加载页面资源/);
    await assert.rejects(Pages.open(1), /无法加载页面资源/);
    assert.equal(calls.filter(call => call[0] === 'open').length, 0);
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

test('缓存组件已经过 Oops 生命周期，不再次初始化', async () => {
    const { Pages, calls, node } = setup();
    const existing = { onAdded: () => assert.fail('重复初始化') };
    node.getComponent = () => existing;
    assert.equal(await Pages.open(1), existing);
    assert.equal(calls.filter(call => call[0] === 'init').length, 0);
});

test('设计导出的四个 Prefab 不直接挂载页面 View', () => {
    const { configs } = setup();
    for (const config of Object.values(configs)) {
        const base = config.bundle === 'resources' ? 'resources' : 'bundle/' + config.bundle;
        const data = JSON.parse(readFileSync(join(__dirname, '../assets', base, config.prefab + '.prefab'), 'utf8'));
        const root = data[data[0].data.__id__];
        const components = root._components.map(ref => data[ref.__id__]);
        assert.ok(components.every(component => component.__type__.startsWith('cc.')), config.prefab);
    }
});
