const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const requireClient = require('./require-client.cjs');
const { AuthError } = requireClient('game/AuthService');
const { LoginPresenter } = requireClient('game/LoginPresenter');
const { TrialSession } = requireClient('game/TrialSession');

// 用现有弹窗契约驱动真实页面回调，不需要启动 Cocos 编辑器。
function view(name, available = true) {
    const source = readFileSync(join(__dirname, '../assets/script/game/view', name + '.ts'), 'utf8')
        .replace(/\r\n/g, '\n')
        .replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
        .replace(/^@ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
    const labels = {}, buttons = {};
    const modal = {
        close() { this.actions = []; },
        show(title, body, actions) { Object.assign(this, { title, body, actions }); },
        choose(caption) {
            const action = this.actions.find(item => item[0] === caption);
            assert.ok(action, this.title + ' 缺少 ' + caption);
            return action[1]?.();
        },
    };
    const context = {
        AuthError, LoginPresenter, Color: class {}, Sprite: class {}, layouts: ['portrait', 'landscape'],
        Button: { Transition: { NONE: 0 } }, oops: { config: { game: { version: 'test' } } },
        platform: { auth: { option: { label: '微信', buttonLabel: '微信登录', available } } },
        CommonDialog: name === 'HomeView' ? { scope: () => modal } : undefined,
        BaseView: class {
            isValid = true;
            onDestroy() { this.isValid = false; }
            unschedule() { this.reset = undefined; }
            scheduleOnce(handler, delay) { this.reset = handler.bind(this); this.delay = delay; }
            part() { return { getComponent: () => ({}) }; }
            button(path, click) { return buttons[path] = { interactable: true, click }; }
            label(path) { return labels[path] ??= {
                string: path.endsWith('guest/Text') ? '游客登录' : '默认提示', node: { setPosition() {} },
            }; }
        },
    };
    const page = vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew ' + name + '()', context);
    return { page, modal, labels, buttons };
}

function loginPage(params, available = false) {
    const state = view('LoginView', available);
    state.page.onAdded({ ...params, dialog: state.modal });
    return { ...state, guest: state.buttons['portrait/HUD/guest'].click };
}

test('头像和设置共用绑定流程，取消不授权，成功后两种布局都更新并保留本次试玩', async () => {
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
    for (const layout of ['portrait', 'landscape']) {
        assert.equal(labels[layout + '/HUD/profile/label2'].string, '微信');
    }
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
    page.open('coin');
    assert.equal(modal.title, '账号库存');
    assert.equal(modal.actions[0][0], '查看图鉴');
    page.params.inventory = {};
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
        await buttons['landscape/HUD/wechat'].click();
        if (hasGuest) {
            assert.deepEqual(logins, []);
            assert.match(modal.body, /可能会创建新角色/);
            await modal.choose(choice);
        }
        assert.deepEqual(logins, [expected]);
    }
});

test('登录进度、失败提示和按钮恢复同步到两个方向，页面关闭后不再响应', async () => {
    const pending = Promise.withResolvers();
    const { page, buttons, labels, guest } = loginPage({ auth: { loginGuest: () => pending.promise } }, true);
    const attempt = guest();
    const check = (enabled, caption, note) => {
        for (const layout of ['portrait', 'landscape']) {
            const hud = layout + '/HUD/';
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
    check(true, '游客登录', '账号不可用');
    assert.equal(page.delay, 4);
    page.reset();
    check(true, '游客登录', original);
    page.onBeforeRemove();
    await guest();
    check(true, '游客登录', original);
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
    assert.equal(labels['landscape/HUD/guest/Text'].string, '进入大厅…');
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

test('Creator 预览独立进出大厅，正式构建和平台环境不暴露预览入口', async () => {
    const source = readFileSync(join(__dirname, '../assets/script/Main.ts'), 'utf8')
        .replace(/\r\n/g, '\n').replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
        .replace(/^@ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
    for (const [preview, available] of [[true, false], [true, true], [false, false]]) {
        const open = {};
        const main = vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew Main()', {
            Root: class {}, TrialSession, PREVIEW: preview, UIID: { Login: 'login', Home: 'home' },
            CommonDialog: { scope: () => ({}) },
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
