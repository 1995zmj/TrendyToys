const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { AuthService } = requireClient('game/AuthService');
const { SafeStorage } = requireClient('SafeStorage');
const { GameApi } = requireClient('game/GameApi');
const credential = 'trendytoys.auth.guestCredential.v1';
const sessionKey = 'trendytoys.auth.session.v1';

function setup(post, writable = true, provider = {}) {
    const saved = new Map();
    const api = { available: true, post };
    const backend = {
        get: (key, fallback) => saved.get(key) ?? fallback,
        set: (key, value) => saved.set(key, value),
        remove: key => saved.delete(key),
    };
    const storage = new SafeStorage(backend);
    if (!writable) storage.set = () => false;
    const service = new AuthService(provider, api, storage);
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
    ]) {
        const { service, saved } = setup(post);
        await assert.rejects(service.loginGuest());
        assert.equal(saved.size, 0);
    }
    const { service } = setup(async () => response(), false);
    await assert.rejects(service.loginGuest(), { code: 'STORAGE_ERROR' });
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
    const api = new GameApi({ async request(url, options) {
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
