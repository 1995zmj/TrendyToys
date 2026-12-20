const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { LoginPresenter } = requireClient('game/LoginPresenter');
const { AuthError } = requireClient('game/AuthService');

function setup(guest, available = true) {
    const calls = [], states = [], entered = [];
    const auth = {
        hasGuestCredential: () => false,
        loginGuest(mode) { calls.push(mode); return guest(mode); },
        async loginPlatform() { calls.push('platform'); return { playerId: 'platform-user' }; },
    };
    const dialog = {
        actions: [], closes: 0,
        show(title, content, actions) { this.actions = actions; },
        close() { this.actions = []; this.closes++; },
        action(name) { return this.actions.find(([label]) => label === name)[1]; },
    };
    const presenter = new LoginPresenter({ auth, dialog, enter: async session => { entered.push(session); } },
        { available, label: '抖音' }, state => states.push(state));
    return { presenter, auth, dialog, calls, states, entered };
}

test('游客登录未完成时，重复点击和改点平台都不会发起新请求或弹出账号选择', async () => {
    const pending = Promise.withResolvers();
    const { presenter, auth, dialog, calls, states, entered } = setup(() => pending.promise);
    const first = presenter.login('guest');
    const second = presenter.login('platform');
    auth.hasGuestCredential = () => true;
    const third = presenter.login('platform');
    const fourth = presenter.login('guest');
    assert.deepEqual(dialog.actions, []);
    assert.deepEqual(calls, ['resume']);
    assert.deepEqual(states, [{ phase: 'login', source: 'guest' }]);
    pending.resolve({ playerId: 'guest-user' });
    await Promise.all([first, second, third, fourth]);
    assert.deepEqual(states.slice(1), [{ phase: 'enter', source: 'guest' }]);
    assert.deepEqual(entered, [{ playerId: 'guest-user' }]);
});

test('游客登录断网或接口缺失时停留在登录页，重试成功后才进入大厅', async () => {
    for (const code of ['NETWORK_ERROR', 'GUEST_LOGIN_UNAVAILABLE']) {
        const { presenter, dialog, calls, states, entered } = setup(async () => {
            if (calls.length === 1) throw new AuthError(code, '登录失败');
            return { playerId: 'guest-user' };
        }, false);
        await presenter.login('guest');
        assert.deepEqual(states.at(-1), { phase: 'failed', message: '登录失败' });
        assert.deepEqual(dialog.actions, []);
        assert.deepEqual(entered, []);
        await presenter.login('guest');
        assert.deepEqual(calls, ['resume', 'resume']);
        assert.deepEqual(entered, [{ playerId: 'guest-user' }]);
    }
});

test('重复释放只关闭一次弹窗，迟到的登录成功或失败都不会再更新页面', async () => {
    for (const success of [true, false]) {
        const pending = Promise.withResolvers();
        const { presenter, dialog, states, entered } = setup(() => pending.promise);
        const task = presenter.login('guest');
        const before = dialog.closes;
        presenter.dispose();
        presenter.dispose();
        assert.equal(dialog.closes, before + 1);
        if (success) pending.resolve({ playerId: 'late' });
        else pending.reject(new AuthError('GUEST_CREDENTIAL_INVALID', '凭证失效'));
        await task;
        assert.deepEqual(states, [{ phase: 'login', source: 'guest' }]);
        assert.deepEqual(entered, []);
        assert.deepEqual(dialog.actions, []);
    }
});

test('游客凭证失效后取消不会替换，只有明确确认才会创建新账号', async () => {
    const { presenter, dialog, calls, states, entered } = setup(async mode => {
        if (mode === 'resume') throw new AuthError('GUEST_CREDENTIAL_INVALID', '凭证失效');
        return { playerId: 'new' };
    });
    await presenter.login('guest');
    assert.deepEqual(states.at(-1), { phase: 'failed', message: '凭证失效' });
    await dialog.action('取消')?.();
    assert.deepEqual(calls, ['resume']);
    await presenter.login('guest');
    assert.deepEqual(calls, ['resume', 'resume']);
    await dialog.action('新建账号')();
    assert.deepEqual(calls, ['resume', 'resume', 'replaceInvalid']);
    assert.deepEqual(entered, [{ playerId: 'new' }]);
    assert.deepEqual(states.at(-1), { phase: 'enter', source: 'guest' });
});

test('游客已绑定时，只有支持平台登录的环境能切换到对应的账号', async () => {
    const bound = async () => { throw new AuthError('GUEST_ALREADY_BOUND', '已绑定'); };
    const web = setup(bound, false);
    await web.presenter.login('guest');
    assert.deepEqual(web.dialog.actions.map(([label]) => label), ['知道了']);
    await web.presenter.login('platform');
    assert.deepEqual(web.calls, ['resume']);
    const mini = setup(bound);
    await mini.presenter.login('guest');
    assert.deepEqual(mini.calls, ['resume']);
    await mini.dialog.action('抖音登录')();
    assert.deepEqual(mini.calls, ['resume', 'platform']);
    assert.deepEqual(mini.states.at(-1), { phase: 'enter', source: 'platform' });
    assert.deepEqual(mini.entered, [{ playerId: 'platform-user' }]);
});

test('离开登录页后，旧弹窗的确认回调不能再替换游客凭证', async () => {
    const { presenter, dialog, calls } = setup(async () => { throw new AuthError('GUEST_CREDENTIAL_INVALID', '失效'); });
    await presenter.login('guest');
    const confirm = dialog.action('新建账号');
    presenter.dispose();
    await confirm();
    assert.deepEqual(calls, ['resume']);
    assert.deepEqual(dialog.actions, []);
});
