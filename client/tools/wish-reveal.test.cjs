const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');
const { WishState, wishCost } = require('../assets/script/game/WishState.ts');

// 同一上下文运行抽取页面、动画和布局，只替换引擎节点、材质和音画输出。
const code = ['WishLayout', 'WishReveal', 'WishStage'].map(name => {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/^(?:import |const \{ ccclass, property \}|@ccclass).*$/gm, '')
        .replace(/^export /gm, '').replace(/@property(?:\(\w+\))? /g, '');
    return stripTypeScriptTypes(source, { mode: 'transform' });
}).join('\n');

function setup() {
    const nodes = new Map(), sounds = [], motions = [], dialogs = [];
    const layouts = ['landscape', 'portrait'];
    const viewport = { width: 1280, height: 720, safeWidth: 1280, safeHeight: 720 };
    function part(path) {
        const child = name => part(path ? path + '/' + name : name);
        if (!nodes.has(path)) nodes.set(path, {
            width: 1280, height: 720, getChildByName: child, getChildByPath: child,
            getComponent() { return this; }, addComponent() { return this; },
            setPosition(...xy) { this.xy = xy; }, setScale(...scale) { this.scale = scale; },
            setContentSize(w, h) { this.width = w; this.height = h; },
            destroy() { this.destroyed = true; },
        });
        return nodes.get(path);
    }
    const shared = Object.freeze({ clock: Object.freeze({ z: -0.85, w: 10 }) });
    const instance = {
        setProperty(name, value) { this[name] = { ...value }; },
    };
    const gate = part('WishGate');
    gate.customMaterial = shared;
    gate.getMaterialInstance = slot => slot === 0 && gate.parent ? instance : null;
    const stage = vm.runInNewContext(code + '\nnew WishStage()', {
        wishCost, layouts, readViewport: () => viewport, originalPosition: () => ({ x: 0, y: 0 }),
        BaseView: class { onDestroy() {} }, UITransform: class {}, UIOpacity: class {},
        Button: { Transition: {} }, Sprite: class {}, hex: () => ({ r: 255, g: 128, b: 0 }),
        Vec4: class { constructor(...args) { this.set(...args); } set(x, y, z, w) { Object.assign(this, { x, y, z, w }); } },
        instantiate: prefab => part(prefab.name),
        bindButton(node, click) { node.click = click; },
        playWishSound(name) { sounds.push(name); return () => sounds.push('stop ' + name); },
    });
    const trial = { guest: true, gem: 4000 };
    const skin = { id: '01', name: '星', color: '#ff8800', weight: 1, skeleton: 'a', skin: 'base', avatar: 'a',
        idle: 'idle', face: { x: 0, y: 0 }, bounds: { width: 600, height: 800, centerX: 0, centerY: 0 } };
    const state = new WishState(trial, [{ id: 'char1', name: '月', title: '月', story: '月', avatar: 'a', skins: [skin] }]);
    const node = part('');
    node.addChild = child => { child.parent = node; };
    node.parent = Object.assign(part('home'), { scale: { x: 1 }, position: { x: 0, y: 0 } });
    Object.assign(stage, {
        node, state, pool: state.rates, gatePrefab: { name: 'WishGate' }, part, label: part, actor: { node: part('Actor') },
        session: { trial, modal: { show: title => dialogs.push(title) } },
        portrait: { show: (_, animate) => motions.push(animate), dispose() {} },
    });
    for (const dir of layouts) stage.rails.set(dir + '/HUD/gacha/', { render() {}, clear() {} });
    return { stage, trial, state, part, viewport, sounds, motions, dialogs, shared, instance };
}

for (const count of [1, 10]) test(count + ' 抽只扣费入库一次，跳过或自然播放都只揭晓一次', () => {
    const { stage, trial, state, part, motions, sounds } = setup();
    stage.draw(count);
    stage.draw(10);
    assert.equal(state.owned('char1', '01'), count);
    assert.equal(trial.gem, 4000 - count * wishCost);
    assert.equal(stage.reveal.material.clock.w, count); // 十连抽到同一套皮肤仍然播放十连
    const skip = part('WishGate/Skip');
    skip.click(); // 防止抽取按钮的连点误跳过
    assert.equal(part('landscape/Results').active, false);
    assert.deepEqual(motions, [false]);
    if (count === 1) {
        stage.update(0.25);
        skip.click();
    } else {
        stage.update(1.84);
        assert.equal(part('landscape/Results').active, false);
        stage.update(0.02);
    }
    assert.equal(part('landscape/Results').active, true);
    skip.click();
    stage.update(5);
    stage.draw(1);
    assert.deepEqual(motions, [false, true]);
    assert.deepEqual(sounds, ['wish-rise', 'stop wish-rise', 'wish-bloom']);
    assert.equal(part('landscape/Results/reward/count').string, '× ' + count);
    assert.equal(part('landscape/Results').opacity, 255);
    assert.equal(part('WishGate').active, false);
    assert.equal(state.total, count);
    assert.equal(trial.gem, 4000 - count * wishCost);
});

test('开场中旋屏按安全区移动跳过提示，揭晓时刻不变', () => {
    const { stage, part, viewport, motions } = setup();
    stage.draw(10);
    stage.update(1);
    Object.assign(viewport, { width: 750, height: 1600, safeWidth: 750, safeHeight: 1500 });
    Object.assign(part('home/portrait'), { active: true, width: 750 });
    Object.assign(part('portrait'), { width: 750, height: 1334 });
    stage.node.parent.position = { x: 15, y: -30 };
    stage.fit();
    const hit = part('WishGate/Skip');
    assert.deepEqual([hit.width, hit.height], [750, 1600]);
    assert.deepEqual(part('WishGate').xy, [-15, 30]);
    assert.deepEqual(part('WishGate/Skip/hint').xy, [297, 656]);
    assert.equal(part('portrait/HUD').active, false);
    stage.update(0.84);
    assert.equal(part('portrait/Results').active, false);
    stage.update(0.02);
    assert.equal(part('portrait/Results').active, true);
    stage.update(1);
    assert.deepEqual(motions, [false, true]);
    assert.equal(part('WishGate').active, false);
});

test('离开取消过场并保留奖励，再进可重新抽取，切回祈愿时恢复结算面板', () => {
    const { stage, state, sounds, motions, part } = setup();
    stage.draw(1);
    stage.leaveStage();
    stage.update(5);
    assert.deepEqual(motions, [false]);
    assert.deepEqual(sounds, ['wish-rise', 'stop wish-rise']);
    assert.equal(state.total, 1);
    stage.show('gacha');
    stage.draw(10);
    stage.update(1.9);
    assert.equal(state.total, 11);
    assert.equal(part('landscape/Results').opacity, 0);
    stage.show('gacha');
    assert.equal(sounds.at(-1), 'stop wish-bloom');
    assert.equal(part('landscape/Results').opacity, 255);
    assert.deepEqual(part('landscape/Results/reward').scale, [1, 1, 1]);
});

test('重播只更新 Sprite 的材质实例，保留共享材质的预览值', () => {
    const { stage, part, shared, instance, sounds } = setup();
    stage.draw(1);
    assert.equal(instance.clock.w, 1);
    assert.equal(instance.prize.x, 1);
    stage.update(1);
    stage.show('gacha');
    stage.draw(10);
    assert.equal(instance.clock.w, 10);
    assert.equal(instance.clock.z, -1.85);
    assert.equal(part('WishGate').customMaterial, shared);
    assert.deepEqual(shared.clock, { z: -0.85, w: 10 });
    stage.onDestroy();
    assert.equal(sounds.at(-1), 'stop wish-rise');
});

test('非游客或星钻不足时不扣费、不开启动画', () => {
    const { stage, trial, dialogs, sounds, motions } = setup();
    trial.guest = false;
    stage.draw(1);
    assert.equal(trial.gem, 4000);
    trial.guest = true;
    trial.gem = wishCost;
    stage.draw(10);
    assert.deepEqual(dialogs, ['祈愿', '星钻不足']);
    assert.equal(trial.gem, wishCost);
    assert.deepEqual(sounds, []);
    assert.deepEqual(motions, []);
});

test('旧包缺少预制体、未绑定材质或取不到实例时直接显示本次奖励', () => {
    for (const missing of ['prefab', 'material', 'instance']) {
        const { stage, state, motions, sounds, part } = setup();
        if (missing === 'prefab') stage.gatePrefab = null;
        if (missing === 'material') part('WishGate').customMaterial = null;
        if (missing === 'instance') part('WishGate').getMaterialInstance = () => null;
        stage.draw(10);
        stage.update(5);
        assert.equal(state.total, 10);
        assert.deepEqual(motions, [true]);
        assert.deepEqual(sounds, ['wish-bloom']);
        assert.equal(part('landscape/Results').active, true);
        if (missing !== 'prefab') assert.equal(part('WishGate').destroyed, true);
    }
});
