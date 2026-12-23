const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const requireClient = require('./require-client.cjs');
const { AuthError, AuthService, GUEST_LOGIN_MODE } = requireClient('game/AuthService');
const { LoginPresenter } = requireClient('game/LoginPresenter');
const { requireNode } = requireClient('game/ui/ViewNodes');
const pageBindings = require('./bindings/pages.cjs');
const { mockBinding } = require('./binding-test-helper.cjs');
const hud = 'Layout/HUD/';
const flush = () => new Promise(resolve => setImmediate(resolve));
const adaptiveSource = readFileSync(join(__dirname, '../assets/script/game/ui/AdaptiveLayout.ts'), 'utf8')
    .replace(/^(?:import |const \{ ccclass|@ccclass).*$/gm, '')
    .replace(/@property(?:\(\[\w+\]\))? /g, '').replace(/^export /gm, '');
const AdaptiveLayout = vm.runInNewContext(stripTypeScriptTypes(adaptiveSource, { mode: 'transform' }) + '\nAdaptiveLayout',
    { Component: class {}, UITransform: class {}, Label: class {}, Sprite: class {} });
const layoutSource = readFileSync(join(__dirname, '../assets/script/game/ui/ViewLayout.ts'), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const layoutCode = stripTypeScriptTypes(layoutSource, { mode: 'transform' }) + '\n({ fitPage, originalPosition, setArtMode })';

// 按实际预制体建立节点关系，旋屏时沿用同一批节点、组件和按钮回调。
function pageNodes(name) {
    const id = name === 'LoginView' ? 'login' : 'home';
    const data = JSON.parse(readFileSync(join(__dirname, '../assets/bundle/game/ui', id, id + '.prefab'), 'utf8'));
    const ref = entry => data[entry.__id__];
    const nodes = new Map();
    const targets = new Map();
    function build(source, path) {
        const components = source._components.map(ref);
        const size = components.find(c => c.__type__ === 'cc.UITransform')?._contentSize;
        const node = {
            name: source._name, path, active: source._active,
            width: size?.width, height: size?.height,
            spriteFrame: components.find(c => c.__type__ === 'cc.Sprite')?._spriteFrame?.__uuid__,
            caption: components.find(c => c.__type__ === 'cc.Label')?._string,
            getComponent(type) { return type === AdaptiveLayout ? this.layout : this; },
            getChildByName(key) { return this.children.find(child => child.name === key); },
            setContentSize(width, height) { Object.assign(this, { width, height }); },
            setScale(x, y) { this.scale = { x, y }; },
            setPosition(x, y, z = 0) { this.position = { x, y, z, clone: () => ({ x, y, z }) }; },
        };
        node.setPosition(source._lpos.x, source._lpos.y);
        targets.set(source, node);
        nodes.set(path, node);
        node.children = source._children.map(ref).map(child => build(child, (path ? path + '/' : '') + child._name));
        return node;
    }
    const root = build(ref(data[0].data), '');
    root.getChildByPath = path => nodes.get(path);
    const config = data.find(c => c.changesJson);
    nodes.get('Layout').layout = Object.assign(new AdaptiveLayout(), config, { targets: config.targets.map(id => targets.get(ref(id))) });
    return root;
}

// 用现有弹窗契约驱动真实页面回调，不需要启动 Cocos 编辑器。
function view(name, available = true, dependencies = {}) {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/\r\n/g, '\n')
        .replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
        .replace(/^@ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
    const labels = {}, buttons = {};
    const root = pageNodes(name);
    const size = { width: 750, height: 1434 };
    const modal = {
        close() { this.actions = []; this.title = undefined; },
        isOpen() { return !!this.title; },
        show(title, body, actions) { Object.assign(this, { title, body, actions }); },
        showContent(title, content) { Object.assign(this, { title, content }); },
        choose(caption) {
            const action = this.actions.find(item => item[0] === caption);
            assert.ok(action, this.title + ' 缺少 ' + caption);
            return action[1]?.();
        },
    };
    const context = {
        AuthError, LoginPresenter, Color: class {}, LoginBinding: class LoginBinding {}, HomeBinding: class HomeBinding {},
        ...vm.runInNewContext(layoutCode, {
            requireNode, AdaptiveLayout, UITransform: class {}, view: { getVisibleSize: () => size },
            DeviceUtil: { getSafeAreaRect: () => ({ width: 0, height: 0 }) },
        }),
        Button: { Transition: { NONE: 0 } }, oops: { config: { game: { version: 'test' } } },
        UIID: { Points: 'points', Exchange: 'exchange' },
        platform: { auth: { option: { label: '微信', buttonLabel: '微信登录', available } } },
        CommonDialog: name === 'HomeView' ? { scope() {
            const owner = Symbol();
            return {
                isOpen: () => modal.owner === owner && modal.isOpen(),
                close() { if (modal.owner === owner) modal.close(); },
                show(...args) { modal.owner = owner; modal.show(...args); },
                showContent(...args) { modal.owner = owner; modal.showContent(...args); },
            };
        } } : undefined,
        BaseView: class {
            node = root;
            isValid = true;
            onDestroy() { this.isValid = false; }
            setGameShow() { this.listening = true; }
            schedule() {}
            unschedule() { this.reset = undefined; }
            scheduleOnce(handler, delay) { this.reset = handler.bind(this); this.delay = delay; }
            part(path) {
                const node = root.getChildByPath(path);
                assert.ok(node, name + ' 缺少 ' + path);
                return node;
            }
            requireBinding(type) {
                assert.equal(type.name, name.replace('View', 'Binding'));
                assert.ok(!this.bindingRead, '页面应缓存绑定组件');
                this.bindingRead = true;
                return mockBinding(pageBindings[type.name], path => this.part(path), (kind, node) => {
                    if (kind === 'Label') {
                        assert.equal(typeof node.caption, 'string', node.path);
                        return labels[node.path] ??= { string: node.caption, node };
                    }
                    if (kind === 'UITransform') node.node = node;
                    return node;
                });
            }
            button(node, click) {
                const { path } = node;
                assert.equal(node, this.part(path));
                assert.ok(!buttons[path], path + ' 重复绑定');
                return buttons[path] = { node, interactable: true, click };
            }
        },
        ...dependencies,
    };
    const page = vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew ' + name + '()', context);
    function rotate(portrait) {
        Object.assign(size, portrait ? { width: 750, height: 1434 } : { width: 2120, height: 1080 });
        page.fit();
    }
    return { page, modal, labels, buttons, rotate };
}

function loginPage(params, available = false) {
    const state = view('LoginView', available);
    state.rotate(true); // Oops 动态挂载页面会先执行 onEnable 的布局适配。
    state.page.onAdded({ ...params, dialog: state.modal });
    return { ...state, guest: state.buttons[hud + 'guest'].click };
}

test('大厅旋屏复用同一组资源和红点绑定，保留轮播与菜单，横屏专属入口只改变显隐', () => {
    const labelsBound = [], activeBound = [];
    const { page, modal, buttons, labels, rotate } = view('HomeView', true, {
        oops: { timer: { getClientDate: () => new Date(2026, 0, 1, 15, 8) } },
        PlayerViewModel: class {
            constructor(_items, balance) { assert.equal(balance, 0); }
            bindLabel(key, label) { labelsBound.push(key); label.string = '余额 ' + key; }
            bindActive(key, node) {
                assert.equal(key, 'hasPacks');
                activeBound.push(node.path);
                node.active = false;
            }
        },
    });
    rotate(true);
    page.onAdded({ guest: true, inventory: { gem: 1600 }, balance: 0, playerId: 'test', accountLabel: '微信', displayName: '星织师' });
    assert.equal(page.listening, true);
    for (const button of [...page.part('Layout/HUD').children, ...page.part('MoreMenu').children]) {
        if (!['vignette', 'footer'].includes(button.name)) assert.equal(buttons[button.path]?.node, button, button.path);
    }
    const mark = i => page.part(hud + 'promo-page-' + i).children[0];
    const selected = mark(0).spriteFrame, idle = mark(1).spriteFrame;
    assert.notEqual(selected, idle);
    buttons[hud + 'promo-page-2'].click();
    buttons[hud + 'menu'].click();
    const menu = page.part('MoreMenu');
    for (const portrait of [true, false, true, false]) {
        rotate(portrait);
        assert.equal(modal.content, menu);
        assert.equal(labels[hud + 'promo/label2'].string, '星夜工坊');
        assert.equal(labels[hud + 'profile/label1'].string, '星织师');
        assert.equal(labels[hud + 'profile/points'].string, '余额 points');
        assert.equal(labels[hud + 'notice/label3'].string, '15:08');
        assert.equal(labels[hud + 'gem/label1'].string, '余额 gem');
        assert.equal(page.part(hud + 'event/badge').active, false);
        assert.equal(page.part(hud + 'profile/progress').active, false);
        assert.equal(page.part(hud + 'footer').width, portrait ? 750 : 2120);
        assert.deepEqual([mark(0).spriteFrame, mark(2).spriteFrame], [idle, selected]);
        assert.deepEqual([mark(0).width, mark(2).width], [10, 24]);
        assert.equal(page.part(hud + 'promo/art2').active, true);
        for (const id of ['notice', 'chat', 'heart', 'doll', 'trophy', 'event']) {
            assert.equal(buttons[hud + id].node.active, !portrait, id);
        }
    }
    assert.deepEqual(labelsBound, ['energy', 'coin', 'gem', 'packs', 'points']);
    assert.deepEqual(activeBound, [hud + 'pack/label1', hud + 'pack/badge']);
    assert.equal(labels[hud + 'profile/label2'].string, '游客');
    assert.equal(page.part(hud + 'energy/label2').active, false);
    for (const id of ['mail', 'calendar', 'gift', 'task', 'order', 'event']) {
        assert.equal(page.part(hud + id + '/badge').active, false);
        buttons[hud + id].click();
        assert.equal(modal.actions.length, 1);
        assert.equal(modal.actions[0][0], '返回大厅');
    }
    buttons[hud + 'workshop'].click();
    assert.match(modal.body, /暂未开放/);
    buttons['MoreMenu/chat'].node.name = '美术改名后的聊天按钮';
    buttons['MoreMenu/chat'].click();
    assert.equal(modal.title, '星织师 · 汐月');
    buttons[hud + 'promo-page-1'].click();
    assert.equal(mark(1).spriteFrame, selected);
    assert.equal(mark(2).spriteFrame, idle);
    buttons[hud + 'eye'].click();
    rotate(true);
    assert.equal(page.part('Layout/HUD').active, false);
    buttons['Layout/Restore'].click();
    assert.equal(page.part('Layout/HUD').active, true);
});

test('头像和设置共用绑定流程，取消不授权，成功后立刻更新库存并释放使用游客令牌的祈愿页', async () => {
    const { page, modal, labels } = view('HomeView');
    let calls = 0, destroyed = 0;
    const bound = { guest: false, playerId: 'role-1', displayName: '游客甲', inventory: { gem: 1440 }, balance: 52, accountWish: { async refreshInventory() {} } };
    const original = { async refreshInventory() {}, dispose() { this.disposed = true; } };
    page.wishStage = { node: { destroy() { destroyed++; } } };
    page.player = { points: '积分 40', replaceAccount(items, balance) { this.account = items; this.points = '积分 ' + balance; } };
    page.params = { guest: true, accountWish: original, playerId: 'role-1', displayName: '游客甲', accountLabel: '微信',
        bindPlatform: async () => { calls++; return bound; } };
    page.open('profile');
    assert.match(modal.body, /role-1/);
    assert.match(modal.body, /积分 40/);
    modal.choose('绑定微信');
    assert.match(modal.body, /原角色、积分和库存都会保留/);
    modal.choose('取消');
    assert.equal(calls, 0);
    page.open('settings');
    modal.choose('绑定微信');
    await modal.choose('确认绑定');
    assert.equal(calls, 1);
    assert.equal(modal.title, '绑定成功');
    assert.equal(page.player.account, bound.inventory);
    assert.equal(page.params.accountWish, bound.accountWish);
    assert.equal(original.disposed, true);
    assert.equal(destroyed, 1);
    assert.equal(page.wishStage, undefined);
    assert.equal(labels[hud + 'profile/label2'].string, '微信');
    page.open('profile');
    assert.match(modal.body, /微信登录/);
    assert.match(modal.body, /积分 52/);
    assert.match(modal.body, /role-1/);
    assert.equal(modal.actions.some(([name]) => name === '绑定微信'), false);
});

test('游客和平台账号从背包及顶部余额查询同一份库存，查询失败保留上次成功的结果', async () => {
    for (const guest of [true, false]) {
        const { page, modal } = view('HomeView');
        const current = { coin: 12, gem: 1440, char001001: 1, char001002: 1 };
        const accountWish = { async refreshInventory() { this.inventory = current; this.balance = 120; } };
        page.params = { guest, accountWish };
        page.player = { account: { coin: 10000 }, points: '积分 0',
            replaceAccount(items, balance) { this.account = items; this.points = '积分 ' + balance; } };
        page.open('bag');
        assert.match(modal.body, /金币 10000/);
        assert.match(modal.body, /积分 0/);
        await flush();
        assert.equal(page.player.account, current);
        assert.equal(modal.title, '账号库存');
        assert.match(modal.body, /金币 12\n星钻 1440/);
        assert.match(modal.body, /积分 120/);
        assert.match(modal.body, /皮肤 2 种/);
        assert.equal(modal.actions[0][0], '查看图鉴');
        assert.equal(modal.actions[1][0], '积分明细');
        accountWish.refreshInventory = async () => { throw Error('network'); };
        page.open('coin');
        await flush();
        assert.match(modal.title, /刷新失败/);
        assert.match(modal.body, /金币 12/);
        assert.match(modal.body, /积分 120/);
        accountWish.refreshInventory = async () => { accountWish.inventory = {}; accountWish.balance = 0; };
        page.open('gem');
        await flush();
        assert.match(modal.body, /体力 0.*金币 0/);
        assert.match(modal.body, /积分 0/);
        assert.deepEqual(page.player.account, {});
    }
});

test('大厅积分与背包打开同一份明细，旋屏和回前台不重复打开或刷新库存', async () => {
    const opened = [], closed = [], balances = [];
    const ready = Promise.withResolvers();
    const pointsApi = { history() {} };
    let refreshes = 0;
    const accountWish = {
        async refreshInventory() { refreshes++; },
        updateBalance(value) { balances.push(value); },
        dispose() { this.disposed = true; },
    };
    const { page, buttons, modal, rotate } = view('HomeView', true, {
        oops: { timer: { getClientDate: () => new Date() } },
        PlayerViewModel: class {
            constructor(account, balance) { this.account = account; this.pointBalance = balance; }
            bindLabel() {}
            bindActive() {}
            updateBalance(value) { this.pointBalance = value; }
            dispose() {}
        },
        Pages: {
            open(id, params) { assert.equal(id, 'points'); opened.push(params); return ready.promise; },
            close(id) { closed.push(id); },
        },
    });
    page.onAdded({ pointsApi, accountWish, inventory: { coin: 10 }, balance: 75 });
    const click = buttons[hud + 'profile/points'].click;
    const loading = click();
    rotate(false);
    await click();
    page.onGameShow();
    assert.equal(opened.length, 1);
    assert.equal(opened[0].api, pointsApi);
    assert.equal(typeof opened[0].refreshBalance, 'function');
    assert.equal(opened[0].balance, 75);
    ready.resolve();
    await loading;
    opened[0].onBalance(0);
    page.onGameShow();
    assert.equal(refreshes, 0);
    assert.equal(page.player.pointBalance, 0);
    opened[0].onClose();
    page.open('bag');
    assert.equal(refreshes, 1);
    await modal.choose('积分明细');
    assert.equal(modal.isOpen(), false);
    assert.equal(opened[1].balance, 0);
    assert.equal(opened[1].api, pointsApi);
    opened[0].onClose();
    opened[0].onBalance(90);
    opened[1].onBalance(23);
    page.onBeforeRemove();
    page.onDestroy();
    opened[1].onBalance(12);
    assert.deepEqual(balances, [0, 23]);
    assert.deepEqual(closed, ['points']);
});

test('大厅商店保留游戏入口，不打开积分明细或兑换清单', async () => {
    const opened = [];
    const { page, modal } = view('HomeView', true, {
        Pages: { async open(id) { opened.push(id); } },
    });
    page.params = { accountWish: {} };
    page.player = { pointBalance: 550 };
    page.open('shop');
    await flush();
    assert.equal(modal.title, '商店');
    assert.equal(modal.body, '商店暂未开放。');
    assert.deepEqual(opened, []);
});

test('积分页可为清单刷新库存和余额，已关闭页面或退出大厅后丢弃过期响应', async () => {
    const opened = [], closed = [], updates = [];
    const pending = Promise.withResolvers();
    let refreshes = 0;
    const accountWish = {
        inventory: { coin: 30 }, balance: 0,
        async refreshInventory() {
            if (++refreshes === 2) throw Error('offline');
            if (refreshes === 3) await pending.promise;
        },
        dispose() { this.disposed = true; },
    };
    const { page } = view('HomeView', true, {
        Pages: {
            async open(id, params) { assert.equal(id, 'points'); opened.push(params); },
            close(id) { closed.push(id); },
        },
    });
    page.params = { accountWish };
    page.player = {
        pointBalance: 90,
        replaceAccount(items, balance) { updates.push(items); this.pointBalance = balance; },
    };
    await page.openPoints();
    assert.equal(refreshes, 0);
    const first = opened[0];
    assert.equal(first.balance, 90);
    assert.equal(await first.refreshBalance(), 0);
    assert.equal(page.player.pointBalance, 0);
    await assert.rejects(first.refreshBalance(), /offline/);
    const delayed = first.refreshBalance();
    first.onClose();
    await page.openPoints();
    assert.equal(opened[1].balance, 0);
    first.onClose();
    accountWish.balance = 120;
    pending.resolve();
    assert.equal(await delayed, undefined);
    assert.equal(page.player.pointBalance, 0);
    assert.deepEqual(updates, [accountWish.inventory]);
    page.onBeforeRemove();
    assert.deepEqual(closed, ['points']);
    assert.equal(await opened[1].refreshBalance(), undefined);
    assert.equal(refreshes, 3);
});

test('积分明细加载失败可重试，退出大厅时取消加载且忽略迟到的失败', async () => {
    const pending = Promise.withResolvers();
    let attempts = 0, cancelled = 0;
    const { page, modal } = view('HomeView', true, {
        Pages: {
            async open() { if (++attempts === 1) throw Error('missing'); return pending.promise; },
            close() { cancelled++; pending.reject(Error('cancelled')); },
        },
    });
    page.params = { accountWish: { dispose() { this.disposed = true; } } };
    page.player = {};
    await page.openPoints();
    assert.equal(modal.title, '积分明细');
    const retry = modal.choose('重试');
    assert.equal(attempts, 2);
    page.onBeforeRemove();
    await retry;
    assert.equal(cancelled, 1);
    assert.equal(modal.isOpen(), false);
});

test('点头像刷新积分，后到的响应不能覆盖绑定确认或重新打开已关闭的账号面板', async () => {
    const { page, modal } = view('HomeView');
    const accountWish = { inventory: {}, balance: 35, async refreshInventory() {} };
    page.params = { guest: true, playerId: 'p', displayName: '游客', accountWish, accountLabel: '微信', bindPlatform() {} };
    page.player = { points: '积分 0', replaceAccount(_items, balance) { this.points = '积分 ' + balance; } };
    page.open('profile');
    assert.match(modal.body, /积分 0/);
    await flush();
    assert.match(modal.body, /积分 35/);
    accountWish.balance = 40;
    page.open('settings');
    modal.choose('绑定微信');
    await flush();
    assert.equal(modal.title, '绑定微信');
    assert.equal(page.player.points, '积分 40');
    accountWish.balance = 0;
    page.open('profile');
    modal.close();
    await flush();
    assert.equal(modal.isOpen(), false);
    assert.equal(page.player.points, '积分 0');
});

test('大厅回前台更新余额，延迟响应不会重开背包或覆盖绑定后的会话', async () => {
    const { page, modal } = view('HomeView', true, { oops: { timer: { getClientDate: () => new Date() } } });
    const pending = Promise.withResolvers();
    const accountWish = { inventory: { gem: 80 }, refreshInventory: () => pending.promise };
    page.params = { guest: true, accountWish };
    page.player = { replaceAccount(items) { this.account = items; } };
    page.open('bag');
    modal.close();
    pending.resolve();
    await flush();
    assert.equal(modal.isOpen(), false);
    assert.equal(page.player.account.gem, 80);
    accountWish.inventory = { gem: 50 };
    page.onGameShow();
    await flush();
    assert.equal(page.player.account.gem, 50);
    accountWish.inventory = { gem: 40 };
    const refresh = page.refreshInventory();
    accountWish.disposed = true;
    await refresh;
    assert.equal(page.player.account.gem, 50);
});

test('遇到角色冲突保留当前账号，网页和普通平台会话不提供绑定按钮', async () => {
    const { page, modal } = view('HomeView');
    let exits = 0;
    page.player = { points: '积分 0' };
    page.params = {
        guest: true, accountWish: { async refreshInventory() {} }, playerId: 'role-2', displayName: '游客乙', accountLabel: '抖音',
        bindPlatform: async () => { throw new AuthError('PLATFORM_ALREADY_BOUND', '已有角色'); },
        logout: async () => { exits++; },
    };
    page.open('profile');
    modal.choose('绑定抖音');
    await modal.choose('确认绑定');
    assert.match(modal.body, /两个账号都已保留/);
    modal.choose('继续游戏');
    assert.equal(exits, 0);
    page.open('profile');
    assert.equal(modal.actions[0][0], '绑定抖音');
    page.params.bindPlatform = undefined;
    page.open('settings');
    assert.match(modal.body, /网页/);
    page.params.guest = false;
    page.open('settings');
    assert.match(modal.body, /抖音登录/);
    await modal.choose('退出登录');
    assert.equal(exits, 1);
});

test('有本机游客时先解释登录与绑定的区别，玩家选择前不创建平台角色', async () => {
    for (const [hasGuest, choice, expected] of [[true, '游客登录', 'guest'], [true, '微信登录', 'platform'],
        [false, null, 'platform']]) {
        const logins = [];
        const { modal, buttons } = loginPage({
            auth: {
                hasGuestCredential: () => hasGuest,
                loginGuest: async () => logins.push('guest'),
                loginPlatform: async () => logins.push('platform'),
            },
            enter: async () => {},
        }, true);
        await buttons[hud + 'wechat'].click();
        if (hasGuest) {
            assert.deepEqual(logins, []);
            assert.match(modal.body, /可能会创建新角色/);
            await modal.choose(choice);
        }
        assert.deepEqual(logins, [expected]);
    }
});

test('网页旋屏保留游客主按钮图标和排版，不激活平台入口', () => {
    const { page, buttons, labels, rotate } = loginPage({ auth: {} });
    const text = labels[hud + 'guest/Text'].node;
    const x = text.position.x;
    assert.notEqual(x, 0);
    for (const portrait of [false, true, false]) {
        rotate(portrait);
        assert.equal(text.position.x, x);
        assert.equal(page.part(hud + 'guest/bunny').active, true);
        assert.equal(page.part(hud + 'guest/arrow').active, true);
        assert.equal(page.part(hud + 'wechat').active, false);
        assert.equal(buttons[hud + 'wechat'], undefined);
        assert.equal(Object.keys(buttons).length, 3);
    }
});

test('登录时旋屏保留同一组按钮和进度，平台次按钮文字始终居中，页面关闭后不再响应', async () => {
    const pending = Promise.withResolvers();
    const { page, buttons, labels, guest, rotate } = loginPage({ auth: { loginGuest: () => pending.promise } }, true);
    const initial = labels[hud + 'guest/Text'].string;
    const attempt = guest();
    const check = (enabled, caption, note) => {
        for (const portrait of [true, false, true]) {
            const text = labels[hud + 'guest/Text'].node;
            text.setPosition(29, 0);
            rotate(portrait);
            assert.deepEqual([text.position.x, text.position.y], [0, 0]);
            assert.equal(buttons[hud + 'guest'].click, guest);
            assert.equal(Object.keys(buttons).length, 4);
            assert.equal(buttons[hud + 'guest'].interactable, enabled);
            assert.equal(buttons[hud + 'wechat'].interactable, enabled);
            assert.equal(labels[hud + 'guest/Text'].string, caption);
            assert.equal(labels[hud + 'wechat/Text'].string, '微信登录');
            assert.equal(labels[hud + 'note'].string, note);
        }
    };
    const original = '游客登录后，点大厅头像可绑定微信';
    check(false, '登录中…', original);
    pending.reject(new AuthError('PLAYER_BLOCKED', '账号不可用'));
    await attempt;
    check(true, initial, '账号不可用');
    assert.equal(page.delay, 4);
    page.reset();
    check(true, initial, original);
    page.onBeforeRemove();
    await guest();
    check(true, initial, original);
    page.onDestroy();
    assert.equal(page.isValid, false);
});

test('游客登录接口缺失、网络或账号异常时不进入大厅，联网后可点击原按钮重试', async () => {
    for (const code of ['NETWORK_ERROR', 'GUEST_LOGIN_UNAVAILABLE', 'PLAYER_BLOCKED', 'STORAGE_ERROR']) {
        let player;
        const auth = { loginGuest: async () => { throw new AuthError(code, code); } };
        const { modal, labels, guest } = loginPage({ auth, enter: async session => { player = session.playerId; } });
        await guest();
        assert.equal(player, undefined);
        assert.equal(labels[hud + 'note'].string, code);
        assert.equal(labels[hud + 'guest/Text'].string, '游客登录');
        assert.deepEqual(modal.actions, []);
        auth.loginGuest = async () => ({ playerId: 'server-player' });
        await guest();
        assert.equal(player, 'server-player');
    }
});

function loadMain(dependencies) {
    const source = ['GameEnvironment', 'Main']
        .map(name => readFileSync(join(__dirname, '../assets/script', name + '.ts'), 'utf8')).join('\n')
        .replace(/\r\n/g, '\n').replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
        .replace(/^@ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
    return vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew Main()', {
        Root: class {}, GUEST_LOGIN_MODE, DEBUG: false, HTML5: true,
        location: { origin: 'http://127.0.0.1:18183' },
        NetworkManager: requireClient('network/NetworkManager').NetworkManager,
        PointsApi: requireClient('game/PointsApi').PointsApi,
        OopsChannels: class { closed = 0; closeAll() { this.closed++; } },
        UIID: { Login: 'login', Home: 'home', HotUpdate: 'boot' },
        CommonDialog: { scope: () => ({}) }, ...dependencies,
    });
}

function gameConfig(config = require('../assets/resources/config.json').config) {
    return {
        current: 'dev',
        setConfigType(type) { this.current = type; },
        get data() { return config[this.current]; },
        get httpServer() { return this.data.httpServer; },
        get httpTimeout() { return this.data.httpTimeout; },
    };
}

test('Creator 预览优先本地，调试包选测试，正式包选正式，热更新与登录共享环境', async () => {
    const config = structuredClone(require('../assets/resources/config.json').config);
    config.prod.httpServer = 'https://live.example.com/api';
    const saved = new Map();
    const storage = {
        get: (key, fallback) => saved.get(key) ?? fallback,
        set: (key, value) => saved.set(key, value),
        remove: key => saved.delete(key),
    };
    const legacy = new Map([['guest', '"old-test-player"']]);
    const sys = { localStorage: { getItem: key => legacy.get(key), removeItem: key => legacy.delete(key) } };
    for (const [PREVIEW, DEBUG, env] of [[true, true, 'dev'], [false, true, 'test'], [false, false, 'prod'], [true, false, 'dev']]) {
        const game = gameConfig(config);
        const res = { loadRemote: async () => ({ json: { env } }) };
        let selected, updateNet;
        const main = loadMain({
            PREVIEW, DEBUG, sys, oops: { config: { game }, storage, res }, platform: {},
            SafeStorage: requireClient('SafeStorage').SafeStorage,
            AuthService,
            HotUpdateManager: class {
                constructor(net) { updateNet = net; }
                run() { selected = game.data.hotUpdate; }
            },
        });
        await main.run();
        assert.equal(game.current, env);
        assert.equal(main.net.baseUrl, config[env].httpServer);
        assert.equal(main.net, updateNet);
        assert.equal(main.net, main.auth.net);
        assert.deepEqual(await updateNet.loadRemoteJson('https://cdn.test/version.json'), { env });
        assert.equal(selected, config[env].hotUpdate);
        if (env === 'test') {
            assert.equal(main.storage.read('guest').value, 'old-test-player');
            assert.equal(main.net.baseUrl, 'http://127.0.0.1:18183/game-api');
            assert.equal(selected.versionUrl, 'http://127.0.0.1:18183/trendytoys/version.json');
        }
        else assert.equal(main.storage.read('guest').status, 'missing');
        assert.equal(main.storage.read('order').value, PREVIEW && !DEBUG ? 'dev' : undefined);
        main.storage.set('order', env);
        main.storage.remove('guest');
    }
    assert.deepEqual([...saved.values()].sort(), ['"dev"', '"prod"', '"test"']);
});

test('同源测试包拒绝在小游戏或没有站点来源的本地文件中连接', async () => {
    for (const [HTML5, origin] of [[false, 'https://example.org'], [true, 'null'], [true, undefined]]) {
        const game = gameConfig(structuredClone(require('../assets/resources/config.json').config));
        let message;
        const main = loadMain({
            PREVIEW: false, DEBUG: true, HTML5, location: { origin }, oops: { config: { game } },
            Pages: { open: async () => ({ setText(text) { message = text; } }) },
        });
        await main.run();
        assert.match(message, /同源测试地址/);
        assert.equal(main.net, undefined);
    }
});

test('正式服缺失、本机、非 HTTPS 或指向测试网关时停在首包，禁止登录和热更', async () => {
    const config = structuredClone(require('../assets/resources/config.json').config);
    config.test.httpServer = 'https://test.example.com/game-api';
    for (const address of ['', '/game-api', 'https://127.0.0.1:9000', 'http://example.com/api', config.test.httpServer + '/']) {
        config.prod.httpServer = address;
        const game = gameConfig(config);
        let message;
        const main = loadMain({
            PREVIEW: false, DEBUG: false, oops: { config: { game } },
            Pages: { open: async id => {
                assert.equal(id, 'boot');
                return { setText(text) { message = text; } };
            } },
        });
        await main.run();
        assert.equal(game.current, 'prod');
        assert.match(message, /地址|网关/);
        assert.equal(main.net, undefined);
    }
});

test('Creator 预览和正式构建均只提供联网登录', async () => {
    for (const [PREVIEW, available] of [[true, false], [true, true], [false, false]]) {
        const open = {};
        const main = loadMain({
            PREVIEW, platform: { auth: { option: { available, label: '平台' } } },
            Pages: { open: async (key, params) => { open[key] = params; } },
        });
        await main.showLogin();
        assert.ok(open.login.dialog);
        assert.equal('preview' in open.login, false);
        assert.equal(open.home, undefined);
    }
});

test('游客和平台登录都创建账号祈愿，绑定后改用新令牌，大厅打开失败释放服务', async () => {
    const open = {}, created = [], updates = [];
    const guid = () => 'request-id';
    const main = loadMain({
        PREVIEW: true, AuthService, StringUtil: { guid },
        SafeStorage: requireClient('SafeStorage').SafeStorage,
        HotUpdateManager: class { run(next) { return next(); } },
        platform: { auth: { option: { available: true, label: '微信' } } },
        oops: { config: { game: gameConfig() } },
        Pages: { open: async (id, params) => {
            if (params.playerId === 'missing') throw Error('prefab missing');
            open[id] = params;
        }, close: id => { delete open[id]; } },
        WishApi: class { constructor(api, session) { Object.assign(this, { api, session }); } },
        AccountWish: class {
            constructor(wish, storage, id, save, nextId) {
                Object.assign(this, { wish, storage, id, save, nextId });
                created.push(this);
            }
            dispose() { this.disposed = true; }
        },
    });
    await main.run();
    const { enter, auth } = open.login;
    auth.updateInventory = (...args) => updates.push(args);
    const guest = { mode: 'guest', playerId: 'first', inventory: { coin: 10000 }, balance: 100, token: 'guest-token' };
    await enter(guest);
    assert.equal(open.home.guest, true);
    assert.equal(open.home.inventory, guest.inventory);
    assert.equal(open.home.balance, 100);
    assert.equal(open.home.pointsApi.session, guest);
    assert.equal(open.home.pointsApi.net, main.net);
    assert.equal(open.home.accountWish.wish.session, guest);
    open.home.accountWish.save({ gem: 1440 }, 0);
    assert.deepEqual(updates.shift(), [guest, { gem: 1440 }, 0]);
    const next = { mode: 'wechat', playerId: 'first', token: 'new-token', inventory: { gem: 1440 }, balance: 0 };
    auth.bindPlatform = async current => { assert.equal(current, guest); return next; };
    const bound = await open.home.bindPlatform();
    assert.equal(main.net.channels.closed, 2);
    assert.equal(bound.guest, false);
    assert.equal(bound.accountWish.wish.session, next);
    assert.equal(bound.pointsApi.session, next);
    assert.equal(bound.inventory, next.inventory);
    assert.equal(bound.balance, 0);
    bound.accountWish.save({ gem: 1280 });
    assert.deepEqual(updates.shift(), [next, { gem: 1280 }, undefined]);
    await assert.rejects(enter({ mode: 'wechat', playerId: 'missing' }), /prefab missing/);
    assert.equal(created.at(-1).disposed, true);
    const session = { mode: 'wechat', playerId: 'second' };
    await enter(session);
    const service = open.home.accountWish;
    assert.equal(service.wish.api, auth.net);
    assert.equal(service.wish.session, session);
    assert.equal(service.storage, auth.storage);
    assert.equal(service.id, session.playerId);
    assert.equal(service.nextId, guid);
    service.save({ gem: 12 });
    assert.deepEqual(updates, [[session, { gem: 12 }, undefined]]);
    assert.equal(open.home.bindPlatform, undefined);
    const closed = main.net.channels.closed;
    auth.logout = () => {};
    await open.home.logout();
    assert.equal(main.net.channels.closed, closed + 1);
    main.onDestroy();
    assert.equal(main.net.channels.closed, closed + 2);
});

test('祈愿和图鉴共用大厅账号服务，返回大厅保留，重新登录和直接销毁时均释放一次', async () => {
    let exits = 0, disposed = 0;
    const attached = [], shown = [];
    const { page } = view('HomeView', true, {
        WishStageAsset: {}, Prefab: class {},
        WishStage: { attach(_node, _prefab, session) {
            attached.push(session);
            return { show: id => shown.push(id), leaveStage() {} };
        } },
    });
    const accountWish = { dispose() { this.disposed = true; disposed++; } };
    page.params = { guest: true, accountWish, logout: async () => { exits++; page.onBeforeRemove(); } };
    page.player = { dispose() {} };
    page.node = { activeInHierarchy: true };
    page.load = async () => ({});
    await page.openStage('gacha');
    assert.equal(page.part('Layout').active, false);
    attached[0].leave();
    assert.equal(page.part('Layout').active, true);
    await page.openStage('book');
    assert.deepEqual(shown, ['gacha', 'book']);
    assert.equal(attached.length, 1);
    assert.equal(attached[0].accountWish, accountWish);
    assert.equal(attached[0].player, page.player);
    assert.equal(disposed, 0);
    await attached[0].relogin();
    page.onDestroy();
    await attached[0].relogin();
    assert.equal(exits, 1);
    assert.equal(disposed, 1);
    const other = view('HomeView').page;
    other.params = { accountWish: { dispose() { disposed++; } } };
    other.onDestroy();
    assert.equal(disposed, 2);
});
