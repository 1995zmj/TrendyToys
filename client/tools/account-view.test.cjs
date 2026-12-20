const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const requireClient = require('./require-client.cjs');
const { AuthError, AuthService, GUEST_LOGIN_MODE } = requireClient('game/AuthService');
const { LoginPresenter } = requireClient('game/LoginPresenter');
const { TrialSession } = requireClient('game/TrialSession');
const { requireNode } = requireClient('game/ui/ViewNodes');
const pageBindings = require('./bindings/pages.cjs');
const { mockBinding } = require('./binding-test-helper.cjs');
const hud = 'Layout/HUD/';
const playerModelSource = readFileSync(join(__dirname, '../assets/script/game/view/PlayerViewModel.ts'), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const playerBadges = vm.runInNewContext(stripTypeScriptTypes(playerModelSource, { mode: 'transform' }) + '\nplayerBadges');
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
        close() { this.actions = []; },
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
        platform: { auth: { option: { label: '微信', buttonLabel: '微信登录', available } } },
        CommonDialog: name === 'HomeView' ? { scope: () => modal } : undefined,
        BaseView: class {
            node = root;
            isValid = true;
            onDestroy() { this.isValid = false; }
            on() {}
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
        TrialSession, TrialPresenter: class {}, EventMessage: { GAME_SHOW: 'show' },
        oops: { timer: { getClientDate: () => new Date(2026, 0, 1, 15, 8) } },
        playerBadges,
        PlayerViewModel: class {
            bindLabel(key, label) { labelsBound.push(key); label.string = '余额 ' + key; }
            bindActive(key, node) {
                if (playerBadges.includes(key)) assert.equal(node.path, hud + key + '/badge');
                activeBound.push(node.path);
                node.active = false;
            }
        },
    });
    rotate(true);
    page.onAdded({ trial: new TrialSession(false), playerId: 'test', accountLabel: '微信', displayName: '星织师' });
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
    assert.deepEqual(labelsBound, ['energy', 'coin', 'gem', 'packs']);
    assert.equal(activeBound.length, 9);
    assert.equal(new Set(activeBound).size, 9);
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

test('头像和设置共用绑定流程，取消不授权，成功后更新头像并保留本次试玩', async () => {
    const { page, modal, labels } = view('HomeView');
    let calls = 0;
    const trial = new TrialSession(true);
    trial.craft();
    page.params = { trial, playerId: 'role-1', displayName: '游客甲', accountLabel: '微信', bindPlatform: async () => { calls++; } };
    page.open('profile');
    assert.match(modal.body, /role-1/);
    modal.choose('绑定微信');
    assert.match(modal.body, /试玩进度退出后重置/);
    modal.choose('取消');
    assert.equal(calls, 0);
    page.open('settings');
    modal.choose('绑定微信');
    await modal.choose('确认绑定');
    assert.equal(calls, 1);
    assert.equal(modal.title, '绑定成功');
    assert.equal(trial.inventory.toys, 1);
    assert.equal(labels[hud + 'profile/label2'].string, '微信');
    page.open('profile');
    assert.match(modal.body, /已绑定微信/);
    assert.match(modal.body, /role-1/);
    assert.equal(modal.actions.some(([name]) => name === '绑定微信'), false);
});

test('游客背包能区分账号库存和试玩道具，平台余额打开同一份库存', () => {
    const { page, modal } = view('HomeView');
    const opened = [];
    page.presenter = { open: id => opened.push(id) };
    page.params = { trial: new TrialSession(true), inventory: { energy: 80, coin: 10000, char001001: 2 } };
    page.open('bag');
    assert.equal(modal.title, '账号库存');
    assert.match(modal.body, /体力 80.*金币 10000/);
    assert.match(modal.body, /皮肤 1 种/);
    modal.choose('试玩背包');
    assert.deepEqual(opened, ['bag']);
    page.params.trial = new TrialSession(false);
    page.player = { account: { coin: 12, gem: 1440, char001001: 1, char001002: 1 } };
    page.open('coin');
    assert.equal(modal.title, '账号库存');
    assert.match(modal.body, /金币 12\n星钻 1440/);
    assert.match(modal.body, /皮肤 2 种/);
    assert.equal(modal.actions[0][0], '查看图鉴');
    page.player.account = {};
    page.open('bag');
    assert.match(modal.body, /体力 0.*金币 0/);
});

test('遇到角色冲突保留当前账号，网页和普通平台会话不提供绑定按钮', async () => {
    const { page, modal } = view('HomeView');
    let exits = 0;
    page.params = {
        trial: new TrialSession(true), playerId: 'role-2', displayName: '游客乙', accountLabel: '抖音',
        bindPlatform: async () => { throw new AuthError('PLATFORM_ALREADY_BOUND', '已有角色'); },
        logout: async () => { exits++; },
    };
    page.open('profile');
    modal.choose('绑定抖音');
    await modal.choose('确认绑定');
    assert.match(modal.body, /两个账号都已保留/);
    modal.choose('继续试玩');
    assert.equal(exits, 0);
    page.open('profile');
    assert.equal(modal.actions[0][0], '绑定抖音');
    page.params.bindPlatform = undefined;
    page.open('settings');
    assert.match(modal.body, /网页/);
    page.params.trial = new TrialSession(false);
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

test('开发服路由缺失时仅在预览提供本地试玩，用户选择后进入且不再请求建号', async () => {
    let requests = 0, previews = 0;
    const { modal, guest, labels } = loginPage({
        auth: { loginGuest: async () => { requests++; throw new AuthError('GUEST_LOGIN_UNAVAILABLE', '接口未开放'); } },
        preview: async () => { previews++; },
        enter: () => assert.fail('本地试玩不产生会话'),
    });
    await guest();
    assert.match(modal.body, /尚未开放游客登录/);
    assert.equal(previews, 0);
    await modal.choose('本地试玩');
    assert.deepEqual([requests, previews], [1, 1]);
    assert.equal(labels[hud + 'guest/Text'].string, '进入大厅…');
});

test('发布包和账号异常都不提供本地试玩，预览重试可以恢复正常登录', async () => {
    for (const [code, canPreview] of [['GUEST_LOGIN_UNAVAILABLE', false], ['PLAYER_BLOCKED', true],
        ['GUEST_ALREADY_BOUND', true], ['GUEST_CREDENTIAL_INVALID', true], ['STORAGE_ERROR', true]]) {
        const { modal, guest } = loginPage({
            auth: { loginGuest: async () => { throw new AuthError(code, code); } },
            preview: canPreview ? () => assert.fail('账号异常') : undefined,
        });
        await guest();
        assert.equal(modal.actions.some(([label]) => label === '本地试玩'), false);
    }
    let player;
    const auth = { loginGuest: async () => { throw new AuthError('NETWORK_ERROR', '网络中断'); } };
    const { modal, guest } = loginPage({
        auth,
        preview: () => assert.fail('不能自动进入本地试玩'),
        enter: async session => { player = session.playerId; },
    });
    await guest();
    auth.loginGuest = async () => ({ playerId: 'server-player' });
    await modal.choose('重试登录');
    assert.equal(player, 'server-player');
});

function loadMain(dependencies) {
    const source = ['GameEnvironment', 'Main']
        .map(name => readFileSync(join(__dirname, '../assets/script', name + '.ts'), 'utf8')).join('\n')
        .replace(/\r\n/g, '\n').replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
        .replace(/^@ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
    return vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew Main()', {
        Root: class {}, TrialSession, GUEST_LOGIN_MODE, DEBUG: false,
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
        let selected;
        const main = loadMain({
            PREVIEW, DEBUG, sys, oops: { config: { game }, storage }, platform: {},
            SafeStorage: requireClient('SafeStorage').SafeStorage,
            AuthService, GameApi: requireClient('game/GameApi').GameApi,
            HotUpdateManager: class { run() { selected = game.data.hotUpdate; } },
        });
        await main.run();
        assert.equal(game.current, env);
        assert.equal(main.api._baseUrl, config[env].httpServer);
        assert.equal(selected, config[env].hotUpdate);
        if (env === 'test') assert.equal(main.storage.read('guest').value, 'old-test-player');
        else assert.equal(main.storage.read('guest').status, 'missing');
        assert.equal(main.storage.read('order').value, PREVIEW && !DEBUG ? 'dev' : undefined);
        main.storage.set('order', env);
        main.storage.remove('guest');
    }
    assert.deepEqual([...saved.values()].sort(), ['"dev"', '"prod"', '"test"']);
});

test('正式服缺失、本机、非 HTTPS 或指向测试网关时停在首包，禁止登录和热更', async () => {
    const config = structuredClone(require('../assets/resources/config.json').config);
    for (const address of ['', 'https://127.0.0.1:9000', 'http://example.com/api', config.test.httpServer + '/']) {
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
        assert.equal(main.api, undefined);
    }
});

test('Creator 预览独立进出大厅，正式构建和平台环境不暴露预览入口', async () => {
    for (const [preview, available] of [[true, false], [true, true], [false, false]]) {
        const open = {};
        const main = loadMain({
            PREVIEW: preview,
            oops: { message: { dispatchEvent() {} } },
            platform: { auth: { option: { available, label: '平台' } } },
            Pages: { open: async (key, params) => { open[key] = params; }, close: key => { delete open[key]; } },
        });
        main.auth = { logout: () => assert.fail('本地试玩退出不能清除已有登录') };
        await main.showLogin();
        const dialog = open.login.dialog;
        assert.ok(dialog);
        if (!preview || available) {
            assert.equal(open.login.preview, undefined);
            continue;
        }
        await open.login.preview();
        assert.equal(open.home.playerId, null);
        assert.equal(open.home.bindPlatform, undefined);
        assert.equal(open.home.inventory, undefined);
        assert.equal(open.home.accountWish, undefined);
        assert.equal(open.home.trial.craft(), true);
        const { page, modal } = view('HomeView');
        page.params = open.home;
        page.open('profile');
        assert.equal(modal.title, '本地试玩');
        assert.doesNotMatch(modal.body, /ID|绑定/);
        await modal.choose('退出试玩');
        assert.ok(open.login);
        assert.notEqual(open.login.dialog, dialog);
        assert.equal(open.home, undefined);
    }
});

test('只有平台登录创建账号祈愿，复用登录网关和存储，大厅打开失败释放服务', async () => {
    const open = {}, created = [], updates = [];
    const guid = () => 'request-id';
    const main = loadMain({
        PREVIEW: true, AuthService, StringUtil: { guid },
        GameApi: requireClient('game/GameApi').GameApi, SafeStorage: requireClient('SafeStorage').SafeStorage,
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
    await enter({ mode: 'guest', playerId: 'first' });
    assert.equal(open.home.accountWish, undefined);
    assert.equal(created.length, 0);
    await assert.rejects(enter({ mode: 'wechat', playerId: 'missing' }), /prefab missing/);
    assert.equal(created[0].disposed, true);
    const session = { mode: 'wechat', playerId: 'second' };
    await enter(session);
    const service = open.home.accountWish;
    assert.equal(service.wish.api, auth._api);
    assert.equal(service.wish.session, session);
    assert.equal(service.storage, auth.storage);
    assert.equal(service.id, session.playerId);
    assert.equal(service.nextId, guid);
    service.save({ gem: 12 });
    assert.deepEqual(updates, [[session, { gem: 12 }]]);
    assert.equal(open.home.bindPlatform, undefined);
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
    const accountWish = { dispose() { disposed++; } };
    page.params = { trial: new TrialSession(false), accountWish, logout: async () => { exits++; page.onBeforeRemove(); } };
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
