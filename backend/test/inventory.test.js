process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");

async function setupHttp(t, initial) {
  const repo = createMemoryRepository(initial);
  const cfg = {
    jwtSecret: "inventory-test-only", tokenTtlSeconds: 3600, devLoginEnabled: true,
    wechat: { appId: "wx-test", mock: true },
  };
  const server = createApp({ repo, cfg });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });
  return async (path, token, body, expected = 200) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, expected, path + " " + (json.error?.code ?? ""));
    if (expected !== 200) assert.equal(json.data, undefined);
    return json.data;
  };
}

async function setupRepo(t, initial) {
  const repo = createMemoryRepository(initial);
  t.after(() => repo.close());
  const identity = { issuer: "wechat:wx-test", subject: "tester" };
  const player = await repo.provisionPlayer(identity);
  identity.playerId = player.player_id;
  return {
    change: args => repo.changeInventory(identity, { reason: "shop", ...args }),
    balance: async () => (await repo.getInventory(identity)).inventory,
    history: async () => (await repo.inventoryHistory(identity, { limit: 20, requestKey: null })).items,
  };
}

test("新手发放表可以为空，后续能获得和消耗普通资源及皮肤", async t => {
  const { loadInitialInventory } = require("../src/lib/playerInit");
  const { change, balance, history } = await setupRepo(t, loadInitialInventory({}));
  assert.deepEqual(await balance(), {});
  assert.deepEqual(await history(), []);
  const rewards = { toys: 2, cards: 1, char001001: 1 };
  await change({ requestKey: "reward", rewards });
  assert.deepEqual(await balance(), rewards);
  await change({ requestKey: "consume", costs: rewards });
  assert.deepEqual(await balance(), {});
  assert.equal((await history()).length, 2);
});

test("PostgreSQL 资产流水读取 JSONB 和时间，重试返回原记录及最新库存", async () => {
  const { createInventoryPostgres } = require("../src/modules/inventory/postgres");
  const { changeCommand } = require("../src/modules/inventory/service");
  const identity = { playerId: "player" };
  const input = { requestKey: "first", reason: "shop", rewards: { coin: 2 } };
  const row = {
    player_id: identity.playerId, operation_id: "op", request_key: input.requestKey, reason: input.reason,
    request_hash: changeCommand(input).hash, created_at: new Date(),
    changes_json: [{ id: "coin", before: 0, after: 2, delta: 2 }],
  };
  const conn = {
    async query(sql, args) {
      if (sql.includes("FROM game_operations")) return { rows: [] };
      if (sql.includes("FROM game_inventory")) return { rows: [{ item_id: "resource.coin", quantity: "8" }] };
      assert.match(sql, /FROM game_asset_ledger WHERE player_id = \$1/);
      if (args.length === 3) {
        assert.match(sql, /AND request_key = \$2\s+ORDER BY ledger_id DESC LIMIT \$3/);
        assert.deepEqual(args, [identity.playerId, input.requestKey, 1]);
      } else {
        assert.match(sql, /ORDER BY ledger_id DESC LIMIT \$2/);
        assert.deepEqual(args, [identity.playerId, 20]);
      }
      return { rows: [row] };
    },
  };
  const repo = createInventoryPostgres({ withTx: run => run(conn) }, async () => {});
  const { items } = await repo.inventoryHistory(identity);
  assert.deepEqual(items, [{
    player_id: identity.playerId, operation_id: "op", request_key: input.requestKey, reason: input.reason,
    changes: row.changes_json, created_at: row.created_at.toISOString(),
  }]);
  assert.deepEqual(await repo.changeInventory(identity, input), { result: items[0], inventory: { coin: 8 } });
});

test("库存只允许玩家查询本人，拒绝代查、非法参数和直接写入", async t => {
  const request = await setupHttp(t, {});
  const admin = await request("auth/dev", null, {});
  const { game_token: token, player } = await request("auth/guest", null, {});
  for (const path of ["inventory", "inventory/history"]) {
    for (const invalid of [undefined, "bad-token", admin.game_token]) {
      await request(path, invalid, undefined, 401);
    }
    await request(path + "?player_id=" + player.player_id, token, undefined, 400);
  }
  for (const query of ["limit=0", "limit=51", "limit=2.5", "limit=1&limit=2", "request_key=",
    "request_key=a%20b", "request_key=a&request_key=b", "request_key=" + "x".repeat(129)]) {
    await request("inventory/history?" + query, token, undefined, 400);
  }
  for (const path of ["inventory", "inventory/change"]) {
    await request(path, token, { reason: "shop", rewards: { gem: 1 } }, 404);
  }
  assert.deepEqual(await request("inventory", token), { inventory: {}, balance: 0 });
  assert.deepEqual(await request("inventory/history", token), { items: [] });
});

test("后台发放和扣除积分后，原玩家令牌可查最新余额，物品库存保持不变", async t => {
  const inventory = { coin: 50, gem: 160 };
  const request = await setupHttp(t, inventory);
  const { game_token: admin } = await request("auth/dev", null, { subject: "dev-admin" });
  const { game_token: token, player } = await request("auth/guest", null, {});
  const other = await request("auth/guest", null, {});
  assert.equal(player.balance, 0);
  for (const [action, points, balance] of [["grants", 75, 75], ["deductions", 25, 50], ["deductions", 50, 0]]) {
    await request("admin/" + action, admin, {
      player_id: player.player_id, request_key: action + "-" + points, points, reason: "余额同步测试",
    });
    assert.deepEqual(await request("inventory", token), { inventory, balance });
    assert.equal((await request("inventory", other.game_token)).balance, 0);
  }
});

test("建号只发一次，祈愿扣发共用操作编号，绑定保留流水并使旧游客令牌失效", async t => {
  const request = await setupHttp(t, { gem: 160 });
  const { game_token: token, guest_key, player } = await request("auth/guest", null, {});
  await request("auth/guest", null, { guest_key });
  const { pool_version } = await request("wish/pool");
  const draw = () => request("wish/draw", token, { count: 1, request_key: "wish:1", pool_version });
  const [first, retry] = await Promise.all([draw(), draw()]);
  assert.deepEqual(first, retry);
  const { result, inventory } = first;
  assert.deepEqual(await request("inventory", token), { inventory, balance: 0 });
  const history = await request("inventory/history", token);
  assert.equal(history.items.length, 2);
  const [wish, init] = history.items;
  assert.equal(init.reason, "player_init");
  assert.deepEqual(init.changes, [{ id: "gem", before: 0, after: 160, delta: 160 }]);
  assert.equal(wish.reason, "wish");
  assert.equal(wish.operation_id, result.operation_id);
  assert.equal(wish.player_id, player.player_id);
  assert.equal(wish.request_key, "wish:1");
  assert.ok(Number.isFinite(Date.parse(wish.created_at)));
  assert.deepEqual([...wish.changes].sort((a, b) => a.id.localeCompare(b.id)), [
    { id: result.rewards[0], before: 0, after: 1, delta: 1 },
    { id: "gem", before: 160, after: 0, delta: -160 },
  ]);
  assert.deepEqual(await request("inventory/history?limit=1", token), { items: [wish] });
  const query = "inventory/history?limit=20&request_key=wish:1";
  assert.deepEqual(await request(query, token), { items: [wish] });
  const other = await request("auth/guest", null, {});
  assert.deepEqual(await request(query, other.game_token), { items: [] });
  assert.deepEqual(await request("inventory", other.game_token), { inventory: { gem: 160 }, balance: 0 });
  const bound = await request("auth/bind/wechat", token, { code: "bind-code" });
  for (const path of ["inventory", "inventory/history"]) await request(path, token, undefined, 401);
  assert.deepEqual(await request("inventory", bound.game_token), { inventory, balance: 0 });
  assert.deepEqual(await request("inventory/history", bound.game_token), history);
});

test("同键并发只扣发一次，同键异参冲突，不同键争用最后一份库存只有一方成功", async t => {
  const { change, balance, history } = await setupRepo(t, { coin: 100 });
  const order = { requestKey: "k1", costs: { coin: 100 }, rewards: { gem: 10 } };
  const [first, retry] = await Promise.all([change(order), change(order)]);
  assert.deepEqual(retry, first);
  assert.deepEqual(first.inventory, { gem: 10 });
  assert.equal(first.result.reason, "shop");
  assert.deepEqual([...first.result.changes].sort((a, b) => a.id.localeCompare(b.id)), [
    { id: "coin", before: 100, after: 0, delta: -100 },
    { id: "gem", before: 0, after: 10, delta: 10 },
  ]);
  await assert.rejects(change({ ...order, rewards: { gem: 11 } }), { status: 409 });
  const race = await Promise.allSettled(["a", "b"].map(requestKey => change({ requestKey, costs: { gem: 10 } })));
  assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(race.find(r => r.status === "rejected").reason.status, 409);
  assert.deepEqual(await balance(), {});
  const entries = await history();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[1], first.result);
});

test("扣除先于发放，余额不足或奖励溢出时整笔回滚，失败不占用请求键", async t => {
  const initial = { coin: 5, gem: 0xffffffff };
  const { change, balance, history } = await setupRepo(t, initial);
  const before = await history();
  for (const order of [
    { costs: { coin: 6 }, rewards: { coin: 10 } },
    { costs: { coin: 5 }, rewards: { cards: 1, gem: 1 } },
  ]) {
    await assert.rejects(change({ requestKey: "retry", ...order }), { status: 409 });
    assert.deepEqual(await balance(), initial);
    assert.deepEqual(await history(), before);
  }
  const success = await change({ requestKey: "retry", rewards: { cards: 1 } });
  assert.deepEqual(success.inventory, { ...initial, cards: 1 });
});

test("非法数量、未知道具和空操作不修改库存或流水", async t => {
  const { change, balance, history } = await setupRepo(t, { coin: 10 });
  const before = await history();
  for (const patch of [
    {}, { rewards: { unknown: 1 } }, { costs: { char999999: 1 } }, { rewards: { constructor: 1 } },
    { reason: "wish", rewards: { coin: 1 } }, { reason: "player_init", rewards: { gem: 10 } },
    { rewards: { gem: 10 }, playerId: "someone" }, { rewards: null }, { rewards: [] },
    { rewards: { coin: 1 }, requestKey: "" }, { costs: { coin: 1 }, reason: "" },
    ...[0, -1, 1.5, 2 ** 32, "2", NaN, Infinity].flatMap(coin => [{ rewards: { coin } }, { costs: { coin } }]),
  ]) {
    await assert.rejects(change({ requestKey: "bad", ...patch }), { status: 400 });
  }
  assert.deepEqual(await balance(), { coin: 10 });
  assert.deepEqual(await history(), before);
});

test("重试保留原始流水，返回最新库存，外部改写返回值不影响数据", async t => {
  const { change, balance, history } = await setupRepo(t, { coin: 100, energy: 3 });
  const requestKey = "job-1";
  const first = await change({ requestKey, costs: { coin: 80, energy: 2 }, rewards: { coin: 5, cards: 1 } });
  const saved = structuredClone(first.result);
  assert.deepEqual(first.inventory, { coin: 25, energy: 1, cards: 1 });
  first.result.changes.length = 0;
  first.inventory.coin = 999;
  await change({ requestKey: "job-2", rewards: { cards: 1 } });
  const retry = await change({ requestKey, costs: { energy: 2, coin: 80 }, rewards: { cards: 1, coin: 5 } });
  assert.deepEqual(retry.result, saved);
  assert.deepEqual(retry.inventory, { coin: 25, energy: 1, cards: 2 });
  assert.deepEqual(await balance(), retry.inventory);
  assert.equal((await history()).length, 3);
});
