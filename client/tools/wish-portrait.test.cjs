const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');
const bindings = require('./bindings/wish.cjs');
const { mockBinding } = require('./binding-test-helper.cjs');

// 执行实际页面与立绘逻辑，用手动完成的加载请求控制返回顺序。
function loadView(name, context, entry = name) {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '')
        .replace(/^const \{ ccclass, property \}.*\r?\n/gm, '').replace(/^@ccclass.*\r?\n/gm, '')
        .replace(/@property(?:\([^)]*\))? /g, '');
    const code = stripTypeScriptTypes(source, { mode: 'transform' });
    return vm.runInNewContext(code + '\n' + entry, context);
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const sp = { SkeletonData: class {} };
const WishPortrait = loadView('WishPortrait', { sp, console: { warn() {} } });
const reward = key => ({ skin: { skeleton: key, skin: 'default', idle: 'idle', motion: 'wave' } });

test('祈愿从 Oops 预载表读取角色，按资源目录加载立绘，缺表和加载错误可定位', async () => {
    const client = require('./require-client.cjs');
    const { TrialSession } = client('game/TrialSession');
    const { buildRoster } = client('game/wish/WishRoster');
    const tables = {};
    for (const name of ['WishRole', 'WishSkin', 'WishScene', 'WishPool', 'WishReward']) {
        tables[name] = JSON.parse(readFileSync(join(__dirname, '../assets/bundle/game/config/game', name + '.json'), 'utf8'));
    }
    const [role] = require('./wish-roster').readWishRoster();
    tables.WishRole[role.id].name = '预载表中的名字';
    const catalog = require('../assets/bundle/game/portraits/WishCatalog.json');
    const file = role.skins[0].skeleton;
    const WishAssets = loadView('WishAssets', {
        WishStageAsset: { bundle: 'game' },
        assetManager: { loadAny({ uuid }, done) {
            assert.equal(uuid, catalog.uuids[file]);
            done(new Error('离线'));
        } },
    });
    const wishTables = loadView('../GameTables', {
        ...Object.fromEntries(Object.keys(tables).map(TableName => ['Table' + TableName, { TableName }])),
        JsonUtil: { get: name => tables[name] }, buildRoster,
    }, 'wishTables');
    const events = [], buttons = new Set(), bound = new Set();
    const WishStage = loadView('WishStage', {
        ...bindings,
        BaseView: class {}, BlockInputEvents: class {}, Button: { Transition: {} },
        readViewport: () => undefined, applyLayout: (node, portrait) => events.push(['layout', node.path, stage.node.active, portrait]),
        WishRail: class {
            constructor(template, { arrows, symbols, alwaysArrows }) {
                assert.deepEqual(symbols.map(label => label.node.path), arrows.map(arrow => arrow.path + '/symbol'));
                events.push(['rail', template.path, ...arrows.map(arrow => arrow.path), !!alwaysArrows]);
            }
        },
        wishTables, WishAssets, WishPortrait, sp,
    });
    const stage = Object.assign(new WishStage(), {
        catalog: { json: catalog }, railsJson: '{}', node: { active: false, addComponent() {} },
        requireBinding(fields) {
            assert.ok(!bound.has(fields));
            bound.add(fields);
            return mockBinding(fields, path => ({ path }), (_type, node) => ({ node }));
        },
        button({ path }) { assert.ok(path && !buttons.has(path)); buttons.add(path); },
    });
    stage.bind({ trial: new TrialSession(true), player: { bindLabel: (key, label) => events.push([key, label.node.path]) } });
    assert.equal(bound.size, 3);
    assert.deepEqual(events, [
        ['layout', 'Layout', false, true], ['gem', 'Layout/HUD/gem/value'],
        ['rail', 'Layout/HUD/gacha/outfit', 'Layout/HUD/gacha/prev', 'Layout/HUD/gacha/next', false],
        ['rail', 'Layout/HUD/book/avatar', 'Layout/HUD/book/prev', 'Layout/HUD/book/next', false],
        ['rail', 'Layout/HUD/book/outfit', 'Layout/HUD/book/skin/prev', 'Layout/HUD/book/skin/next', true],
    ]);
    assert.ok(buttons.has('Layout/Results/done') && buttons.has('Layout/HUD/gacha/ten'));
    assert.equal(stage.state.characters[0].name, '预载表中的名字');
    await assert.rejects(stage.assets.acquire(file, sp.SkeletonData),
        error => error.message.includes(file) && error.message.includes('离线'));
    assert.equal(stage.state.pools[0].id, Object.keys(tables.WishPool)[0]);
    delete tables.WishReward;
    assert.throws(() => stage.bind({ trial: new TrialSession(true) }), /WishReward/);
    delete tables.WishScene;
    assert.throws(() => stage.bind({ trial: new TrialSession(true) }), /WishScene/);
});

function setup() {
    const loads = [];
    const assets = {
        acquire(file) {
            const { promise, resolve, reject } = Promise.withResolvers();
            const asset = {
                file, released: 0, decRef() { this.released++; },
                getRuntimeData: () => ({ findSkin: () => true, findAnimation: () => true }),
            };
            loads.push({ asset, finish: () => resolve(asset), reject });
            return promise;
        },
    };
    const actor = {
        node: {}, isValid: true, clips: [],
        setSkin() {}, setSlotsToSetupPose() {}, addAnimation() {},
        setAnimation(track, clip) { this.clips.push(clip); },
    };
    const status = { node: {} };
    const portrait = new WishPortrait(actor, status, assets);
    return { actor, status, portrait, assets, loads };
}

test('快速切换只同时加载两套立绘，空出名额时直接加载最后一次选择', async () => {
    const { portrait, actor, loads } = setup();
    for (let i = 1; i <= 13; i++) void portrait.show(reward(i), false);
    portrait.play();
    assert.equal(loads.length, 2);
    loads[1].finish();
    await flush();
    assert.deepEqual(loads.map(r => r.asset.file), [1, 2, 13]);
    loads[2].finish();
    await flush();
    loads[0].finish();
    await flush();
    assert.equal(actor.skeletonData, loads[2].asset);
    assert.deepEqual(actor.clips, ['idle', 'wave']);
    assert.deepEqual(loads.map(r => r.asset.released), [1, 1, 0]);
    portrait.dispose();
    assert.equal(loads[2].asset.released, 1);
});

test('切回在途皮肤复用请求并取消排队，失败后点击可重试', async () => {
    const { portrait, actor, status, loads } = setup();
    const first = reward('a');
    for (const item of [first, reward('b'), reward('c'), first]) void portrait.show(item, false);
    loads[1].finish();
    loads[0].reject(new Error('offline'));
    await flush();
    assert.equal(loads.length, 2);
    assert.match(status.string, /重试/);
    portrait.play();
    assert.equal(loads[2].asset.file, 'a');
    loads[2].finish();
    await flush();
    assert.deepEqual(actor.clips, ['idle', 'wave']);
    assert.equal(status.node.active, false);
});

test('离开后重新浏览同一皮肤，旧请求占用名额直到结束，返回后不能绑定', async () => {
    const { portrait, actor, loads } = setup();
    const same = reward('a');
    for (const item of [same, reward('b'), reward('c')]) void portrait.show(item, false);
    portrait.dispose();
    void portrait.show(same, false);
    assert.equal(loads.length, 2);
    loads[0].finish();
    await flush();
    assert.equal(actor.skeletonData, null);
    assert.equal(loads[2].asset.file, 'a');
    loads[2].finish();
    loads[1].finish();
    await flush();
    assert.equal(actor.skeletonData, loads[2].asset);
    assert.deepEqual(actor.clips, ['idle']);
    assert.deepEqual(loads.map(r => r.asset.released), [1, 1, 0]);
});

test('缓存淘汰最久未使用的立绘，退出后清空绑定和引用，重复清理安全', async () => {
    const { portrait, actor, loads } = setup();
    const first = reward('a');
    for (const item of [first, reward('b'), reward('c'), first, reward('d')]) {
        const job = portrait.show(item, false);
        loads.at(-1).finish();
        await job;
    }
    assert.deepEqual(loads.map(r => r.asset.released), [0, 1, 0, 0]);
    portrait.dispose();
    portrait.dispose();
    assert.equal(actor.skeletonData, null);
    assert.deepEqual(loads.map(r => r.asset.released), [1, 1, 1, 1]);
});

test('离开后旧场景不能覆盖同一皮肤的新加载，已打开的场景随页面释放', async () => {
    const { portrait, actor, loads, assets } = setup();
    let opened = 0, cleared = 0;
    const WishStage = loadView('WishStage', {
        BaseView: class {}, isValid: item => item.isValid,
        Prefab: class {}, WishTimelineScene: class {}, PortraitScene: class {},
        Node: { EventType: { NODE_DESTROYED: 'destroyed' } },
        instantiate: () => ({
            once(event, callback) { this.destroy = callback; },
            getComponent() { return { node: this, open() { opened++; } }; },
        }),
    });
    const stage = new WishStage();
    const label = {};
    Object.assign(stage, {
        isValid: true, portrait, ui: { actor }, assets, book: { sceneText: label }, fit() {},
        rails: { avatar: { clear() { cleared++; } } },
        node: { active: true, get activeInHierarchy() { return this.active; }, addChild() {} },
        focus: { character: { id: 'a' }, skin: { id: '01', scene: 'scene' } },
    });
    const stale = stage.openScene();
    void portrait.show(reward('a'), false);
    stage.leaveStage();
    assert.equal(cleared, 1);
    stage.node.active = true;
    const latest = stage.openScene();
    loads[0].finish();
    loads[1].finish();
    await stale;
    assert.equal(opened, 0);
    assert.equal(actor.skeletonData, null);
    assert.match(label.string, /加载中/);
    loads[2].finish();
    await latest;
    assert.equal(opened, 1);
    assert.equal(actor.paused, true);
    assert.deepEqual(loads.map(r => r.asset.released), [1, 1, 0]);
    stage.leaveStage();
    assert.equal(actor.paused, false);
    assert.deepEqual(loads.map(r => r.asset.released), [1, 1, 1]);
});

const engine = {
    ...require('../assets/script/game/ui/ViewNodes.ts'),
    Component: class {}, UITransform: class {}, Sprite: class {}, Label: class {}, hex: color => color,
};
const AdaptiveLayout = loadView('../ui/AdaptiveLayout', engine, 'AdaptiveLayout');

function adaptive(changes) {
    const layout = new AdaptiveLayout();
    layout.targets = changes.map(([node]) => node);
    layout.changesJson = JSON.stringify(changes.map(([, change]) => change));
    return layout;
}

function layoutNode(name, width = 750, height = 1334) {
    return {
        name, width, height, isValid: true, children: [], listeners: new Map(),
        get node() { return this; },
        position: { x: 0, y: 0, z: 0, clone() { return { ...this }; } },
        getComponent(type) { return type === AdaptiveLayout ? this.layout : type === engine.Label ? this.label : this; },
        getChildByName(key) { return this.children.find(child => child.name === key); },
        setPosition(x, y) {
            if (typeof x === 'object') ({ x, y } = x);
            Object.assign(this.position, { x, y });
            this.xy = [x, y];
        },
        get contentSize() { return { width: this.width, height: this.height }; },
        setContentSize(w, h) { if (typeof w === 'object') Object.assign(this, w); else { this.width = w; this.height = h; } },
        setScale(...args) { this.scale = args; },
        addComponent() { return {}; },
        on(event, handler) { assert.ok(!this.listeners.has(event)); this.listeners.set(event, handler); },
    };
}

test('横竖屏切换先于大厅适配也能保留安全区、全身欣赏、场景与结算状态', () => {
    const screen = { width: 1980, height: 1200 };
    const safe = { width: 1920, height: 1080 };
    const layout = loadView('../ui/ViewLayout', {
        ...engine, AdaptiveLayout, view: { getVisibleSize: () => screen },
        DeviceUtil: { getSafeAreaRect: () => {
            const x = screen.width / 2 + 15, y = screen.height / 2 - 30;
            return { ...safe, xMin: x-safe.width/2, xMax: x+safe.width/2,
                yMin: y-safe.height/2, yMax: y+safe.height/2, center: { x, y } };
        } },
    }, '({ applyLayout, originalPosition, readViewport })');
    const fitWishLayout = loadView('WishLayout', { ...engine, ...layout }, 'fitWishLayout');
    const WishStage = loadView('WishStage', { BaseView: class {}, fitWishLayout });
    const nodes = new Map();
    function part(path) {
        if (!nodes.has(path)) nodes.set(path, layoutNode(path));
        return nodes.get(path);
    }
    const root = part('root');
    root.getChildByName = root.getChildByPath = () => assert.fail('旋屏应直接使用绑定的布局');
    root.parent = {};
    const home = part('home/Layout'), page = part('Layout'), action = part('Layout/HUD/book/action');
    home.active = false;
    action.setPosition(-235, 210);
    home.layout = adaptive([[home, { size: [1920, 1080] }]]);
    page.layout = adaptive([[page, { size: [1280, 720] }], [action, { pos: [-305, -268] }]]);
    const stage = new WishStage();
    const sizes = [];
    Object.assign(stage, {
        node: root, page: 'book', session: { homeLayout: home }, rails: {},
        ui: { node: root, ...mockBinding(bindings.WishBinding, part) },
        book: mockBinding(bindings.WishBookBinding, part),
        results: mockBinding(bindings.WishResultBinding, part),
        focus: { skin: { scene: 'clip', face: { x: 0, y: 0 }, bounds: { width: 600, height: 1000, centerX: 0, centerY: 0 } } },
        scene: { resize(...args) { sizes.push(args); } },
    });
    stage.fit();
    assert.deepEqual(sizes[0], [1320, 800, -10, 20, 1280, 720]);
    assert.deepEqual(part('Actor').xy, [-309, 172]);
    assert.deepEqual(action.xy, [-391, -268]);
    assert.equal(part('Layout/HUD').active, true);
    assert.equal(root.scale[0], 1.5);
    screen.width = 780;
    safe.width = 750;
    screen.height = 1600;
    safe.height = 1500;
    stage.showArt(true);
    assert.deepEqual(sizes[1], [780, 1600, -15, 30, 750, 1500]);
    assert.deepEqual(action.xy, [-235, 210]);
    assert.equal(part('Layout/Restore').active, true);
    assert.equal(part('Layout/HUD').active, false);
    assert.equal(home.active, false);
    assert.equal(root.scale[0], 1);
    assert.equal(part('Actor').scale[0], 708 / 600);
    stage.page = 'gacha';
    stage.rewards = [{}];
    stage.showArt(false);
    assert.equal(part('Layout/Results').active, true);
    assert.equal(part('Layout/HUD').active, false);
    assert.equal(part('Layout/Restore').active, false);
    assert.equal(part('Layout/HUD/back').xy[1], 83);
});

test('头像末页旋屏从模板基准重新居中，同步副本和编号字号，保留选中、贴图和点击监听', async () => {
    const layout = loadView('../ui/ViewLayout', { ...engine, AdaptiveLayout }, '({ applyLayout, originalPosition })');
    const page = layoutNode('Layout');
    const row = layoutNode('gacha');
    row.addChild = node => row.children.push(node);
    const arrows = [layoutNode('prev'), layoutNode('next')], symbols = [{}, {}];
    function slot() {
        const node = layoutNode('outfit', 100, 100);
        node.parent = row;
        node.setPosition(0, -257);
        const code = layoutNode('code', 35, 25);
        code.setPosition(31, -37.5);
        code.label = { fontSize: 18, lineHeight: 25 };
        node.children.push(code, layoutNode('portrait', 90, 90), layoutNode('rim'),
            layoutNode('badge'), layoutNode('selected'));
        return node;
    }
    const template = slot();
    row.addChild(template);
    page.layout = adaptive([
        [template, { size: [76, 76], pos: [-361, -97] }],
        [template.getChildByName('code'), { size: [27, 20], pos: [23, -28], font: [14, 20] }],
        [template.getChildByName('portrait'), { size: [66, 66] }],
    ]);
    const WishRail = loadView('WishRail', { ...engine, ...layout, instantiate: slot, SpriteFrame: class {},
        Button: { Transition: {}, EventType: { CLICK: 'click' } }, Node: { EventType: { TOUCH_START: 'start', TOUCH_MOVE: 'move' } },
    });
    const selected = [], loaded = [];
    layout.applyLayout(page, true);
    const rail = new WishRail(template, { arrows, symbols }, { limit: 3, gap: 12 }, i => selected.push(i), {
        async acquire(file) { loaded.push(file); return { file, decRef() {} }; },
    });
    rail.render(5, 4, i => ({ code: String(i), image: 'skin'+i, color: '#ffffff' }));
    await flush();
    const [, copy, hidden] = rail.slots;
    const icon = copy.getChildByName('portrait'), code = copy.getChildByName('code');
    const frame = icon.spriteFrame;
    for (const tall of [true, false, true, false]) {
        layout.applyLayout(page, tall);
        rail.resize();
        rail.resize();
        assert.deepEqual(template.xy, tall ? [-56, -257] : [-405, -97]);
        assert.deepEqual(copy.xy, tall ? [56, -257] : [-317, -97]);
        assert.deepEqual([copy.width, hidden.height, icon.width], tall ? [100, 100, 90] : [76, 76, 66]);
        assert.deepEqual(code.xy, tall ? [31, -37.5] : [23, -28]);
        assert.deepEqual([code.label.fontSize, code.label.lineHeight], tall ? [18, 25] : [14, 20]);
        assert.equal(code.label.string, '4');
        assert.equal(icon.spriteFrame, frame);
        assert.equal(copy.getChildByName('selected').active, true);
        assert.equal(hidden.active, false);
    }
    assert.deepEqual(arrows.map(arrow => arrow.active), [true, false]);
    assert.deepEqual(symbols.map(symbol => symbol.color), ['#ffffff', '#ffffff']);
    copy.listeners.get('click')();
    arrows[0].listeners.get('click')();
    assert.deepEqual(selected, [4, 0]);
    assert.deepEqual(loaded, ['skin3', 'skin4']);
});
