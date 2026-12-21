const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { PointsApi } = requireClient('game/PointsApi');
const { NetworkManager, NetworkError } = requireClient('network/NetworkManager');

const session = { token: 'player-token' };
const entry = ledger_id => ({
    ledger_id, delta: -15, balance_before: 15, balance_after: 0, created_at: '2026-12-21T00:00:00.123Z', reason: '活动奖励冲正',
});
const ids = ['18446744073709551615', '9007199254740996', '9007199254740995', '9007199254740994', '9007199254740993'];
const full = { balance: 0, items: ids.map(entry), next_before: ids.at(-1) };
const empty = { balance: 0, items: [], next_before: null };
const invalid = { name: 'NetworkError', kind: 'response', code: 'INVALID_RESPONSE' };

test('积分明细使用当前会话，游标保持十进制字符串，翻页返回当前余额', async () => {
    const calls = [];
    const last = { balance: 25, items: [entry('9007199254740992'), entry('10'), entry('9')], next_before: null };
    const net = new NetworkManager({ async request(url, options) {
        calls.push([url, options]);
        const data = calls.length === 1 ? full : last;
        return { statusCode: 200, data: { ok: true, data: {
            ...data, player_id: 'private', items: data.items.map(row => ({
                ...row, admin_id: 'private', actor_id: 'private', request_key: 'private', operation_id: 'private',
                internal_note: '仅后台查看',
            })),
        } } };
    } }, 'https://example.invalid/api');
    const api = new PointsApi(net, session);
    const first = await api.history();
    assert.deepEqual(first, full);
    assert.deepEqual(await api.history(first.next_before), last);
    assert.deepEqual(calls.map(([url]) => url), [
        'https://example.invalid/api/v1/points/history?limit=5',
        'https://example.invalid/api/v1/points/history?limit=5&before=9007199254740993',
    ]);
    for (const [, options] of calls) {
        assert.equal(options.method, 'GET');
        assert.equal(options.body, undefined);
        assert.equal(options.headers.Authorization, 'Bearer ' + session.token);
    }
});

test('保留完整的积分原因，清理控制字符和多行空白，缺少原因仍可读取余额', async () => {
    const original = entry('5');
    const read = async fields => {
        const data = { balance: 35, items: [{ ...original, ...fields }], next_before: null };
        const page = await new PointsApi({ get: async () => data }, session).history();
        assert.equal(page.balance, 35);
        return page.items[0].reason;
    };
    const long = '活动奖励'.repeat(125);
    assert.equal(await read({ reason: long }), long);
    assert.equal(await read({ reason: ' \t活\u0000动\r\n   补发\u007f\u009f\t星愿  ' }), '活动 补发 星愿');
    assert.equal(await read({ reason: '礼盒 <A> & <B>' }), '礼盒 <A> & <B>');
    for (const reason of [null, false, 123, {}, ['活动'], '  \r\n\t', '\u0000\u001b']) {
        assert.equal(await read({ reason }), '');
    }
    delete original.reason;
    assert.equal(await read({ internal_note: '不得回退到内部备注' }), '');
});

test('非法游标不发请求，服务端流水号必须是严格递减的正整数且小于游标', async () => {
    let calls = 0;
    const api = new PointsApi({ get: async () => { calls++; return empty; } }, session);
    const read = (items, before) => new PointsApi({ get: async () => ({ ...empty, items }) }, session).history(before);
    for (const id of [null, 12, '', '0', '-1', '01', '1.5', ' 2', '1&limit=50', '18446744073709551616']) {
        await assert.rejects(api.history(id), { kind: 'config', code: 'INVALID_REQUEST' });
        await assert.rejects(read([entry(id)]), invalid);
    }
    assert.equal(calls, 0);
    await assert.rejects(read([entry('11'), entry('11')]), invalid);
    await assert.rejects(read([entry('9'), entry('10')]), invalid);
    await assert.rejects(read([entry('10')], '10'), invalid);
    await assert.rejects(read([entry('11')], '10'), invalid);
});

test('明细校验余额、变动量、时间和下一页游标，拒绝整页异常数据', async () => {
    const read = data => new PointsApi({ get: async () => data }, session).history();
    const max = 2 ** 32 - 1;
    const credit = { ...entry('5'), balance_before: 0, balance_after: max, delta: max };
    const page = { balance: max, items: [credit], next_before: null };
    assert.deepEqual(await read(page), page);
    assert.deepEqual(await read(empty), empty);
    for (const bad of [null, {}, { ...empty, balance: -1 }, { ...empty, balance: max + 1 }, { ...empty, balance: '0' },
        { ...empty, items: {} }, { ...empty, items: [null] }, { ...full, items: [...full.items, entry('1')] },
        { ...empty, next_before: '1' }, { ...full, next_before: undefined }, { ...full, next_before: ids[0] },
    ]) await assert.rejects(read(bad), invalid);
    for (const change of [
        { delta: 0, balance_before: 0 }, { delta: '-15' }, { delta: -14 }, { delta: 1.5 },
        { balance_before: -1, delta: 1 }, { balance_after: max + 1, delta: max - 14 },
        { created_at: null }, { created_at: '2026-02-30T00:00:00.000Z' }, { created_at: '2026-01-01' },
    ]) await assert.rejects(read({ ...empty, items: [{ ...entry('1'), ...change }] }), invalid);
});

test('网络层拒绝过期令牌，错误消息不带服务端原文或凭证', async () => {
    const net = new NetworkManager({ request: async () => ({
        statusCode: 401, data: { ok: false, error: { code: 'UNAUTHENTICATED', message: session.token } },
    }) }, 'https://example.invalid');
    await assert.rejects(new PointsApi(net, session).history(), error => error instanceof NetworkError
        && error.code === 'UNAUTHENTICATED' && !error.message.includes(session.token));
});
