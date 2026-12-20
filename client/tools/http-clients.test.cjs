const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { BrowserHttpClient, MiniGameHttpClient } = requireClient('platform/HttpClients');
const { PlatformHttpError } = requireClient('platform/PlatformTypes');

const url = 'https://game.example.invalid/v1/wish/draw';
const headers = { 'content-type': 'application/json', Authorization: 'Bearer demo' };
const body = { count: 1, pool_id: 'moon', request_key: 'wish:1' };
const denied = { ok: false, error: { code: 'INSUFFICIENT_GEMS' } };
const networkError = error => error instanceof PlatformHttpError &&
    error.code === 'NETWORK_ERROR' && !error.message.includes('sensitive');

test('小游戏保留 JSON 对象、鉴权头、超时和业务错误，后续公开请求不携带上次的参数', async () => {
    const calls = [];
    const client = new MiniGameHttpClient({ request: options => calls.push(options) });
    const post = client.request(url, { method: 'POST', body, headers, timeoutMs: 1234 });
    const get = client.request(url);
    const [first, second] = calls;
    assert.equal(first.url, url);
    assert.equal(first.method, 'POST');
    assert.deepEqual(first.data, body);
    assert.deepEqual(first.header, headers);
    assert.equal(first.timeout, 1234);
    assert.equal(second.method, 'GET');
    assert.deepEqual(second.header, {});
    assert.equal(second.data, undefined);
    assert.equal(second.timeout, 8000);
    second.success({ statusCode: 200, data: { ok: true } });
    first.success({ statusCode: 409, data: JSON.stringify(denied) });
    assert.deepEqual(await post, { statusCode: 409, data: denied });
    assert.deepEqual(await get, { statusCode: 200, data: { ok: true } });
});

test('小游戏区分非 JSON 网关响应、宿主缺失和网络失败', async () => {
    const gateway = new MiniGameHttpClient({ request: opt => opt.success({ statusCode: 503, data: '<html>' }) });
    assert.deepEqual(await gateway.request(url), { statusCode: 503, data: null });
    await assert.rejects(new MiniGameHttpClient({}).request(url), { code: 'UNSUPPORTED' });
    for (const request of [
        opt => opt.fail({ errMsg: 'sensitive' }),
        () => { throw Error('sensitive'); },
    ]) await assert.rejects(new MiniGameHttpClient({ request }).request(url), networkError);
});

test('Web 使用 JSON 发送请求，登录和鉴权请求禁止重定向，公开查询仍可跳转', async t => {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (target, init) => {
        calls.push({ target, ...init });
        return new Response(JSON.stringify(denied), { status: 409 });
    });
    const client = new BrowserHttpClient();
    const result = await client.request(url, { method: 'POST', headers, body });
    assert.deepEqual(result, { statusCode: 409, data: denied });
    assert.equal(calls[0].target, url);
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].headers, headers);
    assert.equal(calls[0].body, JSON.stringify(body));
    await client.request(url, { method: 'POST', body: { guest_key: 'demo' } });
    await client.request(url, { headers: { authorization: 'Bearer demo' } });
    await client.request('https://game.example.invalid/v1/wish/pools');
    assert.deepEqual(calls.map(call => call.redirect), ['error', 'error', 'error', 'follow']);
    assert.equal(calls[3].headers, undefined);
    assert.equal(calls[3].body, undefined);
});

test('Web 非 JSON 保留 HTTP 状态，断网或响应流中断时报告网络错误', async t => {
    const client = new BrowserHttpClient();
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<html>', { status: 401 }));
    assert.deepEqual(await client.request(url), { statusCode: 401, data: null });
    fetch.mock.mockImplementation(async () => { throw Error('sensitive'); });
    await assert.rejects(client.request(url), networkError);
    fetch.mock.mockImplementation(async () => ({
        status: 200, json: async () => { throw TypeError('sensitive'); },
    }));
    await assert.rejects(client.request(url), networkError);
});

test('Web 超时覆盖响应体读取，正常完成后移除定时器', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const client = new BrowserHttpClient();
    const reading = Promise.withResolvers();
    t.mock.method(globalThis, 'fetch', async (target, { signal }) => ({
        status: 200,
        json: async () => {
            reading.resolve(signal);
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        },
    }));
    const pending = client.request(url, { timeoutMs: 300 });
    const signal = await reading.promise;
    t.mock.timers.tick(299);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(signal.aborted, true);
    await assert.rejects(pending, networkError);
    let completed;
    globalThis.fetch.mock.mockImplementation(async (target, { signal }) => {
        completed = signal;
        return new Response('{}');
    });
    await client.request(url, { timeoutMs: 300 });
    t.mock.timers.tick(300);
    assert.equal(completed.aborted, false);
});
