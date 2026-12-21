const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { character, skin, tables } = require('./wish-fixture.cjs');
const { SafeStorage } = requireClient('SafeStorage');
const { WishState } = requireClient('game/WishState');
const { WishApiError } = requireClient('game/wish/WishApi');
const { AccountWish } = requireClient('game/wish/AccountWish');

const moon = {
    pool_id: 'moon', pool_version: 'a'.repeat(64), name: '月', counts: [1, 10],
    cost_id: 'coin', unit_cost: 2, start_at: null, end_at: null, pity_count: 10, pity_stars: 4,
    rewards: [
        { id: 'char000101', stars: 3, weight: 1, probability: .5, pity_probability: 0 },
        { id: 'char000102', stars: 5, weight: 1, probability: .5, pity_probability: 1 },
    ],
};
const sun = { ...moon, pool_id: 'sun', pool_version: 'b'.repeat(64), name: '日' };
const offline = () => { throw new WishApiError('NETWORK_ERROR', '断网', true); };
const pending = { code: 'WISH_PENDING', uncertain: true };

function result(order, player = 'alice') {
    const cost = 2 * order.count;
    return {
        ...order, operation_id: 'op-' + order.request_key, player_id: player, created_at: '2026-01-01T00:00:00Z',
        cost_id: 'coin', cost, cost_before: 100, cost_after: 100 - cost, gem_before: 0, gem_after: 0,
        rewards: Array(order.count).fill('char000102'), new_skin_ids: ['char000102'],
        pity_before: 3, pity_after: 0, pity_draws: [],
    };
}

function setup(saved = new Map(), player = 'alice') {
    const storage = new SafeStorage({
        get: (key, fallback) => saved.get(key) ?? fallback,
        set: (key, value) => saved.set(key, value),
        remove: key => saved.delete(key),
    });
    const data = tables([character('char0001', [skin('01'), skin('02', 5)])]);
    const state = new WishState(data);
    const orders = [], queries = [], snapshots = [], balances = [], persisted = [];
    const server = {
        inventory: async () => ({ inventory: { coin: 100 }, balance: 25 }),
        pools: async () => [moon, sun],
        history: async id => ({ inventory: { coin: 100 }, pity_after: id === 'sun' ? 6 : 3, items: [] }),
        draw: async order => ({
            inventory: { coin: 100 - 2 * order.count, char000102: order.count },
            result: result(order, player),
        }),
    };
    let serial = 0;
    const account = new AccountWish({
        inventory: () => server.inventory(),
        pools: () => server.pools(),
        history: (id, key) => {
            queries.push([id, key]);
            return server.history(id, key);
        },
        draw: order => {
            orders.push(structuredClone(order));
            persisted.push([...saved.values()].map(raw => JSON.parse(raw)));
            return server.draw(order);
        },
    }, storage, player, (snapshot, balance) => {
        snapshots.push(snapshot);
        balances.push(balance);
    },
        () => '12345678-1234-4123-8123-' + String(++serial).padStart(12, '0'));
    return { account, state, server, saved, storage, orders, queries, snapshots, balances, persisted };
}

test('同一会话并发刷新只读一次库存，查询失败保留上次余额，重试可清空库存', async () => {
    const { account, server, snapshots, balances, orders, queries } = setup();
    assert.equal(account.balance, undefined);
    const response = Promise.withResolvers();
    let calls = 0;
    server.inventory = () => { calls++; return response.promise; };
    const first = account.refreshInventory();
    const second = account.refreshInventory();
    assert.equal(calls, 1);
    response.resolve({ inventory: { coin: 50 }, balance: 85 });
    await Promise.all([first, second]);
    assert.deepEqual(snapshots, [{ coin: 50 }]);
    assert.deepEqual(balances, [85]);
    assert.equal(account.balance, 85);
    server.inventory = async () => offline();
    await assert.rejects(account.refreshInventory(), { code: 'NETWORK_ERROR' });
    assert.deepEqual(account.inventory, { coin: 50 });
    assert.equal(account.balance, 85);
    server.inventory = async () => ({ inventory: {}, balance: 0 });
    await account.refreshInventory();
    assert.deepEqual(account.inventory, {});
    assert.equal(account.balance, 0);
    assert.deepEqual(balances, [85, 0]);
    assert.deepEqual(snapshots, [{ coin: 50 }, {}]);
    assert.deepEqual([orders, queries], [[], []]);
});

test('库存未提供积分时，刷新、同步保底和抽取都保留最后一次积分', async () => {
    const { account, state, server } = setup();
    await account.refreshInventory();
    assert.equal(account.balance, 25);
    server.inventory = async () => ({ inventory: { coin: 95 } });
    await account.refreshInventory();
    assert.equal(account.inventory.coin, 95);
    assert.equal(account.balance, 25);
    await account.sync(state);
    assert.equal(account.balance, 25);
    await account.draw(state, 1, 'moon');
    assert.equal(account.inventory.coin, 98);
    assert.equal(account.balance, 25);
});

test('积分明细只保存最新余额，早先的背包请求只更新物品，后续查询仍可刷新积分', async () => {
    const { account, server, snapshots, balances } = setup();
    const old = Promise.withResolvers();
    server.inventory = () => old.promise;
    const refresh = account.refreshInventory();
    account.updateBalance(0);
    old.resolve({ inventory: { gem: 80 }, balance: 15 });
    await refresh;
    assert.equal(account.balance, 0);
    assert.deepEqual(account.inventory, { gem: 80 });
    assert.deepEqual(snapshots, [undefined, { gem: 80 }]);
    assert.deepEqual(balances, [0, undefined]);
    server.inventory = async () => ({ inventory: {}, balance: 55 });
    await account.refreshInventory();
    account.dispose();
    account.updateBalance(90);
    assert.equal(account.balance, 55);
    assert.deepEqual(balances, [0, undefined, 55]);
});

test('先查背包再祈愿时忽略晚到的旧余额，切换会话后不再接收回包', async () => {
    const { account, state, server, snapshots } = setup();
    await account.sync(state);
    const old = Promise.withResolvers();
    server.inventory = () => old.promise;
    const refresh = account.refreshInventory();
    await account.draw(state, 10, 'moon');
    old.resolve({ inventory: { coin: 100 }, balance: 82 });
    await refresh;
    assert.deepEqual(account.inventory, { coin: 80, char000102: 10 });
    assert.equal(account.balance, undefined);
    const late = Promise.withResolvers();
    server.inventory = () => late.promise;
    const leaving = account.refreshInventory();
    account.dispose();
    late.resolve({ inventory: { coin: 120 }, balance: 97 });
    await leaving;
    assert.equal(account.balance, undefined);
    assert.deepEqual(snapshots, [{ coin: 100 }, { coin: 80, char000102: 10 }]);
    await assert.rejects(account.refreshInventory(), { code: 'SESSION_CLOSED' });
});

test('祈愿回包前打开背包等待结算后再刷新，后续查询可以读到其他设备的变化', async () => {
    const { account, state, server, snapshots, orders } = setup();
    await account.sync(state);
    const response = Promise.withResolvers();
    server.draw = () => response.promise;
    let calls = 0;
    server.inventory = async () => { calls++; return { inventory: { coin: 96, char000102: 2 }, balance: 60 }; };
    const draw = account.draw(state, 1, 'moon');
    const refresh = account.refreshInventory();
    assert.equal(calls, 0);
    response.resolve({ inventory: { coin: 98, char000102: 1 }, result: result(orders[0]) });
    await Promise.all([draw, refresh]);
    assert.equal(calls, 1);
    assert.deepEqual(snapshots, [{ coin: 100 }, { coin: 98, char000102: 1 }, { coin: 96, char000102: 2 }]);
    assert.deepEqual(account.inventory, snapshots.at(-1));
    assert.equal(account.balance, 60);
});

test('同步与切池按所在池取保底，正式十连只保存四个请求字段，按服务端库存结算一次', async () => {
    const { account, state, saved, orders, queries, snapshots, persisted } = setup();
    assert.equal(await account.sync(state), undefined);
    assert.equal(state.pity, 3);
    await account.sync(state, 'sun');
    assert.equal(state.pity, 6);
    await assert.rejects(account.draw(state, 1, 'moon'), { code: 'WISH_POOL_CHANGED' });
    assert.equal(orders.length, 0);
    await account.sync(state, 'moon');
    const row = await account.draw(state, 10, 'moon');
    assert.deepEqual(queries, [['moon', undefined], ['sun', undefined], ['moon', undefined]]);
    assert.deepEqual(orders, [{
        pool_id: 'moon', pool_version: moon.pool_version, count: 10,
        request_key: 'wish-12345678-1234-4123-8123-000000000001',
    }]);
    assert.deepEqual(persisted, [orders]);
    assert.deepEqual(row, result(orders[0]));
    assert.equal(state.pity, 0);
    assert.deepEqual(account.inventory, { coin: 80, char000102: 10 });
    assert.equal(snapshots.length, 4);
    assert.equal(snapshots.at(-1), account.inventory);
    assert.equal(saved.size, 0);
    assert.equal(account.unresolved, undefined);
});

test('无开放池仍同步账号库存，不使用本地池或向下架池发起请求', async () => {
    const { account, state, server, queries, orders } = setup();
    server.pools = async () => [];
    await account.sync(state);
    assert.deepEqual(queries, [[undefined, undefined]]);
    assert.deepEqual(account.inventory, { coin: 100 });
    assert.equal(state.pool, undefined);
    await assert.rejects(account.draw(state, 1, 'moon'), { code: 'WISH_POOL_CHANGED' });
    assert.equal(orders.length, 0);
});

test('提交响应丢失后按原编号查单，回放历史奖励但使用最新库存和保底', async () => {
    const { account, state, server, queries, orders, saved } = setup();
    await account.sync(state);
    server.draw = offline;
    server.history = async () => ({ items: [result(orders[0])], inventory: { coin: 76, char000102: 2 }, pity_after: 8 });
    const row = await account.draw(state, 1, 'moon');
    assert.equal(orders.length, 1);
    assert.deepEqual(queries.at(-1), ['moon', orders[0].request_key]);
    assert.equal(row.pity_after, 0);
    assert.equal(state.pity, 8);
    assert.deepEqual(account.inventory, { coin: 76, char000102: 2 });
    assert.equal(saved.size, 0);
    assert.equal(account.unresolved, undefined);
});

test('查到其他请求、池、版本或次数的历史记录均不能确认原单', async () => {
    for (const change of [{ request_key: 'other' }, { pool_id: 'sun' }, { pool_version: sun.pool_version }, { count: 10 }]) {
        const { account, state, server, orders, saved } = setup();
        await account.sync(state);
        server.draw = offline;
        server.history = async () => ({
            inventory: { coin: 100 }, pity_after: 3, items: [result({ ...orders[0], ...change })],
        });
        await assert.rejects(account.draw(state, 1, 'moon'), pending);
        assert.deepEqual(account.unresolved, orders[0]);
        assert.equal(saved.size, 1);
    }
});

test('查不到订单时禁止新单，同步只查不重发，手动重试沿用整个原请求', async () => {
    const { account, state, server, orders, saved, queries } = setup();
    await account.sync(state);
    const success = server.draw;
    server.draw = offline;
    await assert.rejects(account.draw(state, 10, 'moon'), pending);
    assert.deepEqual(account.unresolved, orders[0]);
    assert.equal(saved.size, 1);
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    await assert.rejects(account.sync(state, 'sun'), pending);
    assert.equal(state.pool.id, 'moon');
    assert.equal(orders.length, 1);
    assert.deepEqual(queries.at(-1), ['moon', orders[0].request_key]);
    server.draw = success;
    const row = await account.retry(state);
    assert.deepEqual(row, result(orders[0]));
    assert.deepEqual(orders[1], orders[0]);
    assert.equal(saved.size, 0);
    await assert.rejects(account.retry(state), { code: 'WISH_REFRESH' });
    assert.equal(orders.length, 2);
});

test('查单也断网时保留存档，换号不可见，原账号重登自动查单而不再次扣费', async () => {
    const first = setup();
    await first.account.sync(first.state, 'sun');
    first.server.draw = first.server.history = offline;
    await assert.rejects(first.account.draw(first.state, 1, 'sun'), { code: 'NETWORK_ERROR' });
    const [order] = first.orders;
    first.account.dispose();
    const other = setup(first.saved, 'bob');
    await other.account.sync(other.state);
    assert.equal(other.account.unresolved, undefined);
    assert.deepEqual(other.queries, [['moon', undefined]]);
    await other.account.draw(other.state, 1, 'moon');
    assert.equal(first.saved.size, 1);
    const restored = setup(first.saved);
    restored.server.history = async () => ({ items: [result(order)], inventory: { coin: 98 }, pity_after: 2 });
    assert.deepEqual(await restored.account.sync(restored.state), result(order));
    assert.equal(restored.state.pool.id, 'sun');
    assert.equal(restored.state.pity, 2);
    assert.deepEqual(restored.queries, [['sun', order.request_key]]);
    assert.equal(restored.orders.length, 0);
    assert.equal(first.saved.size, 0);
});

test('请求处理中拒绝重复点击、切池同步和重试，退出后晚到的结果不能写入当前会话', async () => {
    const { account, state, server, snapshots, orders, saved } = setup();
    await account.sync(state);
    const response = Promise.withResolvers();
    server.draw = () => response.promise;
    const submitted = account.draw(state, 1, 'moon');
    await assert.rejects(account.draw(state, 10, 'moon'), { code: 'WISH_BUSY' });
    await assert.rejects(account.sync(state, 'sun'), { code: 'WISH_BUSY' });
    await assert.rejects(account.retry(state), { code: 'WISH_BUSY' });
    assert.equal(orders.length, 1);
    account.dispose();
    response.resolve({ inventory: { coin: 98 }, result: result(orders[0]) });
    await assert.rejects(submitted, { code: 'SESSION_CLOSED' });
    assert.equal(account.disposed, true);
    assert.equal(state.pity, 3);
    assert.deepEqual(snapshots, [{ coin: 100 }]);
    assert.equal(saved.size, 1);
    await assert.rejects(account.sync(state), { code: 'SESSION_CLOSED' });
});

test('账号在拉取奖池过程中退出，晚到的列表不再改写状态或发起库存查询', async () => {
    const { account, state, server, queries, snapshots } = setup();
    const response = Promise.withResolvers();
    server.pools = () => response.promise;
    const sync = account.sync(state);
    account.dispose();
    response.resolve([moon]);
    await assert.rejects(sync, { code: 'SESSION_CLOSED' });
    assert.equal(state.pool, undefined);
    assert.deepEqual(queries, []);
    assert.deepEqual(snapshots, []);
});

test('本地记录损坏、读取失败、写入失败或写后读不到均不提交订单', async () => {
    for (const breakStorage of [
        storage => { storage.read = () => ({ status: 'unavailable' }); },
        storage => { storage.read = () => ({ status: 'invalid' }); },
        storage => { storage.read = () => ({ status: 'found', value: { count: 2 } }); },
        storage => { storage.set = () => false; },
        storage => { storage.set = () => true; },
    ]) {
        const { account, state, storage, orders } = setup();
        await account.sync(state);
        breakStorage(storage);
        await assert.rejects(account.draw(state, 1, 'moon'), error => ['WISH_STORAGE', 'WISH_DAMAGED'].includes(error.code));
        assert.equal(orders.length, 0);
    }
});

test('明确业务拒绝直接清理原单并解锁，不额外查询，下一单生成新编号', async () => {
    const { account, state, server, orders, queries, saved } = setup();
    await account.sync(state);
    const success = server.draw;
    server.draw = () => { throw new WishApiError('INSUFFICIENT_ASSET', '余额不足', false); };
    await assert.rejects(account.draw(state, 10, 'moon'), { code: 'INSUFFICIENT_ASSET', uncertain: false });
    assert.equal(saved.size, 0);
    assert.equal(account.unresolved, undefined);
    assert.equal(queries.length, 1);
    assert.equal(state.pity, 3);
    server.draw = success;
    await account.draw(state, 1, 'moon');
    assert.notEqual(orders[0].request_key, orders[1].request_key);
});

test('重放原单展示原奖励，同池其他设备后续抽取的保底和库存不能回退', async () => {
    const { account, state, server, saved, orders } = setup();
    await account.sync(state);
    const success = server.draw;
    server.draw = offline;
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    server.draw = success;
    server.history = async (id, key) => {
        assert.equal(id, 'moon');
        assert.equal(key, undefined);
        return {
            items: [{ ...result(orders[0]), request_key: 'other', pity_after: 4 }],
            inventory: { coin: 90, char000101: 4, char000102: 1 }, pity_after: 4,
        };
    };
    assert.deepEqual(await account.retry(state), result(orders[0]));
    assert.equal(state.pity, 4);
    assert.equal(account.inventory.coin, 90);
    assert.equal(saved.size, 0);
});

test('重试确认发奖后即使刷新进度失败也展示奖励，重新同步前不展示旧保底', async () => {
    const { account, state, server, saved, orders } = setup();
    await account.sync(state);
    const success = server.draw;
    server.draw = offline;
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    server.draw = success;
    server.history = offline;
    assert.deepEqual(await account.retry(state), result(orders[0]));
    assert.equal(account.inventory.coin, 98);
    assert.equal(state.pool, undefined);
    assert.equal(saved.size, 0);
});

test('损坏记录先核对最近一单，确认时仅清理该账号的损坏记录，不清理暂时不可读或已恢复的记录', async () => {
    const { account, state, server, storage, saved, orders } = setup();
    await account.sync(state);
    server.draw = offline;
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    const [[key, original]] = saved.entries();
    saved.set(key, '{');
    server.history = async () => ({ items: [result(orders[0])], inventory: { coin: 98 }, pity_after: 0 });
    await assert.rejects(account.sync(state), { code: 'WISH_REVIEW' });
    assert.equal(account.inventory.coin, 98);
    assert.equal(saved.get(key), '{');
    const read = storage.read;
    storage.read = () => ({ status: 'unavailable' });
    account.clearDamagedRecord();
    assert.equal(saved.get(key), '{');
    storage.read = read;
    saved.set(key, original);
    account.clearDamagedRecord();
    assert.equal(saved.get(key), original);
    saved.set(key, '{');
    account.clearDamagedRecord();
    assert.equal(saved.size, 0);
    assert.equal(orders.length, 1);
});

test('重试原单时身份已失效，保留待核对的订单给下次登录恢复', async () => {
    const { account, state, server, orders, saved } = setup();
    await account.sync(state);
    server.draw = offline;
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    server.draw = () => { throw new WishApiError('UNAUTHENTICATED', '登录已失效', false); };
    await assert.rejects(account.retry(state), { code: 'UNAUTHENTICATED' });
    assert.deepEqual(account.unresolved, orders[0]);
    assert.equal(saved.size, 1);
});

test('原池关闭或改版时先查旧单，未结算才解锁，绝不按新版本重新扣费', async () => {
    for (const completed of [true, false]) for (const pools of [[], [{ ...moon, pool_version: sun.pool_version }]]) {
        const { account, state, server, orders, saved, queries } = setup();
        await account.sync(state);
        server.draw = server.history = offline;
        await assert.rejects(account.draw(state, 1, 'moon'), { code: 'NETWORK_ERROR' });
        server.pools = async () => pools;
        server.history = async () => ({
            items: completed ? [result(orders[0])] : [], inventory: { coin: completed ? 98 : 100 }, pity_after: 0,
        });
        if (completed) assert.deepEqual(await account.sync(state), result(orders[0]));
        else await assert.rejects(account.sync(state), { code: 'WISH_POOL_CHANGED' });
        assert.deepEqual(queries.at(-1), ['moon', orders[0].request_key]);
        await assert.rejects(account.retry(state), { code: 'WISH_REFRESH' });
        assert.equal(orders.length, 1);
        assert.equal(saved.size, 0);
    }
});

test('本地资源不全或请求内容已被替换时，无法通过重试原单提交', async () => {
    const { account, state, server, saved, orders } = setup();
    await account.sync(state);
    server.draw = offline;
    await assert.rejects(account.draw(state, 1, 'moon'), pending);
    const key = [...saved.keys()][0];
    saved.set(key, JSON.stringify({ ...orders[0], count: 10 }));
    await assert.rejects(account.retry(state), { code: 'WISH_REFRESH' });
    saved.set(key, JSON.stringify(orders[0]));
    server.pools = async () => [{ ...moon, rewards: [{ ...moon.rewards[0], id: 'char999901' }] }, sun];
    await assert.rejects(account.sync(state), { code: 'WISH_RESOURCES' });
    await assert.rejects(account.retry(state), { code: 'WISH_REFRESH' });
    assert.equal(orders.length, 1);
    assert.equal(saved.size, 1);
});
