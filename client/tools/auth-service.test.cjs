const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { AuthService, readBalance, readInventory } = requireClient('game/AuthService');
const { SafeStorage } = requireClient('SafeStorage');
const { NetworkManager } = requireClient('network/NetworkManager');
const credential = 'trendytoys.auth.guestCredential.v1';
const sessionKey = 'trendytoys.auth.session.v1';

function setup(post, writable = true, provider = {}) {
    const saved = new Map();
    const api = { post };
    const net = new NetworkManager({ async request(url, { method, headers, body }) {
        assert.equal(method, 'POST');
        const options = headers.Authorization ? { token: headers.Authorization.slice('Bearer '.length) } : undefined;
        const data = await api.post(new URL(url).pathname, body, options);
        return { statusCode: data?.ok === false ? 400 : 200, data };
    } }, 'https://auth.invalid');
    const backend = {
        get: (key, fallback) => saved.get(key) ?? fallback,
        set: (key, value) => saved.set(key, value),
        remove: key => saved.delete(key),
    };
    const storage = new SafeStorage(backend);
    if (!writable) storage.set = () => false;
    const service = new AuthService(provider, net, storage);
    return { service, saved, api, storage, backend };
}
const response = () => ({ ok: true, data: {
    guest_key: 'a'.repeat(64), game_token: 'server-token',
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    player: { player_id: 'server-player', display_name: '匿名玩家' },
} });

test('guest waits for server, persists credentials and resumes after logout', async () => {
    let finish;
    const calls = [];
    const { service, saved, api } = setup((path, body) => {
        calls.push([path, JSON.stringify(body)]);
        return new Promise(resolve => { finish = resolve; });
    });
    const pending = service.loginGuest();
    assert.equal(saved.size, 0);
    assert.deepEqual(calls, [['/v1/auth/guest', '{}']]);
    finish(response());
    const session = await pending;
    assert.equal(session.playerId, 'server-player');
    assert.equal(session.token, 'server-token');
    service.logout();
    assert.equal(service.loadSession(), null);
    api.post = async (path, body) => {
        assert.equal(body.guest_key, 'a'.repeat(64));
        return response();
    };
    assert.equal((await service.loginGuest()).playerId, session.playerId);
});

test('failures never create a local guest session', async () => {
    for (const post of [
        async () => { throw new Error('offline'); },
        async () => ({ ok: false, error: { code: 'PLAYER_BLOCKED', message: 'blocked' } }),
        async () => ({ ok: true, data: { player: { player_id: 'incomplete' } } }),
        async () => ({ ok: true, data: { ...response().data, expires_at: '2000-01-01T00:00:00Z' } }),
        async () => ({ ok: true, data: { ...response().data, game_token: ' ' } }),
    ]) {
        const { service, saved } = setup(post);
        await assert.rejects(service.loginGuest());
        assert.equal(saved.size, 0);
    }
    const { service } = setup(async () => response(), false);
    await assert.rejects(service.loginGuest(), { code: 'STORAGE_ERROR' });
});

test('开发服缺游客路由时提示接口不可用，原游客凭证与已保存的会话不受影响', async () => {
    const { saved, storage, service } = setup(response);
    await service.loginGuest();
    const before = [...saved];
    for (const data of [{ ok: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }, null]) {
        const api = new NetworkManager({ request: async () => ({ statusCode: 404, data }) }, 'https://example.invalid');
        const real = new AuthService({}, api, storage);
        await assert.rejects(real.loginGuest(), { code: 'GUEST_LOGIN_UNAVAILABLE', message: '游客登录接口暂未开放' });
        assert.deepEqual([...saved], before);
    }
});

test('legacy offline guest sessions and expired server sessions are rejected', () => {
    const { service, saved } = setup(async () => response());
    const session = { mode: 'guest', accountId: 'old', playerId: 'old', displayName: '游客', token: null };
    saved.set(sessionKey, JSON.stringify(session));
    assert.equal(service.loadSession(), null);
    session.token = 'expired';
    session.expiresAt = '2000-01-01T00:00:00Z';
    saved.set(sessionKey, JSON.stringify(session));
    assert.equal(service.loadSession(), null);
});

test('读取异常时不发建号请求，存储恢复后仍使用原凭证', async () => {
    const bodies = [];
    const { saved, service, backend } = setup(async (_, body) => { bodies.push(body); return response(); });
    const key = response().data.guest_key;
    saved.set(credential, JSON.stringify(key));
    const get = backend.get;
    backend.get = () => { throw Error('read failed'); };
    await assert.rejects(service.loginGuest(), { code: 'STORAGE_ERROR' });
    assert.deepEqual(bodies, []);
    assert.equal(saved.get(credential), JSON.stringify(key));
    backend.get = get;
    await service.loginGuest();
    assert.deepEqual(bodies, [{ guest_key: key }]);
});

test('无效凭证需确认重建，建号失败保留本地原值', async () => {
    for (const bad of ['{', 'null', '"bad"', JSON.stringify('b'.repeat(64))]) {
        const { service, saved, api } = setup(async () => ({ ok: false, error: { code: 'GUEST_CREDENTIAL_INVALID' } }));
        saved.set(credential, bad);
        await assert.rejects(service.loginGuest(), { code: 'GUEST_CREDENTIAL_INVALID' });
        api.post = async () => { throw Error('offline'); };
        await assert.rejects(service.loginGuest('replaceInvalid'), { code: 'NETWORK_ERROR' });
        assert.equal(saved.get(credential), bad);
        api.post = async (_, body) => { assert.deepEqual(body, {}); return response(); };
        await service.loginGuest('replaceInvalid');
        assert.equal(saved.get(credential), JSON.stringify(response().data.guest_key));
    }
});

test('确认前凭证已变更时保留新凭证，响应身份不符时不覆盖', async () => {
    const { service, saved, api } = setup(async () => ({ ok: false, error: { code: 'GUEST_CREDENTIAL_INVALID' } }));
    saved.set(credential, JSON.stringify('b'.repeat(64)));
    await assert.rejects(service.loginGuest());
    const current = 'c'.repeat(64);
    saved.set(credential, JSON.stringify(current));
    api.post = async (_, body) => { assert.equal(body.guest_key, current); return response(); };
    await assert.rejects(service.loginGuest('replaceInvalid'), { code: 'LOGIN_FAILED' });
    assert.equal(saved.get(credential), JSON.stringify(current));
    assert.equal(service.loadSession(), null);
});

test('旧存档读取失败与缺失分开，迁移写入成功后再删除明文', () => {
    const { backend, saved } = setup();
    const old = new Map([[credential, JSON.stringify('a'.repeat(64))]]);
    const legacy = { getItem() { throw Error('unavailable'); }, removeItem: key => old.delete(key) };
    const storage = new SafeStorage(backend, legacy);
    assert.equal(storage.read(credential).status, 'unavailable');
    legacy.getItem = key => old.get(key) ?? null;
    assert.equal(storage.read('other').status, 'missing');
    assert.equal(storage.read(credential).value, 'a'.repeat(64));
    assert.equal(old.size, 0);
    assert.equal(saved.get(credential), JSON.stringify('a'.repeat(64)));
});

test('平台登录走注入的网关和超时设置，保存会话失败可重试', async () => {
    const { storage } = setup();
    const provider = { option: { id: 'test', available: true }, login: async () => ({
        endpoint: '/v1/auth/test', payload: { code: 'demo' },
    }) };
    const api = new NetworkManager({ async request(url, options) {
        assert.equal(url, 'https://test.invalid/api/v1/auth/test');
        assert.equal(options.timeoutMs, 4321);
        assert.deepEqual(options.body, { code: 'demo' });
        return { statusCode: 200, data: response() };
    } }, 'https://test.invalid/api/', 4321);
    const service = new AuthService(provider, api, storage);
    const write = storage.set;
    storage.set = () => false;
    await assert.rejects(service.loginPlatform(), { code: 'STORAGE_ERROR' });
    storage.set = write;
    const session = await service.loginPlatform();
    assert.equal(session.mode, 'test');
    assert.deepEqual(service.loadSession(), session);
});

function bound(platform = 'wechat', changes = {}) {
    const { player, expires_at } = response().data;
    return { ok: true, data: { platform, game_token: 'platform-token', player, expires_at, ...changes } };
}

async function guestFixture(id = 'wechat') {
    let sequence = 0;
    const provider = {
        option: { id, label: id === 'wechat' ? '微信' : '抖音', available: true },
        login: async () => ({
            endpoint: '/v1/auth/' + id, payload: { code: 'fresh-' + (++sequence), nickname: 'ignored' },
        }),
    };
    const fixture = setup(response, true, provider);
    const guest = await fixture.service.loginGuest();
    fixture.api.post = async () => bound(id);
    return { ...fixture, guest, provider };
}

test('微信和抖音绑定使用游客令牌和新 code，成功后原角色改用平台会话', async () => {
    for (const id of ['wechat', 'douyin']) {
        const { service, guest, api, saved } = await guestFixture(id);
        assert.equal(service.hasGuestCredential(), true);
        const calls = [];
        api.post = async (...args) => {
            calls.push(args);
            if (calls.length === 1) throw Error('timeout');
            return bound(id);
        };
        await assert.rejects(service.bindPlatform(guest), { code: 'NETWORK_ERROR', message: /重试.*登录恢复/ });
        assert.deepEqual(service.loadSession(), guest);
        assert.equal(service.hasGuestCredential(), true);
        const session = await service.bindPlatform(guest);
        assert.deepEqual(calls, [1, 2].map(i => [
            '/v1/auth/bind/' + id, { code: 'fresh-' + i }, { token: guest.token },
        ]));
        assert.equal(session.mode, id);
        assert.equal(session.token, 'platform-token');
        assert.equal(session.playerId, guest.playerId);
        assert.equal(session.accountId, guest.accountId);
        assert.deepEqual(service.loadSession(), session);
        assert.equal(saved.has(credential), false);
        assert.equal(service.hasGuestCredential(), false);
    }
});

test('绑定冲突或回包不可信时，保留游客并禁止自动普通登录', async () => {
    for (const reply of [
        { ok: false, error: { code: 'PLATFORM_ALREADY_BOUND', message: '已有角色' } },
        null, bound('douyin'), bound('wechat', { platform: undefined }),
        bound('wechat', { player: { player_id: 'other' } }),
        bound('wechat', { game_token: '' }), bound('wechat', { expires_at: '2000-01-01T00:00:00Z' }),
    ]) {
        const { service, guest, api, saved } = await guestFixture();
        const before = new Map(saved);
        const paths = [];
        api.post = async path => { paths.push(path); return reply; };
        await assert.rejects(service.bindPlatform(guest), { code: reply?.error?.code || 'BIND_FAILED' });
        assert.deepEqual(saved, before);
        assert.deepEqual(paths, ['/v1/auth/bind/wechat']);
    }
});

test('过期、已退出、非游客、抖音匿名凭证都不发绑定请求', async () => {
    const { service, provider, guest, api } = await guestFixture('douyin');
    let posts = 0;
    api.post = async () => { posts++; };
    for (const change of [{ expiresAt: '2000-01-01T00:00:00Z' }, { mode: 'douyin' }, { token: 'stale' }]) {
        await assert.rejects(service.bindPlatform({ ...guest, ...change }), { code: 'GUEST_SESSION_INVALID' });
    }
    provider.login = async () => ({ endpoint: '/v1/auth/douyin', payload: { anonymous_code: 'anonymous' } });
    await assert.rejects(service.bindPlatform(guest), { code: 'NO_CREDENTIAL' });
    assert.deepEqual(service.loadSession(), guest);
    service.logout();
    await assert.rejects(service.bindPlatform(guest), { code: 'GUEST_SESSION_INVALID' });
    assert.equal(posts, 0);
});

test('取码期间退出不提交，绑定返回时不覆盖已变更的凭证或会话', async () => {
    const { service, provider, guest, api } = await guestFixture();
    const login = provider.login;
    provider.login = async () => { service.logout(); return login(); };
    let posts = 0;
    api.post = async () => { posts++; return bound(); };
    await assert.rejects(service.bindPlatform(guest), { code: 'GUEST_SESSION_INVALID' });
    assert.equal(posts, 0);
    assert.equal(service.loadSession(), null);

    for (const [key, value] of [[credential, 'b'.repeat(64)], [sessionKey, { ...guest, token: 'new' }]]) {
        const f = await guestFixture();
        const expected = new Map(f.saved).set(key, JSON.stringify(value));
        f.api.post = async () => { f.saved.set(key, JSON.stringify(value)); return bound(); };
        await assert.rejects(f.service.bindPlatform(f.guest), { code: 'GUEST_SESSION_INVALID' });
        assert.deepEqual(f.saved, expected);
    }
});

test('绑定成功但本地写入失败时保留游客，续登得知已升级时只移除原凭证', async () => {
    for (const changed of [false, true]) {
        const { service, guest, storage, saved, api } = await guestFixture();
        storage.set = () => false;
        await assert.rejects(service.bindPlatform(guest), { code: 'STORAGE_ERROR', message: /微信登录恢复/ });
        assert.deepEqual(service.loadSession(), guest);
        assert.equal(service.hasGuestCredential(), true);
        service.logout();
        api.post = async () => {
            if (changed) saved.set(credential, JSON.stringify('b'.repeat(64)));
            return { ok: false, error: { code: 'GUEST_ALREADY_BOUND' } };
        };
        await assert.rejects(service.loginGuest(), { code: 'GUEST_ALREADY_BOUND', message: /平台账号登录/ });
        assert.equal(service.loadSession(), null);
        assert.equal(service.hasGuestCredential(), changed);
    }
});

test('续登回包晚于绑定成功时不得恢复已失效的游客会话', async () => {
    const { service, guest, api } = await guestFixture();
    let finish;
    api.post = () => new Promise(resolve => { finish = resolve; });
    const pending = service.loginGuest();
    api.post = async () => bound();
    const session = await service.bindPlatform(guest);
    finish(response());
    await assert.rejects(pending, { code: 'GUEST_SESSION_INVALID' });
    assert.deepEqual(service.loadSession(), session);
    assert.equal(service.hasGuestCredential(), false);
});

test('损坏和暂时无法读取的游客凭证均需提示切换账号', () => {
    const { service, saved, backend } = setup();
    assert.equal(service.hasGuestCredential(), false);
    saved.set(credential, '{');
    assert.equal(service.hasGuestCredential(), true);
    backend.get = () => { throw Error('offline'); };
    assert.equal(service.hasGuestCredential(), true);
});

test('积分仅接受无符号 32 位整数，旧会话和异常字段不冒充零积分', async () => {
    for (const balance of [0, 1, 2 ** 32 - 1]) assert.equal(readBalance(balance), balance);
    for (const bad of [undefined, null, false, '', '100', {}, [1], -1, 1.5, 2 ** 32, NaN, Infinity]) {
        assert.equal(readBalance(bad), undefined);
    }
    const { service, saved, guest, api } = await guestFixture();
    assert.equal(guest.balance, undefined);
    assert.equal(service.loadSession().balance, undefined);
    saved.set(sessionKey, JSON.stringify({ ...guest, balance: -1 }));
    assert.equal(service.loadSession().balance, undefined);
    for (const balance of [125, 0, '125', null]) {
        const reply = bound();
        reply.data.player.balance = balance;
        api.post = () => reply;
        const session = await service.loginPlatform();
        const expected = typeof balance === 'number' ? balance : undefined;
        assert.equal(session.balance, expected);
        assert.equal(service.loadSession().balance, expected);
    }
});

test('库存刷新能更新和清零积分，只有物品变化时保留上次有效积分', async () => {
    const reply = response();
    reply.data.player.balance = 35;
    const { service } = setup(() => reply);
    const guest = await service.loginGuest();
    assert.equal(guest.balance, 35);
    assert.equal(service.loadSession().balance, 35);
    service.updateInventory(guest, { gem: 100 }, 75);
    assert.equal(guest.balance, 75);
    assert.equal(service.loadSession().balance, 75);
    service.updateInventory(guest, { gem: 20 });
    assert.equal(guest.balance, 75);
    assert.equal(service.loadSession().balance, 75);
    service.updateInventory(guest, {}, 0);
    assert.equal(guest.balance, 0);
    assert.equal(service.loadSession().balance, 0);
});

test('积分明细更新当前会话和缓存的余额，保留已写入的新物品', async () => {
    const { service, guest, saved } = await guestFixture();
    service.updateInventory(guest, { gem: 1600 }, 35);
    saved.set(sessionKey, JSON.stringify({ ...guest, inventory: { gem: 1440, char001001: 1 } }));
    service.updateInventory(guest, undefined, 0);
    assert.equal(guest.balance, 0);
    assert.equal(service.loadSession().balance, 0);
    assert.deepEqual(service.loadSession().inventory, { gem: 1440, char001001: 1 });
});

test('游客正式库存只保留有效道具和正整数，读档时也过滤异常值', async () => {
    const valid = { energy: 68, coin: 100, gem: 20, packs: 3, toys: 4, cards: 5, char001001: 1 };
    const invalid = {
        ['__proto__']: 1, prototype: 2, constructor: 3, toString: 4, '': 5, 'bad key': 6,
        zero: 0, debt: -1, part: 1.5, overflow: 2 ** 32, text: '10', inf: Infinity, nan: NaN,
    };
    const reply = response();
    reply.data.player.inventory = { ...valid, ...invalid };
    const { service, saved } = setup(() => reply);
    const guest = await service.loginGuest();
    reply.data.player.inventory.coin = 999;
    assert.deepEqual(guest.inventory, valid);
    assert.deepEqual(JSON.parse(saved.get(sessionKey)).inventory, valid);
    assert.equal(Object.isFrozen(guest.inventory), true);
    saved.set(sessionKey, JSON.stringify({ ...guest, inventory: { ...valid, ...invalid } }));
    assert.deepEqual(service.loadSession().inventory, valid);
});

test('平台登录保留空库存，兼容旧服务端和异常可选字段', async () => {
    const { service, api, guest } = await guestFixture();
    assert.equal(guest.inventory, undefined);
    for (const inventory of [{ coin: 12 }, {}, undefined, null, [1, 2], 'bad']) {
        const reply = bound();
        reply.data.player.inventory = inventory;
        api.post = async () => reply;
        const session = await service.loginPlatform();
        const expected = inventory && typeof inventory === 'object' && !Array.isArray(inventory) ? inventory : undefined;
        assert.deepEqual(session.inventory, expected);
        assert.deepEqual(service.loadSession().inventory, expected);
    }
});

test('绑定直接采用服务器新库存，忽略原游客会话的迟到回包', async () => {
    const { service, api } = await guestFixture('douyin');
    const resume = response();
    resume.data.player.inventory = { coin: 17, char001001: 1 };
    resume.data.player.balance = 25;
    api.post = () => resume;
    const guest = await service.loginGuest();
    const reply = bound('douyin');
    reply.data.player.inventory = { coin: 15, gem: 20 };
    reply.data.player.balance = 40;
    api.post = () => reply;
    const boundSession = await service.bindPlatform(guest);
    service.updateInventory(guest, { gem: 1000 }, 500);
    assert.equal(boundSession.balance, 40);
    assert.equal(service.loadSession().balance, 40);
    assert.equal(guest.balance, 25);
    assert.deepEqual(boundSession.inventory, { coin: 15, gem: 20 });
    assert.deepEqual(service.loadSession().inventory, boundSession.inventory);
    assert.deepEqual(guest.inventory, { coin: 17, char001001: 1 });
});

test('正式账号更新库存时整份替换并过滤异常数量，缓存写入失败不影响已经结算的结果', async () => {
    const { service, storage } = await guestFixture();
    const session = await service.loginPlatform();
    const incoming = { coin: 12, gem: 0, char001001: 1, bad: -1 };
    assert.deepEqual(readInventory(incoming), { coin: 12, char001001: 1 });
    service.updateInventory(session, incoming);
    incoming.coin = 999;
    assert.deepEqual(session.inventory, { coin: 12, char001001: 1 });
    assert.equal(Object.isFrozen(session.inventory), true);
    assert.deepEqual(service.loadSession(), session);
    service.updateInventory(session, {});
    assert.deepEqual(service.loadSession().inventory, {});
    storage.set = () => false;
    service.updateInventory(session, { coin: 30 });
    assert.deepEqual(session.inventory, { coin: 30 });
    assert.deepEqual(service.loadSession().inventory, {});
});

test('游客库存按服务端快照整份替换，并在续登时读取最新库存', async () => {
    const { service, saved, guest, api } = await guestFixture();
    service.updateInventory(guest, { coin: 10000, gem: 1440 });
    assert.deepEqual(guest.inventory, { coin: 10000, gem: 1440 });
    assert.deepEqual(service.loadSession(), guest);
    service.updateInventory(guest, { coin: 10000 });
    assert.deepEqual(service.loadSession().inventory, { coin: 10000 });
    service.logout();
    assert.equal(saved.has(credential), true);
    api.post = () => {
        const reply = response();
        reply.data.game_token = 'resumed-token';
        reply.data.player.inventory = { coin: 5000 };
        return reply;
    };
    const resumed = await service.loginGuest();
    service.updateInventory(guest, { coin: 1 });
    assert.deepEqual(resumed.inventory, { coin: 5000 });
    assert.deepEqual(service.loadSession(), resumed);
});

test('切换账号、重新登录和登出后均不能用旧库存回包覆盖当前会话', async () => {
    const { service, saved } = await guestFixture();
    const old = await service.loginPlatform();
    for (const change of [{ token: 'new' }, { loginAt: old.loginAt + 1 }, { playerId: 'other' },
        { accountId: 'other' }, { mode: 'douyin' }, { expiresAt: '2000-01-01T00:00:00Z' }]) {
        const current = JSON.stringify({ ...old, ...change, inventory: { gem: 100 }, balance: 70 });
        saved.set(sessionKey, current);
        service.updateInventory(old, { gem: 1 }, 12);
        service.updateInventory(old, undefined, 50);
        assert.equal(saved.get(sessionKey), current);
        assert.equal(old.inventory, undefined);
        assert.equal(old.balance, undefined);
    }
    service.logout();
    service.updateInventory(old, { gem: 1 });
    assert.equal(service.loadSession(), null);
});
