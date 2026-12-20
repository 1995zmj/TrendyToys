const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const requireClient = require('./require-client.cjs');
const { GameApi } = requireClient('game/GameApi');
const { WishApi, WishApiError } = requireClient('game/wish/WishApi');
const { AccountWish } = requireClient('game/wish/AccountWish');
const { AuthService } = requireClient('game/AuthService');
const { SafeStorage } = requireClient('SafeStorage');
const { WishState } = requireClient('game/WishState');
const { readWishTables } = require('./wish-roster');
const { randomUUID } = require('node:crypto');

const session = { playerId: 'player1', token: 'test-token' };
const pool = {
    pool_id: 'moon', pool_version: 'a'.repeat(64), name: '月下星愿',
    cost_id: 'myTicket', unit_cost: 1, counts: [1, 10], start_at: null, end_at: '2031-03-01 00:00:00',
    pity_count: 10, pity_stars: 4,
    rewards: [
        { id: 'char000101', weight: 1, stars: 3, probability: 0.25, pity_probability: 0 },
        { id: 'char000102', weight: 3, stars: 5, probability: 0.75, pity_probability: 1 },
    ],
};
const request = { pool_id: 'moon', pool_version: pool.pool_version, request_key: 'wish:a', count: 1 };
const result = {
    ...request, operation_id: 'order', player_id: session.playerId, created_at: '2026-04-01T00:00:00.000Z',
    cost_id: 'myTicket', cost: 1, cost_before: 2, cost_after: 1, gem_before: 3, gem_after: 3,
    rewards: ['char000102'], new_skin_ids: ['char000102'], pity_before: 9, pity_draws: [1], pity_after: 0,
};
const inventory = { myTicket: 1, char000102: 1, gem: 3 };
const ok = data => ({ ok: true, data });
const client = reply => new WishApi(new GameApi({ request: reply }, 'https://example.invalid/'), session);
const dataApi = data => client(async () => ({ statusCode: 200, data: ok(data) }));
const malformed = { name: 'WishApiError', code: 'INVALID_RESPONSE', uncertain: true };

test('GET 和 POST 共用网关、超时、鉴权与响应包裹，公开列表不携带登录凭证', async () => {
    const calls = [];
    const api = client(async (url, options) => {
        calls.push([url, options]);
        const data = url.endsWith('/pools') ? { items: [pool] } : url.endsWith('/draw')
            ? { result, inventory } : { items: [result], inventory, pity_after: 2 };
        return { statusCode: 200, data: ok(data) };
    });
    assert.deepEqual(await api.pools(), [pool]);
    assert.deepEqual(await api.history('moon', 'wish:a'), { items: [result], inventory, pity_after: 2 });
    const response = await api.draw(request);
    assert.deepEqual(response, { inventory, result });
    assert.ok(Object.isFrozen(response.inventory));
    assert.deepEqual(calls.map(([url, { method }]) => [url, method]), [
        ['https://example.invalid/v1/wish/pools', 'GET'],
        ['https://example.invalid/v1/wish/history?pool_id=moon&limit=1&request_key=wish%3Aa', 'GET'],
        ['https://example.invalid/v1/wish/draw', 'POST'],
    ]);
    assert.equal(calls[0][1].headers.Authorization, undefined);
    assert.equal(calls[1][1].body, undefined);
    assert.deepEqual(calls[2][1].body, request);
    for (const [, options] of calls.slice(1)) {
        assert.equal(options.headers.Authorization, 'Bearer ' + session.token);
        assert.equal(options.timeoutMs, 8000);
    }
    const guest = new GameApi({ request: async (_, options) => {
        assert.equal(options.timeoutMs, 342);
        return { statusCode: 200, data: ok({ statusCode: 500 }) };
    } }, 'https://example.invalid/');
    assert.equal((await guest.get('/path', { timeoutMs: 342 })).statusCode, 200);
});

test('奖池结构、比例、保底、资源编号、重复项和日历均经校验', async () => {
    const pools = items => dataApi({ items }).pools();
    assert.deepEqual(await pools([]), []);
    await assert.rejects(pools([pool, pool]), malformed);
    const [a, b] = pool.rewards;
    for (const patch of [
        { name: '' }, { cost_id: 'points' }, { cost_id: 'char123456' }, { unit_cost: 0 },
        { counts: [1, 2] }, { pool_version: 'old' }, { pool_id: '..' }, { start_at: '2031-02-29 00:00:00' },
        { start_at: pool.end_at }, { pity_stars: 6 }, { pity_count: -1 }, { rewards: [a, a] },
        { rewards: [{ ...a, stars: 0 }, b] }, { rewards: [a, { ...b, id: 'char123' }] },
        { rewards: [{ ...a, probability: 0.75 }, { ...b, probability: 0.25 }] },
        { rewards: [a, { ...b, pity_probability: 0 }] }, { rewards: [a, { ...b, weight: -1 }] },
    ]) await assert.rejects(pools([{ ...pool, ...patch }]), malformed);
});

test('订单按玩家、请求、奖池、次数、费用及保底进度核对，拒绝不完整库存', async () => {
    for (const patch of [
        { player_id: 'other' }, { pool_id: 'other' }, { request_key: 'other' },
        { pool_version: 'b'.repeat(64) }, { count: 10 }, { cost: 2 }, { cost_id: 'gem' },
        { gem_after: 4 }, { operation_id: '' }, { created_at: 'invalid' }, { rewards: ['coin'] },
        { rewards: [] }, { new_skin_ids: ['char000101'] }, { pity_draws: [1, 1] },
        { pity_before: -1 }, { pity_after: 1 },
    ]) await assert.rejects(dataApi({ inventory, result: { ...result, ...patch } }).draw(request), malformed);
    for (const bad of [null, [], { gem: 0 }, { gem: -1 }, { gem: 2 ** 32 }, { gem: 1, coin: '2' }, { constructor: 1 }]) {
        await assert.rejects(dataApi({ inventory: bad, result }).draw(request), malformed);
    }
    for (const patch of [{ items: [result, result] }, { items: [{ ...result, request_key: 'b' }] }, { pity_after: -1 }]) {
        await assert.rejects(dataApi({ inventory, items: [result], pity_after: 0, ...patch }).history('moon', 'wish:a'), malformed);
    }
    const old = { request_key: 'old', player_id: session.playerId };
    const history = await dataApi({ inventory, items: [old] }).history();
    assert.deepEqual(history, { inventory, items: [], pity_after: 0 });
});

test('401 和物品目录等明确业务错误可确定失败，断网、未知 5xx、超时及格式错误须查单', async () => {
    const rejected = code => ({ ok: false, error: { code, message: session.token } });
    for (const [statusCode, data, code, uncertain] of [
        [401, null, 'UNAUTHENTICATED', false],
        [401, rejected('GUEST_ALREADY_BOUND'), 'GUEST_ALREADY_BOUND', false],
        [403, rejected('PLAYER_BLOCKED'), 'PLAYER_BLOCKED', false],
        [409, rejected('WISH_POOL_CHANGED'), 'WISH_POOL_CHANGED', false],
        [409, rejected('INSUFFICIENT_GEMS'), 'INSUFFICIENT_GEMS', false],
        [503, rejected('WISH_CATALOG_UNAVAILABLE'), 'WISH_CATALOG_UNAVAILABLE', false],
        [503, rejected('SERVICE_UNAVAILABLE'), 'SERVICE_UNAVAILABLE', true],
        [500, ok({ result, inventory }), 'INVALID_RESPONSE', true],
        [408, null, 'INVALID_RESPONSE', true],
        [200, { ok: true, data: null }, 'INVALID_RESPONSE', true],
        [0, null, 'NETWORK_ERROR', true],
    ]) {
        const api = client(async () => {
            if (!statusCode) throw new Error(session.token);
            return { statusCode, data };
        });
        await assert.rejects(api.draw(request), err => err instanceof WishApiError && err.code === code
            && err.uncertain === uncertain && /[\u4e00-\u9fff]/.test(err.message) && !err.message.includes(session.token));
    }
});

// 仅在包含后端依赖的完整工作区执行。使用独立内存仓库，所有请求限制在本机临时端口。
const localOnly = {
    skip: !existsSync(resolve(__dirname, '../../backend/node_modules/mysql2')) && '需要本机 backend 依赖',
};
async function platform(t) {
    process.env.NODE_ENV = 'test';
    process.env.DB_DRIVER = 'memory';
    const { createApp } = require('../../backend/src/index');
    const { createMemoryRepository } = require('../../backend/src/repositories/memory');
    const { wishPools } = require('../../backend/src/modules/wish/service');
    const selected = wishPools.find(pool => pool.isOpen(Date.now()));
    if (!selected) return;
    const { cost_id, unit_cost } = selected.info;
    const repo = createMemoryRepository({ [cost_id]: unit_cost * 10 });
    const server = createApp({ repo, cfg: {
        jwtSecret: 'offline-test-only', tokenTtlSeconds: 3600, wechat: { appId: 'wx-offline', mock: true },
    } });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await repo.close();
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const drop = new Set(['/v1/wish/draw']);
    const calls = [];
    const api = new GameApi({ async request(url, { method, headers, body }) {
        const target = new URL(url);
        assert.equal(target.origin, origin);
        calls.push(target);
        const response = await fetch(url, { method, headers, body: JSON.stringify(body), redirect: 'error' });
        const data = await response.json();
        if (response.ok && drop.delete(target.pathname)) throw new Error('response lost');
        return { statusCode: response.status, data };
    } }, origin);
    const saved = new Map();
    const storage = new SafeStorage({
        get: (key, fallback) => saved.get(key) ?? fallback,
        set: (key, value) => saved.set(key, value),
        remove: key => saved.delete(key),
    });
    const auth = new AuthService({
        option: { id: 'wechat', label: '微信', available: true },
        login: async () => ({ endpoint: '/v1/auth/wechat', payload: { code: 'offline-code' } }),
    }, api, storage);
    const player = await auth.loginPlatform();
    assert.equal(player.mode, 'wechat');
    assert.equal(player.inventory[cost_id], unit_cost * 10);
    return { api, auth, player, storage, selected, drop, calls };
}

test('真实 HTTP 订单提交后响应丢失，按原编号查询及重试都不会再次扣费', localOnly, async t => {
    const fixture = await platform(t);
    if (!fixture) return t.skip('当前没有开放的奖池');
    const { api, player } = fixture;
    const wish = new WishApi(api, player);
    const [current] = await wish.pools();
    const { cost_id } = current;
    const input = { pool_id: current.pool_id, pool_version: current.pool_version, request_key: 'test:retry', count: 10 };
    await assert.rejects(wish.draw(input), { code: 'NETWORK_ERROR', uncertain: true });
    const history = await wish.history(current.pool_id, input.request_key);
    assert.equal(history.items.length, 1);
    const retry = await wish.draw(input);
    assert.deepEqual(retry.result, history.items[0]);
    assert.equal(retry.inventory[cost_id], undefined);
    assert.equal(retry.result.pity_after, history.pity_after);
    assert.deepEqual((await wish.history()).inventory, retry.inventory);
    await assert.rejects(wish.draw({ ...input, count: 1 }), { code: 'REQUEST_KEY_REUSED', uncertain: false });
});

test('平台账号丢包后查单，查单也断网时重建会话恢复同笔订单、库存与保底', localOnly, async t => {
    const fixture = await platform(t);
    if (!fixture) return t.skip('当前没有开放的奖池');
    const { api, auth, player, storage, selected, drop, calls } = fixture;
    const { pool_id, cost_id, unit_cost } = selected.info;
    // 固定随机区间，当前配表的第一套为 3 星，便于验证未命中的进度确实恢复。
    const pick = selected.draw;
    t.mock.method(selected, 'draw', (count, misses) => pick(count, misses, () => 0));
    function start() {
        const session = auth.loadSession();
        assert.equal(session.playerId, player.playerId);
        const wish = new WishApi(api, session);
        const account = new AccountWish(wish, storage, player.playerId,
            snapshot => auth.updateInventory(session, snapshot), randomUUID);
        const state = new WishState(null, readWishTables(), () => assert.fail('正式账号不可本地抽取'));
        return { account, state, wish };
    }
    const { account, state } = start();
    await account.sync(state);
    assert.equal(state.pool.id, pool_id);
    assert.equal(state.pool.version, selected.info.pool_version);
    const first = await account.draw(state, 1, pool_id);
    assert.equal(calls.at(-1).searchParams.get('request_key'), first.request_key);
    assert.equal(account.unresolved, undefined);
    assert.equal(account.inventory[cost_id], unit_cost * 9);
    assert.equal(state.pity, first.pity_after);
    assert.ok(state.rewardById(first.rewards[0]));

    drop.add('/v1/wish/draw');
    drop.add('/v1/wish/history');
    await assert.rejects(account.draw(state, 1, pool_id), { code: 'NETWORK_ERROR', uncertain: true });
    const pending = account.unresolved;
    assert.ok(pending && pending.request_key !== first.request_key);
    assert.equal(auth.loadSession().inventory[cost_id], unit_cost * 9);
    account.dispose();

    const resumed = start();
    const recovered = await resumed.account.sync(resumed.state);
    assert.equal(recovered.request_key, pending.request_key);
    assert.equal(recovered.pity_before, first.pity_after);
    assert.equal(resumed.account.unresolved, undefined);
    const latest = await resumed.wish.history(pool_id);
    assert.deepEqual(latest.items, [recovered]);
    assert.equal(resumed.state.pity, latest.pity_after);
    if (selected.info.pity_count > 2 && selected.info.rewards[0].stars < selected.info.pity_stars) {
        assert.deepEqual([state.pity, resumed.state.pity], [1, 2]);
    }
    const expected = { [cost_id]: unit_cost * 8 };
    for (const id of [...first.rewards, ...recovered.rewards]) expected[id] = (expected[id] || 0) + 1;
    assert.deepEqual(resumed.account.inventory, expected);
    assert.deepEqual(auth.loadSession().inventory, expected);
    assert.equal(await resumed.account.sync(resumed.state), undefined);
    assert.equal(calls.filter(call => call.pathname === '/v1/wish/draw').length, 2);
});
