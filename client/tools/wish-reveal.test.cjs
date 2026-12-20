const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');
const { WishState } = require('../assets/script/game/WishState.ts');
const bindings = require('./bindings/wish.cjs');
const { mockBinding } = require('./binding-test-helper.cjs');

const { tables } = require('./wish-fixture.cjs');

// 同一上下文运行抽取页面、动画和布局，只替换引擎节点、材质和音画输出。
const code = ['../ui/ViewNodes', 'WishLayout', 'WishReveal', 'WishStage'].map(name => {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/^(?:import |const \{ ccclass, property \}|@ccclass).*$/gm, '')
        .replace(/^export /gm, '').replace(/@property(?:\(\w+\))? /g, '');
    return stripTypeScriptTypes(source, { mode: 'transform' });
}).join('\n');

function setup(session) {
    const nodes = new Map(), sounds = [], motions = [];
    const viewport = { width: 1280, height: 720, safeWidth: 1280, safeHeight: 720, x: 0, y: 0, portrait: false };
    function part(path) {
        assert.doesNotMatch(path, /(?:^|\/)(?:portrait|landscape)(?:\/|$)/);
        const child = name => part(path ? path + '/' + name : name);
        if (!nodes.has(path)) nodes.set(path, {
            get node() { return this; },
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
        ...bindings, WishState, wishTables: tables, WishAssets: class {}, BlockInputEvents: class {},
        WishPortrait: class { show(_, animate) { motions.push(animate); } dispose() {} },
        WishRail: class { render() {} clear() {} resize() {} },
        readViewport: () => viewport, originalPosition: () => ({ x: 0, y: 0 }),
        applyLayout(page, tall) {
            assert.ok(page === part('Layout') || page === part('home/Layout'));
            if (tall) page.setContentSize(750, 1334);
            else if (page === part('home/Layout')) page.setContentSize(1920, 1080);
            else page.setContentSize(1280, 720);
            return page;
        },
        BaseView: class {
            requireBinding(fields) { return { node: this.node, ...mockBinding(fields, part) }; }
            button(node, click) { assert.ok(!node.click); node.click = click; }
            onDestroy() {}
        },
        UITransform: class {}, UIOpacity: class {},
        Button: { Transition: {} }, Sprite: class {}, hex: () => ({ r: 255, g: 128, b: 0 }),
        Vec4: class { constructor(...args) { this.set(...args); } set(x, y, z, w) { Object.assign(this, { x, y, z, w }); } },
        instantiate: prefab => part(prefab.name),
        bindButton(node, click) { node.click = click; },
        playWishSound(name) { sounds.push(name); return () => sounds.push('stop ' + name); },
    });
    const node = part('');
    node.addChild = child => { child.parent = node; };
    node.parent = Object.assign(part('home'), { scale: { x: 1 }, position: { x: 0, y: 0 } });
    Object.assign(stage, { node, gatePrefab: { name: 'WishGate' },
        catalog: { json: { uuids: {} } }, railsJson: '{}' });
    stage.bind({ ...session, homeLayout: part('home/Layout'), leave: () => stage.leaveStage() });
    node.getChildByName = node.getChildByPath = path => assert.fail('静态节点应从预制体绑定读取 ' + path);
    function rotate(portrait) {
        Object.assign(viewport, portrait
            ? { width: 750, height: 1600, safeWidth: 750, safeHeight: 1500, x: 0, y: -30, portrait }
            : { width: 1280, height: 720, safeWidth: 1280, safeHeight: 720, x: 0, y: 0, portrait });
        stage.fit();
    }
    return { stage, state: stage.state, part, viewport, rotate, sounds, motions, shared, instance };
}

// 动画只读取订单和库存回包。用同一套皮肤的结算验证合并与十连效果。
async function revealStage() {
    const view = await accountStage();
    view.api.draw = async order => ({
        inventory: { coin: 321 - order.count * 32, a01: order.count },
        result: { ...order, pity_after: 0, new_skin_ids: ['a01'], rewards: Array(order.count).fill('a01') },
    });
    return view;
}

for (const count of [1, 10]) test(count + ' 抽只扣费入库一次，跳过或自然播放都只揭晓一次', async () => {
    const { stage, player, calls, part, motions, sounds } = await revealStage();
    part(count === 1 ? 'Layout/HUD/gacha/single' : 'Layout/HUD/gacha/ten').click();
    part('Layout/HUD/gacha/ten').click();
    await flush();
    assert.equal(player.account.a01, count);
    assert.equal(player.account.coin, 321 - count * 32);
    assert.equal(stage.reveal.material.clock.w, count); // 十连抽到同一套皮肤仍然播放十连
    const skip = part('WishGate/Skip');
    skip.click(); // 防止抽取按钮的连点误跳过
    assert.equal(part('Layout/Results').active, false);
    assert.deepEqual(motions, [false]);
    if (count === 1) {
        stage.update(0.25);
        skip.click();
    } else {
        stage.update(1.84);
        assert.equal(part('Layout/Results').active, false);
        stage.update(0.02);
    }
    assert.equal(part('Layout/Results').active, true);
    skip.click();
    stage.update(5);
    stage.draw(1);
    assert.deepEqual(motions, [false, true]);
    assert.deepEqual(sounds, ['wish-rise', 'stop wish-rise', 'wish-bloom']);
    assert.equal(part('Layout/Results/reward/count').string, '× ' + count);
    assert.equal(part('Layout/Results').opacity, 255);
    assert.equal(part('WishGate').active, false);
    assert.equal(calls.length, 1);
    assert.equal(player.account.coin, 321 - count * 32);
});

test('开场中旋屏按安全区移动跳过提示，揭晓时刻不变', async () => {
    const { stage, part, rotate, motions } = await revealStage();
    stage.draw(10);
    await flush();
    stage.update(1);
    const panel = part('Layout/Results');
    const gate = stage.reveal;
    rotate(true);
    const hit = part('WishGate/Skip');
    assert.deepEqual([hit.width, hit.height], [750, 1600]);
    assert.deepEqual(part('WishGate').xy, [-0, 30]);
    assert.deepEqual(part('WishGate/Skip/hint').xy, [282, 656]);
    assert.equal(part('Layout/HUD').active, false);
    stage.update(0.84);
    assert.equal(part('Layout/Results').active, false);
    stage.update(0.02);
    assert.equal(part('Layout/Results').active, true);
    stage.update(0.3);
    const faded = panel.opacity;
    assert.ok(faded > 0 && faded < 255);
    rotate(false);
    assert.equal(stage.reveal, gate);
    assert.equal(panel.opacity, faded);
    assert.deepEqual([hit.width, hit.height], [1280, 720]);
    stage.update(1);
    assert.deepEqual(motions, [false, true]);
    assert.equal(part('WishGate').active, false);
});

test('离开取消过场并保留奖励，再进可重新抽取，切回祈愿时恢复结算面板', async () => {
    const { stage, calls, player, sounds, motions, part } = await revealStage();
    stage.draw(1);
    await flush();
    stage.leaveStage();
    stage.update(5);
    assert.deepEqual(motions, [false]);
    assert.deepEqual(sounds, ['wish-rise', 'stop wish-rise']);
    assert.equal(player.account.a01, 1);
    stage.show('gacha');
    await flush();
    stage.draw(10);
    await flush();
    stage.update(1.9);
    assert.deepEqual(calls.map(call => call.count), [1, 10]);
    assert.equal(part('Layout/Results').opacity, 0);
    stage.show('gacha');
    await flush();
    assert.equal(sounds.at(-1), 'stop wish-bloom');
    assert.equal(part('Layout/Results').opacity, 255);
    assert.deepEqual(part('Layout/Results/reward').scale, [1, 1, 1]);
});

test('重播只更新 Sprite 的材质实例，保留共享材质的预览值', async () => {
    const { stage, part, shared, instance, sounds } = await revealStage();
    stage.draw(1);
    await flush();
    assert.equal(instance.clock.w, 1);
    assert.equal(instance.prize.x, 1);
    stage.update(1);
    stage.show('gacha');
    await flush();
    stage.draw(10);
    await flush();
    assert.equal(instance.clock.w, 10);
    assert.equal(instance.clock.z, -1.85);
    assert.equal(part('WishGate').customMaterial, shared);
    assert.deepEqual(shared.clock, { z: -0.85, w: 10 });
    stage.onDestroy();
    assert.equal(sounds.at(-1), 'stop wish-rise');
});

const flush = () => new Promise(resolve => setImmediate(resolve));
async function accountStage() {
    const requireClient = require('./require-client.cjs');
    const { AccountWish } = requireClient('game/wish/AccountWish');
    const { WishApiError } = requireClient('game/wish/WishApi');
    const { SafeStorage } = requireClient('SafeStorage');
    const player = { bindLabel() {}, replaceAccount(snapshot) { this.account = snapshot; } };
    const pool = {
        pool_id: 'month', name: '正式月池', pool_version: 'a'.repeat(64), cost_id: 'coin', unit_cost: 32,
        pity_count: 10, pity_stars: 4, rewards: [
            { id: 'a01', stars: 3, weight: 1, probability: .5, pity_probability: 0 },
            { id: 'a02', stars: 5, weight: 1, probability: .5, pity_probability: 1 },
        ],
    };
    const calls = [], popups = [], saved = new Map();
    const storage = new SafeStorage({
        get: key => saved.get(key), set: (key, value) => saved.set(key, value), remove: key => saved.delete(key),
    });
    const api = {
        pools: async () => [pool, { ...pool, pool_id: 'sun', name: '正式日池' }],
        history: async id => ({ inventory: { coin: 321 }, pity_after: id === 'month' ? 9 : 2, items: [] }),
        draw: async order => ({
            inventory: { coin: 1, a01: 21, a02: 9 },
            result: { ...order, pity_after: 1, new_skin_ids: ['a02'], rewards: [...Array(9).fill('a02'), 'a01'] },
        }),
    };
    const accountWish = new AccountWish({
        pools: () => api.pools(), history: id => api.history(id),
        draw: order => { calls.push(order); return api.draw(order); },
    }, storage, 'player', () => {}, () => 'a'.repeat(36));
    const view = setup({ player, accountWish,
        modal: { show: (title, body, actions) => popups.push({ title, body, actions }) } });
    const { stage } = view;
    stage.show('gacha');
    assert.equal(stage.waiting, true);
    stage.draw(10);
    await flush();
    assert.equal(calls.length, 0);
    assert.equal(stage.pool.name, '正式月池');
    view.motions.length = 0;
    return { ...view, accountWish, player, api, calls, popups, WishApiError };
}

test('正式十连等待服务端响应，连点和切池不重复提交，横竖屏按订单展示星级、首获、余额与进度', async () => {
    const { stage, player, state, part, api, calls, sounds, rotate } = await accountStage();
    const ready = Promise.withResolvers();
    const settle = api.draw;
    api.draw = order => ready.promise.then(() => settle(order));
    stage.draw(10);
    rotate(true);
    assert.equal(stage.waiting, true);
    assert.equal(part('Layout/HUD/gacha/bonus').string, '正在确认祈愿结果…');
    stage.draw(1);
    stage.switchPool(1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].count, 10);
    assert.equal(calls[0].pool_id, 'month');
    assert.equal(state.pity, 9);
    assert.equal(player.account.coin, 321);
    assert.deepEqual(sounds, []);
    ready.resolve();
    await flush();
    assert.equal(player.account.coin, 1);
    assert.equal(state.pity, 1);
    assert.deepEqual(sounds, ['wish-rise']);
    stage.update(2);
    for (const tall of [true, false]) {
        rotate(tall);
        assert.equal(part('Layout/Results/reward/count').string, '× 9');
        assert.equal(part('Layout/Results/reward/status').string, '★★★★★  首次获得');
    }
    part('Layout/Results/reward/next').click();
    assert.equal(part('Layout/Results/reward/status').string, '★★★  已拥有');
    part('Layout/Results/done').click();
    assert.match(part('Layout/HUD/gacha/bonus').string, /1 \/ 10/);
    assert.equal(part('Layout/HUD/gem/other').string, '金币 1');
    part('Layout/HUD/gacha/book').click();
    assert.equal(part('Layout/HUD/book/profile/count').string, '持有 21');
    assert.equal(calls.length, 1);
});

test('正式抽取回包前返回大厅仍同步库存，再次进入补播一次，退出账号则不再回写或播放动画', async () => {
    for (const logout of [false, true]) {
        const { stage, accountWish, player, sounds, popups, calls, api } = await accountStage();
        stage.draw(10);
        stage.leaveStage();
        if (logout) accountWish.dispose();
        await flush();
        assert.equal(player.account.coin, logout ? 321 : 1);
        assert.deepEqual(sounds, []);
        assert.deepEqual(popups, []);
        assert.equal(stage.node.active, false);
        if (logout) continue;
        api.history = async () => ({ inventory: player.account, pity_after: 1, items: [] });
        stage.show('gacha');
        await flush();
        assert.deepEqual(sounds, ['wish-rise']);
        stage.update(2);
        stage.leaveStage();
        stage.show('gacha');
        await flush();
        assert.equal(sounds.filter(s => s === 'wish-rise').length, 1);
        assert.equal(calls.length, 1);
    }
});

test('切池按服务端恢复进度，断网待核对弹窗提示原单价格，仅在确认后重试同单', async () => {
    const { stage, state, api, calls, sounds, popups, WishApiError } = await accountStage();
    stage.switchPool(1);
    await flush();
    assert.equal(state.pity, 2);
    const success = api.draw;
    api.draw = async () => { throw new WishApiError('NETWORK_ERROR', '断网', true); };
    stage.draw(10);
    await flush();
    assert.equal(calls.length, 1);
    assert.deepEqual(sounds, []);
    const popup = popups.at(-1);
    assert.match(popup.body, /正式日池.*10 抽.*\n.*320 金币/);
    assert.equal(popup.actions[0][0], '重试原单');
    api.draw = success;
    popup.actions[0][1]();
    await flush();
    assert.deepEqual(calls[1], calls[0]);
    assert.deepEqual(sounds, ['wish-rise']);
});

test('正式账号登录过期、奖池变更或余额不足时不播放动画，刷新仅查状态', async () => {
    for (const code of ['UNAUTHENTICATED', 'WISH_POOL_CHANGED', 'INSUFFICIENT_ASSET', 'INSUFFICIENT_GEMS']) {
        const { stage, api, popups, sounds, calls, WishApiError } = await accountStage();
        let loggedOut = false;
        stage.session.relogin = () => { loggedOut = true; };
        api.draw = async () => { throw new WishApiError(code, '服务端拒绝', false); };
        stage.draw(10);
        await flush();
        const action = popups.at(-1).actions[0];
        assert.equal(action[0], code === 'UNAUTHENTICATED' ? '重新登录' : '刷新');
        action[1]();
        await flush();
        assert.equal(loggedOut, code === 'UNAUTHENTICATED');
        assert.equal(calls.length, 1);
        assert.deepEqual(sounds, []);
    }
});

test('旧包缺少预制体、未绑定材质或取不到实例时直接显示本次奖励', async () => {
    for (const missing of ['prefab', 'material', 'instance']) {
        const { stage, player, motions, sounds, part } = await revealStage();
        if (missing === 'prefab') stage.gatePrefab = null;
        if (missing === 'material') part('WishGate').customMaterial = null;
        if (missing === 'instance') part('WishGate').getMaterialInstance = () => null;
        stage.draw(10);
        await flush();
        stage.update(5);
        assert.equal(player.account.a01, 10);
        assert.deepEqual(motions, [true]);
        assert.deepEqual(sounds, ['wish-bloom']);
        assert.equal(part('Layout/Results').active, true);
        if (missing !== 'prefab') assert.equal(part('WishGate').destroyed, true);
    }
});

test('横竖屏切池同步更新名称、币种、时间、星星与保底，概率弹窗含分星级和逐奖品概率', async () => {
    const { stage, state, api, part, rotate } = await accountStage();
    const [pool] = await api.pools();
    const gemPool = { ...pool, cost_id: 'gem', unit_cost: 5, rewards: [
        { id: 'a01', stars: 3, weight: 2, probability: .5, pity_probability: 0 },
        { id: 'a02', stars: 4, weight: 1, probability: .25, pity_probability: .5 },
        { id: 'a03', stars: 5, weight: 1, probability: .25, pity_probability: .5 },
    ] };
    const coinPool = { ...pool, pool_id: 'alt', name: '金币祈愿', unit_cost: 13,
        start_at: '2026-01-01 08:00:00', end_at: '2026-02-01 08:00:00',
        rewards: [{ id: 'a03', stars: 5, weight: 1, probability: 1, pity_probability: 1 }] };
    api.pools = async () => [gemPool, coinPool];
    api.history = async () => ({ inventory: { coin: 127, gem: 500 }, pity_after: 0, items: [] });
    stage.show('gacha');
    await flush();
    const base = 'Layout/HUD/gacha/';
    for (const tall of [true, false]) {
        rotate(tall);
        assert.equal(part(base + 'poolNext').active, true);
        assert.equal(part(base + 'ten/cost').string, '星钻 × 50');
        assert.match(part(base + 'bonus').string, /0 \/ 10.*4 星/);
        assert.match(part(base + 'featured/story').string, /^★★★ /);
    }
    stage.switchPool(-1);
    await flush();
    assert.equal(state.pool.id, 'alt');
    for (const tall of [true, false]) {
        rotate(tall);
        assert.equal(part(base + 'heading/title').string, '金币祈愿');
        assert.equal(part(base + 'single/cost').string, '金币 × 13');
        assert.equal(part(base + 'ten/cost').string, '金币 × 130');
        assert.equal(part('Layout/HUD/gem/other').string, '金币 127');
        assert.equal(part('Layout/HUD/gem/gem').active, false);
        assert.match(part(base + 'period').string, /北京时间.*2026-01-01.*2026-02-01/);
        assert.match(part(base + 'featured/story').string, /^★★★★★ /);
    }
    stage.switchPool(1);
    await flush();
    let popup;
    stage.session.modal.show = (title, text, buttons) => { popup = { title, text, next: buttons[0][1] }; };
    stage.showRates();
    assert.match(popup.text, /10 抽.*4 星.*\n.*重置/);
    popup.next();
    assert.match(popup.title, /星级概率/);
    assert.match(popup.text, /★★★★★ +25% +\/ +50%/);
    popup.next();
    assert.match(popup.title, /皮肤明细/);
    assert.match(popup.text, /角色a·01 +50% +\/ +0%/);
    api.history = async () => ({ inventory: { coin: 127, gem: 495 }, pity_after: 1, items: [] });
    stage.show('gacha');
    await flush();
    assert.match(part('Layout/HUD/gacha/bonus').string, /1 \/ 10/);
});

test('图鉴按账号库存去重，已持有的下架奖品保留进度，重新打开读取最新库存', async () => {
    const { stage, api, part } = await accountStage();
    stage.show('book');
    await flush();
    assert.equal(part('Layout/HUD/book/heading/progress').string, '皮肤   0 / 3');
    api.pools = async () => [];
    api.history = async () => ({ inventory: { a01: 2 }, pity_after: 0, items: [] });
    stage.show('book');
    await flush();
    assert.equal(part('Layout/HUD/book/heading/progress').string, '皮肤   1 / 3');
    assert.equal(part('Layout/HUD/book/profile/count').string, '持有 2');
    api.history = async () => ({ inventory: { a01: 2, a02: 1 }, pity_after: 0, items: [] });
    stage.show('book');
    await flush();
    assert.equal(part('Layout/HUD/book/heading/progress').string, '皮肤   2 / 3');
});

test('无开放池或断网均不启用本地奖池，仍可浏览并切换图鉴', async () => {
    for (const offline of [true, false]) {
        const { stage, state, part, popups, calls, api, player, sounds, WishApiError } = await accountStage();
        api.pools = async () => {
            if (offline) throw new WishApiError('NETWORK_ERROR', '断网', true);
            return [];
        };
        stage.show('gacha');
        await flush();
        stage.draw(1);
        assert.equal(stage.page, 'book');
        assert.equal(player.account.coin, 321);
        assert.equal(calls.length, 0);
        assert.deepEqual(sounds, []);
        assert.equal(popups.at(-1).title, offline ? '祈愿' : '暂无开放奖池');
        assert.equal(part('Layout/HUD/book').active, true);
        assert.equal(part('Layout/HUD/gacha').active, false);
        stage.select({ character: state.characters[0], skin: state.characters[0].skins[2] });
        assert.match(part('Layout/HUD/book/skin/index').string, /^★★★★★/);
        assert.equal(part('Layout/HUD/book/profile/count').string, '仅展示');
    }
});
