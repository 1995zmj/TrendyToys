process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");
const { buildWishPools } = require("../src/lib/wishPool");
const { wishPools } = require("../src/modules/wish/service");

function success(response) {
  assert.equal(response.status, 200, response.error?.message);
  return response.data;
}

function failure(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.error?.code, code);
  assert.equal(response.data, undefined);
}

async function setup(t, initial) {
  const repo = createMemoryRepository(initial);
  const cfg = {
    jwtSecret: "wish-test-only", tokenTtlSeconds: 3600,
    wechat: { appId: "wx-test", mock: true },
    douyin: { appId: "tt-test", mock: true },
  };
  const server = createApp({ repo, cfg });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });
  async function request(path, token, body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  }
  const pool = success(await request("wish/pool"));
  const login = async (platform = "guest", body = {}, token) =>
    success(await request("auth/" + platform, token, body));
  const draw = (token, request_key, count = 1) =>
    request("wish/draw", token, { count, request_key, pool_version: pool.pool_version });
  const history = (token, query = "") => request("wish/history" + query, token);
  return { repo, request, pool, login, draw, history };
}

test("公开奖池的概率与权重一致，十连只结算一次，重放返回原奖品和当前库存", async t => {
  const { pool, login, draw, history } = await setup(t, { gem: 1760, coin: 12 });
  assert.match(pool.pool_version, /^[0-9a-f]{64}$/);
  assert.equal(pool.unit_cost, 160);
  assert.deepEqual([pool.pool_id, pool.cost_id, pool.pity_count, pool.pity_stars], ["moon", "gem", 10, 4]);
  assert.deepEqual(pool.counts, [1, 10]);
  const ids = new Set(pool.rewards.map(r => r.id));
  assert.equal(ids.size, pool.rewards.length);
  const sum = pool.rewards.reduce((n, r) => n + r.weight, 0);
  assert.ok(sum > 0);
  for (const { id, weight, probability } of pool.rewards) {
    assert.match(id, /^char[0-9]{6}$/);
    assert.ok(weight >= 0 && Math.abs(probability - weight / sum) < 1e-9);
  }
  const { player, game_token: token } = await login();
  const key = "wish:ten_1.a-b";
  const [first, retry] = await Promise.all([draw(token, key, 10), draw(token, key, 10)]);
  const { result, inventory } = success(first);
  assert.deepEqual(success(retry), first.data);
  assert.equal(result.player_id, player.player_id);
  assert.equal(result.pool_version, pool.pool_version);
  assert.equal(result.request_key, key);
  assert.ok(result.operation_id && Number.isFinite(Date.parse(result.created_at)));
  assert.deepEqual([result.count, result.cost, result.gem_before, result.gem_after], [10, 1600, 1760, 160]);
  assert.equal(result.rewards.length, 10);
  assert.ok(result.rewards.some(id => pool.rewards.find(r => r.id === id).pity_probability > 0));
  assert.deepEqual([...result.new_skin_ids].sort(), [...new Set(result.rewards)].sort());
  const expected = { gem: 160, coin: 12 };
  for (const id of result.rewards) {
    assert.ok(ids.has(id));
    expected[id] = (expected[id] || 0) + 1;
  }
  assert.deepEqual(inventory, expected);
  failure(await draw(token, key), 409, "REQUEST_KEY_REUSED");
  const last = success(await draw(token, "b"));
  assert.deepEqual([last.result.count, last.result.cost, last.result.gem_after], [1, 160, 0]);
  assert.equal(last.inventory.gem, undefined);
  assert.deepEqual(success(await draw(token, key, 10)), { result, inventory: last.inventory });
  assert.deepEqual(success(await history(token)).items, [last.result, result]);
  assert.deepEqual(success(await history(token, "?limit=1")).items, [last.result]);
  assert.deepEqual(success(await history(token, "?request_key=" + key)), { items: [result], inventory: last.inventory });
});

test("不同请求并发争用最后一抽，只有一笔消耗，失败不写记录", async t => {
  const { login, draw, history } = await setup(t, { gem: 160 });
  const { game_token: token } = await login();
  failure(await draw(token, "ten", 10), 409, "INSUFFICIENT_GEMS");
  const responses = await Promise.all([draw(token, "a"), draw(token, "b")]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  failure(responses.find(r => r.status === 409), 409, "INSUFFICIENT_GEMS");
  const { result } = success(responses.find(r => r.status === 200));
  assert.equal(result.rewards.length, 1);
  assert.deepEqual(success(await history(token)), { items: [result], inventory: { [result.rewards[0]]: 1 } });
});

test("请求键和历史按玩家隔离，玩家不可代查或代抽", async t => {
  const { login, draw, history, pool, request } = await setup(t, { gem: 160 });
  const a = await login(), b = await login();
  const first = success(await draw(a.game_token, "same")).result;
  assert.deepEqual(success(await history(b.game_token, "?request_key=same")), { items: [], inventory: { gem: 160 } });
  const second = success(await draw(b.game_token, "same")).result;
  assert.notEqual(first.operation_id, second.operation_id);
  assert.equal(second.player_id, b.player.player_id);
  assert.deepEqual(success(await history(a.game_token)).items, [first]);
  const body = { count: 1, request_key: "other", pool_version: pool.pool_version, player_id: a.player.player_id };
  failure(await request("wish/draw", b.game_token, body), 400, "INVALID_REQUEST");
  for (const query of ["?player_id=" + a.player.player_id, "?limit=0", "?limit=51", "?request_key=a&request_key=b"]) {
    failure(await history(b.game_token, query), 400, "INVALID_REQUEST");
  }
});

for (const platform of ["wechat", "douyin"]) {
  test(`${platform} 绑定和重登保留历史，旧游客凭证失效，已有皮肤只累加数量`, async t => {
    const initial = { gem: 320 };
    const { login, draw, history, pool } = await setup(t, initial);
    // 在建号前配置全部已拥有，避免依赖抽中某个特定皮肤。
    for (const { id } of pool.rewards) initial[id] = 1;
    const { game_token: guest } = await login();
    const first = success(await draw(guest, "before"));
    assert.deepEqual(first.result.new_skin_ids, []);
    assert.equal(first.inventory[first.result.rewards[0]], 2);
    const bound = await login("bind/" + platform, { code: "bind-code" }, guest);
    failure(await draw(guest, "before"), 401, "GUEST_ALREADY_BOUND");
    failure(await history(guest), 401, "GUEST_ALREADY_BOUND");
    assert.deepEqual(success(await draw(bound.game_token, "before")), first);
    const next = success(await draw(bound.game_token, "after"));
    assert.equal(next.result.pity_before, first.result.pity_after);
    const resumed = await login(platform, { code: "again-code" });
    assert.deepEqual(resumed.player.inventory, next.inventory);
    assert.deepEqual(success(await history(resumed.game_token)).items, [next.result, first.result]);
  });
}

test("拒绝无效身份、伪造参数和过期奖池，失败不动库存且不占用请求键", async t => {
  const { repo, request, login, pool, draw, history } = await setup(t, { gem: 160 });
  const { player, game_token: token } = await login();
  const body = { count: 1, request_key: "k".repeat(128), pool_version: pool.pool_version };
  for (const invalid of [undefined, "invalid-token"]) {
    assert.equal((await draw(invalid, "bad")).status, 401);
    assert.equal((await history(invalid)).status, 401);
  }
  for (const patch of [
    { count: undefined }, { count: "1" }, { count: 2 }, { count: -1 }, { pool_version: undefined },
    { request_key: undefined }, { request_key: "" }, { request_key: "a b" }, { request_key: "a".repeat(129) },
    { cost: 0 }, { rewards: [pool.rewards[0].id] }, { inventory: { gem: 9999 } },
    { pool_id: null }, { pool_id: ["moon"] }, { pool_id: "" }, { pity_before: 9 }, { cost_id: "coin" },
  ]) {
    failure(await request("wish/draw", token, { ...body, ...patch }), 400, "INVALID_REQUEST");
  }
  const stale = pool.pool_version.replace(/^./, c => c === "0" ? "1" : "0");
  failure(await request("wish/draw", token, { ...body, pool_version: stale }), 409, "WISH_POOL_CHANGED");
  assert.deepEqual(success(await history(token)), { items: [], inventory: { gem: 160 } });
  success(await request("wish/draw", token, body));
  await repo.deletePlayer(player.player_id);
  assert.equal((await draw(token, body.request_key)).status, 401);
  assert.equal((await history(token)).status, 401);
});

test("多池独立扣费与累计，重登、十连、重试和历史查询不丢进度", async t => {
  const spec = { name: "金币池", enabled: 1, costId: "coin", unitCost: 2, pityCount: 3, pityStars: 4 };
  const rows = { char001001: { weight: 1 }, char001006: { weight: 1 } };
  const [closed, coins] = buildWishPools(
    { paused: { ...spec, enabled: 0 }, coins: spec }, { paused: rows, coins: rows },
    require("../src/config/tables/Resource.json"), require("../src/config/tables/WishSkin.json")
  );
  const original = wishPools.slice();
  t.after(() => wishPools.splice(0, wishPools.length, ...original));
  wishPools.unshift(closed);
  wishPools.push(coins);
  // 固定取第一个区间，只有强制保底才会得到 4 星。
  for (const pool of [coins, original[0]]) {
    const pick = pool.draw;
    t.mock.method(pool, "draw", (count, misses) => pick(count, misses, () => 0));
  }
  const { login, draw, history, request, pool } = await setup(t, { gem: 160, coin: 24 });
  assert.equal(pool.pool_id, "moon");
  const pools = success(await request("wish/pools")).items;
  assert.deepEqual(pools, [pool, coins.info]);
  assert.deepEqual(success(await request("wish/pool?pool_id=coins")), coins.info);
  failure(await request("wish/pool?pool_id=paused"), 409, "WISH_POOL_CLOSED");
  failure(await request("wish/pool?pool_id=missing"), 404, "WISH_POOL_NOT_FOUND");
  failure(await request("wish/pool?pool_id=moon&pool_id=coins"), 400, "INVALID_REQUEST");
  const { game_token: guest, guest_key } = await login();
  const body = { pool_id: "coins", count: 1, request_key: "a", pool_version: coins.info.pool_version };
  const pay = (token, patch) => request("wish/draw", token, { ...body, ...patch });
  failure(await pay(guest, { pool_id: "paused" }), 409, "WISH_POOL_CLOSED");
  failure(await pay(guest, { pool_id: "moon" }), 409, "WISH_POOL_CHANGED");
  const first = success(await pay(guest));
  assert.equal(first.inventory.coin, 22);
  assert.deepEqual([first.result.pity_before, first.result.pity_after], [0, 1]);
  assert.deepEqual(success(await pay(guest)), first);
  failure(await pay(guest, { pool_id: "moon" }), 409, "REQUEST_KEY_REUSED");
  const moon = success(await draw(guest, "other")).result;
  assert.deepEqual([moon.pity_before, moon.pity_after], [0, 1]);
  const { game_token: token } = await login("guest", { guest_key });
  const ten = success(await pay(token, { request_key: "b", count: 10 })).result;
  assert.deepEqual([ten.cost_id, ten.cost, ten.cost_before, ten.cost_after], ["coin", 20, 22, 2]);
  assert.deepEqual([ten.pity_before, ten.pity_after, ten.pity_draws], [1, 2, [2, 5, 8]]);
  const previous = success(await history(token, "?pool_id=coins&request_key=a"));
  assert.deepEqual(previous.items, [first.result]);
  assert.equal(previous.pity_after, 2);
  const other = await login();
  assert.equal(success(await history(other.game_token, "?pool_id=coins")).pity_after, 0);
  const last = success(await pay(token, { request_key: "c" })).result;
  assert.deepEqual([last.pity_before, last.pity_after, last.pity_draws], [2, 0, [1]]);
  failure(await pay(token, { request_key: "d" }), 409, "INSUFFICIENT_ASSET");
  assert.deepEqual(success(await history(token, "?pool_id=coins")).items, [last, ten, first.result]);
  assert.equal(success(await history(token, "?pool_id=moon")).pity_after, 1);
  assert.equal(success(await history(token)).items.length, 4);
  failure(await history(token, "?pool_id=moon&pool_id=coins"), 400, "INVALID_REQUEST");

  // 整个池已下架，已提交请求和历史仍可查，新请求不能结算。
  wishPools.pop();
  assert.deepEqual(success(await pay(token)).result, first.result);
  failure(await pay(token, { request_key: "d" }), 404, "WISH_POOL_NOT_FOUND");
  assert.deepEqual(success(await history(token, "?pool_id=coins&limit=1")).items, [last]);
});

test("同池调价保留进度并拒绝过时请求，关池后仍可重放省略池编号的请求", async t => {
  const old = wishPools[0];
  t.after(() => { wishPools[0] = old; });
  const { login, draw, history, request } = await setup(t, { gem: 320 });
  const { game_token: token } = await login();
  const pick = old.draw;
  t.mock.method(old, "draw", (count, misses) => pick(count, misses, () => 0));
  const first = success(await draw(token, "a")).result;
  assert.equal(first.pity_after, 1);
  const spec = require("../src/config/tables/WishPool.json").moon;
  const [updated] = buildWishPools({ moon: { ...spec, unitCost: 10 } },
      require("../src/config/tables/WishReward.json"), require("../src/config/tables/Resource.json"),
    require("../src/config/tables/WishSkin.json"));
  wishPools[0] = updated;
  failure(await draw(token, "b"), 409, "WISH_POOL_CHANGED");
  const next = success(await request("wish/draw", token,
    { count: 1, request_key: "b", pool_version: updated.info.pool_version }));
  assert.equal(next.result.pity_before, 1);
  assert.equal(next.inventory.gem, 150);
  t.mock.method(updated, "isOpen", () => false);
  assert.deepEqual(success(await request("wish/pools")).items, []);
  failure(await request("wish/pool"), 409, "WISH_POOL_CLOSED");
  failure(await draw(token, "c"), 409, "WISH_POOL_CLOSED");
  assert.deepEqual(success(await draw(token, "a")), { result: first, inventory: next.inventory });
  assert.deepEqual(success(await history(token)).items, [next.result, first]);
});

test("奖励库存溢出时保留原库存，失败不写订单或保底进度", async t => {
  const initial = { gem: 1600 };
  const { login, draw, history, pool } = await setup(t, initial);
  for (const { id } of pool.rewards) initial[id] = 0xffffffff;
  const { game_token: token } = await login();
  failure(await draw(token, "overflow", 10), 409, "INVENTORY_LIMIT");
  assert.deepEqual(success(await history(token, "?pool_id=moon")), { inventory: initial, items: [], pity_after: 0 });
});
