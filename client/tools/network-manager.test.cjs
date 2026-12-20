const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { NetworkManager, NetworkError } = requireClient('network/NetworkManager');
const { PlatformHttpError } = requireClient('platform/PlatformTypes');

const gateway = 'https://game.example.invalid/api/';
const manager = (request, log) => new NetworkManager({ request }, gateway, 8000, { log });
const ok = data => ({ statusCode: 200, data: { ok: true, data } });
const denied = code => ({ ok: false, error: { code, message: '服务端提示' } });

test('游戏接口解包 2xx，业务错误保留真实 HTTP 状态和错误码，兼容旧网关', async () => {
    for (const [statusCode, data] of [[200, 0], [201, { player: 'demo' }]]) {
        const net = manager(async () => ({ statusCode, data: { ok: true, statusCode: 503, data } }));
        assert.deepEqual(await net.post('/v1/auth/guest', {}), data);
    }
    for (const [statusCode, data, code] of [
        [200, denied('LOGIN_FAILED'), 'LOGIN_FAILED'],
        [401, null, 'UNAUTHENTICATED'],
        [401, denied('GUEST_ALREADY_BOUND'), 'GUEST_ALREADY_BOUND'],
        [404, null, 'NOT_FOUND'],
        [409, denied('INSUFFICIENT_GEMS'), 'INSUFFICIENT_GEMS'],
        [503, denied('WISH_CATALOG_UNAVAILABLE'), 'WISH_CATALOG_UNAVAILABLE'],
    ]) {
        const net = manager(async () => ({ statusCode, data }));
        await assert.rejects(net.get('/v1/inventory'), {
            name: 'NetworkError', kind: 'server', code, statusCode,
            ...(data ? { serverMessage: data.error.message } : {}),
        });
    }
});

test('拒绝缺失、矛盾、无效的响应包，区分传输故障和 HTTP 错误', async () => {
    for (const [statusCode, data] of [
        [200, null], [200, []], [200, { ok: true }], [200, { ok: true, data: {}, error: {} }],
        [409, denied('invalid code')], [500, { ok: true, data: {}, statusCode: 200 }], [502, null],
    ]) {
        const net = manager(async () => ({ statusCode, data }));
        await assert.rejects(net.get('/v1/inventory'), { kind: 'response', code: 'INVALID_RESPONSE', statusCode });
    }
    for (const response of [null, { statusCode: 0 }, { statusCode: 600 }]) {
        await assert.rejects(manager(async () => response).get('/v1/inventory'), { kind: 'transport', code: 'NETWORK_ERROR' });
    }
    const unsupported = manager(() => { throw new PlatformHttpError('UNSUPPORTED', '缺少平台接口'); });
    await assert.rejects(unsupported.get('/v1/inventory'), { kind: 'config', code: 'UNSUPPORTED' });
});

test('并行 GET 独立完成，令牌只用于本次请求，公开请求不继承鉴权头', async () => {
    const pending = [];
    const net = manager((url, options) => {
        const { promise, resolve } = Promise.withResolvers();
        pending.push({ url, ...options, resolve });
        return promise;
    });
    const calls = ['a', 'a', 'b', undefined].map(token => net.get('/v1/inventory', { token }));
    assert.equal(pending.length, calls.length);
    assert.deepEqual(pending.map(r => r.headers.Authorization), ['Bearer a', 'Bearer a', 'Bearer b', undefined]);
    for (const req of pending) {
        assert.equal(req.url, gateway + 'v1/inventory');
        assert.equal(req.method, 'GET');
    }
    pending.reverse().forEach((req, i) => req.resolve(ok(i)));
    assert.deepEqual(await Promise.all(calls), [3, 2, 1, 0]);
});

test('诊断不包含凭证、查询参数、请求体、返回数据或原始错误，记录失败不影响业务', async () => {
    const messages = [];
    let attempts = 0;
    const net = manager(async () => {
        if (++attempts === 1) return ok({ game_token: 'private-response' });
        throw Error('private-error');
    }, line => { messages.push(line); throw Error('logger'); });
    const post = () => net.post('/v1/auth/bind/wechat?x=private-query', { code: 'private-body' }, { token: 'private-token' });
    assert.deepEqual(await post(), { game_token: 'private-response' });
    await assert.rejects(post(), err => err instanceof NetworkError &&
        err.code === 'NETWORK_ERROR' && !err.message.includes('private-error'));
    assert.equal(attempts, 2);
    assert.equal(messages.length, 2);
    assert.doesNotMatch(messages.join('\n'), /private-|Bearer/);
});

test('未选服、非法游戏路径和超时设置在调用平台前拒绝', async () => {
    let calls = 0;
    const request = () => { calls++; return ok({}); };
    const net = manager(request);
    await assert.rejects(new NetworkManager({ request }, '').get('/v1/inventory'), { code: 'UNSUPPORTED' });
    for (const path of ['', 'v1/path', 'https://other.example.invalid', '//other', '/v1\\path', '/v1#frag',
        '/a b', '/../inventory', '/%2e%2e/inventory', '/v1/.%2E/inventory']) {
        await assert.rejects(net.get(path, { token: 'demo' }), { kind: 'config', code: 'INVALID_PATH' });
    }
    for (const timeoutMs of [0, -1, Infinity, NaN]) {
        await assert.rejects(net.get('/v1/inventory', { timeoutMs }), { code: 'INVALID_TIMEOUT' });
    }
    assert.equal(calls, 0);
});

test('宿主不回调时 POST 到期结束，迟到的响应不重发订单、不重复记录结果', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = [], messages = [];
    const late = Promise.withResolvers();
    const net = manager((url, options) => { calls.push(options); return late.promise; }, line => messages.push(line));
    const body = { request_key: 'wish:one' };
    const pending = net.post('/v1/wish/draw', body, { timeoutMs: 350 });
    assert.equal(calls[0].timeoutMs, 350);
    assert.equal(calls[0].headers['content-type'], 'application/json');
    assert.deepEqual(calls[0].body, body);
    t.mock.timers.tick(350);
    await assert.rejects(pending, { kind: 'transport', code: 'TIMEOUT' });
    late.resolve(ok({ inventory: {} }));
    t.mock.timers.tick(60000);
    await late.promise;
    assert.equal(calls.length, 1);
    assert.equal(messages.length, 1);
});
