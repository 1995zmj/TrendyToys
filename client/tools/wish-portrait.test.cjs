const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');

// 执行实际页面与立绘逻辑，用手动完成的加载请求控制返回顺序。
function loadView(name, context, entry = name) {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '')
        .replace(/^const \{ ccclass, property \}.*\r?\n/gm, '').replace(/^@ccclass.*\r?\n/gm, '')
        .replace(/@property(?:\((?:JsonAsset|Prefab)\))? /g, '');
    const code = stripTypeScriptTypes(source, { mode: 'transform' });
    return vm.runInNewContext(code + '\n' + entry, context);
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const sp = { SkeletonData: class {} };
const WishPortrait = loadView('WishPortrait', { sp, console: { warn() {} } });
const reward = key => ({ skin: { skeleton: key, skin: 'default', idle: 'idle', motion: 'wave' } });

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
        BaseView: class {}, layouts: ['portrait', 'landscape'], isValid: item => item.isValid,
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
        isValid: true, portrait, actor, assets, label: () => label, fit() {},
        node: { active: true, get activeInHierarchy() { return this.active; }, addChild() {} },
        focus: { character: { id: 'a' }, skin: { id: '01', scene: 'scene' } },
    });
    stage.rails.set('avatar', { clear() { cleared++; } });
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

test('横竖屏切换按大厅缩放和安全区重排，原画、结算页和场景共用同一坐标系', () => {
    const screen = { width: 1920, height: 1080 };
    const safe = { width: 1920, height: 1080 };
    const layout = loadView('../ui/ViewLayout', {
        view: { getVisibleSize: () => screen },
        DeviceUtil: { getSafeAreaRect: () => ({
            ...safe, xMin: 0, yMin: 0, xMax: safe.width, yMax: safe.height,
            center: { x: safe.width / 2, y: safe.height / 2 },
        }) },
    }, '({ layouts, originalPosition, readViewport })');
    const fitWishLayout = loadView('WishLayout', {
        ...layout, hex: color => color, UITransform: class {}, Sprite: class {},
    }, 'fitWishLayout');
    const WishStage = loadView('WishStage', { BaseView: class {}, fitWishLayout });
    const nodes = new Map();
    function part(path) {
        if (!nodes.has(path)) nodes.set(path, {
            width: 1920, height: 1080,
            position: { clone: () => ({ x: 0, y: 0 }) },
            getComponent() { return this; },
            setPosition(...args) { this.xy = args; },
            setScale(...args) { this.scale = args; },
            setContentSize(...args) { this.size = args; },
        });
        return nodes.get(path);
    }
    const root = part('root');
    root.parent = { scale: { x: 1 }, position: { x: 15, y: -30 }, getChildByName: key => part('home/' + key) };
    Object.assign(part('landscape'), { width: 1280, height: 720 });
    Object.assign(part('portrait'), { width: 750, height: 1334 });
    Object.assign(part('home/portrait'), { width: 750, active: false });
    const stage = new WishStage();
    const sizes = [];
    Object.assign(stage, {
        node: root, part, page: 'book', actor: { node: part('Actor') },
        focus: { skin: { face: { x: 0, y: 0 }, bounds: { width: 600, height: 1000, centerX: 0, centerY: 0 } } },
        scene: { resize(...args) { sizes.push(args); } },
    });
    stage.fit();
    assert.deepEqual(sizes[0], [1280, 720, -10, 20, 1280, 720]);
    assert.deepEqual(part('Actor').xy, [-309, 172]);
    assert.equal(part('landscape/HUD').active, true);
    screen.width = safe.width = 750;
    screen.height = 1600;
    safe.height = 1500;
    part('home/portrait').active = true;
    stage.showArt(true);
    assert.deepEqual(sizes[1], [750, 1600, -15, 30, 750, 1500]);
    assert.equal(part('portrait/Restore').active, true);
    assert.equal(part('portrait/HUD').active, false);
    assert.equal(part('landscape').active, false);
    assert.equal(part('Actor').scale[0], 708 / 600);
    stage.page = 'gacha';
    stage.rewards = [{}];
    stage.showArt(false);
    assert.equal(part('portrait/Results').active, true);
    assert.equal(part('portrait/HUD').active, false);
    assert.equal(part('portrait/Restore').active, false);
    assert.equal(part('portrait/HUD/back').xy[1], 83);
});
